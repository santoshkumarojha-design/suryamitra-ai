"""Hour-by-hour battery and grid simulation, and the financial model."""
from datetime import date

from pydantic import BaseModel, Field

from app.services import solar

# Relative household demand by hour: a morning rise and an evening peak. Illustrative shape, not measured.
LOAD_SHAPE = [2, 2, 2, 2, 2, 3, 5, 6, 5, 4, 4, 4, 4, 4, 4, 4, 4, 5, 7, 8, 8, 7, 5, 3]


class FlowInput(BaseModel):
    latitude: float = Field(ge=6, le=38)
    longitude: float = Field(ge=68, le=98)
    day: date
    sky: solar.SkyScenario = "clear"
    capacity_kw: float = Field(ge=0, le=1000)
    tilt_deg: float = Field(15, ge=0, le=60)
    azimuth_deg: float = Field(180, ge=0, lt=360)
    daily_consumption_kwh: float = Field(ge=0, le=5000)
    battery_kwh: float = Field(0, ge=0, le=1000)
    battery_power_kw: float = Field(3, ge=0, le=500)
    battery_efficiency_pct: float = Field(90, gt=0, le=100)
    reserve_pct: float = Field(10, ge=0, le=100)
    initial_charge_pct: float = Field(50, ge=0, le=100)


def simulate_flows(i: FlowInput) -> dict:
    day = solar.simulate_day(i.latitude, i.longitude, i.day, i.capacity_kw, i.tilt_deg, i.azimuth_deg, i.sky)
    pts = day["points"]
    floor = i.battery_kwh * i.reserve_pct / 100
    soc = max(floor, i.battery_kwh * i.initial_charge_pct / 100)
    eff = i.battery_efficiency_pct / 100
    hours: list[dict] = []
    totals: dict[str, float] = {
        k: 0.0 for k in ("solar", "load", "self_used", "charge", "discharge", "export", "import")
    }
    for h in range(24):
        gen = (pts[2 * h]["kw"] + pts[2 * h + 1]["kw"]) / 2
        load = i.daily_consumption_kwh * LOAD_SHAPE[h] / sum(LOAD_SHAPE)
        direct = min(gen, load)
        # Round-trip losses are applied while charging.
        charge = min(gen - direct, i.battery_power_kw, (i.battery_kwh - soc) / eff)
        discharge = min(load - direct, i.battery_power_kw, max(0.0, soc - floor))
        soc += charge * eff - discharge
        flow = {
            "solar": gen,
            "load": load,
            "self_used": direct,
            "charge": charge,
            "discharge": discharge,
            "export": gen - direct - charge,
            "import": load - direct - discharge,
        }
        for k, v in flow.items():
            totals[k] += v
        hours.append(
            {"hour": h, **{k: round(v, 3) for k, v in flow.items()},
             "soc_pct": round(100 * soc / i.battery_kwh, 1) if i.battery_kwh else None}
        )
    met = totals["self_used"] + totals["discharge"]
    return {
        "simulated": True,
        "hours": hours,
        "totals": {k: round(v, 2) for k, v in totals.items()},
        "self_sufficiency_pct": round(100 * met / totals["load"], 1) if totals["load"] else 0,
        "assumptions": [
            "Household demand follows an illustrative daily shape, scaled to the consumption you enter.",
            "Solar goes to the house first, then the battery, then the grid.",
            "This is a simulation, not a reading from your inverter, battery or meter.",
        ],
    }


class FinanceInput(BaseModel):
    capacity_kw: float = Field(gt=0, le=1000)
    annual_generation_kwh: float = Field(gt=0, le=5_000_000)
    cost_per_kw: float = Field(gt=0, le=500_000)
    subsidy: float = Field(0, ge=0, le=10_000_000)
    tariff_per_kwh: float = Field(gt=0, le=100)
    export_credit_per_kwh: float = Field(ge=0, le=100)
    self_consumption_pct: float = Field(70, ge=0, le=100)
    tariff_escalation_pct: float = Field(3, ge=-10, le=20)
    degradation_pct: float = Field(0.6, ge=0, le=10)
    maintenance_per_year: float = Field(0, ge=0, le=10_000_000)
    discount_rate_pct: float = Field(8, ge=0, le=40)
    years: int = Field(25, ge=1, le=40)


def _npv(rate: float, flows: list[float]) -> float:
    return sum(f / (1 + rate) ** n for n, f in enumerate(flows))


def _irr(flows: list[float]) -> float | None:
    lo, hi = -0.99, 10.0
    if _npv(lo, flows) * _npv(hi, flows) > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2
        if _npv(mid, flows) > 0:
            lo = mid
        else:
            hi = mid
    return lo


def analyse_finance(i: FinanceInput) -> dict:
    gross = i.capacity_kw * i.cost_per_kw
    net_cost = max(0.0, gross - i.subsidy)
    share = i.self_consumption_pct / 100
    flows, rows, cumulative, payback = [-net_cost], [], -net_cost, None
    for y in range(1, i.years + 1):
        generation = i.annual_generation_kwh * (1 - i.degradation_pct / 100) ** (y - 1)
        tariff = i.tariff_per_kwh * (1 + i.tariff_escalation_pct / 100) ** (y - 1)
        saving = generation * (share * tariff + (1 - share) * i.export_credit_per_kwh) - i.maintenance_per_year
        if payback is None and cumulative + saving >= 0 and saving > 0:
            payback = y - 1 + max(0.0, -cumulative) / saving
        cumulative += saving
        flows.append(saving)
        rows.append({"year": y, "generation_kwh": round(generation), "net_saving": round(saving),
                     "cumulative": round(cumulative)})
    irr = _irr(flows) if net_cost else None
    return {
        "gross_cost": round(gross),
        "net_cost": round(net_cost),
        "first_year_saving": round(flows[1]),
        "payback_years": round(payback, 1) if payback is not None else None,
        "lifetime_saving": round(sum(flows[1:])),
        "net_present_value": round(_npv(i.discount_rate_pct / 100, flows)),
        "irr_pct": round(irr * 100, 1) if irr is not None else None,
        "cashflow": rows,
        "assumptions": [
            "An illustration from the figures you entered, not financial advice or a guaranteed return.",
            "The export credit is held constant. The tariff changes by the escalation you enter.",
            "Check current subsidy and net-metering rules with your DISCOM before deciding.",
        ],
    }
