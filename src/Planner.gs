/**
 * Planner.gs - the brain. Pure JavaScript, no Google APIs, so the same file
 * runs in Apps Script and in Node for testing.
 *
 * Units: kW for power, kWh for energy, pence for money, 0.5 h slots.
 * Battery energy is measured at the battery terminals. Efficiency losses are
 * applied on the AC side: charging draws energy/etaCharge from the AC bus,
 * discharging delivers energy*etaDischarge to it.
 *
 * Slot object: { t, load, pv, imp, exp, car? }
 *   t    ISO time string or ms (only passed through)
 *   load house load, kW        pv   solar generation, kW
 *   imp  import price, p/kWh   exp  export price, p/kWh
 *   car  optional: the car charging (kW), outside the inverter's view (see slotCostP_)
 */

/** How many timed windows the inverter takes per day (Solis time-of-use: 6 charge and 6 discharge slots). Helm is scored only on plans that fit. */
var INVERTER_WINDOWS = { charge: 6, discharge: 6 };

var PLANNER_DEFAULTS = {
  dt: 0.5,
  capKwh: 14.4,            // usable battery capacity
  reserveFrac: 0.11,       // minimum reserve, fraction of usable
  levels: 120,             // battery energy grid resolution
  etaCharge: 0.95,         // workbook assumes 95% each way
  etaDischarge: 0.95,
  maxChargeKw: 5,          // CONFIRM against the inverter and battery settings
  maxDischargeKw: 5,
  exportLimitKw: 6,        // G99 limit
  importMaxKw: 0,          // the inverter's import limit (kW), 0 = none: the house plus battery charging stay under it (the car is not on the inverter)
  supplyMaxKw: 0,          // the main fuse (kW), 0 = none: the house, battery charging and the car together stay under it
  exportEnabled: false,    // false until Octopus approves Agile Outgoing
  brownExportOk: false,    // false: never export more than the solar surplus
  wearPencePerKwh: 3,      // battery wear cost per kWh discharged (estimate)
  terminalPencePerKwh: 6.5, // value of energy left at the horizon end (tested 6.5 to 35: no better in consistent backtests)
  tradeMarginPencePerKwh: 1, // grid power put into the battery must earn at least this much more than it cost, after losses and wear (decisions only, never a cost). 1p from 16 Dec 2026, re-swept with the measured battery (16.2 kWh, 92.4% each way): cash + 3p wear 29 Nov-10 Dec 0p 29.08, 1p 27.91, 2p 28.51, 3p 28.33, 5p 28.45 (Solis AI 31.13); unseen 11-15 Dec 0p 12.58, 1p 12.60, 2p 12.62, 3p 12.68. Was 2p from 14 Dec on the wrong battery figures
  slotPenaltyPence: 0,     // per half hour of grid charging or battery selling, to favour fewer, longer blocks (after Predbat's plan fragmentation). Off: over the saved days
                           // (3 Dec) it cost about 3p a day and the replay already fitted the inverter's 6 slots; the commands are trimmed to 6 instead (helmCommands_)
  chargeSoonerPence: 0,    // per kWh of grid charging, times the slot's place in the plan: breaks ties between equally cheap half hours towards the soonest, so the battery
                           // fills from the start of the cheap window and has slack for losses (14 Dec 2026: charging left until 04:00 could only reach the 75% target)
  carYields: false,        // true: under the import limit the battery charges first and the car takes what is left (the zappi's own grid limit turns it down), and any car
                           // energy it could not take is charged later in the replay; false: the car keeps its rate and the battery fits around it
  carMaxKw: 7.4,           // the zappi's top rate, for catching up car energy that was held back
  cheapSellOverP: 2,       // battery power may be sold during the cheap rate only when that half hour pays this much more than the plan's average (24 Dec 2026). On a deal
                           // that pays one price all day, buying and selling in the same cheap hours looked worth 1.8p a kWh, so the plan went round and round every half
                           // hour all night: about two extra battery fills a day for pennies, and a supplier could object. null = no rule (the best-possible run)
  sellLaterPence: 0.003,   // on a deal with set export prices, per kWh sold and half hour early: with one price all day the plan sold at the first chance, then ran short at the
                           // day rate when the day turned out worse. Selling late is worth the same and leaves room for a poor forecast (24 Dec 2026)
  cheapSellMinP: 2,        // on an export deal whose price moves (Agile), or this much profit a kWh after the refill, losses and wear: worth about 10p a day on Intelligent Go
  sellReserveKwh: 0,       // kWh kept back when selling before the next cheap window: the plan sells as if the house will use this much more after the first sale
  terminalAuto: true       // value energy left at the end of the plan at what it would cost to refill (cheapest import ahead, plus losses and wear), as Predbat does; false = terminalPencePerKwh
};

function plannerParams_(over) {
  var p = {}, k;
  for (k in PLANNER_DEFAULTS) p[k] = PLANNER_DEFAULTS[k];
  if (over) for (k in over) p[k] = over[k];
  // 18 Dec 2026: gaugeCurve (battery-side kWh per 1% of the gauge, one figure per 10% band, learned in Battery.gs): the battery is then counted in
  // kWh along that curve, so its size is the curve's total and the floor (floorPct on the gauge) is the energy below it
  if (p.gaugeCurve && p.gaugeCurve.length >= 10) {
    p.capKwh = battKwhAtPct_(p, 100);
    if (p.floorPct) p.reserveFrac = Math.max(p.reserveFrac || 0, battKwhAtPct_(p, p.floorPct) / p.capKwh);   // a higher floor asked for (a day's own, in scoring) stands
  }
  p.step = p.capKwh / p.levels;
  p.reserveKwh = p.reserveFrac * p.capKwh;
  p.minLevel = Math.ceil(p.reserveFrac * p.levels - 1e-9);
  return p;
}

/** Battery kWh at a gauge reading (%): along p.gaugeCurve when there is one (the bottom of the gauge holds more per 1% than the middle), else
 *  in proportion to p.capKwh. Every conversion between the gauge and the planner's kWh goes through these two. */
function battKwhAtPct_(p, pct) {
  if (pct === null || pct === undefined || isNaN(pct)) return null;
  var c = p && p.gaugeCurve, x = Math.max(0, Math.min(100, Number(pct)));
  if (!c || c.length < 10) return x / 100 * ((p && p.capKwh) || 0);
  var w = 100 / c.length, e = 0; for (var b = 0; b < c.length; b++) { var lo = b * w, hi = lo + w; if (x <= lo) break; e += (Math.min(x, hi) - lo) * c[b]; }
  return e;
}
/** The gauge reading (%) for battery kWh: the inverse of battKwhAtPct_. */
function battPctAtKwh_(p, kwh) {
  if (kwh === null || kwh === undefined || isNaN(kwh)) return null;
  var c = p && p.gaugeCurve, e = Math.max(0, Number(kwh));
  if (!c || c.length < 10) return (p && p.capKwh) ? e / p.capKwh * 100 : null;
  var w = 100 / c.length; for (var b = 0; b < c.length; b++) { var band = c[b] * w; if (e <= band + 1e-12) return b * w + e / c[b]; e -= band; }
  return 100;
}

/** Grid power for a slot given battery AC-side power b (kW, + = charging). */
function gridFor_(slot, b, p) {
  var net = slot.load - slot.pv;
  var g = net + b;
  if (g < 0) {
    var lim = p.exportEnabled ? p.exportLimitKw : 0;
    if (!p.brownExportOk) lim = Math.min(lim, Math.max(0, -net));
    if (-g > lim) g = -lim; // surplus solar is curtailed
  }
  return g;
}

/**
 * Money for one slot, house only. slot.car (kW, optional) is the car charging in that slot, wired where the inverter cannot see it: the meter sees the
 * house and the car together, so anything the house sends out goes into the car first and only the rest is exported. The car pays for its own charge at
 * the import price, so the house is credited at that price for what it gives the car, and is paid the export price only for what reaches the grid.
 */
function slotCostP_(slot, g, p) {
  var c = slot.car > 0 ? slot.car : 0;
  if (!c) return (g > 0 ? g * slot.imp : g * slot.exp) * p.dt;
  var m = g + c;
  return ((m > 0 ? m * slot.imp : m * slot.exp) - c * slot.imp) * p.dt;
}

/** What a kWh left in the battery at the end is worth (pence): what it would cost to put back, i.e. the cheapest import ahead, grossed up for losses, plus wear; never more than the dearest import can save. */
function leftoverP_(slots, p) {
  if (!p.terminalAuto || !slots.length) return p.terminalPencePerKwh * p.etaDischarge;
  var mnI = 1e9, mxI = 0; for (var k = 0; k < slots.length; k++) { if (slots[k].imp < mnI) mnI = slots[k].imp; if (slots[k].imp > mxI) mxI = slots[k].imp; }
  return Math.max(1, Math.min(mnI / (p.etaCharge * p.etaDischarge) + p.wearPencePerKwh, mxI * p.etaDischarge - p.wearPencePerKwh));
}

/** Battery AC power for moving the battery by dE kWh (terminals) in one slot. */
function powerFor_(dE, p) {
  return dE >= 0 ? dE / (p.etaCharge * p.dt) : dE * p.etaDischarge / p.dt;
}

/**
 * Best plan over the given slots by dynamic programming.
 * soc0 is in kWh. Returns { costP, slots:[{t,b,g,soc,costP}], socEnd }.
 */
function plan(slots, soc0, over, constraint) {
  var p = plannerParams_(over), K = slots.length, N = p.levels;
  var W = N + 1, V = new Float64Array((K + 1) * W), C = new Int16Array(K * W);
  var i, j, k, E_i;
  var termP = leftoverP_(slots, p);
  for (i = 0; i <= N; i++) V[K * W + i] = i < p.minLevel ? 1e9 : -termP * i * p.step;
  // optional constraint: at least constraint.kwh of charge at the START of slot constraint.idx
  // exact: the level must equal constraint.kwh, so every solar scenario shares the same overnight charge
  // never below the lowest allowed level: the 11% target used to round to level 13 under minLevel 14 and was never feasible (audit 16 Dec 2026)
  var needLevel = constraint ? Math.max(p.minLevel, Math.round(constraint.kwh / p.step)) : 0;
  function blocked_(lvl) { return constraint.exact ? lvl !== needLevel : lvl < needLevel; }
  if (constraint && constraint.idx >= K) for (i = 0; i <= N; i++) if (blocked_(i)) V[K * W + i] = 1e9;
  var upSteps = Math.floor(p.maxChargeKw * p.etaCharge * p.dt / p.step + 1e-9);
  var downSteps = Math.floor(p.maxDischargeKw * p.dt / p.etaDischarge / p.step + 1e-9);
  // A move's cost in a slot depends only on how many levels the battery moves (d = j - i), not where it starts, so it is worked out once per move and slot
  // (audit 16 Dec 2026: 13.5x faster, identical plans; the additions happen in the same order, so the results are the same to the last bit).
  var lowI = 1e9, highI = 0, avX = 0, xs = {}; for (k = 0; k < K; k++) { xs[Math.round(slots[k].exp * 10)] = 1; if (slots[k].imp < lowI) lowI = slots[k].imp; if (slots[k].imp > highI) highI = slots[k].imp; avX += slots[k].exp / K; }
  var moves = Object.keys(xs).length > 6;   // a deal with set prices has one to three, and perhaps an Axle event
  var noSell = p.cheapSellOverP === null || !(highI - lowI > 1) ? null : function (s) { return s.imp <= lowI + 0.01 && s.exp <= avX + p.cheapSellOverP && !(moves && s.exp * p.etaDischarge - lowI / p.etaCharge - p.wearPencePerKwh >= p.cheapSellMinP); };
  var nMoves = upSteps + downSteps + 1, moveCost = new Float64Array(nMoves), moveOk = new Uint8Array(nMoves), d, q;
  for (k = K - 1; k >= 0; k--) {
    var s = slots[k], shut = noSell && noSell(s), spare = Math.min(0, s.load - s.pv);
    for (d = -downSteps; d <= upSteps; d++) {
      var dE = d * p.step;
      var b = powerFor_(dE, p);
      var g = gridFor_(s, b, p);
      q = d + downSteps;
      moveOk[q] = (b > 0 && ((p.importMaxKw && g > p.importMaxKw + 1e-9) || (p.supplyMaxKw && !p.carYields && s.car > 0 && g + s.car > p.supplyMaxKw + 1e-9))) || (shut && b < 0 && g < spare - 1e-9) ? 0 : 1;   // selling on the cheap rate; or charging would take the inverter over its limit, or the supply over the main fuse with the car (with carYields the car makes room)
      moveCost[q] = slotCostP_(s, g, p) + (dE < 0 ? -dE * p.wearPencePerKwh : 0) + (b > 0 && g > 0 ? Math.min(b, g) * p.dt * (p.tradeMarginPencePerKwh || 0) : 0) + ((b > 0.05 && g > 0.05) || (b < -0.05 && g < -0.05) ? (p.slotPenaltyPence || 0) : 0) + (!moves && p.sellLaterPence && b < 0 && g < spare ? Math.min(-b, spare - g) * p.dt * p.sellLaterPence * (K - k) : 0) + (p.chargeSoonerPence && b > 0 && g > 0 ? Math.min(b, g) * p.dt * p.chargeSoonerPence * k : 0);
    }
    var next = (k + 1) * W;
    for (i = p.minLevel; i <= N; i++) {
      var best = 1e18, bj = i;
      var jlo = Math.max(p.minLevel, i - downSteps), jhi = Math.min(N, i + upSteps);
      for (j = jlo; j <= jhi; j++) {
        q = j - i + downSteps;
        if (!moveOk[q]) continue;
        var c = moveCost[q] + V[next + j];
        if (c < best) { best = c; bj = j; }
      }
      V[k * W + i] = best; C[k * W + i] = bj;
    }
    if (constraint && k === constraint.idx) {
      for (i = 0; i <= N; i++) if (blocked_(i)) V[k * W + i] = 1e9;
    }
  }
  var idx = Math.round(soc0 / p.step);
  idx = Math.max(p.minLevel, Math.min(N, idx));
  var value = V[idx]; // total including wear, terminal value and any constraint (1e9 or more = infeasible)
  var out = [], total = 0, cur = idx;
  for (k = 0; k < K; k++) {
    var nj = C[k * W + cur], dE2 = (nj - cur) * p.step;
    var b2 = powerFor_(dE2, p), g2 = gridFor_(slots[k], b2, p);
    var cost = slotCostP_(slots[k], g2, p);
    total += cost;
    out.push({ t: slots[k].t, b: b2, g: g2, soc: nj * p.step, costP: cost });
    cur = nj;
  }
  return { costP: total, value: value, feasible: value < 1e8, slots: out, socEnd: cur * p.step, startIdx: idx };
}

/** Index of the first slot of the next cheap-import window that starts after slot 0 (if slot 0 is already cheap, the one after this window), or slots.length. */
function nextCheapStart_(slots) {
  var min = 1e9, i; for (i = 0; i < slots.length; i++) if (slots[i].imp < min) min = slots[i].imp;
  var cheap = function (k) { return slots[k].imp <= min + 0.01; };
  for (i = 1; i < slots.length; i++) if (cheap(i) && !cheap(i - 1)) return i;
  return slots.length;
}

/**
 * plan(), keeping p.sellReserveKwh back when it sells (15 Dec 2026, Billy): if the plan sells to the grid before the next cheap window, its sales are cut
 * by that much, cheapest sale first, and the energy stays in the battery, so the evening is not sold right down to the forecast. (Padding the house
 * load instead was tried: the battery-level grid rounds a 1 kWh reserve away.) Without a sale, or with no reserve set, it is plan() unchanged.
 */
function planReserve_(slots, soc0, over, constraint) {
  var r = plan(slots, soc0, over, constraint), p = plannerParams_(over), X = p.sellReserveKwh || 0;
  if (!(X > 0) || !r.feasible) return r;
  var end = Math.min(nextCheapStart_(slots), r.slots.length), sells = [], k;
  for (k = 0; k < end; k++) if (r.slots[k].b < -0.05 && r.slots[k].g < -0.05) sells.push(k);
  if (!sells.length) return r;
  sells.sort(function (a, b) { return slots[a].exp - slots[b].exp || b - a; });
  var left = X, cut = {};
  sells.forEach(function (i) { if (left <= 1e-9) return; var c = Math.min(left, -r.slots[i].g * p.dt, -r.slots[i].b * p.dt); cut[i] = c; left -= c; });
  var total = 0, soc = soc0;
  r.slots = r.slots.map(function (x, i) {
    var b = cut[i] ? x.b + cut[i] / p.dt : x.b, g = gridFor_(slots[i], b, p), c = slotCostP_(slots[i], g, p); total += c;
    soc = Math.max(p.reserveKwh, Math.min(p.capKwh, soc + (b >= 0 ? b * p.etaCharge * p.dt : b * p.dt / p.etaDischarge)));
    return { t: x.t, b: b, g: g, soc: soc, costP: c };
  });
  r.costP = total; r.socEnd = soc; r.reserveKwh = X - left;
  return r;
}

/** Index of the slot where the next cheap-import window ends (first dearer slot after a cheap run), or -1. */
function cheapWindowEnd_(slots) {
  var min = 1e9, i;
  for (i = 0; i < slots.length; i++) if (slots[i].imp < min) min = slots[i].imp;
  var inCheap = false;
  for (i = 0; i < slots.length; i++) {
    var cheap = slots[i].imp <= min + 0.01;
    if (cheap) inCheap = true;
    else if (inCheap) return i;
  }
  return -1;
}

var ROBUST_DEFAULTS = {
  pvScenarios: [{ m: 0.4, w: 0.2 }, { m: 0.7, w: 0.3 }, { m: 1.0, w: 0.35 }, { m: 1.25, w: 0.15 }],
  targets: [0.11, 0.3, 0.45, 0.6, 0.75, 0.9, 1.0]   // candidate charge levels at the end of the cheap window
};

/**
 * Pure: the solar cases from the engine's own likely range for the day after the cheap window (13 Dec 2026), in place of the fixed 40-125%.
 * cfg.ranges = { 'YYYY-MM-DD': { lo, hi } } (p10 and p90 of the day's total as fractions of the middle forecast), cfg.dateOf(ms) -> that date.
 * Three cases weighted 0.3 / 0.4 / 0.3 (Swanson's rule for p10 / p50 / p90). Null when there is no range for that day.
 */
function robustRangeScen_(cfg, tMs) {
  if (!cfg || !cfg.ranges || typeof cfg.dateOf !== 'function' || tMs === null || tMs === undefined) return null;
  var r = cfg.ranges[cfg.dateOf(tMs)]; if (!r || !(r.lo >= 0 && r.lo <= 1 && r.hi >= 1 && r.hi <= 4)) return null;
  return [{ m: r.lo, w: 0.3 }, { m: 1, w: 0.4 }, { m: r.hi, w: 0.3 }];
}

/**
 * Pure: the solar the plan itself counts on, weighted by how sure that day's forecast is (25 Dec 2026, Billy). On a sure day it takes nearly the whole
 * forecast; on an unsure one it counts on less, because sun that doesn't come is bought at the day rate, while extra sun is only stored or sold.
 * weight = e^(-lean x spread), where the spread is read from the day's own 8-in-10 range ({lo, hi} in cfg.ranges). Days with no range are left alone.
 */
function robustLean_(slots, cfg) {
  if (!cfg || !(cfg.lean > 0) || !cfg.ranges || typeof cfg.dateOf !== 'function') return slots;
  var w = {}, any = false;
  var out = slots.map(function (x) {
    if (!(x.pv > 0)) return x;
    var d = cfg.dateOf(x.t); if (w[d] === undefined) { var r = cfg.ranges[d]; w[d] = r && r.lo > 0 && r.lo <= 1 && r.hi >= 1 && r.hi <= 4 ? Math.exp(-cfg.lean * Math.log(r.hi / r.lo) / 2.5632) : 1; }
    if (w[d] === 1) return x; any = true; return Object.assign({}, x, { pv: x.pv * w[d] });
  });
  return any ? out : slots;
}

/**
 * Two-stage plan. Stage 1: pick how full the battery should be when the cheap
 * window ends. Stage 2: play out the following hours under several solar
 * outcomes (cautious, expected, optimistic). The target with the lowest
 * probability-weighted cost wins, and the real plan is then built to reach it.
 * A shortfall costs far more than over-charging, so this charges more on days
 * when the solar forecast is uncertain.
 */
function planRobust(slots, soc0, over) {
  var p = plannerParams_(over), cfg = over && over.robust ? over.robust : ROBUST_DEFAULTS;
  var scen = cfg.pvScenarios || ROBUST_DEFAULTS.pvScenarios, targets = (cfg.targets || ROBUST_DEFAULTS.targets).slice();
  var idx0 = cheapWindowEnd_(slots), rs = robustRangeScen_(cfg, idx0 > 0 && idx0 < slots.length ? slots[idx0].t : null); if (rs) scen = rs;
  var anchorFrac = cfg.anchorFrac === undefined ? 1.0 : cfg.anchorFrac;     // today's behaviour: fill to 100%
  var margin = cfg.marginP === undefined ? 0 : cfg.marginP;                // pence it must beat the fill-to-100% plan by (0 scored best in the real-day backtest)
  var idx = cheapWindowEnd_(slots);
  if (idx <= 0 || idx >= slots.length) return planReserve_(robustLean_(slots, cfg), soc0, over);
  if (targets.indexOf(anchorFrac) < 0) targets.push(anchorFrac);
  var best = null, bestCost = 1e18, anchorKwh = null, anchorCost = null, t, s, k;
  for (t = 0; t < targets.length; t++) {
    var kwh = targets[t] * p.capKwh;
    if (kwh < p.reserveKwh) kwh = p.reserveKwh;
    var exp = 0, ok = true;
    for (s = 0; s < scen.length; s++) {
      var alt = slots.map(function (x, i) { return { t: x.t, load: x.load, pv: i >= idx ? x.pv * scen[s].m : x.pv, imp: x.imp, exp: x.exp, car: x.car || 0 }; });
      var r = plan(alt, soc0, over, { idx: idx, kwh: kwh, exact: true });
      if (!r.feasible) { ok = false; break; }
      exp += scen[s].w * r.value;
    }
    if (!ok) continue;
    if (targets[t] === anchorFrac) { anchorKwh = kwh; anchorCost = exp; }
    if (exp < bestCost) { bestCost = exp; best = kwh; }
  }
  if (best === null) return planReserve_(robustLean_(slots, cfg), soc0, over);
  // Switch away from today's behaviour only when the forecasts promise a clear gain.
  var chosen = best, reason = 'planner';
  if (anchorKwh !== null && bestCost > anchorCost - margin) { chosen = anchorKwh; reason = 'anchor'; }
  var out = planReserve_(robustLean_(slots, cfg), soc0, over, { idx: idx, kwh: chosen, exact: true });
  out.targetKwh = chosen; out.windowEndIdx = idx; out.reason = reason;
  out.gainP = anchorCost === null ? null : anchorCost - bestCost;
  return out;
}

/** Pure: for a plan's rows [{a, imp, exp, g, load, pv}]: a hold stays a hold on the cheap rate, by day when a later export price pays for it, or while spare solar is worth more sold than stored; otherwise it is self-use. */
function helmHoldRule_(rows, p) {
  var after = [], best = 0;
  for (var i = rows.length - 1; i >= 0; i--) { after[i] = best; if (Number(rows[i].exp) > best) best = Number(rows[i].exp); }
  rows.forEach(function (r, i) {
    if (r.a !== 'HOLD') return;
    var cheap = cheapHold_(rows, i) && r.load > r.pv, day = (Number(r.g) || 0) > 0.05 && after[i] * p.etaDischarge - p.wearPencePerKwh > r.imp + (p.tradeMarginPencePerKwh || 0);
    // 24 Dec 2026, from a year of real days: solar well above the house, going out now because the plan fills the battery from later, cheaper solar. A hold slot
    // (almost no battery current) lets it out; plain self-use would fill the battery with it first. 1 kW to spare, so a passing cloud doesn't buy at the day rate.
    var solarOut = (Number(r.g) || 0) < -0.5 && (Number(r.pv) || 0) - (Number(r.load) || 0) >= 1;
    if (!(cheap || day || solarOut)) r.a = 'SELF_USE';
  });
  return rows;
}

/**
 * Pure: is keeping the battery for later worth buying the house's power now at price impNow? Only when a later export price in the plan, after the
 * battery's losses and wear, beats it by the trade margin (4 Dec 2026: Agile paid 47-50p from 16:00 while the day rate was 34.7p, and Helm let the
 * battery run the house all day instead).
 */
function dayHoldPays_(horizon, impNow, p) {
  var best = 0; for (var i = 1; i < horizon.length; i++) if (horizon[i].exp > best) best = horizon[i].exp;
  return best * p.etaDischarge - p.wearPencePerKwh > impNow + (p.tradeMarginPencePerKwh || 0);
}

/**
 * Plain-words label for a planned slot (used for the report and, later, slots). p: the planner's settings.
 * 31 Dec 2026 (Billy: "why would Helm fill from grid at day rate"): the plan moves the battery in whole steps (about 0.28 kW over a half hour). When the spare
 * sun falls between two steps it rounds up, and the sliver of grid that takes made the half hour a grid charge at 34.7p. While there is spare sun, a grid
 * share within one step is rounding: the battery just takes the sun.
 */
function classify(slot, planned, p) {
  var net = slot.load - slot.pv;
  if (p && net < 0 && planned.b > 0.05 && planned.g > 0 && planned.g <= p.step / (p.etaCharge * p.dt) + 1e-9) return 'SOLAR_CHARGE';
  if (planned.b > 0.05) return planned.g > Math.max(net, 0) + 0.05 ? 'GRID_CHARGE' : 'SOLAR_CHARGE';
  if (planned.b < -0.05) return planned.g < -0.05 ? 'EXPORT' : 'DISCHARGE';
  return 'HOLD';
}

/** Apply a battery action to the real battery against actual load and solar. */
function applySlot(soc, bWanted, slot, p) {
  var net = slot.load - slot.pv;
  var b = bWanted;
  var maxIn = Math.min(p.maxChargeKw, (p.capKwh - soc) / (p.etaCharge * p.dt));
  var maxOut = Math.min(p.maxDischargeKw, Math.max(0, soc - p.reserveKwh) * p.etaDischarge / p.dt);
  if (b > maxIn) b = maxIn;
  if (b < -maxOut) b = -maxOut;
  if (p.importMaxKw && b > 0) b = Math.min(b, Math.max(0, p.importMaxKw - (slot.load - slot.pv)));   // the inverter's own limit (house + battery)
  if (p.supplyMaxKw && b > 0 && !p.carYields && slot.car > 0) b = Math.min(b, Math.max(0, p.supplyMaxKw - (slot.load - slot.pv) - slot.car));   // the main fuse, with the car (with carYields the car makes room)
  var g = gridFor_(slot, b, p);
  var dE = b >= 0 ? b * p.etaCharge * p.dt : b * p.dt / p.etaDischarge;
  return { soc: soc + dE, b: b, g: g, costP: slotCostP_(slot, g, p) + (dE < 0 ? -dE * p.wearPencePerKwh : 0) };
}

/**
 * What a plain scheduled inverter does: self-use, plus a grid-charge window
 * to a target level. isCharge(slotIndex) says whether a slot is in the window.
 */
function simulateSelfUse(actual, soc0, over, isCharge, targetFrac) {
  var p = plannerParams_(over), soc = soc0, total = 0, rows = [];
  for (var k = 0; k < actual.length; k++) {
    var s = actual[k], net = s.load - s.pv, b = 0;
    if (isCharge && isCharge(k) && soc < targetFrac * p.capKwh) {
      b = Math.min(p.maxChargeKw, (targetFrac * p.capKwh - soc) / (p.etaCharge * p.dt));
    } else if (net > 0) {
      b = -Math.min(net, p.maxDischargeKw);
    } else {
      b = Math.min(-net, p.maxChargeKw);
    }
    var r = applySlot(soc, b, s, p);
    soc = r.soc; total += r.costP; rows.push(r);
  }
  return { costP: total, rows: rows, socEnd: soc };
}

/**
 * Rolling-horizon replay of this planner: at every slot, plan from the forecast
 * available then, apply only the first action to the real battery.
 * forecastAt(k) returns the horizon slots (forecast load/pv, known prices).
 * actual[k] is what really happened. Returns cost and per-slot rows.
 */
function replayMPC(actual, soc0, over, forecastAt) {
  var p = plannerParams_(over), soc = soc0, total = 0, rows = [];
  // physEta: how efficient the real machine is, used only to move the battery; the plan is still made with the belief in `over`
  // 17 Dec 2026: physEtaC / physEtaD / physReserveFrac: the real battery's own charge and discharge response and the floor it really stops at, fitted
  // from Solis AI's battery gauge that day (gaugeFit_), so the same actions move the simulated battery exactly as they moved the real one
  var pp = over && (over.physEta || over.physEtaC || over.physEtaD || over.physReserveFrac) ? plannerParams_(Object.assign({}, over, {
    etaCharge: over.physEtaC || over.physEta || p.etaCharge, etaDischarge: over.physEtaD || over.physEta || p.etaDischarge, reserveFrac: over.physReserveFrac || p.reserveFrac })) : p;
  // over.windows {charge, discharge}: the inverter takes only so many timed windows a day (Solis time-of-use slots). A hold is a charge window at almost no
  // current (the battery does not discharge inside a charge window). Once the day's windows are used up, the inverter just does self-use.
  var W = over && over.windows, used = { charge: 0, discharge: 0, refused: 0 }, prevKind = null
  var carDue = { kwh: 0, p: 0 };   // car energy held back under the import limit (carYields): kWh, and what it would have cost when it was wanted
  for (var k = 0; k < actual.length; k++) {
    var horizon = forecastAt(k);
    var pl = over && over.robust ? planRobust(horizon, soc, over) : planReserve_(horizon, soc, over), first = pl.slots[0], f = horizon[0];
    var lab = classify(f, first, p), netA = actual[k].load - actual[k].pv, b, kind = null;
    var selfUse = function () { return netA > 0 ? -Math.min(netA, p.maxDischargeKw) : Math.min(-netA, p.maxChargeKw); };
    if (over && over.literal) {
      b = first.b; // old behaviour: obey every instruction, including "hold"
    } else if (lab === 'GRID_CHARGE' || lab === 'EXPORT') {
      b = first.b; kind = lab === 'EXPORT' ? 'discharge' : 'charge'; // the only things we really set on the inverter: a charge window and an export window
    } else if (lab === 'HOLD' && netA > 0 && !(over && over.noHold) && (cheapHold_(horizon, 0) || (!(over && over.noDayHold) && first.g > 0.05 && dayHoldPays_(horizon, f.imp, p)))) {
      b = 0; kind = 'charge'; // the plan says leave the battery alone: the grid carries the house, on the cheap rate (same price as the battery, without the losses and wear) or, from 11 Dec 2026, by day when a later export price pays for it (replay of 1-10 Dec: never dearer, 14p and 21p cheaper on 3 and 4 Dec)
    } else if (lab === 'HOLD' && !(over && over.noHold) && first.g < -0.5 && f.pv - f.load >= 1) {
      b = 0; kind = 'charge';   // 24 Dec 2026: spare solar worth more sold now than stored (helmHoldRule_ sets the same hold slot)
    } else {
      // Everything else is the inverter's own self-use: cover real load, absorb real surplus.
      b = selfUse();
    }
    if (kind && kind !== prevKind) {
      if (W && used[kind] >= W[kind]) { used.refused++; kind = null; b = selfUse(); } else used[kind]++;
    }
    prevKind = kind;
    var slotA = actual[k], carKw = null, carExtra = 0;
    if (pp.carYields && (pp.supplyMaxKw || pp.importMaxKw) && ((actual[k].car || 0) > 0 || carDue.kwh > 1e-6)) {
      // the battery charges first; the zappi turns the car down to what is left under the main fuse, and catches up later (at that later slot's price)
      var r0 = applySlot(soc, b, Object.assign({}, actual[k], { car: 0 }), pp), want = actual[k].car > 0 ? actual[k].car : 0;
      var room = Math.max(0, (pp.supplyMaxKw || pp.importMaxKw) - r0.g), got = Math.min(want + carDue.kwh / pp.dt, Math.max(want, pp.carMaxKw || 7.4), room);
      if (got < want) { carDue.kwh += (want - got) * pp.dt; carDue.p += (want - got) * pp.dt * actual[k].imp; }
      else if (got > want) { var back = (got - want) * pp.dt, avgP = carDue.kwh > 0 ? carDue.p / carDue.kwh : 0; carExtra = back * (actual[k].imp - avgP); carDue.p -= back * avgP; carDue.kwh -= back; if (carDue.kwh < 1e-6) { carDue.kwh = 0; carDue.p = 0; } }
      carKw = got; slotA = Object.assign({}, actual[k], { car: got });
    }
    var r = applySlot(soc, b, slotA, pp);
    soc = r.soc; total += r.costP + carExtra; rows.push({ b: r.b, g: r.g, soc: r.soc, costP: r.costP, label: kind ? classify(f, first, p) : 'SELF_USE', car: carKw === null ? undefined : carKw, carExtraP: carExtra || undefined });
  }
  // car energy still held back at the end: charged at the last slot's price, and what that costs more than when it was wanted counts against the plan
  if (carDue.kwh > 1e-6 && actual.length) { var lastImp = actual[actual.length - 1].imp, ex = carDue.kwh * lastImp - carDue.p; total += ex; var lr = rows[rows.length - 1]; lr.carExtraP = (lr.carExtraP || 0) + ex; }
  return { costP: total, rows: rows, socEnd: soc, windows: used, carLateKwh: carDue.kwh };
}

/** Pure (31 Dec 2026): is half hour i a cheap one worth keeping the battery through? The lowest price in the plan, with a dearer one still to come. On a deal with one price all
 *  day (EDF until it can read the meter) every hour is "the lowest", and Helm held the battery while the grid ran the house at 33p. */
function cheapHold_(rows, i) { var x = rows[i].imp; if (x > cheapImp_(rows) * 1.02) return false; for (var j = i + 1; j < rows.length; j++) if (rows[j].imp > x * 1.02) return true; return false; }
/** Lowest import price in a horizon: a hold only makes the grid carry the house when this slot is at that cheap price. */
function cheapImp_(horizon) { var m = Infinity; for (var i = 0; i < horizon.length; i++) if (horizon[i].imp < m) m = horizon[i].imp; return m; }

/** Cost (cash plus wear) of running the best plan for the given slots from a starting battery level, and where the battery ends. Used for "what the rest of the day will cost from here". */
function planWithWear_(slots, soc0, over) {
  var o = Object.assign({}, over || {}); delete o.robust;
  var pl = plan(slots, soc0, o), p = plannerParams_(o), prev = soc0, wear = 0;
  pl.slots.forEach(function (r) { if (r.soc < prev) wear += (prev - r.soc) * p.wearPencePerKwh; prev = r.soc; });
  return { costP: pl.costP + wear, cashP: pl.costP, socEnd: pl.socEnd };
}

/** Best possible cost with perfect knowledge of the whole period (the ceiling). */
function hindsightCeiling(actual, soc0, over) {
  // The search rounds the battery level to a grid, which adds a little noise (a penny or two) that changes with the grid size. So it is run on several
  // grid sizes and the best result is kept: the true best can only be at or below every one of them.
  var best = null, sizes = [240, 360, 480, 720, 960], base = Math.max((over && over.levels) || 60, 240);
  sizes.forEach(function (n, si) {
    var fine = Object.assign({}, over || {}, { levels: si === 0 ? base : n, cheapSellOverP: null });
    var pl = plan(actual, soc0, fine), p = plannerParams_(fine), prev = soc0, wear = 0;
    pl.slots.forEach(function (r) { if (r.soc < prev) wear += (prev - r.soc) * p.wearPencePerKwh; prev = r.soc; });
    // plan() reports pure cash cost; add wear so this is comparable with simulateSelfUse and replayMPC, which include it
    var cost = pl.costP + wear + 0;
    var ev = endValueP(pl.socEnd, fine), adjCost = cost - ev;   // compare on the same footing: energy left in the battery is worth something
    if (!best || adjCost < best.adj) best = { adj: adjCost, costP: cost, rows: pl.slots, socEnd: pl.socEnd };
  });
  return { costP: best.costP, rows: best.rows, socEnd: best.socEnd };
}

/**
 * On-the-fly correction. Compares what really happened over the last few slots
 * with what was forecast for them, and carries the difference forward with a
 * fade-out. Deterministic and cheap, so it can be backtested.
 *   horizon: slots from now on, with forecast load and pv
 *   recent:  last few slots, each { load, pv, loadFc, pvFc } (actual and forecast)
 * Returns a new horizon; the input is not changed.
 */
function adaptiveCorrect(horizon, recent, o) {
  o = o || {};
  var tauLoad = o.tauLoadH || 2.5, tauPv = o.tauPvH || 3, dt = 0.5, i;
  var out = horizon.map(function (s) { return { t: s.t, load: s.load, pv: s.pv, imp: s.imp, exp: s.exp, car: s.car || 0 }; });
  if (!recent || !recent.length) return out;
  var dl = 0, a = 0, f = 0;
  for (i = 0; i < recent.length; i++) { dl += recent[i].load - recent[i].loadFc; a += recent[i].pv; f += recent[i].pvFc; }
  dl /= recent.length;
  var ratio = f * dt > 0.3 ? Math.max(0.3, Math.min(o.maxPvRatio || 1.5, a / f)) : 1;
  for (i = 0; i < out.length; i++) {
    var h = i * dt;
    out[i].load = Math.max(0.05, out[i].load + dl * Math.exp(-(h + dt) / tauLoad));
    out[i].pv = out[i].pv * (1 + (ratio - 1) * Math.exp(-h / tauPv));
  }
  return out;
}

/**
 * Value of leftover battery energy, so runs ending at different charge levels
 * compare fairly. Returns pence.
 */
function endValueP(socKwh, over) {
  var p = plannerParams_(over);
  return socKwh * p.etaDischarge * p.terminalPencePerKwh;
}

if (typeof module !== 'undefined') {
  module.exports = { planSell: planSell, PLANNER_DEFAULTS: PLANNER_DEFAULTS, plannerParams_: plannerParams_, plan: plan, planRobust: planRobust, ROBUST_DEFAULTS: ROBUST_DEFAULTS, cheapWindowEnd_: cheapWindowEnd_, classify: classify,
    applySlot: applySlot, planReserve_: planReserve_, battKwhAtPct_: battKwhAtPct_, battPctAtKwh_: battPctAtKwh_, nextCheapStart_: nextCheapStart_, simulateSelfUse: simulateSelfUse, replayMPC: replayMPC, hindsightCeiling: hindsightCeiling, planWithWear_: planWithWear_,
    gridFor_: gridFor_, slotCostP_: slotCostP_, powerFor_: powerFor_, leftoverP_: leftoverP_, endValueP: endValueP, adaptiveCorrect: adaptiveCorrect, robustRangeScen_: robustRangeScen_, robustLean_: robustLean_ };
}

/**
 * When to sell. Plans the horizon twice, once with no export and once with export allowed (spare solar and battery energy),
 * with the total held to the daily limit by dropping the cheapest-priced export slots until it fits. Returns the windows to
 * sell in, how much, at what average price, and what it adds over not selling. Planning only: nothing is switched on.
 */
function planSell(slots, soc0, over, capKwh) {
  var base = plan(slots, soc0, merge_(over, { exportEnabled: false, brownExportOk: false }));
  var p = plannerParams_(over), cap = capKwh > 0 ? capKwh : 1e9, work = slots.map(function (s) { return { t: s.t, load: s.load, pv: s.pv, imp: s.imp, exp: s.exp, car: s.car || 0 }; });
  var o2 = merge_(over, { exportEnabled: true, brownExportOk: true }), r = null, tries = 0, solarKwh = 0;
  for (; tries < 10; tries++) {
    r = plan(work, soc0, o2);
    var ex = [], tot = 0;
    r.slots.forEach(function (s, i) { var k = Math.max(0, -s.g) * p.dt; if (k > 0.02 && work[i].exp > 0) { ex.push({ i: i, k: k, p: work[i].exp }); tot += k; } });
    if (tot <= cap + 0.05) break;
    ex.sort(function (a, b) { return a.p - b.p; });
    var drop = tot - cap;
    for (var q = 0; q < ex.length && drop > 0.01; q++) { work[ex[q].i].exp = 0; drop -= ex[q].k; }
  }
  var wins = [], cur = null, kwh = 0, sum = 0;
  r.slots.forEach(function (s, i) {
    var k = Math.max(0, -s.g) * p.dt;
    if (k > 0.02 && work[i].exp > 0) {
      var spare = Math.max(0, slots[i].pv - slots[i].load) * p.dt;   // part of this slot's export that is plain surplus solar
      solarKwh += Math.min(k, spare); kwh += k; sum += k * slots[i].exp;
      if (cur && cur.to === s.t) { cur.to = s.t + 30 * 60000; cur.kwh += k; cur.sum += k * slots[i].exp; }
      else { cur = { from: s.t, to: s.t + 30 * 60000, kwh: k, sum: k * slots[i].exp }; wins.push(cur); }
    }
  });
  return {
    gainP: Math.max(0, base.value - r.value), kwh: kwh, solarKwh: solarKwh, battKwh: Math.max(0, kwh - solarKwh), avgP: kwh > 0 ? sum / kwh : 0,
    windows: wins.map(function (w) { return { from: w.from, to: w.to, kwh: Math.round(w.kwh * 10) / 10, avgP: Math.round(w.sum / w.kwh * 10) / 10 }; })
  };
}
function merge_(a, b) { var o = {}, k; if (a) for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }
