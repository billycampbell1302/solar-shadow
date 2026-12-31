'use strict';
// The new app's own small server: keeps its store up to date from today's app (read only) and answers its page. Listens on this machine only; the old app's web address passes /next/ on to it.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { open } = require('./store'), { copy } = require('./copy'), { build, worker } = require('./build'), { flow } = require('./rules/flow'), { dateOf } = require('./time'), F = require('./figures'), { check } = require('./check'), house = require('./house.json');
const OLD = process.env.OLD_DB || '/var/lib/campbell-solar/app.db', DIR = process.env.NEXT_DATA || '/var/lib/campbell-solar/next', PORT = +(process.env.NEXT_PORT || 8083), OLD_PORT = +(process.env.OLD_PORT || 8081), EVERY = 60e3;
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
const store = open(path.join(DIR, 'next.db')), state = { synced: null, error: null, ms: 0, check: null };
let checked = 0, prices = null;
function sync() {
  const t = Date.now();
  try { const c = copy(store, OLD, t), b = build(store, house, t); prices = worker(store, house); state.synced = t; state.error = null; state.ms = Date.now() - t; if (t - checked > 10 * 60e3) { checked = t; state.check = check(store, OLD, house, t); report(b); } void c; }
  catch (e) { state.error = String(e.message).slice(0, 200); console.error('sync: ' + e.stack); store.problem('sync', e); report(); }
}
/** For the server's health report: counts, dates and names only, never the figures. */
function report(b) { const c = state.check || {}; try { fs.writeFileSync(path.join(DIR, 'status.json'), JSON.stringify({ at: Date.now(), ms: state.ms, error: state.error, days: b ? b.days : null, compared: c.compared, daysCompared: c.days, waiting: !!c.waiting, differ: (c.differ || []).map(x => x.date + ' ' + x.figure).slice(0, 30), today: c.today ? { compared: c.today.compared, differ: c.today.differ.map(x => x.figure) } : null, clean: c.clean, missing: (c.missing || []).slice(0, 10), settled: (c.settled || []).length, copied: c.copied, database: store.version, problems: store.q('SELECT place, times, last FROM problem WHERE last>? ORDER BY last DESC LIMIT 10').all(Date.now() - 864e5) })); } catch (e) { console.error(e.message); } }
const old = fn => { const db = new DatabaseSync(OLD, { readOnly: true }); try { db.exec('PRAGMA busy_timeout=4000'); return fn(k => { const r = db.prepare('SELECT v FROM props WHERE k=?').get(k); return r ? r.v : ''; }); } finally { db.close(); } };
const same = (a, b) => { a = Buffer.from(String(a || '')); b = Buffer.from(String(b || '')); return b.length >= 20 && a.length === b.length && crypto.timingSafeEqual(a, b); };
/** The same links as today's app: Billy's or Dad's. */
const allowed = key => old(p => same(key, p('OWNER_KEY')) || same(key, p('VIEW_KEY')));
const owner = key => old(p => same(key, p('OWNER_KEY')));
/** Now: the gateway's newest reading, where the power is going, the prices, and the charger. */
function live(now = Date.now()) {
  const [lr, z, set] = old(p => ['LOCAL_READING', 'ZAPPI_STATUS', 'LOCAL_SETTINGS'].map(k => { try { return JSON.parse(p(k)); } catch { return null; } })); if (!lr || !lr.m) return null;
  const m = lr.m, x = { t: typeof lr.time === 'number' ? lr.time : Date.parse(lr.time), soc: m.socPct, solar: m.pvKw, house: m.loadKw, grid: m.gridKw, battery: m.battKw }, W = prices || worker(store, house), day = W.T.day(dateOf(now)), ax = store.q('SELECT * FROM event WHERE start<=? AND end>? AND off=0').get(now, now);
  const raw = set && set.raw && now - Date.parse(set.time) < 45 * 60e3 ? set.raw : null, slots = set && set.s && set.s.sched ? set.s.sched.charge.length : 0;
  return Object.assign(x, { old: now - x.t > 5 * 60e3, flow: flow(x), buyP: W.T.buyAt(now), sellP: W.sellKnown(now) ? W.sellAt(now) : null, sells: W.T.sells(dateOf(now)), cheap: Math.max(...day.p48) - day.low > 0.05 && W.T.isCheap(now), tariff: day.name,
    run: ax ? 'axle' : !raw ? null : Number(raw[43132] || 0) || Number(raw[43135] || 0) ? 'other' : slots ? 'schedule' : 'self', car: z && now - z.t < 40 * 60e3 ? { state: z.state, kw: Math.round(z.chargeW / 10) / 100, in: /^[BCF]/.test(z.plug || '') } : null });
}
/** Paid and undo go to today's app, which holds the only record of payments, with the same key that came with the request. What it saved is then copied straight back. */
let paying = null;
function toOldApp(fn, args, key) {
  return new Promise((ok, no) => {
    const body = JSON.stringify({ fn, args, o: key }), r = http.request({ host: '127.0.0.1', port: OLD_PORT, path: '/', method: 'POST', headers: { 'Content-Type': 'text/plain', 'Content-Length': Buffer.byteLength(body) }, timeout: 90e3 }, x => { let s = ''; x.on('data', c => { s += c; }).on('end', () => { let j = null; try { j = JSON.parse(s); } catch { /* below */ } j && j.ok ? ok(j.r) : no(new Error((j && j.e) || 'Today\'s app didn\'t answer')); }); });
    r.on('timeout', () => r.destroy(new Error('Today\'s app took too long'))); r.on('error', no); r.end(body);
  });
}
async function pay(b, key) {
  const day = /^\d{4}-\d{2}-\d{2}$/, dates = Array.isArray(b.paid) ? b.paid.map(String) : null, undo = b.undo ? String(b.undo) : null;
  if (!(dates && dates.length && dates.length <= 60 && dates.every(d => day.test(d))) === !(undo && day.test(undo))) throw Object.assign(new Error('Say which day'), { code: 400 });
  if (paying) throw Object.assign(new Error('The last change is still being saved'), { code: 409 });
  paying = undo ? toOldApp('zappiUnpay', [undo], key) : toOldApp('zappiMarkPaid', [dates], key);
  try { await paying; } catch (e) { throw Object.assign(new Error('Not saved: ' + e.message), { code: 502 }); } finally { paying = null; }
  sync(); return carView(key);
}
const carView = key => Object.assign(F.car(store), { figures: F.FIGURES, owner: owner(key) });
const API = {
  home: (u, key) => Object.assign(F.home(store), { live: live(), figures: F.FIGURES, synced: state.synced, owner: owner(key) }),
  live: () => live(), car: (u, key) => carView(key), days: u => ({ days: F.days(store, u.searchParams.get('from') || undefined, u.searchParams.get('to') || undefined).reverse(), figures: F.FIGURES }),
  day: u => { const date = u.searchParams.get('date') || '', d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? F.day(store, date) : null; if (!d) throw Object.assign(new Error('Nothing is held for that day'), { code: 404 }); return Object.assign(d, { curve: F.curve(store, date), figures: F.FIGURES }); },
  check: () => ({ check: state.check, synced: state.synced, error: state.error, ms: state.ms, figures: F.FIGURES })
};
const FILES = { '': ['index.html', 'text/html; charset=utf-8'], 'app.js': ['app.js', 'text/javascript; charset=utf-8'], 'style.css': ['style.css', 'text/css; charset=utf-8'] };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname.replace(/^\/next/, '').replace(/^\//, ''), key = req.headers['x-key'], send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }); res.end(body); }, json = (code, o) => send(code, 'application/json', JSON.stringify(o));
  const fail = e => { if (e.code >= 400 && e.code < 600) { if (e.code >= 500) store.problem(p, e); return json(e.code, { e: e.message }); } console.error(p + ': ' + e.stack); store.problem(p, e); return json(500, { e: 'Something went wrong' }); };
  try {
    if (p === 'health') { const age = state.synced ? Math.round((Date.now() - state.synced) / 1000) : null, well = !state.error && age !== null && age < 300; return json(well ? 200 : 503, { ok: well, syncedSecondsAgo: age, database: store.version }); }   // for a monitor: no key, no figures
    if (req.method === 'POST' && p === 'api/pay') {   // the one thing that can be changed here, and only from Billy's link
      if (!owner(key)) return json(403, { e: 'Only Billy\'s link can change payments' });
      let s = ''; req.on('data', c => { s += c; if (s.length > 5000) req.destroy(); }); req.on('end', () => { let b = null; try { b = JSON.parse(s); } catch { return json(400, { e: 'Say which day' }); } pay(b || {}, key).then(x => json(200, x), fail); }); return;
    }
    if (req.method !== 'GET') return json(405, { e: 'This app only shows things, apart from the car payments' });
    if (FILES[p]) return send(200, FILES[p][1], fs.readFileSync(path.join(__dirname, 'page', FILES[p][0])));
    const f = p.startsWith('api/') && Object.hasOwn(API, p.slice(4)) ? API[p.slice(4)] : null; if (!f) return json(404, { e: 'Not here' });
    if (!allowed(key)) return json(403, { e: 'Not allowed' });
    return json(200, f(u, key));
  } catch (e) { return fail(e); }
});
if (require.main === module) { sync(); setInterval(sync, EVERY); server.listen(PORT, '127.0.0.1', () => console.log('new app on 127.0.0.1:' + PORT)); }
module.exports = { server, sync, state, store };
