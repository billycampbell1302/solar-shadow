// Builds a synthetic Go-tariff day with frozen (cautious) forecast horizons, runs OUR replayMPC on it,
// and writes JSON for predbat/predbat_replay.py. Usage: node test/make_day.js out.json
const fs = require('fs'), path = require('path');
const m = { exports: {} };
new Function('module', fs.readFileSync(path.join(__dirname, '..', 'Planner.gs'), 'utf8'))(m);
const P = m.exports;
function bell(h, a, b) { return h <= a || h >= b ? 0 : Math.pow(Math.sin(Math.PI * (h - a) / (b - a)), 1.5); }
const N = 48, H = 48;   // actual day = 48 slots; horizon up to 48 slots from each slot (we pad with the same pattern for tomorrow)
function slotAt(i, solarScale, loadScale) {
  const h = (i % 48) * 0.5;
  const imp = (h >= 0.5 && h < 5.5) ? 9.4 : 34.71;
  const pv = 10.78 * 0.55 * solarScale * (bell(h, 7.5, 16.5));
  const load = loadScale * (0.35 + (h >= 6.5 && h < 9 ? 0.7 : 0) + (h >= 17 && h < 22 ? 1.1 : 0) + (h >= 11 && h < 14 ? 0.3 : 0));
  return { load, pv, imp, exp: 0 };
}
const actual = []; for (let i = 0; i < N; i++) actual.push(slotAt(i, 0.5, 1.0));      // dull day
const horizons = [];
for (let k = 0; k < N; k++) { const h = []; for (let j = 0; j < Math.min(H, 96 - k) && j < 48; j++) { const s = slotAt(k + j, 0.8, 1.0); h.push(s); } horizons.push(h); }
const params = Object.assign({}, P.plannerParams_({ capKwh: 14.4, reserveFrac: 0.11, maxChargeKw: 5, maxDischargeKw: 5, exportLimitKw: 6, levels: 60, wearPencePerKwh: 3, terminalPencePerKwh: 6.5 }), { exportEnabled: false });
const soc0 = 0.3 * 14.4;
const over = { capKwh: 14.4, reserveFrac: 0.11, maxChargeKw: 5, maxDischargeKw: 5, exportLimitKw: 6, levels: 60, wearPencePerKwh: 3, terminalPencePerKwh: 6.5, exportEnabled: false, brownExportOk: false };
const ours = P.replayMPC(actual, soc0, over, k => horizons[k]);
const plain = P.simulateSelfUse(actual, soc0, over, k => k >= 1 && k < 11, 1.0);
const ceil = P.hindsightCeiling(actual, soc0, over);
const end = (s) => P.endValueP(s, over);
const adj = (c, socEnd) => c - end(socEnd) + end(soc0);
const out = { params: { capKwh: 14.4, reserveFrac: 0.11, maxChargeKw: 5, maxDischargeKw: 5, etaCharge: 0.95, etaDischarge: 0.95, exportLimitKw: 6, exportEnabled: false, wearPencePerKwh: 3, terminalPencePerKwh: 6.5, dt: 0.5 },
  soc0Kwh: soc0, actual, horizons,
  js: { ours: adj(ours.costP, ours.socEnd), plain: adj(plain.costP, plain.socEnd), perfect: adj(ceil.costP, ceil.socEnd) } };
fs.writeFileSync(process.argv[2] || 'day.json', JSON.stringify(out));
console.log('JS (adjusted p): ours', out.js.ours.toFixed(1), 'plain', out.js.plain.toFixed(1), 'perfect', out.js.perfect.toFixed(1));
