// 31 Dec 2026 (Billy: "why would Helm fill from grid at day rate"): spare sun that falls between two of the planner's steps is not a grid charge.
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const c = { Math, Date, JSON, Object, Array, Number, String, isNaN, isFinite, Infinity, Float64Array, Uint8Array, Int16Array, BATTERY_V: 51.2, prop_: (k, d) => d || '', CONFIG: { planner: { wearPencePerKwh: 3 } } }; vm.createContext(c);
['Planner.gs', 'Safety.gs', 'Helm.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/if \(typeof module[^\n]*\n?(  module\.exports[\s\S]*?\n\})?/g, ''), c, { filename: f }));
const T0 = Date.UTC(2026, 11, 31, 10), over = { capKwh: 15.15, reserveFrac: 0.127, etaCharge: 0.907, etaDischarge: 0.907, maxChargeKw: 7.5, maxDischargeKw: 7.5, exportLimitKw: 6, exportEnabled: true, brownExportOk: true, importMaxKw: 13.8, chargeSoonerPence: 0.01, wearPencePerKwh: 3, tradeMarginPencePerKwh: 1 }, p = c.plannerParams_(over);
const plan = (peak, load, soc, imp, exp) => { const sl = Array.from({ length: 84 }, (_, i) => { const t = T0 + i * 18e5, h = (t % 864e5) / 36e5; return { t, load, pv: h > 8.3 && h < 15.8 ? peak * Math.sin(Math.PI * (h - 8.3) / 7.5) : 0, imp: imp(h, i), exp: exp(h, i), car: 0 }; });
  const q = c.planRobust(sl, soc, over).slots, rows = sl.map((x, i) => ({ t: x.t, a: c.classify(x, q[i], p), was: c.classify(x, q[i]), b: q[i].b, g: q[i].g, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp, soc: q[i].soc }));
  c.helmHoldRule_(rows, p); return { rows, wins: c.helmCommands_(rows, 15.15, { nowMs: T0, exportMaxKw: 6, importMaxKw: 13.8, lowPower: true, etaCharge: 0.907 }).send }; };
let was = 0;
for (const peak of [0.8, 1, 1.5, 3]) for (const load of [0.35, 0.5]) for (const soc of [10, 6.8]) {
  const a = plan(peak, load, soc, (h, i) => i < 28 ? 34.71 : 33.05, (h, i) => i >= 28 ? 0 : h >= 16 && h < 19 ? 22.3 : 13), b = plan(peak, load, soc, () => 33.05, () => 0); was += a.rows.concat(b.rows).filter(r => r.was === 'GRID_CHARGE').length;
  [a, b].forEach(x => { assert.strictEqual(x.wins.filter(w => w.kind === 'charge').length, 0, 'never fills from the grid at the day rate: ' + JSON.stringify(x.wins)); });
}
assert.ok(was > 20, 'the old labels did show the fault: ' + was);
const go = plan(1, 0.5, 4, h => h >= 0.5 && h < 5.5 ? 9.4 : 34.71, () => 12).wins.filter(w => w.kind === 'charge'); assert.ok(go.length >= 1 && go.every(w => { const h = (w.from % 864e5) / 36e5; return h >= 0.5 && h < 5.5; }), 'the cheap night is still filled');
assert.strictEqual(c.classify({ load: 0.5, pv: 1.5 }, { b: 4, g: 3 }, p), 'GRID_CHARGE', 'a real grid charge on a sunny, cheap afternoon'); assert.strictEqual(c.classify({ load: 0.5, pv: 0 }, { b: 0.28, g: 0.78 }, p), 'GRID_CHARGE', 'no spare sun: it is the grid');
{ // one price all day: the battery runs the house, it isn't kept back for hours that cost the same
  const one = plan(1, 0.5, 9, () => 33.05, () => 0); assert.strictEqual(one.wins.length, 0, 'no slots at all: ' + JSON.stringify(one.wins)); assert.ok(!one.rows.some(r => r.a === 'HOLD'));
  const n = plan(1, 0.5, 14, h => h >= 0.5 && h < 5.5 ? 9.4 : 34.71, () => 12); assert.ok(n.rows.filter(r => r.imp < 10).some(r => r.a === 'HOLD' || r.a === 'GRID_CHARGE'), 'the cheap night still keeps the battery'); }
console.log('spare sun is never called a grid charge: ok (' + was + ' false ones before)');
