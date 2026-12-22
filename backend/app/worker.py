"""Celery worker for reconstruction jobs.

    celery -A app.worker worker --loglevel=info            (add --pool=solo on Windows)
"""
from celery import Celery

from app.core.config import get_settings
from app.core.db import session_factory
from app.models import ReconstructionJob

celery = Celery("suryamitra", broker=get_settings().redis_url or "memory://")
celery.conf.update(
    task_ignore_result=True,
    broker_connection_retry_on_startup=True,
    broker_transport_options={"visibility_timeout": 12 * 3600, "socket_connect_timeout": 3},
    task_publish_retry=False,
)


@celery.task
def reconstruct(job_id: int) -> None:
    from app.services.reconstruction import process

    with session_factory()() as db:
        job = db.get(ReconstructionJob, job_id)
        if job and job.status == "queued":
            process(db, job)
