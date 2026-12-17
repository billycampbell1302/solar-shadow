/**
 * SolisHistory.gs - one-off, gentle backfill of finished days from SolisCloud, for the Daily log tab only.
 * READ-ONLY: it uses the history read call (inverterDay) and writes to our own sheet. It is never scored.
 * Kind to Solis: at most 5 days per click, a 2 second pause between calls, a cap of 30 history calls a day,
 * and it stops at the first error (including "too many requests") instead of retrying.
 */

var HIST_HEAD = ['date', 'pv_kwh', 'load_kwh', 'import_kwh', 'import_cheap_kwh', 'export_kwh', 'records', 'loaded'];
var HIST_MAX_PER_RUN = 5, HIST_DAILY_CAP = 30, HIST_PAUSE_MS = 2000;

function histRecords_(data) {
  if (Object.prototype.toString.call(data) === '[object Array]') return data;
  if (data && data.records) return data.records;
  if (data && data.page && data.page.records) return data.page.records;
  if (data && data.data) return histRecords_(data.data);
  return [];
}

function histTimeMs_(r) {
  var v = Number(r.dataTimestamp || r.time || r.timeStamp);
  if (v && !isNaN(v)) return v < 1e11 ? v * 1000 : v;
  var s = r.dataTimeStr || r.timeStr || r.dateStr;
  if (s) { try { return Utilities.parseDate(String(s).slice(0, 19), CONFIG.tz, 'yyyy-MM-dd HH:mm:ss').getTime(); } catch (e) {} }
  return null;
}

/** Pure: turns one day's records into totals. Uses the inverter's own running "today" counters, never power signs. */
function summariseHistoryDay_(recs, dateStr) {
  var rows = [];
  recs.forEach(function (r) { var ms = histTimeMs_(r); if (ms === null) return; var m = mapDetail_(r); rows.push({ ms: ms, m: m }); });
  if (!rows.length) return { ok: false, reason: 'no readable records' + (recs.length ? ' (fields seen: ' + Object.keys(recs[0]).slice(0, 25).join(', ') + ')' : '') };
  rows.sort(function (a, b) { return a.ms - b.ms; });
  function at(field, ms) { var best = null; rows.forEach(function (r) { var v = r.m[field]; if (v === null || v === undefined) return; if (r.ms <= ms && (best === null || v > best)) best = v; }); return best; }
  var end = rows[rows.length - 1].ms + 1;
  var pv = at('pvTodayKwh', end), imp = at('importTodayKwh', end), exp = at('exportTodayKwh', end), load = at('loadTodayKwh', end);
  if (pv === null || imp === null || load === null) return { ok: false, reason: 'the day records had no daily energy counters (fields seen: ' + Object.keys(recs[0]).slice(0, 25).join(', ') + ')' };
  var t = tariffAt_(dateStr), start = dayStartMs_(dateStr), a = start + t.nightFrom * 3600e3, b = start + t.nightTo * 3600e3, cheap;
  var ca = at('importTodayKwh', a) || 0, cb = at('importTodayKwh', b) || 0;
  cheap = t.nightFrom < t.nightTo ? cb - ca : cb + (imp - ca);
  cheap = Math.max(0, Math.min(imp, cheap));
  return { ok: true, pv: pv, load: load, imp: imp, cheap: cheap, exp: exp === null ? 0 : exp, records: rows.length };
}

/** Hours the local day starts after UTC midnight, reversed: UK winter 0, summer +1 (computed, so it needs no formatting codes). */
function tzHours_(dateStr) { var p = dateStr.split('-'); return Math.round((Date.UTC(+p[0], +p[1] - 1, +p[2]) - dayStartMs_(dateStr)) / 3600e3); }

/**
 * Which days need SolisCloud's day records (newest first). Two reasons, and one call serves both:
 *   gap     our own readings cover too little of the day (the app started part way through it, or was down), so the half-hour
 *           picture is incomplete. The records fill ONLY the missing stretches of ReadingsHist; live readings are never replaced.
 *   totals  a finished day we hold no day figures for at all (it feeds the Daily log).
 * A day is only filled once (today again after 2 hours), so a day Solis itself has gaps for is not asked for again and again.
 */
function histPlan_(now) {
  var today = localDate_(now), from = CONFIG.tariffs[0].from, have = {}, tot = {}, cov = {}, filled = parseJson_(prop_('HIST_FILLED', '{}'), {}), out = [], d, i;
  function key(v) { return v instanceof Date ? localDate_(v.getTime()) : String(v).slice(0, 10); }
  lastRows_('Daily', DAILY_HEAD.length, 0).forEach(function (r) { have[key(r[0])] = 1; });
  lastRows_('SolisHistory', HIST_HEAD.length, 0).forEach(function (r) { tot[key(r[0])] = 1; });
  ['Readings', 'ReadingsHist'].forEach(function (nm) {
    lastRows_(nm, 1, dayStartMs_(from)).forEach(function (r) {
      var ms = new Date(r[0]).getTime(), dd = localDate_(ms), k = Math.floor((ms - dayStartMs_(dd)) / SLOT_MS);
      (cov[dd] = cov[dd] || {})[k] = 1;
    });
  });
  var tries = parseJson_(prop_('HIST_TRIES', '{}'), {});
  for (d = from, i = 0; d <= today && i < 400; i++) {
    var elapsed = d === today ? Math.floor((now - dayStartMs_(d)) / SLOT_MS) : 48, got = Object.keys(cov[d] || {}).length;
    var needGap = got < elapsed - 2 && ((tries[d] || 0) < 3 || (d === today && now - (filled[d] || 0) > 2 * 3600e3));
    var needTot = d !== today && !have[d] && !tot[d];
    if (needGap || needTot) out.push({ date: d, gap: needGap, totals: needTot, hasDaily: !!have[d], got: got, elapsed: elapsed });
    d = localDate_(dayStartMs_(d) + 36 * 3600e3);
  }
  return out.reverse();
}

/** Keeps ReadingsHist in time order, because the rest of the code reads it that way. */
function sortHist_() {
  var sh = sheet_('ReadingsHist'), last = sh.getLastRow(); if (last < 3) return;
  var rows = sh.getRange(2, 1, last - 1, 13).getValues().sort(function (a, b) { return new Date(a[0]).getTime() - new Date(b[0]).getTime(); });
  sh.getRange(2, 1, rows.length, 13).setValues(rows);
}

/** Pure: the backfill rows for one day. Skips records outside the day and any within 6 minutes of a live reading. */
function histGapRows_(recs, dateStr, liveMs) {
  var start = dayStartMs_(dateStr), end = nextDayStartMs_(start), rows = [], live = liveMs.slice().sort(function (a, b) { return a - b; });
  function nearLive(ms) { for (var i = 0; i < live.length; i++) if (Math.abs(live[i] - ms) < 6 * 60e3) return true; return false; }
  function v(x) { return x === null || x === undefined ? '' : x; }
  recs.forEach(function (r) {
    var ms = histTimeMs_(r); if (ms === null || ms < start || ms >= end || nearLive(ms)) return;
    var m = mapDetail_(r);
    rows.push([new Date(ms), v(m.socPct), v(m.pvKw), v(m.acKw), v(m.loadKw), v(m.gridKw), v(m.battKw), v(m.pvTodayKwh), v(m.importTodayKwh), v(m.exportTodayKwh), v(m.loadTodayKwh), v(m.chargeTodayKwh), v(m.dischargeTodayKwh)]);
  });
  return rows;
}

function solisHistoryLoad() { return histRun_(histPlan_(new Date().getTime()), HIST_MAX_PER_RUN); }

/**
 * Automatic (17 Dec 2026): on 16 Dec SolisCloud refused the live reading (401 "illegal resource", then 502/503) from 09:40 to 02:00, and the
 * gap stayed because filling it from Solis's day records was a button nobody pressed. Now the daily job and the spare half hour fill any gap in
 * the last three days by themselves: one day a run, only while Solis is answering again (a fresh live reading), inside the same 30-a-day cap.
 */
function solisGapsAuto_(now) {
  now = now || new Date().getTime();
  if (!prop_('SOLIS_INVERTER_SN')) return 'no inverter serial';
  var lr = parseJson_(prop_('LAST_READING', 'null'), null); if (!lr || now - new Date(lr.time).getTime() > 20 * 60e3) return 'Solis not answering yet';
  var since = localDate_(now - 3 * 86400e3), today = localDate_(now);
  var todo = histPlan_(now).filter(function (j) { return j.gap && j.date >= since && (j.date !== today || j.elapsed - j.got >= 3); });
  if (!todo.length) return 'no gaps';
  return histRun_(todo.slice(0, 1), 1);
}

function histRun_(todo, maxDays) {
  var sn = prop_('SOLIS_INVERTER_SN');
  if (!sn) throw new Error('Save the inverter serial first (use Test Solis)');
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), today = localDate_(now);
  var bud = parseJson_(props.getProperty('SOLIS_HIST_BUDGET'), { date: today, n: 0 });
  if (bud.date !== today) bud = { date: today, n: 0 };
  var done = [], filledDays = [], addedRows = 0, note = '', first = true, gapNotes = [];
  for (var i = 0; i < todo.length && done.length < maxDays; i++) {
    var job = todo[i];
    if (bud.n >= HIST_DAILY_CAP) { note = ' Stopped at today\'s cap of ' + HIST_DAILY_CAP + ' history requests; carry on tomorrow.'; break; }
    if (!first) Utilities.sleep(HIST_PAUSE_MS);
    first = false;
    var data;
    bud.n++; props.setProperty('SOLIS_HIST_BUDGET', JSON.stringify(bud));
    try { data = solisPost_('/v1/api/inverterDay', { sn: sn, money: 'GBP', time: job.date, timeZone: tzHours_(job.date) }); }
    catch (e) { note = ' Stopped at ' + job.date + ': ' + String(e.message).slice(0, 160); break; }
    var recs = histRecords_(data);
    if (job.gap) {
      var s0 = dayStartMs_(job.date), live = lastRows_('Readings', 1, s0).map(function (r) { return new Date(r[0]).getTime(); }).filter(function (ms) { return ms < nextDayStartMs_(s0); });
      var rows = histGapRows_(recs, job.date, live);
      if (rows.length) { var sh = sheet_('ReadingsHist'); sh.getRange(sh.getLastRow() + 1, 1, rows.length, 13).setValues(rows); sortHist_(); addedRows += rows.length; }
      var filled = parseJson_(props.getProperty('HIST_FILLED'), {}); filled[job.date] = now; props.setProperty('HIST_FILLED', JSON.stringify(filled));
      var tr = parseJson_(props.getProperty('HIST_TRIES'), {}); tr[job.date] = (tr[job.date] || 0) + 1; props.setProperty('HIST_TRIES', JSON.stringify(tr));
      var firstRec = null, lastRec = null; recs.forEach(function (r) { var t0 = histTimeMs_(r); if (t0 === null) return; if (firstRec === null || t0 < firstRec) firstRec = t0; if (lastRec === null || t0 > lastRec) lastRec = t0; });
      gapNotes.push(job.date + ': Solis sent ' + recs.length + ' records' + (firstRec !== null ? ' (' + Utilities.formatDate(new Date(firstRec), CONFIG.tz, 'HH:mm') + ' to ' + Utilities.formatDate(new Date(lastRec), CONFIG.tz, 'HH:mm') + ')' : '') + ', ' + rows.length + ' added, we had ' + job.got + ' of ' + job.elapsed + ' half hours');
      filledDays.push(job.date);
      dayCacheDrop_(job.date);   // the saved picture of this day is now out of date
      if (job.date !== today && rows.length && job.hasDaily) { try { scoreDay_(job.date); } catch (e2) { log_('WARN', 'Re-score ' + job.date + ': ' + e2.message); } }
    }
    if (job.totals) {
      var s = summariseHistoryDay_(recs, job.date);
      if (!s.ok) { note = ' Stopped at ' + job.date + ': ' + s.reason + '.'; break; }
      sheet_('SolisHistory').appendRow([job.date, s.pv, s.load, s.imp, s.cheap, s.exp, s.records, new Date()]);
    }
    done.push(job.date);
  }
  var left = Math.max(0, todo.length - done.length);
  log_('INFO', 'Solis history: ' + done.length + ' day(s) fetched, ' + filledDays.length + ' filled in, ' + left + ' left');
  return 'Fetched ' + done.length + ' day' + (done.length === 1 ? '' : 's') + (done.length ? ' (' + done[done.length - 1] + (done.length > 1 ? ' to ' + done[0] : '') + ')' : '') +
    (filledDays.length ? '; filled the missing half hours of ' + filledDays.length + ' (' + addedRows + ' readings added; days we had already scored were scored again)' : '') + '. ' + left + ' day' + (left === 1 ? '' : 's') + ' still to do.' +
    (left && !note ? ' Click again to do the next few.' : '') + note + (gapNotes.length ? ' | ' + gapNotes.join(' | ') : '');
}
