#!/usr/bin/env python3
"""
predbat_replay.py - replay Predbat's REAL planner as a read-only "shadow" competitor.

Predbat is NOT included here (its licence is personal use only and bans redistribution).
Point PREDBAT_DIR at your own clone of https://github.com/springfall2008/batpred (the apps/predbat folder).

Input JSON (from the Apps Script endpoint getPredbatInputs, or test/make_day.js):
  { "params": {capKwh, reserveFrac, maxChargeKw, maxDischargeKw, etaCharge, etaDischarge, exportLimitKw,
               exportEnabled, wearPencePerKwh, terminalPencePerKwh, dt},
    "soc0Kwh": 4.2,
    "actual":   [ {load,pv,imp,exp}, ... ]            one per half hour of the day (what really happened)
    "horizons": [ [ {load,pv,imp,exp}, ... ], ... ]   horizons[k] = what was known at slot k (no hindsight)
  }
At every half hour Predbat plans from horizons[k] and the simulated battery level; only its action for the
current half hour is applied, against the REAL load and solar, with the same battery physics and costing as
the JavaScript scorer (Planner.gs applySlot). Nothing is ever sent to an inverter.
"""
import json, os, sys, tempfile
from datetime import datetime, timedelta, timezone

PREDBAT_DIR = os.environ.get("PREDBAT_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "batpred", "apps", "predbat"))
sys.path.insert(0, PREDBAT_DIR)
import annual  # noqa: E402  (Predbat's own headless bootstrap)

MINUTE_WATT = 60 * 1000.0


def apply_slot(soc, b_wanted, slot, p):
    """Port of Planner.gs applySlot/gridFor_/slotCostP_ so both scorers share one set of physics."""
    dt = p["dt"]; net = slot["load"] - slot["pv"]; b = b_wanted
    reserve = p["reserveFrac"] * p["capKwh"]
    max_in = min(p["maxChargeKw"], (p["capKwh"] - soc) / (p["etaCharge"] * dt))
    max_out = min(p["maxDischargeKw"], max(0.0, soc - reserve) * p["etaDischarge"] / dt)
    b = min(b, max_in); b = max(b, -max_out)
    g = net + b
    if g < 0:
        lim = p["exportLimitKw"] if p["exportEnabled"] else 0.0
        if not p.get("brownExportOk", False):
            lim = min(lim, max(0.0, -net))  # never export more than the solar surplus unless battery export is allowed
        if -g > lim:
            g = -lim
    dE = b * p["etaCharge"] * dt if b >= 0 else b * dt / p["etaDischarge"]
    # the car is outside the inverter's grid sensor: the meter sees house + car, anything the house sends out goes into the car first,
    # and the house is credited the import price for what it gives the car (Planner.gs slotCostP_)
    car = max(0.0, float(slot.get("car", 0) or 0))
    if car > 0:
        m = g + car
        money = ((m * slot["imp"]) if m > 0 else (m * slot["exp"])) - car * slot["imp"]
    else:
        money = g * slot["imp"] if g > 0 else g * slot["exp"]
    cost = money * dt + (-dE * p["wearPencePerKwh"] if dE < 0 else 0.0)
    return soc + dE, b, g, cost


def per_minute(values, dt_min=30, cumulative=False):
    out, run = {}, 0.0
    if cumulative:
        out[0] = 0.0
    for i, v in enumerate(values):
        for m in range(dt_min):
            idx = i * dt_min + m
            if cumulative:
                run += v / 60.0   # kW for one minute -> kWh
                out[idx + 1] = run
            else:
                out[idx] = v
    return out


def make_predbat(work_dir):
    pb = annual.create_headless_predbat(work_dir, "Europe/London", lambda *a, **k: None)
    return pb


def hardware(pb, p):
    battery = {"size_kwh": p["capKwh"], "inverter_kw": 8.0, "charge_rate_kw": p["maxChargeKw"],
               "discharge_rate_kw": p["maxDischargeKw"], "hybrid": True}
    annual.apply_hardware(pb, battery, [{"kwp": 10.78}], p["exportLimitKw"])
    pb.soc_max = p["capKwh"]
    # Predbat's own reserve setting: keep the same 11% floor as everyone else
    pb.reserve = p["reserveFrac"] * p["capKwh"]
    pb.best_soc_min = pb.reserve
    pb.soc_min = pb.reserve


def export_active(lim):
    """Predbat v9.12+ keeps each export limit as (mode, target, power): mode 0 (EXPORT_MODE_TARGET) is a forced export, the others are idle or
    freeze. Older versions used a number: below 99 was an export (99 freeze, 100 idle)."""
    if isinstance(lim, (tuple, list)):
        try:
            from const import EXPORT_MODE_TARGET
        except Exception:
            EXPORT_MODE_TARGET = 0
        return lim[0] == EXPORT_MODE_TARGET
    return lim < 99


def plan_first_action(pb, horizon, soc, p, origin):
    """Ask Predbat's planner what to do now. Returns the battery AC power (kW, +charge) it wants this half hour."""
    n = len(horizon); minutes = n * 30
    annual.reset_sample_state(pb)
    pb.args["threads"] = 0
    pb.midnight_utc = origin; pb.now_utc = origin; pb.minutes_now = 0
    pb.forecast_plan_hours = max(6, n // 2); pb.forecast_minutes = minutes; pb.forecast_days = 1
    pb.end_record = minutes
    pb.load_minutes = {}; pb.load_minutes_age = 0
    pb.num_cars = 0; pb.car_charging_slots = [[]]
    pb.load_forecast = per_minute([s["load"] + max(0.0, float(s.get("car", 0) or 0)) for s in horizon], cumulative=True)   # Predbat sees the car as house load, so it does not plan to sell into it
    pb.pv_forecast_minute = {m: v / 60.0 for m, v in per_minute([s["pv"] for s in horizon]).items()}
    pb.pv_forecast_minute10 = dict(pb.pv_forecast_minute)
    pb.pv_forecast_minute90 = dict(pb.pv_forecast_minute)
    imp = per_minute([s["imp"] for s in horizon]); exp = per_minute([s["exp"] for s in horizon]) if p["exportEnabled"] else {}
    annual._apply_rates(pb, imp, exp)
    hardware(pb, p)
    pb.soc_kw = soc
    pb.calculate_plan(recompute=True, debug_mode=False, publish=False)
    for win, lim in zip(pb.charge_window_best, pb.charge_limit_best):
        if win["start"] < 30 and win["end"] > 0 and lim > soc + 0.05:
            return min(p["maxChargeKw"], (lim - soc) / (p["etaCharge"] * p["dt"])), "GRID_CHARGE"
    if p["exportEnabled"]:
        for win, lim in zip(pb.export_window_best, pb.export_limits_best):
            if win["start"] < 30 and win["end"] > 0 and export_active(lim):
                return -p["maxDischargeKw"], "EXPORT"
    return None, "SELF_USE"


def predbat_version(pb):
    v = getattr(pb, "version", None) or getattr(pb, "THIS_VERSION", None)
    try:
        import subprocess
        c = subprocess.run(["git", "-C", PREDBAT_DIR, "rev-parse", "--short", "HEAD"], capture_output=True, text=True, timeout=10).stdout.strip()
    except Exception:
        c = ""
    return ("v" + str(v).lstrip("v") if v else "predbat") + (" (" + c + ")" if c else "")


def replay(data, work_dir=None):
    p = dict(data["params"]); p.setdefault("dt", 0.5)
    pb = make_predbat(work_dir or tempfile.mkdtemp())
    origin = datetime(2026, 1, 1, tzinfo=timezone.utc)   # only a time origin; Predbat sees minutes from now
    soc = float(data["soc0Kwh"]); total = 0.0; rows = []; path = [soc]
    for k, slot in enumerate(data["actual"]):
        b, label = plan_first_action(pb, data["horizons"][k], soc, p, origin)
        if b is None:   # the inverter's own self-use: cover real load, absorb real surplus
            net = slot["load"] - slot["pv"]
            b = -min(net, p["maxDischargeKw"]) if net > 0 else min(-net, p["maxChargeKw"])
        soc, b2, g, cost = apply_slot(soc, b, slot, p)
        total += cost; path.append(soc)
        rows.append({"b": round(b2, 3), "g": round(g, 3), "socKwh": round(soc, 3), "costP": round(cost, 3), "label": label})
    return {"costP": total, "socEnd": soc, "socPathKwh": [round(v, 4) for v in path], "rows": rows, "predbatVersion": predbat_version(pb)}


if __name__ == "__main__":
    data = json.load(open(sys.argv[1]))
    res = replay(data)
    out = sys.argv[2] if len(sys.argv) > 2 else None
    (open(out, "w") if out else sys.stdout).write(json.dumps(res))
