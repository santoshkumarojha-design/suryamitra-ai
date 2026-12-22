"""Sun position, simulated generation and panel layout, built on pvlib.

Everything here is a physics simulation with stated assumptions. It is separate from the CatBoost
model, which works from billing and meter data.
"""
import math
from datetime import date, datetime, timedelta
from typing import Literal

import numpy as np
import pandas as pd
import pvlib
from pydantic import BaseModel, Field

TZ = "Asia/Kolkata"
SkyScenario = Literal["clear", "cloudy", "rain"]

# Share of clear-sky global irradiance that reaches the ground. Illustrative, not measured.
SKY_FACTORS: dict[str, float] = {"clear": 1.0, "cloudy": 0.45, "rain": 0.18}
# Typical month-by-month sky factors used for the annual estimate (monsoon dip in Jun-Sep). Illustrative.
MONTHLY_SKY = [0.85, 0.87, 0.86, 0.84, 0.80, 0.62, 0.50, 0.52, 0.65, 0.80, 0.84, 0.84]
AMBIENT_C = 30.0
TEMP_COEFF = -0.0035


def sun_times(lat: float, lon: float, day: date) -> dict[str, str | None]:
    noon = pd.DatetimeIndex([pd.Timestamp(day, tz=TZ) + pd.Timedelta(hours=12)])
    t = pvlib.solarposition.sun_rise_set_transit_spa(noon, lat, lon).iloc[0]
    return {k: None if pd.isna(t[k]) else t[k].isoformat() for k in ("sunrise", "transit", "sunset")}


def _irradiance(lat: float, lon: float, times: pd.DatetimeIndex, sky: np.ndarray | float) -> pd.DataFrame:
    pos = pvlib.solarposition.get_solarposition(times, lat, lon)
    ghi = pvlib.clearsky.haurwitz(pos["apparent_zenith"])["ghi"] * sky
    split = pvlib.irradiance.erbs(ghi, pos["zenith"], times)
    return pd.DataFrame(
        {
            "ghi": ghi,
            "dni": split["dni"],
            "dhi": split["dhi"],
            "zenith": pos["apparent_zenith"],
            "azimuth": pos["azimuth"],
            "elevation": pos["apparent_elevation"],
        }
    ).fillna(0.0)


def _ac_kw(irr: pd.DataFrame, capacity_kw: float, tilt: float, azimuth: float, loss_pct: float) -> pd.DataFrame:
    poa = pvlib.irradiance.get_total_irradiance(
        tilt, azimuth, irr["zenith"], irr["azimuth"], irr["dni"], irr["ghi"], irr["dhi"], model="isotropic"
    )["poa_global"].fillna(0.0).clip(lower=0)
    cell = AMBIENT_C + poa * 0.03
    dc = capacity_kw * poa / 1000 * (1 + TEMP_COEFF * (cell - 25))
    return pd.DataFrame({"poa": poa, "ac_kw": (dc * (1 - loss_pct / 100)).clip(lower=0)})


def simulate_day(
    lat: float, lon: float, day: date, capacity_kw: float, tilt: float, azimuth: float,
    sky: str = "clear", loss_pct: float = 14,
) -> dict:
    start = pd.Timestamp(day, tz=TZ)
    times = pd.date_range(start, periods=48, freq="30min")
    irr = _irradiance(lat, lon, times, SKY_FACTORS[sky])
    out = _ac_kw(irr, capacity_kw, tilt, azimuth, loss_pct)
    columns = [irr["elevation"], irr["azimuth"], irr["ghi"], out["poa"], out["ac_kw"]]
    points = [
        {"time": t.strftime("%H:%M"), "elevation": round(e, 2), "azimuth": round(a, 2), "ghi": round(g, 1),
         "poa": round(p, 1), "kw": round(kw, 3)}
        for t, e, a, g, p, kw in zip(times, *(c.tolist() for c in columns), strict=True)
    ]
    return {
        "simulated": True,
        "date": day.isoformat(),
        "sky": sky,
        "sky_factor": SKY_FACTORS[sky],
        "total_kwh": round(sum(out["ac_kw"].tolist()) * 0.5, 2),
        "points": points,
        **sun_times(lat, lon, day),
    }


def _year_irradiance(lat: float, lon: float) -> tuple[pd.DataFrame, np.ndarray]:
    """One representative day (the 15th) per month, hourly, with the day count used to weight it."""
    stamps, sky, weights = [], [], []
    for m in range(1, 13):
        days = pd.Timestamp(2025, m, 1).days_in_month
        for h in range(24):
            stamps.append(pd.Timestamp(2025, m, 15, h, 30, tz=TZ))
            sky.append(MONTHLY_SKY[m - 1])
            weights.append(days)
    return _irradiance(lat, lon, pd.DatetimeIndex(stamps), np.array(sky)), np.array(weights)


def specific_yield(lat: float, lon: float, orientations: list[tuple[float, float]], loss_pct: float = 14) -> list[list[float]]:
    """Monthly kWh per installed kW for each (tilt, azimuth)."""
    irr, weights = _year_irradiance(lat, lon)
    result = []
    for tilt, azimuth in orientations:
        kwh = _ac_kw(irr, 1.0, tilt, azimuth, loss_pct)["ac_kw"].to_numpy() * weights
        result.append([float(v) for v in kwh.reshape(12, 24).sum(axis=1)])
    return result


class Rect(BaseModel):
    """A rectangle on the roof, centre point and size in metres, measured from the roof centre."""

    x: float
    y: float
    width: float = Field(gt=0)
    depth: float = Field(gt=0)


class LayoutInput(BaseModel):
    latitude: float = Field(ge=6, le=38)
    longitude: float = Field(ge=68, le=98)
    roof_length_m: float = Field(gt=0, le=200)
    roof_width_m: float = Field(gt=0, le=200)
    roof_area_m2: float | None = Field(None, gt=0, le=40000)
    roof_type: Literal["flat", "sloped"] = "flat"
    roof_orientation_deg: float = Field(180, ge=0, lt=360)
    roof_tilt_deg: float = Field(0, ge=0, le=60)
    panel_length_m: float = Field(2.28, gt=0.3, le=3)
    panel_width_m: float = Field(1.13, gt=0.3, le=2)
    panel_watts: float = Field(550, ge=50, le=1000)
    panel_tilt_deg: float = Field(15, ge=0, le=60)
    panel_spacing_m: float = Field(0.05, ge=0, le=5)
    edge_setback_m: float = Field(0.5, ge=0, le=5)
    shading_loss_pct: float = Field(5, ge=0, le=90)
    system_loss_pct: float = Field(14, ge=0, le=60)
    max_panels: int | None = Field(None, ge=1, le=5000)
    obstructions: list[Rect] = Field(default_factory=list, max_length=20)


def _row_gap(i: LayoutInput, slope_len: float) -> float:
    """Gap between tilted rows so they do not shade each other at 10:00 solar time on 21 December."""
    if i.roof_type == "sloped" or i.panel_tilt_deg == 0:
        return i.panel_spacing_m
    utc_noon = datetime(2025, 12, 21, 12) - timedelta(hours=i.longitude / 15)
    t = pd.DatetimeIndex([pd.Timestamp(utc_noon - timedelta(hours=2), tz="UTC")])
    track: pd.DataFrame = pvlib.solarposition.get_solarposition(t, i.latitude, i.longitude)  # type: ignore[assignment]
    sun = track.iloc[0]
    facing = math.cos(math.radians(sun["azimuth"] - i.roof_orientation_deg))
    shadow = slope_len * math.sin(math.radians(i.panel_tilt_deg)) / math.tan(math.radians(sun["apparent_elevation"]))
    return max(i.panel_spacing_m, shadow * max(facing, 0.0))


def _grid(i: LayoutInput, portrait: bool) -> dict:
    across, slope_len = (i.panel_width_m, i.panel_length_m) if portrait else (i.panel_length_m, i.panel_width_m)
    tilt = i.roof_tilt_deg if i.roof_type == "sloped" else i.panel_tilt_deg
    # On a sloped roof the width is measured along the slope, so panels take their full length there.
    depth = slope_len if i.roof_type == "sloped" else slope_len * math.cos(math.radians(tilt))
    gap = _row_gap(i, slope_len)
    usable_l, usable_w = i.roof_length_m - 2 * i.edge_setback_m, i.roof_width_m - 2 * i.edge_setback_m
    cols = max(0, math.floor((usable_l + i.panel_spacing_m) / (across + i.panel_spacing_m) + 1e-9))
    rows = max(0, math.floor((usable_w + gap) / (depth + gap) + 1e-9))
    x0 = -(cols * across + (cols - 1) * i.panel_spacing_m) / 2 + across / 2
    y0 = -(rows * depth + (rows - 1) * gap) / 2 + depth / 2
    panels = []
    for r in range(rows):
        for c in range(cols):
            x, y = x0 + c * (across + i.panel_spacing_m), y0 + r * (depth + gap)
            blocked = any(
                abs(x - o.x) < (across + o.width) / 2 and abs(y - o.y) < (depth + o.depth) / 2 for o in i.obstructions
            )
            if not blocked:
                panels.append({"x": round(x, 3), "y": round(y, 3)})
    return {"portrait": portrait, "across_m": across, "slope_m": slope_len, "row_gap_m": round(gap, 3), "panels": panels}


def optimise(i: LayoutInput) -> dict:
    best = max((_grid(i, True), _grid(i, False)), key=lambda g: len(g["panels"]))
    rect_area = i.roof_length_m * i.roof_width_m
    area = min(i.roof_area_m2 or rect_area, rect_area)
    fits = len(best["panels"])
    # An irregular roof is smaller than its bounding rectangle, so scale the count down to match.
    limit = math.floor(fits * area / rect_area + 1e-9)
    if i.max_panels:
        limit = min(limit, i.max_panels)
    best["panels"] = best["panels"][:limit]
    count = len(best["panels"])
    capacity = count * i.panel_watts / 1000
    tilt = i.roof_tilt_deg if i.roof_type == "sloped" else i.panel_tilt_deg
    azimuth = i.roof_orientation_deg

    tilts = [0, 5, 10, 15, 20, 25, 30, 35, 40]
    directions = [("North", 0), ("East", 90), ("South-east", 135), ("South", 180), ("South-west", 225), ("West", 270)]
    grid = [(tilt, azimuth)] + [(t, azimuth) for t in tilts] + [(tilt, a) for _, a in directions]
    monthly = specific_yield(i.latitude, i.longitude, grid, i.system_loss_pct)
    keep = 1 - i.shading_loss_pct / 100
    totals = [sum(m) * keep for m in monthly]
    by_tilt = totals[1 : 1 + len(tilts)]
    return {
        "simulated": True,
        "panel_count": count,
        "panels_that_fit": fits,
        "capacity_kw": round(capacity, 3),
        "panel_area_m2": round(count * i.panel_length_m * i.panel_width_m, 2),
        "roof_area_m2": round(area, 2),
        "roof_utilisation_pct": round(100 * count * i.panel_length_m * i.panel_width_m / area, 1),
        "tilt_deg": tilt,
        "azimuth_deg": azimuth,
        "annual_kwh": round(totals[0] * capacity),
        "specific_yield_kwh_per_kw": round(totals[0]),
        "monthly_kwh": [round(m * keep * capacity, 1) for m in monthly[0]],
        "best_tilt_deg": tilts[int(np.argmax(by_tilt))],
        "tilt_comparison": [{"tilt": t, "kwh_per_kw": round(v)} for t, v in zip(tilts, by_tilt, strict=True)],
        "direction_comparison": [
            {"direction": n, "kwh_per_kw": round(v)}
            for (n, _), v in zip(directions, totals[1 + len(tilts) :], strict=True)
        ],
        "layout": best,
        "assumptions": [
            "Generation is simulated from sun position and a clear-sky model, reduced by typical monthly sky factors. "
            "It is not a measurement or an AI prediction.",
            f"Losses: {i.system_loss_pct:g}% system and {i.shading_loss_pct:g}% shading, with {AMBIENT_C:g} °C ambient air.",
            "Flat-roof rows are spaced to avoid shading each other at 10:00 solar time on 21 December."
            if i.roof_type == "flat"
            else "On a sloped roof, panels lie flush with the roof surface.",
            "Obstructions remove panels they overlap. Their shadows are covered only by the shading loss you enter.",
            "A site survey and structural check are needed before installation.",
        ],
    }
