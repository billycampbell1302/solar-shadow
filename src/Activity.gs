/**
 * Activity.gs - records every timed job run (a small row in the Runs sheet) so the Activity tab can show, visually, what
 * the schedule has been doing. Nothing here talks to Solis or changes anything; it only notes when jobs ran and whether they worked.
 */
var RUNS_HEAD = ['time', 'job', 'ok', 'ms', 'note'];

function recordJob_(name, t0, ok, note) {
  try {
    var sh = sheet_('Runs');
    if (sh.getLastRow() === 0) sh.appendRow(RUNS_HEAD);
    sh.appendRow([new Date(t0), name, ok ? 1 : 0, new Date().getTime() - t0, String(note || '').slice(0, 120)]);
  } catch (e) { /* a note about a run must never stop the run itself */ }
}

/** Run a job body, note how it went, and pass the result (or the error) straight through. okFn can judge success for jobs that handle their own errors. */
function jobRun_(name, fn, okFn) {
  var t0 = new Date().getTime(), res;
  try { res = fn(); }
  catch (e) { recordJob_(name, t0, false, e && e.message ? e.message : e); throw e; }
  var ok = okFn ? okFn() : true;
  recordJob_(name, t0, ok, ok ? '' : 'see the Log tab');
  return res;
}

function jobDefs_() {
  var every = CONFIG.readEveryMin;
  return [
    { id: 'tick', label: 'Read the inverter', what: 'Reads the battery, solar, house and grid figures from SolisCloud (read-only), and makes a plan every half hour.', every: 'every ' + every + ' min', lateMin: every * 2.5 + 5 },
    { id: 'scoreToday', label: 'Update today\'s scoreboard', what: 'Re-scores today so far, and hands today to Predbat about once an hour.', every: 'every 30 min', lateMin: 75 },
    { id: 'summerhouse', label: 'Read the summerhouse heater', what: 'Notes the room and outside temperature and whether the heater is heating (read-only).', every: 'every ' + every + ' min', lateMin: every * 2.5 + 5, optional: 'tuya' },
    { id: 'solcastFetch', label: 'Fetch Solcast forecast', what: 'Saves a second solar forecast to compare with ours.', every: '4 times a day', times: [6.1, 10.1, 15.1, 21.1], lateMin: 9 * 60, optional: 'solcast' },
    { id: 'closeDay', label: 'Score yesterday', what: 'Scores the finished day for good and sends it to Predbat.', every: 'daily about 00:20', times: [0.35], lateMin: 26 * 60 },
    { id: 'dailyChecks', label: 'Morning checks', what: 'Compares Octopus meter data, checks the tariff rates, collects Predbat answers.', every: 'daily about 06:40', times: [6.7], lateMin: 26 * 60 },
    { id: 'weeklyLearn', label: 'Learn and tidy up', what: 'Tunes the solar caution and clears out old data.', every: 'Sundays about 03:00', lateMin: 8 * 24 * 60 }
  ];
}

function getActivity(key) {
  requireView_(key);
  var now = new Date().getTime(), start = dayStartMs_(localDate_(now)), rows = lastRows_('Runs', 5, now - 8 * 86400e3), last = {}, today = [], counts = {};
  rows.forEach(function (r) {
    var t = new Date(r[0]).getTime(), id = String(r[1]);
    last[id] = { t: t, ok: Number(r[2]) === 1, note: String(r[4] || '') };
    if (t >= start) { today.push([t, id, Number(r[2]) === 1 ? 1 : 0]); counts[id] = (counts[id] || 0) + 1; }
  });
  var defs = jobDefs_(), anyLate = false, anyFail = false;
  var jobs = defs.map(function (d) {
    var l = last[d.id] || null, status = 'ok', note = '';
    if ((d.optional === 'solcast' && !solcastConfigured_()) || (d.optional === 'tuya' && !summerhouseConfigured_())) status = 'off';
    else if (!l) status = 'wait';
    else if (!l.ok) status = 'fail';
    else if ((now - l.t) / 60000 > d.lateMin) status = 'late';
    if (status === 'late') anyLate = true; if (status === 'fail') anyFail = true;
    return { id: d.id, label: d.label, what: d.what, every: d.every, times: d.times || null, last: l ? l.t : null, ok: l ? l.ok : null, status: status, runsToday: counts[d.id] || 0 };
  });
  var live = parseJson_(PropertiesService.getScriptProperties().getProperty('PREDBAT_LIVE'), null);
  return { now: now, tz: CONFIG.tz, dayStartMs: start, jobs: jobs, runs: today, summary: anyFail ? 'fail' : (anyLate ? 'late' : 'ok'),
    predbatLiveAt: live && live.date === localDate_(now) ? live.endMs : null };
}
