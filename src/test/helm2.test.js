// Helm 2.0 (Helm2.gs) and the race against Helm. Run with: node src/test/helm2.test.js
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const c = { Math, Date, JSON, Object, Array, Number, String, isNaN, isFinite, Infinity, Float64Array, Uint8Array, Int16Array, CONFIG: { planner: { wearPencePerKwh: 3 } } }; vm.createContext(c);
['Planner.gs', 'HelmReal.gs', 'Helm2.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/if \(typeof module[^\n]*\n?(  module\.exports[\s\S]*?\n\})?/g, ''), c, { filename: f }));
const T0 = Date.UTC(2026, 11, 10), over = { capKwh: 16.2, reserveFrac: 0.12, etaCharge: 0.924, etaDischarge: 0.924, maxChargeKw: 7.5, maxDischargeKw: 7.5, exportLimitKw: 6, exportEnabled: true, brownExportOk: true, importMaxKw: 13.8, chargeSoonerPence: 0.01 };
const day = (from, f) => Array.from({ length: 96 }, (_, k) => { const h = (from + k / 2) % 24; return Object.assign({ t: T0 + (from + k / 2) * 3600e3, load: 0.7, pv: 0, imp: h >= 0.5 && h < 5.5 ? 9.4 : 34.71, exp: 7, car: 0 }, f ? f(h, k) : {}); });
const kind = (s, soc, o) => c.h2Decide_(s, soc, Object.assign({}, over, o)).mode.kind;
assert.strictEqual(kind(day(0.5), 2), 'charge', 'empty at the start of the cheap rate: charge');
assert.strictEqual(kind(day(9), 14), 'self', 'by day the battery runs the house');
assert.strictEqual(kind(day(17, (h, k) => ({ exp: k < 2 ? 55 : 7 })), 14), 'sell', 'sells at 55p');
assert.strictEqual(kind(day(17, (h, k) => ({ exp: k < 2 ? 55 : 7 })), 14, { brownExportOk: false }), 'self', 'never sells battery power on a deal that does not pay for it');
assert.notStrictEqual(kind(day(2, () => ({ exp: 9 })), 14), 'sell', 'no selling on the cheap rate for pennies');
assert.ok(!c.h2Modes_(c.plannerParams_(Object.assign({}, over, { exportEnabled: false }))).some(m => m.kind === 'sell'), 'no export: no selling');
{ // selling is set at the meter: the battery adds what the house takes, or takes less when the sun helps; cover never stores the sun
  const P = (m, net) => c.h2Power_(m, net), near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, x + ' ' + y);
  near(P({ kind: 'sell', kw: 3.6 }, 1), -4.6); near(P({ kind: 'sell', kw: 3.6 }, -2), -1.6); near(P({ kind: 'cover', kw: 0 }, 1.2), -1.2); near(P({ kind: 'cover', kw: 0 }, -3), 0); near(P({ kind: 'charge', kw: 3 }, 1), 3);
  const p = c.plannerParams_(over), ms = c.h2Modes_(p); assert.ok(ms.filter(m => m.kind === 'sell').every(m => m.kw <= p.exportLimitKw), 'never asks for more than the export limit'); assert.ok(ms.some(m => m.kind === 'cover'));
  assert.ok(!c.h2Modes_(c.plannerParams_(Object.assign({}, over, { exportEnabled: false }))).some(m => m.kind === 'cover'));
  assert.ok(c.h2Modes_(c.plannerParams_(Object.assign({}, over, { exportLimitKw: 3.68 }))).filter(m => m.kind === 'sell').every(m => m.kw <= 3.68), 'a smaller export limit');
  // sun now at a good export price, plenty of sun later at a poor one: sell now, store later
  const s = day(10, (h, k) => ({ exp: k < 4 ? 20 : 4, pv: h >= 9 && h < 16 ? 4 : 0, load: 0.5 })); assert.ok(['cover', 'hold', 'sell'].includes(kind(s, 6)), 'sells the sun while it pays: ' + kind(s, 6));
}
{ // the race prices a sale at the meter: with house use jumping about, the grid flow stays at what was set, and cover sells the sun
  const t0 = T0, mk = net => Array.from({ length: 1440 }, (_, i) => ({ dataTimestamp: t0 + i * 6e4, batteryCapacitySoc: 80 - i / 40, familyLoadPower: net(i), pac: 0, pSum: 0 }));
  const pack = (acts, sell) => ({ startMs: t0, fullDay: true, n: 48, impP: Array.from({ length: 48 }, (_, i) => i >= 1 && i < 11 ? 10 : 30), expP: Array(48).fill(20), carKw: [], oursActions: acts, oursSellKw: sell, paths: { ours: Array.from({ length: 49 }, (_, i) => i < 36 ? 80 : 80 - (i - 35) * 2) } });
  const A = Array(48).fill('SELF_USE'), B = A.slice(), S = Array(48).fill(null); B[36] = 'EXPORT'; S[36] = 3; const recs = mk(i => i % 10 < 5 ? 200 : 1800);
  const a = c.helmRealDay_(pack(A, S), recs), b = c.helmRealDay_(pack(B, S), recs); assert.ok(b.outKwh > a.outKwh + 1.2 && b.outKwh < a.outKwh + 1.9, 'half an hour at 3 kW out: ' + (b.outKwh - a.outKwh));
}
{ // on a dear evening it keeps more back when house use is less sure
  const s = day(16, (h, k) => ({ exp: k < 6 ? 30 : 7, load: 1 })), p = c.plannerParams_(over);
  const run = sd => { let soc = 9; for (let k = 0; k < 6; k++) { const m = c.h2Decide_(s.slice(k), soc, p, { sd: Array(12).fill(sd) }).mode, r = c.applySlot(soc, c.h2Power_(m, 1), s[k], p); soc = r.soc; } return soc; };
  assert.ok(run(1.2) >= run(0.05) - 1e-6, 'less sure: at least as much kept, ' + run(1.2) + ' ' + run(0.05));
}
{ // limits: a whole day never breaks the floor, the size, the inverter's import limit or the export limit
  const A = day(0, h => ({ pv: h > 9 && h < 15 ? 3 : 0, load: 0.4 + (h > 16 ? 1.5 : 0), exp: h > 16 && h < 19 ? 28 : 9 })).slice(0, 48), all = day(0, h => ({ pv: h > 9 && h < 15 ? 3 : 0, load: 0.6 + (h > 16 ? 1.2 : 0), exp: h > 16 && h < 19 ? 28 : 9 })).concat(day(0));
  const r = c.h2Replay_(A, 3, over, k => all.slice(k, k + 72)), lo = 0.12 * 16.2;
  assert.strictEqual(r.rows.length, 48); r.rows.forEach(x => { assert.ok(x.soc >= lo - 1e-6 && x.soc <= 16.2 + 1e-6); assert.ok(x.g <= 13.8 + 1e-6 && x.g >= -6 - 1e-6); });
  assert.ok(r.rows[10].soc > 10, 'filled on the cheap rate'); assert.ok(isFinite(r.costP));
}
{ // Helm's own misses set the spread, once there are ten days
  const d = m => ({ loadKw: Array(48).fill(1), loadFcKw: Array.from({ length: 48 }, (_, k) => 1 + (k < 24 ? m : 0.2)) });
  assert.deepStrictEqual(Array.from(c.h2Spread_([d(0.5)])), Array.from(c.H2.sd)); const s = c.h2Spread_(Array.from({ length: 12 }, () => d(0.5)));
  assert.ok(Math.abs(s[0] - 0.5) < 1e-9 && Math.abs(s[11] - 0.2) < 1e-9);
}
{ // where the race stands: money and wear apart, and not called on luck or too few days
  const R = (n, f) => Array.from({ length: n }, (_, i) => Object.assign({ date: '2026-12-' + (10 + i), helm: 0, h2: 0, out: 10, out2: 10 }, f(i)));
  const a = c.h2Stand_(R(35, i => ({ h2: -4 - i % 3 })), 3); assert.ok(a.ready && a.won === 35 && Math.abs(a.moneyP - a.totalP) < 1e-9);
  assert.ok(!c.h2Stand_(R(10, i => ({ h2: -40 - i })), 3).ready, 'too few days'); assert.ok(!c.h2Stand_(R(35, i => ({ h2: i ? 0 : -300 })), 3).ready, 'one lucky day');
  const w = c.h2Stand_(R(4, () => ({ out2: 9 })), 3); assert.ok(w.moneyP === 0 && Math.abs(w.totalP - 12) < 1e-9 && w.outKwh === -4);
}
{ // hindsight's path read back into actions
  const imp = Array.from({ length: 48 }, (_, i) => i >= 1 && i < 11 ? 9.4 : 34.71), path = [20, 20, 40, 60, 80, 100, 100, 100, 100, 100, 100, 100]; while (path.length < 49) path.push(path.length === 35 ? path[34] - 20 : path[path.length - 1] - 1);
  const L = c.helmRealLabels_(path, Array(48).fill(0.4), Array(48).fill(0), imp, 9.4, 0.147);
  assert.strictEqual(L[1], 'GRID_CHARGE'); assert.strictEqual(L[7], 'HOLD'); assert.strictEqual(L[20], 'SELF_USE'); assert.strictEqual(L[34], 'EXPORT');
}
{ // a new version plays every day again: the table never mixes two
  const f = fs.readFileSync(path.join(__dirname, '..', 'Helm2.gs'), 'utf8'); assert.ok(/getProperty\('H2_VER'\) !== H2_VER/.test(f) && /deleteRow/.test(f));
}
{ // one price all day and nothing paid for export: nothing to choose, so the day is left out of the race (30 Dec 2026)
  const sl = (imp, exp) => Array.from({ length: 48 }, (_, i) => ({ imp: imp(i), exp: exp(i) }));
  assert.ok(c.h2Flat_(sl(() => 33.05, () => 0)), 'EDF Standard Variable, no export deal');
  assert.ok(!c.h2Flat_(sl(i => i >= 1 && i < 11 ? 9.4 : 34.71, () => 0)), 'a cheap night: still raced');
  assert.ok(!c.h2Flat_(sl(() => 33.05, () => 4.1)), 'one price but export paid: still raced');
  assert.ok(!c.h2Flat_([]), 'no slots is not a flat day');
  const f = fs.readFileSync(path.join(__dirname, '..', 'Helm2.gs'), 'utf8'); assert.ok(/h2Flat_\(slots\)\) return \{ skip: 'flat' \}/.test(f) && /v && v\.skip/.test(f), 'race leaves flat days out, marked');
}
{ // the page's table: against Solis AI like the main Helm table, with Helm in a column of its own
  const rows = [{ date: '2026-12-27', helm: 15.29, h2: -1.65 }, { date: '2026-12-23', helm: 1.43, h2: -8.93 }, { date: '2026-12-21', helm: -37.44, h2: -36.09 }, { date: '2026-12-20', helm: -21.56, h2: -23.04 }, { date: '2026-12-10', helm: 0, h2: 0 }];
  const d = c.h2Days_(rows, { '2026-12-20': { copy: 30 } }, { '2026-12-27': 132.9, '2026-12-23': 241.3, '2026-12-21': 386.3, '2026-12-20': 184.8 });
  assert.strictEqual(d.length, 4, 'a day without Solis AI\'s cost is left out'); assert.ok(d[0].saved == 0 && d[0].h2 === 132.9 && Math.abs(d[0].vsHelm - 16.94) < 1e-9, 'level with Solis AI, 17p less than Helm'); assert.ok(d[1].saved == 0, 'under 10p is the same');
  assert.ok(Math.abs(d[2].saved - 36.1) < 1e-9 && Math.abs(d[2].solis - d[2].h2 - d[2].saved) < 1e-9 && Math.abs(d[2].vsHelm + 1.35) < 1e-9); assert.ok(d[3].saved == 0, 'a day the replay itself gets wrong by more');
}
console.log('Helm 2.0 and the race ok');
