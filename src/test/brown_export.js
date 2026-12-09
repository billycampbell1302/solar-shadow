// Export of grid-charged battery energy allowed (Octopus pays, capped at the DNO limit). Real 22 days, IOG rates, Agile export shape from the tracker.
// Plain fill never exports grid-charged energy; the planner can. Leak-free solar forecast. Run: node test/brown_export.js
const { build, run, P } = require('./backtest.js');
const sc = build('iog', true, 24), over = { exportEnabled: true, brownExportOk: true };
const p = P.plannerParams_(over), soc0 = p.reserveKwh + 3, win = k => { const s = k % 48; return s >= 47 || s < 11; };
const adj = r => (r.costP - P.endValueP(r.socEnd, over)) / 100;
const su = adj(P.simulateSelfUse(sc.actual, soc0, over, win, 1.0)), ce = adj(P.hindsightCeiling(sc.actual, soc0, over));
console.log('GBP over', sc.N, 'days (negative = earning). Lower is better.');
console.log('plain overnight fill (no grid export)', su.toFixed(2));
[0.8, 1].forEach(h => console.log('planner, hedge ' + h + ', export grid-charged energy', run(sc, over, { hedge: h, adapt: false }).toFixed(2)));
console.log('anchored planner, margin 0           ', run(sc, over, { hedge: 0.8, adapt: false, robust: { marginP: 0 } }).toFixed(2));
console.log('perfect hindsight (reference only)   ', ce.toFixed(2));
