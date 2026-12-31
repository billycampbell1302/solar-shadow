// Tests 18 Dec 2026 additions: phone notifications (Web Push encryption and VAPID, what to notify), Helm against Solis AI, minute charts,
// and the gateway's plug reads (names, watts, the plugs' login hash).
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert'), crypto = require('crypto');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a === undefined ? a : JSON.parse(JSON.stringify(a)), b, m); n++; };   // JSON: the app runs in its own realm

// ---- Web Push: decrypt what the server sends, as the phone would (RFC 8291), and check the VAPID token's signature (RFC 8292)
process.env.CS_DATA = fs.mkdtempSync('/tmp/cs-push-');
const host = require('../server/host.js');
const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
const auth = crypto.randomBytes(16), keys = { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') };
const msg = JSON.stringify({ title: 'Battery empty', body: 'Down to 11%' });
const body = host.pushEncrypt(keys, msg);
const salt = body.subarray(0, 16), rs = body.readUInt32BE(16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
eq([rs, idlen], [4096, 65], 'record size and key length in the header');
const shared = ua.computeSecret(asPub), hk = (ikm, s, info, l) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, l));
const ikm = hk(shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPub]), 32);
const cek = hk(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hk(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
eq(plain[plain.length - 1], 2, 'last-record delimiter'); eq(plain.subarray(0, plain.length - 1).toString(), msg, 'the phone reads the message back');
const vk = crypto.createECDH('prime256v1'); vk.generateKeys(); const k = { pub: vk.getPublicKey().toString('base64url'), priv: vk.getPrivateKey().toString('base64url') };
const jwt = host.vapidJwt('https://web.push.apple.com', k).split('.');
const pubKey = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: vk.getPublicKey().subarray(1, 33).toString('base64url'), y: vk.getPublicKey().subarray(33).toString('base64url') }, format: 'jwk' });
ok(crypto.verify('sha256', Buffer.from(jwt[0] + '.' + jwt[1]), { key: pubKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(jwt[2], 'base64url')), 'VAPID signature checks out');
const claims = JSON.parse(Buffer.from(jwt[1], 'base64url')); eq(claims.aud, 'https://web.push.apple.com'); ok(claims.exp > Date.now() / 1000 && /^https:/.test(claims.sub), 'expiry and contact');
ok(!host.watchBlocks('POST', 'https://web.push.apple.com/QGx'), 'notifications pass in watch mode'); ok(host.watchBlocks('POST', 'https://openapi.tuyaeu.com/v1.0/devices/x/commands'), 'commands still held');

// ---- the app side (Push.gs, Helm's comparison, minute pack, plug reads)
const props = {};
const ctx = { console, JSON, Math, Date, String, Array, Error, Object, Number, isFinite,
  parseJson_: (s, dflt) => { try { return s ? JSON.parse(s) : dflt; } catch (e) { return dflt; } }, msOf_: t => new Date(t).getTime(),
  prop_: (k, dflt) => props[k] || dflt, CONFIG: { tz: 'Europe/London' },
  Utilities: { formatDate: (d, tz, f) => d.toISOString().slice(11, 16), Charset: { UTF_8: 'UTF-8' }, DigestAlgorithm: { SHA_1: 'sha1', SHA_256: 'sha256' },
    computeDigest: (a, v) => Array.from(crypto.createHash(a).update(Array.isArray(v) ? Buffer.from(v.map(b => b & 255)) : Buffer.from(String(v), 'utf8')).digest()).map(b => b > 127 ? b - 256 : b) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] === undefined ? null : props[k], setProperty: (k, v) => { props[k] = v; } }) } };
vm.createContext(ctx);
for (const f of ['Push.gs', 'Helm.gs', 'Local.gs']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx);

// what to notify
let st = null, r;
const base = { gwAgeMin: 0.2, loggerDownMin: 0, socPct: 60, reservePct: 11, rateP: 34.7, date: '2026-12-18', hhmm: '18:40', carState: null };
r = ctx.notifyDecide_(st, base); eq(r.msgs.length, 0, 'all well: nothing'); st = r.state;
{ // 24 Dec 2026: faults, weak panels and the month
  const at = (st, o) => ctx.notifyDecide_(st, Object.assign({}, base, { nowMs: 1 }, o)), F = { code: '2012', text: 'Lost contact with the battery' };
  let q = at(null, { fault: F }); eq(q.msgs.length, 0, 'waits for the next check'); q = at(q.state, { fault: F }); eq(q.msgs.map(m => m.tag), ['fault']); q = at(q.state, { fault: F }); eq(q.msgs.length, 0, 'told once'); q = at(q.state, { fault: null }); eq(q.msgs[0].title, 'Inverter fault cleared');
  q = at(null, { fault: F }); q = at(q.state, { fault: null }); eq(q.msgs.length, 0, 'a blip says nothing'); q = at(null, { fault: F }); q = at(q.state, { fault: F, gwAgeMin: 9 }); eq(q.msgs.length, 0, 'an old reading is not a new fault');
  const W = p => ({ panels: { roofs: { east: { pct: 110, low: false }, west: { pct: p, low: p < 85 } } } }); q = at(null, W(60)); eq(/west/.test(q.msgs[0].title), true); q = at(q.state, W(70)); eq(q.msgs.length, 0); q = at(q.state, W(88)); eq(q.msgs.length, 0, 'not flapping'); q = at(q.state, W(95)); eq(/back to normal/.test(q.msgs[0].title), true);
  q = at(null, { panels: { roofs: { east: null, west: { pct: 3, low: true, stopped: true } } } }); eq(q.msgs[0].title, 'The west panels have almost stopped');
  q = at(null, { monthYm: '2026-12', monthText: 'x' }); eq(q.msgs[0].tag, 'month'); q = at(q.state, { monthYm: '2026-12', monthText: 'x' }); eq(q.msgs.length, 0);
}
{ // 23 Dec 2026: live readings carry on but the full minute records have stopped
  const t1 = 1766500000000, at = (st, min, rec) => ctx.notifyDecide_(st, Object.assign({}, base, { nowMs: t1 + min * 60e3, recAgeMin: rec, recHm: '21:22' }));
  let q = at(null, 0, 1); eq(q.msgs.length, 0, 'records arriving'); q = at(q.state, 5, 1); eq(q.msgs.length, 0);
  q = at(q.state, 10, 6); q = at(q.state, 30, 26); eq(q.msgs.length, 0, 'not moved for 25 minutes: not yet'); q = at(q.state, 35, 31);
  eq(q.msgs.map(m => m.title), ['Gateway records have stopped'], 'told once the newest record has not moved for 30 minutes'); eq(/21:22/.test(q.msgs[0].body), true);
  q = at(q.state, 60, 56); eq(q.msgs.length, 0, 'told once'); q = at(q.state, 90, 1); eq(q.msgs.map(m => m.title), ['Gateway records are back']);
  let c = at(null, 0, 600); for (let m = 5; m <= 60; m += 5) { c = at(c.state, m, 600 - m * 9); eq(c.msgs.length, 0, 'a queue still catching up is not a fault'); }
}
r = ctx.notifyDecide_(st, Object.assign({}, base, { gwAgeMin: 16 })); eq(r.msgs.map(m => m.tag), ['gateway'], 'gateway quiet for 15 min'); st = r.state;
r = ctx.notifyDecide_(st, Object.assign({}, base, { gwAgeMin: 40 })); eq(r.msgs.length, 0, 'told once, not every 5 minutes'); st = r.state;
r = ctx.notifyDecide_(st, base); eq(r.msgs[0].title, 'Gateway is back'); st = r.state;
r = ctx.notifyDecide_(st, Object.assign({}, base, { loggerDownMin: 20 })); eq(r.msgs.map(m => m.tag), ['logger']); st = r.state;
// 23 Dec 2026: the back message waits for the minutes the gateway queued while quiet, then says why it went quiet
{
  let s2 = null, q; const t0 = Date.parse('2026-12-23T10:00:00Z');
  q = ctx.notifyDecide_(s2, Object.assign({}, base, { gwAgeMin: 20, nowMs: t0 })); s2 = q.state; eq(q.msgs[0].title, 'Gateway has gone quiet');
  const cause = (from, to) => ctx.gwGapCause_([[0, '', 5], [0, '', 5], [0, '', 5], [0, null, null], [0, null, null]], (to - from) / 60e3);
  q = ctx.notifyDecide_(s2, Object.assign({}, base, { gwAgeMin: 0.5, recAgeMin: 30, nowMs: t0 + 60 * 60e3, gapCause: cause })); s2 = q.state; eq(q.msgs.length, 0, 'back, but its queued minutes are still arriving: wait');
  q = ctx.notifyDecide_(s2, Object.assign({}, base, { gwAgeMin: 0.5, recAgeMin: 1, nowMs: t0 + 62 * 60e3, gapCause: cause })); s2 = q.state;
  eq(q.msgs[0].title, 'Gateway is back'); assert(/broadband was down for about 3 min/.test(q.msgs[0].body) && /Wi-Fi \(the Deco\)/.test(q.msgs[0].body) && /no power/.test(q.msgs[0].body), q.msgs[0].body);
  eq(s2.gwDown, false);
  q = ctx.notifyDecide_(null, Object.assign({}, base, { gwAgeMin: 20, nowMs: t0 })); s2 = q.state;
  q = ctx.notifyDecide_(s2, Object.assign({}, base, { gwAgeMin: 0.5, recAgeMin: 30, nowMs: t0 + 30 * 60e3 })); s2 = q.state;
  q = ctx.notifyDecide_(s2, Object.assign({}, base, { gwAgeMin: 0.5, recAgeMin: 25, nowMs: t0 + 41 * 60e3 })); eq(q.msgs[0].title, 'Gateway is back', 'never waits more than 10 minutes');
  eq(ctx.gwGapCause_([], 3), '', 'a short gap with nothing to say');
}
r = ctx.notifyDecide_(st, Object.assign({}, base, { loggerDownMin: 0 })); eq(r.msgs.map(m => m.tag), ['logger']); st = r.state;
r = ctx.notifyDecide_(st, Object.assign({}, base, { socPct: 12 })); eq(r.msgs.map(m => m.tag), ['battery'], 'battery at its reserve at the day rate'); ok(/34\.7p/.test(r.msgs[0].body)); st = r.state;
r = ctx.notifyDecide_(st, Object.assign({}, base, { socPct: 11, hhmm: '19:10' })); eq(r.msgs.length, 0, 'once a day'); st = r.state;
r = ctx.notifyDecide_(null, Object.assign({}, base, { socPct: 11, rateP: 7 })); eq(r.msgs.length, 0, 'not on the cheap rate');
r = ctx.notifyDecide_(null, Object.assign({}, base, { carState: 'charging', carT: 1 })); eq(r.msgs.length, 0); st = r.state;
r = ctx.notifyDecide_(st, Object.assign({}, base, { carState: 'complete', carT: 2 })); eq(r.msgs.map(m => m.tag), ['car'], 'car finished'); st = r.state;
r = ctx.notifyDecide_(st, Object.assign({}, base, { carState: 'complete', carT: 3 })); eq(r.msgs.length, 0, 'told once');
r = ctx.notifyDecide_(null, Object.assign({}, base, { gwAgeMin: 30, loggerDownMin: 30 })); eq(r.msgs.map(m => m.tag), ['gateway'], 'no logger news while the gateway itself is quiet');
// who gets what, and the appliances / Axle
eq(ctx.notifyDecide_(null, Object.assign({}, base, { gwAgeMin: 20 })).msgs[0].to, 'billy', 'gateway news: Billy only');
eq(ctx.notifyDecide_(null, Object.assign({}, base, { socPct: 11 })).msgs[0].to, 'all', 'battery: everyone');
st = ctx.notifyDecide_(null, Object.assign({}, base, { washer: { running: true } })).state;
r = ctx.notifyDecide_(st, Object.assign({}, base, { washer: { running: false } })); eq(r.msgs.map(m => m.tag + ':' + m.to), ['washer:all'], 'washer finished');
r = ctx.notifyDecide_(r.state, Object.assign({}, base, { washer: { running: false } })); eq(r.msgs.length, 0, 'told once');
const T = 1797600000000; let ds = null, got = [];
const dishAt = (min, w) => { const q = ctx.notifyDecide_(ds, Object.assign({}, base, { nowMs: T + min * 60e3, dishW: w })); ds = q.state; got = got.concat(q.msgs.map(m => m.tag)); };
dishAt(0, 2); dishAt(5, 1800); dishAt(30, 120); dishAt(60, 1900); dishAt(70, 3); dishAt(75, 2); eq(got, [], 'not yet: under 5 W for only 5 minutes');
dishAt(80, 2); eq(got, ['dish'], 'dishwasher finished after 10 quiet minutes'); dishAt(85, 2); eq(got, ['dish'], 'once');
ds = null; got = []; dishAt(0, 300); dishAt(5, 2); dishAt(16, 2); eq(got, [], 'a 5-minute blip is not a run');
const ax = [{ start: T, kind: 'export', when: 'Sat 19 Dec 17:00–19:00' }];
r = ctx.notifyDecide_(null, Object.assign({}, base, { axle: ax })); eq(r.msgs.map(m => m.tag), ['axle']); ok(/Sat 19 Dec 17:00–19:00: Axle will run Dad's battery to sell/.test(r.msgs[0].body));
r = ctx.notifyDecide_(r.state, Object.assign({}, base, { axle: ax })); eq(r.msgs.length, 0, 'each event once');
eq(ctx.carPaidNotify_(939, 12.4, ['2026-12-18']), 0, 'no ServerPush here: nothing sent, no error');
eq(typeof ctx.notify_('a', 'b'), 'number', 'no ServerPush (Apps Script): quietly nothing'); eq(ctx.notify_('a', 'b'), 0);

// Helm against Solis AI
const t0 = Date.UTC(2026, 11, 18, 12, 0);
const rows = [[t0, 60, 'self-use', 0, 'self-use', 'selfUse', 11, 0, 0.1], [t0 + 3e5, 60, 'charge', 3, 'charge', 'selfUse', 11, 0.05, 3.2], [t0 + 6e5, 61, 'charge', 3, 'charge', 'selfUse', 11, 0.0, 3.1], [t0 + 9e5, 61, 'charge', 3, 'charge', 'selfUse', 11, 2.9, 3.1]];
const hv = ctx.helmVsInverter_(rows, { at: t0 + 9e5 });
ok(/4 checks today: the same 50%/.test(hv.intro), hv.intro); eq(hv.items.length, 1, 'the two differences in a row are one stretch'); ok(/12:05–12:10/.test(hv.items[0].head) && /Helm: battery charging\. Solis AI: battery idle/.test(hv.items[0].text), JSON.stringify(hv.items[0]));
eq(ctx.helmVsInverter_([], null), null);

// minute pack
const mp = ctx.localMinutesPack_([[new Date(t0 + 61e3), 55, 1.2, '', 0.4, -0.8, 0, 0, 0, 0, 0, 0, 0], [new Date(t0 + 120e3), 55, '', '', 0.5, '', '', 0]], t0, 1440);
eq([mp.pv[1], mp.load[1], mp.grid[1], mp.soc[1], mp.pv[2], mp.load[2], mp.pv[0], mp.have], [1.2, 0.4, -0.8, 55, null, 0.5, null, 2]);
eq(ctx.localMinutesPack_([], t0, 1500).pv.length, 1500, 'a 25-hour day');

// plug reads
props.PLUG_IPS = 'Summerhouse Heater=192.168.68.57, Billy Summerhouse Plugs=192.168.68.65,Dish Washer = 192.168.68.75, bad entry';
eq(ctx.localPlugIps_(), { '192.168.68.57': 'Summerhouse Heater', '192.168.68.65': 'Billy Summerhouse Plugs', '192.168.68.75': 'Dish Washer' });
const pl = ctx.localPlugs_({ '192.168.68.57': { on: true, mw: 1850123, wh: 4300 }, '192.168.68.75': { e: 'login not accepted' } }, ctx.localPlugIps_());
eq(pl[0], { name: 'Summerhouse Heater', ip: '192.168.68.57', on: true, w: 1850.1, wh: 4300, e: null }); eq(pl[1].e, 'login not accepted');
eq(ctx.localTapoHash_(), null, 'no login: no hash');
props.TAPO_LOCAL_EMAIL = ' dad@example.com '; props.TAPO_LOCAL_PASSWORD = 'secret pw';
eq(ctx.localTapoHash_(), crypto.createHash('sha256').update(Buffer.concat([crypto.createHash('sha1').update('dad@example.com').digest(), crypto.createHash('sha1').update('secret pw').digest()])).digest('hex'), 'KLAP v2 login hash');
// each phone's own choice, else the default for its side
eq([ctx.notifyWants_({ role: 'dad', prefs: {} }, 'paid'), ctx.notifyWants_({ role: 'billy', prefs: {} }, 'paid'), ctx.notifyWants_({ role: 'dad', prefs: {} }, 'gateway'), ctx.notifyWants_({ role: 'billy', prefs: {} }, 'gateway')], [true, false, false, true], 'defaults');
eq([ctx.notifyWants_({ role: 'billy', prefs: { paid: true, dish: false } }, 'paid'), ctx.notifyWants_({ role: 'billy', prefs: { dish: false } }, 'dish'), ctx.notifyWants_({ role: 'dad', prefs: { dish: false } }, 'test')], [true, false, true], 'choices win; tests always arrive');
eq(ctx.NOTIFY_TYPES_.length, 12);
console.log('push tests: ' + n + ' checks passed');

// ---- 21 Dec 2026: what the inverter is doing, and Helm on the same terms
eq([ctx.invState_(0, 0.5, 7.9, 7.4, 40), ctx.invState_(4, 0.5, 0, 3.5, 40), ctx.invState_(0, 0.6, 0, -0.6, 40), ctx.invState_(0, 0.4, -5.6, -6, 60),
  ctx.invState_(3, 0.5, -2.5, 0, 100), ctx.invState_(0, 0.6, 0.6, 0, 80), ctx.invState_(0, 0.6, 0.6, 0, 12), ctx.invState_(5, 0.5, -4.5, -0.1, 100)],
  ['grid_charge', 'solar_charge', 'battery_house', 'sell', 'idle', 'hold', 'empty', 'idle'], 'states');
eq(ctx.invState_(4, 0.5, -3.5, -0.3, 50), 'battery_house', 'solar exporting while the battery tops up the house is not selling');
eq(ctx.invState_(0, 0.5, null, 1, 50), null, 'no grid reading: no state');
{
  const t0 = Date.UTC(2026, 11, 21, 0, 0), mins = [], helm = [];
  for (let m = 0; m < 30; m++) mins.push([new Date(t0 + m * 60e3), 50, 0, 0, 0.5, m < 15 ? 7.9 : 0.5, m < 15 ? 7.4 : 0]);   // charging 00:00-00:15, then holding
  helm.push([new Date(t0 + 60e3), 50, 'GRID_CHARGE', 7.4], [new Date(t0 + 16 * 60e3), 50, 'SELF_USE', -0.5], [new Date(t0 + 21 * 60e3), 50, 'SELF_USE', -0.5]);
  const d = ctx.invDayPack_(t0, 288, mins, helm, [{ t: t0 + 15 * 60e3, what: 'Solis AI ended its battery command' }, { t: t0 - 60e3, what: 'yesterday' }], 12);
  eq([d.cells[0].a, d.cells[0].h, d.cells[3].a, d.cells[3].h, d.cells[4].a, d.cells[4].h, d.cells[1].h, d.cells[2].h], ['grid_charge', 'grid_charge', 'hold', 'battery_house', 'hold', 'battery_house', 'grid_charge', null], 'a gap of one cell (the half-hourly plan\'s minutes) carries Helm\'s state over; two do not');
  eq([d.n, d.agreePct], [5, 40], 'only cells with both are compared');
  // 23 Dec 2026: Helm's band follows its slot on the inverter: a sell slot is selling for its whole length
  const h2 = [[new Date(t0 + 60e3), 50, 'EXPORT', -1, 'export 1.2 kW'], [new Date(t0 + 6 * 60e3), 50, 'DISCHARGE', -1, 'export 1.2 kW'], [new Date(t0 + 11 * 60e3), 50, 'GRID_CHARGE', 0, 'charge 7.4 kW'], [new Date(t0 + 16 * 60e3), 12.5, 'DISCHARGE', -0.5, 'self-use']];
  const d2 = ctx.invDayPack_(t0, 288, mins, h2, [], 12);
  eq([d2.cells[0].h, d2.cells[1].h, d2.cells[2].h, d2.cells[3].h], ['sell', 'sell', 'hold', 'battery_house'], 'sell slot, full charge slot holds, self-use'); eq(d.diffs.length, 1); eq([d.diffs[0].from, d.diffs[0].to], [t0 + 15 * 60e3, t0 + 30 * 60e3]);
  eq(d.changes.map(x => x.what), ['Solis AI ended its battery command'], 'only the day\'s commands');
}
{ // Solis AI's commands from SolisCloud's settings record (real rows from 21 Dec 2026)
  const T = m => new Date(Date.UTC(2026, 11, 21, 0, 0) + m * 60e3);
  const rows = [[T(41), 'batteryCDSet', 1, 0], [T(41), 'batteryCDISet', 141.3, 83.7], [T(41), 'batteryCMaxiSet', 135, 144.4], [T(51), 'batteryCDISet', 83.7, 83.3],
    [T(162), 'batteryCDISet', 86.4, 42], [T(332), 'batteryCDEnableSet', 1, 0], [T(332), 'batteryCDISet', 149.8, 0], [T(343), 'batteryCDEnableSet', 0, 1], [T(343), 'batteryCDSet', 0, 1],
    [T(343), 'batteryCDISet', 0, 157], [T(353), 'batteryCMaxiSet', 128.7, 157], [T(360), 'batteryCMaxiSet', 157, 154]];
  const c = ctx.invCommandsFrom_(rows, 51.2);
  eq(c.map(x => x.what), ['Solis AI switched to charge at 84 A of battery current (about 4.3 kW, about 19 A from the mains)', 'Solis AI set the battery to 42 A of battery current (about 2.2 kW, about 9 A from the mains)', 'Solis AI ended its battery command',
    'Solis AI started a sell/discharge command at 157 A of battery current (about 8 kW, about 35 A from the mains)', 'most battery charge current 129 → 157 A'], 'commands in words (battery amps, kW and mains amps); small drifts left out');
  eq(c[0].t, T(41).getTime());
}

// ---- 21 Dec 2026: a POST that is redirected (Apps Script's /exec → googleusercontent.com) is followed with GET, as UrlFetchApp does. With
// -X POST the server re-POSTed the redirect and every relayed email failed.
{
  const { spawn } = require('child_process');
  const srv = spawn(process.execPath, ['-e', `require('http').createServer((q, s) => { let b = ''; q.on('data', d => b += d); q.on('end', () => {
    if (q.url === '/exec') { s.writeHead(302, { Location: '/echo' }); return s.end(); }
    s.writeHead(200, { 'Content-Type': 'application/json' }); s.end(JSON.stringify({ method: q.method, url: q.url, body: b })); }); }).listen(0, '127.0.0.1', function () { console.log(this.address().port); });`]);
  let port = null; srv.stdout.on('data', d => { port = parseInt(String(d), 10); });
  const wait = () => new Promise(r => { const t = setInterval(() => { if (port) { clearInterval(t); r(); } }, 20); });
  module.exports.redirect = wait().then(() => {
    host.meta('mode', 'live');
    const r = host.fetchReq({ url: 'http://127.0.0.1:' + port + '/exec', method: 'POST', follow: true, headers: { 'Content-Type': 'text/plain' }, bodyB64: Buffer.from('{"srv":"mail"}').toString('base64') }, 't');
    eq(JSON.parse(r.text).method, 'GET', 'a redirected POST is followed with GET'); eq(r.code, 200);
    const r2 = host.fetchReq({ url: 'http://127.0.0.1:' + port + '/echo', method: 'POST', follow: true, headers: {}, bodyB64: Buffer.from('abc').toString('base64') }, 't');
    eq([JSON.parse(r2.text).method, JSON.parse(r2.text).body], ['POST', 'abc'], 'a plain POST still posts its body');
    const r3 = host.fetchReq({ url: 'http://127.0.0.1:' + port + '/echo', method: 'PUT', follow: false, headers: {}, bodyB64: Buffer.from('x').toString('base64') }, 't');
    eq(JSON.parse(r3.text).method, 'PUT', 'other methods are kept');
    srv.kill(); console.log('push tests (redirects): ' + n + ' checks passed');
  });
}

// ---- 31 Dec 2026 (Billy: "make sure it never sends two notifications to dad or me when it's pressed twice"): pressed twice, one message
{
  const pr = {}, sent = [], tabs = {}; let clock = Date.UTC(2026, 11, 31, 7, 11); class D extends Date { constructor(...a) { if (a.length) super(...a); else super(clock); } }
  const sheet = name => { const R = tabs[name] = tabs[name] || [['h']]; return { getLastRow: () => R.length, appendRow: r => R.push(r), deleteRow: i => R.splice(i - 1, 1), deleteRows: (i, k) => R.splice(i - 1, k),
    getRange: (a, b, n = 1, m = 1) => ({ getValues: () => R.slice(a - 1, a - 1 + n).map(r => Array.from({ length: m }, (_, j) => r[b - 1 + j] === undefined ? '' : r[b - 1 + j])), getValue: () => R[a - 1][b - 1], setNumberFormat() {}, setValues: v => v.forEach((r, k) => { R[a - 1 + k] = r.slice(); }) }) }; };
  const c = { console, JSON, Math, Date: D, String, Array, Error, Object, Number, isFinite, RegExp, parseJson_: (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } }, prop_: k => pr[k] || '', log_() {}, sheet_: sheet, requireOwner_() {}, requireView_() {}, isOwner_: () => true, getCars: () => ({}),
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, ServerPush: { publicKey: () => 'k', send: (s, m) => { sent.push([s.endpoint, m.tag, m.body]); return { ok: true }; } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => pr[k] === undefined ? null : pr[k], setProperty: (k, v) => { pr[k] = v; } }) } };
  vm.createContext(c); for (const f of ['Zappi.gs', 'Push.gs']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), c);
  const use = { '2026-12-25': 30.6, '2026-12-31': 31.3 }; c.zappiDateKey_ = v => String(v);
  c.zappiWeek_ = () => { const m = c.zappiPaidMap_(); return { ledger: Object.keys(use).map(d => { const pd = m[d] ? m[d].kwh : 0, k = Math.max(0, Math.round((use[d] - pd) * 10) / 10); return { date: d, paidKwh: pd, owedKwh: k, owedP: Math.round(k * 9.4) }; }) }; };
  const dad = 'https://web.push.apple.com/dad', me = 'https://web.push.apple.com/me'; sheet('PushSubs').appendRow([1, dad, 'a', 'b', 'iPhone', 'dad', '']); sheet('PushSubs').appendRow([1, me, 'a', 'b', 'iPhone', 'billy', '{"paid":true}']);
  const count = () => { const n = sent.length; sent.length = 0; return n; };
  c.zappiMarkPaid('all'); eq(sent.map(x => x[0]), [dad, me], 'one each'); ok(/2 days/.test(sent[0][2]), sent[0][2]); count(); c.zappiMarkPaid('all'); eq(count(), 0, 'pressed again: nothing');
  clock += 3600e3; c.zappiUnpay('2026-12-25'); c.zappiMarkPaid(['2026-12-25']); eq(count(), 0, 'paid, undone and paid again an hour later: not told twice'); eq(tabs.ZappiPaid.length, 3, 'but the payment is saved');
  use['2026-12-31'] = 38; c.zappiMarkPaid(['2026-12-31']); eq(count(), 2, 'more charging that day, paid for: that is a new payment'); use['2027-01-02'] = 30.6; use['2027-01-03'] = 30.6;
  c.zappiMarkPaid(['2027-01-02']); c.zappiMarkPaid(['2027-01-03']); eq(count(), 4, 'two days with the same amount are two payments');
  c.pushTest(''); const n1 = count(); eq(c.pushTest('').sent, 1, 'a test pressed twice still says it was sent'); eq([n1, count()], [1, 0], 'and arrives once'); clock += 21e3; c.pushTest(''); eq(count(), 1, 'a later test works');
  c.notify_('Dishwasher finished', 'x', 'dish'); c.notify_('Dishwasher finished', 'x', 'dish'); eq(count(), 2, 'any message: once to each phone'); clock += 3 * 3600e3; c.notify_('Dishwasher finished', 'x', 'dish'); eq(count(), 2, 'the next wash is told');
  const k1 = { p256dh: 'p'.repeat(60), auth: 'a'.repeat(20) }, nu = { endpoint: 'https://web.push.apple.com/new', keys: k1 }; c.pushSubscribe('', nu, 'iPhone', me); c.pushSubscribe('', nu, 'iPhone', me); eq(count(), 1, 'turned on twice: one hello');
  eq(c.pushSubs_().map(s => s.endpoint), [dad, nu.endpoint], 'a phone that signs up afresh replaces its old sign-up'); c.notify_('Car finished', 'y', 'car'); eq(count(), 2, 'so it hears once');
  console.log('ok  one press or two, one notification');
}
