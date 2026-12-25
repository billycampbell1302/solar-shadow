// Run with: node test/planner.test.js
// Tests the planner on synthetic data. Real numbers come from shadow mode.
const fs = require('fs'), path = require('path'), assert = require('assert');
const m = { exports: {} };
new Function('module', fs.readFileSync(path.join(__dirname, '..', 'Planner.gs'), 'utf8'))(m);
const P = m.exports;

function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ---- synthetic world -------------------------------------------------------
function bell(h, rise, set) { if (h <= rise || h >= set) return 0; return Math.pow(Math.sin(Math.PI * (h - rise) / (set - rise)), 1.5); }
function makeDays(n, season, seed, importMode) {
  const r = rng(seed), days = [];
  const pvKwh = season === 'winter' ? 4.5 : 38, loadKwh = season === 'winter' ? 19 : 12;
  const rise = season === 'winter' ? 7.8 : 5, set = season === 'winter' ? 16 : 21;
  let norm = 0; for (let s = 0; s < 48; s++) norm += bell(s / 2, rise, set) * 0.5;
  for (let d = 0; d < n; d++) {
    const cloud = 0.25 + 0.95 * r();                 // actual cloudiness
    const fcErr = 1 + (r() - 0.5) * 0.5;             // forecast is off by up to +-25%
    const peakEve = 14 + 22 * r(), mid = 1 + 6 * r(), base = 6 + 4 * r();
    for (let s = 0; s < 48; s++) {
      const h = s / 2;
      const pvShape = pvKwh * bell(h, rise, set) / norm;
      const loadShape = 0.3 + 0.7 * bell(h, 6.5, 9.5) + 1.1 * bell(h, 16.5, 22);
      const tuFri = (d % 7) >= 1 && (d % 7) <= 4;
      const heater = season === 'winter' && tuFri && h >= 7 && h < 8 ? 2 : 0;
      const imp = importMode === 'iog' ? ((h >= 23.5 || h < 5.5) ? 6.5 : 38.62) : ((h >= 0.5 && h < 5.5) ? 9.4 : 34.71);
      const exp = h >= 16 && h < 19 ? peakEve : (h >= 10 && h < 15 ? mid : base);
      days.push({ d, s, t: d * 48 + s, load: loadShape + heater, pv: pvShape * cloud, pvFc: pvShape * cloud * fcErr, imp, exp });
    }
  }
  // scale load to the daily target on average
  let tot = 0; days.forEach(x => tot += x.load * 0.5);
  const k = loadKwh / (tot / n); days.forEach(x => x.load *= k);
  return days;
}
function typicalLoad(days) {            // simple profile forecast: mean load per half hour of day
  const sum = new Array(48).fill(0), cnt = new Array(48).fill(0);
  days.forEach(x => { sum[x.s] += x.load; cnt[x.s]++; });
  return sum.map((v, i) => v / cnt[i]);
}

// ---- 1. DP equals brute force on a tiny problem ----------------------------
(function bruteForce() {
  const over = { levels: 4, capKwh: 4, reserveFrac: 0.25, maxChargeKw: 8, maxDischargeKw: 8, exportEnabled: true, brownExportOk: true,
    etaCharge: 0.9, etaDischarge: 0.9, wearPencePerKwh: 1, terminalPencePerKwh: 5 };
  const slots = [
    { t: 0, load: 1.0, pv: 0, imp: 10, exp: 5 }, { t: 1, load: 2.0, pv: 0, imp: 40, exp: 20 },
    { t: 2, load: 0.5, pv: 3, imp: 30, exp: 3 }, { t: 3, load: 3.0, pv: 0, imp: 45, exp: 30 }];
  const p = P.plannerParams_(over);
  let best = 1e18;
  (function rec(k, i, acc) {
    if (k === slots.length) { best = Math.min(best, acc - 5 * 0.9 * i * p.step); return; }
    for (let j = p.minLevel; j <= p.levels; j++) {
      const dE = (j - i) * p.step, b = P.powerFor_(dE, p), g = P.gridFor_(slots[k], b, p);
      if (Math.abs(b) > 8) continue;
      rec(k + 1, j, acc + P.slotCostP_(slots[k], g, p) + (dE < 0 ? -dE * 1 : 0));
    }
  })(0, 2, 0);
  const pl = P.plan(slots, 2 * p.step, over);
  const dpTotal = pl.costP + pl.slots.reduce((a, s, i, arr) => a + (i ? 0 : 0), 0);
  // plan() reports pure slot cost; add wear and terminal to compare
  let wear = 0, prev = 2 * p.step; pl.slots.forEach(s => { const dE = s.soc - prev; if (dE < 0) wear += -dE; prev = s.soc; });
  const dpFull = pl.costP + wear - 5 * 0.9 * pl.socEnd;
  assert.ok(Math.abs(dpFull - best) < 1e-6, 'DP ' + dpFull + ' vs brute ' + best);
  console.log('ok  1 DP matches brute force:', dpFull.toFixed(3), 'p');
})();

// ---- 2. week simulations ---------------------------------------------------
function week(label, season, importMode, over, chargeWindow, targetFrac, seed, hedge) {
  hedge = hedge == null ? 1 : hedge;
  const days = makeDays(9, season, seed, importMode), nA = 7 * 48;
  const actual = days.slice(0, nA).map(x => ({ t: x.t, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp }));
  const typ = typicalLoad(days);
  const forecastAt = k => days.slice(k, k + 48).map(x => ({ t: x.t, load: typ[x.s], pv: x.pvFc * hedge, imp: x.imp, exp: x.exp }));
  const p = P.plannerParams_(over), soc0 = p.reserveKwh + 2;
  const mpc = P.replayMPC(actual, soc0, over, forecastAt);
  const ceil = P.hindsightCeiling(actual, soc0, over);
  const su = P.simulateSelfUse(actual, soc0, over, k => chargeWindow(actual[k].t % 48), targetFrac);
  const nobat = actual.reduce((a, s) => a + Math.max(s.load - s.pv, 0) * s.imp * 0.5 - (over.exportEnabled ? Math.max(s.pv - s.load, 0) * s.exp * 0.5 : 0), 0);
  const adj = (r) => r.costP - P.endValueP(r.socEnd, over);
  const row = { label, noBattery: nobat / 100, selfUse: adj(su) / 100, planner: adj(mpc) / 100, ceiling: adj(ceil) / 100 };
  // invariants. The hindsight ceiling is a battery-grid DP, so it is only an approximate benchmark (within about 2%), not a strict bound.
  mpc.rows.forEach((r, i) => {
    assert.ok(r.soc >= p.reserveKwh - 1e-6 && r.soc <= p.capKwh + 1e-6, 'soc bounds slot ' + i);
    if (!over.exportEnabled) assert.ok(r.g >= -1e-9, 'no export when disabled');
    else assert.ok(r.g >= -over.exportLimitKw - 1e-9 || !isFinite(over.exportLimitKw), 'export limit');
  });
  assert.ok(row.ceiling <= row.planner + 0.30, label + ': ceiling must be the lowest cost ' + JSON.stringify(row));
  assert.ok(row.ceiling <= row.selfUse + 0.30, label + ': ceiling beats self-use ' + JSON.stringify(row));
  return row;
}

const rows = [];
const goWindow = s => s >= 1 && s < 11, iogWindow = s => s >= 47 || s < 11;
rows.push(week('Winter, Go, export off', 'winter', 'go', { exportEnabled: false }, goWindow, 1.0, 11));
rows.push(week('Winter, IOG, export off', 'winter', 'iog', { exportEnabled: false }, iogWindow, 1.0, 12));
rows.push(week('Winter, IOG, export on', 'winter', 'iog', { exportEnabled: true }, iogWindow, 1.0, 13));
rows.push(week('Summer, IOG, export on', 'summer', 'iog', { exportEnabled: true }, iogWindow, 0.6, 14));
rows.push(week('Summer, IOG, export on, brown ok', 'summer', 'iog', { exportEnabled: true, brownExportOk: true }, iogWindow, 0.6, 14));
[1, 0.8, 0.6, 0.4].forEach(h => {
  const a = week('h', 'winter', 'iog', { exportEnabled: false }, iogWindow, 1.0, 12, h), b = week('h', 'winter', 'go', { exportEnabled: false }, goWindow, 1.0, 11, h),
    c = week('h', 'summer', 'iog', { exportEnabled: true }, iogWindow, 0.6, 14, h);
  console.log('hedge ' + h + ': winter IOG planner ' + a.planner.toFixed(2) + ' (self-use ' + a.selfUse.toFixed(2) + '), winter Go ' + b.planner.toFixed(2) + ' (' + b.selfUse.toFixed(2) + '), summer ' + c.planner.toFixed(2) + ' (' + c.selfUse.toFixed(2) + ', ceiling ' + c.ceiling.toFixed(2) + ')');
});
console.log('ok  2 invariants hold in all weeks (soc bounds, export rules, ceiling lowest)');
console.log('\nSynthetic week cost in GBP (lower is better; end battery energy valued at the planner terminal rate)');
console.log('scenario'.padEnd(36), 'no batt'.padStart(9), 'self-use'.padStart(9), 'planner'.padStart(9), 'ceiling'.padStart(9), 'share of gap'.padStart(14));
rows.forEach(r => {
  const share = (r.selfUse - r.planner) / Math.max(r.selfUse - r.ceiling, 1e-9);
  console.log(r.label.padEnd(36), r.noBattery.toFixed(2).padStart(9), r.selfUse.toFixed(2).padStart(9), r.planner.toFixed(2).padStart(9), r.ceiling.toFixed(2).padStart(9), (share * 100).toFixed(0).padStart(12) + '%');
});

// ---- 3. speed --------------------------------------------------------------
(function speed() {
  const days = makeDays(3, 'winter', 5, 'iog');
  const slots = days.slice(0, 96).map(x => ({ t: x.t, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp }));
  const t0 = Date.now(); P.plan(slots, 8, { levels: 100, exportEnabled: true }); const ms = Date.now() - t0;
  console.log('\nok  3 one 96-slot, 100-level plan took ' + ms + ' ms in Node (Apps Script is usually a few times slower)');
  assert.ok(ms < 2000);
})();

// ---- hold means hold: grid carries the house, battery untouched ----------------------
(function () {
  const days = makeDays(3, 'winter', 21, 'go'), n = 48;
  const actual = days.slice(0, n).map(x => ({ t: x.t, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp }));
  const typ = typicalLoad(days), fc = k => days.slice(k, k + 48).map(x => ({ t: x.t, load: typ[x.s], pv: x.pvFc, imp: x.imp, exp: x.exp }));
  const over = { exportEnabled: false }, soc0 = P.plannerParams_(over).reserveKwh + 6;
  const a = P.replayMPC(actual, soc0, over, fc), b = P.replayMPC(actual, soc0, Object.assign({ noHold: true }, over), fc);
  let held = 0;
  a.rows.forEach((r, i) => { if (r.label === 'HOLD' && actual[i].load - actual[i].pv > 0 && actual[i].imp <= Math.min.apply(null, fc(i).map(x => x.imp)) * 1.02) { held++; assert.ok(Math.abs(r.b) < 1e-9 && r.g > 0, 'hold slot ' + i + ' leaves the battery alone'); } });
  assert.ok(a.costP <= b.costP + 1e-6, 'holding is never worse than draining the battery on a hold slot: ' + a.costP + ' vs ' + b.costP);
  console.log('ok  hold slots leave the battery alone (' + held + ' slots), cost ' + (a.costP / 100).toFixed(3) + ' vs ' + (b.costP / 100).toFixed(3));
})();

// ---- when to sell: sells in the dear evening, within the daily limit, and never loses money ----------------
(function () {
  const days = makeDays(2, 'summer', 5, 'go'), slots = days.slice(0, 48).map(x => ({ t: x.t * 1800000, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp }));
  const soc0 = P.plannerParams_({}).reserveKwh + 8;
  const s = P.planSell(slots, soc0, {}, 6);
  assert.ok(s.kwh <= 6.2, 'respects the daily limit: ' + s.kwh);
  assert.ok(s.gainP >= 0);
  const best = Math.max.apply(null, slots.map(x => x.exp));
  if (s.windows.length) assert.ok(s.avgP >= 0.6 * best, 'sells near the peak price: ' + s.avgP + ' of ' + best);
  const none = P.planSell(slots, soc0, {}, 0.0001);
  assert.ok(none.kwh < 0.3, 'no allowance, no selling');
  console.log('ok  when to sell: ' + s.kwh.toFixed(1) + ' kWh at ' + s.avgP.toFixed(1) + 'p in ' + s.windows.length + ' windows, adds ' + s.gainP.toFixed(0) + 'p');
})();

// ---- no hindsight: what the replay does at slot k cannot depend on anything that happens after slot k ----
(function () {
  const rnd = rng(4242), mk = (i) => { const h = i / 2; return { t: i * 1800e3, load: 0.4 + 0.5 * rnd() + (h > 17 && h < 21 ? 1 : 0), pv: 3.2 * bell(h, 7.5, 16) * (0.5 + 0.5 * rnd()), imp: h >= 0.5 && h < 5.5 ? 9.4 : 34.7, exp: 15 }; };
  const actual = [...Array(48)].map((_, i) => mk(i)), soc0 = 4;
  // the forecast the planner had at each slot: fixed, made beforehand, never looking at the actuals
  const fcSlots = actual.map(s => ({ t: s.t, load: 0.7, pv: s.pv * 0.8, imp: s.imp, exp: s.exp }));
  const forecastAt = (k) => fcSlots.slice(k);
  const over = { exportEnabled: false };
  const base = P.replayMPC(actual, soc0, over, forecastAt);
  [10, 24, 36].forEach(k => {
    const alt = actual.map((s, i) => i <= k ? s : Object.assign({}, s, { load: s.load * 3 + 1, pv: i % 2 ? 0 : s.pv * 2 }));   // a different future after slot k
    const r = P.replayMPC(alt, soc0, over, forecastAt);
    for (let i = 0; i <= k; i++) assert.ok(Math.abs(r.rows[i].b - base.rows[i].b) < 1e-9 && Math.abs(r.rows[i].soc - base.rows[i].soc) < 1e-9, 'slot ' + i + ' changed when only the future after slot ' + k + ' changed');
  });
  console.log('ok  no hindsight: the replay at each slot does not depend on later real readings');
})();

// Helm does not buy at the day rate for a thin resale: a 42p evening is not worth it, a 60p one is
{
  const sl = []; for (let s = 15; s < 48; s++) { const h = s / 2; sl.push({ t: s, load: 0.6, pv: 0, imp: 34.71, exp: h >= 16 && h < 19 ? 42 : 20, car: 0 }); }
  const o = { capKwh: 14.4, maxChargeKw: 7.5, maxDischargeKw: 7.5, exportEnabled: true, brownExportOk: true };
  const dayBuys = (r) => r.slots.filter((x) => x.b > 0.05 && x.g > 0.05).length;
  assert.strictEqual(dayBuys(P.plan(sl, 13.7, o)), 0, 'no day-rate buying to resell at 42p');
  const sl2 = sl.map((x) => Object.assign({}, x, { exp: x.exp === 42 ? 60 : x.exp }));
  assert.ok(dayBuys(P.plan(sl2, 13.7, o)) > 0, 'a 60p evening is worth topping up for');
  console.log('ok  day-rate buying needs a 5p margin');
}


// 13 Dec 2026: the cautious planner's solar cases come from the engine's own range for the day when there is one
{
  const dateOf = ms => new Date(ms).toISOString().slice(0, 10);
  assert.strictEqual(P.robustRangeScen_({}, 0), null, 'no ranges: fixed cases');
  { // 25 Dec 2026: the plan counts on less sun the less sure the day is
    const S0 = Date.UTC(2026, 11, 26), d2 = ms => new Date(ms).toISOString().slice(0, 10), sl = [0, 1, 2].map(k => ({ t: S0 + k * 86400e3 + 12 * 3600e3, pv: 2, load: 1, imp: 30, exp: 10 })), R = { '2026-12-26': { lo: 0.9, hi: 1.1 }, '2026-12-27': { lo: 0.5, hi: 2 } };
    const L = P.robustLean_(sl, { ranges: R, dateOf: d2, lean: 0.6 }); assert.ok(L[0].pv > 1.88 && L[0].pv < 2 && L[1].pv < 1.5 && L[1].pv > 1.4 && L[2].pv === 2, 'sure day nearly whole, unsure day less, no range untouched'); assert.strictEqual(sl[1].pv, 2);
    assert.strictEqual(P.robustLean_(sl, { ranges: R, dateOf: d2 }), sl, 'no strength: untouched'); assert.strictEqual(P.robustLean_(sl, {}), sl); assert.strictEqual(P.robustLean_(sl, null), sl);
  }
  const D = Date.UTC(2026, 5, 10), cfg = { ranges: { '2026-06-10': { lo: 0.5, hi: 1.6 } }, dateOf };
  const sc = P.robustRangeScen_(cfg, D + 8 * 3600e3);
  assert.deepStrictEqual(sc.map(x => x.m), [0.5, 1, 1.6], 'p10, p50, p90');
  assert.ok(Math.abs(sc.reduce((a, x) => a + x.w, 0) - 1) < 1e-9, 'weights add to 1');
  assert.strictEqual(P.robustRangeScen_({ ranges: { '2026-06-10': { lo: 1.2, hi: 1.6 } }, dateOf }, D), null, 'a nonsense range is ignored');
  // a sure forecast (narrow range) charges less overnight than an unsure one when the sun is expected to fill the battery
  const slots = []; for (let i = 0; i < 48; i++) { const h = i / 2, night = h >= 0.5 && h < 5.5; slots.push({ t: D + i * 1800e3, load: 0.5, pv: h > 7 && h < 17 ? 3.5 * Math.sin(Math.PI * (h - 7) / 10) : 0, imp: night ? 9.4 : 34.71, exp: 0 }); }
  const sure = P.planRobust(slots, 2, { robust: { ranges: { '2026-06-10': { lo: 0.95, hi: 1.05 } }, dateOf } });
  const unsure = P.planRobust(slots, 2, { robust: { ranges: { '2026-06-10': { lo: 0.2, hi: 1.3 } }, dateOf } });
  const at = r => r.slots[10].soc;
  assert.ok(at(unsure) >= at(sure) - 1e-6, 'unsure day charges at least as much: ' + at(sure).toFixed(1) + ' vs ' + at(unsure).toFixed(1));
  console.log('ok  solar cases from the engine range');
}

// ---- 14 Dec 2026: fill from the start of the cheap window, and the car gives way to the battery --------------------------------
{
  // a Go night: day rate, then 00:30-05:30 at 9.4p, then a dear day that needs the whole battery
  const mk = car => { const s = []; for (let k = 0; k < 48; k++) { const h = k / 2; s.push({ t: k * 1800e3, load: h >= 5.5 ? 0.9 : 0.4, pv: 0, imp: h >= 0.5 && h < 5.5 ? 9.4 : 34.71, exp: 5, car: car && h >= 0.5 && h < 5.5 ? 7.3 : 0 }); } return s; };
  const base = { capKwh: 14.4, maxChargeKw: 7.5, maxDischargeKw: 7.5, etaCharge: 0.94, etaDischarge: 0.94, importMaxKw: 60 * 0.23, levels: 144 };
  const late = P.plan(mk(false), 1.6, base), soon = P.plan(mk(false), 1.6, Object.assign({ chargeSoonerPence: 0.01 }, base));
  const firstCharge = r => r.slots.findIndex(x => x.b > 0.05);
  assert.ok(firstCharge(soon) === 1, 'charges from the first cheap half hour (got slot ' + firstCharge(soon) + ', without the tie-break ' + firstCharge(late) + ')');
  assert.ok(Math.abs(soon.costP - late.costP) < 1, 'same money either way: ' + soon.costP.toFixed(2) + ' vs ' + late.costP.toFixed(2));
  assert.ok(soon.slots[10].soc >= late.slots[10].soc - 0.2, 'fills at least as full');
  // car night: with carYields the battery takes its full rate and the car is turned down, then catches up inside the window
  const night = mk(true), yieldP = Object.assign({ chargeSoonerPence: 0.01, carYields: true, carMaxKw: 7.4 }, base);
  const pl = P.plan(night, 1.6, yieldP);
  assert.ok(pl.slots[1].b > 7.0, 'battery charges at full power while the car is on: ' + pl.slots[1].b.toFixed(2) + ' kW');
  const r = P.replayMPC(night, 1.6, yieldP, k => night.slice(k));
  const want = night.reduce((t, x) => t + x.car * 0.5, 0), got = r.rows.reduce((t, x, k) => t + (x.car !== undefined ? x.car : night[k].car) * 0.5, 0);
  const worst = Math.max.apply(null, r.rows.map((x, k) => x.g + (x.car !== undefined ? x.car : night[k].car)));
  assert.ok(Math.abs(got - want) < 0.05 && r.carLateKwh < 0.05, 'the car still gets all its energy: ' + got.toFixed(1) + ' of ' + want.toFixed(1) + ' kWh');
  assert.ok(worst <= base.importMaxKw + 1e-6, 'never over the import limit: ' + worst.toFixed(2) + ' kW');
  assert.ok(r.rows[10].soc > 13.5, 'battery full by 05:30: ' + (r.rows[10].soc / 14.4 * 100).toFixed(0) + '%');
  // a car that cannot all fit is charged after the window, and what that costs more counts against the plan
  const tight = night.map(x => Object.assign({}, x, { load: x.imp < 10 ? 5 : x.load }));
  const rt = P.replayMPC(tight, 1.6, yieldP, k => tight.slice(k));
  const extra = rt.rows.reduce((t, x) => t + (x.carExtraP || 0), 0);
  assert.ok(extra > 0, 'held-back car energy charged on the day rate is charged to the plan: ' + extra.toFixed(0) + 'p');
  console.log('ok  fills from the start of the cheap window; the car gives way and catches up (' + got.toFixed(1) + ' kWh, peak ' + worst.toFixed(1) + ' kW)');
}

// ---- 15 Dec 2026: keep a reserve back when selling before the cheap window ------------------------------------------------------
{
  const s = []; for (let k = 0; k < 96; k++) { const h = (k % 48) / 2; s.push({ t: k * 1800e3, load: 0.6, pv: 0, imp: h >= 0.5 && h < 5.5 ? 9.4 : 34.71, exp: h >= 16 && h < 18 ? 30 : 5 }); }
  const o = { capKwh: 14.4, maxChargeKw: 7.5, maxDischargeKw: 7.5, etaCharge: 0.94, etaDischarge: 0.94, exportEnabled: true, brownExportOk: true, levels: 144 };
  const from = 30, sold = r => r.slots.slice(from, 48).reduce((t, x) => t + (x.g < 0 ? -x.g * 0.5 : 0), 0);
  const tail = s.slice(from), r0 = P.planReserve_(tail, 12, o), r1 = P.planReserve_(tail, 12, Object.assign({ sellReserveKwh: 1 }, o));
  const s0 = r0.slots.reduce((t, x) => t + (x.g < 0 ? -x.g * 0.5 : 0), 0), s1 = r1.slots.reduce((t, x) => t + (x.g < 0 ? -x.g * 0.5 : 0), 0);
  assert.ok(s0 > 1 && s0 - s1 > 0.8 && s0 - s1 < 1.2, 'sells about 1 kWh less with a 1 kWh reserve: ' + s0.toFixed(2) + ' vs ' + s1.toFixed(2));
  const nosell = s.map(x => Object.assign({}, x, { exp: 0 }));
  assert.deepStrictEqual(P.planReserve_(nosell, 5, Object.assign({ sellReserveKwh: 1 }, o)).slots.map(x => x.b), P.plan(nosell, 5, o).slots.map(x => x.b), 'no sale: unchanged');
  console.log('ok  sell reserve: ' + s0.toFixed(1) + ' kWh sold without, ' + s1.toFixed(1) + ' with 1 kWh kept back');
}
