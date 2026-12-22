"""Photo-to-3D pipeline.

Image validation always runs. The heavy stages run only in the Celery worker and only when the
tools exist; otherwise the job stops at "needs_external_processing" and says what is missing.
A job reaches "completed" only when a person has reviewed a real output file.
"""
import logging
import shutil
import subprocess
import tempfile
from datetime import timedelta
from pathlib import Path

import cv2
import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import BACKEND_DIR, get_settings
from app.core.security import utcnow
from app.models import BuildingImage, ReconstructionJob
from app.services import files

log = logging.getLogger(__name__)
MIN_IMAGES = 8
STALLED_HOURS = 10
STAGES = {"image_validation": 10, "image_processing": 25, "reconstruction": 40, "mesh_cleanup": 80, "manual_review": 90}


def _find(configured: str | None, *names: str) -> str | None:
    if configured:
        return configured if Path(configured).is_file() else None
    return next((p for n in names if (p := shutil.which(n))), None)


def tools() -> dict:
    s = get_settings()
    blender = _find(s.blender_path, "blender")
    if not blender and not s.blender_path:
        found = sorted(Path("C:/Program Files/Blender Foundation").glob("*/blender.exe"))
        blender = str(found[-1]) if found else None
    return {
        "colmap": _find(s.colmap_path, "colmap"),
        "meshroom": _find(s.meshroom_path, "meshroom_batch"),
        "blender": blender,
        "queue": s.redis_url,
    }


def missing_tools() -> list[str]:
    t = tools()
    missing = []
    if not (t["colmap"] or t["meshroom"]):
        missing.append("COLMAP or Meshroom")
    if not t["blender"]:
        missing.append("Blender")
    if not t["queue"]:
        missing.append("a Redis job queue")
    return missing


def _set(db: Session, job: ReconstructionJob, **changes) -> None:
    for k, v in changes.items():
        setattr(job, k, v)
    if "stage" in changes and "progress" not in changes:
        job.progress = STAGES[changes["stage"]]
    db.commit()


def fail_stalled(db: Session, building_id: int) -> None:
    """If a worker dies, its job would block the building for good. No stage may run this long."""
    J = ReconstructionJob
    q = select(J).where(J.building_id == building_id, J.status.in_(("queued", "running")),
                        J.updated_at < utcnow() - timedelta(hours=STALLED_HOURS))
    for job in db.scalars(q).all():
        _set(db, job, status="failed", message="Processing stopped responding. Check that the worker is running, then retry.")


def validate_images(db: Session, job: ReconstructionJob) -> dict:
    """Measure sharpness and coverage. These are simple checks, not a promise of a good reconstruction."""
    images = db.scalars(select(BuildingImage).where(BuildingImage.building_id == job.building_id)).all()
    checked = []
    for img in images:
        path = files.storage_path(img.storage_key)
        grey = cv2.imdecode(np.fromfile(path, np.uint8), cv2.IMREAD_GRAYSCALE) if path.is_file() else None
        if grey is None:
            checked.append({"id": img.id, "name": img.original_name, "issues": ["The file could not be read."]})
            continue
        scale = 1000 / max(grey.shape)
        if scale < 1:
            grey = cv2.resize(grey, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        sharpness = float(cv2.Laplacian(grey, cv2.CV_64F).var())
        issues = []
        if sharpness < 60:
            issues.append("This photo looks blurry.")
        if min(img.width, img.height) < 1000:
            issues.append("Low resolution. 1000 pixels or more on the short side works better.")
        checked.append({"id": img.id, "name": img.original_name, "sharpness": round(sharpness, 1), "issues": issues})
    views = {i.view for i in images}
    return {
        "images": checked,
        "image_count": len(images),
        "missing_views": [v for v in ("front", "back", "left", "right", "rooftop") if v not in views],
        "enough_images": len(images) >= MIN_IMAGES,
    }


def start(db: Session, job: ReconstructionJob) -> None:
    """Validate now, then queue the heavy work or explain why it cannot run here."""
    _set(db, job, status="running", stage="image_validation", message=None, progress=0)
    report = validate_images(db, job)
    missing = missing_tools()
    if not report["enough_images"]:
        n = report["image_count"]
        _set(db, job, status="failed", details=report, progress=0,
             message=f"{n} photo{'' if n == 1 else 's'} uploaded. Add at least {MIN_IMAGES} overlapping photos and try again.")
        return
    if missing:
        _set(db, job, status="needs_external_processing", details=report, progress=STAGES["image_validation"],
             message="Photos were checked, but no 3D model was built: this server does not have "
             + " and ".join([", ".join(missing[:-1]), missing[-1]] if len(missing) > 1 else missing)
             + ". Process the photos elsewhere and upload the GLB file, or use the illustrative preview.")
        return
    from app.worker import reconstruct

    _set(db, job, status="queued", details=report, stage="image_processing", message="Waiting for the worker.")
    try:
        reconstruct.delay(job.id)  # type: ignore[attr-defined]
    except Exception:
        log.exception("Could not queue reconstruction job %s", job.id)
        _set(db, job, status="failed", message="The job queue is not reachable. Start Redis and the worker, then retry.")


def _run(cmd: list[str], hours: float) -> None:
    done = subprocess.run(cmd, capture_output=True, text=True, timeout=hours * 3600, check=False)
    if done.returncode:
        log.error("%s failed: %s", Path(cmd[0]).name, done.stderr[-2000:])
        raise RuntimeError(f"{Path(cmd[0]).stem} stopped with an error (code {done.returncode}).")


def process(db: Session, job: ReconstructionJob) -> None:
    """Runs in the worker."""
    t = tools()
    blender = t["blender"]
    engine = t["colmap"] or t["meshroom"]
    if not blender or not engine:
        _set(db, job, status="needs_external_processing", message="A required tool is no longer available on the worker.")
        return
    try:
        with tempfile.TemporaryDirectory(prefix="suryamitra_") as tmp:
            work = Path(tmp)
            photos, out = work / "images", work / "out"
            photos.mkdir()
            out.mkdir()
            _set(db, job, status="running", stage="image_processing", message="Preparing photos.")
            for img in db.scalars(select(BuildingImage).where(BuildingImage.building_id == job.building_id)):
                shutil.copy(files.storage_path(img.storage_key), photos)

            _set(db, job, stage="reconstruction", message="Building geometry. This can take hours.")
            if t["colmap"]:
                _run([engine, "automatic_reconstructor", "--workspace_path", str(out), "--image_path", str(photos)], 8)
                meshes = sorted(out.glob("dense/*/meshed-*.ply"))
            else:
                _run([engine, "--input", str(photos), "--output", str(out)], 8)
                meshes = sorted(out.glob("*.obj"))
            if not meshes:
                raise RuntimeError("No surface could be built from these photos. Try more overlapping photos.")

            _set(db, job, stage="mesh_cleanup", message="Cleaning the mesh.")
            glb = work / "model.glb"
            script = BACKEND_DIR / "scripts" / "blender_cleanup.py"
            _run([blender, "--background", "--factory-startup", "--python-exit-code", "1", "--python", str(script),
                  "--", str(meshes[0]), str(glb)], 1)
            data = glb.read_bytes()
            files.check_glb(data)
            key = files.save(data, ".glb")
        _set(db, job, status="awaiting_review", stage="manual_review", output_storage_key=key,
             message="A model was built. Check its shape and scale, mark the roof, then approve it.")
    except Exception as e:
        log.exception("Reconstruction job %s failed", job.id)
        db.rollback()
        text = str(e) if isinstance(e, RuntimeError) else "Processing stopped unexpectedly. See the worker log."
        _set(db, job, status="failed", message=text)
