"""Inference for the supplied CatBoost model. Takes already-engineered features only.

feature_pipeline.pkl refers to `__main__.prepare_features`, whose source was not supplied, so raw
billing rows cannot be converted here. See docs/MODELS.md.
"""
import math
from typing import Any

from app.ml.registry import InvalidInput, ModelUnavailable


class Predictor:
    def __init__(self, model: Any, meta: dict):
        self.model, self.meta = model, meta
        self.features: list[str] = meta["feature_order"]
        self.categorical = set(meta["categorical_features"])
        self.nullable = set(meta["nullable_features"])
        self.bounds: dict[str, list] = meta.get("bounds", {})
        if list(model.feature_names_) != self.features:
            raise ModelUnavailable("The model's own feature order differs from its metadata.")
        native = {model.feature_names_[i] for i in model.get_cat_feature_indices()}
        if native != self.categorical:
            raise ModelUnavailable("The model's own categorical features differ from its metadata.")
        self.split_range: dict[str, tuple[float, float]] = {}
        for i, borders in model.get_borders().items():
            finite = [b for b in borders if abs(b) < 1e30]
            if finite:
                self.split_range[self.features[i]] = (min(finite), max(finite))

    def _check(self, name: str, value: Any) -> tuple[Any, str | None]:
        if name in self.categorical:
            if not isinstance(value, str) or not value.strip():
                return None, "Enter text."
            if len(value) > 120:
                return None, "Use 120 characters or fewer."
            return value, None
        if value is None:
            return (math.nan, None) if name in self.nullable else (None, "Enter a number.")
        if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
            return None, "Enter a number."
        low, high, whole = self.bounds.get(name, [None, None, False])
        if whole and value != int(value):
            return None, "Enter a whole number."
        if (low is not None and value < low) or (high is not None and value > high):
            limit = f"between {low} and {high}" if high is not None else f"{low} or more"
            return None, f"Enter a value {limit}."
        return float(value), None

    def predict(self, values: dict[str, Any]) -> dict:
        errors = [{"field": n, "message": "This feature is not used by the model."} for n in values if n not in self.features]
        row = []
        for name in self.features:
            if name not in values:
                errors.append({"field": name, "message": "This feature is required."})
                continue
            clean, error = self._check(name, values[name])
            if error:
                errors.append({"field": name, "message": error})
            row.append(clean)
        if errors:
            raise InvalidInput(errors)

        kwh = float(self.model.predict([row])[0])
        if not math.isfinite(kwh):
            raise ModelUnavailable("The model did not return a usable number.")
        notes = [
            f"{n} is outside the range the model learned from ({lo:g} to {hi:g}), so treat this result with care."
            for n, (lo, hi) in self.split_range.items()
            if n not in self.bounds or self.bounds[n][1] is None
            if isinstance(v := values[n], int | float) and (v > hi * 1.5 or v < lo - abs(lo) * 0.5 - 1)
        ]
        if kwh < 0:
            notes.append("The model returned a negative value, which is not physically possible. Check the inputs.")
        return {"predicted_kwh": round(kwh, 4), "unit": "kWh", "notes": notes}
