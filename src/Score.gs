/**
 * Score.gs - the scoring engine. Pure JavaScript (no Google APIs), so the same file runs in
 * Apps Script and in Node for testing. It is READ-ONLY by nature: it only measures and replays.
 *
 * It turns the logged Solis counters into half-hourly "what really happened" slots, then scores
 * four ways of running the same day against the same real load, solar and prices:
 *
 *   solis    what Solis AI actually did: priced from the real import/export/discharge counters
 *   ours     what OUR planner would have done, replayed slot by slot using only the forecasts
 *            that were saved at the time (no hindsight)
 *   perfect  the best possible schedule with perfect knowledge of the day (a benchmark, not a plan)
 *   plain    a plain "fill the battery in the cheap window, then self-use" inverter, as a reference
 *
 * All four are costed the same way (cash + battery wear, with the energy left in the battery at
 * the end valued at the same rate), so the differences are real differences.
 *
 * Needs Planner.gs loaded first (plannerParams_, endValueP, replayMPC, hindsightCeiling, simulateSelfUse).
 */

var SCORE_SLOT_MS = 30 * 60 * 1000;

/**
 * Spread a cumulative "today" counter over half-hour slots.
 * rows: [{ t: ms, v: number|null }] sorted by time. The counters restart at local midnight, so the
 * window start is treated as a known zero. A drop in the value is a reset: the new value is energy since it.
 * A small drop is not a reset: in the last seconds of a day the inverter can give its counters rounded down to whole numbers (25 Dec 2026, 23:59:50: solar
 * 4.4 became 4.0, and 4 kWh was counted again at 11:30pm). Such a reading is left out (counterDip_).
 * Energy between two readings is shared across the slots in between, in proportion to time.
 * Returns { kwh: [n], covered: [n] } where covered is milliseconds of each slot that lie between two
 * readings no further apart than maxGapMs.
 */
function spreadCounter_(rows, startMs, endMs, nSlots, maxGapMs, zeroAtStart, maxKw) {
  maxKw = maxKw || 30;
  var kwh = [], covered = [], i, pts = [];
  for (i = 0; i < nSlots; i++) { kwh.push(0); covered.push(0); }
  rows.forEach(function (r) {
    if (r.v === null || r.v === undefined || r.v === '' || isNaN(Number(r.v))) return;
    var v = Number(r.v); if (pts.length && r.t > startMs && counterDip_(pts[pts.length - 1].v, v)) return;
    pts.push({ t: r.t, v: v, synthetic: false });
  });
  if (zeroAtStart && (!pts.length || pts[0].t > startMs)) pts.unshift({ t: startMs, v: 0, synthetic: true });
  for (i = 1; i < pts.length; i++) {
    var a = pts[i - 1], b = pts[i], dt = b.t - a.t;
    if (dt <= 0) continue;
    var d = b.v - a.v;
    if (d < -0.051) d = b.v;      // the counter restarted
    if (d < 0) d = 0;
    // A jump no house could make in that time is a stale value left over from the day before (the counter has not
    // reset yet): ignore it. The next reading then looks like a reset and is counted correctly.
    if (d / (dt / 3600000) > maxKw) d = 0;
    var from = Math.max(a.t, startMs), to = Math.min(b.t, endMs);
    if (to <= from) continue;
    var k0 = Math.floor((from - startMs) / SCORE_SLOT_MS), k1 = Math.min(nSlots - 1, Math.floor((to - 1 - startMs) / SCORE_SLOT_MS));
    for (var k = k0; k <= k1; k++) {
      var s0 = startMs + k * SCORE_SLOT_MS, ov = Math.min(to, s0 + SCORE_SLOT_MS) - Math.max(from, s0);
      if (ov <= 0) continue;
      kwh[k] += d * ov / dt;
      if (dt <= maxGapMs) covered[k] += ov;
    }
  }
  return { kwh: kwh, covered: covered };
}

/** Pure: a counter that went down a little is a rounded reading, not a restart (after midnight it starts from 0). 27 Dec 2026: any drop counts, however small: 1.10 to 1.05
 *  fell between this rule and the restart rule and was counted again (what was sold on 23 December, found by the separate checker). */
function counterDip_(before, now) { return before !== null && now < before && now > 0.3 && now >= before / 2; }

/** Battery % at a moment, by straight-line interpolation between readings. Null when there are none. */
function socAt_(rows, ms) {
  var pts = rows.filter(function (r) { return r.soc !== null && r.soc !== undefined && r.soc !== '' && !isNaN(Number(r.soc)); });
  if (!pts.length) return null;
  if (ms <= pts[0].t) return Number(pts[0].soc);
  var last = pts[pts.length - 1];
  if (ms >= last.t) return Number(last.soc);
  for (var i = 1; i < pts.length; i++) {
    if (ms <= pts[i].t) {
      var a = pts[i - 1], b = pts[i], f = (ms - a.t) / Math.max(1, b.t - a.t);
      return Number(a.soc) + (Number(b.soc) - Number(a.soc)) * f;
    }
  }
  return Number(last.soc);
}

/** The most the charger gives in half an hour, kWh (7.4 kW at a high mains voltage; the most seen is 3.81). */
var CAR_HALF_MAX = 3.9;
/**
 * Pure: how one hour of the car's charging splits between its two half hours. myenergi gives whole hours only, and charging starts at 00:30 and stops at 05:30,
 * so the hour a charge starts in goes to its second half first and the hour it ends in to its first half. z, prev, next: kWh in this hour and the ones beside it.
 * Any other hour is split evenly.
 */
function carHalves_(z, prev, next) {
  var on = 0.6, p = prev >= on, n = next >= on, big = Math.min(z, CAR_HALF_MAX);
  if (z >= on && n && !p) return [z - big, big];
  if (z >= on && p && !n) return [big, z - big];
  return [z / 2, z / 2];
}

/**
 * The zappi is wired outside the inverter's grid sensor, so whatever the house sends towards the car is logged by the inverter as export, though the car
 * takes it before the meter and Octopus never sees it. carAt(hourStartMs) gives the kWh the car drew in that hour (myenergi). In each hour, up to that much of
 * the logged export is taken out of export (toCarKwh: the house gave it to the car, which pays for it at the import price), and each slot gets the car's
 * charging as slot.car (kW) so the planner and the runs it is compared with see the car too. Changes slots in place; returns the kWh taken out.
 */
function carOutsideCt_(slots, carAt) {
  if (typeof carAt !== 'function' || !slots.length) return 0;
  var groups = {}, order = [], moved = 0;
  slots.forEach(function (s, i) { var h = Math.floor(s.t / 3600e3) * 3600e3; if (!groups[h]) { groups[h] = []; order.push(h); } groups[h].push(i); });
  order.forEach(function (h) {
    var z = Number(carAt(h)) || 0; if (z <= 0) return;
    var hv = groups[h].length === 2 ? carHalves_(z, Number(carAt(h - 3600e3)) || 0, Number(carAt(h + 3600e3)) || 0) : null, edge = hv && hv[0] !== hv[1];
    groups[h].forEach(function (i, j) { slots[i].car = (hv ? hv[j] : z / groups[h].length) / 0.5; });   // the car's charging in kW, for the planner and the runs it is compared with
    var idx = groups[h], ex = 0; idx.forEach(function (i) { ex += Math.max(0, slots[i].exportKwh || 0); }); if (ex <= 1e-9) return;
    if (edge) {   // the hour a charge starts or ends in: only what was sent out while the car was charging can have gone into it
      idx.forEach(function (i, j) { var s = slots[i], part = Math.min(Math.max(0, s.exportKwh || 0), hv[j]); s.exportKwh = (s.exportKwh || 0) - part; s.toCarKwh = part; moved += part; });
      return;
    }
    var f = Math.min(ex, z);
    idx.forEach(function (i) { var s = slots[i], part = f * Math.max(0, s.exportKwh || 0) / ex; s.exportKwh -= part; s.toCarKwh = part; });
    moved += f;
  });
  return moved;
}

/** True only while a finished day is scored for keeps (scoreDay_): then the Helm gap breakdown is worked out too. */
var SCORE_GAPS_ = false, REPLAY_NO_GAPS_ = false;

/**
 * Real half-hour slots for [startMs, endMs) from logged readings.
 * readings: [{ t, soc, pvToday, importToday, exportToday, loadToday, chargeToday, dischargeToday }]
 * ctx: { rateAt(ms), expAt(ms), maxGapMs }
 */
function buildActualSlots_(readings, startMs, endMs, ctx) {
  var n = Math.round((endMs - startMs) / SCORE_SLOT_MS), maxGap = ctx.maxGapMs || 25 * 60000;
  function col(key) { return readings.map(function (r) { return { t: r.t, v: r[key] }; }); }
  var pv = spreadCounter_(col('pvToday'), startMs, endMs, n, maxGap, true);
  var im = spreadCounter_(col('importToday'), startMs, endMs, n, maxGap, true);
  var ex = spreadCounter_(col('exportToday'), startMs, endMs, n, maxGap, true);
  var ch = spreadCounter_(col('chargeToday'), startMs, endMs, n, maxGap, true);
  var di = spreadCounter_(col('dischargeToday'), startMs, endMs, n, maxGap, true);
  var hasLoad = readings.some(function (r) { return r.loadToday !== null && r.loadToday !== undefined && r.loadToday !== '' && !isNaN(Number(r.loadToday)); });
  var ld = hasLoad ? spreadCounter_(col('loadToday'), startMs, endMs, n, maxGap, true) : null;
  var slots = [], k, good = 0;
  for (k = 0; k < n; k++) {
    var t = startMs + k * SCORE_SLOT_MS;
    var loadKwh = ld ? ld.kwh[k] : Math.max(0, pv.kwh[k] + im.kwh[k] - ex.kwh[k] + di.kwh[k] - ch.kwh[k]);
    slots.push({ t: t, load: loadKwh / 0.5, pv: pv.kwh[k] / 0.5, imp: ctx.rateAt(t), exp: ctx.expAt(t, endMs),
                 importKwh: im.kwh[k], exportKwh: ex.kwh[k], chargeKwh: ch.kwh[k], dischargeKwh: di.kwh[k], ok: im.covered[k] >= 0.7 * SCORE_SLOT_MS });
    if (im.covered[k] >= 0.7 * SCORE_SLOT_MS) good++;
  }
  var toCar = carOutsideCt_(slots, ctx.carAt);
  var soc = [];
  for (k = 0; k <= n; k++) soc.push(socAt_(readings, startMs + k * SCORE_SLOT_MS));
  return { slots: slots, socPct: soc, coverage: n ? good / n : 0, loadDerived: !hasLoad, startMs: startMs, endMs: endMs, toCarKwh: toCar };
}

/**
 * Forecasts saved at the time. snaps: [{ t: slotStartMs, made: ms, pv: [kW...], load: [kW...] }] sorted by t.
 * Returns { at(k) } giving the horizon the planner would have seen at slot k of `slots`.
 * Only snapshots made at or before the slot are used (never a later one), and none older than staleSlots.
 */
function makeForecastAt_(snaps, slots, ctx) {
  var stale = ctx.staleSlots === undefined ? 6 : ctx.staleSlots;   // ctx.hedge overrides each snapshot's own hedge (used by tuning)
  function pick(s) {
    var best = null;
    for (var i = 0; i < snaps.length; i++) { if (snaps[i].t <= s) best = snaps[i]; else break; }
    if (best && (s - best.t) / SCORE_SLOT_MS <= stale) return best;
    return null;
  }
  return {
    pick: pick,
    at: function (k) {
      var s = slots[k].t, snap = pick(s), out = [], i;
      if (!snap) {   // nothing saved recently: a neutral guess, never the real values
        for (i = 0; i < (ctx.horizon || 96); i++) { var t0 = s + i * SCORE_SLOT_MS; out.push({ t: t0, load: 0.6, pv: 0, imp: ctx.rateAt(t0), exp: ctx.expAt(t0, s) }); }
        return withStandby_(out);
      }
      var off = Math.round((s - snap.t) / SCORE_SLOT_MS);
      var hedge = ctx.hedge !== undefined ? ctx.hedge : (snap.hedge !== undefined ? snap.hedge : 1);
      // the car: what could be expected at the time (its usual nights up to then, and whether it was already charging), never what it really did later
      var cpk = ctx.carFc ? ctx.carFc(s, k > 0 && slots[k - 1] && slots[k - 1].car > 0.5) : null;
      for (i = 0; off + i < snap.pv.length && i < (ctx.horizon || 96); i++) {
        var t = s + i * SCORE_SLOT_MS;
        out.push({ t: t, load: snap.load[off + i], pv: snap.pv[off + i] * hedge, imp: ctx.rateAt(t), exp: ctx.expAt(t, snap.made), car: cpk ? cpk.at(t) : (slots[k + i] && slots[k + i].car ? slots[k + i].car : 0) });   // the car's charging is taken as known (the zappi and its timer say when)
      }
      if (ctx.adapt === false || k < 1) return withStandby_(out);
      // Learn from the last few half hours that have already happened: how far the real solar and load were from what was forecast for them.
      // Only slots before k are read, so nothing from the future leaks in. The difference fades out over the next few hours.
      var rec = [];
      for (var j = Math.max(0, k - 4); j < k; j++) {
        var sj = pick(slots[j].t); if (!sj) continue;
        var oj = Math.round((slots[j].t - sj.t) / SCORE_SLOT_MS), hj = ctx.hedge !== undefined ? ctx.hedge : (sj.hedge !== undefined ? sj.hedge : 1);
        if (sj.pv[oj] === undefined || sj.load[oj] === undefined) continue;
        rec.push({ load: slots[j].load, pv: slots[j].pv, loadFc: sj.load[oj], pvFc: sj.pv[oj] * hj });
      }
      return withStandby_(rec.length ? adaptiveCorrect(out, rec, { maxPvRatio: 2.2 }) : out);
    }
  };
  function withStandby_(h) { var sb = ctx.standbyKw !== undefined ? ctx.standbyKw : (typeof plannerOverrides_ === 'function' ? (plannerOverrides_().standbyKw || 0) : 0); return sb ? h.map(function (x) { return Object.assign({}, x, { load: x.load + sb }); }) : h; }
}

/** Share of slots that have a usable saved forecast. */
function forecastCoverage_(fc, slots) {
  if (!slots.length) return 0;
  var ok = 0; for (var k = 0; k < slots.length; k++) if (fc.pick(slots[k].t)) ok++;
  return ok / slots.length;
}

/** Battery wear in pence for a path of battery levels (kWh): only the energy taken out counts. */
function wearFromPath_(path, over) {
  var p = plannerParams_(over), w = 0;
  for (var i = 1; i < path.length; i++) if (path[i] < path[i - 1]) w += (path[i - 1] - path[i]) * p.wearPencePerKwh;
  return w;
}
function wearFromRows_(soc0, rows, over) { var path = [soc0]; rows.forEach(function (r) { path.push(r.soc); }); return wearFromPath_(path, over); }

function socPathPct_(startKwh, rows, over) {
  var p = plannerParams_(over), out = [battPctAtKwh_(p, startKwh)];
  rows.forEach(function (r) { out.push(battPctAtKwh_(p, r.soc)); });
  return out;
}

/** What the model says the real Solis bill would be, if it followed Solis's own battery levels, at a given round-trip efficiency. Pence. */
function solisPathCost_(slots, socPct, over, eta, onKwh) {
  var eC = eta && typeof eta === 'object' ? eta.c : eta, eD = eta && typeof eta === 'object' ? eta.d : eta;
  var q = plannerParams_(Object.assign({}, over || {}, { etaCharge: eC, etaDischarge: eD })), t = 0;
  for (var k = 0; k < slots.length; k++) {
    var dE = battKwhAtPct_(q, socPct[k + 1]) - battKwhAtPct_(q, socPct[k]), g = gridFor_(slots[k], powerFor_(dE, q), q);
    t += slotCostP_(slots[k], g, q); if (onKwh && g > 0) onKwh(g * q.dt);
  }
  return t;
}

/** The efficiency (each way) at which the model, following Solis's own battery levels, costs exactly Solis's real bill. Lower efficiency costs more, so it is found by halving. */
/**
 * Pure (17 Dec 2026, Billy: "calibrate Helm's battery with reality"): how the real battery's gauge moved for the energy that went in and out of it this
 * day, from the inverter's own counters (battery AC flow = import + solar - house - export, so energy sent to the car counts as leaving the battery).
 * Discharging: AC kWh delivered per 1% of gauge; charging: AC kWh taken per 1%. Turned into the model's efficiencies at its capacity (etaD, etaC), so
 * the same actions move the simulated battery as they moved the real one. floorPct: where the gauge sat when the battery was at its floor (Solis AI
 * stops at 12% though its setting is 11%). ok needs 15% of gauge movement each way; otherwise the caller keeps the bill fit.
 * A review of 49 days (battery drain review, 17 Dec) found the gauge, not the weather, sets the spread: about 4% more drain than the old model on
 * average, ±9% day to day, and no measurable effect of outside temperature.
 */
function gaugeFit_(slots, socPct, capKwh, dt, curveP) {
  // curveP (18 Dec 2026): planner parameters with a gauge curve; the gauge's movement is then measured in kWh along that curve, and etaD / etaC
  // come out as the day's own efficiencies on that battery (house kWh per battery kWh drained, battery kWh per house kWh charged)
  var E = curveP && curveP.gaugeCurve ? function (x) { return battKwhAtPct_(curveP, x); } : null;
  var d = dt || 0.5, dK = 0, dP = 0, cK = 0, cP = 0, dEs = 0, cEs = 0, n = slots.length, lo = 1e9, k;
  for (k = 0; k < n; k++) {
    var a = socPct[k], b = socPct[k + 1], s = slots[k];
    if (a === null || a === undefined || b === null || b === undefined || isNaN(a) || isNaN(b) || !s || s.ok === false) continue;
    if (a < lo) lo = a;
    var acIn = (Number(s.importKwh) || 0) + (Number(s.pv) || 0) * d - (Number(s.load) || 0) * d - (Number(s.exportKwh) || 0);
    if (b < a - 0.4 && acIn < -0.05) { dK += -acIn; dP += a - b; if (E) dEs += E(a) - E(b); }
    else if (b > a + 0.4 && acIn > 0.05) { cK += acIn; cP += b - a; if (E) cEs += E(b) - E(a); }
  }
  if (socPct[n] !== null && socPct[n] !== undefined && socPct[n] < lo) lo = socPct[n];
  var atLo = 0; for (k = 0; k <= n; k++) if (socPct[k] !== null && socPct[k] !== undefined && Math.abs(socPct[k] - lo) < 0.6) atLo++;
  var out = { dropPct: dP, risePct: cP, dKwh: dK, cKwh: cK, floorPct: lo <= 20 && atLo >= 3 ? Math.round(lo) : null, ok: false };
  if (dP >= 15 && cP >= 15 && capKwh > 0) {
    if (E) { out.etaD = dK / dEs; out.etaC = cEs / cK; out.dEs = dEs; out.cEs = cEs; }
    else { out.etaD = (dK / dP) * 100 / capKwh; out.etaC = capKwh / (100 * (cK / cP)); }
    out.ok = out.etaD >= 0.7 && out.etaD <= 1.05 && out.etaC >= 0.7 && out.etaC <= 1.05;
  }
  return out;
}

/** Pure: replay Solis AI's real battery flows (AC, from the counters: import + solar - house - export) on a model battery from soc0. Where the model
 *  battery would be empty or full the flow is cut, as the inverter would. Returns { costP, rows: [{b, g, soc}] } priced like any other run. */
function solisFlowRun_(slots, simSlots, soc0, over) {
  var q = plannerParams_(over), soc = soc0, t = 0, rows = [], sb = q.standbyKw || 0;
  for (var k = 0; k < slots.length; k++) {
    // the inverter's own running draw (standbyKw) is in the simulated slots' load; the counters already include it in the battery's flow, so it is
    // taken out here: the grid then comes out exactly as metered, and the battery carries the draw while it is running the house
    var s = slots[k], b = ((Number(s.importKwh) || 0) + (Number(s.pv) || 0) * q.dt - (Number(s.load) || 0) * q.dt - (Number(s.exportKwh) || 0)) / q.dt - sb;
    var r = applySlot(soc, b, simSlots[k], q); soc = r.soc; t += slotCostP_(simSlots[k], r.g, q); rows.push({ b: r.b, g: r.g, soc: r.soc });
  }
  return { costP: t, rows: rows, socEnd: soc };
}

/** The real battery's response learned from recent scored days (GAUGE_DAYS): energy-weighted, so a day that moved the gauge more counts more. Null with
 *  fewer than 5 good days in the last 21. floorPct: the floor the gauge stopped at on most days. */
function gaugeLearned_(days, nowMs, capKwh, alongCurve) {
  // alongCurve (18 Dec 2026): only days measured along the learned gauge curve, and the efficiencies come out on that battery
  var from = nowMs - 21 * 86400e3, dK = 0, dP = 0, cK = 0, cP = 0, dEs = 0, cEs = 0, n = 0, floors = [];
  Object.keys(days || {}).forEach(function (ds) {
    var g = days[ds]; if (!g || !(g.t >= from)) return;
    if (g.floorPct) floors.push(g.floorPct);
    if (!g.ok || (alongCurve && !g.cv)) return; dK += g.dKwh; dP += g.dropPct; cK += g.cKwh; cP += g.risePct; dEs += g.dEs || 0; cEs += g.cEs || 0; n++;
  });
  if (alongCurve) { floors.sort(function (a, b) { return a - b; }); return n >= 5 && dEs > 0 && cK > 0 ? { n: n, etaD: dK / dEs, etaC: cEs / cK, alongCurve: true, floorPct: floors.length >= 3 ? floors[Math.floor(floors.length / 2)] : null } : null; }
  floors.sort(function (a, b) { return a - b; });
  var fl = floors.length >= 3 ? floors[Math.floor(floors.length / 2)] : null;
  if (n < 5) return fl ? { n: n, floorPct: fl } : null;
  return { n: n, etaD: (dK / dP) * 100 / capKwh, etaC: capKwh / (100 * (cK / cP)), kwhPerPctD: dK / dP, kwhPerPctC: cK / cP, floorPct: fl };
}

function calibrateEta_(slots, socPct, over, targetP) {
  var lo = 0.6, hi = 1.0;
  if (solisPathCost_(slots, socPct, over, hi) >= targetP) return hi;   // even a lossless machine would cost more than the real bill: nothing more to learn
  if (solisPathCost_(slots, socPct, over, lo) <= targetP) return lo;
  for (var i = 0; i < 28; i++) { var mid = (lo + hi) / 2; if (solisPathCost_(slots, socPct, over, mid) > targetP) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/** The efficiency a day is scored on: the one fitted to the real bill, unless the fit hit its limits (then it measured something else),
 *  in which case the efficiency measured over many days (the loss fit, already in `over`). Pure. */
function scoreEta_(etaFit, over) {
  var meas = plannerParams_(over).etaCharge;
  return etaFit > 0.995 || etaFit < 0.605 ? meas : etaFit;
}

/**
 * The three extra Helm replays behind "where Helm lost money": the same Helm given the real solar, the real house use, or both, over the rest of the
 * day it can see. Grid money only, pence. About a minute each, so a finished day's score no longer runs them (10 Dec 2026): helmGapsFillOne_ adds them
 * later, one day at a time.
 */
function scoreGaps_(simSlots, soc0, over, etaCal, forecastAt, p) {
  var swap = function (pvOk, ldOk) { return function (k) { return forecastAt(k).map(function (h, i) { var a = simSlots[k + i]; return a ? Object.assign({}, h, { pv: pvOk ? a.pv : h.pv, load: ldOk ? a.load : h.load }) : h; }); }; };
  var oursOver = Object.assign({ windows: INVERTER_WINDOWS }, over || {}, etaCal && typeof etaCal === 'object' ? etaCal : { physEta: etaCal });
  var cashModel = function (rows) { var t = 0; rows.forEach(function (r, i) { t += slotCostP_(simSlots[i], r.g, p); }); return t; };
  var sunOver = oursOver.robust && oursOver.robust.lean ? Object.assign({}, oursOver, { robust: Object.assign({}, oursOver.robust, { lean: 0 }) }) : oursOver;   // the real sun is certain: nothing to be careful about
  return { solarKnown: cashModel(replayMPC(simSlots, soc0, sunOver, swap(true, false)).rows), useKnown: cashModel(replayMPC(simSlots, soc0, oursOver, swap(false, true)).rows),
    bothKnown: cashModel(replayMPC(simSlots, soc0, sunOver, swap(true, true)).rows) };
}

/**
 * Score one window. `act` comes from buildActualSlots_, `forecastAt(k)` from makeForecastAt_().at.
 * over: planner parameters (include robust:{} to use the two-stage planner exactly as the live one does).
 */
/**
 * The model machine for one scored window (17 Dec 2026). The bill fit (etaCal) is kept as a fallback; the battery itself is matched to the real gauge
 * this day (gaugeFit_: charge and discharge separately, and the floor it stopped at), so identical actions give an identical battery path. Solis AI's
 * own battery flows are replayed on that machine (solisFlowRun_) and every other run is judged through that replay (resid = real bill - replay), so a
 * run doing exactly what Solis AI did costs exactly the real bill, and only different decisions make a difference.
 */
function scoreMachine_(slots, simSlots, socPct, soc0, over, cash) {
  var p = plannerParams_(over), etaFit = calibrateEta_(simSlots, socPct, over, cash), etaCal = scoreEta_(etaFit, over);
  var gfit = gaugeFit_(slots, socPct, p.capKwh, p.dt, p.gaugeCurve ? p : null), eta2 = gfit.ok ? { c: gfit.etaC, d: gfit.etaD } : { c: etaCal, d: etaCal };
  var floorFrac = gfit.floorPct ? Math.max(p.reserveFrac, gfit.floorPct / 100) : p.reserveFrac;
  // 18 Dec 2026: with the battery learned from minute readings (gaugeCurve, Battery.gs), the gauge is read along that curve, and the day's own fit
  // (on the same half-hour house figures the runs use) sets how far each kWh moves it, so Solis AI's actions move the simulated battery as they moved
  // the real one; the learned efficiencies are kept when the day had too little movement. The floor is the one the gauge stopped at.
  if (p.gaugeCurve) {
    eta2 = gfit.ok ? { c: gfit.etaC, d: gfit.etaD } : { c: p.etaCharge, d: p.etaDischarge };
    floorFrac = battKwhAtPct_(p, Math.max(p.floorPct || 0, gfit.floorPct || 0) || 11) / p.capKwh;
  }
  var overCal = Object.assign({}, over || {}, { etaCharge: eta2.c, etaDischarge: eta2.d, reserveFrac: floorFrac });
  var solisRun = solisFlowRun_(slots, simSlots, soc0, overCal);
  return { etaFit: etaFit, etaCal: etaCal, gfit: gfit, eta2: eta2, floorFrac: floorFrac, overCal: overCal, phys: { physEtaC: eta2.c, physEtaD: eta2.d, physReserveFrac: floorFrac }, solisRun: solisRun, resid: cash - solisRun.costP };
}

/** Pure (1 Jan 2027): what the inverter drew from the grid for itself while the battery was idle (bought beyond what the house used), kWh. Any battery policy pays it, but the replayed ones have no such draw. */
function idleDraw_(slots) {
  var t = 0; (slots || []).forEach(function (s) { if (s.ok === false || (Number(s.chargeKwh) || 0) + (Number(s.dischargeKwh) || 0) > 0.05) return; t += (Number(s.importKwh) || 0) + (Number(s.pv) || 0) * 0.5 - (Number(s.load) || 0) * 0.5 - (Number(s.exportKwh) || 0); });
  return Math.max(0, t) || 0;
}

function scoreWindow_(act, forecastAt, over, rest) {
  var p = plannerParams_(over), n = act.slots.length, slots = act.slots;
  if (!n || act.socPct[0] === null || act.socPct[n] === null) return { error: 'no battery readings for this window' };
  var soc0 = battKwhAtPct_(p, act.socPct[0]), socN = battKwhAtPct_(p, act.socPct[n]), ev0 = endValueP(soc0, over);
  function adj(cost, socEnd) { return cost - endValueP(socEnd, over) + ev0; }   // energy left in the battery is worth something

  var cash = 0, nosolar = 0, wear = 0, impKwh = 0, cheapKwh = 0, expKwh = 0, expIncomeP = 0, pvKwh = 0, loadKwh = 0, minImp = 1e9, k;
  slots.forEach(function (s) { if (s.imp < minImp) minImp = s.imp; });
  slots.forEach(function (s) {
    cash += s.importKwh * s.imp - s.exportKwh * s.exp - (s.toCarKwh || 0) * s.imp;   // energy the house gave the car is paid for by the car, at the import price
    nosolar += s.load * 0.5 * s.imp;           // the house's own use bought from the grid at that half hour's rate, no solar, no battery
    wear += s.dischargeKwh * p.wearPencePerKwh;
    impKwh += s.importKwh; expKwh += s.exportKwh; expIncomeP += s.exportKwh * s.exp; pvKwh += s.pv * 0.5; loadKwh += s.load * 0.5;
    if (s.imp <= minImp + 1e-9) cheapKwh += s.importKwh;
  });
  var solis = adj(cash + wear, socN);

  // The real system also draws a little for itself (inverter and battery standby) that the house-load counter does not show. The simulated runs carry it too, so they are not
  // judged on a machine with no running cost. The real Solis cost is untouched: its import counter already includes it.
  var sb = p.standbyKw || 0, simSlots = sb ? slots.map(function (x) { return Object.assign({}, x, { load: x.load + sb }); }) : slots;
  // The model must be as lossy as the real machine before anything is compared. Solis's real bill is known, and so is its battery level every half hour, so the round-trip
  // efficiency is found that makes the model, following Solis's own battery levels, cost exactly that bill. Ours, Predbat and plain fill then run on that same machine.
  // Only the machine's efficiency is learned this way; every decision is still made from the forecasts saved at the time.
  // the model machine for this day (scoreMachine_): the battery matched to its gauge, Solis AI's own flows replayed on it, and what is left over (resid)
  var M = scoreMachine_(slots, simSlots, act.socPct, soc0, over, cash), etaFit = M.etaFit, etaCal = M.etaCal, gfit = M.gfit, solisRun = M.solisRun, solisModel = M.solisRun.costP, resid = M.resid, overCal = M.overCal, phys = M.phys, solisModelKwh0 = 0;
  solisRun.rows.forEach(function (r) { if (r.g > 0) solisModelKwh0 += r.g * p.dt; });
  // r.car: what the car really got in that slot when it gives way to the battery (carYields); r.carExtraP: what charging the held-back car energy later cost more
  var cashModel0 = function (rows) { var t = 0; rows.forEach(function (r, i) { t += slotCostP_(r.car !== undefined ? Object.assign({}, simSlots[i], { car: r.car }) : simSlots[i], r.g, p) + (r.carExtraP || 0); }); return t; };
  var cashModel = function (rows) { return cashModel0(rows) + resid; };
  var ours = replayMPC(simSlots, soc0, Object.assign({ windows: INVERTER_WINDOWS }, over || {}, phys), forecastAt);   // only plans the inverter can carry out
  var perfect = hindsightCeiling(simSlots, soc0, overCal);
  var plain = simulateSelfUse(simSlots, soc0, overCal, function (i) { return slots[i].imp <= minImp + 1e-9; }, 1.0);
  var oursP = Object.assign({}, over || {}, phys); delete oursP.robust;
  var knowing = replayMPC(simSlots, soc0, oursP, function (k) { return simSlots.slice(k).map(function (x) { return { t: x.t, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp, car: x.car || 0 }; }); });
  // The benchmark must be the best result known for this day. The slot-by-slot search behind "perfect" rounds the battery level, so it can land a penny or two
  // above a real run. So the same planner run with perfect forecasts is tried too, and "perfect" is never allowed to cost more than anything actually scored.
  var best = { cost: adj(perfect.costP, perfect.socEnd), rows: perfect.rows, raw: perfect.costP, socEnd: perfect.socEnd };
  [[adj(knowing.costP, knowing.socEnd), knowing.rows, knowing.costP, knowing.socEnd], [adj(ours.costP, ours.socEnd), ours.rows, ours.costP, ours.socEnd], [adj(plain.costP, plain.socEnd), plain.rows, plain.costP, plain.socEnd]].forEach(function (c) { if (c[0] < best.cost) best = { cost: c[0], rows: c[1], raw: c[2], socEnd: c[3] }; });
  var perfectRows = best.rows, perfectCost = Math.min(best.cost, solis);

  // Where Helm loses money against hindsight (finished days only, it costs three more replays): the same Helm, given the real solar, the real house use, or both,
  // over the rest of the day it can see. What each fix saves is what that forecast cost it; what is left with both known is the planning itself.
  var gaps = null;
  if (SCORE_GAPS_ && !(rest && rest.length)) {
    gaps = scoreGaps_(simSlots, soc0, over, phys, forecastAt, p); Object.keys(gaps).forEach(function (k) { gaps[k] += resid; }); gaps.helm = cashModel(ours.rows);
  }

  // Everything now runs on the calibrated machine, so each run's cost is simply what that machine would have paid the energy company for the same days. Solis is the real bill.
  var gridPlain = { solis: cash, ours: cashModel(ours.rows), plain: cashModel(plain.rows) };
  gridPlain.perfect = Math.min(cash, cashModel(best.rows));
  gridPlain.solisModelP = solisModel; gridPlain.residP = resid; gridPlain.etaFit = etaFit; gridPlain.gauge = gfit;   // what the model says for Solis's own path (equals the real bill when the calibration could reach it)
  var kwhOf = function (rows) { var t = 0; rows.forEach(function (r) { if (r.g > 0) t += r.g * p.dt; }); return t; }, solisModelKwh = solisModelKwh0;
  var workings = { modelP: { solis: solisModel, ours: cashModel(ours.rows), plain: cashModel(plain.rows) }, modelKwh: { solis: solisModelKwh, ours: kwhOf(ours.rows), plain: kwhOf(plain.rows) }, realKwh: impKwh };

  // A day still going: a part-day total is unfair because the policies end at different battery levels. So each one is carried to midnight: what it has cost so far,
  // plus the best the forecast allows for the rest of the day from the level it is at, minus the value of what is left at midnight. The same forecast is used for all of them.
  var projP = null;
  if (rest && rest.length) {
    // The rest of today in money only: what has been paid so far plus the grid money the plan for the rest of the day would spend. Energy left in the battery at midnight is shown, not priced.
    var part = function (raw, soc) { var r = planWithWear_(rest, soc, over); return { sofar: raw, rest: r.cashP, left: r.socEnd, nowKwh: soc, total: raw + r.cashP }; };
    var ps0 = { solis: part(gridPlain.solis, socN), ours: part(gridPlain.ours, ours.socEnd), plain: part(gridPlain.plain, plain.socEnd) };
    projP = { solis: ps0.solis.total, ours: ps0.ours.total, plain: ps0.plain.total, parts: ps0, ev0: ev0 };
  }
  var actualPath = act.socPct.map(function (v) { return v; });
  // Battery % at the end of the first cheap-rate run of the window (for Go: 05:30). Shows each policy's habit,
  // such as Solis AI stopping at 71% instead of filling.
  var cheapEnd = -1, first = -1;
  for (k = 0; k < n; k++) if (slots[k].imp <= minImp + 1e-9) { first = k; break; }
  if (first >= 0) { cheapEnd = first; while (cheapEnd < n && slots[cheapEnd].imp <= minImp + 1e-9) cheapEnd++; }
  var ps = { actual: actualPath, ours: socPathPct_(soc0, ours.rows, over), perfect: socPathPct_(soc0, perfectRows, over), plain: socPathPct_(soc0, plain.rows, over) };
  var atCheapEnd = {};
  Object.keys(ps).forEach(function (key) { atCheapEnd[key] = cheapEnd >= 0 && ps[key][cheapEnd] !== null ? ps[key][cheapEnd] : null; });
  return {
    socAtCheapEndPct: atCheapEnd, cheapEndSlot: cheapEnd,
    slots: n, startMs: act.startMs, endMs: act.endMs,
    nosolarCostP: nosolar, projP: projP,
    // costP is only money paid to the energy company. Wear and the value of energy left in the battery are not paid anywhere, so they are kept apart (wearP, fairP) and never added in.
    costP: { solis: gridPlain.solis, ours: gridPlain.ours, perfect: Math.min(gridPlain.perfect, gridPlain.ours, gridPlain.plain, gridPlain.solis), plain: gridPlain.plain },
    fairP: { solis: solis, ours: adj(ours.costP, ours.socEnd), perfect: perfectCost, plain: adj(plain.costP, plain.socEnd) },
    wearP: { solis: wear, ours: wearFromRows_(soc0, ours.rows, over), plain: wearFromRows_(soc0, plain.rows, over) },
    cashP: { solis: cash + wear },
    // Plain money so far. Solis is the real grid import less export. Every other run is Solis's real figure plus what the difference in battery makes: the same model prices both
    // Solis's own battery path and that run's path, and only the difference is added. So where two battery paths match, the costs match, and anything the model gets wrong
    // for both (losses, standby) cancels out. More stored means more grid energy at the rate it was charged; less means less; import that was not for the battery follows from the model.
    gridP: gridPlain, workings: workings, etaCal: etaCal, gauge: gfit,
    storedKwh: { solis: socN, ours: ours.socEnd, plain: plain.socEnd, perfect: best.socEnd },
    paths: ps,
    oursActions: ours.rows.map(function (r) { return r.label; }),
    oursWindows: ours.windows, gaps: gaps,
    idleKwh: idleDraw_(slots), slotImportKwh: slots.map(function (s) { return s.importKwh; }), slotImpP: slots.map(function (s) { return s.imp; }),   // for the small grid draws (HelmReal.gs)
    pvKwh: pvKwh, loadKwh: loadKwh, importKwh: impKwh, importCheapKwh: cheapKwh, exportKwh: expKwh, exportIncomeP: expIncomeP,
    socStartPct: act.socPct[0], socEndPct: act.socPct[n], coverage: act.coverage, loadDerived: act.loadDerived
  };
}

if (typeof module !== 'undefined') {
  module.exports = Object.assign(module.exports || {}, {
    gaugeFit_: gaugeFit_, gaugeLearned_: gaugeLearned_, solisFlowRun_: solisFlowRun_, scoreMachine_: scoreMachine_,
    idleDraw_: idleDraw_, calibrateEta_: calibrateEta_, scoreEta_: scoreEta_, solisPathCost_: solisPathCost_, spreadCounter_: spreadCounter_, counterDip_: counterDip_, socAt_: socAt_, buildActualSlots_: buildActualSlots_, makeForecastAt_: makeForecastAt_,
    forecastCoverage_: forecastCoverage_, scoreWindow_: scoreWindow_, SCORE_SLOT_MS: SCORE_SLOT_MS
  });
}
