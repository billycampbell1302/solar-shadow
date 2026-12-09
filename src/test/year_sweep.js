// Which planner settings close the gap to perfect? Runs variants on sample months of the best-estimate year (see year_sim.js).
const fs = require('fs');
const BLOCKS = (process.env.BLOCKS || '0,2,6,8').split(',').map(Number), MD = [30, 31, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31];
const V = [
  ['baseline: hedge 0.8, anchored', { hedge: 0.8, robust: { marginP: 0 } }],
  ['DIAGNOSTIC: perfect house-use forecast', { hedge: 1.0, perfectLoad: true }],
  ['DIAGNOSTIC: perfect solar AND use', { hedge: 1.0, perfectSolar: true, perfectLoad: true }],
  ['finer battery grid (120 levels)', { hedge: 0.8, robust: { marginP: 0 }, levels: 120 }]
];
const tot = V.map(() => 0); let su = 0, ce = 0;
BLOCKS.forEach(k => {
  process.env.DAYS_FILE = '/tmp/block_' + String(k).padStart(2, '0') + '.json';
  Object.keys(require.cache).forEach(f => { if (f.endsWith('backtest.js')) delete require.cache[f]; });
  const { build, run, P } = require('./backtest.js');
  const sc = build('iog', true, 100 + k), over = { exportEnabled: true, brownExportOk: true }, w = MD[k] / sc.N;
  const p = P.plannerParams_(over), soc0 = p.reserveKwh + 3, win = i => { const s = i % 48; return s >= 47 || s < 11; };
  const adj = r => (r.costP - P.endValueP(r.socEnd, over)) / 100;
  su += adj(P.simulateSelfUse(sc.actual, soc0, over, win, 1.0)) * w; ce += adj(P.hindsightCeiling(sc.actual, soc0, over)) * w;
  V.forEach(([n, o], i) => {
    let s2 = sc;
    if (o.perfectSolar || o.perfectLoad) s2 = Object.assign({}, sc, { fc: sc.fc.map((f, j) => Object.assign({}, f, { pv: o.perfectSolar && sc.actual[j] ? sc.actual[j].pv : f.pv, load: o.perfectLoad && sc.actual[j] ? sc.actual[j].load : f.load })) });
    tot[i] += run(s2, o.levels ? Object.assign({}, over, { levels: o.levels }) : over, o) * w;
  });
  console.log('block', k, 'done');
});
console.log('sample months, GBP (negative = earning): plain', su.toFixed(1), ' perfect', ce.toFixed(1), ' (perfect saves', (su - ce).toFixed(1) + ')');
V.forEach(([n], i) => console.log(n.padEnd(42), tot[i].toFixed(1), ' saves', (su - tot[i]).toFixed(1), ' =', ((su - tot[i]) / (su - ce) * 100).toFixed(0) + '% of perfect'));
