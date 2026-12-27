// Tests for the scoring engine (Score.gs) and the self-tuning core (Tune.gs). Run: node test/score.test.js
// The key checks: (1) counters are turned back into the right half-hour energy, (2) the "Solis AI as it ran" score
// matches an independent simulation of the same run, (3) replays use NO hindsight, (4) tuning moves the right way
// and refuses to move on thin evidence.
const fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
const src = ['Planner.gs', 'Score.gs', 'Tune.gs'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const m = { exports: {} };
new Function('module', src)(m);
const S = m.exports, SLOT = S.SCORE_SLOT_MS;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' expected ' + b + ' got ' + a + ' (tol ' + tol + ')');

const D0 = Date.UTC(2026, 10, 20, 0, 0);   // a winter day, local time = UTC
const over = Object.assign({}, S.PLANNER_DEFAULTS, { robust: {}, levels: 60 });
const bell = (h, a, b) => (h <= a || h >= b) ? 0 : Math.pow(Math.sin(Math.PI * (h - a) / (b - a)), 1.5);
const rateAt = ms => { const h = ((ms - D0) / 3600e3) % 24; return h >= 0.5 && h < 5.5 ? 9.4 : 34.71; };
const expAt = () => 8;

// ---- spreadCounter_ ---------------------------------------------------------
{
  // 1 kWh per hour for 2 hours, readings every 30 min, then a stale yesterday value, then a reset
  const rows = [{ t: D0 + 1800e3, v: 0.5 }, { t: D0 + 3600e3, v: 1 }, { t: D0 + 5400e3, v: 1.5 }, { t: D0 + 7200e3, v: 2 }];
  const r = S.spreadCounter_(rows, D0, D0 + 4 * 3600e3, 8, 35 * 60000, true);
  near(r.kwh.reduce((a, b) => a + b, 0), 2, 1e-9, 'total energy');
  near(r.kwh[0], 0.5, 1e-9, 'slot 0'); near(r.kwh[3], 0.5, 1e-9, 'slot 3'); near(r.kwh[4], 0, 1e-9, 'slot 4 has no readings');
  assert.ok(r.covered[0] > 0 && r.covered[4] === 0, 'coverage only where readings exist');
  // a reading that is a stale previous-day value (huge jump) must not be counted as energy
  const stale = S.spreadCounter_([{ t: D0 + 300e3, v: 21.4 }, { t: D0 + 900e3, v: 0.2 }, { t: D0 + 1800e3, v: 0.4 }], D0, D0 + 3600e3, 2, 25 * 60000, true);
  near(stale.kwh[0] + stale.kwh[1], 0.4, 1e-9, 'stale value ignored, reset counted');
  // a gap longer than the limit still shares the energy out, but is not "covered"
  const gap = S.spreadCounter_([{ t: D0 + 3 * 3600e3, v: 3 }], D0, D0 + 4 * 3600e3, 8, 25 * 60000, true);
  near(gap.kwh.reduce((a, b) => a + b, 0), 3, 1e-9); assert.strictEqual(gap.covered.reduce((a, b) => a + b, 0), 0);
  console.log('ok  counters become half-hour energy; resets, stale values and gaps handled');
}

{ // 25 Dec 2026: at 23:59:50 the inverter gave its counters rounded down (4.4 became 4), and 4 kWh of solar was counted again at 23:30
  const T = D0, m = 60e3, H = 3600e3, sum = r => r.kwh.reduce((a, b) => a + b, 0), at = (h, mi, v) => ({ t: T + h * H + mi * m, v });
  const day = [at(0, 5, 0), at(12, 0, 2), at(12, 10, 2.2), at(16, 0, 4.4), at(23, 40, 4.4), at(23, 50, 4.4), at(23, 59, 4)];
  const r = S.spreadCounter_(day, T, T + 24 * H, 48, 25 * m, true); assert.ok(Math.abs(sum(r) - 4.4) < 1e-9, 'day total'); assert.strictEqual(r.kwh[47], 0);
  const mid = S.spreadCounter_([at(8, 0, 3.8), at(8, 10, 3.3), at(8, 20, 3.9)], T, T + 24 * H, 48, 25 * m, false); assert.ok(Math.abs(sum(mid) - 0.1) < 1e-9, 'a dip in the day is left out too');
  const mn = S.spreadCounter_([{ t: T - 5 * m, v: 18.3 }, at(0, 5, 0.1), at(0, 15, 0.4)], T, T + 24 * H, 48, 25 * m, true); assert.ok(sum(mn) > 0.3 && sum(mn) <= 0.4, 'midnight still restarts');
  assert.ok(S.counterDip_(28.3, 28) && !S.counterDip_(28.3, 0) && !S.counterDip_(0.7, 0) && !S.counterDip_(null, 4) && !S.counterDip_(4, 4.1) && S.counterDip_(1.1, 1.05));
  { // 23 Dec 2026: 1.1 sold, given as 1.05 in the last minute of the day. Every small drop there can be, at every size: the total never grows by it
    const t0 = Date.UTC(2026, 11, 23), go = (top, last) => S.spreadCounter_([{ t: t0 + 18 * 3600e3, v: 0 }, { t: t0 + 19 * 3600e3, v: top }, { t: t0 + 23.9 * 3600e3, v: top }, { t: t0 + 86390e3, v: last }], t0, t0 + 86400e3, 48, 3600e3 * 6, true).kwh.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(go(1.1, 1.05) - 1.1) < 1e-9, 'sold: ' + go(1.1, 1.05));
    for (let a = 8; a <= 300; a++) for (const d of [0.01, 0.04, 0.05, 0.06, 0.1, 0.3, 0.9]) { const top = a / 10, last = Math.round((top - d) * 100) / 100; if (last >= top / 2 && last > 0.3) assert.ok(Math.abs(go(top, last) - top) < 1e-9, top + ' to ' + last + ' gave ' + go(top, last)); }
  }
}

// ---- a full synthetic day: "Solis AI" = plain fill, reproduced from counters ----
function makeDay(opts) {
  opts = opts || {};
  const truth = [];
  for (let k = 0; k < 48; k++) {
    const h = k / 2, t = D0 + k * SLOT;
    truth.push({ t, load: 0.35 + 0.5 * bell(h, 6.5, 9.5) + 1.0 * bell(h, 16.5, 22), pv: (opts.pvTotal || 6) * bell(h, 8, 15.5) / 3.3, imp: rateAt(t), exp: expAt() });
  }
  const soc0 = over.capKwh * over.reserveFrac + 3;
  const minImp = Math.min(...truth.map(s => s.imp));
  const sim = S.simulateSelfUse(truth, soc0, over, k => truth[k].imp <= minImp + 1e-9, opts.target === undefined ? 1.0 : opts.target);
  // cumulative counters at 10-minute readings (linear inside each half hour)
  const cum = { pv: 0, imp: 0, exp: 0, load: 0, chg: 0, dis: 0 }, readings = [], eta = over.etaCharge;
  const per = truth.map((s, k) => {
    const r = sim.rows[k];
    return { pv: s.pv * 0.5, load: s.load * 0.5, imp: Math.max(r.g, 0) * 0.5, exp: Math.max(-r.g, 0) * 0.5,
             chg: r.b > 0 ? r.b * eta * 0.5 : 0, dis: r.b < 0 ? -r.b * 0.5 / over.etaDischarge : 0 };
  });
  const socPath = [soc0].concat(sim.rows.map(r => r.soc));
  for (let mnt = 10; mnt <= 1440; mnt += 10) {
    const k = Math.min(47, Math.floor((mnt - 0.001) / 30)), f = (mnt - k * 30) / 30, base = { pv: 0, imp: 0, exp: 0, load: 0, chg: 0, dis: 0 };
    for (let j = 0; j < k; j++) Object.keys(base).forEach(key => base[key] += per[j][key]);
    const c = {}; Object.keys(base).forEach(key => c[key] = base[key] + per[k][key] * f);
    readings.push({ t: D0 + mnt * 60000, soc: (socPath[k] + (socPath[k + 1] - socPath[k]) * f) / over.capKwh * 100,
      pvToday: c.pv, importToday: c.imp, exportToday: c.exp, loadToday: c.load, chargeToday: c.chg, dischargeToday: c.dis });
  }
  return { truth, sim, readings, soc0, minImp };
}

const ctx = { rateAt, expAt, maxGapMs: 25 * 60000, staleSlots: 6, horizon: 96 };
const day = makeDay();
const act = S.buildActualSlots_(day.readings, D0, D0 + 24 * 3600e3, ctx);
{
  assert.strictEqual(act.slots.length, 48);
  assert.ok(act.coverage > 0.99, 'full coverage');
  const sum = (arr, f) => arr.reduce((a, s) => a + f(s), 0);
  near(sum(act.slots, s => s.pv * 0.5), sum(day.truth, s => s.pv * 0.5), 0.05, 'solar kWh rebuilt');
  near(sum(act.slots, s => s.load * 0.5), sum(day.truth, s => s.load * 0.5), 0.05, 'house kWh rebuilt');
  near(act.socPct[0], day.soc0 / over.capKwh * 100, 0.5, 'start battery %');
  near(sum(act.slots, s => s.importKwh), sum(day.sim.rows, r => Math.max(r.g, 0) * 0.5), 0.05, 'import kWh rebuilt');
  console.log('ok  a day of 10-minute counters rebuilds into the same half-hour energy (coverage ' + (act.coverage * 100).toFixed(0) + '%)');
}

// forecasts saved at the time: the truth with a +/-20% solar error and a 5% load error, one snapshot per slot
function makeSnaps(pvErr, loadErr) {
  const snaps = [];
  for (let k = 0; k < 48; k++) {
    const pv = [], ld = [];
    for (let i = 0; i < 96; i++) { const t = day.truth[(k + i) % 48]; pv.push(t.pv * pvErr); ld.push(t.load * loadErr); }
    snaps.push({ t: D0 + k * SLOT, made: D0 + k * SLOT + 60000, hedge: 0.8, pv, load: ld });
  }
  return snaps;
}
const snaps = makeSnaps(1.2, 1.05);
const fc = S.makeForecastAt_(snaps, act.slots, ctx);
const res = S.scoreWindow_(act, fc.at, over);
{
  assert.ok(!res.error);
  // 1. the Solis-as-it-ran score (built only from counters) must match an independent simulation of the same run
  near(res.costP.solis, res.costP.plain, Math.max(4, 0.03 * Math.abs(res.costP.plain)), 'Solis-as-run vs the plain fill it really was');
  // 2. nothing beats the perfect schedule by more than the grid rounding
  ['solis', 'ours', 'plain'].forEach(k => assert.ok(res.costP.perfect <= res.costP[k] + 3, 'perfect (' + res.costP.perfect.toFixed(1) + ') should not lose to ' + k + ' (' + res.costP[k].toFixed(1) + ')'));
  assert.strictEqual(res.paths.ours.length, 49); assert.strictEqual(res.oursActions.length, 48);
  assert.ok(res.socAtCheapEndPct.actual > 90, 'plain fill ends the cheap window near full: ' + res.socAtCheapEndPct.actual);
  console.log('ok  scores: Solis-as-run ' + res.costP.solis.toFixed(0) + 'p, ours ' + res.costP.ours.toFixed(0) + 'p, perfect ' + res.costP.perfect.toFixed(0) + 'p, plain ' + res.costP.plain.toFixed(0) + 'p');
}

// ---- no hindsight ----------------------------------------------------------
{
  // a. snapshots made AFTER a slot are never used for that slot
  const k = 20, s = act.slots[k].t;
  const base = fc.at(k);
  const tampered = snaps.map(x => x.t > s ? Object.assign({}, x, { pv: x.pv.map(() => 999), load: x.load.map(() => 999) }) : x);
  const fc2 = S.makeForecastAt_(tampered, act.slots, ctx).at(k);
  assert.deepStrictEqual(fc2.map(x => [x.load, x.pv]), base.map(x => [x.load, x.pv]), 'later snapshots must not change an earlier decision');
  // b. with nothing saved yet, the horizon is a neutral guess and never the real values
  const none = S.makeForecastAt_([], act.slots, ctx).at(10);
  assert.ok(none.every(x => x.pv === 0 && x.load === 0.6), 'no saved forecast = neutral guess');
  // c. a snapshot older than the stale limit is not used
  const old = [snaps[0]], far = S.makeForecastAt_(old, act.slots, ctx);
  assert.ok(far.pick(act.slots[7].t) === null && far.pick(act.slots[6].t) !== null, 'stale limit is 6 slots');
  // d. the result for early slots does not depend on what happens later in the day
  const altered = JSON.parse(JSON.stringify(day.readings));
  altered.forEach(r => { if (r.t > D0 + 12 * 3600e3) { r.pvToday += 3; } });          // pretend the afternoon was much sunnier
  const act2 = S.buildActualSlots_(altered, D0, D0 + 24 * 3600e3, ctx);
  const res2 = S.scoreWindow_(act2, S.makeForecastAt_(snaps, act2.slots, ctx).at, over);
  assert.deepStrictEqual(res2.oursActions.slice(0, 20), res.oursActions.slice(0, 20), 'decisions before noon cannot depend on the afternoon');
  console.log('ok  no hindsight: later forecasts and later weather cannot change earlier decisions');
}

// ---- partial day -----------------------------------------------------------
{
  const half = S.buildActualSlots_(day.readings.filter(r => r.t <= D0 + 12 * 3600e3), D0, D0 + 12 * 3600e3, ctx);
  const r = S.scoreWindow_(half, S.makeForecastAt_(snaps, half.slots, ctx).at, over);
  assert.ok(!r.error && r.slots === 24 && isFinite(r.costP.ours), 'today-so-far scoring works');
  assert.ok(r.costP.perfect <= r.costP.solis + 3);
  console.log('ok  "today so far" scores a half day without needing the rest');
}

// ---- tuning ----------------------------------------------------------------
{
  const mk = pvErr => { const d = makeDay(); const a = S.buildActualSlots_(d.readings, D0, D0 + 24 * 3600e3, ctx); return { act: a, snaps: makeSnapsFor(d, pvErr), ctx }; };
  function makeSnapsFor(d, pvErr) {
    const out = [];
    for (let k = 0; k < 48; k++) { const pv = [], ld = []; for (let i = 0; i < 96; i++) { const t = d.truth[(k + i) % 48]; pv.push(t.pv * pvErr); ld.push(t.load); } out.push({ t: D0 + k * SLOT, made: D0 + k * SLOT, hedge: 0.8, pv, load: ld }); }
    return out;
  }
  const clock = () => Date.now();
  const sunny = [mk(1.0), mk(1.0)];
  const biased = [mk(1.6), mk(1.6)];                 // forecasts far too optimistic
  const c1 = S.tuneCore_(biased, [0.6, 0.8, 1.0], over, 60000, clock);
  assert.strictEqual(c1.days, 2); assert.ok(!c1.aborted);
  // The core must price each setting exactly as an independent replay does. (Cost is NOT a simple rising or falling
  // function of caution - the planner reacts - which is why the guard rails below exist.)
  [0.6, 0.8, 1.0].forEach(h => {
    let want = 0;
    biased.forEach(d => {
      const soc0 = d.act.socPct[0] / 100 * over.capKwh, f = S.makeForecastAt_(d.snaps, d.act.slots, Object.assign({}, d.ctx, { hedge: h }));
      const r = S.replayMPC(d.act.slots, soc0, over, f.at);
      want += r.costP - S.endValueP(r.socEnd, over) + S.endValueP(soc0, over);
    });
    near(c1.cost[h], want, 1e-6, 'tuning cost for hedge ' + h);
  });
  assert.ok(new Set(Object.values(c1.cost).map(v => Math.round(v))).size > 1, 'the hedge setting does change the cost');
  const rules = { minDays: 7, minGainFrac: 0.02, minGainP: 15 };
  // thin evidence: refuses to change
  assert.strictEqual(S.chooseHedge_(0.8, c1, rules).changed, false, 'two days is not enough');
  // plenty of days and a clear gain: steps to the better value
  const fake = { cost: { 0.7: 900, 0.8: 1000, 0.9: 1100 }, days: 10, aborted: false };
  const d1 = S.chooseHedge_(0.8, fake, rules); assert.ok(d1.changed && d1.hedge === 0.7, d1.why);
  // a tiny gain is noise: refuses
  const d2 = S.chooseHedge_(0.8, { cost: { 0.7: 995, 0.8: 1000, 0.9: 1010 }, days: 10, aborted: false }, rules); assert.strictEqual(d2.changed, false, d2.why);
  // out of time: refuses
  assert.strictEqual(S.chooseHedge_(0.8, { cost: { 0.8: 1 }, days: 3, aborted: true }, rules).changed, false);
  // a half-finished day is never mixed in
  let n = 0; const tick = () => (n++ > 3 ? 1e9 : 0);
  const cut = S.tuneCore_(biased, [0.6, 0.8, 1.0], over, 1000, tick); assert.ok(cut.aborted && cut.days < 2);
  void sunny;
  console.log('ok  tuning: cost matches independent replays, ignores noise, refuses thin evidence and never mixes a half-finished day');
}
console.log('score tests passed');

// ---- the perfect-hindsight benchmark is never beaten by a real run ----
(function () {
  const f = require('path').join(__dirname, '..', '..') + '/inbox/2026-11-25.json'; if (!fs.existsSync(f)) return;
  const d = JSON.parse(fs.readFileSync(f)), slots = d.actual.map((x, i) => ({ t: i * 1800e3, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp, importKwh: Math.max(0, x.load - x.pv) * 0.5, exportKwh: 0, chargeKwh: 0, dischargeKwh: 0 }));
  const act = { slots, socPct: slots.concat([0]).map(() => d.soc0Kwh / d.params.capKwh * 100), coverage: 1, startMs: 0, endMs: 48 * 1800e3 };
  const fc = (k) => d.horizons[k] ? slots.slice(k).map(s => ({ t: s.t, load: s.load, pv: s.pv, imp: s.imp, exp: s.exp })) : [];
  const r = S.scoreWindow_(act, fc, d.params);
  ['solis', 'ours', 'plain'].forEach(k => assert.ok(r.costP.perfect <= r.costP[k] + 1e-9, 'perfect is the best: ' + k + ' ' + JSON.stringify(r.costP)));
  console.log('ok  perfect hindsight is never worse than a real run');
})();

// ---- a day still going is carried to midnight so the policies compare fairly ----
(function () {
  const f = require('path').join(__dirname, '..', '..') + '/inbox/2026-11-25.json'; if (!fs.existsSync(f)) return;
  const d = JSON.parse(fs.readFileSync(f)), all = d.actual.map((x, i) => ({ t: i * 1800e3, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp, importKwh: Math.max(0, x.load - x.pv) * 0.5, exportKwh: 0, chargeKwh: 0, dischargeKwh: 0 }));
  const n = 24, slots = all.slice(0, n), soc = d.soc0Kwh / d.params.capKwh * 100;
  const act = { slots, socPct: slots.concat([0]).map(() => soc), coverage: 1, startMs: 0, endMs: n * 1800e3 };
  const fc = (k) => all.slice(k).map(s => ({ t: s.t, load: s.load, pv: s.pv, imp: s.imp, exp: s.exp }));
  const rest = all.slice(n).map(s => ({ t: s.t, load: s.load, pv: s.pv, imp: s.imp, exp: s.exp }));
  const r = S.scoreWindow_(act, fc, d.params, rest);
  assert.ok(r.projP && ['solis', 'ours', 'plain'].every(k => isFinite(r.projP[k]) && r.projP[k] > 0), 'projected totals: ' + JSON.stringify(r.projP));
  assert.strictEqual(S.scoreWindow_(act, fc, d.params).projP, null, 'a finished window has no projection');
  console.log('ok  part-day projection: ' + JSON.stringify(Object.fromEntries(Object.entries(r.projP).map(([k, v]) => [k, Math.round(v)]))) + ' p');
})();

// ---- solar learns from the last half hours, past only ----------------------
{
  const n = 12, slots = [], snap = { t: D0, made: D0, pv: [], load: [] };
  for (let i = 0; i < 48; i++) { snap.pv.push(i >= 14 && i < 36 ? 2 : 0); snap.load.push(0.5); }
  for (let i = 0; i < n; i++) slots.push({ t: D0 + (12 + i) * SLOT, pv: 3, load: 0.5, imp: 30, exp: 8 });
  const ctx = { rateAt: () => 30, expAt: () => 8, horizon: 24, staleSlots: 99 };
  const fc = S.makeForecastAt_([snap], slots, ctx), off = S.makeForecastAt_([snap], slots, Object.assign({ adapt: false }, ctx));
  const a = fc.at(6), b = off.at(6);
  assert.ok(a[2].pv > b[2].pv * 1.3, 'forecast lifts after a bright run: ' + a[2].pv + ' vs ' + b[2].pv);
  assert.ok(a[2].pv < b[2].pv * 2.3, 'lift is capped');
  assert.ok(a[20].pv < a[2].pv && a[20].pv >= b[20].pv - 1e-9 || b[20].pv === 0, 'fades out later');
  // no hindsight: changing real solar from slot 6 on must not change the forecast made at slot 6
  const slots2 = slots.map((s, i) => i >= 6 ? Object.assign({}, s, { pv: 0 }) : s);
  const a2 = S.makeForecastAt_([snap], slots2, ctx).at(6);
  assert.deepStrictEqual(a2.map(x => x.pv), a.map(x => x.pv), 'later actuals do not leak in');
  console.log('solar learning ok');
}

// plain grid cost on a machine with known losses: whatever Solis did, the app's price for a fill-to-100% run equals what that run truly costs on the same machine
{
  const n = 28, ETA = 0.86, slots0 = [];
  for (let i = 0; i < n; i++) slots0.push({ t: D0 + i * SLOT, pv: i > 14 ? 1.2 : 0, load: 0.7 + (i % 5 === 0 ? 0.8 : 0), imp: i >= 1 && i < 11 ? 9.4 : 34.71, exp: 8 });
  const p = S.plannerParams_(Object.assign({}, over, { etaCharge: ETA, etaDischarge: ETA })), cheap = i => slots0[i].imp < 10, soc0 = 2.0;
  const truth = tgt => S.simulateSelfUse(slots0, soc0, Object.assign({}, over, { etaCharge: ETA, etaDischarge: ETA }), cheap, tgt);
  const fc = { at: k => slots0.slice(k).map(x => ({ t: x.t, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp })) };
  const cashOf = run => { let t = 0; run.rows.forEach((r, i) => t += S.slotCostP_(slots0[i], r.g, p)); return t; };   // money only, no wear
  const truePlain = cashOf(truth(1.0));
  [0.6, 0.8, 1.0].forEach(tgt => {
    const run = truth(tgt), slots = slots0.map((x, i) => Object.assign({}, x, { importKwh: Math.max(0, run.rows[i].g) * 0.5, exportKwh: 0, ok: true })), socPct = [soc0 / p.capKwh * 100].concat(run.rows.map(r => r.soc / p.capKwh * 100));
    const r = S.scoreWindow_({ slots, socPct, coverage: 1, startMs: D0, endMs: D0 + n * SLOT }, fc.at, over);
    let cash = 0; slots.forEach(x => cash += x.importKwh * x.imp);
    near(r.gridP.solis, cash, 1e-6, 'Solis is the real bill');
    near(r.etaCal, ETA, 0.02, 'efficiency learned (Solis fills to ' + tgt * 100 + '%)');
    near(r.gridP.plain, truePlain, 3, 'plain priced like the true plain run (Solis fills to ' + tgt * 100 + '%)');
    if (tgt < 0.9) assert.ok(r.gridP.plain > r.gridP.solis + 5, 'filling more than Solis costs more');
    if (tgt >= 0.99) near(r.gridP.plain, r.gridP.solis, 3, 'same battery behaviour gives the same cost');
  });
  console.log('plain money on a known machine ok');
}

// the machine is calibrated to the real bill: following Solis's own battery levels at the found efficiency costs exactly that bill
{
  const slots = [], n = 24, ETA = 0.86;
  for (let i = 0; i < n; i++) slots.push({ t: D0 + i * SLOT, pv: i > 12 ? 1.0 : 0, load: 0.7, imp: i < 8 ? 9.4 : 34.71, exp: 8 });
  const p = S.plannerParams_(Object.assign({}, over, { etaCharge: ETA, etaDischarge: ETA }));
  let soc = 2, path = [soc / p.capKwh * 100], bill = 0;
  slots.forEach((sl, i) => { const r = S.applySlot(soc, i < 8 ? 4 : (sl.load - sl.pv > 0 ? -(sl.load - sl.pv) : 0), sl, p); soc = r.soc; bill += S.slotCostP_(sl, r.g, p); path.push(soc / p.capKwh * 100); });
  const eta = S.calibrateEta_(slots, path, over, bill);
  near(eta, ETA, 0.01, 'efficiency recovered from the real bill and battery levels');
  near(S.solisPathCost_(slots, path, over, eta), bill, 0.5, 'the calibrated machine reproduces the real bill');
  console.log('calibrated machine ok, efficiency ' + eta.toFixed(3));
}

// 13 Dec 2026: when the bill-matching efficiency hits its limit, the measured efficiency is used and the model's leftover error is shared by every run
{
  assert.strictEqual(S.scoreEta_(0.9, over), 0.9, 'a fit inside its range is used');
  const meas = S.plannerParams_(over).etaCharge;
  assert.strictEqual(S.scoreEta_(1.0, over), meas, 'a fit at the top limit falls back to the measured efficiency');
  assert.strictEqual(S.scoreEta_(0.6, over), meas, 'a fit at the bottom limit falls back too');
  // a real bill well below what even a lossless machine would pay: Solis stays the real bill, and plain filling (the same path here) costs the same
  const n = 20, slots0 = [];
  for (let i = 0; i < n; i++) slots0.push({ t: D0 + i * SLOT, pv: 0, load: 0.8, imp: i < 8 ? 9.4 : 34.71, exp: 8 });
  const p = S.plannerParams_(over), cheap = i => slots0[i].imp < 10, soc0 = 2.0, run = S.simulateSelfUse(slots0, soc0, over, cheap, 1.0);
  // 17 Dec 2026: Solis AI's own battery flows (from the counters) are replayed on the model battery, and every run is judged through that replay. So a run
  // that does exactly what Solis AI did costs exactly the real bill, whatever the battery gauge said
  const slots = slots0.map((x, i) => Object.assign({}, x, { importKwh: Math.max(0, run.rows[i].g) * 0.5, exportKwh: 0, ok: true }));
  const socPct = [soc0 / p.capKwh * 100].concat(run.rows.map(r => r.soc / p.capKwh * 100));
  const fc = { at: k => slots0.slice(k).map(x => ({ t: x.t, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp })) };
  const r = S.scoreWindow_({ slots, socPct, coverage: 1, startMs: D0, endMs: D0 + n * SLOT }, fc.at, over);
  let cash = 0; slots.forEach(x => cash += x.importKwh * x.imp);
  near(r.gridP.solis, cash, 1e-6, 'Solis is the real bill');
  near(r.gridP.solisModelP, cash, 1, 'Solis AI\'s own flows replayed reproduce its bill');
  near(r.gridP.plain, r.gridP.solis, 1, 'the same actions cost the same');
  console.log('score limit fallback ok');
}

// 17 Dec 2026: the battery matched to its own gauge (gaugeFit_), and learned across days (gaugeLearned_)
{
  const cap = 16.2, slots = [], soc = [45];
  // 10 half hours draining 1 kW of house (0.5 kWh each) at 0.150 kWh per 1%, then 10 charging 4 kWh in at 0.170 kWh per 1%
  for (let i = 0; i < 10; i++) { slots.push({ load: 1, pv: 0, importKwh: 0, exportKwh: 0, ok: true }); soc.push(soc[soc.length - 1] - 0.5 / 0.150); }
  for (let i = 0; i < 4; i++) { slots.push({ load: 0.4, pv: 0, importKwh: 0.2, exportKwh: 0, ok: true }); soc.push(soc[soc.length - 1]); }   // at its floor, the house on the grid
  for (let i = 0; i < 6; i++) { slots.push({ load: 0, pv: 0, importKwh: 2, exportKwh: 0, ok: true }); soc.push(soc[soc.length - 1] + 2 / 0.170); }
  const g = S.gaugeFit_(slots, soc, cap, 0.5);
  assert.ok(g.ok, 'fitted: ' + JSON.stringify(g));
  near(g.etaD, 0.150 * 100 / cap, 1e-6, 'drain response'); near(g.etaC, cap / (100 * 0.170), 1e-6, 'charge response');
  assert.strictEqual(g.floorPct, Math.round(soc[10]), 'the floor it sat at');
  assert.ok(!S.gaugeFit_(slots.slice(0, 2), soc.slice(0, 3), cap, 0.5).ok, 'too little movement: not used');
  const days = {}; for (let d = 0; d < 6; d++) days['2026-12-0' + (d + 1)] = { t: Date.UTC(2026, 11, d + 1), ok: true, dKwh: 5, dropPct: 33.3, cKwh: 20, risePct: 117.6, floorPct: 12 };
  const L = S.gaugeLearned_(days, Date.UTC(2026, 11, 8), cap);
  assert.ok(L && L.n === 6 && L.floorPct === 12 && Math.abs(L.kwhPerPctD - 0.150) < 0.001 && Math.abs(L.kwhPerPctC - 0.170) < 0.001, 'learned: ' + JSON.stringify(L));
  assert.strictEqual(S.gaugeLearned_(days, Date.UTC(2027, 0, 30), cap), null, 'old days are not used');
  console.log('battery matched to its gauge ok');
}
