// Tests campbell-gateway's local readings (Local.gs): decoding, joining with a code, refusing other keys, live figures choice.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert'), crypto = require('crypto');
const props = {}, logs = [], gh = [], sheets = {}, scored = [];
function mkSheet(name) {
  const rows = sheets[name] = sheets[name] || [];
  return { getLastRow: () => rows.length, appendRow: r => rows.push(r),
    getRange: (r0, c0, nr, nc) => ({ setValues: v => { v.forEach((row, i) => { rows[r0 - 1 + i] = row; }); }, getValues: () => rows.slice(r0 - 1, r0 - 1 + nr).map(r => r.slice(0, nc)) }),
    deleteRows: (r0, n) => rows.splice(r0 - 1, n) };
}
const ctx = { console, JSON, Math, Date, String, Array, Error, Object, Number, parseInt, isNaN,
  prop_: n => props[n] || '', log_: (l, m) => logs.push(m), parseJson_: (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } },
  msOf_: t => new Date(t).getTime(), sheet_: mkSheet, READINGS_HEAD: ['time'], scoreDay_: d => scored.push(d), dayCacheDrop_: () => {},
  lastRows_: (name, nc, since) => (sheets[name] || []).slice(1).filter(r => new Date(r[0]).getTime() >= since),   // oldest first, like the real one
  onServer_: () => false,
  sortHist_: () => { const h = sheets.ReadingsHist; const head = h.shift(); h.sort((a, b) => new Date(a[0]) - new Date(b[0])); h.unshift(head); }, localDate_: ms => new Date(ms).toISOString().slice(0, 10), ghWriteJson_: (p, o) => gh.push([p, o]),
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
res = ctx.gatewayPost_({ gw: 1, k: key, r: {}, err: '33022: timed out' }); assert(res.ok && res.stored === 0 && /timed out/.test(props.LOCAL_ERR), 'read problems kept');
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

// version 2: minute records with quick reads, queued and resent
delete props.LOCAL_LAST_T; Object.keys(sheets).forEach(k => delete sheets[k]);
const t0 = Math.floor(Date.now() / 60e3) * 60 - 600;   // ten minutes ago, unix seconds
const quick = (pv, batt) => ({ 33057: 0, 33058: pv, 33135: 1, 33149: 0, 33150: batt, 33147: 650, 33139: 52, 33263: 0, 33264: 0 });
const rec = i => ({ t: t0 + i * 60, r, s: [[t0 + i * 60 + 15, quick(1000, 800)], [t0 + i * 60 + 30, quick(1300, 800)], [t0 + i * 60 + 45, quick(1400, 400)]], err: '' });
let mn = ctx.localMinute_(rec(0));
assert(Math.abs(mn.row[2] - 1.2335) < 0.001, 'solar averaged over the full read and three quick reads: (1234+1000+1300+1400)/4 = 1.2335');
assert.strictEqual(mn.row[6], -0.7, 'battery averaged: -(800+800+800+400)/4');
assert.strictEqual(mn.row[1], 52); assert.strictEqual(mn.row[8], 8.8, 'counters from the full read');
assert.strictEqual(mn.live.m.pvKw, 1.4, 'live is the newest quick read'); assert.strictEqual(mn.samples, 4);
assert.strictEqual(ctx.localMinute_({ t: t0, r: {}, s: [] }), null, 'no registers: nothing');
res = ctx.gatewayPost_({ gw: 2, k: other, recs: [rec(0), rec(1), rec(2)] });
assert(res.ok && res.got === 3 && res.stored === 3, 'three minutes stored');
assert.strictEqual(sheets.LocalMin.length, 4, 'header and three rows');
res = ctx.gatewayPost_({ gw: 2, k: other, recs: [rec(2), rec(3)] });
assert(res.got === 2 && res.stored === 1, 'a minute already stored is not stored twice');
res = ctx.gatewayPost_({ gw: 2, k: other, recs: [{ t: t0 + 300, r: {}, s: [], err: '33022 no answer' }] });
assert(res.ok && res.got === 1 && res.stored === 0 && /no answer/.test(props.LOCAL_ERR), 'a minute the logger missed is acknowledged, problem kept');
res = ctx.gatewayPost_({ gw: 2, k: other, recs: [{ t: 1000, r, s: [] }] }); assert(res.stored === 0, 'bad clock ignored');
assert.strictEqual(JSON.parse(props.LOCAL_READING).samples, 4);

// gap fill: a SolisCloud gap gets one gateway minute every 10 minutes; covered times get none
Object.keys(sheets).forEach(k => delete sheets[k]); props.GW_KEY_HASH = props.GW_KEY_HASH || 'x';
const N = Date.now(), H = 3600e3, row = t => [new Date(t), 50, 1, '', 1, 0, 0, 1, 1, 1, 1, 1, 1];
sheets.Readings = [['time']]; for (let t = N - 73 * H; t <= N - 5 * 60e3; t += 10 * 60e3) if (t < N - 20 * H || t > N - 18 * H) sheets.Readings.push(row(t));
sheets.ReadingsHist = [['time']]; sheets.Daily = [['date']];
sheets.LocalMin = [['time']]; for (let t = N - 26 * H; t <= N - 60e3; t += 60e3) sheets.LocalMin.push(row(t));
let gres = ctx.localGapsFill_(N);
assert(/^Filled/.test(gres), gres);
const added = sheets.ReadingsHist.slice(1).map(r => new Date(r[0]).getTime());
assert(added.length >= 10 && added.length <= 13, 'about one every 10 minutes across the 2-hour gap: ' + added.length);
assert(added.every(t => t > N - 20 * H - 6 * 60e3 && t < N - 18 * H + 6 * 60e3), 'only inside the gap');
const g2 = ctx.localGapsFill_(N); if (g2 !== 'no gaps') console.log(added.map(t => Math.round((t - N) / 60e3)).join(' '), '|', sheets.ReadingsHist.slice(1).map(r => Math.round((new Date(r[0]) - N) / 60e3)).join(' ')); assert.strictEqual(g2, 'no gaps', 'nothing more once filled');
// prune keeps 14 days
sheets.LocalMin = [['time'], row(N - 20 * 86400e3), row(N - 15 * 86400e3), row(N - 86400e3)];
assert.strictEqual(ctx.localPrune_(N), 2); assert.strictEqual(sheets.LocalMin.length, 2);
// the web app passes both gateway versions on (18 Dec: version 2 was refused as "Unknown call" because only version 1 was passed on)
const web = fs.readFileSync(path.join(__dirname, '..', 'WebApp.gs'), 'utf8');
assert(/b\.gw === 1 \|\| b\.gw === 2 \|\| b\.gw === 3\) \{ var g; try \{ g = gatewayPost_\(b\)/.test(web), 'doPost passes gateway versions 1, 2 and 3 to gatewayPost_');
// quick live reads: update the live figure, keep the day's totals from the last full read, never go backwards
props.LOCAL_READING = JSON.stringify({ time: new Date(Date.now() - 20e3).toISOString(), m: { socPct: 50, pvKw: 1, importTodayKwh: 9.9 } });
res = ctx.gatewayPost_({ gw: 3, k: other, t: Math.floor(Date.now() / 1000), r: { 33057: 0, 33058: 2000, 33139: 51, 33135: 0, 33149: 0, 33150: 100 } });
let LR = JSON.parse(props.LOCAL_READING); assert(res.ok && LR.m.pvKw === 2 && LR.m.socPct === 51 && LR.m.importTodayKwh === 9.9 && LR.quick, 'quick read applied, totals kept');
res = ctx.gatewayPost_({ gw: 3, k: other, t: Math.floor(Date.now() / 1000) - 60, r: { 33139: 10 } }); assert(res.old && JSON.parse(props.LOCAL_READING).m.socPct === 51, 'older quick read ignored');
// the inverter's own settings (read only) and the minute network check
// what it offers for control (read only)
const ctl = ctx.localSettings_({ 34502: 43605, 34503: 2, 34504: 0, 43195: 65506, 43282: 5 }).ctl;
assert.ok(ctl.dispatch === true && ctl.dispatchVer === 2 && ctl.meterAimW === -30 && ctl.timeoutMin === 5); assert.strictEqual(ctx.localSettings_({ 43110: 35 }).ctl, null); assert.strictEqual(ctx.localSettings_({ 34502: 0, 43195: 20 }).ctl.dispatch, false);
const st = ctx.localSettings_({ 43010: 100, 43011: 11, 43012: 1500, 43110: 35, 43143: 0, 43144: 30, 43145: 5, 43146: 30, 43147: 0, 43148: 0, 43149: 0, 43150: 0 });
assert(st.reserveSoc === 11 && st.maxChargeSoc === 100 && st.maxChargeA === 150, 'battery limits');
assert(st.modeBits.selfUse && st.modeBits.timed && st.modeBits.gridCharge && !st.modeBits.offGrid, 'mode bits (35 = self-use, timed, grid charge)');
assert(st.slots.length === 1 && st.slots[0].charge === '00:30-05:30' && st.slots[0].discharge === null, 'charge slot 1');
// the newer time slots, only on an inverter that uses them
const v2 = { 33289: 43605, 43707: 65, 43708: 100, 43709: 590, 43711: 23, 43712: 2, 43713: 6, 43714: 1, 43715: 0, 43750: 20, 43751: 1000, 43753: 17, 43754: 0, 43755: 18, 43756: 0, 99001: -76 }; for (let k = 43707; k < 43792; k++) if (v2[k] === undefined) v2[k] = 0;
const s2 = ctx.localSettings_(v2); assert.deepStrictEqual(JSON.parse(JSON.stringify(s2.sched)), { charge: [{ s: 1382, e: 361, a: 59, soc: 100 }], sells: 1 }); assert.strictEqual(s2.clockOffS, -76);
assert.strictEqual(ctx.localSettings_(Object.assign({}, v2, { 33289: 0 })).sched, null); assert.strictEqual(st.sched, null); assert.strictEqual(st.clockOffS, null); assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.localSettings_(Object.assign({}, v2, { 43707: 0 })).sched)), { charge: [], sells: 0 });
delete props.LOCAL_LAST_T; sheets.GatewayNet = undefined; delete sheets.GatewayNet;
res = ctx.gatewayPost_({ gw: 2, k: other, recs: [Object.assign(rec(0), { net: { i: 12.5, l: null, s: -61 }, h: { 43011: 11 } }), Object.assign(rec(1), { net: { i: null, l: null, s: -62 } })] });
assert(res.ok && sheets.GatewayNet.length === 3, 'two network rows plus the header');
assert.strictEqual(JSON.parse(props.LOCAL_SETTINGS).s.reserveSoc, 11); assert.strictEqual(JSON.parse(props.LOCAL_NET).signal, -62);
const ns = ctx.localNetSummary_(Date.now()); assert(ns.internetDownMin === 1 && ns.loggerDownNowMin === 2, 'summary: one minute of broadband down, logger down for the last two');
const tz = ctx.localTuya_([{ id: 'bf12ab', ip: '192.168.68.90', v: '3.4', port: 6667 }, { id: 'x"><y', ip: '10.0.0.1; rm', v: '3.3' }, null, 'junk'], 'bf12ab');
assert(tz.length === 2 && tz[0].heater === true && tz[1].heater === false && tz[1].id === 'xy' && tz[1].ip === '10.0.0.1', 'Smart Life devices cleaned, heater marked');
res = ctx.gatewayPost_({ gw: 2, k: other, recs: [Object.assign(rec(3), { tu: [{ id: 'abc', ip: '192.168.68.77', v: '3.3', port: 6667 }] })] });
assert(res.ok && JSON.parse(props.LOCAL_TUYA).devices[0].ip === '192.168.68.77', 'heard devices are kept');
console.log('local tests passed');
