'use strict';
// Copies the facts out of today's app. It opens that database READ-ONLY: it cannot change anything in it.
// Facts with a time of their own are added or refreshed by that time and never removed, so what the old app prunes is kept here.
const { DatabaseSync } = require('node:sqlite');
const { dateOf } = require('./time');
const num = v => (v === null || v === undefined || v === '' || !isFinite(Number(v)) ? null : Number(v));
const ms = v => (v && typeof v === 'object' && '$d' in v ? v.$d : typeof v === 'number' ? v : v ? Date.parse(v) : NaN);
const day = v => (v && typeof v === 'object' ? dateOf(v.$d) : String(v || '').replace(/^'/, '').slice(0, 10));
const SKIP = new Set(['Backups', 'PushSubs']);   // the old app's own backups, and phones' notification keys
const READ = 'soc,pv,load,grid,batt,pv_day,imp_day,exp_day,load_day,chg_day,dis_day';
const reading = r => [num(r[1]), num(r[2]), num(r[4]), num(r[5]), num(r[6]), num(r[7]), num(r[8]), num(r[9]), num(r[10]), num(r[11]), num(r[12])];
const MARK = n => Array(n).fill('?').join(',');
/** One entry for each table that has its own home here. Everything else is kept whole in `history`. */
function takers(q) {
  const readings = src => { const s = q(`INSERT INTO reading(t,${READ},src) VALUES(${MARK(13)}) ON CONFLICT(t) DO NOTHING`); return r => { const t = ms(r[0]); if (t > 0) s.run(t, ...reading(r), src); }; };
  return {
    Readings: readings('live'), ReadingsHist: readings('filled'),
    LocalMin: (() => { const s = q(`INSERT OR REPLACE INTO minute(t,${READ}) VALUES(${MARK(12)})`); return r => { const t = ms(r[0]); if (t > 0) s.run(t, ...reading(r)); }; })(),
    Prices: (() => { const s = q('INSERT OR REPLACE INTO agile(t,p) VALUES(?,?)'); return r => { const t = ms(r[0]), p = num(r[1]); if (t > 0 && p !== null) s.run(t, p); }; })(),
    ZappiHours: (() => { const s = q('INSERT OR REPLACE INTO car_hour(t,grid,sun) VALUES(?,?,?)'); return r => { const t = Date.parse(day(r[0]) + 'T00:00:00Z') + num(r[1]) * 36e5; if (t > 0) s.run(t, num(r[2]) || 0, num(r[3]) || 0); }; })(),   // the charger's hours are UTC
    OctopusDays: (() => { const s = q("INSERT OR REPLACE INTO meter_day(date,kind,src,kwh,cheap,p) VALUES(?,'import','octopus',?,?,NULL)"); return r => s.run(day(r[0]), num(r[1]), num(r[2])); })(),
    OctopusExport: (() => { const s = q("INSERT OR REPLACE INTO meter_day(date,kind,src,kwh,cheap,p) VALUES(?,'export','octopus',?,NULL,?)"); return r => s.run(day(r[0]), num(r[1]), num(r[2])); })(),
    BrightDays: (() => { const s = q("INSERT OR REPLACE INTO meter_day(date,kind,src,kwh,cheap,p) VALUES(?,?,'bright',?,?,NULL)"); return r => { if (num(r[4]) >= 46 && num(r[3]) !== null) s.run(day(r[0]), String(r[1]), num(r[2]), num(r[3])); }; })(),
    Reconcile: (() => { const s = q('INSERT OR REPLACE INTO meter_match(date,meter,inverter) VALUES(?,?,?)'); return r => s.run(day(r[0]), num(r[1]), num(r[2])); })(),
    AxleEvents: (() => { const s = q('INSERT OR REPLACE INTO event(start,end,kind,off) VALUES(?,?,?,?)'); return r => { const a = ms(r[0]); if (a > 0) s.run(a, ms(r[1]), String(r[2]), r[3] === true || r[3] === 1 || /^(true|1|yes)$/i.test(String(r[3])) ? 1 : 0); }; })(),
    ZappiPaid: null   // replaced whole, below: an undone payment has to go
  };
}
const SETTINGS = { DEAL_SWITCHES: 'deals', TARIFF_HIST: 'listed' };   // never the keys or passwords
function copy(store, oldFile, now = Date.now()) {
  const old = new DatabaseSync(oldFile, { readOnly: true }), { q, tx } = store, out = { tables: 0, rows: 0, changed: [] };
  try {
    old.exec('PRAGMA busy_timeout=8000');
    const sheets = old.prepare('SELECT sheet, COUNT(*) n, MAX(r) m, SUM(LENGTH(v)) s FROM cells GROUP BY sheet').all(), sig = store.setting('signatures', {}), full = store.setting('wholeCopy', '') !== dateOf(now), T = takers(q);
    for (const s of sheets) {
      if (SKIP.has(s.sheet)) continue; out.tables++; out.rows += s.n; const mark = `${s.n}.${s.m}.${s.s}`; if (sig[s.sheet] === mark && !full) continue;
      // A table that only grows is read from where we got to (and 50 rows back, for late corrections). One that shrank or was edited in place, or once a day, is read whole.
      const was = String(sig[s.sheet] || '').split('.').map(Number), whole = full || !(was[0] > 0) || s.n <= was[0] || s.m < was[1], from = whole ? 0 : was[1] - 50;
      tx(() => {
        const rows = old.prepare('SELECT r, v FROM cells WHERE sheet=? AND r>? ORDER BY r').iterate(s.sheet, s.sheet === 'ZappiPaid' ? 0 : from), take = T[s.sheet];
        if (s.sheet === 'ZappiPaid') { q('DELETE FROM payment').run(); const p = q('INSERT INTO payment(id,date,kwh,p,at) VALUES(?,?,?,?,?)'); for (const x of rows) { const r = JSON.parse(x.v), d = day(r[0]); if (/^\d{4}-/.test(d)) p.run(x.r, d, num(r[1]) || 0, num(r[2]) || 0, num(r[3]) || 0); } }
        else if (take) for (const x of rows) { if (x.r > 1) take(JSON.parse(x.v)); }
        else { q('DELETE FROM history WHERE tab=? AND r>?').run(s.sheet, from); const h = q('INSERT INTO history(tab,r,v) VALUES(?,?,?)'); for (const x of rows) h.run(s.sheet, x.r, x.v); }
        q('INSERT INTO copied(tab,rows,at) VALUES(?,?,?) ON CONFLICT(tab) DO UPDATE SET rows=excluded.rows, at=excluded.at').run(s.sheet, s.n, now);
      });
      sig[s.sheet] = mark; out.changed.push(s.sheet);
    }
    for (const [k, name] of Object.entries(SETTINGS)) { const r = old.prepare('SELECT v FROM props WHERE k=?').get(k); let v = null; try { v = r ? JSON.parse(r.v) : null; } catch { v = null; } if (JSON.stringify(store.setting(name, null)) !== JSON.stringify(v)) { store.put(name, v); out.changed.push(name); } }
    store.put('signatures', sig); if (full) store.put('wholeCopy', dateOf(now)); return out;
  } finally { old.close(); }
}
module.exports = { copy };
