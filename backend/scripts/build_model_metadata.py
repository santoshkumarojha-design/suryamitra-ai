"""Create the demo .pkl files and every metadata.json. Reads the supplied model; never trains or changes it.

    python scripts/build_model_metadata.py
"""
import json
import sys
from pathlib import Path

import joblib
from catboost import CatBoostRegressor

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.ml.demo_estimators import DemoRoofAreaEstimator, DemoShortfallEstimator  # noqa: E402
from app.ml.registry import ML_DIR, sha256  # noqa: E402

SUPPLIED_SHA = "739851c6fb7749879fe2199c8d895d12f2a964c9ad68c26e49b995dcdcabdc79"
NO_FORMULA = "Enter it as engineered for training. The formula was not supplied with the model."
FIELDS = {
    "circle": ("Circle", "Connection", "DISCOM circle, spelled as in the billing data."),
    "division": ("Division", "Connection", "DISCOM division, spelled as in the billing data."),
    "sub_division": ("Sub-division", "Connection", "Spelled as in the billing data."),
    "section": ("Section", "Connection", "Spelled as in the billing data."),
    "mru": ("MRU", "Connection", "Meter reading unit code."),
    "portion": ("Portion", "Connection", "Billing portion code."),
    "ucrate_cat": ("Rate category", "Connection", "Tariff category code from the bill."),
    "phase_supply_type": ("Phase supply type", "Connection", "As recorded in the billing data."),
    "volt_lvl": ("Voltage level", "Load and system", "As recorded in the billing data."),
    "new_kva_kw_load_md": ("Load / maximum demand", "Load and system", "kVA or kW, as recorded."),
    "bill_load": ("Billed load", "Load and system", ""),
    "sanc_load": ("Sanctioned load", "Load and system", ""),
    "sol_inst_pack": ("Installed solar capacity", "Load and system", "As recorded in the billing data."),
    "tot_imp_units_kwh": ("Imported energy (kWh)", "Meter readings", ""),
    "tot_imp_units_kvh": ("Imported energy (kVAh)", "Meter readings", ""),
    "tot_exp_units_kwh": ("Exported energy (kWh)", "Meter readings", ""),
    "tot_exp_units_kvh": ("Exported energy (kVAh)", "Meter readings", ""),
    "import_export_balance": ("Import/export balance (kWh)", "Meter readings", NO_FORMULA),
    "import_export_kvah_balance": ("Import/export balance (kVAh)", "Meter readings", NO_FORMULA),
    "posting_year": ("Year", "Posting date", ""),
    "posting_month": ("Month", "Posting date", ""),
    "posting_day": ("Day", "Posting date", ""),
    "posting_dayofyear": ("Day of year", "Posting date", ""),
    "posting_dayofweek": ("Day of week", "Posting date", "0 is Monday, 6 is Sunday (pandas convention, assumed)."),
    "posting_date_missing": ("Posting date missing", "Posting date", "1 if the date was missing, otherwise 0."),
    "net_meter_age_days": ("Net meter age (days)", "Meter age", ""),
    "gen_meter_age_days": ("Generation meter age (days)", "Meter age", ""),
    "net_meter_date_missing": ("Net meter date missing", "Meter age", "1 if the date was missing, otherwise 0."),
    "gen_meter_date_missing": ("Generation meter date missing", "Meter age", "1 if the date was missing, otherwise 0."),
}
# [lowest, highest, whole number]. Only limits that follow from what the field is.
BOUNDS = {
    "posting_year": [2000, 2100, True],
    "posting_month": [1, 12, True],
    "posting_day": [1, 31, True],
    "posting_dayofyear": [1, 366, True],
    "posting_dayofweek": [0, 6, True],
    **{k: [0, 1, True] for k in ("posting_date_missing", "net_meter_date_missing", "gen_meter_date_missing")},
    **{k: [0, None, False] for k in ("volt_lvl", "new_kva_kw_load_md", "bill_load", "sanc_load", "sol_inst_pack")},
    **{k: [0, None, False] for k in ("tot_imp_units_kwh", "tot_imp_units_kvh", "tot_exp_units_kwh", "tot_exp_units_kvh")},
}


def save(key: str, meta: dict) -> None:
    (ML_DIR / key / "metadata.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("wrote", key, meta["version"])


def solar() -> None:
    folder = ML_DIR / "solar_prediction"
    digest = sha256(folder / "model.cbm")
    if digest != SUPPLIED_SHA:
        sys.exit("model.cbm is not the supplied file. Nothing was written for it.")
    info = json.loads((folder / "model_info.json").read_text(encoding="utf-8"))
    model = CatBoostRegressor()
    model.load_model(str(folder / "model.cbm"))
    names = list(model.feature_names_)
    assert names == info["features"], "feature order mismatch"
    # A split at the lowest possible value means the model learned a separate branch for missing values.
    nullable = [names[i] for i, b in model.get_borders().items() if b and min(b) < -1e30]
    save("solar_prediction", {
        "name": "SuryaMitra solar generation model",
        "model_path": "model.cbm",
        "artifact_format": "catboost",
        "model_type": "CatBoostRegressor",
        "version": f"1.0.0+{digest[:8]}",
        "sha256": digest,
        "demo": False,
        "target": info["target"],
        "output": {"type": "number", "unit": "kWh"},
        "feature_order": names,
        "categorical_features": info["categorical_features"],
        "nullable_features": nullable,
        "bounds": BOUNDS,
        "fields": [
            {"name": n, "label": FIELDS[n][0], "group": FIELDS[n][1], "help": FIELDS[n][2],
             "type": "text" if n in info["categorical_features"] else "number", "nullable": n in nullable}
            for n in names
        ],
        "preprocessing": {
            "artifact": "feature_pipeline.pkl",
            "status": "function_not_supplied",
            "detail": "The pipeline refers to __main__.prepare_features, whose source code was not supplied. "
            "Raw billing rows cannot be processed, so features must be entered already engineered.",
        },
        "parameters": {k: info[k] for k in ("loss_function", "depth", "learning_rate", "iterations", "l2_leaf_reg")},
        "validation_metrics": {
            "wape_pct": 18.107483,
            "mae_kwh": 11.868744,
            "note": "Historical validation figures supplied with the model. "
                    "They do not guarantee the accuracy of a new prediction.",
        },
    })


def demo(key: str, name: str, estimator: object, features: list[str], output: dict) -> None:
    path = ML_DIR / key / "model.pkl"
    if path.exists() and not json.loads((ML_DIR / key / "metadata.json").read_text(encoding="utf-8")).get("demo"):
        print("skipped", key, "(a trained model is registered)")
        return
    joblib.dump(estimator, path)
    save(key, {
        "name": name,
        "model_path": "model.pkl",
        "artifact_format": "joblib",
        "model_type": type(estimator).__name__,
        "version": "0.1.0-demo",
        "sha256": sha256(path),
        "demo": True,
        "output": output,
        "feature_order": features,
        "categorical_features": [],
        "preprocessing": None,
        "validation_metrics": None,
    })


if __name__ == "__main__":
    solar()
    demo("roof_detection", "Usable roof area (demo)", DemoRoofAreaEstimator(),
         ["roof_area_m2", "obstruction_fraction"], {"type": "number", "unit": "m2"})
    demo("solar_health", "Generation shortfall (demo)", DemoShortfallEstimator(),
         ["expected_kwh", "actual_kwh"], {"type": "ratio", "unit": None})
