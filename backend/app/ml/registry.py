"""Model registry: finds each model folder, checks its artifact, loads it once and keeps it in memory.

Pickle files can run code when opened, so an artifact is loaded only if its SHA-256 matches the
value recorded in metadata.json by scripts/register_model.py.
"""
import hashlib
import importlib
import json
import logging
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)
ML_DIR = Path(__file__).resolve().parent
KEYS = ("solar_prediction", "roof_detection", "solar_health")


class ModelUnavailable(Exception):
    """The artifact is missing, changed or incompatible. Never answered with a different model."""


class InvalidInput(Exception):
    def __init__(self, errors: list[dict[str, str]]):
        super().__init__("Invalid model input")
        self.errors = errors


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_artifact(folder: Path, meta: dict) -> Any:
    path = folder / meta["model_path"]
    if not path.is_file():
        raise ModelUnavailable("The model file is missing.")
    if sha256(path) != meta["sha256"]:
        raise ModelUnavailable("The model file does not match its registered checksum.")
    kind = meta["artifact_format"]
    if kind == "catboost":
        from catboost import CatBoostRegressor

        model = CatBoostRegressor()
        model.load_model(str(path))
        return model
    if kind == "joblib":
        import joblib

        return joblib.load(path)
    if kind == "pickle":
        import pickle

        return pickle.loads(path.read_bytes())
    raise ModelUnavailable(f"Unsupported artifact format: {kind}")


@dataclass
class Registry:
    _loaded: dict[str, Any] = field(default_factory=dict)
    _lock: threading.RLock = field(default_factory=threading.RLock)

    def metadata(self, key: str) -> dict:
        try:
            return json.loads((ML_DIR / key / "metadata.json").read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            raise ModelUnavailable("The model metadata is missing or unreadable.") from e

    def predictor(self, key: str) -> Any:
        """Return the cached Predictor for a model, loading it on first use."""
        if key not in KEYS:
            raise ModelUnavailable("Unknown model.")
        with self._lock:
            if key not in self._loaded:
                meta = self.metadata(key)
                try:
                    artifact = load_artifact(ML_DIR / key, meta)
                    module = importlib.import_module(f"app.ml.{key}.predict")
                    self._loaded[key] = module.Predictor(artifact, meta)
                except ModelUnavailable:
                    log.exception("Model %s unavailable", key)
                    raise
                except Exception as e:
                    log.exception("Model %s failed to load", key)
                    raise ModelUnavailable("The model file could not be loaded by this server.") from e
                log.info("Loaded model %s version %s", key, meta["version"])
            return self._loaded[key]

    def status(self, key: str) -> dict:
        try:
            meta = self.metadata(key)
        except ModelUnavailable as e:
            return {"key": key, "name": key, "status": "unavailable", "error": str(e), "demo": None}
        try:
            self.predictor(key)
            state = {"status": "ready", "error": None}
        except ModelUnavailable as e:
            state = {"status": "unavailable", "error": str(e)}
        return {"key": key, **{k: v for k, v in meta.items() if k != "model_path"}, **state}


registry = Registry()
