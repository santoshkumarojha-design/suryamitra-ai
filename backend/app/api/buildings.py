import hashlib
from typing import Annotated, Any, Literal

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import func, select

from app import models
from app.api.deps import DB, CurrentUser, owned
from app.core.config import get_settings
from app.services import files, reconstruction, solar

router = APIRouter(tags=["buildings"])
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class BuildingIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    building_type: Literal["rcc_flat", "sloped", "independent", "duplex", "multi_storey", "apartment"]
    address: Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)] | None = None
    city: Text
    latitude: float = Field(ge=6, le=38, description="India only")
    longitude: float = Field(ge=68, le=98, description="India only")
    height_m: float = Field(gt=0, le=300)
    floors: int = Field(ge=1, le=80)
    roof_type: Literal["flat", "sloped"]
    roof_area_m2: float = Field(gt=0, le=40000)
    roof_length_m: float = Field(gt=0, le=200)
    roof_width_m: float = Field(gt=0, le=200)
    roof_orientation_deg: float = Field(ge=0, lt=360)
    roof_tilt_deg: float = Field(ge=0, le=60)


def building_out(b: models.Building, images: int | None = None) -> dict:
    out = {k: getattr(b, k) for k in BuildingIn.model_fields}
    out |= {"id": b.id, "created_at": b.created_at, "has_model": bool(b.model_storage_key), "model_source": b.model_source,
            # Changes with the file, so a browser never shows a replaced model.
            "model_version": hashlib.sha256(b.model_storage_key.encode()).hexdigest()[:12] if b.model_storage_key else None}
    if images is not None:
        out["image_count"] = images
    return out


@router.get("/buildings")
def list_buildings(user: CurrentUser, db: DB) -> list[dict]:
    I = models.BuildingImage  # noqa: E741
    rows = db.execute(select(I.building_id, func.count()).where(I.user_id == user.id).group_by(I.building_id)).all()
    counts = {building_id: n for building_id, n in rows}
    q = select(models.Building).where(models.Building.user_id == user.id).order_by(models.Building.id.desc())
    return [building_out(b, counts.get(b.id, 0)) for b in db.scalars(q)]


@router.post("/buildings", status_code=201)
def create_building(body: BuildingIn, user: CurrentUser, db: DB) -> dict:
    limit = get_settings().max_buildings_per_user
    if (db.scalar(select(func.count(models.Building.id)).where(models.Building.user_id == user.id)) or 0) >= limit:
        raise HTTPException(409, f"An account can have up to {limit} buildings.")
    b = models.Building(user_id=user.id, **body.model_dump())
    db.add(b)
    db.commit()
    return building_out(b, 0)


@router.get("/buildings/{building_id}")
def get_building(building_id: int, user: CurrentUser, db: DB) -> dict:
    return building_out(owned(db, models.Building, building_id, user))


@router.put("/buildings/{building_id}")
def update_building(building_id: int, body: BuildingIn, user: CurrentUser, db: DB) -> dict:
    b = owned(db, models.Building, building_id, user)
    for k, v in body.model_dump().items():
        setattr(b, k, v)
    db.commit()
    return building_out(b)


@router.delete("/buildings/{building_id}", status_code=204)
def delete_building(building_id: int, user: CurrentUser, db: DB) -> None:
    b = owned(db, models.Building, building_id, user)
    I, J = models.BuildingImage, models.ReconstructionJob  # noqa: E741
    keys: set[str | None] = {b.model_storage_key}
    keys.update(db.scalars(select(I.storage_key).where(I.building_id == b.id)))
    keys.update(db.scalars(select(J.output_storage_key).where(J.building_id == b.id)))
    db.delete(b)
    db.commit()
    for key in keys:
        files.delete(key)


# ---------------------------------------------------------------- photos


def image_out(i: models.BuildingImage) -> dict:
    keep = ("id", "building_id", "view", "original_name", "content_type", "size_bytes", "width", "height", "created_at")
    return {k: getattr(i, k) for k in keep}


@router.get("/buildings/{building_id}/images")
def list_images(building_id: int, user: CurrentUser, db: DB) -> list[dict]:
    b = owned(db, models.Building, building_id, user)
    q = select(models.BuildingImage).where(models.BuildingImage.building_id == b.id).order_by(models.BuildingImage.id)
    return [image_out(i) for i in db.scalars(q)]


@router.post("/buildings/{building_id}/images", status_code=201)
def upload_image(
    building_id: int, user: CurrentUser, db: DB,
    file: Annotated[UploadFile, File()],
    view: Annotated[Literal["front", "back", "left", "right", "rooftop", "angled"], Form()] = "angled",
) -> dict:
    s = get_settings()
    b = owned(db, models.Building, building_id, user)
    I = models.BuildingImage  # noqa: E741
    if (db.scalar(select(func.count(I.id)).where(I.building_id == b.id)) or 0) >= s.max_images_per_building:
        raise HTTPException(409, f"A building can have up to {s.max_images_per_building} photos.")
    data = files.read_limited(file, s.max_image_mb)
    content_type, suffix, width, height = files.check_image(data)
    key = files.save(data, suffix)
    img = I(user_id=user.id, building_id=b.id, view=view, original_name=(file.filename or "photo")[-255:],
            storage_key=key, content_type=content_type, size_bytes=len(data), width=width, height=height)
    db.add(img)
    try:
        db.commit()
    except Exception:
        files.delete(key)
        raise
    return image_out(img)


@router.get("/images/{image_id}/file")
def image_file(image_id: int, user: CurrentUser, db: DB) -> FileResponse:
    img = owned(db, models.BuildingImage, image_id, user)
    path = files.storage_path(img.storage_key)
    if not path.is_file():
        raise HTTPException(404, "Not found.")
    return FileResponse(path, media_type=img.content_type)


@router.delete("/images/{image_id}", status_code=204)
def delete_image(image_id: int, user: CurrentUser, db: DB) -> None:
    img = owned(db, models.BuildingImage, image_id, user)
    db.delete(img)
    db.commit()
    files.delete(img.storage_key)


# ---------------------------------------------------------------- 3D model and reconstruction


@router.post("/buildings/{building_id}/model")
def upload_model(building_id: int, user: CurrentUser, db: DB, file: Annotated[UploadFile, File()]) -> dict:
    b = owned(db, models.Building, building_id, user)
    data = files.read_limited(file, get_settings().max_model_mb)
    files.check_glb(data)
    old, b.model_storage_key, b.model_source = b.model_storage_key, files.save(data, ".glb"), "uploaded"
    db.commit()
    files.delete(old)
    return building_out(b)


@router.get("/buildings/{building_id}/model")
def building_model(building_id: int, user: CurrentUser, db: DB) -> FileResponse:
    b = owned(db, models.Building, building_id, user)
    path = files.storage_path(b.model_storage_key) if b.model_storage_key else None
    if not path or not path.is_file():
        raise HTTPException(404, "This building has no 3D model yet.")
    return FileResponse(path, media_type="model/gltf-binary")


@router.delete("/buildings/{building_id}/model", status_code=204)
def delete_model(building_id: int, user: CurrentUser, db: DB) -> None:
    b = owned(db, models.Building, building_id, user)
    old, b.model_storage_key, b.model_source = b.model_storage_key, None, None
    db.commit()
    files.delete(old)


def job_out(j: models.ReconstructionJob) -> dict:
    keep = ("id", "building_id", "status", "stage", "progress", "attempts", "message", "details", "created_at", "updated_at")
    return {**{k: getattr(j, k) for k in keep}, "has_output": bool(j.output_storage_key)}


@router.get("/reconstruction/tools")
def reconstruction_tools(_: CurrentUser) -> dict:
    missing = reconstruction.missing_tools()
    return {"available": not missing, "missing": missing, "minimum_images": reconstruction.MIN_IMAGES}


@router.get("/buildings/{building_id}/jobs")
def list_jobs(building_id: int, user: CurrentUser, db: DB) -> list[dict]:
    b = owned(db, models.Building, building_id, user)
    reconstruction.fail_stalled(db, b.id)
    J = models.ReconstructionJob
    return [job_out(j) for j in db.scalars(select(J).where(J.building_id == b.id).order_by(J.id.desc()).limit(20))]


@router.post("/buildings/{building_id}/jobs", status_code=201)
def create_job(building_id: int, user: CurrentUser, db: DB) -> dict:
    b = owned(db, models.Building, building_id, user)
    reconstruction.fail_stalled(db, b.id)
    J = models.ReconstructionJob
    if db.scalar(select(J.id).where(J.building_id == b.id, J.status.in_(("queued", "running")))):
        raise HTTPException(409, "A job is already running for this building.")
    job = J(user_id=user.id, building_id=b.id)
    db.add(job)
    db.commit()
    reconstruction.start(db, job)
    return job_out(job)


@router.get("/jobs/{job_id}")
def get_job(job_id: int, user: CurrentUser, db: DB) -> dict:
    return job_out(owned(db, models.ReconstructionJob, job_id, user))


@router.post("/jobs/{job_id}/retry")
def retry_job(job_id: int, user: CurrentUser, db: DB) -> dict:
    job = owned(db, models.ReconstructionJob, job_id, user)
    if job.status not in ("failed", "needs_external_processing"):
        raise HTTPException(409, "Only a job that stopped can be retried.")
    job.attempts += 1
    reconstruction.start(db, job)
    return job_out(job)


@router.get("/jobs/{job_id}/output")
def job_output(job_id: int, user: CurrentUser, db: DB) -> FileResponse:
    job = owned(db, models.ReconstructionJob, job_id, user)
    if not job.output_storage_key:
        raise HTTPException(404, "This job has no output.")
    return FileResponse(files.storage_path(job.output_storage_key), media_type="model/gltf-binary", filename="model.glb")


@router.post("/jobs/{job_id}/approve")
def approve_job(job_id: int, user: CurrentUser, db: DB) -> dict:
    job = owned(db, models.ReconstructionJob, job_id, user)
    if job.status != "awaiting_review" or not job.output_storage_key:
        raise HTTPException(409, "There is no reconstructed model to approve.")
    b = db.get_one(models.Building, job.building_id)
    old, b.model_storage_key, b.model_source = b.model_storage_key, job.output_storage_key, "reconstructed"
    # The building owns the file from here on, so replacing the model later cannot leave a stale reference.
    job.output_storage_key = None
    job.status, job.progress, job.message = "completed", 100, "Approved. The model is now used in the studio."
    db.commit()
    files.delete(old)
    return job_out(job)


# ---------------------------------------------------------------- saved panel layouts


class PanelConfigIn(BaseModel):
    name: Text
    inputs: solar.LayoutInput


def config_out(c: models.PanelConfiguration) -> dict[str, Any]:
    keep = ("id", "building_id", "name", "panel_count", "capacity_kw", "inputs", "results", "created_at")
    return {k: getattr(c, k) for k in keep}


@router.get("/buildings/{building_id}/panel-configurations")
def list_configs(building_id: int, user: CurrentUser, db: DB) -> list[dict]:
    b = owned(db, models.Building, building_id, user)
    C = models.PanelConfiguration
    return [config_out(c) for c in db.scalars(select(C).where(C.building_id == b.id).order_by(C.id.desc()).limit(50))]


@router.post("/buildings/{building_id}/panel-configurations", status_code=201)
def save_config(building_id: int, body: PanelConfigIn, user: CurrentUser, db: DB) -> dict:
    b = owned(db, models.Building, building_id, user)
    result = solar.optimise(body.inputs)
    if not result["panel_count"]:
        raise HTTPException(422, "No panels fit with these settings, so there is nothing to save.")
    c = models.PanelConfiguration(
        user_id=user.id, building_id=b.id, name=body.name, panel_count=result["panel_count"],
        capacity_kw=result["capacity_kw"], inputs=body.inputs.model_dump(),
        results={k: v for k, v in result.items() if k != "layout"},
    )
    db.add(c)
    db.commit()
    return config_out(c)


@router.delete("/panel-configurations/{config_id}", status_code=204)
def delete_config(config_id: int, user: CurrentUser, db: DB) -> None:
    db.delete(owned(db, models.PanelConfiguration, config_id, user))
    db.commit()
