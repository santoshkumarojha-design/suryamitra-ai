"""Household records, solar simulation, finance, recommendations, reports and the dashboard summary."""
import csv
import io
from datetime import date, timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, EmailStr, Field, StringConstraints, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import models
from app.api.deps import DB, CurrentUser, check_building, owned
from app.core import security
from app.services import energy, insight, solar, weather

router = APIRouter()


def limit(request: Request) -> None:
    security.simulation_limiter.check(security.client_ip(request))


Limited = [Depends(limit)]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Kwh = Annotated[float, Field(ge=0, le=1_000_000)]


class ForBuilding(BaseModel):
    building_id: int | None = None


class ApplianceIn(ForBuilding):
    name: Label
    category: Literal["cooling", "kitchen", "lighting", "water", "laundry", "entertainment", "vehicle", "other"]
    watts: float = Field(gt=0, le=100_000)
    quantity: int = Field(1, ge=1, le=500)
    hours_per_day: float = Field(ge=0, le=24)
    days_per_month: int = Field(30, ge=1, le=31)
    daytime_share_pct: float = Field(50, ge=0, le=100)


class PastDate(ForBuilding):
    record_date: date

    @model_validator(mode="after")
    def not_future(self):
        if self.record_date > solar.pd.Timestamp.now(tz=solar.TZ).date():
            raise ValueError("The date cannot be in the future.")
        return self


class EnergyRecordIn(PastDate):
    consumption_kwh: Kwh
    solar_generation_kwh: Kwh | None = None
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)] | None = None


class BatteryRecordIn(PastDate):
    charge_kwh: Kwh
    discharge_kwh: Kwh
    state_of_charge_pct: float | None = Field(None, ge=0, le=100)


class GridTransactionIn(PastDate):
    direction: Literal["import", "export"]
    energy_kwh: Kwh
    rate_per_kwh: float = Field(ge=0, le=100)


def add_crud(path: str, model: Any, schema: type[ForBuilding], order: str) -> None:
    """The same four owner-checked routes for each simple record type."""

    def out(row: Any) -> dict:
        return {"id": row.id, "created_at": row.created_at, **{k: getattr(row, k) for k in schema.model_fields}}

    def list_rows(user: CurrentUser, db: DB) -> list[dict]:
        q = select(model).where(model.user_id == user.id).order_by(getattr(model, order).desc(), model.id.desc())
        return [out(r) for r in db.scalars(q.limit(1000))]

    def create_row(body: schema, user: CurrentUser, db: DB) -> dict:  # type: ignore[valid-type]
        check_building(db, body.building_id, user)
        row = model(user_id=user.id, **body.model_dump())
        db.add(row)
        db.commit()
        return out(row)

    def update_row(item_id: int, body: schema, user: CurrentUser, db: DB) -> dict:  # type: ignore[valid-type]
        row = owned(db, model, item_id, user)
        check_building(db, body.building_id, user)
        for k, v in body.model_dump().items():
            setattr(row, k, v)
        db.commit()
        return out(row)

    def delete_row(item_id: int, user: CurrentUser, db: DB) -> None:
        db.delete(owned(db, model, item_id, user))
        db.commit()

    name = path.strip("/").replace("/", "_").replace("-", "_")
    tags: list[Any] = ["energy"]
    router.add_api_route(path, list_rows, methods=["GET"], tags=tags, name=f"list_{name}")
    router.add_api_route(path, create_row, methods=["POST"], status_code=201, tags=tags, name=f"create_{name}")
    router.add_api_route(path + "/{item_id}", update_row, methods=["PUT"], tags=tags, name=f"update_{name}")
    router.add_api_route(path + "/{item_id}", delete_row, methods=["DELETE"], status_code=204, tags=tags, name=f"delete_{name}")


add_crud("/energy/appliances", models.Appliance, ApplianceIn, "id")
add_crud("/energy/records", models.EnergyRecord, EnergyRecordIn, "record_date")
add_crud("/energy/battery-records", models.BatteryRecord, BatteryRecordIn, "record_date")
add_crud("/energy/grid-transactions", models.GridTransaction, GridTransactionIn, "record_date")


# ---------------------------------------------------------------- simulation and weather

Lat = Annotated[float, Query(ge=6, le=38)]
Lon = Annotated[float, Query(ge=68, le=98)]


@router.get("/solar/day", tags=["solar"], dependencies=Limited)
def solar_day(
    lat: Lat, lon: Lon, day: Annotated[date, Field(ge=date(1950, 1, 1), le=date(2099, 12, 31))],
    capacity_kw: Annotated[float, Query(ge=0, le=1000)] = 0,
    tilt: Annotated[float, Query(ge=0, le=60)] = 15,
    azimuth: Annotated[float, Query(ge=0, lt=360)] = 180,
    sky: solar.SkyScenario = "clear",
) -> dict:
    return solar.simulate_day(lat, lon, day, capacity_kw, tilt, azimuth, sky)


@router.post("/solar/optimise", tags=["solar"], dependencies=Limited)
def solar_optimise(body: solar.LayoutInput) -> dict:
    return solar.optimise(body)


@router.post("/energy/simulate", tags=["energy"], dependencies=Limited)
def energy_simulate(body: energy.FlowInput) -> dict:
    return energy.simulate_flows(body)


@router.get("/weather", tags=["solar"])
def get_weather(lat: Lat, lon: Lon, _: CurrentUser, db: DB) -> dict:
    try:
        return weather.get_weather(db, lat, lon)
    except weather.WeatherUnavailable as e:
        raise HTTPException(503, "Live weather is not available right now. Try again in a few minutes.") from e


# ---------------------------------------------------------------- finance


class FinanceSaveIn(ForBuilding):
    name: Label
    inputs: energy.FinanceInput


@router.post("/finance/analyse", tags=["finance"], dependencies=Limited)
def finance_analyse(body: energy.FinanceInput) -> dict:
    return energy.analyse_finance(body)


def finance_out(f: models.FinancialAnalysis) -> dict:
    return {k: getattr(f, k) for k in ("id", "building_id", "name", "inputs", "results", "created_at")}


@router.get("/finance/analyses", tags=["finance"])
def list_finance(user: CurrentUser, db: DB) -> list[dict]:
    F = models.FinancialAnalysis
    return [finance_out(f) for f in db.scalars(select(F).where(F.user_id == user.id).order_by(F.id.desc()).limit(50))]


@router.post("/finance/analyses", status_code=201, tags=["finance"])
def save_finance(body: FinanceSaveIn, user: CurrentUser, db: DB) -> dict:
    check_building(db, body.building_id, user)
    f = models.FinancialAnalysis(user_id=user.id, building_id=body.building_id, name=body.name,
                                 inputs=body.inputs.model_dump(), results=energy.analyse_finance(body.inputs))
    db.add(f)
    db.commit()
    return finance_out(f)


@router.delete("/finance/analyses/{item_id}", status_code=204, tags=["finance"])
def delete_finance(item_id: int, user: CurrentUser, db: DB) -> None:
    db.delete(owned(db, models.FinancialAnalysis, item_id, user))
    db.commit()


# ---------------------------------------------------------------- recommendations


class RecommendationPatch(BaseModel):
    status: Literal["open", "done", "dismissed"]


def recommendation_out(r: models.Recommendation) -> dict:
    keep = ("id", "building_id", "rule", "title", "body", "evidence", "priority", "status", "created_at")
    return {k: getattr(r, k) for k in keep}


@router.get("/recommendations", tags=["insight"])
def list_recommendations(user: CurrentUser, db: DB) -> list[dict]:
    R = models.Recommendation
    rank = {"high": 0, "medium": 1, "low": 2}
    rows = db.scalars(select(R).where(R.user_id == user.id).order_by(R.id.desc()).limit(200)).all()
    return [recommendation_out(r) for r in sorted(rows, key=lambda r: rank.get(r.priority, 3))]


@router.post("/recommendations/refresh", tags=["insight"])
def refresh_recommendations(user: CurrentUser, db: DB) -> list[dict]:
    insight.refresh_recommendations(db, user)
    return list_recommendations(user, db)


@router.patch("/recommendations/{item_id}", tags=["insight"])
def patch_recommendation(item_id: int, body: RecommendationPatch, user: CurrentUser, db: DB) -> dict:
    r = owned(db, models.Recommendation, item_id, user)
    r.status = body.status
    db.commit()
    return recommendation_out(r)


# ---------------------------------------------------------------- reports and dashboard


class ReportIn(ForBuilding):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    period_start: date
    period_end: date

    @model_validator(mode="after")
    def ordered(self):
        if self.period_end < self.period_start:
            raise ValueError("The end date must be on or after the start date.")
        if self.period_end - self.period_start > timedelta(days=366 * 3):
            raise ValueError("Choose a period of three years or less.")
        return self


def report_out(r: models.Report) -> dict:
    return {k: getattr(r, k) for k in ("id", "building_id", "title", "period_start", "period_end", "data", "created_at")}


@router.get("/reports", tags=["insight"])
def list_reports(user: CurrentUser, db: DB) -> list[dict]:
    R = models.Report
    return [report_out(r) for r in db.scalars(select(R).where(R.user_id == user.id).order_by(R.id.desc()).limit(100))]


@router.post("/reports", status_code=201, tags=["insight"])
def create_report(body: ReportIn, user: CurrentUser, db: DB) -> dict:
    check_building(db, body.building_id, user)
    data = insight.period_summary(db, user, body.period_start, body.period_end, body.building_id)
    r = models.Report(user_id=user.id, **body.model_dump(), data=data)
    db.add(r)
    db.commit()
    return report_out(r)


def csv_safe(value: Any) -> Any:
    """Stop spreadsheet programs from treating user text as a formula."""
    return "'" + value if isinstance(value, str) and value[:1] in "=+-@\t\r" and value else value


@router.get("/reports/{item_id}/csv", tags=["insight"])
def report_csv(item_id: int, user: CurrentUser, db: DB) -> Response:
    r = owned(db, models.Report, item_id, user)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Report", csv_safe(r.title)])
    w.writerow(["Period", r.period_start, r.period_end])
    w.writerow([])
    w.writerow(["Measure", "Value"])
    for k, v in r.data["totals"].items():
        w.writerow([k, "" if v is None else v])
    w.writerow([])
    columns = ["date", "consumption_kwh", "solar_generation_kwh", "import_kwh", "export_kwh"]
    w.writerow(columns)
    for d in r.data["daily"]:
        w.writerow(["" if d[c] is None else d[c] for c in columns])
    return Response(buf.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="suryamitra-report-{r.id}.csv"'})


@router.delete("/reports/{item_id}", status_code=204, tags=["insight"])
def delete_report(item_id: int, user: CurrentUser, db: DB) -> None:
    db.delete(owned(db, models.Report, item_id, user))
    db.commit()


def _count(db: Session, model: Any, user: models.User, *where: Any) -> int:
    return db.scalar(select(func.count(model.id)).where(model.user_id == user.id, *where)) or 0


@router.get("/dashboard", tags=["insight"])
def dashboard(user: CurrentUser, db: DB) -> dict:
    today = solar.pd.Timestamp.now(tz=solar.TZ).date()
    P, H, C = models.SolarPrediction, models.SolarHealthResult, models.PanelConfiguration
    prediction = db.scalar(select(P).where(P.user_id == user.id).order_by(P.id.desc()).limit(1))
    health = db.scalar(select(H).where(H.user_id == user.id).order_by(H.id.desc()).limit(1))
    config = db.scalar(select(C).where(C.user_id == user.id).order_by(C.id.desc()).limit(1))
    return {
        "last_30_days": insight.period_summary(db, user, today - timedelta(days=29), today),
        "counts": {
            "buildings": _count(db, models.Building, user),
            "predictions": _count(db, P, user),
            "open_recommendations": _count(db, models.Recommendation, user, models.Recommendation.status == "open"),
        },
        "latest_prediction": prediction and {
            "predicted_kwh": prediction.predicted_kwh, "actual_kwh": prediction.actual_kwh, "label": prediction.label,
            "created_at": prediction.created_at},
        "latest_health": health and {
            "status": health.status, "deviation_pct": health.deviation_pct, "is_demo": health.is_demo,
            "created_at": health.created_at},
        "latest_configuration": config and {
            "name": config.name, "building_id": config.building_id, "capacity_kw": config.capacity_kw,
            "panel_count": config.panel_count, "annual_kwh": config.results.get("annual_kwh")},
    }


# ---------------------------------------------------------------- contact


class ContactIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    email: EmailStr
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=4000)]


@router.post("/contact", status_code=201, tags=["public"])
def contact(body: ContactIn, request: Request, db: DB) -> dict:
    security.contact_limiter.check(security.client_ip(request))
    db.add(models.ContactMessage(**body.model_dump()))
    db.commit()
    return {"message": "Message saved."}
