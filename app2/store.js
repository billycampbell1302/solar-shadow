'use strict';
// The one store. FACTS are what was read or typed, and are never worked out. FIGURES are worked out from the facts by build.js, which is the only thing that writes them.
const { DatabaseSync } = require('node:sqlite');
// The database has a version. Each step below takes it up by one, once, inside a transaction. Never edit a step that has been released: add another.
const STEPS = [
  // 1: the start, 31 December 2026
  `
-- facts
CREATE TABLE reading   (t INTEGER PRIMARY KEY, soc REAL, pv REAL, load REAL, grid REAL, batt REAL, pv_day REAL, imp_day REAL, exp_day REAL, load_day REAL, chg_day REAL, dis_day REAL, src TEXT) WITHOUT ROWID;
CREATE TABLE minute    (t INTEGER PRIMARY KEY, soc REAL, pv REAL, load REAL, grid REAL, batt REAL, pv_day REAL, imp_day REAL, exp_day REAL, load_day REAL, chg_day REAL, dis_day REAL) WITHOUT ROWID;
CREATE TABLE agile     (t INTEGER PRIMARY KEY, p REAL) WITHOUT ROWID;
CREATE TABLE car_hour  (t INTEGER PRIMARY KEY, grid REAL, sun REAL) WITHOUT ROWID;
CREATE TABLE payment   (id INTEGER PRIMARY KEY, date TEXT, kwh REAL, p REAL, at INTEGER);
CREATE TABLE meter_day (date TEXT, kind TEXT, src TEXT, kwh REAL, cheap REAL, p REAL, PRIMARY KEY (date, kind, src)) WITHOUT ROWID;
CREATE TABLE meter_match (date TEXT PRIMARY KEY, meter REAL, inverter REAL) WITHOUT ROWID;
CREATE TABLE event     (start INTEGER PRIMARY KEY, end INTEGER, kind TEXT, off INTEGER) WITHOUT ROWID;
CREATE TABLE setting   (k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID;
-- everything else the old app holds, row by row as it was, so no history is lost before its own table is built
CREATE TABLE history   (tab TEXT, r INTEGER, v TEXT, PRIMARY KEY (tab, r)) WITHOUT ROWID;
CREATE TABLE copied    (tab TEXT PRIMARY KEY, rows INTEGER, at INTEGER) WITHOUT ROWID;
-- figures
CREATE TABLE half_hour (t INTEGER PRIMARY KEY, date TEXT, ok INTEGER, soc REAL, pv REAL, load REAL, imp REAL, exp REAL, chg REAL, dis REAL, car REAL, to_car REAL, imp_p REAL, exp_p REAL) WITHOUT ROWID;
CREATE INDEX half_hour_date ON half_hour(date);
CREATE TABLE day       (date TEXT PRIMARY KEY, v TEXT, made INTEGER) WITHOUT ROWID;`,
  // 2: what went wrong and when, so a fault can be found afterwards
  `CREATE TABLE problem (id INTEGER PRIMARY KEY, first INTEGER, last INTEGER, times INTEGER, place TEXT, what TEXT, UNIQUE (place, what));`,
  // 3: how each day's comparison with today's app went, so the clean days in a row can be counted
  `CREATE TABLE compared (date TEXT PRIMARY KEY, figures INTEGER, differ INTEGER, what TEXT) WITHOUT ROWID;`,
  // 4: the first comparison of today so far (31 Dec 2026) set a part half hour against none; start the count again
  `DELETE FROM compared;`
];
function upgrade(db) {
  let v = db.prepare('PRAGMA user_version').get().user_version; if (v > STEPS.length) throw new Error('This database is from a newer version of the app');
  for (; v < STEPS.length; v++) { db.exec('BEGIN IMMEDIATE'); try { db.exec(STEPS[v]); db.exec('PRAGMA user_version=' + (v + 1)); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } }
  return v;
}
function open(file) {
  const db = new DatabaseSync(file); db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=8000; PRAGMA synchronous=NORMAL;'); const version = upgrade(db);
  const memo = new Map(), q = sql => { let s = memo.get(sql); if (!s) memo.set(sql, s = db.prepare(sql)); return s; };
  const tx = fn => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const setting = (k, d) => { const r = q('SELECT v FROM setting WHERE k=?').get(k); return r ? JSON.parse(r.v) : d; };
  const put = (k, v) => q('INSERT INTO setting(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v));
  /** One line for each different fault, with how often and when it last happened. */
  const problem = (place, e, now = Date.now()) => { try { q('INSERT INTO problem(first,last,times,place,what) VALUES(?,?,1,?,?) ON CONFLICT(place,what) DO UPDATE SET last=excluded.last, times=times+1').run(now, now, place, String((e && e.message) || e).slice(0, 300)); } catch { /* the log must never be the fault */ } };
  return { db, q, tx, setting, put, problem, version, close: () => db.close() };
}
module.exports = { open, STEPS };
