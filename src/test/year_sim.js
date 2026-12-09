// A year of best-estimate days (Nov 2025 to Oct 2026): 14 sample days per month, scaled to the month.
// Solar from typical monthly sunlight with random cloudiness, the calibrated roof factor and a tree-shading recovery;
// house use by season; Agile Outgoing prices = the tracker's 12-week average shape with a random daily level (mean 1.0).
// Solar forecast = actual with random +-25% error (independent of the planner). IOG rates, export on, grid-charged export paid.
// Run: node test/year_sim.js /tmp/block_*.json  (see README)
const fs = require('fs'), path = require('path');
const MONTH_DAYS = [30, 31, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31]; // Nov..Oct
const out = []; let tot = { su: 0, pl: 0, ce: 0 };
const startAt = Number(process.env.FROM || 0), endAt = Number(process.env.TO || 12);
for (let k = startAt; k < endAt; k++) {
  process.env.DAYS_FILE = '/tmp/block_' + String(k).padStart(2, '0') + '.json';
  const d0 = JSON.parse(fs.readFileSync(process.env.DAYS_FILE, 'utf8')).days; process.env.TRAIL0 = String(d0.slice(0, 1).length ? 20 : 20);
  Object.keys(require.cache).forEach(f => { if (f.endsWith('backtest.js')) delete require.cache[f]; });
  const { build, run, P } = require('./backtest.js');
  const sc = build('iog', true, 100 + k), over = { exportEnabled: true, brownExportOk: process.env.BROWN !== '0' };
  const p = P.plannerParams_(over), soc0 = p.reserveKwh + 3, win = i => { const s = i % 48; return s >= 47 || s < 11; };
  const adj = r => (r.costP - P.endValueP(r.socEnd, over)) / 100;
  const su = adj(P.simulateSelfUse(sc.actual, soc0, over, win, 1.0)), ce = adj(P.hindsightCeiling(sc.actual, soc0, over));
  const pl = run(sc, over, { hedge: 0.8, adapt: false, robust: { marginP: 0 } });
  const sc_ = MONTH_DAYS[k] / sc.N;
  out.push({ block: k, su: su * sc_, pl: pl * sc_, ce: ce * sc_ }); tot.su += su * sc_; tot.pl += pl * sc_; tot.ce += ce * sc_;
  console.log('block', k, 'month cost GBP  plain', (su * sc_).toFixed(1), ' planner', (pl * sc_).toFixed(1), ' perfect', (ce * sc_).toFixed(1));
}
console.log('YEAR (GBP, negative = earning)  plain', tot.su.toFixed(0), ' planner', tot.pl.toFixed(0), ' perfect', tot.ce.toFixed(0));
console.log('planner saves', (tot.su - tot.pl).toFixed(0), 'vs plain; perfect would save', (tot.su - tot.ce).toFixed(0), '; share of perfect', ((tot.su - tot.pl) / (tot.su - tot.ce) * 100).toFixed(0) + '%');
