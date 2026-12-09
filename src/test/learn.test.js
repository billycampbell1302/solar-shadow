// Tests the solar learner's maths. Run: node test/learn.test.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'Learn.gs'), 'utf8') + '\nmodule.exports={calFromRows_};';
const m = { exports: {} }; new Function('module', src)(m);
const L = { windowDays: 21, halfLifeDays: 7, priorWeight: 20, minCal: 0.5, maxCal: 1.6, skipSocPct: 98 };
const NOW = Date.UTC(2026, 11, 1, 12), D = 864e5;
function days(n, ratio, soc) { const r = []; for (let d = 1; d <= n; d++) for (let s = 0; s < 16; s++) r.push({ t: NOW - d * D + s * 1800e3, fc: 2, act: 2 * ratio, soc: soc || 50, dayKey: 'd' + d }); return r; }
// no data / one day: stays at 1
assert.strictEqual(m.exports.calFromRows_([], NOW, L).cal, 1);
assert.strictEqual(m.exports.calFromRows_(days(1, 0.6), NOW, L).cal, 1);
// a roof that makes 60% of forecast, ten days: lands close to 0.6 (prior pulls slightly toward 1)
const a = m.exports.calFromRows_(days(10, 0.6), NOW, L); assert.ok(a.cal > 0.6 && a.cal < 0.68, 'cal ' + a.cal);
// shading falls and the roof makes 100% on recent days: recent days dominate
const mix = days(20, 0.6).map(r => r.t > NOW - 5 * D ? Object.assign({}, r, { act: r.fc * 1.0 }) : r);
const b = m.exports.calFromRows_(mix, NOW, L); assert.ok(b.cal > a.cal + 0.1, 'recent days move it: ' + b.cal);
// full-battery ticks (panels throttled) are ignored
const thr = m.exports.calFromRows_(days(10, 0.2, 99), NOW, L); assert.strictEqual(thr.cal, 1);
// clamped
assert.ok(m.exports.calFromRows_(days(10, 5), NOW, L).cal <= 1.6);
console.log('ok  learner maths: converges, favours recent days, skips throttled ticks, clamps');
