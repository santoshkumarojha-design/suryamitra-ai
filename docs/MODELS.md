# Models

Each folder in `backend/app/ml` holds a model file, `metadata.json` (version, checksum, feature order, demo flag) and `predict.py`. The API checks the checksum, loads each model once and keeps it in memory. If a file is missing or changed, the route returns 503. It never switches to another model.

## Solar generation (trained)

| | |
|---|---|
| File | `solar_prediction/model.cbm`, as supplied |
| Type | CatBoost regressor, 813 trees, depth 7 |
| Output | `tot_sol_gen_units_kwh`, in kWh |
| Inputs | 29 features, 8 of them text. Exact order in `metadata.json`, checked against the model when it loads |
| Error reported with the model | Mean absolute error 11.87 kWh, WAPE 18.11%. Not measured again here |

### Missing preprocessing

`feature_pipeline.pkl` contains only a reference to a function, `prepare_features`, from the original training script. The function itself was not in the ZIP file, so this app cannot turn raw billing rows into features. It asks for the finished features instead.

Two points are therefore unconfirmed:

- `posting_dayofweek` is described as Monday = 0, the pandas convention.
- The formulas for `import_export_balance` and `import_export_kvah_balance` are unknown, so the form asks for the values.

To accept raw rows, find `prepare_features` in the training notebook, add it as a normal function in `solar_prediction/predict.py`, and call it before `predict`. Compare its results with some known training rows first.

"Fill with example values" shows how the form works. The example does not describe a real home.

## Roof area and solar health (demos)

| Demo | What it does |
|---|---|
| `roof_detection` | Roof area × (1 − obstruction fraction). It does not look at photos. |
| `solar_health` | The shortfall between expected and actual output. The 15% and 30% limits are rules of thumb, set in `.env`. |

Both have `"demo": true`. The API refuses them with 409 unless the request says `simulation: true`, and every answer is labelled as a demo.

## Replace a model

Pickle and joblib files can run code when they open, so use only files you trust.

1. Copy the new file into its folder, for example `backend/app/ml/roof_detection/roof_v1.pkl`.
2. If its inputs or outputs differ, update `predict.py`, the route in `backend/app/api/ml.py` and the page that uses it.
3. Install any library it needs and add it to `requirements.txt`.
4. Register it from `backend`. Use `--trained` only for a real trained model, because it removes the demo label:

```powershell
.venv\Scripts\python scripts\register_model.py roof_detection --file roof_v1.pkl --version 1.0.0 --format joblib --name "Roof segmentation" --trained
```

5. Restart the API and run the tests. Update tests that expect the demo.
