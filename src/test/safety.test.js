// The fuse checks with real house use and the car always counted (Safety.gs), and the separate checker's report in the app (Checker.gs). Run with: node src/test/safety.test.js
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const c = { Math, Date, JSON, Object, Array, Number, String, isNaN, isFinite, Infinity, console, props: {}, CONFIG: { tz: 'Europe/London', planner: { reserveFrac: 0.12, wearPencePerKwh: 3 } }, BATTERY_V: 51.2 };
Object.assign(c, { PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in c.props ? c.props[k] : null), setProperty: (k, v) => { c.props[k] = v; } }) }, prop_: (k, d) => (k in c.props ? c.props[k] : d), parseJson_: (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } },
  hourOf_: d => d.getUTCHours() + d.getUTCMinutes() / 60, localDate_: ms => new Date(ms).toISOString().slice(0, 10), log_: () => {}, lastRows_: () => c.packs || [], carCheapFn_: () => ms => { const h = new Date(ms).getUTCHours() + new Date(ms).getUTCMinutes() / 60; return h >= 0.5 && h < 5.5; } });
vm.createContext(c);
['Planner.gs', 'Safety.gs', 'Helm.gs', 'Checker.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/if \(typeof module[^\n]*\n?(  module\.exports[\s\S]*?\n\})?/g, ''), c, { filename: f }));
const T = Date.UTC(2026, 11, 28, 0, 30), H = 3600e3, night = [{ kind: 'charge', from: T, to: T + 5 * H, kw: 7.5, amps: 146, socToPct: 100 }];
const base = { chargeA: 157, dischargeA: 157, exportMaxKw: 6, importMaxKw: 13.8, supplyMaxKw: 18.4, socMinPct: 11, socMaxPct: 100, maxWindowsEach: 6, houseKw: 0.4, carKwAt: () => 7.4 };
const refused = L => c.helmCheckCommands_(night, Object.assign({}, base, L)).filter(x => x.level === 'refuse').map(x => x.what);
{ // the most the house is likely to use
  const day = (v, at) => Array.from({ length: 48 }, (_, k) => (k === at ? v : 0.6));
  assert.strictEqual(c.houseHigh_([day(1)]), null, 'too few days');
  const h = c.houseHigh_([day(5, 6), day(2.4, 6), day(2.3, 6), day(1, 0), day(1, 0), day(1, 0), day(1, 0), day(1, 0)]);
  assert.strictEqual(h[6], 2.4, 'one freak night is left out'); assert.strictEqual(h[5], 2.4, 'the half hour either side counts'); assert.strictEqual(h[20], 0.6); assert.strictEqual(h.length, 48);
}
{ // the fuse: battery + a busy house + the car, whatever the old "car gives way" setting says
  assert.strictEqual(refused({ houseAt: () => 3 }).length, 0, '7.5 + 3 + 7.4 = 17.9 kW is under 18.4');
  const over = refused({ houseAt: t => (t === T + 2 * H ? 3.8 : 0.6), carYields: true });
  assert.ok(over.length === 1 && /18\.7 kW, over the 80 A main fuse/.test(over[0]), 'one busy half hour in the middle is enough: ' + over); assert.ok(/car 7\.4/.test(over[0]));
  assert.ok(refused({ houseAt: () => 6.5, carKwAt: null }).some(x => /60 A import limit/.test(x)), 'battery + house over the inverter\'s own limit');
  assert.strictEqual(refused({ carKwAt: () => 0 }).length, 0, 'no car, no figures for the house: the least it uses, as before');
}
{ // the charge slot is made to fit, so it isn't refused
  const rows = Array.from({ length: 10 }, (_, i) => ({ t: T + i * H / 2, a: 'GRID_CHARGE', b: 7.5, soc: 3 + i * 1.2, load: 0.5, pv: 0, imp: 9.4, exp: 15 })), L = Object.assign({}, base, { nowMs: T, houseAt: () => 4.2, raw: true });
  const s = c.helmCommands_(rows, 16.2, L).send, w = s[0]; assert.ok(w.capped && w.kw <= 18.4 - 4.2 - 7.4 + 1e-9 && w.kw > 6.5, JSON.stringify(w));
  assert.strictEqual(c.helmCheckCommands_(s, L).filter(x => x.level === 'refuse').length, 0);
}
{ // the car: full power in every cheap half hour, and for an hour while it charges by day
  const f = c.carFuseFn_(t => t < T + H, false, T, false); assert.strictEqual(f(T), 7.4); assert.strictEqual(f(T + 2 * H), 0);
  const g = c.carFuseFn_(() => false, true, T, false); assert.strictEqual(g(T + H / 2), 7.4); assert.strictEqual(g(T + 2 * H), 0); assert.strictEqual(c.carFuseFn_(() => true, true, T, true)(T), 0, 'already in the house\'s use');
}
{ // all the limits together
  c.props = { ZAPPI_KEY: 'x', ZAPPI_STATUS: JSON.stringify({ t: T, chargeW: 0 }) }; const po = { importMaxKw: 13.8, supplyMaxKw: 18.4, exportLimitKw: 6, reserveFrac: 0.11 };
  let L = c.helmLimits_(po, T, [{ t: T, load: 3.6 }], 5); assert.strictEqual(L.houseAt(T), 3.6, 'the plan\'s own figure when it is higher'); assert.strictEqual(L.houseAt(T + H), 3, 'no history yet: 3 kW'); assert.strictEqual(L.carKwAt(T), 7.4); assert.strictEqual(L.carKwAt(T + 12 * H), 0); assert.strictEqual(L.socNowKwh, 5);
  c.packs = Array.from({ length: 9 }, (_, i) => ['', '', JSON.stringify({ date: '2026-12-' + (15 + i), fullDay: true, loadKw: Array(48).fill(1 + i / 10) })]); c.props = {};
  L = c.helmLimits_(po, T, []); assert.strictEqual(L.houseAt(T), 1.7, 'second highest of the last days'); assert.strictEqual(L.carKwAt, undefined, 'no charger'); assert.ok(c.props.HOUSE_HIGH);
}
{ // the checker's report
  const now = Date.UTC(2026, 11, 28, 12), J = { made: now - 5 * H, days: 10, matched: 80, bad: [], bills: { '2026-12-22': { bill: 700, dad: 300 }, '2026-12-23': { bill: 400, dad: null } } };
  c.helmDay_ = d => d.slice(8) + ' Dec'; const R = (d, b, p, src) => ({ date: d, src: src || 'meter', actual_bill_p: b, dad_p: p });
  let x = c.checkerItem_(J, [R('2026-12-22', 705, 296), R('2026-12-23', 398, 100)], now); assert.ok(x.ok && /^83 figures/.test(x.detail), x.detail);
  x = c.checkerItem_(J, [R('2026-12-22', 705, 350)], now); assert.ok(!x.ok && /Dad's cost: the app shows £3\.50, worked out separately it is £3\.00/.test(x.detail), x.detail);
  assert.ok(c.checkerItem_(J, [R('2026-12-22', 900, 500, 'inverter')], now).ok, 'a day still on the inverter\'s count isn\'t compared');
  x = c.checkerItem_(Object.assign({}, J, { bad: [{ date: '2026-12-23', k: 'sold', say: 'Sold: A' }] }), [], now); assert.ok(!x.ok && /23 Dec: Sold: A/.test(x.detail));
  assert.ok(!c.checkerItem_(null, [], now).ok); assert.ok(/last ran 3 days ago/.test(c.checkerItem_(Object.assign({}, J, { made: now - 72 * H }), [], now).detail));
}
console.log('Fuse checks and the separate checker\'s report ok');
