// Run with: node src/test/audit.test.js
// Checks for the fixes made after the 16 Dec 2026 audit.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const dir = path.join(__dirname, '..');
const ctx = { console, Math, JSON, Object, Number, String, Array, Date, isFinite, isNaN, Float64Array, Int16Array, Uint8Array, module: undefined };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(dir, 'Planner.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(dir, 'Helm.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(dir, 'Safety.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(dir, 'Battery2.gs'), 'utf8'), ctx);
let n = 0;
const ok = (c, msg) => { assert.ok(c, msg); n++; };

// 1. plan() against a plain search that prices every move from scratch (the method before the speed-up): same value on random horizons
function slow(slots, soc0, over) {
  const p = ctx.plannerParams_(over), K = slots.length, N = p.levels, W = N + 1, V = new Float64Array((K + 1) * W);
  let termP = p.terminalPencePerKwh * p.etaDischarge;
  if (p.terminalAuto) { let a = 1e9, b = 0; slots.forEach(s => { a = Math.min(a, s.imp); b = Math.max(b, s.imp); }); termP = Math.max(1, Math.min(a / (p.etaCharge * p.etaDischarge) + p.wearPencePerKwh, b * p.etaDischarge - p.wearPencePerKwh)); }
  for (let i = 0; i <= N; i++) V[K * W + i] = i < p.minLevel ? 1e9 : -termP * i * p.step;
  const up = Math.floor(p.maxChargeKw * p.etaCharge * p.dt / p.step + 1e-9), dn = Math.floor(p.maxDischargeKw * p.dt / p.etaDischarge / p.step + 1e-9);
  for (let k = K - 1; k >= 0; k--) for (let i = p.minLevel; i <= N; i++) {
    let best = 1e18;
    for (let j = Math.max(p.minLevel, i - dn); j <= Math.min(N, i + up); j++) {
      const dE = (j - i) * p.step, b = ctx.powerFor_(dE, p), g = ctx.gridFor_(slots[k], b, p);
      if (b > 0 && ((p.importMaxKw && g > p.importMaxKw + 1e-9) || (p.supplyMaxKw && !p.carYields && slots[k].car > 0 && g + slots[k].car > p.supplyMaxKw + 1e-9))) continue;   // 20 Dec 2026: inverter 60 A (house + battery), main fuse 80 A with the car
      const c = ctx.slotCostP_(slots[k], g, p) + (dE < 0 ? -dE * p.wearPencePerKwh : 0) + (b > 0 && g > 0 ? Math.min(b, g) * p.dt * (p.tradeMarginPencePerKwh || 0) : 0) + (p.chargeSoonerPence && b > 0 && g > 0 ? Math.min(b, g) * p.dt * p.chargeSoonerPence * k : 0) + V[(k + 1) * W + j];
      if (c < best) best = c;
    }
    V[k * W + i] = best;
  }
  return V[Math.max(p.minLevel, Math.min(N, Math.round(soc0 / p.step)))];
}
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let t = 0; t < 12; t++) {
  const h = []; for (let k = 0; k < 48; k++) { const hr = k / 2; h.push({ t: k, imp: hr >= 0.5 && hr < 5.5 ? 9.4 : 34.71, exp: 5 + rnd() * 40, pv: hr > 8 && hr < 16 ? rnd() * 5 : 0, load: 0.3 + rnd() * 2, car: t % 2 && hr >= 1 && hr < 4 ? 7 : 0 }); }
  const over = { capKwh: 14.4, maxChargeKw: 7.5, maxDischargeKw: 7.5, exportEnabled: true, brownExportOk: true, cheapSellOverP: null, chargeSoonerPence: 0.01, importMaxKw: 13.8, supplyMaxKw: t % 4 === 1 ? 14 : 18.4, carYields: t % 3 === 0 };
  const s0 = 3 + t; ok(Math.abs(ctx.plan(h, s0, over).value - slow(h, s0, over)) < 1e-9, 'fast plan() matches the plain search, case ' + t);
}

// 2. the 11% overnight target can now be met
const night = []; for (let k = 0; k < 96; k++) { const hr = (18 + k / 2) % 24; night.push({ t: k, imp: hr >= 0.5 && hr < 5.5 ? 9.4 : 34.71, exp: 0, pv: hr > 9 && hr < 15 ? 3 : 0, load: 0.6, car: 0 }); }
const p0 = ctx.plannerParams_({}), idx = ctx.cheapWindowEnd_(night);
ok(ctx.plan(night, 6, {}, { idx: idx, kwh: 0.11 * p0.capKwh, exact: true }).feasible, '11% target feasible');

// 3. a daytime hold survives into the would-send windows when the rows carry g and exp (as runPlan_ now passes them)
const T0 = Date.UTC(2026, 11, 4, 8, 0), day = [];
for (let k = 0; k < 96; k++) { const hr = (8 + k / 2) % 24; day.push({ t: T0 + k * 1800e3, load: 0.9 + (hr >= 16.5 && hr < 22 ? 1 : 0), pv: hr > 9 && hr < 15 ? 0.4 : 0, imp: hr >= 0.5 && hr < 5.5 ? 9.4 : 34.71, exp: hr >= 16 && hr < 19 ? 48 : 15, car: 0 }); }
const over2 = { capKwh: 14.4, maxChargeKw: 7.5, maxDischargeKw: 7.5, exportEnabled: true, brownExportOk: true };
const pl = ctx.planRobust(day, 14.4, Object.assign({ robust: {} }, over2));
const rows = pl.slots.map((r, i) => ({ t: r.t, a: ctx.classify(day[i], r), b: r.b, g: r.g, soc: r.soc, load: day[i].load, pv: day[i].pv, imp: day[i].imp, exp: day[i].exp }));
ctx.helmHoldRule_(rows, ctx.plannerParams_(over2));
const wins = ctx.helmCommands_(rows, 14.4, { exportMaxKw: 6, houseKw: 0.4, maxWindowsEach: 6, nowMs: T0 }).send;
ok(wins.some(w => w.kind === 'hold' && w.from === T0), 'daytime hold is sent');
ok(/g: r\.g/.test(fs.readFileSync(path.join(dir, 'Logger.gs'), 'utf8')) && /exp: slots\[i\]\.exp \}/.test(fs.readFileSync(path.join(dir, 'Logger.gs'), 'utf8')), 'runPlan_ passes g and exp to the safety run');

// 4. load model: a reading at :20 belongs to its own half hour
ok(/slot = Math\.floor\(hourOf_\(t\) \* 2\) % 48/.test(fs.readFileSync(path.join(dir, 'Forecast.gs'), 'utf8')), 'loadModel_ bins readings by the half hour they are in');

// 5. engine feed: 6 hours overnight, 3 by day
vm.runInContext(fs.readFileSync(path.join(dir, 'SolarModel.gs'), 'utf8').replace(/^var [A-Z_]+ = .*$/mg, ''), ctx);
ok(ctx.smEngineMaxAgeMs_(Date.UTC(2026, 11, 16, 1, 30)) === 6 * 3600e3 && ctx.smEngineMaxAgeMs_(Date.UTC(2026, 11, 16, 12, 0)) === 3 * 3600e3, 'engine feed age limit');

// 20 Dec 2026: Helm only rewrites the inverter when the new slots are worth it, and the hand-back rules use the gateway's readings
{
  const p = ctx.plannerParams_({ capKwh: 14.4, maxChargeKw: 7.5, maxDischargeKw: 7.5, exportEnabled: true, brownExportOk: true });
  const T0 = Date.UTC(2026, 11, 21, 0, 0), S = 1800e3, rows = [];
  for (let k = 0; k < 48; k++) { const hr = k / 2; rows.push({ t: T0 + k * S, load: 0.5, pv: 0, imp: hr >= 0.5 && hr < 5.5 ? 9.4 : 34.7, exp: hr >= 16 && hr < 19 ? 30 : 12 }); }
  const night = [{ kind: 'charge', from: T0 + 1 * S, to: T0 + 11 * S, kw: 7.5 }];
  ok(Math.abs(ctx.helmChangeWorthP_(night, night, rows, 3, p)) < 1e-9, 'the same slots are worth nothing');
  const shifted = [{ kind: 'charge', from: T0 + 1 * S, to: T0 + 10 * S, kw: 7.5 }];   // ends half an hour earlier: the battery is already full by then
  ok(Math.abs(ctx.helmChangeWorthP_(night, shifted, rows, 3, p)) < 5, 'a small change is worth under 5p: ' + ctx.helmChangeWorthP_(night, shifted, rows, 3, p));
  ok(ctx.helmChangeWorthP_([], night, rows, 3, p) > 100, 'adding the night charge is worth a lot: ' + ctx.helmChangeWorthP_([], night, rows, 3, p));
  const props = {}, P = { getProperty: k => props[k] === undefined ? null : props[k] };
  ctx.parseJson_ = (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } }; ctx.msOf_ = t => new Date(t).getTime();
  const now = T0 + 20 * 60e3;
  props.LAST_READING = JSON.stringify({ time: new Date(now - 40 * 60e3).toISOString(), m: {} }); props.FAILS = '3';
  let lv = ctx.helmLiveState_(P, now); ok(lv.age > 39 && lv.fails === 3, 'without the gateway: SolisCloud decides');
  props.LOCAL_READING = JSON.stringify({ time: new Date(now - 30e3).toISOString(), m: {} });
  lv = ctx.helmLiveState_(P, now); ok(lv.age < 1 && lv.fails === 0, 'with the gateway fresh: no hand-back for a SolisCloud outage');
  props.LOCAL_READING = JSON.stringify({ time: new Date(now - 20 * 60e3).toISOString(), m: {} });
  lv = ctx.helmLiveState_(P, now); ok(lv.age > 19 && lv.fails === 3, 'gateway quiet too: the counts stand');
}
console.log('audit.test.js: ' + n + ' checks passed');

// ---- 21 Dec 2026: Helm's realistic cost (HelmReal.gs): the same actions cost the same, better ones save, worse ones cost more ----
(function () {
  const assert = require('assert'), fs = require('fs'), path = require('path');
  const m = { exports: {} }; new Function('module', fs.readFileSync(path.join(__dirname, '..', 'HelmReal.gs'), 'utf8'))(m);
  const H = m.exports, t0 = Date.UTC(2026, 11, 14), KC = 0.17, KD = 0.14, DRIP = 0.045;
  // a made-up day: 0.8 kW house all day, filled from 00:30 to `fill` %, small draws from the grid all day, battery empty in the evening
  function day(fill) {
    const recs = []; let soc = 14, half = [];
    for (let i = 0; i < 1440; i++) {
      const h = i / 60, night = h >= 0.5 && h < 5.5, net = h > 12 ? 1.3 : 0.8; let b;
      if (i % 30 === 0) half.push(Math.round(soc * 10) / 10);
      if (night) b = soc < fill ? 5 : 0; else b = soc > 12 ? DRIP - net : 0;
      recs.push({ dataTimestamp: String(t0 + i * 60000), familyLoadPower: net * 1000, pac: 0, pSum: -(net + b) * 1000, batteryCapacitySoc: soc });
      soc = Math.max(12, Math.min(100, soc + b / 60 / (b > 0 ? KC : KD)));
    }
    half.push(soc); return { recs, half };
  }
  const imp = Array.from({ length: 48 }, (_, i) => i >= 1 && i < 11 ? 9.4 : 34.71), exp = imp.map(() => 15), acts = p => imp.map((x, i) => x < 10 ? (p[i + 1] > p[i] + 0.5 ? 'GRID_CHARGE' : 'HOLD') : 'SELF_USE');
  const real = day(91), pk = (p, a) => ({ startMs: t0, fullDay: true, n: 48, impP: imp, expP: exp, carKw: [], oursActions: a || acts(p), paths: { ours: p, actual: real.half, plain: p, perfect: p } });
  const same = H.helmRealDay_(pk(real.half), real.recs), full = H.helmRealDay_(pk(day(100).half), real.recs), low = H.helmRealDay_(pk(day(70).half), real.recs);
  assert.ok(Math.abs(same.copy) < 10 && Math.abs(same.helm) < 10 && H.helmRealTol_(same.helm, 10) === 0, 'same actions: no saving ' + JSON.stringify(same));
  assert.ok(full.helm < -10 && full.helm > -45, 'a full battery on a day it ran out saves, but only what those units were worth ' + full.helm);
  assert.ok(low.helm > 30, 'a worse plan costs more ' + low.helm);
  assert.ok(same.wearDiffKwh === 0, 'same actions: same battery wear ' + same.wearDiffKwh);   // 21 Dec 2026: wear from the same minute run
  assert.ok(full.wearDiffKwh !== undefined && low.wearDiffKwh !== undefined, 'wear worked out for other plans too');
  { // 31 Dec 2026: a day on plain self-use (the battery runs the house in the cheap hours too) and a day with one price both pass the replay's own check, so they can count
    const recs = []; let soc = 40; const half = []; for (let i = 0; i < 1440; i++) { if (i % 30 === 0) half.push(Math.round(soc * 10) / 10); const net = 0.7, b = soc > 12 ? DRIP - net : 0; recs.push({ dataTimestamp: String(t0 + i * 60000), familyLoadPower: net * 1000, pac: 0, pSum: -(net + b) * 1000, batteryCapacitySoc: soc }); soc = Math.max(12, soc + b / 60 / KD); } half.push(soc);
    const self = Array(48).fill('SELF_USE'), two = Object.assign(pk(half, self), { paths: { ours: half, actual: half, plain: half, perfect: half } }), one = Object.assign({}, two, { impP: imp.map(() => 33.05), expP: imp.map(() => 0) }), a = H.helmRealDay_(two, recs), b = H.helmRealDay_(one, recs);
    assert.ok(Math.abs(a.copy) < 5 && Math.abs(a.helm) < 5, 'self-use on two rates ' + JSON.stringify(a)); assert.ok(a.plain < -50, 'filling at the cheap rate beats it easily, which is why self-use is no test ' + a.plain); assert.ok(Math.abs(b.copy) < 5 && Math.abs(b.helm) < 5 && Math.abs(b.plain) < 5, 'one price: nothing to choose ' + JSON.stringify(b));
  }
  { // the check Helm has to pass: the simple schedule
    const D = n => new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10), map = f => { const m = {}; for (let i = 0; i < 25; i++) m[D(i)] = Object.assign({ method: 'min', raw: -50, plainRaw: -47 }, f(i)); return m; }, S = (f, flat) => H.helmSimple_(map(f), flat);
    let r = S(() => ({})); assert.deepStrictEqual([r.n, r.totalP, r.dearer, r.state, r.days[0].date], [21, -63, 0, 'ok', D(24)], 'a few pence a day, never dearer: passes');
    assert.strictEqual(S(() => ({ raw: -47 })).state, 'warn', 'exactly the same is not better'); assert.strictEqual(S(i => (i >= 22 ? { raw: -30 } : { raw: -60 })).state, 'warn', 'three dear days fail it, however much it saved'); assert.strictEqual(S(i => (i >= 23 ? { raw: -30 } : { raw: -60 })).state, 'ok', 'two are allowed'); assert.strictEqual(S(i => (i < 4 ? { raw: 100 } : {})).state, 'ok', 'only the newest 21 count');
    r = S(i => (i === 9 ? { method: 'half' } : {}), d => d <= D(5)); assert.deepStrictEqual([r.n, r.flat, r.left, r.state], [18, 6, 1, 'wait'], 'one-price days and days without minutes are left out'); assert.strictEqual(H.helmSimple_({ '2026-12-20': { method: 'min', raw: -90, plainRaw: 0 } }).n, 0, 'nothing from before the new tariff');
  }
  // half-hour allowances: a run that copies the battery path but had no small draws is not a saving
  const A = real.half.map(v => Math.max(v, 20)), drip = imp.map(x => x > 10 ? 0.03 : 2), raw = { solis: 300, ours: 300 - 0.03 * 38 * (34.71 - 9.4 / 0.814), plain: 300, perfect: 250 };
  const hf = H.helmRealHalf_({ impP: imp, importKwh: drip, paths: { actual: A, ours: A, plain: A, perfect: A } }, raw);
  assert.ok(Math.abs(hf.helm) < 1, 'small draws put back ' + hf.helm);
  { // 1 Jan 2027: a day on one price, self-use either way: the inverter's own draw is not a saving for Helm
    const E = Array(49).fill(12), one = { impP: Array(48).fill(33.052), idleKwh: 0.7, paths: { actual: E, ours: E, plain: E, perfect: E } }, f = (p, c) => H.helmRealHalf_(Object.assign({}, one, p), c);
    let z = f({}, { solis: 314.5, ours: 291.4, plain: 291.4, perfect: 291.4 }); assert.ok(Math.abs(z.helm) < 0.5 && z.perfect === 0, 'the same: ' + JSON.stringify(z));
    z = f({ paths: { actual: E, ours: E.map(() => 52), plain: E, perfect: E } }, { solis: 300, ours: 300 + 6.48 * 33.052 - 23.1, plain: 300, perfect: 300 }); assert.ok(Math.abs(z.helm) < 1, 'battery filled at the same price: no gain, no loss ' + z.helm);
    assert.ok(f({}, { solis: 300, ours: 377, plain: 300, perfect: 300 }).helm > 50, 'really dearer still shows'); assert.strictEqual(f({ idleKwh: undefined }, { solis: 1, ours: 1 }), null);
    const S = require('../Score.gs'), d = S.idleDraw_([{ ok: true, importKwh: 0.597, load: 1, pv: 0 }, { ok: true, importKwh: 0.5, load: 1, pv: 0, dischargeKwh: 0.3 }, { ok: false, importKwh: 9, load: 0, pv: 0 }, { ok: true, importKwh: 0.1, load: 1, pv: 0.9, exportKwh: 0 }]); assert.ok(Math.abs(d - 0.147) < 1e-9, 'only while the battery is idle ' + d);
  }
  // rows for the screens: the real cost is untouched, a day not worked out yet is no saving, and applying twice changes nothing
  const row = { date: 'a', status: 'ok', solis_cost_p: 300, ours_cost_p: 200, plain_cost_p: 210, perfect_cost_p: 150 }, map = { a: { method: 'min', diff: -24, plainDiff: 0, perfDiff: -40 } };
  const r1 = H.helmRealRows_([row], map), r2 = H.helmRealRows_(r1, map), r3 = H.helmRealRows_([row], {});
  assert.deepStrictEqual([r1[0].solis_cost_p, r1[0].ours_cost_p, r1[0].plain_cost_p, r1[0].perfect_cost_p, r2[0].ours_cost_p, r3[0].ours_cost_p, row.ours_cost_p], [300, 276, 300, 260, 276, 300, 200]);
  console.log('ok  Helm\'s realistic cost: same actions cost the same, better ones save, worse ones cost more');
})();

// Second battery (23 Dec 2026): the verdict from replayed days
(function () {
  const rows = [{ date: '2026-12-02', savedP: 150, oneDis: 10, twoDis: 19 }, { date: '2026-12-01', savedP: 200, oneDis: 12, twoDis: 20 }, { date: '2026-12-03', savedP: NaN, oneDis: 0, twoDis: 0 }];
  const s = ctx.battery2Summary_(rows, 252550, 10);
  assert.strictEqual(s.n, 2); assert.strictEqual(s.from, '2026-12-01'); assert.strictEqual(s.avgP, 175);
  assert.ok(Math.abs(s.paybackYears - 252550 / (175 * 365)) < 1e-9 && s.verdict === 'yes' && Math.abs(s.extraDisKwh - 8.5) < 1e-9);
  assert.strictEqual(ctx.battery2Summary_([{ date: 'x', savedP: 20, oneDis: 0, twoDis: 0 }], 252550, 10).verdict, 'no');
  assert.strictEqual(ctx.battery2Summary_([{ date: 'x', savedP: -5, oneDis: 0, twoDis: 0 }], 252550, 10).paybackYears, null);
  assert.strictEqual(ctx.battery2Summary_([], 252550, 10).n, 0);
  console.log('ok  second battery: average, payback and verdict from replayed days');
})();

// Second battery, typical days (23 Dec 2026): solar shape adds up, and on a winter-like day two batteries cost no more than one
(function () {
  const pv = ctx.battery2SolarShape_(6, 11, 51.8), kwh = pv.reduce((a, v) => a + v * 0.5, 0);
  assert.ok(Math.abs(kwh - 6) < 1e-6 && pv[0] === 0 && pv[24] > 0, 'solar shape');
  const D = ctx.battery2Daylight_(5, 51.8), W = ctx.battery2Daylight_(11, 51.8); assert.ok(D.hours > 16 && W.hours < 8.5, 'day length');
  const day = []; for (let i = 0; i < 48; i++) { const h = i / 2; day.push({ t: Date.UTC(2027, 0, 15) + i * 1800e3, load: h >= 7 && h < 23 ? 1.1 : 0.4, pv: ctx.battery2SolarShape_(3, 0, 51.8)[i], imp: h >= 0.5 && h < 5.5 ? 9.4 : 34.7, exp: h >= 16 && h < 19 ? 30 : 12, car: h >= 1 && h < 5 ? 7 : 0 }); }
  const over = Object.assign({}, ctx.plannerOverrides_ ? {} : {}, { windows: ctx.INVERTER_WINDOWS, exportEnabled: true, supplyMaxKw: 18.4, importMaxKw: 13.8, carYields: true });
  const p = ctx.plannerParams_(over), cap = p.capKwh, eta2 = p.etaCharge * p.etaDischarge;
  const one = ctx.battery2TypicalDay_(day, over, cap, eta2, 9.4), two = ctx.battery2TypicalDay_(day, Object.assign({}, over, { capKwh: cap * 2 }), cap * 2, eta2, 9.4);
  assert.ok(two.cashP <= one.cashP + 1, 'two batteries no dearer: ' + one.cashP + ' vs ' + two.cashP);
  const sh = ctx.battery2Shapes_([day, day.map(x => Object.assign({}, x, { car: 0 }))]);
  assert.ok(Math.abs(sh.load.reduce((a, v) => a + v, 0) - 1) < 1e-9 && sh.carNights === 1 && Math.abs(sh.carKwh - 28) < 1e-9, 'shapes');
  console.log('ok  second battery, typical days: solar shape, day length, two batteries no dearer (' + Math.round(one.cashP) + 'p vs ' + Math.round(two.cashP) + 'p)');
})();

// Helm's windows smoothed (23 Dec 2026)
(function () {
  const H = 1800e3, t0 = Date.UTC(2026, 11, 22, 0, 0), rows = [];
  for (let i = 0; i < 48; i++) { const h = i / 2; rows.push({ t: t0 + i * H, imp: h >= 0.5 && h < 5.5 ? 9.4 : 34.7, exp: h >= 18 && h < 18.5 ? 30 : 15, load: 1, pv: 0, g: 0, b: 0 }); }
  for (let i = 34; i < 44; i++) { rows[i].g = -0.2; rows[i].b = -1.2; }   // a trickle sale 17:00-22:00: 0.2 kW over the house, 1 kWh in all
  const W = (kind, a, b, kw, soc) => ({ kind, from: t0 + a * H, to: t0 + b * H, kw, amps: 1, socToPct: soc });
  const wins = [W('charge', 1, 5, 7.4, 80), W('hold', 5, 7, 0, 80), W('charge', 7, 11, 2.6, 100), W('charge', 22, 24, 0.3, 100), W('export', 34, 44, 1.2, 15), W('charge', 44, 45, 3, 20), W('charge', 46, 47, 3, 30)];
  const s = ctx.helmSmooth_(wins, rows, { exportMaxKw: 6 }, 14.4);
  const f = x => [x.kind, (x.from - t0) / H, (x.to - t0) / H, x.kw];
  assert.strictEqual(JSON.stringify(s.map(f)), JSON.stringify([['charge', 1, 11, 7.4], ['export', 36, 37, 3], ['charge', 44, 47, 3]]));
  // a night that does not fill the battery stays as planned
  const s2 = ctx.helmSmooth_([W('charge', 1, 5, 7.4, 60), W('hold', 5, 11, 0, 60)], rows, { exportMaxKw: 6 }, 14.4);
  assert.strictEqual(s2.length, 2);
  { // 24 Dec 2026: a long summer sale is made at the dear hours, at what the export limit leaves beside the solar; the rest of the evening is self-use
    const H = 1800e3, R = []; for (let i = 0; i < 48; i++) R.push({ t: i * H, a: 'SELF_USE', b: -0.5, g: 0, load: 0.5, pv: 0, imp: i > 0 && i < 11 ? 9.4 : 34.7, exp: i >= 32 && i < 36 ? 23 : 15, soc: 14 });
    for (let i = 32; i < 46; i++) { R[i].a = 'EXPORT'; R[i].b = i < 36 ? -3.5 : -1.5; R[i].g = i < 36 ? -5 : -1; R[i].pv = i < 36 ? 2.5 : 0; }   // 4 x 3 kW + 10 x 1 kW beside the house = 11 kWh from the battery... of which the peak has room for 8
    const w = ctx.helmSmooth_([{ kind: 'export', from: 32 * H, to: 46 * H, kw: 3.5, amps: 68, socToPct: 20 }], R, { exportMaxKw: 6 }, 14.4), kwh = w.reduce((a, x) => a + x.kw * (x.to - x.from) / 3600e3, 0);
    assert.strictEqual(w.length, 1); assert.strictEqual(w[0].from, 32 * H, 'starts at the peak'); assert.ok(w[0].to <= 39 * H, 'and is over well before the late, cheap hours: ' + w[0].to / H); assert.ok(w[0].kw <= 6 && w[0].kw >= 3.5, 'at a real selling power: ' + w[0].kw); assert.ok(kwh > 10 && kwh < 13, 'the same energy: ' + kwh);
  }
  console.log('ok  Helm\'s windows smoothed: one night charge, no tiny solar charge, a trickle sale sold in the best half hour, gaps bridged');
})();

// Low-power overnight charge (23 Dec 2026, from Predbat): only as fast as needed, full 30 minutes before the cheap rate ends
(function () {
  const H = 1800e3, t0 = Date.UTC(2026, 11, 22, 0, 0), rows = [];
  for (let i = 0; i < 48; i++) { const h = i / 2; rows.push({ t: t0 + i * H, imp: h >= 0.5 && h < 5.5 ? 9.4 : 34.7, exp: 15, load: 1, pv: 0, g: 0, b: 0, soc: 2 }); }
  const W = (kind, a, b, kw, soc) => ({ kind, from: t0 + a * H, to: t0 + b * H, kw, amps: 1, socToPct: soc });
  const wins = [W('charge', 1, 5, 7.4, 100), W('hold', 5, 11, 0, 100)];
  const fast = ctx.helmSmooth_(wins, rows, { exportMaxKw: 6 }, 14.4), slow = ctx.helmSmooth_(wins, rows, { exportMaxKw: 6, lowPower: true, socNowKwh: 2, etaCharge: 0.92 }, 14.4);
  assert.strictEqual(fast[0].kw, 7.4);
  assert.ok(slow.length === 1 && slow[0].kw < 4 && slow[0].kw >= 3, 'about (14.4 - 2) / 0.92 / 4.5 h x 1.2 = 3.6 kW: ' + slow[0].kw);
  console.log('ok  low-power overnight charge: ' + slow[0].kw + ' kW instead of 7.4 kW, full before the cheap rate ends');
})();
