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
console.log('Helm 2.0 and the race ok');
