// Helm's review of the inverter's schedule (Control.gs, 31 Dec 2026): what it sets on each tariff, when it changes it and when it leaves it, and six days run end
// to end against a pretend inverter that only follows its slots. Run with: node src/test/schedule.test.js
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const c = { Math, Date, JSON, Object, Array, Number, String, isNaN, isFinite, Infinity, Float64Array, Uint8Array, Int16Array, console, props: {}, said: [], logs: [], sheets: {}, ax: null, CONFIG: { tz: 'Europe/London', planner: { reserveFrac: 0.12, wearPencePerKwh: 3 } }, BATTERY_V: 51.2 };
const P = { getProperty: k => (k in c.props ? c.props[k] : null), setProperty: (k, v) => { c.props[k] = v; }, deleteProperty: k => { delete c.props[k]; } };
const F = (d, f) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(d).replace(/^(\d\d):(\d\d)$/, (x, h, m) => (f === 'HH:mm' ? x : f === 'H' ? String(+h) : String(+m)));
Object.assign(c, { PropertiesService: { getScriptProperties: () => P }, Utilities: { formatDate: (d, z, f) => F(d, f) }, prop_: (k, d) => (k in c.props ? c.props[k] : d), parseJson_: (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } }, msOf_: x => new Date(x).getTime(),
  hourOf_: d => d.getUTCHours() + d.getUTCMinutes() / 60, localDate_: ms => new Date(ms).toISOString().slice(0, 10), log_: (l, m) => c.logs.push(l + ' ' + m), alert_: (a, b) => c.said.push(a + ': ' + b), axleActiveAt_: () => c.ax, lastRows_: () => [],
  sheet_: n => { const s = c.sheets[n] = c.sheets[n] || []; return { getLastRow: () => s.length, appendRow: r => s.push(r) }; } });
vm.createContext(c);
['Planner.gs', 'Safety.gs', 'Helm.gs', 'Control.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/if \(typeof module[^\n]*\n?(  module\.exports[\s\S]*?\n\})?/g, ''), c, { filename: f }));
const H = 3600e3, V = 51.2, at = (d, h) => Date.UTC(2027, 0, d) + h * H, plain = x => JSON.parse(JSON.stringify(x));
const over = { levels: 60, capKwh: 16.2, reserveFrac: 0.12, etaCharge: 0.924, etaDischarge: 0.924, maxChargeKw: 7.5, maxDischargeKw: 7.5, exportLimitKw: 6, exportEnabled: false, importMaxKw: 13.8, terminalAuto: true, tradeMarginP: 2 }, pp = c.plannerParams_(over);
const between = (h, a, b) => (a < b ? h >= a && h < b : h >= a || h < b);
const T = { edf: h => (between(h, 23, 6) ? 6.66 : 35.92), flat: () => 33.05, go: h => (between(h, 0.5, 5.5) ? 9.4 : 34.7), cosy: h => (between(h, 4, 7) || between(h, 13, 16) || between(h, 22, 24) ? 14 : between(h, 16, 19) ? 42 : 28) };
const L = { importMaxKw: 13.8, supplyMaxKw: 18.4, socMinPct: 12, socMaxPct: 100, maxWindowsEach: 6, houseAt: () => 2.5, houseKw: 0.4, carKwAt: ms => (between(new Date(ms).getUTCHours() + new Date(ms).getUTCMinutes() / 60, 23, 6) ? 7.4 : 0), lowPower: true, etaCharge: 0.924, exportMaxKw: 6, chargeA: 157, dischargeA: 157 };
const load = h => (between(h, 6, 9) ? 1.2 : between(h, 16, 22) ? 1.6 : 0.6), pv = (h, k) => (between(h, 8, 16) ? (k === undefined ? 1 : k) * Math.sin((h - 8) / 8 * Math.PI) : 0);
const rowsAt = (t0, tar, o) => { o = o || {}; const n = Math.ceil(t0 / 1800e3 - 1e-9) * 1800e3 > t0 ? Math.floor(t0 / 1800e3) * 1800e3 : t0; return Array.from({ length: 96 }, (_, k) => { const t = n + k * 1800e3, h = new Date(t).getUTCHours() + new Date(t).getUTCMinutes() / 60; return { t, load: load(h) * (typeof o.load === 'function' ? o.load(t) : o.load || 1), pv: pv(h, typeof o.pv === 'function' ? o.pv(t) : o.pv), imp: T[tar](h), exp: 0, car: 0 }; }); };
const planAt = (t, tar, soc, o) => { const s = rowsAt(t, tar, o), pl = c.planRobust(s, soc, over), rows = pl.slots.map((r, i) => ({ t: r.t, a: c.classify(s[i], r, pp), b: r.b, g: r.g, soc: r.soc, load: s[i].load, pv: s[i].pv, imp: s[i].imp, exp: 0, car: 0 })); c.helmHoldRule_(rows, pp); const l = Object.assign({}, L, { nowMs: t, socNowKwh: soc }); return { rows, wins: c.helmCommands_(rows, 16.2, l).send, l }; };
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const want = (t, tar, soc, o, off) => { const x = planAt(t, tar, soc, o); return plain(c.schedWant_(x.wins, x.rows, { offS: off || 0, V, kwhAt: q => q / 100 * 16.2, socKwh: soc, eta: 0.924, lowPower: true, roomKw: () => 7.5 })); };

ok('EDF GoElectric: one slot for the whole cheap night; EDF one price: none', () => {
  const w = want(at(5, 12), 'edf', 6); assert.strictEqual(w.length, 1, JSON.stringify(w)); assert.ok(w[0].e === 360 && w[0].s >= 1380 || w[0].s < 120, JSON.stringify(w)); assert.ok(w[0].soc === 100 && w[0].a >= 29 && w[0].a <= 146); assert.deepStrictEqual(want(at(5, 12), 'flat', 6), []);
});
ok('Octopus Go and a tariff with three cheap spells', () => { const g = want(at(5, 12), 'go', 6); assert.strictEqual(g.length, 1); assert.ok(g[0].s >= 30 && g[0].e <= 330); const q = want(at(5, 12), 'cosy', 6); assert.ok(q.length >= 2 && q.length <= 3, JSON.stringify(q)); q.forEach(x => { const m = (x.s + 5) / 60; assert.ok(T.cosy(m) === 14, 'only in the cheap spells: ' + JSON.stringify(x)); }); });
ok('the inverter\'s clock: a slot never runs outside the cheap hours, however far out it is', () => {
  for (const off of [76, -76, 3600, -3600, 43000]) { const w = [{ s: c.schedMin_(at(5, 23), off, true), e: c.schedMin_(at(6, 6), off, false), a: 50, soc: 100 }]; for (let t = at(5, 12); t < at(6, 12); t += 20e3) { const x = c.schedAt_(w, t, off); if (x) assert.ok(t >= at(5, 23) - 1 && t < at(6, 6) + 1, off + ' ' + new Date(t).toISOString()); } assert.ok(c.schedAt_(w, at(5, 23) + 90e3, off) && c.schedAt_(w, at(6, 6) - 90e3, off)); }
});
ok('changed only when it is worth 5p: same, tiny, better, and every reason to wait', () => {
  const S = (s, e, a, soc) => ({ s, e, a, soc }), x = [S(1382, 360, 59, 100)], d = o => plain(c.schedDecide_(Object.assign({ cur: [], want: x, worthP: 60, changes: 0 }, o)));
  assert.strictEqual(d({}).send, true); assert.ok(/60p/.test(d({}).why)); assert.strictEqual(d({ cur: [S(1380, 361, 56, 99)] }).send, false); assert.ok(/save only 4.9p/.test(d({ worthP: 4.9 }).why)); assert.ok(/save nothing/.test(d({ worthP: -3 }).why)); assert.strictEqual(d({ worthP: 5 }).send, true);
  for (const [o, r] of [[{ cur: null }, /read/], [{ refused: 'over the fuse' }, /breaks a limit/], [{ axle: true }, /Axle/], [{ busy: true }, /cheap hours/], [{ waiting: true }, /last change/], [{ changes: 4 }, /4 times/]]) { const y = d(o); assert.ok(!y.send && r.test(y.why), JSON.stringify(y)); }
});
ok('what a change is worth: a full night against none, and none against a pointless one', () => {
  const r = rowsAt(at(5, 12), 'edf'), w = [{ s: 1380, e: 360, a: 60, soc: 100 }], v = c.schedWorthP_([], w, r, 4, pp, 0, V); assert.ok(v > 100 && v < 500, 'worth ' + v); assert.ok(Math.abs(c.schedWorthP_(w, w, r, 4, pp, 0, V)) < 1e-9); assert.ok(c.schedWorthP_([], [{ s: 720, e: 900, a: 100, soc: 100 }], r, 4, pp, 0, V) < -5, 'charging by day costs money');
});
ok('the message to the gateway, and plain words', () => { assert.strictEqual(c.schedWire_([{ s: 1382, e: 361, a: 59, soc: 100 }], 1800000000000.4), '1800000000000 100 590 23 2 6 1'); assert.strictEqual(c.schedWire_([], 1), '1 none'); assert.strictEqual(c.schedSay_([{ s: 1382, e: 361, a: 59, soc: 100 }], 76, at(5, 12)), 'charge 23:00 to 06:00, up to 100%, at 3 kW'); assert.strictEqual(c.schedSay_([], 0, at(5, 12)), 'no charging from the grid'); assert.strictEqual(c.schedSay_([{ s: 1380, e: 360, a: 1, soc: 100 }], 0, at(5, 12)), 'keep the battery 23:00 to 06:00'); });

// six days end to end: a plan and a review every two hours on a forecast that is wrong, and an inverter that does nothing but follow the slots it was given
function run(tar, o) {
  o = o || {}; Object.assign(c, { props: {}, said: [], logs: [], sheets: {}, ax: null }); const off = o.off || 0, inv = { slots: o.start || [], at: 0 }, z = { cost: 0, changes: {}, socs: [], dayGrid: 0 }; let soc = 6; c.props.CTL_GW = JSON.stringify({ state: o.practice ? 'off' : 'on' });
  for (let t = at(5, 12); t < at(11, 12); t += 1800e3) {
    const k = Math.floor((t - at(5, 0)) / 1800e3), sunOn = x => [0.4, 2, 0.2, 5, 1, 0.5][Math.floor((x - at(5, 0)) / 86400e3) % 6], useOn = x => [1, 1.3, 0.8, 1, 1.2, 0.9][Math.floor((x - at(5, 0)) / 86400e3) % 6], sun = sunOn(t), use = useOn(t); if (o.hand && t === o.hand.t) inv.slots = o.hand.slots;
    c.props.LOCAL_SETTINGS = JSON.stringify({ time: new Date(t - 120e3).toISOString(), s: { clockOffS: off, sched: { charge: inv.slots, sells: 0 }, modeBits: {} } });
    if (k % 4 === 0 && !(o.down && t >= o.down)) { const x = planAt(t, tar, soc, { pv: x => sunOn(x) * (1 + 0.5 * Math.sin(k)), load: x => useOn(x) * (1 + 0.2 * Math.cos(k * 1.7)) }); c.schedReview_(t, x.rows, x.wins, x.l, pp, soc); const q = c.parseJson_(c.props.SCHED_OUT, null); if (q && q.at === t) { inv.slots = plain(q.slots).map(y => ({ s: y.s, e: y.e, a: y.a, soc: y.soc })); const d = c.localDate_(t); z.changes[d] = (z.changes[d] || 0) + 1; } }
    const h = new Date(t).getUTCHours() + new Date(t).getUTCMinutes() / 60, real = { t, load: load(h) * use, pv: pv(h, sun), imp: T[tar](h), exp: 0, car: 0 }, y = c.schedAt_(inv.slots, t + 900e3, off), net = real.load - real.pv;
    const r = c.applySlot(soc, y ? Math.max(Math.min(y.a * V / 1000, Math.max(0, y.soc / 100 * 16.2 - soc) / 0.924 / 0.5), Math.max(0, -net)) : -net, real, pp); soc = r.soc; z.cost += r.costP; if (r.g > 0 && real.imp > 20) z.dayGrid += r.g * 0.5; z.socs.push(soc);
  }
  z.cost -= soc * 8; z.inv = inv; z.n = Object.values(z.changes); return z;
}
ok('six days on EDF: cheap, few changes, nothing refused, and no worse than the best fixed night slot', () => {
  const none = run('edf', { practice: true }), z = run('edf'), fixed = run('edf', { practice: true, start: [{ s: 1380, e: 360, a: 60, soc: 100 }] }), avg = z.n.reduce((a, b) => a + b, 0) / 6;
  assert.strictEqual(c.logs.filter(x => /WARN/.test(x)).length, 0, c.logs.join('\n')); assert.ok(z.cost < none.cost - 500, z.cost + ' v none ' + none.cost); assert.ok(z.cost < fixed.cost + 15, z.cost + ' v fixed ' + fixed.cost); assert.ok(Math.max(...z.n) <= 4 && avg <= 2, 'changes ' + JSON.stringify(z.changes));
  console.log('      ' + Math.round(z.cost) + 'p, a fixed full slot ' + Math.round(fixed.cost) + 'p, no schedule ' + Math.round(none.cost) + 'p; changes a day ' + z.n.join(', '));
});
ok('our side goes down for good: the inverter keeps filling every night', () => { const z = run('edf', { down: at(6, 12) }); for (let d = 7; d <= 11; d++) assert.ok(z.socs[(at(d, 5.5) - at(5, 12)) / 1800e3] > 14, 'full on the ' + d); });
ok('practice: nothing is ever handed over, but the same choices are recorded', () => { const z = run('edf', { practice: true }); assert.ok(!c.props.SCHED_OUT && !z.n.length); assert.ok(c.sheets.Schedule.length > 1 && c.sheets.Schedule.slice(1).every(r => r[4] === 'practice')); assert.deepStrictEqual(c.said, []); });
ok('one price all day: the schedule stays empty, and one left on the inverter is taken off', () => { const z = run('flat'); assert.deepStrictEqual(z.inv.slots, []); assert.strictEqual(z.n.length, 0); const y = run('flat', { start: [{ s: 1380, e: 360, a: 60, soc: 100 }] }); assert.deepStrictEqual(y.inv.slots, []); });
ok('changed by hand: said once, and Helm changes it back only because it is worth it', () => { const z = run('edf', { hand: { t: at(7, 12), slots: [{ s: 720, e: 900, a: 100, soc: 100 }] } }); assert.strictEqual(c.said.filter(x => /changed by something else/.test(x)).length, 1, c.said.join('\n')); assert.ok(z.inv.slots[0].s >= 1380 || z.inv.slots[0].s < 200); });
ok('an inverter clock an hour out makes no difference to the cost', () => { const a = run('edf'), b = run('edf', { off: 3600 }); assert.ok(Math.abs(a.cost - b.cost) < 8, a.cost + ' ' + b.cost); });
ok('a night that didn\'t fill is told; an Axle event holds a change back', () => {
  const st = (t, soc, sl) => { c.props.LOCAL_SETTINGS = JSON.stringify({ time: new Date(t - 60e3).toISOString(), s: { clockOffS: 0, sched: { charge: sl, sells: 0 }, modeBits: {} } }); const x = planAt(t, 'edf', soc); c.schedReview_(t, x.rows, x.wins, x.l, pp, soc); };
  Object.assign(c, { props: { CTL_GW: '{"state":"on"}' }, said: [], ax: null }); const sl = [{ s: 1380, e: 360, a: 60, soc: 100 }]; st(at(6, 6) + 300e3, 5, sl); assert.ok(/didn't fill/.test(c.said[0]), c.said.join()); st(at(6, 6) + 600e3, 5, sl); assert.strictEqual(c.said.length, 1); st(at(7, 6) + 300e3, 15.9, sl); assert.strictEqual(c.said.length, 1);
  Object.assign(c, { props: { CTL_GW: '{"state":"on"}' }, ax: { end: 1 } }); st(at(6, 12), 5, []); assert.ok(!c.props.SCHED_OUT && /Axle/.test(JSON.parse(c.props.SCHED).why)); c.ax = null; st(at(6, 12.5), 5, []); assert.ok(c.props.SCHED_OUT);
});
console.log(n + ' schedule review checks passed');
