"""Database tables. Every private table carries user_id so ownership can be enforced in one place."""
from datetime import date, datetime
from typing import Any

from sqlalchemy import JSON, Boolean, CheckConstraint, Date, DateTime, Float, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, declared_attr, mapped_column, relationship

from app.core.db import Base
from app.core.security import utcnow


def one_of(column: str, *values: str) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class Timestamped:
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Owned(Timestamped):
    id: Mapped[int] = mapped_column(primary_key=True)

    @declared_attr
    def user_id(cls) -> Mapped[int]:
        return mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)


class OptionalBuilding:
    @declared_attr
    def building_id(cls) -> Mapped[int | None]:
        return mapped_column(ForeignKey("buildings.id", ondelete="SET NULL"), index=True)


# ---------------------------------------------------------------- accounts


class User(Timestamped, Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint(one_of("role", "user", "admin"), name="ck_users_role"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(16), default="user")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    token_version: Mapped[int] = mapped_column(default=0)

    profile: Mapped["UserProfile"] = relationship(cascade="all, delete-orphan", passive_deletes=True, lazy="joined")
    settings: Mapped["UserSettings"] = relationship(cascade="all, delete-orphan", passive_deletes=True)


class UserProfile(Base):
    __tablename__ = "user_profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    full_name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str | None] = mapped_column(String(20))
    city: Mapped[str | None] = mapped_column(String(80))
    state: Mapped[str | None] = mapped_column(String(80))


class UserSettings(Base):
    __tablename__ = "user_settings"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    tariff_per_kwh: Mapped[float | None] = mapped_column(Float)
    export_credit_per_kwh: Mapped[float | None] = mapped_column(Float)
    grid_emission_kg_per_kwh: Mapped[float | None] = mapped_column(Float)
    default_building_id: Mapped[int | None] = mapped_column(ForeignKey("buildings.id", ondelete="SET NULL"))
    reduce_motion: Mapped[bool] = mapped_column(Boolean, default=False)


class PasswordResetToken(Owned, Base):
    __tablename__ = "password_reset_tokens"

    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    used_at: Mapped[datetime | None] = mapped_column(DateTime)


class RevokedToken(Base):
    __tablename__ = "revoked_tokens"

    jti: Mapped[str] = mapped_column(String(32), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)


# ---------------------------------------------------------------- buildings


class Building(Owned, Base):
    __tablename__ = "buildings"
    __table_args__ = (
        CheckConstraint("latitude BETWEEN -90 AND 90", name="ck_buildings_latitude"),
        CheckConstraint("longitude BETWEEN -180 AND 180", name="ck_buildings_longitude"),
        CheckConstraint("roof_length_m > 0 AND roof_width_m > 0 AND roof_area_m2 > 0", name="ck_buildings_roof"),
    )

    name: Mapped[str] = mapped_column(String(120))
    building_type: Mapped[str] = mapped_column(String(32))
    address: Mapped[str | None] = mapped_column(String(255))
    city: Mapped[str] = mapped_column(String(80))
    latitude: Mapped[float]
    longitude: Mapped[float]
    height_m: Mapped[float]
    floors: Mapped[int]
    roof_type: Mapped[str] = mapped_column(String(16))
    roof_area_m2: Mapped[float]
    roof_length_m: Mapped[float]
    roof_width_m: Mapped[float]
    roof_orientation_deg: Mapped[float]
    roof_tilt_deg: Mapped[float]
    model_storage_key: Mapped[str | None] = mapped_column(String(120))
    model_source: Mapped[str | None] = mapped_column(String(32))
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class BuildingImage(Owned, Base):
    __tablename__ = "building_images"
    __table_args__ = (
        CheckConstraint(one_of("view", "front", "back", "left", "right", "rooftop", "angled"), name="ck_images_view"),
    )

    building_id: Mapped[int] = mapped_column(ForeignKey("buildings.id", ondelete="CASCADE"), index=True)
    view: Mapped[str] = mapped_column(String(16))
    original_name: Mapped[str] = mapped_column(String(255))
    storage_key: Mapped[str] = mapped_column(String(120), unique=True)
    content_type: Mapped[str] = mapped_column(String(32))
    size_bytes: Mapped[int]
    width: Mapped[int]
    height: Mapped[int]


JOB_STATUSES = ("queued", "running", "needs_external_processing", "awaiting_review", "completed", "failed")


class ReconstructionJob(Owned, Base):
    __tablename__ = "reconstruction_jobs"
    __table_args__ = (
        CheckConstraint(one_of("status", *JOB_STATUSES), name="ck_jobs_status"),
        CheckConstraint("progress BETWEEN 0 AND 100", name="ck_jobs_progress"),
    )

    building_id: Mapped[int] = mapped_column(ForeignKey("buildings.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(32), default="queued")
    stage: Mapped[str] = mapped_column(String(32), default="image_validation")
    progress: Mapped[int] = mapped_column(default=0)
    attempts: Mapped[int] = mapped_column(default=1)
    message: Mapped[str | None] = mapped_column(Text)
    details: Mapped[Any | None] = mapped_column(JSON)
    output_storage_key: Mapped[str | None] = mapped_column(String(120))
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class PanelConfiguration(Owned, Base):
    __tablename__ = "panel_configurations"

    building_id: Mapped[int] = mapped_column(ForeignKey("buildings.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    panel_count: Mapped[int]
    capacity_kw: Mapped[float]
    inputs: Mapped[Any] = mapped_column(JSON)
    results: Mapped[Any] = mapped_column(JSON)


# ---------------------------------------------------------------- machine learning


class SolarPrediction(OptionalBuilding, Owned, Base):
    __tablename__ = "solar_predictions"
    __table_args__ = (Index("ix_solar_predictions_user_created", "user_id", "created_at"),)

    label: Mapped[str | None] = mapped_column(String(80))
    features: Mapped[Any] = mapped_column(JSON)
    predicted_kwh: Mapped[float]
    actual_kwh: Mapped[float | None]
    model_name: Mapped[str] = mapped_column(String(80))
    model_version: Mapped[str] = mapped_column(String(80))


class RoofDetection(OptionalBuilding, Owned, Base):
    __tablename__ = "roof_detections"

    inputs: Mapped[Any] = mapped_column(JSON)
    result: Mapped[Any] = mapped_column(JSON)
    is_demo: Mapped[bool] = mapped_column(Boolean)
    model_version: Mapped[str] = mapped_column(String(80))


class SolarHealthResult(OptionalBuilding, Owned, Base):
    __tablename__ = "solar_health_results"

    expected_kwh: Mapped[float]
    actual_kwh: Mapped[float]
    deviation_pct: Mapped[float]
    status: Mapped[str] = mapped_column(String(32))
    result: Mapped[Any] = mapped_column(JSON)
    is_demo: Mapped[bool] = mapped_column(Boolean)
    model_version: Mapped[str] = mapped_column(String(80))


class ModelRegistryEntry(Base):
    __tablename__ = "model_registry"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    model_type: Mapped[str] = mapped_column(String(64))
    version: Mapped[str] = mapped_column(String(80))
    is_demo: Mapped[bool] = mapped_column(Boolean)
    status: Mapped[str] = mapped_column(String(16))
    sha256: Mapped[str | None] = mapped_column(String(64))
    info: Mapped[Any] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


# ---------------------------------------------------------------- energy


class Appliance(OptionalBuilding, Owned, Base):
    __tablename__ = "appliances"
    __table_args__ = (CheckConstraint("hours_per_day BETWEEN 0 AND 24", name="ck_appliances_hours"),)

    name: Mapped[str] = mapped_column(String(80))
    category: Mapped[str] = mapped_column(String(32))
    watts: Mapped[float]
    quantity: Mapped[int]
    hours_per_day: Mapped[float]
    days_per_month: Mapped[int]
    daytime_share_pct: Mapped[float]


class EnergyRecord(OptionalBuilding, Owned, Base):
    __tablename__ = "energy_records"
    __table_args__ = (Index("ix_energy_records_user_date", "user_id", "record_date"),)

    record_date: Mapped[date] = mapped_column(Date)
    consumption_kwh: Mapped[float]
    solar_generation_kwh: Mapped[float | None]
    note: Mapped[str | None] = mapped_column(String(255))


class BatteryRecord(OptionalBuilding, Owned, Base):
    __tablename__ = "battery_records"

    record_date: Mapped[date] = mapped_column(Date)
    charge_kwh: Mapped[float]
    discharge_kwh: Mapped[float]
    state_of_charge_pct: Mapped[float | None]


class GridTransaction(OptionalBuilding, Owned, Base):
    __tablename__ = "grid_transactions"
    __table_args__ = (CheckConstraint(one_of("direction", "import", "export"), name="ck_grid_direction"),)

    record_date: Mapped[date] = mapped_column(Date)
    direction: Mapped[str] = mapped_column(String(8))
    energy_kwh: Mapped[float]
    rate_per_kwh: Mapped[float]


# ---------------------------------------------------------------- insight


class WeatherSnapshot(Timestamped, Base):
    """Provider responses, cached so several users in one place share a request."""

    __tablename__ = "weather_snapshots"

    id: Mapped[int] = mapped_column(primary_key=True)
    location_key: Mapped[str] = mapped_column(String(32), unique=True)
    provider: Mapped[str] = mapped_column(String(32))
    fetched_at: Mapped[datetime] = mapped_column(DateTime)
    payload: Mapped[Any] = mapped_column(JSON)


class Recommendation(OptionalBuilding, Owned, Base):
    __tablename__ = "recommendations"
    __table_args__ = (CheckConstraint(one_of("status", "open", "done", "dismissed"), name="ck_recommendations_status"),)

    rule: Mapped[str] = mapped_column(String(64))
    title: Mapped[str] = mapped_column(String(160))
    body: Mapped[str] = mapped_column(Text)
    evidence: Mapped[Any] = mapped_column(JSON)
    priority: Mapped[str] = mapped_column(String(8))
    status: Mapped[str] = mapped_column(String(16), default="open")


class FinancialAnalysis(OptionalBuilding, Owned, Base):
    __tablename__ = "financial_analyses"

    name: Mapped[str] = mapped_column(String(80))
    inputs: Mapped[Any] = mapped_column(JSON)
    results: Mapped[Any] = mapped_column(JSON)


class Report(OptionalBuilding, Owned, Base):
    __tablename__ = "reports"

    title: Mapped[str] = mapped_column(String(120))
    period_start: Mapped[date] = mapped_column(Date)
    period_end: Mapped[date] = mapped_column(Date)
    data: Mapped[Any] = mapped_column(JSON)


class ContactMessage(Timestamped, Base):
    __tablename__ = "contact_messages"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(254))
    message: Mapped[str] = mapped_column(Text)
