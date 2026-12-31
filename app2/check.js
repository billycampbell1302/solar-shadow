'use strict';
// The new figures against today's app, day by day. The new app takes over only when this has stayed clean.
const { DatabaseSync } = require('node:sqlite');
const { days } = require('./figures'), { worker } = require('./build'), { dateOf, addDays } = require('./time');
const PAIRS = [['solar', 'pv_kwh', 0.15], ['house', 'load_kwh', 0.15], ['bought', 'import_kwh', 0.05], ['boughtCheap', 'import_cheap_kwh', 0.05], ['sold', 'export_kwh', 0.05], ['soldP', 'export_p', 1], ['costP', 'dad_p', 1.5], ['noSolarP', 'nosolar_bill_p', 5]];
/** Differences looked into and settled, each checked against the inverter's own counters: here is right. Never add one without finding out why. */
const LEFTOVER = 'Today\'s app took yesterday\'s total, still on the inverter just after midnight', RESTART = 'The inverter\'s counter restarted while it was being fitted; today\'s app counts only from the last restart';
const SETTLED = { '2026-10-29 solar': RESTART, '2026-10-29 house': RESTART, '2026-10-31 solar': LEFTOVER, '2026-11-01 solar': LEFTOVER, '2026-11-13 house': LEFTOVER };
const isN = v => v !== null && v !== undefined && v !== '' && isFinite(Number(v));
/** Pure: log = the old app's daily log. Returns what was compared and every figure that differs. */
function compare(list, log) {
  const by = new Map(list.map(d => [d.date, d])), differ = [], missing = [], settled = []; let compared = 0;
  const add = x => { const why = SETTLED[x.date + ' ' + x.figure]; if (why) settled.push(Object.assign(x, { why })); else differ.push(x); };
  for (const r of log) {
    const d = by.get(r.date); if (!d) { missing.push(r.date); continue; }
    for (const [mine, theirs, tol] of PAIRS) { if (!isN(r[theirs])) continue; compared++; if (!isN(d[mine]) || Math.abs(d[mine] - Number(r[theirs])) > tol) add({ date: r.date, figure: mine, here: d[mine], there: Math.round(Number(r[theirs]) * 100) / 100 }); }
    compared++; const c = r.car ? r.car.p : 0; if (Math.abs(d.carP - c) > 1) add({ date: r.date, figure: 'carP', here: d.carP, there: c });
  }
  return { days: log.length, compared, differ, missing, settled };
}
/** The old app's own finished daily log, as it last showed it. */
function oldLog(oldFile) {
  const db = new DatabaseSync(oldFile, { readOnly: true });
  try { db.exec('PRAGMA busy_timeout=8000'); const g = k => { const r = db.prepare('SELECT v FROM cache WHERE k=?').get(k); return r ? r.v : null; }, n = Number(g('dashHist_n') || 0); let s = ''; for (let i = 0; i < n; i++) { const p = g('dashHist_' + i); if (p === null) return null; s += p; } return s ? JSON.parse(s).log || null : null; }
  catch { return null; } finally { db.close(); }
}
/** Rows held by the old app and here, table by table. */
function rows(store, oldFile) {
  const db = new DatabaseSync(oldFile, { readOnly: true }); try { const mine = new Map(store.q('SELECT tab, rows FROM copied').all().map(x => [x.tab, x.rows])), out = { tables: 0, rows: 0, short: [] }; for (const s of db.prepare("SELECT sheet, COUNT(*) n FROM cells WHERE sheet NOT IN ('Backups','PushSubs') GROUP BY sheet").all()) { out.tables++; out.rows += s.n; if (s.n - (mine.get(s.sheet) || 0) > 40) out.short.push(s.sheet); } return out; } finally { db.close(); }
}
/** Today so far, as each app has it at the same moment: the old app's picture of today says when it was made, and this one works today out again as it stood then. */
function today(store, house, oldFile, now = Date.now()) {
  const date = dateOf(now), db = new DatabaseSync(oldFile, { readOnly: true }); let made = 0, old = null;
  try { for (const x of db.prepare("SELECT v FROM cells WHERE sheet='DayPacks' ORDER BY r DESC LIMIT 5").all()) { const r = JSON.parse(x.v); if (String(r[0] && r[0].$d ? dateOf(r[0].$d) : r[0]).replace(/^'/, '').slice(0, 10) === date && Number(r[1]) > made) { made = Number(r[1]); old = JSON.parse(r[2]); } } } catch { old = null; } finally { db.close(); }
  if (!old || !old.totals || !old.live || !(old.n > 0) || made > now || dateOf(made) !== date || now - made > 30 * 60e3) return null;
  const w = worker(store, house).day(date, made, null, old.startMs + old.n * 1800e3), d = w && w.v;   // today's app stops at the last finished half hour, so this does too if (!d) return null;
  const L = old.live, out = { at: made, compared: 0, differ: [] };
  for (const [figure, there, tol] of [['solar', old.totals.pvKwh, 0.2], ['house', old.totals.loadKwh, 0.2], ['costP', L.totalP, 3], ['soldP', L.exportP, 1.5], ['standingP', L.standingP, 0.1]]) { if (!isN(there)) continue; out.compared++; if (!isN(d[figure]) || Math.abs(d[figure] - Number(there)) > tol) out.differ.push({ date, figure, here: d[figure], there: Number(there) }); }
  return out;
}
/** Keeps each day's result, worst first: once a day has differed it stays marked, whatever later checks say. */
function keep(store, date, compared, differ) {
  const was = store.q('SELECT * FROM compared WHERE date=?').get(date), names = [...new Set([...(was && was.what ? was.what.split(', ') : []), ...differ.map(x => x.date + ' ' + x.figure)])];
  store.q('INSERT INTO compared(date,figures,differ,what) VALUES(?,?,?,?) ON CONFLICT(date) DO UPDATE SET figures=excluded.figures, differ=excluded.differ, what=excluded.what').run(date, Math.max(compared, was ? was.figures : 0), names.length, names.join(', '));
}
/** Finished days in a row, up to yesterday, on which everything compared was the same. */
function cleanDays(store, now = Date.now()) { let n = 0; for (let d = addDays(dateOf(now), -1); ; d = addDays(d, -1)) { const r = store.q('SELECT * FROM compared WHERE date=?').get(d); if (!r || r.differ || !r.figures) return n; n++; } }
function check(store, oldFile, house, now = Date.now()) {
  const log = oldLog(oldFile), c = Object.assign({ at: now, copied: rows(store, oldFile) }, log ? compare(days(store), log.filter(r => r.status === 'ok' || r.status === 'history')) : { days: 0, compared: 0, differ: [], missing: [], settled: [], waiting: true });
  c.today = house ? today(store, house, oldFile, now) : null; if (!c.waiting || c.today) keep(store, dateOf(now), c.compared + (c.today ? c.today.compared : 0), c.differ.concat(c.today ? c.today.differ : [])); c.clean = cleanDays(store, now); return c;
}
module.exports = { check, compare, today, cleanDays, keep };
