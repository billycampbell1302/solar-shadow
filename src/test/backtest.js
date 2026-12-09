// Backtest on REAL daily totals from Dad's tracker (solar made, house use) with modelled half-hour shapes.
// Ignores what the battery actually did. Run: node test/backtest.js
// Honest limits: the daily totals are real; the shape within each day is modelled, the forecast
// error is simulated (+-25% per day on solar), and the Agile Outgoing prices are the tracker's
// 12-week average shape with random daily scaling. Treat results as parameter tuning, not savings.
const fs = require('fs'), path = require('path');
const m = { exports: {} };
new Function('module', fs.readFileSync(path.join(__dirname, '..', 'Planner.gs'), 'utf8'))(m);
const P = m.exports;
const data = JSON.parse(fs.readFileSync(process.env.DAYS_FILE || path.join(__dirname, '..', 'data', 'real_days.json'), 'utf8'));

function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const bell = (h, a, b) => (h <= a || h >= b) ? 0 : Math.pow(Math.sin(Math.PI * (h - a) / (b - a)), 1.5);
function doy(s) { const d = new Date(s + 'T00:00:00Z'), j = new Date(Date.UTC(d.getUTCFullYear(), 0, 0)); return Math.round((d - j) / 864e5); }
function dayLen(s) { return 12 + 4.4 * Math.sin(2 * Math.PI * (doy(s) - 80) / 365); }
function dow(s) { return new Date(s + 'T00:00:00Z').getUTCDay(); }

const TARIFFS = {
  go:  { name: 'Go (now)',            night: 8.2143, day: 29.6946, from: 0.5,  to: 5.5 },
  iog: { name: 'IOG Flexible Max',    night: 6.5,    day: 38.62,   from: 23.5, to: 5.5 }
};
function impAt(t, h) { const w = t.from > t.to ? (h >= t.from || h < t.to) : (h >= t.from && h < t.to); return w ? t.night : t.day; }

function build(tariffKey, spikes, seed) {
  const r = rng(seed), t = TARIFFS[tariffKey], real = data.days, N = real.length;
  const days = real.concat([real[N - 1], real[N - 1]]);               // extra days so the horizon can look ahead
  const actual = [], fc = [], typ = [];
  let trail = Number(process.env.TRAIL0 || 20);
  days.forEach((d, di) => {
    const L = dayLen(d.date), rise = 12 - L / 2, set = 12 + L / 2;
    let pvNorm = 0, ldShape = [], lsum = 0;
    for (let s = 0; s < 48; s++) pvNorm += bell(s / 2, rise, set) * 0.5;
    const heaterDay = dow(d.date) >= 2 && dow(d.date) <= 5;
    for (let s = 0; s < 48; s++) { const h = s / 2; const v = 0.3 + 0.7 * bell(h, 6.5, 9.5) + 1.1 * bell(h, 16.5, 22) + (heaterDay && h >= 7 && h < 8 ? 1.5 : 0); ldShape.push(v); lsum += v * 0.5; }
    const errRand = 1 + (r() - 0.5) * 0.5, err = d.pv_fc ? Math.max(d.pv_fc, 0.5) / Math.max(d.pv, 0.5) : errRand,   // forecast = weather-based model fitted WITHOUT that day (no hindsight)
      priceMul = 0.4 + 1.2 * r();   // daily price level, mean 1.0 (it was mean 1.25, which overstated export prices)
    const spikeAt = spikes && r() < 0.35 ? Math.floor(16 + r() * 28) : -1;
    for (let s = 0; s < 48; s++) {
      const h = s / 2, pvKw = d.pv * bell(h, rise, set) / pvNorm, loadKw = d.load * ldShape[s] / lsum;
      const imp = impAt(t, h), exp = data.agile_export_avg_p[s] * priceMul;
      const k = di * 48 + s, spike = (s === spikeAt || s === spikeAt + 1) ? 3 : 0;
      actual.push({ t: k, load: loadKw + spike, pv: pvKw, imp, exp });
      typ.push(trail * ldShape[s] / lsum);
      fc.push({ t: k, load: trail * ldShape[s] / lsum, pv: pvKw * err, imp, exp });
    }
    trail = 0.7 * trail + 0.3 * d.load;      // forecast daily use = smoothed recent use
  });
  return { actual: actual.slice(0, N * 48), fc, N, t };
}

function run(sc, over, opt) {
  const p = P.plannerParams_(over), soc0 = p.reserveKwh + 3, H = 96;
  const forecastAt = k => {
    let hz = sc.fc.slice(k, k + H).map(s => ({ t: s.t, load: s.load * (opt.loadMul || 1), pv: s.pv * opt.hedge, imp: s.imp, exp: s.exp }));
    if (opt.adapt) {
      const rec = []; for (let j = Math.max(0, k - 4); j < k; j++) rec.push({ load: sc.actual[j].load, pv: sc.actual[j].pv, loadFc: sc.fc[j].load, pvFc: sc.fc[j].pv * opt.hedge });
      hz = P.adaptiveCorrect(hz, rec, opt.adaptOpts);
    }
    return hz;
  };
  const ov = opt.robust ? Object.assign({}, over, { robust: opt.robust === true ? {} : opt.robust }) : over;
  const r = P.replayMPC(sc.actual, soc0, ov, forecastAt);
  return (r.costP - P.endValueP(r.socEnd, over)) / 100;
}

function scenario(label, tariffKey, exportOn, spikes, seed) {
  const sc = build(tariffKey, spikes, seed), win = sc.t.from > sc.t.to ? (s => s >= 47 || s < 11) : (s => s >= 1 && s < 11);
  const over = { exportEnabled: exportOn };
  const p = P.plannerParams_(over), soc0 = p.reserveKwh + 3;
  const su = P.simulateSelfUse(sc.actual, soc0, over, k => win(k % 48), 1.0);
  const ceil = P.hindsightCeiling(sc.actual, soc0, over);
  const adj = r => (r.costP - P.endValueP(r.socEnd, over)) / 100;
  const out = { label, selfUse: adj(su), ceiling: adj(ceil), runs: {} };
  const imp = su.rows.reduce((a, r) => a + Math.max(r.g, 0) * 0.5, 0) / sc.N;
  out.selfUseImportPerDay = imp;
  [[1, false], [0.8, false], [0.6, false]].forEach(([h, a]) => {
    out.runs['hedge ' + h + (a ? ' + adapt' : '')] = run(sc, over, { hedge: h, adapt: a });
  });
  out.runs['ANCHORED, switch if gain > 0p'] = run(sc, over, { hedge: 1, adapt: false, robust: { marginP: 0 } });
  out.runs['ANCHORED, switch if gain > 15p'] = run(sc, over, { hedge: 1, adapt: false, robust: { marginP: 15 } });
  out.runs['ANCHORED, switch if gain > 40p'] = run(sc, over, { hedge: 1, adapt: false, robust: { marginP: 40 } });
  return out;
}

if (require.main !== module) { module.exports = { build, run, P, data }; return; }
const res = [
  scenario('Go rates, export off, no surprises', 'go', false, false, 21),
  scenario('Go rates, export off, surprise usage', 'go', false, true, 22),
  scenario('IOG Flex Max, export off, surprise usage', 'iog', false, true, 23),
  scenario('IOG Flex Max, export ON, surprise usage', 'iog', true, true, 24)
];
console.log('Real days used:', data.days.length, '(' + data.days[0].date + ' to ' + data.days[data.days.length - 1].date + ')');
const realImp = data.days.reduce((a, d) => a + d.imp, 0) / data.days.length;
console.log('Model check: real grid import averaged ' + realImp.toFixed(1) + ' kWh/day; the model self-use schedule (Go) gives ' + res[0].selfUseImportPerDay.toFixed(1) + ' kWh/day\n');
res.forEach(r => {
  console.log(r.label + '   (GBP over ' + data.days.length + ' days; lower is better)');
  console.log('  self-use schedule'.padEnd(34), r.selfUse.toFixed(2));
  Object.keys(r.runs).forEach(k => {
    const share = (r.selfUse - r.runs[k]) / Math.max(r.selfUse - r.ceiling, 1e-9);
    console.log(('  planner, ' + k).padEnd(34), r.runs[k].toFixed(2).padStart(7), ('  ' + (share * 100).toFixed(0) + '% of the gap to the ceiling').padEnd(34));
  });
  console.log('  perfect hindsight (reference only)'.padEnd(34), r.ceiling.toFixed(2), '\n');
});
