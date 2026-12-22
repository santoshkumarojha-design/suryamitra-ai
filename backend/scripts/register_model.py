"""Approve a replacement model file by recording its checksum. Only use files you trust.

    python scripts/register_model.py roof_detection --version 1.0.0 --format joblib --name "Roof segmentation" --trained

Copy the new file into app/ml/<key>/ first and update predict.py if its inputs or outputs differ.
"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.ml.registry import KEYS, ML_DIR, sha256  # noqa: E402

p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
p.add_argument("key", choices=KEYS)
p.add_argument("--version", required=True)
p.add_argument("--file", default="model.pkl", help="file name inside the model folder")
p.add_argument("--format", choices=("joblib", "pickle", "catboost"), required=True)
p.add_argument("--name")
p.add_argument("--model-type")
p.add_argument("--trained", action="store_true", help="this is a real trained model, not a demo")
a = p.parse_args()

target = ML_DIR / a.key / "metadata.json"
meta = json.loads(target.read_text(encoding="utf-8"))
meta |= {
    "model_path": Path(a.file).name,
    "artifact_format": a.format,
    "version": a.version,
    "demo": not a.trained,
    "sha256": sha256(ML_DIR / a.key / Path(a.file).name),
}
if a.name:
    meta["name"] = a.name
if a.model_type:
    meta["model_type"] = a.model_type
target.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"Registered {a.key} {a.version}. Restart the API to load it.")
