/**
 * Logger.gs - the 30-minute heartbeat. SHADOW MODE: it reads, logs and plans,
 * and sends nothing to the inverter.
 *
 * Sheets (created by setup()):
 *   Readings    one row per tick of Solis readings, including the daily energy counters
 *   Prices      Agile Outgoing prices, logged even before export is switched on
 *   Plans       one row per tick: what the planner would do now, and the 48 h cost
 *   PlanLatest  the full latest plan, slot by slot (the phone app and Excel read this)
 *   PVCheck     forecast vs actual solar each tick; the learner reads this
 *   Forecasts   our solar and load forecasts SAVED AT THE TIME, so replays use no hindsight
 *   Daily       one scored row per finished day: Solis AI as it ran, ours replayed, perfect, plain fill
 *   Tuning      every change the weekly self-tuning made, and what it was based on
 *   Reconcile   Solis's import counter against the Octopus meter, once Octopus data has arrived
 *   Rates       daily check of the tariff rates in Config against Octopus's public rates
 *   Raw         the first raw Solis responses, for checking field names
 *   Log         errors and notes
 */

function sheet_(name) {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(name);
  if (sh) return sh;
  try { return ss.insertSheet(name); }
  catch (e) { var again = ss.getSheetByName(name); if (again) return again; throw e; }   // two requests made it at the same moment: use the one that won
}
var READINGS_HEAD = ['time', 'soc_pct', 'pv_kw', 'ac_kw', 'load_kw', 'grid_kw', 'batt_kw', 'pv_today_kwh', 'import_today_kwh', 'export_today_kwh', 'load_today_kwh', 'charge_today_kwh', 'discharge_today_kwh'];
function rawSheet_() { return sheet_('Raw'); }

function setup() {
  var heads = {
    Readings: READINGS_HEAD,
    ReadingsHist: READINGS_HEAD,
    DayPacks: ['date', 'made', 'json'],
    TariffScan: ['made', 'json'],
    TariffLog: ['made', 'json'],
    UsageDaily: ['day_start_ms', 'import_kwh', 'export_kwh', 'solar_kwh', 'house_use_kwh', 'coverage'],
    ShControl: ['time', 'date', 'block', 'wanted_c', 'heater_was_c', 'result'],
    ZappiHours: ['date_utc', 'hour_utc', 'boost_kwh (grid)', 'divert_kwh (spare solar)'],
    ZappiPaid: ['date_utc', 'kwh_paid', 'pence_paid', 'paid_at_ms'],
    CarLog: ['time_ms', 'car (billy or dad)', 'battery_pct', 'odometer_miles'],
    PriceOutlook: ['from_month (YYYY-MM)', 'price_level_vs_today_pct', 'note'],
    OtherExports: ['name', 'p_per_kwh_exported', 'needs_import_from (octopus, edf, eonnext or any)'],
    OtherTariffs: ['name', 'standing_p_per_day', 'day_p_per_kwh', 'night_p_per_kwh (optional)', 'night_from_hour', 'night_to_hour', 'term_months'],
    Prices: ['slot_start', 'export_p_kwh_inc_vat', 'fetched_at'],
    Plans: ['time', 'soc_kwh', 'now_action', 'now_batt_kw', 'now_grid_kw', 'cost_48h_p', 'exp_price_now', 'imp_price_now', 'pv_fc_next6h_kwh', 'export_enabled'],
    PlanLatest: ['slot_start', 'action', 'batt_kw', 'grid_kw', 'soc_kwh', 'load_kw', 'pv_kw', 'import_p', 'export_p'],
    PVCheck: ['time', 'forecast_kw_uncalibrated', 'actual_pv_kw', 'soc_pct'],
    Forecasts: ['slot_start_ms', 'made', 'hedge', 'pv_kw_json', 'load_kw_json'],
    Daily: DAILY_HEAD,
    Tuning: ['time', 'what', 'old', 'new', 'basis'],
    SolisHistory: HIST_HEAD,
    Runs: RUNS_HEAD,
    OctopusDays: OCT_HEAD,
    OctopusExport: OCTX_HEAD,
    BrightDays: BRIGHT_HEAD,
    Summerhouse: SH_HEAD,
    Reconcile: ['date', 'meter_import_kwh', 'solis_import_kwh', 'diff_pct', 'meter_cost_p'],
    Predbat: PREDBAT_HEAD,
    SolcastSnaps: SOLCAST_HEAD,
    ForecastCompare: COMPARE_HEAD,
    Rates: ['checked', 'tariff', 'config_night_p', 'octopus_night_p', 'config_day_p', 'octopus_day_p', 'result'],
    PVDetail: PVDETAIL_HEAD,
    RawHourly: RAWHOURLY_HEAD,
    WeatherFc: WXFC_HEAD,
    WeatherActual: WXACT_HEAD,
    InverterSettings: SETTINGS_HEAD,
    WeatherModels: WXMOD_HEAD,
    BlendForecasts: BLENDFC_HEAD,
    BlendScores: BLENDSCORE_HEAD,
    RoofForecasts: ['slot_start_ms', 'made', 'east_kw_json', 'west_kw_json'],
    RoofCheck: ['time', 'east_fc_uncal_kw', 'west_fc_uncal_kw', 'east_actual_kw', 'west_actual_kw', 'soc_pct'],
    Notes: NOTES_HEAD,
    Raw: ['time', 'json'],
    Log: ['time', 'level', 'message']
  };
  Object.keys(heads).forEach(function (n) {
    var sh = sheet_(n);
    if (sh.getLastRow() === 0) { sh.getRange(1, 1, 1, heads[n].length).setValues([heads[n]]).setFontWeight('bold'); sh.setFrozenRows(1); }
  });
  Logger.log('Sheets ready. Next: add Script Properties, run testSolis, then installTriggers.');
}

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(CONFIG.readEveryMin).create();      // read the inverter; plan once per half hour
  ScriptApp.newTrigger('scoreToday').timeBased().everyMinutes(30).create();                 // live "today so far" scoreboard
  ScriptApp.newTrigger('closeDay').timeBased().everyDays(1).atHour(0).nearMinute(20).create();   // score yesterday for good
  ScriptApp.newTrigger('dailyChecks').timeBased().everyDays(1).atHour(6).nearMinute(40).create(); // Octopus meter reconcile + rate check
  [6, 10, 15, 21].forEach(function (h) { ScriptApp.newTrigger('solcastFetch').timeBased().everyDays(1).atHour(h).nearMinute(5).create(); });   // Solcast forecasts (no-op without a key)
  ScriptApp.newTrigger('tariffPeriodic').timeBased().everyHours(1).create(); PropertiesService.getScriptProperties().setProperty('TARIFF_TRIGGER', 'hourly');   // hourly check: re-runs the tariff comparison only when something it depends on changed
  ScriptApp.newTrigger('weeklyLearn').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).create(); // self-tuning + tidy-up
  if (onServer_()) ScriptApp.newTrigger('helmReplan').timeBased().everyMinutes(5).create();           // Dad's server only: Helm re-plans from the gateway's live reading (dry run)
  if (onServer_()) ScriptApp.newTrigger('notifyTick').timeBased().everyMinutes(5).create();
  if (onServer_()) ScriptApp.newTrigger('brightTick').timeBased().everyHours(1).create();          // Dad's server only: Bright smart-meter half-hours (Bright.gs; nothing without the login)
  if (onServer_()) ScriptApp.newTrigger('battery2Tick').timeBased().everyMinutes(15).create();       // Dad's server only: replays finished days with a second battery (Battery2.gs)          // Dad's server only: phone notifications (gateway, logger, battery, car)
  Logger.log('Triggers installed: read every ' + CONFIG.readEveryMin + ' min, scoreboard every 30 min, plus daily and weekly jobs.');
}

function log_(level, msg) { sheet_('Log').appendRow([new Date(), level, String(msg).slice(0, 500)]); }

function alert_(subject, body) {
  var to = prop_('ALERT_EMAIL');
  if (to) MailApp.sendEmail(to, '[Solar controller] ' + subject, body);
  try { notify_(subject, String(body || '').split('\n')[0], 'alert'); } catch (en) { /* notifications are extra: the email has gone */ }   // 18 Dec 2026: on the server, a phone notification too
}

/** One-off settings Billy has confirmed (each runs once). 1 Dec 2026: Octopus pays for exporting grid-charged battery energy on Dad's tariff.
 *  2 Dec 2026: Billy asked for the summerhouse plug schedule to go on (the door switch works); standby measured at about 11-20 W, in use 26 W and up. */
function settingsOnce_() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('ONCE_PLUG_IPS') !== '1') { p.setProperty('ONCE_PLUG_IPS', '1'); if (!p.getProperty('PLUG_IPS')) p.setProperty('PLUG_IPS', 'Summerhouse Heater=192.168.68.57, Billy Summerhouse Plugs=192.168.68.65, Dad Summerhouse Plugs=192.168.68.66, Dish Washer=192.168.68.75'); }   // 18 Dec 2026: Billy reserved these in the Deco app
  if (p.getProperty('ONCE_PLUG_IDLE3') !== '1') { p.setProperty('PLUG_IDLE_W', 'Dad Summerhouse Plugs=20, Billy Summerhouse Plugs=40'); p.setProperty('ONCE_PLUG_IDLE2', '1'); p.setProperty('ONCE_PLUG_IDLE3', '1'); log_('INFO', 'Summerhouse plugs: standby limits set per plug (Dad 20 W, Billy 40 W).'); }
  if (p.getProperty('ONCE_REDO_1223B') !== '1') { p.setProperty('ONCE_REDO_1223B', '1'); var rd = parseJson_(p.getProperty('DAY_REDO'), []) || []; rd.push('2026-12-23'); p.setProperty('DAY_REDO', JSON.stringify(rd)); }   // 27 Dec 2026: what it sold was counted twice (2.15 kWh against the meter's 1.05), found by the separate checker
  if (p.getProperty('ONCE_REDO_1225') !== '1') { p.setProperty('ONCE_REDO_1225', '1'); p.setProperty('DAY_REDO', '["2026-12-25"]'); }   // 26 Dec 2026: its solar counted 4 kWh twice (counterDip_, Score.gs)
  if (p.getProperty('ONCE_XMAS26') !== '1') {   // 26 Dec 2026: Christmas kept apart from here on; ordinary evenings go back to the correction they had on 20 December
    p.setProperty('ONCE_XMAS26', '1'); var lb26 = parseJson_(p.getProperty('LOAD_BIAS'), null); if (lb26 && !lb26.nr) { lb26.nr = 0.998; lb26.upto = '2026-12-20'; p.setProperty('LOAD_BIAS', JSON.stringify(lb26)); }
    try { usageRowDrop_('2026-12-25'); } catch (eu) { /* the yearly estimate's copy of 25 December held the solar that was counted twice */ }
    try { xmasSave_(new Date().getTime()); } catch (ex26) { /* the daily job keeps them */ }
  }
  if (p.getProperty('ONCE_PREDBAT_RESET') !== '1') {   // 3 Dec 2026: the Predbat replay was reworked (battery selling, car pricing): forget the old results so the days are replayed
    p.setProperty('ONCE_PREDBAT_RESET', '1'); p.deleteProperty('PRED_ETA_SENT');
    try { var shp = sheet_('Predbat'); if (shp.getLastRow() > 1) shp.getRange(2, 1, shp.getLastRow() - 1, shp.getLastColumn()).clearContent(); } catch (epr) { /* optional */ }
    log_('INFO', 'Predbat head-to-head reset: finished days will be replayed with the reworked comparison.');
  }
  if (p.getProperty('ONCE_PLUG_IDLE2') !== '1') { p.setProperty('PLUG_IDLE_W', 'Dad Summerhouse Plugs=20, Billy Summerhouse Plugs=60'); p.setProperty('ONCE_PLUG_IDLE2', '1'); log_('INFO', 'Summerhouse plugs: standby limits set per plug (Dad 20 W, Billy 60 W).'); }
  if (p.getProperty('ONCE_PLUG_AUTO') !== '1') { p.setProperty('PLUG_AUTO', 'true'); p.setProperty('PLUG_IDLE_W', '20'); p.setProperty('ONCE_PLUG_AUTO', '1'); log_('INFO', 'Summerhouse plugs: automatic switching turned on (off after 17:00 and at weekends once under 20 W for 20 minutes, on at 08:00 on working days).'); }
  if (p.getProperty('ONCE_EDF_WAIT') !== '1') {   // 30 Dec 2026, Billy: "it won't switch straight away, it's got a variable period then it switches"; "Export I haven't done anything with yet". He had entered EDF the day before, when the app had no way to say that
    var edV = deals_(), edD = '2027-01-01', edS = tariffRead_(), edE = edV.imp.filter(function (e) { return e.from === edD && !e.then; })[0];
    if (edE) dealsSave_(dealsClean_({ imp: dealPut_(edV.imp, dealWithWait_(edE, null, edfStandard_(edS))), exp: edV.exp.length ? edV.exp : [{ from: edD, saved: '2026-12-30', name: 'No export deal', sid: '', kind: 'none', p48: null, pays: 'solar', term: 0 }] }));
    if (edE) log_('INFO', 'EDF from 1 January: Standard Variable first, then ' + edE.name + ' once EDF reads the meter. No export deal yet.');
    p.deleteProperty('ONCE_EDF_2027'); p.setProperty('ONCE_EDF_WAIT', '1');
  }
  if (p.getProperty('ONCE_EDF_JAN') !== '1') {   // 31 Dec 2026: EDF's one price from 1 January had been saved at December's 26.6p; its own list says 33.052p from that day
    var ejV = deals_(), ejE = ejV.imp.filter(function (e) { return e.from === '2027-01-01' && e.code === CONFIG.edfStandard.code && e.p48[0] < 30; })[0];
    if (ejE) { dealsSave_({ imp: dealPut_(ejV.imp, Object.assign({}, ejE, { p48: tyFlat_(CONFIG.edfStandard.p), standing: CONFIG.edfStandard.standing, saved: '2026-12-31' })), exp: ejV.exp }); log_('INFO', 'EDF Standard Variable from 1 January corrected to ' + CONFIG.edfStandard.p + 'p.'); }
    p.setProperty('ONCE_EDF_JAN', '1');
  }
  if (p.getProperty('ONCE_EDF_STAND') !== '1') {   // 1 Jan 2027: EDF's letter to Dad: 33.052p and 51.756p a day. The saved standing charge (60.621p) was for another way to pay
    var esV = deals_(), esN = 0, esI = esV.imp.map(function (e) { if (e.code !== CONFIG.edfStandard.code || e.from < '2027-01-01' || e.from > '2027-03-31') return e; esN++; return Object.assign({}, e, { standing: CONFIG.edfStandard.standing, letter: true }); });
    if (esN) { dealsSave_({ imp: esI, exp: esV.exp }); log_('INFO', 'EDF Standard Variable: standing charge corrected to ' + CONFIG.edfStandard.standing + 'p a day, from EDF\'s letter.'); }
    p.setProperty('ONCE_EDF_STAND', '1');
  }
  if (p.getProperty('ONCE_BROWN_EXPORT') !== '1') { p.setProperty('BROWN_EXPORT_OK', 'true'); p.setProperty('ONCE_BROWN_EXPORT', '1'); log_('INFO', 'Grid-charged export paid: turned on (Octopus pays for it on this tariff).'); }
}

/** One-off (2 Dec 2026): replay every finished day we hold saved forecasts for (back to late October), with the car taken out of export
 *  (the zappi is outside the inverter's grid sensor), Helm limited to what the inverter can carry out, and where it lost money (HelmGaps).
 *  One day per reading, overnight only. Progress in HELMFIX4: {left:[dates], total} or 'done'. */
/** One-off: the saved day pictures from 28 November on were built before the car was taken out of export; drop them so they rebuild when next opened. */
function dayPicsCarOnce_() {
  var p = PropertiesService.getScriptProperties(); if (p.getProperty('DAYPIC_CAR1') === '1') return;
  p.setProperty('DAYPIC_CAR1', '1');
  var t = dayStartMs_('2026-11-28'), today = dayStartMs_(localDate_(new Date().getTime()));
  for (; t <= today; t = nextDayStartMs_(t)) dayCacheDrop_(localDate_(t + 12 * 3600e3));
}

var HELMFIX_KEY = 'HELMFIX6';   // 11 Dec 2026: replayed again with holds by day when the evening export pays and the battery's real current limit (HELMFIX5, 3 Dec: the 5p trade margin)
function carFixOnce_() {
  var p = PropertiesService.getScriptProperties(), st = p.getProperty(HELMFIX_KEY);
  if (st === 'done') return;
  // Each day takes a minute or two of Google's time, and the app must stay inside Google's daily limit: so one day per reading, overnight only (22:00-06:30).
  var hr = hourOf_(new Date()); if (hr >= 6.5 && hr < 22) return;
  if (!st) {
    try { if (String(prop_('ZAPPI_KEY', '') || '').trim()) zappiCapture_(new Date(), 35); } catch (ez) { log_('WARN', 'Replay: zappi history ' + String(ez.message).slice(0, 80)); }
    var fsh = sheet_('Forecasts'), first = fsh.getLastRow() >= 2 ? new Date(fsh.getRange(2, 1).getValue()).getTime() : 0;
    var today = dayStartMs_(localDate_(new Date().getTime())), from = Math.max(first || today, today - 10 * 86400e3), days = [];   // 3 Dec: last 10 days only (Google's daily allowance)
    for (var t = dayStartMs_(localDate_(from + 12 * 3600e3)); t < today; t = nextDayStartMs_(t)) days.push(localDate_(t + 12 * 3600e3));
    p.setProperty(HELMFIX_KEY, JSON.stringify({ left: days, total: days.length })); return;
  }
  var nightKey = localDate_(new Date().getTime() - 12 * 3600e3), nt = parseJson_(p.getProperty('HELMFIX_NIGHT'), {});
  if (nt.night === nightKey && nt.n >= 3) return;   // at most 3 days a night: each takes 1-5 minutes of Google's 90 a day
  var S = parseJson_(st, { left: [], total: 0 }), left = S.left || [], lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return;
  p.setProperty('HELMFIX_NIGHT', JSON.stringify({ night: nightKey, n: (nt.night === nightKey ? nt.n : 0) + 1 }));
  UNLOCK_OURS_ = true; REPLAY_NO_GAPS_ = true;   // how every run is priced has changed, so our own result is re-run too (same saved forecasts, nothing learned later)
  try { for (var k = 0; k < 1 && left.length; k++) { var d = left.shift(); try { scoreDay_(d); dayCacheDrop_(d); var rd = parseJson_(p.getProperty('HELMGAP_REDO'), []); if (rd.indexOf(d) < 0) rd.push(d); p.setProperty('HELMGAP_REDO', JSON.stringify(rd)); } catch (e) { log_('WARN', 'Replay ' + d + ': ' + String(e.message).slice(0, 100)); } } }
  finally { UNLOCK_OURS_ = false; REPLAY_NO_GAPS_ = false; lock.releaseLock(); }
  p.setProperty(HELMFIX_KEY, left.length ? JSON.stringify({ left: left, total: S.total }) : 'done');
  if (!left.length) { try { cacheDropBig_('log'); } catch (e2) { /* none */ } log_('INFO', 'Replayed ' + S.total + ' past days for Helm (holds by day when the evening export pays, the battery\'s real current limit).'); }
}

/** Time one step of a reading (ms), so the slow ones can be found. Kept for the last 12 readings in TICK_PROFILE and shared in the state copy. */
var PROF_ = null;
function prof_(name, fn) { var t0 = new Date().getTime(); try { return fn(); } finally { if (PROF_) PROF_[name] = (PROF_[name] || 0) + new Date().getTime() - t0; } }
function profSave_() {
  try { var p = PropertiesService.getScriptProperties(), all = parseJson_(p.getProperty('TICK_PROFILE'), []); all.push([new Date().getTime(), PROF_]); p.setProperty('TICK_PROFILE', JSON.stringify(all.slice(-12))); } catch (e) { /* timing is optional */ }
  PROF_ = null;
}

function tick() {
  PROF_ = {};
  try { settingsOnce_(); } catch (eo) { /* settings stay as they were */ }
  try { prof_('shNudge', summerhouseNudgeEarly_); } catch (en) { /* the heater is read later anyway */ }
  var r = prof_('reading', function () { return jobRun_('tick', tickBody_, function () { return Number(PropertiesService.getScriptProperties().getProperty('FAILS') || 0) === 0; }); });
  prof_('plugs', tapoCaptureSafe_); prof_('summerhouse', summerhouseSampleSafe_);   // plug copy first, so the heater plug check sees this reading's plugs
   prof_('plugRules', plugCtlTick_); prof_('washer', washerCaptureSafe_); prof_('zappiMode', zappiStatusSafe_); prof_('axle', axleCaptureSafe_); try { prof_('carBatt', carBattBackfill_); } catch (ecb) { /* one-off */ } try { dayPicsCarOnce_(); prof_('carFix', carFixOnce_); } catch (ecf) { /* one-off, tried again next reading */ } try { dailyRetryIfDue_(); } catch (edr) { /* tried again next reading */ }
  try { prof_('warm', warmCaches_); } catch (e) {}
  try { prof_('heartbeat', heartbeatIfDue_); } catch (ehb) { /* the outside watchdog notices a missing heartbeat */ }
  profSave_();
  return r;
}
function tickBody_() {
  try { pvMorningKeep_(new Date().getTime()); } catch (epm) { /* tried again next time */ }   // 24 Dec 2026: this morning's solar forecast, kept before the sun is up
  try { prof_('housekeeping', function () { ensureRescore_(); ensureLossFit_(); }); } catch (e00) { /* a rescore problem must never stop a reading */ }
  try { ensureDailyScan_(); } catch (e0) { /* trigger housekeeping must never stop a reading */ }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) { try { log_('WARN', 'Reading skipped: another job held the lock for over 20 s'); } catch (el) { /* logging is optional */ } return; }
  var props = PropertiesService.getScriptProperties();
  try {
    var now = new Date();
    var reading = null;
    try { reading = prof_('solis', readSolis_); prof_('save', function () { logReading_(now, reading); }); props.setProperty('FAILS', '0'); try { captureReading_(now, reading); } catch (ec) { log_('WARN', 'capture: ' + String(ec.message).slice(0, 120)); } }
    catch (e) {
      var lrG = null; try { lrG = localRecent_(now.getTime()); } catch (eg0) { lrG = null; }
      fail_('Solis read failed: ' + e.message + (lrG ? ' (this reading came from campbell-gateway)' : ''), lrG ? 'WARN' : 'ERROR');   // 30 Dec 2026: a reading the gateway covered is a warning, not an error; it still counts towards the three-failures alert, because planning needs SolisCloud
      // 17 Dec 2026: SolisCloud down but campbell-gateway fresh: keep the 10-minute record going from the gateway (no planning from it yet)
      try { if (lrG) { var gm = {}; Object.keys(lrG.m).forEach(function (k) { gm[k] = lrG.m[k]; }); gm.acKw = null; logReading_(now, { m: gm, raw: { source: 'campbell-gateway' } }); } } catch (eg) { log_('WARN', 'gateway reading: ' + String(eg.message).slice(0, 120)); }
    }
    // Record the reading as soon as it is saved, so "latest reading" is true even if planning below is slow or fails.
    if (reading) props.setProperty('LAST_READING', JSON.stringify({ time: now.toISOString(), m: reading.m }));
    // Planning happens once per half hour; the other reads just feed the live counters.
    var slot = slotStart_(now), lastSlot = Number(props.getProperty('LAST_PLAN_SLOT') || 0);
    if (reading && reading.m.socPct !== null && slot !== lastSlot) {
      try {
        try { maybeRefreshPrices_(now); } catch (e2) { fail_('Price refresh failed: ' + e2.message); }
        prof_('plan', function () { runPlan_(now, reading.m, reading.raw); });
        try { prof_('wxModels', function () { captureWeatherModels_(now); }); } catch (em) { log_('WARN', 'weather models: ' + String(em.message).slice(0, 120)); }
        try { prof_('wxCopy', function () { captureWeatherForecast_(now); }); } catch (ew) { log_('WARN', 'weather copy: ' + String(ew.message).slice(0, 120)); }
        try { zappiCaptureIfDue_(now); } catch (ez) { log_('WARN', 'Zappi: ' + String(ez.message).slice(0, 120)); }
        try { tessieCaptureCars_(now); } catch (et) { log_('WARN', 'Tessie: ' + String(et.message).slice(0, 120)); }
        try { prof_('share', function () { stateShareIfDue_(now); }); } catch (es) { log_('WARN', 'state share: ' + String(es.message).slice(0, 120)); }
        try { captureWeatherActualIfDue_(now); } catch (ea) { log_('WARN', 'past weather: ' + String(ea.message).slice(0, 160)); }
        props.setProperty('LAST_PLAN_SLOT', String(slot));
      } catch (e3) { log_('ERROR', 'Planning failed (the reading itself was saved): ' + e3.message); }
    }
    try { prof_('archive', function () { archiveBackfillIfDue_(new Date()); }); } catch (eb) { log_('WARN', 'history copy: ' + String(eb.message).slice(0, 120)); }
    try { prof_('solis5', function () { solis5ArchiveIfDue_(new Date()); }); } catch (e5) { log_('WARN', 'Solis 5-minute copy: ' + String(e5.message).slice(0, 120)); }
    try { prof_('pvNow', function () { pvNowShareIfDue_(new Date()); }); } catch (ep) { log_('WARN', 'panel readings share: ' + String(ep.message).slice(0, 120)); }
    octopusCatchUp_(new Date().getTime());   // 21 Dec 2026: yesterday's Octopus meter day, as soon as Octopus has it (never throws)
    try { prof_('solarModel', function () { solarModelIfDue_(new Date()); }); } catch (em2) { log_('WARN', 'solar model: ' + String(em2.message).slice(0, 160)); }
  } finally { lock.releaseLock(); }
}

function fail_(msg, level) {
  log_(level || 'ERROR', msg);
  var props = PropertiesService.getScriptProperties();
  var n = Number(props.getProperty('FAILS') || 0) + 1;
  props.setProperty('FAILS', String(n));
  try { helmWatchTick_(new Date().getTime()); } catch (ewt) { /* the watchdog must never stop the reading job */ }
  if (n === 3) alert_('Three failed runs in a row', msg + '\nThe inverter keeps following its own schedule.');
}

function logReading_(now, r) {
  var m = r.m, sh = sheet_('Readings');
  sh.appendRow([now, m.socPct, m.pvKw, m.acKw, m.loadKw, m.gridKw, m.battKw, m.pvTodayKwh, m.importTodayKwh, m.exportTodayKwh, m.loadTodayKwh, m.chargeTodayKwh, m.dischargeTodayKwh]);
  var raw = sheet_('Raw');
  if (raw.getLastRow() < 6) raw.appendRow([now, JSON.stringify(r.raw)]); // keep the first few for field checking
}

function maybeRefreshPrices_(now) {
  var pm = priceMap_(), h = hourOf_(now);
  var currentMissing = pm[slotStart_(now)] === undefined;
  var due = currentMissing || (h >= 15.75 && !haveTomorrowPrices_(pm));
  if (due) { var n = refreshPrices_(); if (n) log_('INFO', 'Prices: added ' + n + ' half hours'); }
}

/**
 * The planner's inputs for now: 48 half hours of solar, house use, prices and the car, corrected for how the day is going. One source for the
 * half-hourly plan (runPlan_, which also saves what it believed for the scoring) and Helm's 5-minute re-plan on the server (helmReplan, quick:
 * nothing saved, and the half hour already under way counts only for the part still to come).
 */
function planInputs_(now, m, raw, quick) {
  if (!quick) try { pvRangesUpdate_(now.getTime()); } catch (epr) { /* optional: the fixed solar cases stand */ }
  var p = plannerOverrides_();
  var socKwh = battKwhAtPct_(plannerParams_(p), m.socPct);   // along the learned gauge curve when there is one (Battery.gs)
  var pv = solarForecast_(); if (!quick) logPvCheck_(now, pv, m);
  if (!quick) try { logRoofCheck_(now, pv, raw); } catch (erc) { /* roof learning is optional */ }
  var pvOurs = pv; try { pv = planPv_(pvOurs, now.getTime()); } catch (epb) { pv = pvOurs; }   // the planner runs on the blended forecast (Blend.gs)
  var loadAt = loadModel_(), pm = priceMap_(), typExp = typicalExport_(pm), axb = axleBonusFn_();
  var start = slotStart_(now), slots = [], hedge = learnedHedge_(), pvRaw = [], loadFc = [], carP = carPlan_(now.getTime());
  for (var k = 0; k < CONFIG.horizonSlots; k++) {
    var s = start + k * SLOT_MS, d = new Date(s);
    var rawPv = pv[s] === undefined ? 0 : pv[s], ld = loadAt(d);
    pvRaw.push(Math.round(rawPv * 1000) / 1000); loadFc.push(Math.round(ld * 1000) / 1000);
    slots.push({ t: s, load: ld, pv: rawPv * hedge, imp: importRate_(d), exp: (pm[s] !== undefined ? pm[s] : typExp(d)) + axb(s, now.getTime()), car: carP ? carP.at(s) : 0 });   // + Axle's £1/kWh in an announced export event
  }
  // Correct for how the day is really going (the same rule the scored replay uses): the last two hours' real house use and solar against what was
  // forecast for them, fading out over the next few hours. Then the running load on top, as everywhere else.
  var recent = []; try { recent = liveRecentFrom_(lastRows_('Readings', 7, start - 2.5 * 3600e3), lastRows_('Forecasts', 5, start - 6 * 3600e3), start); } catch (erc2) { recent = []; }
  var pvRaw0 = pvRaw.slice(), loadFc0 = loadFc.slice();
  if (recent.length) slots = adaptiveCorrect(slots, recent, { maxPvRatio: 2.2 });
  slots.forEach(function (x) { x.load += (p.standbyKw || 0); });
  // 21 Dec 2026: the current half hour is planned whole, also part way through it. Scaling it down to the part left (18-21 Dec) made the
  // planner round the last few minutes of every half hour to "do nothing" (less energy than one battery step), so Helm looked as if it let the
  // grid run the house at the day rate for 5 minutes in every half hour (Billy spotted it on the Helm page).
  var left = 1;
  return { left: left, p: p, socKwh: socKwh, pv: pv, pvOurs: pvOurs, start: start, slots: slots, hedge: hedge, carP: carP, recent: recent, pvRaw0: pvRaw0, loadFc0: loadFc0 };
}

function runPlan_(now, m, raw) {
  var I = planInputs_(now, m, raw, false), p = I.p, socKwh = I.socKwh, pv = I.pv, pvOurs = I.pvOurs, start = I.start, slots = I.slots, hedge = I.hedge, carP = I.carP, recent = I.recent, pvRaw0 = I.pvRaw0, loadFc0 = I.loadFc0;
  try { PropertiesService.getScriptProperties().setProperty('PLAN_ADAPT', JSON.stringify({ t: now.getTime(), n: recent.length, dLoad: recent.length ? Math.round(recent.reduce(function (a, r) { return a + r.load - r.loadFc; }, 0) / recent.length * 100) / 100 : 0 })); } catch (epa) { /* optional */ }
  // Save exactly what we believed right now. The scoring engine replays from these, so it can never use hindsight.
  sheet_('Forecasts').appendRow([start, now, hedge, JSON.stringify(pvRaw0), JSON.stringify(loadFc0)]);   // before the in-day correction: the replay applies it itself
  try { var cpk = 0; slots.forEach(function (x) { cpk += (x.car || 0) * 0.5; }); PropertiesService.getScriptProperties().setProperty('CAR_PLAN', JSON.stringify(carP ? { t: now.getTime(), kwh: Math.round(cpk * 10) / 10, chance: Math.round(carP.chance * 100) / 100, usualKwh: Math.round(carP.nightKwh * 10) / 10, nights: carP.nights, basis: carP.basis, needKwh: carP.needKwh } : { t: now.getTime(), none: true })); } catch (ecp) { /* display only */ }
  try { saveRoofForecasts_(start, now, pv); } catch (esr) { /* roof forecasts are optional */ }
  try { saveBlend_(start, now, pvOurs); } catch (esb) { /* the blend is optional */ }
  planFinish_(now, m, I, false);
}

/** The plan itself from planInputs_: the latest plan (PlanLatest), Helm's dry-run commands and safety record, and the status line. The half-hourly
 *  plan also adds its row to Plans; the 5-minute re-plan doesn't, so that record stays one row a half hour. Returns the plan. */
function planFinish_(now, m, I, quick) {
  var p = I.p, socKwh = I.socKwh, pv = I.pv, slots = I.slots, hedge = I.hedge;
  var pl = planRobust(slots, socKwh, p), first = pl.slots[0], PP = plannerParams_(p), lab = classify(slots[0], first, PP);
  var fc6 = 0; for (var i = 0; i < 12; i++) fc6 += slots[i].pv * 0.5;
  if (!quick) sheet_('Plans').appendRow([now, socKwh, lab, first.b, first.g, pl.costP, slots[0].exp, slots[0].imp, fc6, p.exportEnabled]);
  var rows = pl.slots.map(function (r, i) {
    return [new Date(r.t), classify(slots[i], r, PP), r.b, r.g, r.soc, slots[i].load, slots[i].pv, slots[i].imp, slots[i].exp];
  });
  var latest = sheet_('PlanLatest');
  latest.getRange(2, 1, Math.max(latest.getLastRow(), 2), 9).clearContent();
  latest.getRange(2, 1, rows.length, 9).setValues(rows);
  try { helmSafetyRun_(now.getTime(), m, pl.slots.map(function (r, i) { return { t: r.t, a: classify(slots[i], r, PP), b: r.b, g: r.g, soc: r.soc, load: slots[i].load, pv: slots[i].pv, imp: slots[i].imp, exp: slots[i].exp }; })); } catch (ehs) { /* the safety record is never allowed to stop a plan */ }   // g and exp: without them helmHoldRule_ turned every daytime hold into self-use (audit 16 Dec 2026)
  var sell = null;
  try { sell = planSell(slots, socKwh, p, CONFIG.planner.exportDailyKwh); } catch (e) { log_('WARN', 'Sell plan: ' + e.message); }
  PropertiesService.getScriptProperties().setProperty('STATUS', JSON.stringify({
    sell: sell,
    time: now.toISOString(), socPct: m.socPct, socKwh: socKwh, action: lab, battKw: first.b, gridKw: first.g,
    costP: pl.costP, exportEnabled: p.exportEnabled, mode: 'SHADOW', pvCal: pv.__cal, hedge: hedge, replan: quick ? 'every 5 minutes (server)' : null
  }));
  return { pl: pl, lab: lab };
}

/**
 * Helm's re-plan every 5 minutes (18 Dec 2026), on Dad's server only, from the gateway's live reading: the same planner and the same dry-run
 * safety check as the half-hourly plan, so the app's Helm page and plan stay current between half hours. Writes nothing to the inverter.
 * Each run also records Helm's choice for now beside what the inverter (Solis AI) is actually doing (HelmVsInverter), to judge Helm before
 * it is ever given control.
 */
function helmReplan() {
  if (!onServer_()) return;
  var now = new Date(), nowMs = now.getTime(), props = PropertiesService.getScriptProperties();
  var lr = localRecent_(nowMs); if (!lr || lr.m.socPct === null || lr.m.socPct === undefined) return;   // no fresh gateway reading: the half-hourly plan carries on
  if (nowMs - slotStart_(now) < 4 * 60e3) return;                                                    // the half-hourly plan has just run (or is about to)
  var lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return;
  try {
    var I = planInputs_(now, lr.m, { source: 'campbell-gateway' }, true), r = planFinish_(now, lr.m, I, true);
    props.setProperty('HELM_REPLAN', JSON.stringify({ at: nowMs, socPct: lr.m.socPct, action: r.lab }));
    var sent = parseJson_(props.getProperty('HELM_SENT'), null), win = null;
    ((sent && sent.windows) || []).forEach(function (w) { if (w.from <= nowMs && w.to > nowMs) win = w; });
    var st = parseJson_(props.getProperty('LOCAL_SETTINGS'), null), S0 = st && st.s ? st.s : {};
    var sh = sheet_('HelmVsInverter'); if (sh.getLastRow() < 1) sh.appendRow(['time', 'soc_pct', 'helm_action', 'helm_batt_kw', 'helm_slot', 'inverter_mode', 'inverter_reserve_pct', 'actual_batt_kw', 'actual_grid_kw']);
    sh.appendRow([now, lr.m.socPct, r.lab, Math.round(r.pl.slots[0].b / (I.left || 1) * 100) / 100,   // 21 Dec 2026: as power (the first half hour is only the part still to come)
       win ? win.kind + (win.kw ? ' ' + win.kw + ' kW' : '') : 'self-use', S0.modeBits ? Object.keys(S0.modeBits).filter(function (k) { return S0.modeBits[k]; }).join(' + ') : '', S0.reserveSoc !== undefined ? S0.reserveSoc : '', lr.m.battKw, lr.m.gridKw]);
  } catch (e) { try { log_('WARN', 'Helm re-plan: ' + String(e.message).slice(0, 160)); } catch (e2) { /* nothing more */ } }
  finally { lock.releaseLock(); }
}


/** Pure: the last four finished half hours, real house use and solar against what was forecast for them at the time.
 *  reads = Readings rows [time, soc, pv_kw, ac_kw, load_kw, ...]; fcRows = Forecasts rows [start, made, hedge, pv JSON, load JSON]. */
function liveRecentFrom_(reads, fcRows, startMs) {
  var rec = [];
  for (var k = 4; k >= 1; k--) {
    var s = startMs - k * SLOT_MS, L = 0, P = 0, n = 0;
    reads.forEach(function (r) { var t = msOf_(r[0]); if (t >= s && t < s + SLOT_MS && r[4] !== '' && r[2] !== '' && !isNaN(Number(r[4]))) { L += Number(r[4]); P += Number(r[2]) || 0; n++; } });
    if (n < 2) continue;
    var best = null; fcRows.forEach(function (f) { var t0 = msOf_(f[0]); if (t0 <= s && (!best || t0 > msOf_(best[0]))) best = f; });
    if (!best) continue;
    var off = Math.round((s - msOf_(best[0])) / SLOT_MS), pvA = parseJson_(best[3], []), ldA = parseJson_(best[4], []), hg = Number(best[2]) || 1;
    if (off > 6 || pvA[off] === undefined || ldA[off] === undefined || pvA[off] === null || ldA[off] === null) continue;
    rec.push({ load: L / n, pv: P / n, loadFc: Number(ldA[off]), pvFc: Number(pvA[off]) * hg });
  }
  return rec;
}
