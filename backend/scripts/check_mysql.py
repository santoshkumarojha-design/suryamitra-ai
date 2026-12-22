"""Exercise the real API against the configured MySQL schema, then remove the test accounts it made.

    python scripts/check_mysql.py
"""
import secrets
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import delete, func, select, text  # noqa: E402

from app import models  # noqa: E402
from app.core.db import Base, get_engine, session_factory  # noqa: E402
from app.main import app  # noqa: E402

HOUSE = {
    "name": "MySQL check", "building_type": "rcc_flat", "city": "Ahmedabad", "latitude": 23.02, "longitude": 72.57,
    "height_m": 7, "floors": 2, "roof_type": "flat", "roof_area_m2": 108, "roof_length_m": 12, "roof_width_m": 9,
    "roof_orientation_deg": 180, "roof_tilt_deg": 0,
}
tag = secrets.token_hex(6)
emails = [f"check-{tag}-{n}@example.com" for n in "ab"]


def expect(label: str, ok: bool) -> None:
    print(("ok    " if ok else "FAIL  ") + label)
    if not ok:
        raise SystemExit(1)


def main() -> None:
    with get_engine().connect() as c:
        print("MySQL", c.execute(text("SELECT VERSION()")).scalar(), "schema", c.execute(text("SELECT DATABASE()")).scalar())
    with TestClient(app, headers={"X-Requested-With": "check"}) as public:
        expect("database health", public.get("/api/health/db").json()["status"] == "ok")
        people = []
        for e in emails:
            c = TestClient(app, headers={"X-Requested-With": "check"})
            body = {"full_name": "Check", "email": e, "password": secrets.token_urlsafe(16)}
            expect("register", c.post("/api/auth/register", json=body).status_code == 201)
            expect("duplicate email refused", c.post("/api/auth/register", json=body).status_code == 409)
            people.append(c)
        a, b = people
        house = a.post("/api/buildings", json=HOUSE).json()["id"]
        expect("other user cannot open the building", b.get(f"/api/buildings/{house}").status_code == 404)
        for path, body in {
            "/energy/records": {"consumption_kwh": 10, "solar_generation_kwh": 14, "note": "धूप ☀"},
            "/energy/battery-records": {"charge_kwh": 2, "discharge_kwh": 1},
            "/energy/grid-transactions": {"direction": "export", "energy_kwh": 4, "rate_per_kwh": 2.5},
        }.items():
            r = a.post("/api" + path, json={"record_date": date.today().isoformat(), "building_id": house} | body)
            expect(f"create {path}", r.status_code == 201)
        expect("unicode survives", a.get("/api/energy/records").json()[0]["note"] == "धूप ☀")
        r = a.post(f"/api/buildings/{house}/panel-configurations", json={"name": "A", "inputs": {
            k: HOUSE[k] for k in ("latitude", "longitude", "roof_length_m", "roof_width_m")}})
        expect("save layout", r.status_code == 201)
        r = a.post("/api/ml/solar-health", json={"expected_kwh": 10, "actual_kwh": 5, "simulation": True, "building_id": house})
        expect("save health result", r.status_code == 200)
        expect("recommendations", len(a.post("/api/recommendations/refresh").json()) > 0)
        day = date.today().isoformat()
        expect("report", a.post("/api/reports", json={"title": "R", "period_start": day, "period_end": day}).status_code == 201)
        expect("dashboard", a.get("/api/dashboard").json()["last_30_days"]["totals"]["export_kwh"] == 4)
        expect("delete building", a.delete(f"/api/buildings/{house}").status_code == 204)
        expect("records outlive the building", a.get("/api/energy/records").json()[0]["building_id"] is None)


def cleanup() -> None:
    with session_factory()() as db:
        ids = list(db.scalars(select(models.User.id).where(models.User.email.in_(emails))))
        db.execute(delete(models.User).where(models.User.id.in_(ids)))
        db.commit()
        left = sum(
            db.scalar(select(func.count()).select_from(t).where(t.c.user_id.in_(ids))) or 0
            for t in Base.metadata.sorted_tables if "user_id" in t.c
        )
        expect("test accounts and all their rows removed", left == 0)


if __name__ == "__main__":
    try:
        main()
    finally:
        cleanup()
