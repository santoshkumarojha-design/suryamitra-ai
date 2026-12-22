import io
import re
import struct
from datetime import date, timedelta

import numpy as np
import pytest
from conftest import BUILDING
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError

from app import models
from app.core import security
from app.core.config import Settings
from app.main import app


def photo(size=(1200, 1200), fmt="JPEG"):
    buf = io.BytesIO()
    noise = np.random.default_rng(1).integers(0, 255, (*size, 3), dtype=np.uint8)
    Image.fromarray(noise).save(buf, fmt)
    return buf.getvalue()


def glb():
    body = b'{"asset":{"version":"2.0"}}  '[:28]
    return b"glTF" + struct.pack("<II", 2, 20 + len(body)) + struct.pack("<I", len(body)) + b"JSON" + body


def new_building(c, **changes):
    r = c.post("/api/buildings", json=BUILDING | changes)
    assert r.status_code == 201, r.text
    return r.json()["id"]


# ------------------------------------------------------------ accounts


def test_register_login_logout(user):
    assert user.get("/api/auth/me").json()["email"] == "asha@example.com"
    token = user.cookies.get("suryamitra_session")
    assert user.post("/api/auth/logout").status_code == 204
    replay = TestClient(app, headers={"Authorization": f"Bearer {token}"})
    assert replay.get("/api/auth/me").status_code == 401, "a signed-out token must stop working"
    login = {"email": "ASHA@example.com", "password": "correct horse battery"}
    assert user.post("/api/auth/login", json=login).status_code == 200
    assert user.get("/api/auth/me").status_code == 200


def test_session_cookie_is_httponly(signup):
    r = signup("x@example.com").post("/api/auth/login", json={"email": "x@example.com", "password": "correct horse battery"})
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie


def test_bad_credentials_and_duplicates(user, client):
    assert client.post("/api/auth/login", json={"email": "asha@example.com", "password": "nope"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "ghost@example.com", "password": "nope"}).status_code == 401
    dup = {"full_name": "B", "email": "asha@example.com", "password": "another long one"}
    assert client.post("/api/auth/register", json=dup).status_code == 409
    assert client.post("/api/auth/register", json=dup | {"email": "b@example.com", "password": "short"}).status_code == 422


def test_login_is_rate_limited(user, client):
    codes = [client.post("/api/auth/login", json={"email": "asha@example.com", "password": "no"}).status_code for _ in range(11)]
    assert codes[-1] == 429


def test_password_reset_is_single_use(user, client, caplog):
    old = client.post("/api/auth/forgot-password", json={"email": "nobody@example.com"}).json()
    assert "reset-password" not in caplog.text
    assert client.post("/api/auth/forgot-password", json={"email": "asha@example.com"}).json() == old
    match = re.search(r"token=(\S+)", caplog.text)
    assert match
    body = {"token": match[1], "password": "a brand new password"}
    assert client.post("/api/auth/reset-password", json=body).status_code == 204
    assert client.post("/api/auth/reset-password", json=body).status_code == 400
    assert user.get("/api/auth/me").status_code == 401, "old sessions end after a reset"


def test_one_reset_ends_every_other_reset_link(user, client, caplog):
    for _ in range(2):
        client.post("/api/auth/forgot-password", json={"email": "asha@example.com"})
    first, second = re.findall(r"token=(\S+)", caplog.text)
    new = "a brand new password"
    assert client.post("/api/auth/reset-password", json={"token": second, "password": new}).status_code == 204
    assert client.post("/api/auth/reset-password", json={"token": first, "password": new}).status_code == 400


def test_login_limit_holds_when_the_address_changes(user, client, monkeypatch):
    n = iter(range(1000))
    monkeypatch.setattr(security, "client_ip", lambda _: f"10.0.0.{next(n)}")
    monkeypatch.setattr(security, "verify_password", lambda *_: False)
    codes = [client.post("/api/auth/login", json={"email": "asha@example.com", "password": "no"}).status_code for _ in range(51)]
    assert codes[0] == 401 and codes[-1] == 429


def test_environment_typo_is_refused(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "prod")
    with pytest.raises(ValidationError):
        Settings()  # type: ignore[call-arg]


def test_private_files_are_never_cached(user):
    b = new_building(user)
    i = user.post(f"/api/buildings/{b}/images", files={"file": ("a.jpg", photo())}).json()["id"]
    assert user.get(f"/api/images/{i}/file").headers["cache-control"] == "no-store"


def test_oversized_upload_is_refused_before_it_is_read(client):
    r = client.post("/api/contact", content=b"x", headers={"Content-Length": str(10**9)})
    assert r.status_code == 413


def test_stalled_job_does_not_block_the_building(user, sessions):
    b = new_building(user)
    with sessions() as db:
        owner = db.get(models.Building, b).user_id
        db.add(models.ReconstructionJob(user_id=owner, building_id=b, status="running",
                                        updated_at=security.utcnow() - timedelta(hours=11)))
        db.commit()
    assert user.get(f"/api/buildings/{b}/jobs").json()[0]["status"] == "failed"
    assert user.post(f"/api/buildings/{b}/jobs").status_code == 201


def test_forged_cross_site_request_is_blocked(user):
    del user.headers["X-Requested-With"]
    assert user.post("/api/buildings", json=BUILDING).status_code == 403


def test_admin_only(user, signup, sessions):
    assert user.get("/api/admin/users").status_code == 403
    admin = signup("admin@example.com")
    with sessions() as db:
        db.query(models.User).filter_by(email="admin@example.com").one().role = "admin"
        db.commit()
    assert admin.get("/api/admin/users").json()["total"] == 2
    target = user.get("/api/auth/me").json()["id"]
    assert admin.patch(f"/api/admin/users/{target}", json={"is_active": False}).status_code == 200
    assert user.get("/api/auth/me").status_code == 401


@pytest.mark.parametrize("path", [
    "/buildings", "/ml/predictions", "/energy/records", "/reports", "/dashboard", "/settings", "/finance/analyses",
    "/recommendations", "/ml/solar-health-results", "/weather?lat=23&lon=72",
])
def test_private_routes_need_sign_in(client, path):
    assert client.get("/api" + path).status_code == 401


# ------------------------------------------------------------ ownership


def test_users_cannot_reach_each_others_data(user, signup, features):
    other = signup("ravi@example.com")
    b = new_building(user)
    img = user.post(f"/api/buildings/{b}/images", files={"file": ("a.jpg", photo())}).json()["id"]
    pred = user.post("/api/ml/solar-prediction", json={"features": features}).json()["prediction_id"]
    rec = user.post("/api/energy/records", json={"record_date": "2026-01-01", "consumption_kwh": 9}).json()["id"]
    rep = user.post("/api/reports", json={"title": "R", "period_start": "2026-01-01", "period_end": "2026-01-31"}).json()["id"]
    job = user.post(f"/api/buildings/{b}/jobs").json()["id"]
    for method, path, body in [
        ("GET", f"/buildings/{b}", None), ("PUT", f"/buildings/{b}", BUILDING), ("DELETE", f"/buildings/{b}", None),
        ("GET", f"/buildings/{b}/images", None), ("GET", f"/images/{img}/file", None), ("DELETE", f"/images/{img}", None),
        ("GET", f"/buildings/{b}/model", None), ("GET", f"/buildings/{b}/jobs", None), ("GET", f"/jobs/{job}", None),
        ("POST", f"/jobs/{job}/retry", None), ("PATCH", f"/ml/predictions/{pred}", {"actual_kwh": 1}),
        ("DELETE", f"/ml/predictions/{pred}", None), ("DELETE", f"/energy/records/{rec}", None),
        ("GET", f"/reports/{rep}/csv", None), ("DELETE", f"/reports/{rep}", None),
        ("POST", "/ml/solar-prediction", {"features": features, "building_id": b}),
        ("POST", "/energy/records", {"record_date": "2026-01-01", "consumption_kwh": 1, "building_id": b}),
        ("PUT", "/settings", {"default_building_id": b}),
    ]:
        assert other.request(method, "/api" + path, json=body).status_code == 404, f"{method} {path}"
    assert other.get("/api/buildings").json() == []
    assert other.get("/api/ml/predictions").json() == []


# ------------------------------------------------------------ buildings and files


def test_building_lifecycle(user, tmp_path):
    b = new_building(user)
    assert user.put(f"/api/buildings/{b}", json=BUILDING | {"name": "Renamed"}).json()["name"] == "Renamed"
    assert user.post("/api/buildings", json=BUILDING | {"roof_length_m": -1}).status_code == 422
    r = user.post(f"/api/buildings/{b}/images", files={"file": ("../../evil.jpg", photo())}, data={"view": "front"})
    assert r.status_code == 201 and "storage_key" not in r.json()
    assert user.get(f"/api/images/{r.json()['id']}/file").headers["content-type"] == "image/jpeg"
    assert len(list(tmp_path.iterdir())) == 1
    assert user.delete(f"/api/buildings/{b}").status_code == 204
    assert list(tmp_path.iterdir()) == [], "files go with the building"


def test_upload_validation(user):
    b = new_building(user)
    send = lambda data, name="a.jpg": user.post(f"/api/buildings/{b}/images", files={"file": (name, data)}).status_code  # noqa: E731
    assert send(b"<script>alert(1)</script>") == 422
    assert send(photo((100, 100))) == 422
    assert send(b"\xff\xd8" + b"0" * (12 * 1024 * 1024 + 1)) == 413
    model = lambda data: user.post(f"/api/buildings/{b}/model", files={"file": ("m.glb", data)}).status_code  # noqa: E731
    assert model(b"not a model, just some text here") == 422
    assert model(glb()) == 200
    assert user.get(f"/api/buildings/{b}/model").content == glb()


def test_reconstruction_never_claims_success(user, monkeypatch):
    from app.services import reconstruction

    b = new_building(user)
    job = user.post(f"/api/buildings/{b}/jobs").json()
    assert job["status"] == "failed" and "at least 8" in job["message"]
    data = photo()
    for _ in range(8):
        user.post(f"/api/buildings/{b}/images", files={"file": ("a.jpg", data)})
    monkeypatch.setattr(reconstruction, "missing_tools", lambda: ["COLMAP or Meshroom", "a Redis job queue"])
    job = user.post(f"/api/jobs/{job['id']}/retry").json()
    assert job["status"] == "needs_external_processing" and job["attempts"] == 2
    assert not job["has_output"] and "COLMAP" in job["message"]
    assert user.post(f"/api/jobs/{job['id']}/approve").status_code == 409


# ------------------------------------------------------------ models


def test_prediction_matches_the_native_model(user, features):
    from catboost import CatBoostRegressor

    from app.ml.registry import ML_DIR

    native = CatBoostRegressor()
    native.load_model(str(ML_DIR / "solar_prediction" / "model.cbm"))
    expected = native.predict([[features[n] for n in native.feature_names_]])[0]
    shuffled = dict(reversed(features.items()))
    r = user.post("/api/ml/solar-prediction", json={"features": shuffled}).json()
    assert r["predicted_kwh"] == pytest.approx(expected, abs=1e-3)
    assert r["unit"] == "kWh" and r["demo"] is False and r["model"]["version"] and r["timestamp"]
    row = user.get("/api/ml/predictions").json()[0]
    assert row["id"] == r["prediction_id"] and row["actual_kwh"] is None
    assert user.patch(f"/api/ml/predictions/{row['id']}", json={"actual_kwh": 200}).json()["actual_kwh"] == 200


def test_anonymous_prediction_is_not_saved(client, features):
    assert client.post("/api/ml/solar-prediction", json={"features": features}).json()["prediction_id"] is None


@pytest.mark.parametrize(("change", "field"), [
    ({"extra": 1}, "extra"), ({"circle": 5}, "circle"), ({"circle": " "}, "circle"), ({"sanc_load": "5"}, "sanc_load"),
    ({"sanc_load": True}, "sanc_load"), ({"sanc_load": None}, "sanc_load"), ({"posting_month": 13}, "posting_month"),
    ({"posting_day": 1.5}, "posting_day"), ({"tot_exp_units_kwh": -1}, "tot_exp_units_kwh"),
])
def test_prediction_rejects_bad_features(client, features, change, field):
    r = client.post("/api/ml/solar-prediction", json={"features": features | change})
    assert r.status_code == 422 and [e["field"] for e in r.json()["errors"]] == [field]


def test_prediction_rejects_missing_and_allows_known_blanks(client, features):
    assert client.post("/api/ml/solar-prediction", json={"features": features | {"net_meter_age_days": None}}).status_code == 200
    del features["mru"]
    assert client.post("/api/ml/solar-prediction", json={"features": features}).json()["errors"][0]["field"] == "mru"


def test_changed_model_file_is_refused(tmp_path):
    from app.ml.registry import ModelUnavailable, load_artifact

    (tmp_path / "model.pkl").write_bytes(b"tampered")
    with pytest.raises(ModelUnavailable, match="checksum"):
        load_artifact(tmp_path, {"model_path": "model.pkl", "sha256": "0" * 64, "artifact_format": "joblib"})
    with pytest.raises(ModelUnavailable, match="missing"):
        load_artifact(tmp_path, {"model_path": "gone.pkl", "sha256": "", "artifact_format": "joblib"})


def test_demos_need_simulation_mode(client):
    roof = {"roof_area_m2": 100, "obstruction_fraction": 0.25}
    assert client.post("/api/ml/roof-detection", json=roof).status_code == 409
    r = client.post("/api/ml/roof-detection", json=roof | {"simulation": True}).json()
    assert r["usable_area_m2"] == 75 and r["demo"] is True
    health = {"expected_kwh": 100, "simulation": True}
    for actual, status in ((100, "normal"), (120, "normal"), (80, "attention_required"), (50, "significant_deviation")):
        r = client.post("/api/ml/solar-health", json=health | {"actual_kwh": actual}).json()
        assert r["status"] == status and r["demo"] is True and r["deviation_pct"] == pytest.approx(actual - 100)


def test_model_files_are_not_public(client):
    for m in client.get("/api/ml/models").json():
        assert m["status"] == "ready" and "model_path" not in m
    assert client.get("/api/ml/solar_prediction/model.cbm").status_code == 404


# ------------------------------------------------------------ solar, energy, finance


LAYOUT = {"latitude": 23.02, "longitude": 72.57, "roof_length_m": 12, "roof_width_m": 9}


def optimise(client, **changes):
    r = client.post("/api/solar/optimise", json=LAYOUT | changes)
    assert r.status_code == 200, r.text
    return r.json()


def test_layout_fits_the_roof_without_overlaps(client):
    r = optimise(client, panel_tilt_deg=20)
    grid, panels = r["layout"], r["layout"]["panels"]
    assert r["panel_count"] == len(panels) > 0
    depth = grid["slope_m"] * np.cos(np.radians(20))
    for i, p in enumerate(panels):
        assert abs(p["x"]) + grid["across_m"] / 2 <= 6 - 0.5 + 1e-3
        assert abs(p["y"]) + depth / 2 <= 4.5 - 0.5 + 1e-3
        for q in panels[i + 1 :]:
            assert abs(p["x"] - q["x"]) >= grid["across_m"] - 1e-3 or abs(p["y"] - q["y"]) >= depth - 1e-3


def test_layout_responds_to_inputs(client):
    base = optimise(client)
    assert optimise(client, obstructions=[{"x": 0, "y": 0, "width": 3, "depth": 3}])["panel_count"] < base["panel_count"]
    assert optimise(client, shading_loss_pct=50)["annual_kwh"] < base["annual_kwh"]
    assert optimise(client, max_panels=4)["panel_count"] == 4
    assert optimise(client, roof_length_m=1.2, roof_width_m=1.2)["panel_count"] == 0
    assert optimise(client, roof_area_m2=54)["panel_count"] <= base["panels_that_fit"] / 2
    south, north = base["annual_kwh"], optimise(client, roof_orientation_deg=0)["annual_kwh"]
    assert south > north
    assert 1000 < base["specific_yield_kwh_per_kw"] < 1900


def test_sun_position_is_physical(client):
    q = "/api/solar/day?lat=23.02&lon=72.57&capacity_kw=5&day="
    june, dec = client.get(q + "2026-06-21").json(), client.get(q + "2026-12-21").json()
    assert max(p["elevation"] for p in june["points"]) > 87  # half-hourly samples miss exact noon
    assert 42 < max(p["elevation"] for p in dec["points"]) < 45
    assert all(p["kw"] == 0 for p in june["points"] if p["elevation"] < 0)
    assert client.get(q + "2026-06-21&sky=rain").json()["total_kwh"] < june["total_kwh"] / 2


def test_energy_flows_balance(client):
    body = {"latitude": 23.02, "longitude": 72.57, "day": "2026-03-21", "capacity_kw": 5, "daily_consumption_kwh": 15,
            "battery_kwh": 5}
    r = client.post("/api/energy/simulate", json=body).json()
    for h in r["hours"]:
        assert h["solar"] == pytest.approx(h["self_used"] + h["charge"] + h["export"], abs=0.005)
        assert h["load"] == pytest.approx(h["self_used"] + h["discharge"] + h["import"], abs=0.005)
        assert min(h[k] for k in ("charge", "discharge", "export", "import")) >= 0
        assert 9.9 <= h["soc_pct"] <= 100


def test_finance(client):
    body = {"capacity_kw": 3, "annual_generation_kwh": 4000, "cost_per_kw": 50000, "tariff_per_kwh": 10,
            "export_credit_per_kwh": 0,
            "self_consumption_pct": 100, "tariff_escalation_pct": 0, "degradation_pct": 0, "discount_rate_pct": 0, "years": 10}
    r = client.post("/api/finance/analyse", json=body).json()
    assert r["net_cost"] == 150000 and r["first_year_saving"] == 40000 and r["payback_years"] == 3.8
    assert r["net_present_value"] == 250000 and 20 < r["irr_pct"] < 26
    assert client.post("/api/finance/analyse", json=body | {"tariff_per_kwh": 0.1}).json()["payback_years"] is None


def test_records_dashboard_report(user):
    assert user.get("/api/dashboard").json()["last_30_days"]["totals"]["consumption_kwh"] is None, "no invented zeros"
    today = date.today().isoformat()
    assert user.post("/api/energy/records", json={"record_date": "2090-01-01", "consumption_kwh": 1}).status_code == 422
    user.post("/api/energy/records", json={"record_date": today, "consumption_kwh": 12, "solar_generation_kwh": 20})
    user.post("/api/energy/grid-transactions", json={"record_date": today, "direction": "export", "energy_kwh": 10,
                                                  "rate_per_kwh": 2})
    user.put("/api/settings", json={"tariff_per_kwh": 7})
    totals = user.get("/api/dashboard").json()["last_30_days"]["totals"]
    assert totals["estimated_saving"] == 10 * 7 + 10 * 2 and totals["import_kwh"] is None
    rep = user.post("/api/reports", json={"title": "=HYPERLINK(1)", "period_start": today, "period_end": today}).json()
    text = user.get(f"/api/reports/{rep['id']}/csv").text
    assert "'=HYPERLINK" in text and "12.0" in text


def test_saving_never_credits_more_solar_than_the_home_used(user):
    today = date.today().isoformat()
    user.put("/api/settings", json={"tariff_per_kwh": 7})
    user.post("/api/energy/records", json={"record_date": today, "consumption_kwh": 14.5, "solar_generation_kwh": 19})

    def saving():
        return user.get("/api/dashboard").json()["last_30_days"]["totals"]["estimated_saving"]

    assert saving() == 101.5, "no export recorded, so capped at the 14.5 kWh the home used"
    user.post("/api/energy/grid-transactions", json={"record_date": today, "direction": "import", "energy_kwh": 4,
                                                  "rate_per_kwh": 7})
    assert saving() == 73.5, "4 of those units were bought"


def test_recommendations_use_evidence_and_keep_choices(user):
    assert user.post("/api/recommendations/refresh").json() == []
    base = {"watts": 1500, "hours_per_day": 1, "category": "laundry", "daytime_share_pct": 10}
    user.post("/api/energy/appliances", json=base | {"name": "Washing machine"})
    r = user.post("/api/recommendations/refresh").json()
    assert [x["rule"] for x in r] == ["shift_load"] and r[0]["evidence"]["monthly_kwh"] == 45
    user.patch(f"/api/recommendations/{r[0]['id']}", json={"status": "dismissed"})
    assert user.post("/api/recommendations/refresh").json()[0]["status"] == "dismissed"


def test_weather_failure_is_reported_not_invented(user, monkeypatch):
    import httpx

    from app.services import weather

    def fail(*a, **k):
        raise httpx.ConnectError("offline")

    monkeypatch.setattr(weather.httpx, "get", fail)
    r = user.get("/api/weather?lat=23.02&lon=72.57")
    assert r.status_code == 503 and "current" not in r.json()


def test_contact(client):
    ok = {"name": "A", "email": "a@example.com", "message": "Hello there, a question."}
    assert client.post("/api/contact", json=ok).status_code == 201
    assert client.post("/api/contact", json=ok | {"message": "hi"}).status_code == 422
