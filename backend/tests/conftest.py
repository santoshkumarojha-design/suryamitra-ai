"""Tests run on an in-memory database so they never touch gov_project.

scripts/check_mysql.py exercises the same API against the real MySQL schema.
"""
import os

os.environ["JWT_SECRET"] = "test-only-secret-that-is-long-enough-123456"
os.environ["ENVIRONMENT"] = "test"
os.environ["REDIS_URL"] = ""

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, event  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

from app import models  # noqa: E402,F401
from app.core import security  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.core.db import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402

BUILDING = {
    "name": "Test house", "building_type": "rcc_flat", "city": "Ahmedabad", "latitude": 23.02, "longitude": 72.57,
    "height_m": 7, "floors": 2, "roof_type": "flat", "roof_area_m2": 108, "roof_length_m": 12, "roof_width_m": 9,
    "roof_orientation_deg": 180, "roof_tilt_deg": 0,
}


@pytest.fixture
def sessions(tmp_path, monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    event.listen(engine, "connect", lambda c, _: c.execute("PRAGMA foreign_keys=ON"))
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)

    def override():
        with factory() as db:
            yield db

    app.dependency_overrides[get_db] = override
    monkeypatch.setattr(get_settings(), "upload_dir", tmp_path)
    for limiter in (security.auth_limiter, security.account_limiter, security.ml_limiter,
                    security.simulation_limiter, security.contact_limiter):
        limiter.reset()
    yield factory
    app.dependency_overrides.clear()
    engine.dispose()


@pytest.fixture
def client(sessions):
    # Not used as a context manager, so the startup hook (which opens MySQL) does not run.
    return TestClient(app, headers={"X-Requested-With": "test"})


@pytest.fixture
def signup(sessions):
    def make(email="asha@example.com"):
        c = TestClient(app, headers={"X-Requested-With": "test"})
        r = c.post("/api/auth/register", json={"full_name": "Asha", "email": email, "password": "correct horse battery"})
        assert r.status_code == 201, r.text
        return c

    return make


@pytest.fixture
def user(signup):
    return signup()


@pytest.fixture
def features():
    return {
        "circle": "EXAMPLE", "division": "EXAMPLE", "volt_lvl": 0.23, "sub_division": "EXAMPLE", "section": "EXAMPLE",
        "ucrate_cat": "EXAMPLE", "new_kva_kw_load_md": 5, "phase_supply_type": "1", "bill_load": 5, "sanc_load": 5,
        "sol_inst_pack": 3.3, "mru": "EXAMPLE", "portion": "EXAMPLE", "tot_imp_units_kwh": 200, "tot_imp_units_kvh": 210,
        "tot_exp_units_kwh": 150, "tot_exp_units_kvh": 160, "posting_year": 2025, "posting_month": 5, "posting_day": 15,
        "posting_dayofyear": 135, "posting_dayofweek": 3, "net_meter_age_days": 100, "gen_meter_age_days": 100,
        "net_meter_date_missing": 0, "gen_meter_date_missing": 0, "posting_date_missing": 0,
        "import_export_balance": 50, "import_export_kvah_balance": 50,
    }
