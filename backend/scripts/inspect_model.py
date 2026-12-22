"""Verify the supplied CatBoost artifact against its metadata. Never trains anything.

Run: python scripts/inspect_model.py
"""
import json
import pickletools
from pathlib import Path

from catboost import CatBoostRegressor

D = Path(__file__).resolve().parents[1] / "app" / "ml" / "solar_prediction"
info = json.loads((D / "model_info.json").read_text())
m = CatBoostRegressor()
m.load_model(str(D / "model.cbm"))
print("trees", m.tree_count_, "| native feature order matches metadata:", m.feature_names_ == info["features"])
cat = [m.feature_names_[i] for i in m.get_cat_feature_indices()]
print("categorical matches metadata:", cat == info["categorical_features"])
p = m.get_all_params()
print({k: p.get(k) for k in ("loss_function", "depth", "learning_rate", "iterations", "l2_leaf_reg", "nan_mode")})
print("importance:")
for n, v in sorted(zip(m.feature_names_, m.get_feature_importance(), strict=True), key=lambda t: -t[1]):
    print(f"  {n:28s}{v:8.3f}")
print("borders (numeric training split ranges):")
for i, b in m.get_borders().items():
    print(f"  {m.feature_names_[i]:28s} n={len(b):4d}", (min(b), max(b)) if b else None)
ops = [(o.name, a) for o, a, _ in pickletools.genops((D / "feature_pipeline.pkl").read_bytes())]
at = next(i for i, (name, _) in enumerate(ops) if name == "STACK_GLOBAL")
print("feature_pipeline.pkl refers to:", ".".join(str(a) for name, a in ops[:at] if name == "SHORT_BINUNICODE")[-25:])
