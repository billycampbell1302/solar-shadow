'use strict';
// The new figures against today's app, day by day. The new app takes over only when this has stayed clean.
const { DatabaseSync } = require('node:sqlite');
const { days } = require('./figures');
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
function check(store, oldFile) { const log = oldLog(oldFile); return Object.assign({ at: Date.now(), copied: rows(store, oldFile) }, log ? compare(days(store), log.filter(r => r.status === 'ok' || r.status === 'history')) : { days: 0, compared: 0, differ: [], missing: [], waiting: true }); }
module.exports = { check, compare };
