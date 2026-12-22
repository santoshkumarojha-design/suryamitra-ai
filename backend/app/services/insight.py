"""Summaries and rule-based suggestions. Every suggestion quotes the user's own records as its evidence."""
from collections import defaultdict
from datetime import date, timedelta

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models
from app.services.solar import TZ


def period_summary(db: Session, user: models.User, start: date, end: date, building_id: int | None = None) -> dict:
    def rows(model):
        q = select(model).where(model.user_id == user.id, model.record_date.between(start, end))
        return db.scalars(q.where(model.building_id == building_id) if building_id else q).all()

    fields = ("consumption_kwh", "solar_generation_kwh", "import_kwh", "export_kwh")
    daily: dict[date, dict[str, float | None]] = defaultdict(lambda: dict.fromkeys(fields))

    def add(day: date, key: str, value: float | None) -> None:
        if value is not None:
            daily[day][key] = (daily[day][key] or 0) + value

    cost = credit = 0.0
    for r in rows(models.EnergyRecord):
        add(r.record_date, "consumption_kwh", r.consumption_kwh)
        add(r.record_date, "solar_generation_kwh", r.solar_generation_kwh)
    for g in rows(models.GridTransaction):
        add(g.record_date, f"{g.direction}_kwh", g.energy_kwh)
        if g.direction == "import":
            cost += g.energy_kwh * g.rate_per_kwh
        else:
            credit += g.energy_kwh * g.rate_per_kwh

    def total(key: str) -> float | None:
        values = [v for d in daily.values() if (v := d[key]) is not None]
        return round(sum(values), 2) if values else None

    generation, exported = total("solar_generation_kwh"), total("export_kwh")
    s = user.settings
    saving = co2 = None
    if generation is not None:
        used_at_home = max(0.0, generation - (exported or 0))
        # Solar used at home cannot exceed what the home used, less what it bought. This matters most when exports
        # were not recorded. It applies only if every day with generation also has a consumption reading.
        solar_days = [d for d in daily.values() if d["solar_generation_kwh"] is not None]
        if all(d["consumption_kwh"] is not None for d in solar_days):
            use = sum(d["consumption_kwh"] or 0 for d in solar_days)
            bought = total("import_kwh") or 0
            used_at_home = min(used_at_home, use - bought if bought <= use else use)
        if s.tariff_per_kwh:
            saving = round(used_at_home * s.tariff_per_kwh + credit, 2)
        if s.grid_emission_kg_per_kwh:
            co2 = round(generation * s.grid_emission_kg_per_kwh, 1)
    return {
        "totals": {
            "consumption_kwh": total("consumption_kwh"),
            "solar_generation_kwh": generation,
            "import_kwh": total("import_kwh"),
            "export_kwh": exported,
            "import_cost": round(cost, 2) if total("import_kwh") is not None else None,
            "export_credit": round(credit, 2) if exported is not None else None,
            "estimated_saving": saving,
            "estimated_co2_avoided_kg": co2,
        },
        "days_with_records": len(daily),
        "daily": [{"date": d.isoformat(), **daily[d]} for d in sorted(daily)],
    }


def refresh_recommendations(db: Session, user: models.User) -> None:
    today = pd.Timestamp.now(tz=TZ).date()
    found: list[dict] = []

    def suggest(rule: str, priority: str, title: str, body: str, building_id: int | None = None, **evidence) -> None:
        found.append(dict(rule=rule, priority=priority, title=title, body=body, building_id=building_id, evidence=evidence))

    totals = period_summary(db, user, today - timedelta(days=29), today)["totals"]
    gen, exp, imp = totals["solar_generation_kwh"], totals["export_kwh"], totals["import_kwh"]
    if gen and exp and exp / gen > 0.4:
        suggest("high_export", "medium", "Use more of your solar power at home",
                "A large share of your generation goes to the grid. Running heavy appliances around midday, or adding "
                "a battery, would keep more of it at home.",
                exported_kwh=exp, generated_kwh=gen, export_share_pct=round(100 * exp / gen))
    if gen and imp and imp > gen:
        suggest("import_heavy", "medium", "You import more than you generate",
                "Compare a larger panel layout on the optimisation page, or look for evening loads to move or reduce.",
                imported_kwh=imp, generated_kwh=gen)

    apps = db.scalars(select(models.Appliance).where(models.Appliance.user_id == user.id)).all()
    use = [(a, a.watts * a.quantity * a.hours_per_day * a.days_per_month / 1000) for a in apps]
    if use:
        top, kwh = max(use, key=lambda t: t[1])
        share = 100 * kwh / (sum(k for _, k in use) or 1)
        if share > 35 and len(use) > 1:
            suggest("top_appliance", "medium", f"{top.name} uses the most energy",
                    "It is the largest load in your list. A more efficient model or shorter running time here saves the most.",
                    top.building_id, monthly_kwh=round(kwh, 1), share_pct=round(share))
        shift = [(a, k) for a, k in use if a.category in ("laundry", "water", "vehicle") and a.daytime_share_pct < 50]
        if shift:
            a, k = max(shift, key=lambda t: t[1])
            suggest("shift_load", "high", f"Run {a.name} during the day",
                    "This load can usually wait for sunny hours, when your panels can supply it directly.",
                    a.building_id, monthly_kwh=round(k, 1), daytime_share_pct=a.daytime_share_pct)

    H = models.SolarHealthResult
    h = db.scalar(select(H).where(H.user_id == user.id).order_by(H.id.desc()).limit(1))
    if h and h.status != "normal":
        suggest("shortfall", "high" if h.status == "significant_deviation" else "medium",
                "Check why generation is below expected",
                "Look for dust and new shade first, then the inverter display. The health check is a demo comparison, so "
                "it cannot tell you the cause.",
                h.building_id, expected_kwh=h.expected_kwh, actual_kwh=h.actual_kwh, shortfall_pct=round(-h.deviation_pct, 1))

    C = models.PanelConfiguration
    for b in db.scalars(select(models.Building).where(models.Building.user_id == user.id)):
        c = db.scalar(select(C).where(C.building_id == b.id).order_by(C.id.desc()).limit(1))
        if not c:
            suggest("no_layout", "low", f"Plan a panel layout for {b.name}",
                    "Open the 3D studio to see how many panels fit and what they could generate.", b.id, building=b.name)
            continue
        best, current = c.results.get("best_tilt_deg"), c.results.get("tilt_deg")
        if b.roof_type == "flat" and best is not None and current is not None and abs(best - current) >= 10:
            suggest("tilt", "low", f"Try a {best}° tilt for {b.name}",
                    "In the simulation, this tilt gives the highest annual generation for the direction your roof faces.",
                    b.id, current_tilt_deg=current, best_simulated_tilt_deg=best)

    R = models.Recommendation
    old = {(r.rule, r.building_id): r for r in db.scalars(select(R).where(R.user_id == user.id))}
    seen = set()
    for f in found:
        key = (f["rule"], f["building_id"])
        seen.add(key)
        row = old.get(key)
        if row:  # keep the user's done/dismissed choice, refresh the numbers
            row.title, row.body, row.evidence, row.priority = f["title"], f["body"], f["evidence"], f["priority"]
        else:
            db.add(R(user_id=user.id, **f))
    for key, row in old.items():
        if key not in seen and row.status == "open":
            db.delete(row)
    db.commit()
