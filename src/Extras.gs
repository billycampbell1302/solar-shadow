/**
 * Extras.gs - 24 Dec 2026 (Billy: "add all the other things as well"). All read only.
 *  - Months:  what each month cost, saved and earned, and how much of the system has paid for itself (SYSTEM_COST in Settings).
 *  - Faults:  the inverter's own fault code (register 33095, read by the gateway) as an alert, in words.
 *  - Panels:  the solar engine's nightly check of each roof against the sunshine a satellite saw (forecast/panels.json); an alert when one stays low.
 */

/**
 * Pure: the daily log by month. rows: the dashboard's log [{date, dad_p, nosolar_bill_p, export_p, pv_kwh, car: {p, kwh}}]. A day counts when it has a cost.
 * Returns [{ym, days, costP, savedP, soldP, carP, pvKwh}] oldest first.
 */
function moneyMonths_(rows) {
  var by = {}, n = function (v) { return v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v); };
  (rows || []).forEach(function (r) {
    var c = n(r.dad_p); if (c === null && n(r.actual_bill_p) !== null) c = n(r.actual_bill_p) - (n(r.export_p) || 0); if (c === null) return;
    var k = String(r.date).slice(0, 7), o = by[k] = by[k] || { ym: k, days: 0, costP: 0, savedP: 0, soldP: 0, carP: 0, pvKwh: 0 }, ns = n(r.nosolar_bill_p);
    o.days++; o.costP += c; if (ns !== null) o.savedP += ns - c; o.soldP += n(r.export_p) || 0; o.carP += r.car ? n(r.car.p) || 0 : 0; o.pvKwh += n(r.pv_kwh) || 0;
  });
  return Object.keys(by).sort().map(function (k) { var o = by[k]; ['costP', 'savedP', 'soldP', 'carP'].forEach(function (x) { o[x] = Math.round(o[x]); }); o.pvKwh = Math.round(o.pvKwh * 10) / 10; return o; });
}

/** Months from the log, with finished months kept for good (the log only reaches back about 4 months): a month never loses days it once had. */
function moneyMonthsKeep_(rows) {
  var p = PropertiesService.getScriptProperties(), old = parseJson_(p.getProperty('MONEY_MONTHS'), {}) || {}, now = {}, out;
  moneyMonths_(rows).forEach(function (m) { now[m.ym] = !old[m.ym] || m.days >= old[m.ym].days ? m : old[m.ym]; });
  Object.keys(old).forEach(function (k) { if (!now[k]) now[k] = old[k]; });
  out = Object.keys(now).sort().map(function (k) { return now[k]; });
  var s = JSON.stringify(now); if (s !== p.getProperty('MONEY_MONTHS')) p.setProperty('MONEY_MONTHS', s);
  return out;
}

/** Pure: how much of the system's price has been saved so far. No finish date: the days so far are winter ones and would give a wrong one. */
function payback_(months, costGbp) {
  var saved = 0, days = 0; (months || []).forEach(function (m) { saved += m.savedP; days += m.days; });
  var c = Number(costGbp) > 0 ? Math.round(Number(costGbp) * 100) : null;
  return { costP: c, savedP: saved, days: days, from: months && months.length ? months[0].ym : null, pct: c ? Math.round(saved / c * 1000) / 10 : null };
}

/** For the 1st of the month: last month in one line, or null. */
function monthText_(months, ym) {
  var m = (months || []).filter(function (x) { return x.ym === ym; })[0]; if (!m || m.days < 20) return null;
  var g = function (p) { return (p < 0 ? '-' : '') + '£' + (Math.abs(p) / 100).toFixed(2); };
  return 'Electricity cost ' + g(m.costP) + ', ' + g(m.savedP) + ' less than without solar and the battery. The panels made ' + Math.round(m.pvKwh) + ' kWh and selling earned ' + g(m.soldP) + '.';
}

/** The inverter's fault codes in plain words. The code is the alarm number shown on its screen. (Meanings from the MIT-licensed solis_modbus project.) */
var INV_FAULTS_ = {
  0x100F: 'Islanding protection', 0x1010: 'Grid voltage too high', 0x1011: 'Grid voltage too low', 0x1012: 'Grid frequency too high', 0x1013: 'Grid frequency too low', 0x1014: 'Grid impedance too high', 0x1015: 'No grid (a power cut?)',
  0x1016: 'Grid imbalance', 0x1017: 'Grid frequency unsteady', 0x1018: 'Grid current too high', 0x1019: 'Grid current fault', 0x1020: 'Panel voltage too high', 0x1021: 'Internal voltage too high', 0x1022: 'Internal voltage uneven', 0x1023: 'Internal voltage too low',
  0x1025: 'Panel current too high (string A)', 0x1026: 'Panel current too high (string B)', 0x1028: 'Panels wired the wrong way round', 0x1030: 'Grid disturbance', 0x1032: 'Too hot', 0x1033: 'Earth fault on the panels', 0x1034: 'Leakage current', 0x1035: 'Relay fault',
  0x1038: 'Internal power supply fault', 0x103A: 'Too cold', 0x1040: 'Arc check failed', 0x1041: 'Arc fault', 0x1048: 'Internal current too high', 0x1051: 'Battery voltage too high', 0x1053: 'Battery voltage too high', 0x1054: 'Battery voltage too low', 0x1055: 'Battery not connected',
  0x1056: 'Backup supply voltage too high', 0x1057: 'Backup supply overloaded', 0x2010: 'Fail safe', 0x2011: 'Lost contact with the meter', 0x2012: 'Lost contact with the battery', 0x2015: 'Battery alarm', 0x2017: 'Battery alarm', 0x2047: 'Panel current too high',
  0x204B: 'Export meter fault', 0x204C: 'Export sensor fault', 0x2804: 'Battery wiring fault', 0x2805: 'Battery wiring fault', 0xF010: 'Grid surge', 0xF011: 'Fan fault'
};
/** Codes at 0x1000 and above that are not faults: stopped, forced charge/discharge, battery updating, low battery, hard export limit. */
var INV_NOT_FAULTS_ = { 0x1000: 1, 0x1004: 1, 0x1060: 1, 0x1061: 1, 0x2013: 1, 0x2048: 1, 0x204A: 1 };
/** Pure: null when the code is a normal state, else { code, text }. */
function invFault_(status) {
  var s = Number(status); if (status === null || status === undefined || status === '' || !isFinite(s) || s < 0x1000 || INV_NOT_FAULTS_[s]) return null;
  var hex = s.toString(16).toUpperCase(); return { code: hex, text: INV_FAULTS_[s] || 'Unknown fault' };
}

/**
 * Pure: what is wrong right now at the house, for the line at the top of Home (24 Dec 2026, Billy). x: {fault: {code, text} or null, faultSeen (the notifier saw the same one
 * on two checks, or doesn't run), panels (panelHealth_), gwAgeMin, loggerDownMin}. Returns [{k, t, d, go, bad}], worst first; empty when all is well.
 */
function troubles_(x) {
  var out = [], quiet = x.gwAgeMin !== null && x.gwAgeMin !== undefined && x.gwAgeMin >= 15;
  if (x.fault && x.faultSeen && !quiet) out.push({ k: 'fault', bad: true, t: 'Inverter fault: ' + x.fault.text, d: 'Code ' + x.fault.code + '. If it doesn\'t clear by itself, call the installer.', go: 'system' });
  Object.keys((x.panels && x.panels.roofs) || {}).forEach(function (n) { var r = x.panels.roofs[n]; if (r && r.low) out.push({ k: 'roof-' + n, bad: !!r.stopped, t: r.stopped ? 'The ' + n + ' panels have almost stopped' : 'The ' + n + ' panels are making less than they should', d: 'About ' + Math.round(r.pct) + '% of what they usually make in the same sunshine.', go: 'energy' }); });
  if (quiet) out.push({ k: 'gateway', bad: true, t: 'The gateway has gone quiet', d: 'No live readings for ' + Math.round(x.gwAgeMin) + ' minutes. The broadband or its power may be off.', go: 'system' });
  else if (x.loggerDownMin !== null && x.loggerDownMin !== undefined && x.loggerDownMin >= 15) out.push({ k: 'logger', bad: true, t: 'The inverter\'s logger isn\'t answering', d: 'For ' + Math.round(x.loggerDownMin) + ' minutes now, so SolisCloud will be missing readings too.', go: 'system' });
  return out;
}
function troublesNow_(now) {
  var p = PropertiesService.getScriptProperties(), lr = parseJson_(p.getProperty('LOCAL_READING'), null), age = p.getProperty('GW_KEY_HASH') && lr && lr.time ? (now - msOf_(lr.time)) / 60e3 : null, st = parseJson_(p.getProperty('NOTIFY_STATE'), null), f = lr && lr.extra ? invFault_(lr.extra.status) : null, net = null, pn = null;
  try { net = localNetSummary_(now); } catch (e) { net = null; }
  try { pn = panelHealth_(now); } catch (e2) { pn = null; }
  return troubles_({ fault: f, faultSeen: !st || !st.fault || (st.fault.told && f && st.fault.code === f.code), panels: pn, gwAgeMin: age, loggerDownMin: net ? net.loggerDownNowMin : null });
}

/** The engine's nightly roof check: { day, roofs: { east: { pct, low }, west: ... } }. null when not there or over 3 days old. Read at most every 6 hours. */
function panelHealth_(nowMs) {
  var p = PropertiesService.getScriptProperties(), c = parseJson_(p.getProperty('PANEL_HEALTH'), null);
  if ((!c || nowMs - c.at > 6 * 3600e3) && prop_('SOLAR_MODEL_TOKEN')) {
    try { var r = smFetch_('get', '/contents/forecast/panels.json?ref=data', null, true); c = { at: nowMs, h: r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : (c && c.h) || null }; } catch (e) { c = { at: nowMs, h: (c && c.h) || null }; }
    p.setProperty('PANEL_HEALTH', JSON.stringify(c));
  }
  return c && c.h && c.h.made && nowMs - Date.parse(c.h.made) < 3 * 86400e3 ? c.h : null;
}

/**
 * This morning's solar forecast, fixed before the sun is up, so "how far off is it today?" is a fair question (24 Dec 2026, Billy). The engine's forecast
 * for today keeps correcting itself through the day, so the last one made before 07:00 (05:00 from April to September) is kept. If there was none by then,
 * the first one after is used. Each day's is kept in the PvMorning tab, so a past day shows the same prediction it showed on the day.
 */
function pvMorningKeep_(nowMs) {
  var p = PropertiesService.getScriptProperties(), ds = localDate_(nowMs), c = parseJson_(p.getProperty('PV_MORNING'), null), mon = Number(ds.slice(5, 7));
  var early = hourOf_(new Date(nowMs)) < (mon >= 4 && mon <= 9 ? 5 : 7), mine = c && c.date === ds && c.east;
  if (mine && !early) { if (!c.saved) { sheet_('PvMorning').appendRow(["'" + ds, new Date(c.at), JSON.stringify({ east: c.east, west: c.west })]); c.saved = 1; p.setProperty('PV_MORNING', JSON.stringify(c)); } return c; }
  if (mine && nowMs - c.at < 25 * 60e3) return c;
  var f = pvMorningLine_(smEngineDay_(dayStartMs_(ds))); if (!f) return mine ? c : null;
  c = { date: ds, at: nowMs, east: f.east, west: f.west }; p.setProperty('PV_MORNING', JSON.stringify(c)); return c;
}
/** Pure: an engine day as two lines of 48 half hours (kW), or null when there is no forecast in it. */
function pvMorningLine_(e) {
  if (!e || !(e.east || []).some(function (v) { return v !== null && v !== undefined; })) return null;
  var f = function (a) { var o = []; for (var i = 0; i < 48; i++) o.push(Math.round((Number((a || [])[i]) || 0) * 1000) / 1000); return o; };
  return { east: f(e.east), west: f(e.west) };
}
/**
 * Helm's house-use prediction for a day, fixed before the day began (25 Dec 2026, Billy): the last forecast saved before midnight, or if there was none in
 * the 6 hours before, the first one saved after it. Pure. snaps: [{ t: first half hour, made, load: [kW] }]; returns { kw: [n], at } or null.
 * It is the forecast the planner used, heater plan included and the car left out, so it compares with "House used".
 */
function loadMorningFrom_(snaps, startMs, n) {
  var best = null, i, s;
  for (i = 0; i < (snaps || []).length; i++) { s = snaps[i]; if (s.made < startMs && s.made >= startMs - 6 * 3600e3 && (!best || s.made > best.made)) best = s; }
  if (!best) for (i = 0; i < (snaps || []).length; i++) { s = snaps[i]; if (s.made >= startMs && s.made < startMs + 2 * 3600e3 && (!best || s.made < best.made)) best = s; }
  if (!best || !best.load) return null;
  var kw = [], miss = 0; for (i = 0; i < n; i++) { var v = best.load[Math.round((startMs - best.t) / 1800e3) + i], ok = v !== null && v !== undefined && isFinite(v); if (!ok) miss++; kw.push(ok ? Math.round(Number(v) * 1000) / 1000 : null); }
  return miss <= 4 ? { kw: kw, at: best.made } : null;
}
/** The same for a day by its date: kept in the LoadMorning tab, so a past day goes on showing the prediction it showed on the day. */
function loadMorningFor_(ds, nowMs) {
  var hit = null; lastRows_('LoadMorning', 3, 0).forEach(function (r) { var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, '').slice(0, 10); if (d === ds) hit = r; });
  if (hit) { var j = parseJson_(hit[2], null); return j ? { kw: j, at: msOf_(hit[1]) } : null; }
  var st = dayStartMs_(ds); if (st > nowMs || nowMs - st > (CONFIG.shadow.keepForecastDays + 1) * 86400e3) return null;
  var m = loadMorningFrom_(snapshotObjs_(st - 7 * 3600e3).filter(function (s) { return s.made < st + 2 * 3600e3; }), st, Math.round((nextDayStartMs_(st) - st) / 1800e3));
  if (m && (m.at < st || nowMs > st + 2 * 3600e3)) { var sh = sheet_('LoadMorning'); if (sh.getLastRow() < 1) sh.appendRow(['date', 'made', 'kw']); sh.appendRow(["'" + ds, new Date(m.at), JSON.stringify(m.kw)]); }
  return m;
}

/** The kept prediction for a day, today or past: { east, west, at } or null. */
function pvMorningFor_(ds, nowMs) {
  if (ds === localDate_(nowMs)) { var c = pvMorningKeep_(nowMs); return c && c.date === ds ? { east: c.east, west: c.west, at: c.at } : null; }
  var hit = null; lastRows_('PvMorning', 3, 0).forEach(function (r) { var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, '').slice(0, 10); if (d === ds) hit = r; });
  var j = hit ? parseJson_(hit[2], null) : null; return j && j.east ? { east: j.east, west: j.west, at: msOf_(hit[1]) } : null;
}
/** Tomorrow's solar in kWh from the engine, or null. */
function pvTomorrow_(nowMs) {
  var f = pvMorningLine_(smEngineDay_(dayStartMs_(localDate_(dayStartMs_(localDate_(nowMs)) + 30 * 3600e3)))); if (!f) return null;
  return Math.round(f.east.concat(f.west).reduce(function (t, v) { return t + v / 2; }, 0) * 10) / 10;
}
