"""Adapter for the roof model. Replace the body of `predict` when a real segmentation model arrives."""
from typing import Any


class Predictor:
    def __init__(self, model: Any, meta: dict):
        self.model, self.meta = model, meta

    def predict(self, roof_area_m2: float, obstruction_fraction: float) -> dict:
        usable = float(self.model.predict([[roof_area_m2, obstruction_fraction]])[0])
        return {
            "usable_area_m2": round(usable, 2),
            "assumptions": [
                "Usable area = roof area × (1 − obstruction fraction). Both numbers were typed in.",
                "No photo was analysed: this demo does not detect roof edges, tanks or other obstacles.",
            ],
        }
