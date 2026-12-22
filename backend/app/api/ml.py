from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models
from app.api.deps import DB, AdminUser, CurrentUser, OptionalUser, check_building, owned
from app.core import security
from app.core.config import get_settings
from app.ml.registry import KEYS, registry

router = APIRouter(prefix="/ml", tags=["machine learning"])


class PredictionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    features: dict[str, Any] = Field(max_length=100)
    building_id: int | None = None
    label: str | None = Field(None, max_length=80)


class ActualIn(BaseModel):
    actual_kwh: float | None = Field(ge=0, le=10_000_000)


class DemoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    building_id: int | None = None
    simulation: bool = Field(False, description="Must be true while a demo model is in use.")


class RoofIn(DemoIn):
    roof_area_m2: float = Field(gt=0, le=40000)
    obstruction_fraction: float = Field(ge=0, lt=1)


class HealthIn(DemoIn):
    expected_kwh: float = Field(gt=0, le=10_000_000)
    actual_kwh: float = Field(ge=0, le=10_000_000)


def limit(request: Request) -> None:
    security.ml_limiter.check(security.client_ip(request))


def model_stamp(meta: dict) -> dict:
    return {
        "model": {"name": meta["name"], "type": meta["model_type"], "version": meta["version"]},
        "demo": meta["demo"],
        "timestamp": security.utcnow(),
    }


def require_simulation(meta: dict, body: DemoIn) -> None:
    if meta["demo"] and not body.simulation:
        raise HTTPException(409, "Only a demo is available, not a trained model. Turn on simulation mode to use it.")


def sync_registry(db: Session) -> None:
    """Mirror the model folders into the model_registry table."""
    existing = {r.key: r for r in db.scalars(select(models.ModelRegistryEntry))}
    for key in KEYS:
        s = registry.status(key)
        row = existing.get(key) or models.ModelRegistryEntry(key=key)
        row.name, row.model_type = s["name"], s.get("model_type", "unknown")
        row.version, row.is_demo = s.get("version", "unknown"), bool(s["demo"])
        row.status, row.sha256 = s["status"], s.get("sha256")
        row.info = {k: s.get(k) for k in ("feature_order", "categorical_features", "output", "validation_metrics", "error")}
        db.add(row)
    db.commit()


@router.get("/models")
def list_models() -> list[dict]:
    return [registry.status(k) for k in KEYS]


@router.get("/models/{key}")
def get_model(key: Literal["solar_prediction", "roof_detection", "solar_health"]) -> dict:
    return registry.status(key)


@router.post("/models/sync")
def sync_models(_: AdminUser, db: DB) -> list[dict]:
    sync_registry(db)
    return list_models()


# ---------------------------------------------------------------- generation prediction


def prediction_out(p: models.SolarPrediction) -> dict:
    keep = ("id", "building_id", "label", "features", "predicted_kwh", "actual_kwh", "model_name", "model_version", "created_at")
    return {k: getattr(p, k) for k in keep}


@router.post("/solar-prediction")
def solar_prediction(body: PredictionIn, request: Request, user: OptionalUser, db: DB) -> dict:
    limit(request)
    if user:
        check_building(db, body.building_id, user)
    predictor = registry.predictor("solar_prediction")
    result = predictor.predict(body.features)
    saved = None
    if user:
        row = models.SolarPrediction(
            user_id=user.id, building_id=body.building_id, label=body.label, features=body.features,
            predicted_kwh=result["predicted_kwh"], model_name=predictor.meta["name"], model_version=predictor.meta["version"],
        )
        db.add(row)
        db.commit()
        saved = row.id
    return {**result, **model_stamp(predictor.meta), "prediction_id": saved}


@router.get("/predictions")
def list_predictions(user: CurrentUser, db: DB) -> list[dict]:
    P = models.SolarPrediction
    return [prediction_out(p) for p in db.scalars(select(P).where(P.user_id == user.id).order_by(P.id.desc()).limit(200))]


@router.patch("/predictions/{prediction_id}")
def record_actual(prediction_id: int, body: ActualIn, user: CurrentUser, db: DB) -> dict:
    p = owned(db, models.SolarPrediction, prediction_id, user)
    p.actual_kwh = body.actual_kwh
    db.commit()
    return prediction_out(p)


@router.delete("/predictions/{prediction_id}", status_code=204)
def delete_prediction(prediction_id: int, user: CurrentUser, db: DB) -> None:
    db.delete(owned(db, models.SolarPrediction, prediction_id, user))
    db.commit()


# ---------------------------------------------------------------- demos


@router.post("/roof-detection")
def roof_detection(body: RoofIn, request: Request, user: OptionalUser, db: DB) -> dict:
    limit(request)
    if user:
        check_building(db, body.building_id, user)
    predictor = registry.predictor("roof_detection")
    require_simulation(predictor.meta, body)
    result = predictor.predict(body.roof_area_m2, body.obstruction_fraction)
    if user:
        db.add(models.RoofDetection(
            user_id=user.id, building_id=body.building_id, result=result, is_demo=predictor.meta["demo"],
            inputs=body.model_dump(include={"roof_area_m2", "obstruction_fraction"}), model_version=predictor.meta["version"]))
        db.commit()
    return {**result, **model_stamp(predictor.meta)}


@router.post("/solar-health")
def solar_health(body: HealthIn, request: Request, user: OptionalUser, db: DB) -> dict:
    limit(request)
    if user:
        check_building(db, body.building_id, user)
    predictor = registry.predictor("solar_health")
    require_simulation(predictor.meta, body)
    s = get_settings()
    result = predictor.predict(body.expected_kwh, body.actual_kwh, s.health_attention_pct, s.health_significant_pct)
    if user:
        db.add(models.SolarHealthResult(
            user_id=user.id, building_id=body.building_id, expected_kwh=body.expected_kwh, actual_kwh=body.actual_kwh,
            deviation_pct=result["deviation_pct"], status=result["status"], result=result,
            is_demo=predictor.meta["demo"], model_version=predictor.meta["version"]))
        db.commit()
    return {**result, **model_stamp(predictor.meta)}


@router.get("/roof-detections")
def list_roof(user: CurrentUser, db: DB) -> list[dict]:
    R = models.RoofDetection
    rows = db.scalars(select(R).where(R.user_id == user.id).order_by(R.id.desc()).limit(50))
    return [{k: getattr(r, k) for k in ("id", "building_id", "inputs", "result", "is_demo", "created_at")} for r in rows]


@router.get("/solar-health-results")
def list_health(user: CurrentUser, db: DB) -> list[dict]:
    H = models.SolarHealthResult
    keep = ("id", "building_id", "expected_kwh", "actual_kwh", "deviation_pct", "status", "is_demo", "created_at")
    rows = db.scalars(select(H).where(H.user_id == user.id).order_by(H.id.desc()).limit(100))
    return [{k: getattr(r, k) for k in keep} for r in rows]


@router.delete("/solar-health-results/{result_id}", status_code=204)
def delete_health(result_id: int, user: CurrentUser, db: DB) -> None:
    db.delete(owned(db, models.SolarHealthResult, result_id, user))
    db.commit()
