"""Live weather from Open-Meteo. If the provider fails, the caller is told; nothing is made up."""
import logging
from datetime import timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import utcnow
from app.models import WeatherSnapshot

log = logging.getLogger(__name__)
URL = "https://api.open-meteo.com/v1/forecast"
FRESH, STALE_LIMIT = timedelta(minutes=15), timedelta(hours=3)


class WeatherUnavailable(Exception):
    pass


def fetch(lat: float, lon: float) -> dict:
    params = {
        "latitude": lat,
        "longitude": lon,
        "timezone": "Asia/Kolkata",
        "forecast_days": 3,
        "current": "temperature_2m,relative_humidity_2m,cloud_cover,wind_speed_10m,precipitation,shortwave_radiation",
        "hourly": "temperature_2m,precipitation_probability,cloud_cover,shortwave_radiation",
        "daily": "sunrise,sunset,shortwave_radiation_sum,precipitation_probability_max",
    }
    try:
        r = httpx.get(URL, params=params, timeout=8)
        r.raise_for_status()
        data = r.json()
        return {k: data[k] for k in ("current", "current_units", "hourly", "hourly_units", "daily", "daily_units")}
    except (httpx.HTTPError, ValueError, KeyError) as e:
        log.warning("Weather provider failed: %s", type(e).__name__)
        raise WeatherUnavailable from e


def get_weather(db: Session, lat: float, lon: float) -> dict:
    # Two decimals (about 1 km) is plenty for weather and avoids sending an exact home location.
    lat, lon = round(lat, 2), round(lon, 2)
    key = f"{lat:.2f},{lon:.2f}"
    snap = db.scalar(select(WeatherSnapshot).where(WeatherSnapshot.location_key == key))
    now = utcnow()
    stale = False
    if not snap or now - snap.fetched_at > FRESH:
        try:
            payload = fetch(lat, lon)
        except WeatherUnavailable:
            if not snap or now - snap.fetched_at > STALE_LIMIT:
                raise
            stale = True
        else:
            if not snap:
                snap = WeatherSnapshot(location_key=key, provider="Open-Meteo")
                db.add(snap)
            snap.fetched_at, snap.payload = now, payload
            try:
                db.commit()
            except IntegrityError:  # another request cached the same place first
                db.rollback()
                return {"provider": "Open-Meteo", "fetched_at": now, "stale": False, **payload}
    return {"provider": snap.provider, "fetched_at": snap.fetched_at, "stale": stale, **snap.payload}
