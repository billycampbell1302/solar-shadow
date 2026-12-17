// Tests campbell-gateway's local readings (Local.gs): decoding, joining with a code, refusing other keys, live figures choice.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert'), crypto = require('crypto');
const props = {}, logs = [], gh = [];
const ctx = { console, JSON, Math, Date, String, Array, Error, Object, Number, parseInt, isNaN,
  prop_: n => props[n] || '', log_: (l, m) => logs.push(m), parseJson_: (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } },
  msOf_: t => new Date(t).getTime(), localDate_: ms => new Date(ms).toISOString().slice(0, 10), ghWriteJson_: (p, o) => gh.push([p, o]),
  Utilities: { computeDigest: (a, s) => Array.from(crypto.createHash('sha256').update(s).digest()).map(b => b > 127 ? b - 256 : b), DigestAlgorithm: { SHA_256: 1 } },
  PropertiesService: { getScriptProperties: () => ({ setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; }, getProperty: k => props[k] === undefined ? null : props[k] }) },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Local.gs'), 'utf8'), ctx);

// raw registers as mbpoll prints them: 2026-12-17 14:58:07, solar 1234 W, battery 52 %, discharging 800 W (signed firmware), house 650 W, exporting 400 W
const r = { 33022: 26, 33023: 12, 33024: 17, 33025: 14, 33026: 58, 33027: 7, 33035: 52, 33057: 0, 33058: 1234, 33093: 312, 33095: 3,
  33133: 512, 33135: 1, 33139: 52, 33147: 650, 33148: 0, 33149: 65535, 33150: 65536 - 800, 33163: 31, 33167: 47, 33171: 88, 33175: 12, 33179: 99,
  33263: 0, 33264: 400 };
let d = ctx.localDecode_(r);
assert.strictEqual(d.m.socPct, 52); assert.strictEqual(d.m.pvKw, 1.234); assert.strictEqual(d.m.loadKw, 0.65);
assert.strictEqual(d.m.battKw, -0.8, 'discharging is negative, whether the firmware signs it or not');
assert.strictEqual(d.m.gridKw, -0.4, 'meter positive when selling: flipped to the app\'s + buying');
assert.strictEqual(d.m.pvTodayKwh, 5.2); assert.strictEqual(d.m.importTodayKwh, 8.8); assert.strictEqual(d.m.exportTodayKwh, 1.2); assert.strictEqual(d.m.loadTodayKwh, 9.9);
assert.strictEqual(d.m.chargeTodayKwh, 3.1); assert.strictEqual(d.m.dischargeTodayKwh, 4.7); assert.strictEqual(d.extra.clock, '2026-12-17 14:58:07');
d = ctx.localDecode_(Object.assign({}, r, { 33135: 0, 33149: 0, 33150: 2500, 33263: 65535, 33264: 65536 - 3000 }));
assert.strictEqual(d.m.battKw, 2.5, 'charging is positive'); assert.strictEqual(d.m.gridKw, 3, 'buying is positive');
d = ctx.localDecode_({ 33139: -1 }); assert.strictEqual(d.m.socPct, 65535, 'signed printing read as unsigned'); assert.strictEqual(d.m.pvKw, null, 'missing is null');

// joining: first post waits with a code, the Setup button accepts it, other keys are refused
const key = 'ab'.repeat(24), other = 'cd'.repeat(24), code = crypto.createHash('sha256').update(key).digest('hex').slice(0, 6).toUpperCase();
let res = ctx.gatewayPost_({ gw: 1, k: key, r });
assert(!res.ok && res.code === code, 'waits for approval and shows its code'); assert(!props.LOCAL_READING, 'nothing stored before approval');
assert(ctx.gatewayConnect_().indexOf(code) >= 0, 'Setup shows the same code');
res = ctx.gatewayPost_({ gw: 1, k: key, r }); assert(res.ok && res.soc === 52, 'accepted after approval');
assert(JSON.parse(props.LOCAL_READING).m.pvKw === 1.234, 'reading stored'); assert(gh.length === 1 && gh[0][0] === 'live/local.json', 'comparison copy written');
ctx.gatewayPost_({ gw: 1, k: key, r }); assert(gh.length === 1, 'comparison copy at most every 10 minutes');
res = ctx.gatewayPost_({ gw: 1, k: other, r }); assert(!res.ok && /Not allowed/.test(res.e), 'another key refused');
res = ctx.gatewayPost_({ gw: 1, k: 'nothex!', r }); assert(!res.ok, 'bad key refused');
res = ctx.gatewayPost_({ gw: 1, k: key, r: {}, err: '33022: timed out' }); assert(!res.ok && /timed out/.test(props.LOCAL_ERR), 'read problems kept');
// button pressed before the gateway posts: the next key in 15 minutes is accepted
delete props.GW_KEY_HASH; delete props.GW_PENDING; assert(/next one/.test(ctx.gatewayConnect_()));
res = ctx.gatewayPost_({ gw: 1, k: other, r }); assert(res.ok, 'accepted inside the window'); assert(ctx.gatewayPost_({ gw: 1, k: key, r }).ok === false, 'old key now refused');

// live figures: gateway only when switched on and fresh; gaps filled from SolisCloud
const now = Date.now(), cloud = { time: new Date(now - 300e3).toISOString(), m: { socPct: 50, pvKw: 1, loadTodayKwh: 7 } };
props.LOCAL_READING = JSON.stringify({ time: new Date(now - 30e3).toISOString(), m: { socPct: 52, pvKw: 1.2, loadTodayKwh: null } });
assert.strictEqual(ctx.liveLast_(now, JSON.parse(JSON.stringify(cloud))).src, 'solis', 'off by default');
props.LOCAL_LIVE = 'true'; let L = ctx.liveLast_(now, JSON.parse(JSON.stringify(cloud)));
assert(L.src === 'gateway' && L.m.socPct === 52 && L.m.loadTodayKwh === 7, 'gateway used, its gaps filled from SolisCloud');
assert.strictEqual(ctx.liveLast_(now + 200e3, JSON.parse(JSON.stringify(cloud))).src, 'solis', 'stale gateway reading not used');
assert(/Gateway/.test(ctx.gatewayStatus_()));
console.log('local tests passed');
