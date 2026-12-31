'use strict';
// The new app's own small server: keeps its store up to date from today's app (read only) and answers its page. Listens on this machine only; the old app's web address passes /next/ on to it.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { open } = require('./store'), { copy } = require('./copy'), { build } = require('./build'), F = require('./figures'), { check } = require('./check'), house = require('./house.json');
const OLD = process.env.OLD_DB || '/var/lib/campbell-solar/app.db', DIR = process.env.NEXT_DATA || '/var/lib/campbell-solar/next', PORT = +(process.env.NEXT_PORT || 8083), EVERY = 60e3;
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
const store = open(path.join(DIR, 'next.db')), state = { synced: null, error: null, ms: 0, check: null };
let checked = 0;
function sync() {
  const t = Date.now();
  try { const c = copy(store, OLD, t), b = build(store, house, t); state.synced = t; state.error = null; state.ms = Date.now() - t; if (t - checked > 15 * 60e3) { checked = t; state.check = check(store, OLD); report(b); } void c; }
  catch (e) { state.error = String(e.message).slice(0, 200); console.error('sync: ' + e.stack); store.problem('sync', e); report(); }
}
/** For the server's health report: counts, dates and names only, never the figures. */
function report(b) { const c = state.check || {}; try { fs.writeFileSync(path.join(DIR, 'status.json'), JSON.stringify({ at: Date.now(), ms: state.ms, error: state.error, days: b ? b.days : null, compared: c.compared, daysCompared: c.days, waiting: !!c.waiting, differ: (c.differ || []).map(x => x.date + ' ' + x.figure).slice(0, 30), missing: (c.missing || []).slice(0, 10), settled: (c.settled || []).length, copied: c.copied, database: store.version, problems: store.q('SELECT place, times, last FROM problem WHERE last>? ORDER BY last DESC LIMIT 10').all(Date.now() - 864e5) })); } catch (e) { console.error(e.message); } }
const old = fn => { const db = new DatabaseSync(OLD, { readOnly: true }); try { db.exec('PRAGMA busy_timeout=4000'); return fn(k => { const r = db.prepare('SELECT v FROM props WHERE k=?').get(k); return r ? r.v : ''; }); } finally { db.close(); } };
const same = (a, b) => { a = Buffer.from(String(a || '')); b = Buffer.from(String(b || '')); return b.length >= 20 && a.length === b.length && crypto.timingSafeEqual(a, b); };
/** The same links as today's app: Billy's or Dad's. */
const allowed = key => old(p => same(key, p('OWNER_KEY')) || same(key, p('VIEW_KEY')));
/** The gateway's newest reading, straight from where the old app keeps it. */
function live() { return old(p => { try { const x = JSON.parse(p('LOCAL_READING')); return { t: Date.parse(x.time) || x.time, soc: x.m.socPct, solar: x.m.pvKw, house: x.m.loadKw, grid: x.m.gridKw, battery: x.m.battKw }; } catch { return null; } }); }
const API = {
  home: () => Object.assign(F.home(store), { live: live(), figures: F.FIGURES, synced: state.synced }),
  live, days: u => ({ days: F.days(store, u.searchParams.get('from') || undefined, u.searchParams.get('to') || undefined).reverse(), figures: F.FIGURES }),
  day: u => F.day(store, u.searchParams.get('date') || ''), check: () => ({ check: state.check, synced: state.synced, error: state.error, ms: state.ms, figures: F.FIGURES })
};
const FILES = { '': ['index.html', 'text/html; charset=utf-8'], 'app.js': ['app.js', 'text/javascript; charset=utf-8'], 'style.css': ['style.css', 'text/css; charset=utf-8'] };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname.replace(/^\/next/, '').replace(/^\//, ''), send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }); res.end(body); }, json = (code, o) => send(code, 'application/json', JSON.stringify(o));
  try {
    if (p === 'health') { const age = state.synced ? Math.round((Date.now() - state.synced) / 1000) : null, well = !state.error && age !== null && age < 300; return json(well ? 200 : 503, { ok: well, syncedSecondsAgo: age, database: store.version }); }   // for a monitor: no key, no figures
    if (req.method !== 'GET') return json(405, { e: 'This app only shows things for now' });
    if (FILES[p]) return send(200, FILES[p][1], fs.readFileSync(path.join(__dirname, 'page', FILES[p][0])));
    const f = p.startsWith('api/') && Object.hasOwn(API, p.slice(4)) ? API[p.slice(4)] : null; if (!f) return json(404, { e: 'Not here' });
    if (!allowed(req.headers['x-key'])) return json(403, { e: 'Not allowed' });
    return json(200, f(u));
  } catch (e) { console.error(p + ': ' + e.stack); store.problem(p, e); return json(500, { e: 'Something went wrong' }); }
});
if (require.main === module) { sync(); setInterval(sync, EVERY); server.listen(PORT, '127.0.0.1', () => console.log('new app on 127.0.0.1:' + PORT)); }
module.exports = { server, sync, state, store };
