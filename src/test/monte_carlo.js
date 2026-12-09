// 1000 random scenarios: each is a short run of days with random season, cloudiness, house use, price level and forecast quality.
// Compares plain overnight fill, the planner (no hindsight) and perfect hindsight. IOG rates, export on, grid-charged export paid.
// Run: node test/monte_carlo.js [scenarios] [days each]
const fs = require('fs');
const { build, run, P, data } = require('./backtest.js');
const N = Number(process.argv[2] || 1000), D = Number(process.argv[3] || 4), MODE = process.env.MODE || 'plain';
const SHAPE = data.agile_export_avg_p.slice();
let seed = 12345; const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const ln = sd => Math.exp(sd * gauss() - sd * sd / 2);
const clim = [0.7, 1.3, 2.3, 3.6, 4.7, 5.1, 4.9, 4.1, 2.9, 1.6, 0.8, 0.5], tilt = [1, 1, .98, .95, .92, .9, .91, .94, .97, 1, 1, 1], rec = [1, 1.02, 1.06, 1.1, 1.12, 1.12, 1.12, 1.1, 1.06, 1.02, 1, 1], loadM = [24, 23, 21, 19, 17, 16, 16, 16, 17, 20, 23, 24];
const rows = [];
const t0 = Date.now();
for (let s = 0; s < N; s++) {
  const m = Math.floor(rnd() * 12), shade = 0.1 * rnd() * 1.5, loadLvl = 0.85 + 0.3 * rnd(), priceLvl = 0.6 + 1.0 * rnd(), fcSd = 0.15 + 0.2 * rnd();
  const days = [];
  for (let d = 0; d < D; d++) {
    const rad = clim[m] * Math.min(Math.max(ln(0.55), 0.1), 2.2), f = (rec[m] - 1) / 0.12;
    const pv = Math.min(6.24 * rad * tilt[m] * (1 + f * (1 / (1 - shade) - 1)), 44), ld = loadM[m] * loadLvl * ln(0.12);
    days.push({ date: '2026-' + String(m + 1).padStart(2, '0') + '-' + String(10 + d), pv, load: ld, imp: 0, night: 0, exp: 0, pv_fc: Math.max(pv * Math.min(Math.max(ln(fcSd), 0.4), 2), 0.3) });
  }
  data.days = days; data.agile_export_avg_p = SHAPE.map(x => x * priceLvl);
  process.env.TRAIL0 = String(loadM[m] * loadLvl);
  const sc = build('iog', true, 1000 + s), over = { exportEnabled: true, brownExportOk: true };
  const p = P.plannerParams_(over), soc0 = p.reserveKwh + 3, win = i => { const q = i % 48; return q >= 47 || q < 11; };
  const adj = r => (r.costP - P.endValueP(r.socEnd, over)) / 100;
  const su = adj(P.simulateSelfUse(sc.actual, soc0, over, win, 1.0)), ce = adj(P.hindsightCeiling(sc.actual, soc0, over));
  const pl = run(sc, over, MODE === 'live' ? { hedge: 0.8, adapt: false, robust: { marginP: 0 } } : { hedge: 1.0, adapt: false });
  rows.push({ s, m, shade, loadLvl, priceLvl, fcSd, su: su / D, pl: pl / D, ce: ce / D });
  if (s % 50 === 49 || s < 3) console.error('scenario', s + 1, 'elapsed', ((Date.now() - t0) / 1000).toFixed(0), 's');
}
fs.writeFileSync('/tmp/mc_rows.json', JSON.stringify(rows));
const q = (a, f) => a.slice().sort((x, y) => x - y)[Math.floor(f * (a.length - 1))];
const sum = (a, f) => a.reduce((x, r) => x + f(r), 0);
function report(name, set) {
  if (!set.length) return;
  const sp = sum(set, r => r.su - r.pl), sc_ = sum(set, r => r.su - r.ce), d = set.map(r => r.su - r.pl);
  console.log(name.padEnd(22), 'n', String(set.length).padStart(4), ' planner saves', (sp / set.length).toFixed(2), '/day, perfect saves', (sc_ / set.length).toFixed(2), '/day =', (sp / sc_ * 100).toFixed(0) + '% of perfect;',
    'beats plain in', (d.filter(x => x > 0.005).length / set.length * 100).toFixed(0) + '%;', 'worst', Math.min(...d).toFixed(2), ' 10th pct', q(d, 0.1).toFixed(2), ' median', q(d, 0.5).toFixed(2), ' 90th', q(d, 0.9).toFixed(2));
}
console.log('GBP per day, ' + N + ' scenarios x ' + D + ' days, planner = ' + MODE);
report('ALL', rows); report('Winter (Nov-Feb)', rows.filter(r => [10, 11, 0, 1].includes(r.m))); report('Spring/autumn', rows.filter(r => [2, 3, 8, 9].includes(r.m))); report('Summer (May-Aug)', rows.filter(r => [4, 5, 6, 7].includes(r.m)));
report('Cheap exports (<0.9x)', rows.filter(r => r.priceLvl < 0.9)); report('Pricey exports (>1.3x)', rows.filter(r => r.priceLvl > 1.3));
report('Poor forecasts (sd>.28)', rows.filter(r => r.fcSd > 0.28));
