/**
 * Shadow.gs - connects the scoring engine (Score.gs) to the spreadsheet. READ-ONLY: it reads the
 * Readings, Forecasts and Prices sheets and writes scores. It never sends anything to the inverter.
 *
 * Jobs (installed by installTriggers):
 *   scoreToday   every 30 min   scores "today so far" and keeps it for the dashboard
 *   closeDay     00:20 daily    scores yesterday for good and appends a row to Daily
 *   dailyChecks  06:40 daily    Octopus meter reconcile and rate check (Reconcile.gs, Rates.gs)
 *   weeklyLearn  Sunday 03:00   self-tuning and tidy-up (Tune.gs)
 */

var DAILY_HEAD = ['date', 'status', 'coverage_pct', 'forecast_cov_pct', 'soc_start_pct', 'soc_end_pct', 'pv_kwh', 'load_kwh',
  'import_kwh', 'import_cheap_kwh', 'export_kwh', 'solis_cost_p', 'ours_cost_p', 'perfect_cost_p', 'plain_cost_p',
  'soc_cheap_end_solis', 'soc_cheap_end_ours', 'soc_cheap_end_perfect', 'hedge_used', 'notes', 'nosolar_cost_p', 'eta_cal', 'export_income_p'];

function localDate_(ms) { return Utilities.formatDate(new Date(ms), CONFIG.tz, 'yyyy-MM-dd'); }
function dayStartMs_(dateStr) { return Utilities.parseDate(dateStr + 'T00:00', CONFIG.tz, "yyyy-MM-dd'T'HH:mm").getTime(); }
function nextDayStartMs_(startMs) { return dayStartMs_(localDate_(startMs + 36 * 3600e3)); }

/** Rows of a sheet whose first column (a time) is at or after sinceMs, oldest first. Reads from the bottom up. */
function lastRows_(name, ncols, sinceMs) {
  var sh = sheet_(name), last = sh.getLastRow();
  if (last < 2) return [];
  var out = [], end = last, chunk = 400;
  while (end >= 2) {
    var from = Math.max(2, end - chunk + 1), vals = sh.getRange(from, 1, end - from + 1, ncols).getValues(), stop = false;
    for (var i = vals.length - 1; i >= 0; i--) {
      var t = new Date(vals[i][0]).getTime();
      if (t < sinceMs) { stop = true; break; }
      out.push(vals[i]);
    }
    if (stop) break;
    end = from - 1;
  }
  return out.reverse();
}

function readingObjs_(sinceMs) {
  function obj(r) {
    return { t: new Date(r[0]).getTime(), soc: r[1], pvToday: r[7], importToday: r[8], exportToday: r[9], loadToday: r[10], chargeToday: r[11], dischargeToday: r[12],
             pvKw: r[2], loadKw: r[4], gridKw: r[5], battKw: r[6] };
  }
  var live = lastRows_('Readings', 13, sinceMs).map(obj), hist = histReadings_(sinceMs).map(obj);
  if (!hist.length) return live;
  // Backfilled SolisCloud records only fill gaps: one is kept only if no live reading is within 6 minutes of it.
  var i = 0, kept = [];
  hist.forEach(function (h) {
    while (i < live.length - 1 && live[i + 1].t <= h.t) i++;
    var near = live.length && (Math.abs(live[i].t - h.t) < 6 * 60e3 || (i + 1 < live.length && Math.abs(live[i + 1].t - h.t) < 6 * 60e3));
    if (!near) kept.push(h);
  });
  return live.concat(kept).sort(function (a, b) { return a.t - b.t; });
}

/** Backfilled records (ReadingsHist), oldest first. The sheet is small and kept sorted, so it is read whole. */
function histReadings_(sinceMs) {
  var sh = sheet_('ReadingsHist'), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 13).getValues().filter(function (r) { return new Date(r[0]).getTime() >= sinceMs; });
}

function snapshotObjs_(sinceMs) {
  var out = [];
  lastRows_('Forecasts', 5, sinceMs).forEach(function (r) {
    try { out.push({ t: Number(r[0]), made: new Date(r[1]).getTime(), hedge: Number(r[2]), pv: JSON.parse(r[3]), load: JSON.parse(r[4]) }); } catch (e) { /* skip a damaged row */ }
  });
  return out.sort(function (a, b) { return a.t - b.t; });
}

/** When Agile Outgoing prices for a given moment were published: 4pm the day before. */
function exportPriceKnown_(slotMs, refMs) {
  var d = localDate_(refMs), h = hourOf_(new Date(refMs)), todayEnd = nextDayStartMs_(dayStartMs_(d));
  var until = h >= 16 ? nextDayStartMs_(todayEnd) : todayEnd;
  return slotMs < until;
}

function scoreCtx_() {
  var pm = priceMap_(), typ = typicalExport_(pm), liveMs = exportLiveMs_(), axb = axleBonusFn_(), fetched = {}; try { fetched = priceFetchMap_(); } catch (ef) { fetched = {}; }
  return {
    rateAt: function (ms) { return importRate_(new Date(ms)); },
    expAt: function (ms, refMs) {
      // before Agile Outgoing started paying (EXPORT_LIVE_FROM) exported energy earned nothing, so it is worth nothing in the day's real cost
      if (ms < liveMs) return 0;
      // what we knew at the time: real price if it had been published, else the typical price for that half hour; plus Axle's £1/kWh during an
      // export event that had been announced by then (Solis AI's real day and Helm's replay both get it, so the comparison stays fair)
      var bonus = axb(ms, refMs);
      // known only once it had really been fetched; prices saved before fetch times were kept fall back to the 16:00 rule
      if (pm[ms] !== undefined && (fetched[ms] !== undefined ? fetched[ms] <= refMs : exportPriceKnown_(ms, refMs))) return pm[ms] + bonus;
      return typ(new Date(ms)) + bonus;
    },
    maxGapMs: CONFIG.shadow.maxGapMin * 60000, staleSlots: CONFIG.shadow.staleForecastSlots, hedge: undefined, horizon: CONFIG.horizonSlots,
    carAt: carHourMap_(), carFc: carForecastFn_()
  };
}

/** For the replays: the car's expected charging as it could have been known at a moment (Zappi.gs carPlanFrom_ on the nights before it, and "plugged in"
 *  when it was already charging the half hour before), so a replay never knows when the car really charged later. Null when not needed. */
function carForecastFn_() {
  try {
    if (String(prop_('ZAPPI_SEEN', '')) === 'true' || !String(prop_('ZAPPI_KEY', '') || '').trim()) return null;
    var rows = zappiRowsAll_(), hf = function (ms) { return hourOf_(new Date(ms)); }, cheap = carCheapFn_(), cache = {}, none = { at: function () { return 0; } };
    if (!rows.length) return null;
    return function (nowMs, chargingNow) {
      var key = Math.floor(nowMs / 1800e3) + (chargingNow ? 'c' : '');
      if (!cache[key]) cache[key] = carPlanFrom_(rows, chargingNow ? { t: nowMs, plug: 'C2' } : null, nowMs, hf, null, cheap) || none;
      return cache[key];
    };
  } catch (e) { return null; }
}

/** kWh the zappi drew in each hour, as carAt(hourStartMs), while the inverter cannot see the zappi (Settings: "Inverter sees the zappi" off). Null when not needed or no data. */
function carHourMap_() {
  try {
    if (String(prop_('ZAPPI_SEEN', '')) === 'true') return null;
    var m = {}, any = false;
    zappiRowsAll_().forEach(function (r) { var p = r.date.split('-'), h = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]), r.hr); var k = r.boostKwh + r.divertKwh; if (k > 0) { m[h] = (m[h] || 0) + k; any = true; } });
    return any ? function (hMs) { return m[hMs] || 0; } : null;
  } catch (e) { return null; }
}

/** Everything needed to score [startMs, endMs): the real slots, the forecasts saved at the time, and the context. */
function dayInputs_(startMs, endMs) {
  var ctx = scoreCtx_(), readings = readingObjs_(startMs - 3 * 3600e3);
  var act = buildActualSlots_(readings, startMs, endMs, ctx);
  var snaps = snapshotObjs_(startMs - CONFIG.shadow.staleForecastSlots * SLOT_MS).filter(function (x) { return x.t < endMs; });
  return { act: act, snaps: snaps, ctx: ctx };
}

/** Score [startMs, endMs). Returns the score object from scoreWindow_, plus data-quality fields. */
function scoreRange_(startMs, endMs) {
  var inp = dayInputs_(startMs, endMs), fc = makeForecastAt_(inp.snaps, inp.act.slots, inp.ctx);
  var over = plannerOverrides_();
  var rest = null;
  if (endMs - startMs < 47 * SLOT_MS && inp.act.slots.length) {   // a day still going: the forecast for the rest of it, from the latest saved forecast
    var hz = fc.at(inp.act.slots.length - 1), dayEnd = nextDayStartMs_(startMs);
    rest = hz.slice(1).filter(function (x) { return x.t >= endMs && x.t < dayEnd; });
  }
  var res = scoreWindow_(inp.act, fc.at, over, rest);
  if (res.error) return res;
  res.forecastCoverage = forecastCoverage_(fc, inp.act.slots);
  res.carBatt = carBattOf_(inp.act.slots);
  res.hedgeUsed = inp.snaps.length ? inp.snaps.reduce(function (a, s) { return a + s.hedge; }, 0) / inp.snaps.length : null;
  res.exportEnabled = over.exportEnabled;
  return res;
}

function round_(v, d) { return v === null || v === undefined || isNaN(v) ? null : Math.round(v * Math.pow(10, d)) / Math.pow(10, d); }

function scoreOk_(res) {
  return !res.error && res.coverage >= CONFIG.shadow.minReadingCoverage && res.forecastCoverage >= CONFIG.shadow.minForecastCoverage;
}

/** Live scoreboard for today so far. Stored for the dashboard. */
function scoreToday() { return jobRun_('scoreToday', scoreTodayBody_); }
function scoreTodayBody_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    var now = new Date(), start = dayStartMs_(localDate_(now.getTime())), end = slotStart_(now);
    try { helmRealFill_(now.getTime(), 2); } catch (ehr) { log_('WARN', 'Helm\'s real cost: ' + String(ehr.message).slice(0, 120)); }   // 21 Dec 2026: finished days re-run on what really happened
    if (end - start < 4 * SLOT_MS) return;     // too early in the day to say anything
    var prevT = parseJson_(PropertiesService.getScriptProperties().getProperty('TODAY_SCORE'), {}).time;
    if (prevT && now.getTime() - new Date(prevT).getTime() < 55 * 60e3) { if (onServer_() && dayRedoOne_(now.getTime())) return; if (onServer_()) { confTrialOne_(now.getTime()); for (var hr = 0; hr < 3 && h2RaceOne_(now.getTime()); hr++); } if (!predbatSendOne_(now)) { var gr = ''; try { var lg = localGapsFill_(now.getTime()); if (/^Filled/.test(lg)) gr = 'Fetched 1'; } catch (elg) { log_('WARN', 'Gateway gaps: ' + String(elg.message).slice(0, 120)); } if (!gr) { try { gr = solisGapsAuto_(now.getTime()); } catch (eg) { gr = 'failed'; } } if (!/^Fetched [1-9]/.test(String(gr)) && !helmGapsFillOne_(now)) { var ar = null; try { ar = archiveRepairOne_(now.getTime()); } catch (ear) { log_('WARN', 'Archive repair: ' + String(ear.message).slice(0, 120)); } if (!ar && !battModel_()) { try { battDaily_(2); } catch (ebd) { log_('WARN', 'Battery model: ' + String(ebd.message).slice(0, 120)); } } } } return; }   // 3 Dec: hourly is enough (it took 20-170 s each time); the other half hour sends Predbat a day, fills Solis gaps, Helm's gap replays or (17 Dec) rebuilds one part-day archive
    var res = scoreRange_(start, end);
    if (res.error) { PropertiesService.getScriptProperties().setProperty('TODAY_SCORE', JSON.stringify({ error: res.error, time: now.toISOString() })); return; }
    var pack = {
      time: now.toISOString(), date: localDate_(start), startMs: start, endMs: end, slots: res.slots, ok: scoreOk_(res),
      costP: { solis: round_(res.costP.solis, 1), ours: round_(res.costP.ours, 1), perfect: round_(res.costP.perfect, 1), plain: round_(res.costP.plain, 1) },
      projP: res.projP ? { solis: round_(res.projP.solis, 1), ours: round_(res.projP.ours, 1), plain: round_(res.projP.plain, 1), parts: ['solis', 'ours', 'plain'].reduce(function (m, k) { var q = res.projP.parts[k]; m[k] = { sofar: round_(q.sofar, 1), rest: round_(q.rest, 1), nowKwh: round_(q.nowKwh, 2), leftKwh: round_(q.left, 2) }; return m; }, {}) } : null,
      workings: { modelP: { solis: round_(res.workings.modelP.solis, 1), ours: round_(res.workings.modelP.ours, 1), plain: round_(res.workings.modelP.plain, 1) }, modelKwh: { solis: round_(res.workings.modelKwh.solis, 2), ours: round_(res.workings.modelKwh.ours, 2), plain: round_(res.workings.modelKwh.plain, 2) }, realKwh: round_(res.workings.realKwh, 2) },
      etaCal: round_(res.etaCal, 3),
      wearP: ['solis', 'ours', 'plain'].reduce(function (m, k) { m[k] = round_(res.wearP[k], 1); return m; }, {}),
      gridP: ['solis', 'ours', 'plain', 'perfect', 'solisModelP'].reduce(function (m, k) { m[k] = round_(res.gridP[k], 1); return m; }, {}),
      storedKwh: ['solis', 'ours', 'plain', 'perfect'].reduce(function (m, k) { m[k] = round_(res.storedKwh[k], 2); return m; }, {}),
      standingP: standingAt_(localDate_(start)),
      paths: {}, oursActions: res.oursActions, coverage: round_(res.coverage, 3), forecastCoverage: round_(res.forecastCoverage, 3),
      pvKwh: round_(res.pvKwh, 2), loadKwh: round_(res.loadKwh, 2), importKwh: round_(res.importKwh, 2), importCheapKwh: round_(res.importCheapKwh, 2),
      exportKwh: round_(res.exportKwh, 2), exportP: round_(res.exportIncomeP || 0, 1), socAtCheapEndPct: res.socAtCheapEndPct, loadDerived: res.loadDerived
    };
    Object.keys(res.paths).forEach(function (k) { pack.paths[k] = res.paths[k].map(function (v) { return round_(v, 1); }); });
    try {   // Helm's cost so far made realistic (HelmReal.gs), the same as the day picture
      var fairT = helmRealPack_({ date: localDate_(start), fullDay: false, paths: pack.paths, idleKwh: res.idleKwh, importKwh: res.slotImportKwh, impP: res.slotImpP, costP: pack.costP });
      if (fairT.fair) { ['ours', 'plain', 'perfect'].forEach(function (k) { var dl = fairT.costP[k] - pack.costP[k]; pack.costP[k] = fairT.costP[k]; if (typeof pack.gridP[k] === 'number') pack.gridP[k] = round_(pack.gridP[k] + dl, 1); if (pack.projP && typeof pack.projP[k] === 'number') { pack.projP[k] = round_(pack.projP[k] + dl, 1); if (pack.projP.parts[k]) pack.projP.parts[k].sofar = round_(pack.projP.parts[k].sofar + dl, 1); } }); }
    } catch (eft) { /* the raw replay is shown */ }
    PropertiesService.getScriptProperties().setProperty('TODAY_SCORE', JSON.stringify(pack));
    // no live Predbat comparison for now: the comparison is worked out once a day has finished
  } catch (e) { log_('ERROR', 'scoreToday: ' + e.message); }
  finally { lock.releaseLock(); }
}

function dailyRow_(date, res) {
  var ok = scoreOk_(res), notes = [];
  if (res.coverage < CONFIG.shadow.minReadingCoverage) notes.push('readings cover ' + Math.round(res.coverage * 100) + '% of the day');
  if (res.forecastCoverage < CONFIG.shadow.minForecastCoverage) notes.push('saved forecasts cover ' + Math.round(res.forecastCoverage * 100) + '%');
  if (res.loadDerived) notes.push('house load worked out from other counters');
  return [date, ok ? 'ok' : 'partial', round_(res.coverage * 100, 0), round_(res.forecastCoverage * 100, 0), round_(res.socStartPct, 1), round_(res.socEndPct, 1),
    round_(res.pvKwh, 2), round_(res.loadKwh, 2), round_(res.importKwh, 2), round_(res.importCheapKwh, 2), round_(res.exportKwh, 2),
    round_(res.costP.solis, 1), round_(res.costP.ours, 1), round_(res.costP.perfect, 1), round_(res.costP.plain, 1),
    round_(res.socAtCheapEndPct.actual, 0), round_(res.socAtCheapEndPct.ours, 0), round_(res.socAtCheapEndPct.perfect, 0),
    round_(res.hedgeUsed, 2), notes.join('; '), round_(res.nosolarCostP, 1), round_(res.etaCal, 3), round_(res.exportIncomeP || 0, 1)];
}

/** Score a whole finished day and write it to Daily. Safe to run again: it replaces that day's row. */
var UNLOCK_OURS_ = false;   // true only while the one-off move to money-only costs rewrites finished days (the replay is deterministic and uses only the forecasts saved at the time)
function scoreDay_(dateStr) {
  var start = dayStartMs_(dateStr), end = nextDayStartMs_(start), res;
  res = scoreRange_(start, end);   // 10 Dec 2026: without the three gap replays (they pushed a day's score to Google's 6-minute limit); helmGapsFillOne_ adds them later
  if (res.error) { log_('WARN', 'Day ' + dateStr + ' not scored: ' + res.error); return null; }
  try { if (res.gaps) helmGapSave_(dateStr, res); } catch (eg) { /* the breakdown is optional */ }
  try { if (res.carBatt) carBattSave_(dateStr, res.carBatt); } catch (ecb) { /* only for Billy's charging bill */ }
  try { if (res.gauge) gaugeDaySave_(dateStr, res.gauge); } catch (egs) { /* the battery calibration is optional */ }
  var row = dailyRow_(dateStr, res), sh = sheet_('Daily'), last = sh.getLastRow(), at = -1;
  try { var hc = sh.getRange(1, DAILY_HEAD.length, 1, 1); if (String(hc.getValue()) !== DAILY_HEAD[DAILY_HEAD.length - 1]) hc.setValue(DAILY_HEAD[DAILY_HEAD.length - 1]); } catch (eh) { /* the heading is cosmetic */ }
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, i) { if (String(r[0]).slice(0, 10) === dateStr || (r[0] instanceof Date && localDate_(r[0].getTime()) === dateStr)) at = i + 2; });
  if (at > 0) {
    // What our software decided on a day is locked once the day has been scored: a later rescore (new benchmark, tuning, readings filled in) may refresh the
    // real-world and benchmark figures, but never rewrites our own result, so nothing learned afterwards can leak into it.
    var old = sh.getRange(at, 1, 1, row.length).getValues()[0];
    if (!UNLOCK_OURS_ && old[1] === 'ok' && old[12] !== '' && old[12] !== null) { [12, 16, 18].forEach(function (i) { row[i] = old[i]; }); }
    sh.getRange(at, 1, 1, row.length).setValues([row]);
  } else sh.appendRow(row);
  return res;
}

/**
 * Work a finished day out again from its readings, everything that was saved from them included (26 Dec 2026: 25 Dec had 4 kWh of solar that wasn't there,
 * see counterDip_). Days wait in DAY_REDO, one a run, from the spare half hours. This is for days whose READINGS were wrong, so Helm's own result is
 * redone too; it still uses only the forecasts saved at the time. Returns the date done, or null.
 */
function dayRedoOne_(nowMs) {
  var p = PropertiesService.getScriptProperties(), left = parseJson_(p.getProperty('DAY_REDO'), []); if (!left.length) return null;
  var d = left.shift(), today = localDate_(nowMs), was = UNLOCK_OURS_, res = null; p.setProperty('DAY_REDO', JSON.stringify(left));   // off the list first: a day that fails isn't tried for ever
  if (!(d < today)) return null;
  try {
    UNLOCK_OURS_ = true; try { res = scoreDay_(d); } finally { UNLOCK_OURS_ = was; }
    if (!res) { log_('WARN', d + ' could not be worked out again'); return null; }
    ['HelmReal', 'HelmGaps', 'Battery2', 'Helm2Days'].forEach(function (n) { dayRowsDrop_(n, d); });   // each is filled again by its own job
    HELMREAL_MEMO_ = null; dayCacheDrop_(d); usageRowDrop_(d);
    var tr = parseJson_(p.getProperty('CONF_TRIAL'), {}); if (tr[d] !== undefined) { delete tr[d]; p.setProperty('CONF_TRIAL', JSON.stringify(tr)); }
    var ps = parseJson_(p.getProperty('PRED_ETA_SENT'), {}); if (ps[d] !== undefined) { delete ps[d]; p.setProperty('PRED_ETA_SENT', JSON.stringify(ps)); }
    try { compareDay_(d); } catch (e1) { /* the forecast comparison is optional */ }
    try { helmRealFill_(nowMs, 1); } catch (e2) { /* its own job tries again */ }
    try { if (ghConfigured_()) ghWriteJson_('archive/' + d + '.json', archiveDayBuild_(d), 'Archive ' + d + ' (worked out again)', true); } catch (e3) { log_('WARN', 'Archive ' + d + ': ' + String(e3.message).slice(0, 100)); }
    log_('INFO', d + ' worked out again: solar ' + round_(res.pvKwh, 1) + ' kWh, house ' + round_(res.loadKwh, 1) + ' kWh.'); return d;
  } catch (e) { log_('WARN', d + ' not worked out again: ' + String(e.message).slice(0, 120)); return null; }
}
/** The yearly estimate's own copy of a day (UsageDaily, kept by the day's start in ms): dropped, so it is added again from the readings. */
function usageRowDrop_(ds) {
  var sh = sheet_('UsageDaily'), last = sh.getLastRow(), st = dayStartMs_(ds), n = 0; if (last < 2) return 0;
  var v = sh.getRange(2, 1, last - 1, 1).getValues(); for (var i = v.length - 1; i >= 0; i--) if (msOf_(v[i][0]) === st || Number(v[i][0]) === st) { sh.deleteRow(i + 2); n++; } return n;
}
/** Take one day's rows out of a sheet whose first column is the date. */
function dayRowsDrop_(name, ds) {
  var sh = sheet_(name), last = sh.getLastRow(); if (last < 2) return 0;
  var v = sh.getRange(2, 1, last - 1, 1).getValues(), n = 0;
  for (var i = v.length - 1; i >= 0; i--) if ((v[i][0] instanceof Date ? localDate_(v[i][0].getTime()) : String(v[i][0]).replace(/^'/, '').slice(0, 10)) === ds) { sh.deleteRow(i + 2); n++; }
  return n;
}

function closeDay() { return jobRun_('closeDay', closeDayBody_); }
function closeDayBody_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) return;
  try {
    var todayStart = dayStartMs_(localDate_(new Date().getTime())), yesterday = localDate_(todayStart - 3 * 3600e3);
    scoreDay_(yesterday);
    try { helmRealFill_(new Date().getTime(), 1); } catch (ehr) { log_('WARN', 'Helm\'s real cost: ' + String(ehr.message).slice(0, 120)); }
    try { compareDay_(yesterday); } catch (e1) { log_('WARN', 'compareDay_: ' + e1.message); }
    // Predbat head-to-head (3 Dec 2026, reworked: battery selling allowed as for Helm, the car priced the same way): hand the finished day to the GitHub replay
    // the Predbat send runs from the daytime scoreboard job now (predbatSendOne_): about 2 minutes a day, too long here
  } catch (e) { log_('ERROR', 'closeDay: ' + e.message); fail_('closeDay failed: ' + e.message); }
  finally { lock.releaseLock(); }
}

/** Manual: re-score the last n finished days from the data still held (frozen forecasts are kept 21 days). */
function rescoreRecent(n) {
  var todayStart = dayStartMs_(localDate_(new Date().getTime()));
  for (var i = (n || 7); i >= 1; i--) scoreDay_(localDate_(todayStart - (i * 24 - 12) * 3600e3));
}

function dailyChecks() { try { dealWaitCheck_(new Date().getTime()); } catch (edw) { /* only a reminder */ } return jobRun_('dailyChecks', dailyChecksBody_); }
/** If a finished day never got its result (the evening job failed or was late), score it now. Looks back five days, at most two per run. */
function scoreMissingDays_() {
  var sh = sheet_('Daily'), last = sh.getLastRow(), have = {}, todayStart = dayStartMs_(localDate_(new Date().getTime())), done = 0;
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = true; });
  for (var i = 1; i <= 5 && done < 1; i++) {   // one day a run (10 Dec 2026): two could reach Google's 6-minute limit; the hourly retry picks up the next
    var ds = localDate_(todayStart - (i * 24 - 12) * 3600e3);
    if (have[ds]) continue;
    try { if (scoreDay_(ds)) { done++; log_('INFO', 'Scored missing day ' + ds); } } catch (e) { log_('WARN', 'missing day ' + ds + ': ' + String(e.message).slice(0, 120)); }
  }
  return done;
}

function dailyChecksBody_() {
  // each step is timed, and how far it got is saved after every step, so a run that Google stops at its 6-minute limit still says where it stopped
  var p = PropertiesService.getScriptProperties(), prev = parseJson_(p.getProperty('DAILY_PROGRESS'), null), t0 = new Date().getTime(), done = [];
  if (prev && !prev.fin && p.getProperty('DAILY_PREV_SAID') !== String(prev.t)) { p.setProperty('DAILY_PREV_SAID', String(prev.t)); log_('WARN', 'Daily job: the run at ' + Utilities.formatDate(new Date(prev.t), CONFIG.tz, 'HH:mm') + ' was stopped by Google after: ' + (prev.done.join(', ') || 'nothing') + ' (it then ran out of time)'); }
  function step(name, fn) {
    var a = new Date().getTime(), r = '';
    try { r = fn(); } catch (e) { r = 'failed: ' + String(e && e.message ? e.message : e).slice(0, 100); log_('WARN', name + ': ' + r); }
    done.push(name + ' ' + Math.round((new Date().getTime() - a) / 1000) + 's' + (typeof r === 'string' && r ? ' (' + r.slice(0, 80) + ')' : ''));
    p.setProperty('DAILY_PROGRESS', JSON.stringify({ t: t0, done: done, fin: false }));
  }
  step('gateway gaps', function () { var g = localGapsFill_(); try { var pr = localPrune_(new Date().getTime()); if (pr) g += '; cleared ' + pr + ' old gateway minutes'; } catch (ep) { /* tried again tomorrow */ } return g; });   // 17 Dec: the gateway's own minutes first, then SolisCloud for anything left
  step('solis gaps', function () { return solisGapsAuto_(); });   // first, so yesterday is scored on the full day
  step('score missing', function () { return 'scored ' + scoreMissingDays_(); });
  step('christmas', function () { return xmasSave_(new Date().getTime()); });
  step('evening correction', function () { loadBiasUpdate_(); });
  step('reconcile', function () { reconcile(); });
  step('octopus days', function () { if (prop_('OCTOPUS_API_KEY') && prop_('OCTOPUS_MPAN') && prop_('OCTOPUS_METER_SERIAL')) octopusDaysLoad(); });
  step('octopus export', function () { if (prop_('OCTOPUS_API_KEY')) octopusExportLoad(); });
  step('rates', function () { checkRates(); });
  step('blend', function () { blendLearn_(); });
  step('archive', function () { archiveDays_(); });
  step('battery gauge', function () { return gaugeBackfill_(); });
  step('battery model', function () { return battDaily_(); });
  step('data checks', function () { return dataDaily_(new Date().getTime()); });
  step('weather actual', function () { captureWeatherActual_(); });
  step('predbat collect', function () { return ghConfigured_() ? pullPredbat() : 'GitHub not set up'; });   // last: the slowest and least important
  // the Predbat send (about 2 minutes a day) runs from the half-hourly scoreboard job instead, one day at a time (predbatSendOne_)
  p.setProperty('DAILY_PROGRESS', JSON.stringify({ t: t0, done: done, fin: true }));
  log_('INFO', 'Daily job done in ' + Math.round((new Date().getTime() - t0) / 1000) + 's: ' + done.join(', '));
  p.setProperty('DAILY_OK', localDate_(new Date().getTime()));
}

/** The morning job can fail when Google is busy ("Too many simultaneous invocations"), and then nothing (archive copy, Octopus days, rates, blend
 *  learning) happens until the next morning. Called from each reading: if it has not finished today by 07:00, try again in a couple of minutes,
 *  at most once an hour. */
function dailyRetryIfDue_() {
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), today = localDate_(now), h = hourOf_(new Date(now));
  if (h < 7 || h >= 22 || p.getProperty('DAILY_OK') === today || now - Number(p.getProperty('DAILY_RETRY_AT') || 0) < 60 * 60e3) return;
  p.setProperty('DAILY_RETRY_AT', String(now));
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'dailyChecksRetry') ScriptApp.deleteTrigger(tr); });
  ScriptApp.newTrigger('dailyChecksRetry').timeBased().after(2 * 60e3).create();
}
function dailyChecksRetry() {
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'dailyChecksRetry') ScriptApp.deleteTrigger(tr); });
  return dailyChecks();
}

function weeklyLearn() { return jobRun_('weeklyLearn', weeklyLearnBody_); }
function weeklyLearnBody_() {
  try { tuneHedge(); } catch (e) { log_('ERROR', 'tuneHedge: ' + e.message); }
  try { prune_(); } catch (e2) { log_('WARN', 'prune: ' + e2.message); }
}

/** Delete old frozen forecasts and old raw readings; the Daily sheet keeps the results for good. */
function pruneOld_(name, days) {
  var sh = sheet_(name), last = sh.getLastRow(); if (last < 2) return;
  var cut = new Date().getTime() - days * 24 * 3600e3, times = sh.getRange(2, 1, last - 1, 1).getValues(), n = 0;
  while (n < times.length && new Date(times[n][0]).getTime() < cut) n++;
  if (n > 0) sh.deleteRows(2, n);
}
function prune_() {
  pruneOld_('Summerhouse', 180);
  pruneOld_('ReadingsHist', 120);
  pruneOld_('DayPacks', 400);
  pruneOld_('InverterSettings', 800);
  pruneOld_('RawHourly', 60);
  pruneOld_('BlendForecasts', 120);
  var cutoff = new Date().getTime() - CONFIG.shadow.keepForecastDays * 24 * 3600e3;
  pruneOld_('Runs', 30);
  ['Forecasts', 'Plans', 'PVCheck', 'SolcastSnaps', 'RoofForecasts', 'RoofCheck'].forEach(function (name) {
    var sh = sheet_(name), last = sh.getLastRow();
    if (last < 2) return;
    var times = sh.getRange(2, 1, last - 1, 1).getValues(), n = 0;
    while (n < times.length && new Date(times[n][0]).getTime() < cutoff) n++;
    if (n > 0) sh.deleteRows(2, n);
  });
}


/** Sends Predbat one finished day to replay, from the half-hourly scoreboard run that is not scoring (each day takes about 2 minutes to prepare,
 *  too long for the overnight job). Daytime only, and only while there are days it has not had. */
function predbatSendOne_(now) {
  try {
    var h = Number(Utilities.formatDate(now, CONFIG.tz, 'H')); if (h < 9 || h >= 21 || !ghConfigured_()) return;
    var p = PropertiesService.getScriptProperties(), st = parseJson_(p.getProperty('PRED_SEND_DAY'), {});
    if (st.none && now.getTime() - (st.at || 0) < 3 * 3600e3) return;   // nothing left to send: look again in 3 hours
    var r = pushPredbatInputs(1); p.setProperty('PRED_SEND_DAY', JSON.stringify({ at: now.getTime(), none: /^sent 0/.test(r), last: r }));
    if (!/^sent 0/.test(r)) { log_('INFO', 'Predbat: ' + r); return true; }
  } catch (e) { log_('WARN', 'Predbat send: ' + String(e.message).slice(0, 120)); }
  return false;
}

/** Pure: the newest scored day (status ok, within maxDays of today) that has no gap breakdown yet, or null. daily = [[date, status, ...]], have = { date: true }. */
function helmGapsNext_(daily, have, today, maxDays) {
  var lo = localDate_(dayStartMs_(today) - maxDays * 86400e3), best = null;
  (daily || []).forEach(function (r) {
    var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10);
    if (r[1] !== 'ok' || d >= today || d < lo || have[d]) return;
    if (!best || d > best) best = d;
  });
  return best;
}

/**
 * Works out where Helm lost money on one finished day (the three gap replays), from the spare half-hour scoreboard run when Predbat has nothing to
 * send, 09:00 to 21:00. Helm's own cost, hindsight and Solis come from that day's Daily row, so only the three replays run here (about 3 minutes).
 */
function helmGapsFillOne_(now) {
  try {
    var h = Number(Utilities.formatDate(now, CONFIG.tz, 'H')); if (h < 9 || h >= 21) return false;
    var have = {}, gs = sheet_('HelmGaps'), gl = gs.getLastRow();
    if (gl > 1) gs.getRange(2, 1, gl - 1, 1).getValues().forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = true; });
    var dsh = sheet_('Daily'), dl = dsh.getLastRow(); if (dl < 2) return false;
    // days the one-off replay re-scored (HELMGAP_REDO) are worked out again, at most 3 a day (each takes about 2 minutes of Google's 90)
    var redo = parseJson_(PropertiesService.getScriptProperties().getProperty('HELMGAP_REDO'), []), cnt = parseJson_(PropertiesService.getScriptProperties().getProperty('HELMGAP_DAYN'), {}), today0 = localDate_(now.getTime());
    if (cnt.d === today0 && cnt.n >= 3) return false;
    redo.forEach(function (x) { delete have[x]; });
    Object.keys(LEARN_SKIP).forEach(function (x) { have[x] = true; });   // days Helm takes nothing from (Christmas.gs)
    var daily = dsh.getRange(2, 1, dl - 1, 15).getValues(), d = helmGapsNext_(daily, have, today0, redo.length ? 21 : 3);
    if (!d) return false;
    PropertiesService.getScriptProperties().setProperty('HELMGAP_DAYN', JSON.stringify({ d: today0, n: (cnt.d === today0 ? cnt.n : 0) + 1 }));
    var row = daily.filter(function (r) { return (r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)) === d; })[0];
    var start = dayStartMs_(d), inp = dayInputs_(start, nextDayStartMs_(start)), fc = makeForecastAt_(inp.snaps, inp.act.slots, inp.ctx), over = plannerOverrides_(), p = plannerParams_(over);
    var slots = inp.act.slots, n = slots.length; if (!n || inp.act.socPct[0] === null) return false;
    var cash = 0; slots.forEach(function (s) { cash += s.importKwh * s.imp - s.exportKwh * s.exp - (s.toCarKwh || 0) * s.imp; });
    var sb = p.standbyKw || 0, simSlots = sb ? slots.map(function (x) { return Object.assign({}, x, { load: x.load + sb }); }) : slots;
    var soc0 = battKwhAtPct_(p, inp.act.socPct[0]), M = scoreMachine_(slots, simSlots, inp.act.socPct, soc0, over, cash), resid = M.resid;   // as in scoreWindow_
    var g = scoreGaps_(simSlots, soc0, over, M.phys, fc.at, p); Object.keys(g).forEach(function (k) { g[k] += resid; }); g.helm = Number(row[12]);
    helmGapSave_(d, { gaps: g, costP: { perfect: Number(row[13]), solis: Number(row[11]) } });
    log_('INFO', 'Helm gap breakdown worked out for ' + d + '.');
    if (redo.indexOf(d) >= 0) PropertiesService.getScriptProperties().setProperty('HELMGAP_REDO', JSON.stringify(redo.filter(function (x) { return x !== d; })));
    return true;
  } catch (e) { log_('WARN', 'Helm gap breakdown: ' + String(e.message).slice(0, 120)); return false; }
}

/** Keep each scored day's battery gauge fit (17 Dec 2026) in GAUGE_DAYS, the last 40 days, for gaugeLearned_ (the planner's battery). */
function gaugeDaySave_(dateStr, g) {
  if (skipDay_(dateStr)) return;   // a day Helm takes nothing from (Christmas.gs)
  var p = PropertiesService.getScriptProperties(), all = parseJson_(p.getProperty('GAUGE_DAYS'), {}) || {}, r = function (v, d) { return v === null || v === undefined ? null : Math.round(v * Math.pow(10, d)) / Math.pow(10, d); };
  all[dateStr] = { t: dayStartMs_(dateStr), ok: !!g.ok, etaC: r(g.etaC, 4), etaD: r(g.etaD, 4), dKwh: r(g.dKwh, 3), dropPct: r(g.dropPct, 2), cKwh: r(g.cKwh, 3), risePct: r(g.risePct, 2), floorPct: g.floorPct };
  if (g.dEs !== undefined) { all[dateStr].dEs = r(g.dEs, 3); all[dateStr].cEs = r(g.cEs, 3); all[dateStr].cv = 1; }   // measured along the learned gauge curve
  var keys = Object.keys(all).sort(); while (keys.length > 40) delete all[keys.shift()];
  p.setProperty('GAUGE_DAYS', JSON.stringify(all));
}

/** Once, until 5 days are learned: work out the gauge fit for each of the last 21 finished days from their readings (no replay), so the planner's
 *  battery is calibrated straight away rather than three weeks after 17 Dec 2026. Stops after about a minute; the next run carries on. */
function gaugeBackfill_() {
  var p = PropertiesService.getScriptProperties(), all = parseJson_(p.getProperty('GAUGE_DAYS'), {}) || {}, now = new Date().getTime(), t0 = now, done = 0;
  var curveNow = !!plannerOverrides_().gaugeCurve;
  if (Object.keys(all).filter(function (k) { return all[k].ok && (!curveNow || all[k].cv); }).length >= 5) return 'learned';
  if (curveNow) Object.keys(all).forEach(function (k) { if (!all[k].cv) delete all[k]; });   // half-hour fits made before the curve existed are redone along it
  var cap = plannerOverrides_().capKwh || CONFIG.planner.capKwh;
  for (var k = 1; k <= 21; k++) {
    if (new Date().getTime() - t0 > 60e3) break;
    var ds = localDate_(now - k * 86400e3); if (all[ds] || skipDay_(ds)) continue;
    try { var st = dayStartMs_(ds), inp = dayInputs_(st, nextDayStartMs_(st)), pc = plannerParams_(plannerOverrides_()); if (inp && inp.act && inp.act.coverage >= 0.8) { gaugeDaySave_(ds, gaugeFit_(inp.act.slots, inp.act.socPct, cap, 0.5, pc.gaugeCurve ? pc : null)); all = parseJson_(p.getProperty('GAUGE_DAYS'), {}) || {}; done++; } } catch (e) { /* skip a day it cannot read */ }
  }
  return 'filled ' + done;
}
