import logging
import time
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import OperationalError, SQLAlchemyError

from app.api import auth, buildings, energy, ml
from app.core.config import get_settings
from app.core.db import get_engine, session_factory
from app.core.security import COOKIE
from app.ml.registry import InvalidInput, ModelUnavailable, registry

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("suryamitra")


@asynccontextmanager
async def lifespan(_: FastAPI):
    for key in ml.KEYS:
        registry.status(key)  # load every model once so the first request is fast
    try:
        with session_factory()() as db:
            ml.sync_registry(db)
    except SQLAlchemyError as e:
        log.warning("Database not ready (%s). Check backend/.env and run the migrations.", type(e).__name__)
    yield


settings = get_settings()
app = FastAPI(
    title="SURYAMITRA AI API",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None if settings.is_production else "/api/docs",
    openapi_url=None if settings.is_production else "/api/openapi.json",
    redoc_url=None,
)


@app.middleware("http")
async def protect(request: Request, call_next):
    # A browser cannot add this header from another site without a CORS preflight, which blocks forged requests.
    if (
        request.method not in ("GET", "HEAD", "OPTIONS")
        and COOKIE in request.cookies
        and "authorization" not in request.headers
        and "x-requested-with" not in request.headers
    ):
        return JSONResponse({"detail": "Missing X-Requested-With header."}, 403)
    size = request.headers.get("content-length", "0")
    if not size.isdigit() or int(size) > (settings.max_model_mb + 1) * 1024 * 1024:
        return JSONResponse({"detail": "This upload is too large."}, 413)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers.setdefault("Cache-Control", "no-store")
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "X-Requested-With", "Authorization"],
)


@app.exception_handler(InvalidInput)
async def invalid_input(_: Request, e: InvalidInput) -> JSONResponse:
    return JSONResponse({"detail": "Some model inputs need attention.", "errors": e.errors}, 422)


@app.exception_handler(ModelUnavailable)
async def model_unavailable(_: Request, e: ModelUnavailable) -> JSONResponse:
    return JSONResponse({"detail": f"This model is not available. {e}"}, 503)


@app.exception_handler(RequestValidationError)
async def invalid_request(_: Request, e: RequestValidationError) -> JSONResponse:
    errors = [
        {"field": ".".join(str(p) for p in err["loc"][1:]) or "form", "message": err["msg"].removeprefix("Value error, ")}
        for err in e.errors()
    ]
    return JSONResponse({"detail": "Some fields need attention.", "errors": errors}, 422)


@app.exception_handler(OperationalError)
async def database_down(_: Request, e: OperationalError) -> JSONResponse:
    log.error("Database error: %s", e.orig)
    return JSONResponse({"detail": "The database is not reachable. Try again shortly."}, 503)


health = APIRouter(tags=["health"])


@health.get("/health")
def service_health() -> dict:
    return {"status": "ok", "models": {k: registry.status(k)["status"] for k in ml.KEYS}}


@health.get("/health/db")
def database_health() -> JSONResponse:
    started = time.perf_counter()
    try:
        with get_engine().connect() as c:
            c.execute(text("SELECT 1"))
            revision = c.execute(text("SELECT version_num FROM alembic_version")).scalar()
    except SQLAlchemyError as e:
        log.error("Database health check failed: %s", type(e).__name__)
        return JSONResponse({"status": "unavailable"}, 503)
    ms = round((time.perf_counter() - started) * 1000, 1)
    return JSONResponse({"status": "ok", "migration": revision, "latency_ms": ms})


for r in (health, auth.router, buildings.router, ml.router, energy.router):
    app.include_router(r, prefix="/api")
