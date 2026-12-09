// Where does the gap to perfect hindsight come from? Gives the planner perfect knowledge of one thing at a time.
// Run: node test/gap_sources.js   (Go rates, export off, no surprise spikes, real 22 days)
const { build, run, P } = require('./backtest.js');
const sc0 = build('go', false, 21), over = { exportEnabled: false };
const p = P.plannerParams_(over), soc0 = p.reserveKwh + 3, win = k => { const s = k % 48; return s >= 1 && s < 11; };
const adj = r => (r.costP - P.endValueP(r.socEnd, over)) / 100;
const su = adj(P.simulateSelfUse(sc0.actual, soc0, over, win, 1.0)), ceil = adj(P.hindsightCeiling(sc0.actual, soc0, over));
function variant(pvPerfect, loadPerfect) {
  const sc = Object.assign({}, sc0, { fc: sc0.fc.map((f, i) => { const a = sc0.actual[i]; return Object.assign({}, f, { pv: pvPerfect && a ? a.pv : f.pv, load: loadPerfect && a ? a.load : f.load }); }) });
  return run(sc, over, { hedge: 1, adapt: false });
}
console.log('GBP over', sc0.N, 'days, Go rates, export off. Lower is better.');
console.log('plain overnight fill        ', su.toFixed(2));
console.log('perfect hindsight (ceiling) ', ceil.toFixed(2), '  gap', (su - ceil).toFixed(2));
[[0, 0, 'planner, forecasts as they are'], [1, 0, 'planner + PERFECT solar forecast'], [0, 1, 'planner + PERFECT house-use forecast'], [1, 1, 'planner + perfect solar AND use']].forEach(([a, b, n]) => {
  const c = variant(a, b); console.log(n.padEnd(36), c.toFixed(2), '  closes', ((su - c) / (su - ceil) * 100).toFixed(0) + '% of the gap');
});
