/**
 * SolisDays.gs - keeps a full copy of each finished day's SolisCloud 5-minute records in archive/solis5/<date>.json, for the separate
 * solar model (Solar-Model repo). That model reads this archive and makes no Solis calls of its own.
 * READ-ONLY: one history read (inverterDay) per day. Yesterday is copied each morning after 01:30; older days are filled in back to
 * ARCHIVE_FIRST (default 29 Oct 2026), at most one call every 20 minutes and SOLIS5_DAILY_CAP calls a day.
 * Each record keeps both panel strings (pow1/pow2, volts, amps), AC power, battery, grid, load, inverter state and limits.
 */
var SOLIS5_DAILY_CAP = 12, SOLIS5_GAP_MS = 20 * 60e3;
var SOLIS5_KEEP = /^(dataTimestamp|timeStr|dataTimeStr|pow[12]|uPv[12]|iPv[12]|pac|state|stateExceptionFlag|currentState|inverterTemperature|eToday|batteryCapacitySoc|batteryPower|pSum|psum|familyLoadPower|totalLoadPower|gridPurchasedTodayEnergy|gridSellTodayEnergy|[a-zA-Z]*[Ll]imit[a-zA-Z]*)(Str|Pec)?$/;

/** Pure: keep only the fields the solar model needs from one record. */
function solis5Trim_(r) {
  var o = {};
  Object.keys(r || {}).forEach(function (k) { var v = r[k]; if (SOLIS5_KEEP.test(k) && v !== null && v !== undefined && typeof v !== 'object') o[k] = v; });
  return o;
}

/** Pure: which day to copy next. st = { last, back, backDone }. Returns { date, dir } or null. */
function solis5Next_(st, today, yday, first, afterHalfOne) {
  function next(d) { return localDate_(dayStartMs_(d) + 36 * 3600e3); }
  function prev(d) { return localDate_(dayStartMs_(d) - 12 * 3600e3); }
  if (!st.last) return afterHalfOne ? { date: yday, dir: 'first' } : null;
  if (st.last < yday && afterHalfOne) return { date: next(st.last), dir: 'fwd' };
  if (!st.backDone) { var p = prev(st.back || st.last); return p >= first ? { date: p, dir: 'back' } : { date: null, dir: 'done' }; }
  return null;
}

function solis5ArchiveIfDue_(now) {
  if (!ghConfigured_()) return 0;
  var sn = prop_('SOLIS_INVERTER_SN'); if (!sn) return 0;
  var props = PropertiesService.getScriptProperties(), ms = now.getTime(), today = localDate_(ms);
  if (ms - Number(props.getProperty('SOLIS5_TRY') || 0) < SOLIS5_GAP_MS) return 0;
  var bud = parseJson_(props.getProperty('SOLIS5_BUDGET'), { date: today, n: 0 }); if (bud.date !== today) bud = { date: today, n: 0 };
  if (bud.n >= SOLIS5_DAILY_CAP) return 0;
  var st = parseJson_(props.getProperty('SOLIS5_STATE'), {}), first = prop_('ARCHIVE_FIRST', '2026-10-29');
  var yday = localDate_(dayStartMs_(today) - 12 * 3600e3), job = solis5Next_(st, today, yday, first, ms - dayStartMs_(today) > 90 * 60e3);
  if (!job) return 0;
  if (job.dir === 'done') { st.backDone = true; props.setProperty('SOLIS5_STATE', JSON.stringify(st)); log_('INFO', 'Solis 5-minute copy: history complete back to ' + first); return 0; }
  props.setProperty('SOLIS5_TRY', String(ms)); bud.n++; props.setProperty('SOLIS5_BUDGET', JSON.stringify(bud));
  var recs = histRecords_(solisPost_('/v1/api/inverterDay', { sn: sn, money: 'GBP', time: job.date, timeZone: tzHours_(job.date) }));
  if (!recs.length) {
    if (job.dir === 'back') { st.backDone = true; props.setProperty('SOLIS5_STATE', JSON.stringify(st)); log_('INFO', 'Solis 5-minute copy: no records for ' + job.date + ', history copy stopped there'); }
    else log_('WARN', 'Solis 5-minute copy: no records yet for ' + job.date + ', will try again');
    return 0;
  }
  var rows = recs.map(solis5Trim_).filter(function (r) { var t = histTimeMs_(r); return t !== null; });
  rows.sort(function (a, b) { return histTimeMs_(a) - histTimeMs_(b); });
  var out = { date: job.date, made: ms, source: 'SolisCloud /v1/api/inverterDay', tzHours: tzHours_(job.date), count: rows.length, fieldsSeen: Object.keys(recs[0]).sort(), records: rows };
  ghWriteJson_('archive/solis5/' + job.date + '.json', out, 'Solis 5-min ' + job.date, true);
  battFromSolisDay_(job.date, rows);   // 18 Dec 2026: the battery model learns from the same minute records (Battery.gs)
  if (job.dir === 'first') { st.last = job.date; st.back = job.date; }
  else if (job.dir === 'fwd') st.last = job.date;
  else st.back = job.date;
  props.setProperty('SOLIS5_STATE', JSON.stringify(st));
  return 1;
}
