// Sweep how cautious the planner should be. Run: node test/sweep.js
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'backtest.js'), 'utf8');
const mod = { exports: {} };
new Function('module', 'require', '__dirname', src.replace("if (require.main !== module)", "if (true)"))(mod, require, __dirname);
const { build, run, P } = mod.exports;
const scen = [['go', false, false, 21], ['go', false, true, 22], ['iog', false, true, 23], ['iog', true, true, 24], ['iog', false, false, 25]];
const built = scen.map(([t, e, sp, sd]) => ({ sc: build(t, sp, sd), e }));
function selfUse(b) {
  const win = b.sc.t.from > b.sc.t.to ? (s => s >= 47 || s < 11) : (s => s >= 1 && s < 11), over = { exportEnabled: b.e };
  const p = P.plannerParams_(over), r = P.simulateSelfUse(b.sc.actual, p.reserveKwh + 3, over, k => win(k % 48), 1.0);
  return (r.costP - P.endValueP(r.socEnd, over)) / 100;
}
const base = built.map(selfUse);
const rows = [];
for (const hedge of [0, 0.2, 0.4, 0.6, 0.8]) for (const loadMul of [1, 1.15, 1.3]) for (const adapt of [false, true]) {
  const diffs = built.map((b, i) => run(b.sc, { exportEnabled: b.e }, { hedge, loadMul, adapt }) - base[i]);
  rows.push({ hedge, loadMul, adapt, diffs, total: diffs.reduce((a, x) => a + x, 0) });
}
rows.sort((a, b) => a.total - b.total);
console.log('Cost difference vs the plain overnight-fill schedule, GBP over 11 days (negative = planner cheaper)');
console.log('scenarios: Go/off, Go/off+spikes, IOG/off+spikes, IOG/on+spikes, IOG/off\n');
console.log('hedge loadx adapt  | ' + ['Go', 'Go+sp', 'IOG+sp', 'IOGexp', 'IOG'].map(x => x.padStart(7)).join('') + '  total');
rows.slice(0, 10).forEach(r => console.log(String(r.hedge).padEnd(5), String(r.loadMul).padEnd(5), String(r.adapt).padEnd(6), '|', r.diffs.map(d => d.toFixed(2).padStart(7)).join(''), r.total.toFixed(2).padStart(7)));
console.log('...\nworst:');
rows.slice(-3).forEach(r => console.log(String(r.hedge).padEnd(5), String(r.loadMul).padEnd(5), String(r.adapt).padEnd(6), '|', r.diffs.map(d => d.toFixed(2).padStart(7)).join(''), r.total.toFixed(2).padStart(7)));
