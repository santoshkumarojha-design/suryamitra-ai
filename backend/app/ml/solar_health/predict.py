"""Adapter for the solar health model. Replace the body of `predict` when a trained model arrives."""
from typing import Any


class Predictor:
    def __init__(self, model: Any, meta: dict):
        self.model, self.meta = model, meta

    def predict(self, expected_kwh: float, actual_kwh: float, attention_pct: float, significant_pct: float) -> dict:
        shortfall = float(self.model.predict([[expected_kwh, actual_kwh]])[0]) * 100
        if shortfall >= significant_pct:
            status = "significant_deviation"
        elif shortfall >= attention_pct:
            status = "attention_required"
        else:
            status = "normal"
        return {
            "deviation_pct": round(-shortfall, 2),
            "anomaly_score": round(min(1.0, max(0.0, shortfall / 100)), 3),
            "status": status,
            "thresholds": {"attention_pct": attention_pct, "significant_pct": significant_pct, "kind": "heuristic"},
            "possible_causes": []
            if status == "normal"
            else ["Shading", "Dust on the panels", "Weather", "Inverter issues", "Panel degradation"],
            "assumptions": [
                "The score is the relative shortfall between two numbers. No model was trained for it.",
                "The thresholds are rules of thumb and can be changed.",
                "A shortfall does not prove a hardware fault. Have an installer inspect the system.",
            ],
        }
