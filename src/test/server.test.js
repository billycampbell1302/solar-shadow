// Tests the Oracle server runtime (src/server): Apps Script services rebuilt on SQLite, run against the real app code.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
process.env.CS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-test-'));
process.env.CS_APP = path.join(__dirname, '..', 'paste');
if (!fs.existsSync(path.join(process.env.CS_APP, 'Code.gs'))) require('child_process').execFileSync('node', [path.join(__dirname, '..', 'make_bundle.js')]);
const host = require('../server/host'), run = require('../server/run');
host.open(); host.meta('mode', 'watch');
function val(fn, args) { const r = run.exec(fn, args || []); assert(r.ok, fn + ': ' + r.error); return JSON.parse(r.out).body; }
fs.writeFileSync(path.join(process.env.CS_DATA, 't.gs'), '');

// dates: London time, both sides of the clock change
const t1 = Date.UTC(2026, 6, 1, 11, 5, 9), t2 = Date.UTC(2026, 11, 18, 23, 30, 0);
const code = `function __t(){ return [
  Utilities.formatDate(new Date(${t1}), 'Europe/London', "yyyy-MM-dd'T'HH:mm:ss"), Utilities.formatDate(new Date(${t2}), 'Europe/London', 'yyyy-MM-dd HH:mm u EEE MMM'),
  Utilities.formatDate(new Date(${t1}), 'GMT', 'H:m'), Utilities.parseDate('2026-07-01T12:05', 'Europe/London', "yyyy-MM-dd'T'HH:mm").getTime(),
  Utilities.parseDate('2026-12-18 23:30:00', 'Europe/London', 'yyyy-MM-dd HH:mm:ss').getTime(),
  Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, 'abc')), Utilities.base64Encode(Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_1, 'msg', 'key')),
  Utilities.base64Decode(Utilities.base64Encode('héllo')).length, Utilities.newBlob('héllo').getDataAsString() ]; }`;
fs.appendFileSync(path.join(process.env.CS_APP, 'Code.gs'), '');   // (the test function is added through a scratch copy below)
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-app-'));
['App.html', 'Index.html'].forEach(f => fs.copyFileSync(path.join(process.env.CS_APP, f), path.join(scratch, f)));
fs.writeFileSync(path.join(scratch, 'Code.gs'), fs.readFileSync(path.join(process.env.CS_APP, 'Code.gs'), 'utf8') + '\n' + code + `
function __sheets(){ var sh = sheet_('T'); sh.appendRow(['2026-12-18', '12', 'x', new Date(${t2}), '07:30', 'TRUE']); sh.getRange(2, 1, 1, 2).setValues([['2026-01-01', 5]]);
  sh.getRange(3, 1).setNumberFormat('@').setValue('2026-02-02'); var v = sh.getRange(1, 1, 3, 6).getValues();
  sh.deleteRows(1, 1); return [v[0][0] instanceof Date, v[0][0].getTime(), v[0][1], v[0][3].getTime(), v[0][5], v[1][0] instanceof Date, v[2][0], sh.getLastRow(), sh.getLastColumn()]; }`);
process.env.CS_APP = scratch;
delete require.cache[require.resolve('../server/run')]; delete require.cache[require.resolve('../server/host')];
const run2 = require('../server/run'); function val2(fn) { const r = run2.exec(fn, []); assert(r.ok, fn + ': ' + r.error); return JSON.parse(r.out).body; }
const d = val2('__t');
assert.strictEqual(d[0], '2026-07-01T12:05:09', 'summer time'); assert.strictEqual(d[1], '2026-12-18 23:30 5 Fri Dec', 'winter, ISO day number');
assert.strictEqual(d[2], '11:5'); assert.strictEqual(d[3], Date.UTC(2026, 6, 1, 11, 5)); assert.strictEqual(d[4], t2);
assert.strictEqual(d[5], 'kAFQmDzST7DWlj99KOF/cg==', 'MD5'); assert.strictEqual(d[6], 'ECkAtyt78QMe7Ha0gEtmBSN2iWs=', 'HMAC-SHA1 (Solis signing)');
assert.strictEqual(d[7], 6, 'UTF-8 bytes'); assert.strictEqual(d[8], 'héllo');
const s = val2('__sheets');
assert.deepStrictEqual(s.slice(0, 5), [true, Date.UTC(2026, 11, 18), 12, t2, true], 'Sheets-style typing: date text becomes a London-midnight date, number text a number, TRUE a boolean');
assert.strictEqual(s[5], true); assert.strictEqual(s[6], '2026-02-02', 'plain-text format keeps text'); assert.strictEqual(s[7], 2, 'deleteRows shifts rows up'); assert.strictEqual(s[8], 2, 'last column after the wide row was deleted');

// the real app: sheets, triggers, web call
val2('setup');
assert(host.q("SELECT 1 FROM sheets WHERE name='Readings'").get(), 'setup made the sheets');
val2('installTriggers');
assert(host.q("SELECT COUNT(*) n FROM triggers").get().n >= 9, 'installTriggers made the schedule');
assert(host.q("SELECT 1 FROM triggers WHERE fn='helmReplan'").get() && host.q("SELECT 1 FROM triggers WHERE fn='notifyTick'").get(), 'server-only: Helm every 5 minutes and notifications');
// Helm's 5-minute re-plan runs on the real code from a gateway reading, and writes nothing outside (watch mode would record it)
host.propSet('GW_KEY_HASH', 'x'); host.propSet('LOCAL_READING', JSON.stringify({ time: new Date().toISOString(), m: { socPct: 55, pvKw: 0.2, loadKw: 0.6, gridKw: 0.1, battKw: -0.3 } }));
{ const nb = host.q('SELECT COUNT(*) n FROM blocked').get().n, r = run2.exec('helmReplan', []); assert(r.ok, 'helmReplan: ' + r.error); const nb2 = host.q('SELECT COUNT(*) n FROM blocked').get().n; assert.strictEqual(nb2, nb, 'helmReplan tried nothing outside'); }
{ const r = run2.exec('notifyTick', []); assert(r.ok, 'notifyTick: ' + r.error); }
const g = JSON.parse(run2.exec('doGet', [{ parameter: { api: '1' } }]).out); assert.strictEqual(JSON.parse(g.body).ping, true, 'web ping');
// watch-only mode refuses outside changes
assert(host.watchBlocks('PUT', 'https://api.github.com/repos/a/b/contents/x'), 'GitHub writes blocked'); assert(!host.watchBlocks('GET', 'https://api.github.com/repos/a/b/contents/x'));
assert(host.watchBlocks('POST', 'https://openapi.tuyaeu.com/v1.0/devices/x/commands'), 'heater commands blocked'); assert(host.watchBlocks('GET', 'https://api.solcast.com.au/x'), 'Solcast blocked');
assert(!host.watchBlocks('POST', 'https://www.soliscloud.com:13333/v1/api/inverterDetail'), 'Solis reads allowed');
assert(host.watchBlocks('GET', 'https://s18.myenergi.net/cgi-zappi-mode-Z123-1-0-0-0000'), 'zappi commands blocked');
console.log('server runtime tests passed');

// ---- requests side by side (23 Dec 2026): a slow one no longer holds up the rest, changes stay in order, a stuck worker is replaced
{
  const L = run2.laneOf;
  assert.deepStrictEqual([L(true, '{"fn":"getBoot"}'), L(true, '{"fn":"zappiMarkPaid"}'), L(true, '{"fn":"askHelm"}'), L(true, '{"gw":3}'), L(true, '{"srv":"join"}'), L(true, '{bad'), L(true, '{}'), L(false, null, { api: '1' }), L(false, null, { presence: 'x' })],
    ['read', 'write', 'slow', 'write', 'write', 'read', 'write', 'read', 'write'], 'each request in its lane');
  fs.appendFileSync(path.join(scratch, 'Code.gs'), `
function __busy(ms){ var t = Date.now(); while (Date.now() - t < ms) {} return ms; }
function __quick(){ return PropertiesService.getScriptProperties().getProperty('GW_KEY_HASH'); }
function __add(i){ var sh = sheet_('Order'), at = sh.getLastRow() + 1; __busy(5); sh.getRange(at, 1, 1, 1).setValues([[i]]); return at; }
function __bad(){ throw new Error('on purpose'); }`);
  (async () => {
    const pool = run2.createPool({ graceMs: 0 }), body = r => JSON.parse(r.out).body, t0 = Date.now();
    await Promise.all([pool.exec('read', '__quick', []), pool.exec('read', '__quick', []), pool.exec('slow', '__quick', []), pool.exec('write', '__quick', [])]);   // all four awake
    const ts = Date.now(), slow = pool.exec('slow', '__busy', [2500]), stuck = pool.exec('read', '__busy', [2500]); let quickest = 0;
    for (let i = 0; i < 8; i++) { const q0 = Date.now(), r = await pool.exec('read', '__quick', []); assert(r.ok && body(r) === 'x', 'a quick read ' + JSON.stringify(r)); quickest = Math.max(quickest, Date.now() - q0); }
    const readsDone = Date.now() - ts; assert(readsDone < 2300, 'eight reads finish while two slow requests run: ' + readsDone + ' ms');
    assert.strictEqual(body(await slow), 2500); assert.strictEqual(body(await stuck), 2500);
    const rows = (await Promise.all(Array.from({ length: 25 }, (_, i) => pool.exec('write', '__add', [i])))).map(body);
    assert.deepStrictEqual(rows, Array.from({ length: 25 }, (_, i) => i + 1), 'changes run one at a time, in order, none lost');
    const bad = await pool.exec('read', '__bad', []); assert(!bad.ok && /on purpose/.test(bad.error), 'an error comes back as one');
    const late = await pool.exec('write', '__busy', [60000], { timeoutMin: 0.01 }); assert(!late.ok, 'a request far past its time is stopped');
    const after = await pool.exec('write', '__quick', []); assert(after.ok && body(after) === 'x', 'and the lane carries on: ' + JSON.stringify(after));
    pool.close();
    console.log('ok  requests side by side: 8 reads in ' + readsDone + ' ms with two 2.5 s requests running, 25 changes in order, a stuck one replaced (' + (Date.now() - t0) + ' ms)');
  })().catch(e => { console.error(e); process.exit(1); });
}

