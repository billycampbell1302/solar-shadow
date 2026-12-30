/**
 * Capture.gs - extra data collected only so the solar prediction (and later the planner) can be made better.
 * Nothing here changes how the system is run or what is shown; every function is wrapped by its caller so a failure here can never stop a reading.
 *
 *  PVDetail     every reading: each panel string on its own (string 1 and 2), volts and amps, inverter state, temperatures, and a guess at
 *               whether the inverter was holding solar back (battery full, nothing going to or from the grid).
 *  RawHourly    once an hour: every numeric field the inverter sent, so any field we wish we had logged can be found later.
 *  WeatherFc    once an hour: the weather the forecast was built from (sunlight on each roof, cloud, temperature, wind, rain) for the next 24 hours.
 *  WeatherActual once a day: what the weather really was, to put beside WeatherFc. Separates "the weather forecast was wrong" from "our roof model was wrong".
 */

var PVDETAIL_HEAD = ['time', 'string1_kw', 'string2_kw', 'string1_v', 'string1_a', 'string2_v', 'string2_a', 'inverter_state', 'inverter_temp_c', 'battery_temp_c', 'soc_pct', 'batt_kw', 'grid_kw', 'load_kw', 'solar_limited_guess', 'grid_v', 'grid_hz'];
var SETTINGS_HEAD = ['time', 'field', 'old', 'new'];
var WXMOD_HEAD = ['made', 'first_hour_ms', 'json'];
var NOTES_HEAD = ['time', 'date', 'who', 'text'];
var RAWHOURLY_HEAD = ['time', 'json'];
var WXFC_HEAD = ['made', 'first_hour_ms', 'json'];
var WXACT_HEAD = ['date', 'made', 'json'];

function capPick_(d, names) { var r = num_(d, names); return r ? r.v : ''; }
function capKw_(d, names) { var v = kw_(d, names); return v === null || v === undefined ? '' : Math.round(v * 1000) / 1000; }

/** Pure: one PVDetail row from the inverter's raw reply and the mapped reading. */
function capturePvRow_(nowMs, d, m) {
  var soc = m.socPct, limited = '';
  if (soc !== null && soc !== undefined && m.battKw !== null && m.gridKw !== null && m.battKw !== undefined && m.gridKw !== undefined) limited = (soc >= 98 && Math.abs(m.battKw) < 0.3 && Math.abs(m.gridKw) < 0.3) ? 1 : 0;
  return [new Date(nowMs), capKw_(d, ['pow1', 'pv1Power', 'pPv1']), capKw_(d, ['pow2', 'pv2Power', 'pPv2']),
    capPick_(d, ['uPv1', 'pv1Voltage']), capPick_(d, ['iPv1', 'pv1Current']), capPick_(d, ['uPv2', 'pv2Voltage']), capPick_(d, ['iPv2', 'pv2Current']),
    capPick_(d, ['state', 'inverterState', 'currentState']), capPick_(d, ['inverterTemperature', 'inverterTemp']), capPick_(d, ['batteryTemperature', 'bmsBatteryTemp', 'batteryTemp']),
    soc === null || soc === undefined ? '' : soc, m.battKw === null || m.battKw === undefined ? '' : m.battKw, m.gridKw === null || m.gridKw === undefined ? '' : m.gridKw, m.loadKw === null || m.loadKw === undefined ? '' : m.loadKw, limited,
    capPick_(d, ['uAc1', 'gridVoltage', 'uAc', 'acVoltage']), capPick_(d, ['fac', 'gridFrequency', 'fAc', 'frequency'])];
}

/** Called after every saved reading. */
function captureReading_(now, reading) {
  var d = reading.raw || {}, ms = now.getTime(), props = PropertiesService.getScriptProperties();
  var row = capturePvRow_(ms, d, reading.m), pvs = sheet_('PVDetail');
  if (!props.getProperty('CAP_PVHEAD2')) { if (pvs.getRange(1, 16, 1, 1).getValues()[0][0] === '') pvs.getRange(1, 16, 1, 2).setValues([['grid_v', 'grid_hz']]).setFontWeight('bold'); props.setProperty('CAP_PVHEAD2', '1'); }
  pvs.appendRow(row);
  try { captureSettings_(now, d); } catch (es) { /* settings log is optional */ }
  // once an hour, keep every numeric field the inverter sent
  var hour = Math.floor(ms / 3600e3);
  if (Number(props.getProperty('CAP_RAW_HOUR') || 0) !== hour) {
    var o = {}; Object.keys(d).forEach(function (k) { var v = d[k]; if (v !== null && v !== '' && typeof v !== 'object' && !isNaN(Number(v))) o[k] = Number(v); });
    var js = JSON.stringify(o); if (js.length > 40000) js = js.slice(0, 40000);
    sheet_('RawHourly').appendRow([now, js]); props.setProperty('CAP_RAW_HOUR', String(hour));
  }
}

/** Pure: the weather the forecast holds for the next 24 whole hours from nowMs. om = the parsed Open-Meteo shape (arrays, temps, wx). */
function wxHourSnap_(om, nowMs) {
  var first = Math.floor(nowMs / 3600e3) * 3600e3, o = { gE: [], gW: [], sw: [], cloud: [], temp: [], wind: [], rain: [], hum: [], dir: [], dni: [], dhi: [] };
  var names = CONFIG.arrays.map(function (a) { return a.name; });
  function r1(v) { return v === null || v === undefined ? null : Math.round(v * 10) / 10; }
  for (var i = 0; i < 48; i++) {
    var ms = first + i * 3600e3, w = (om.wx && om.wx[ms]) || [];
    o.gE.push(r1(om.arrays[names[0]] ? om.arrays[names[0]][ms] : null)); o.gW.push(r1(om.arrays[names[1]] ? om.arrays[names[1]][ms] : null));
    o.sw.push(r1(w[1])); o.cloud.push(r1(w[2])); o.temp.push(r1(om.temps ? om.temps[ms] : null)); o.wind.push(r1(w[0])); o.rain.push(r1(w[4])); o.hum.push(r1(w[5])); o.dir.push(r1(w[3])); o.dni.push(r1(w[6])); o.dhi.push(r1(w[7]));
  }
  return { first: first, data: o };
}

function captureWeatherForecast_(now) {
  var props = PropertiesService.getScriptProperties(), ms = now.getTime(), hour = Math.floor(ms / 3600e3);
  if (Number(props.getProperty('CAP_WX_HOUR') || 0) === hour) return;
  var om = omForecast_(); if (!om || !om.arrays) return;
  var s = wxHourSnap_(om, ms);
  sheet_('WeatherFc').appendRow([now, s.first, JSON.stringify(s.data)]); props.setProperty('CAP_WX_HOUR', String(hour));
}

/** Pure: today's real weather so far from a reply that covers it (hours before uptoHour, UTC), same shape as a saved day, the rest null. */
function wxDaySoFar_(raw, day, uptoHour) {
  var names = CONFIG.arrays.map(function (a) { return a.name; }), keys = ['gE', 'gW'], o = { gE: [], gW: [], sw: [], cloud: [], temp: [], wind: [], rain: [], hum: [], dir: [] }, any = false;
  Object.keys(o).forEach(function (k) { for (var q = 0; q < 24; q++) o[k].push(null); });
  function r1(v) { return v === null || v === undefined ? null : Math.round(v * 10) / 10; }
  names.forEach(function (n, ai) {
    var j = raw && raw[n]; if (!j || !j.hourly) return; var h = j.hourly;
    for (var i = 0; i < h.time.length; i++) {
      if (String(h.time[i]).slice(0, 10) !== day) continue; var hr = Number(String(h.time[i]).slice(11, 13)); if (hr >= uptoHour) continue;
      o[keys[ai] || 'gE'][hr] = r1(h.global_tilted_irradiance[i]); any = true;
      if (ai === 0) { o.sw[hr] = r1(h.shortwave_radiation[i]); o.cloud[hr] = r1(h.cloud_cover[i]); o.temp[hr] = r1(h.temperature_2m[i]); o.wind[hr] = r1(h.wind_speed_10m[i]); o.rain[hr] = r1(h.precipitation[i]); o.hum[hr] = r1(h.relative_humidity_2m ? h.relative_humidity_2m[i] : null); o.dir[hr] = r1(h.wind_direction_10m ? h.wind_direction_10m[i] : null); }
    }
  });
  return any ? o : null;
}

/** Today's real weather so far, from the copy the GitHub job saves every hour (kept 20 minutes here). null when there is none. */
function wxTodaySoFar_(nowMs) {
  var day = Utilities.formatDate(new Date(nowMs), 'GMT', 'yyyy-MM-dd'), hr = Number(Utilities.formatDate(new Date(nowMs), 'GMT', 'H')), c = null, k = 'wxsofar_' + day + '_' + hr, hit = null;
  try { c = CacheService.getScriptCache(); hit = c.get(k); } catch (e0) { c = null; }
  if (hit) return parseJson_(hit, null);
  var f = null; try { f = ghReadJson_('live/weather-actual.json'); } catch (e) { return null; }
  if (!f || !f.raw || nowMs - f.made > 6 * 3600e3) return null;
  var out = wxDaySoFar_(f.raw, day, hr); if (out) out.upto = hr;
  try { if (c) c.put(k, JSON.stringify(out), 1200); } catch (e2) { /* too big: just do without */ }
  return out;
}

/** Pure: whole past days (UTC dates before todayStr) found in the two replies, as { 'YYYY-MM-DD': {gE,gW,sw,cloud,temp,wind,rain} }, skipping dates already saved. */
function wxActualDays_(raw, todayStr, have) {
  var out = {}, names = CONFIG.arrays.map(function (a) { return a.name; }), keys = ['gE', 'gW'];
  names.forEach(function (n, ai) {
    var j = raw[n]; if (!j || !j.hourly) return; var h = j.hourly;
    for (var i = 0; i < h.time.length; i++) {
      var day = String(h.time[i]).slice(0, 10); if (day >= todayStr || have[day]) continue;
      var o = out[day] || (out[day] = { gE: [], gW: [], sw: [], cloud: [], temp: [], wind: [], rain: [], hum: [], dir: [] }), hr = Number(String(h.time[i]).slice(11, 13));
      function r1(v) { return v === null || v === undefined ? null : Math.round(v * 10) / 10; }
      o[keys[ai] || 'gE'][hr] = r1(h.global_tilted_irradiance[i]);
      if (ai === 0) { o.sw[hr] = r1(h.shortwave_radiation[i]); o.cloud[hr] = r1(h.cloud_cover[i]); o.temp[hr] = r1(h.temperature_2m[i]); o.wind[hr] = r1(h.wind_speed_10m[i]); o.rain[hr] = r1(h.precipitation[i]); o.hum[hr] = r1(h.relative_humidity_2m ? h.relative_humidity_2m[i] : null); o.dir[hr] = r1(h.wind_direction_10m ? h.wind_direction_10m[i] : null); }
    }
  });
  Object.keys(out).forEach(function (d) { if (out[d].gE.length < 24 || out[d].sw.length < 24) delete out[d]; });
  return out;
}

/** Every reading (at most once an hour, and only until it succeeds): if yesterday's real weather is not saved yet, save it. The daily 06:40 run alone was not enough, because Open-Meteo often refuses Google's addresses. */
function captureWeatherActualIfDue_(now) {
  var props = PropertiesService.getScriptProperties(), hour = Math.floor(now.getTime() / 3600e3);
  if (Number(props.getProperty('CAP_WXA_HOUR') || 0) === hour) return;
  var sh = sheet_('WeatherActual'), last = sh.getLastRow(), yest = Utilities.formatDate(new Date(now.getTime() - 86400e3), 'GMT', 'yyyy-MM-dd'), found = false;
  if (last > 1) sh.getRange(Math.max(2, last - 6), 1, Math.min(7, last - 1), 1).getValues().forEach(function (r) { var k = r[0] instanceof Date ? Utilities.formatDate(r[0], 'GMT', 'yyyy-MM-dd') : String(r[0]); if (k >= yest) found = true; });
  props.setProperty('CAP_WXA_HOUR', String(hour));
  if (found) return;
  captureWeatherActual_();
}

/** Run each morning: save what the weather really was for the last few days not yet saved. */
function captureWeatherActual_() {
  var sh = sheet_('WeatherActual'), last = sh.getLastRow(), have = {};
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { have[r[0] instanceof Date ? Utilities.formatDate(r[0], 'GMT', 'yyyy-MM-dd') : String(r[0])] = 1; });
  var raw = {};
  try {
    CONFIG.arrays.forEach(function (a) {
      var url = omUrl_(a).replace('forecast_days=3', 'past_days=3&forecast_days=1'), res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (res.getResponseCode() !== 200) throw new Error('Open-Meteo HTTP ' + res.getResponseCode());
      raw[a.name] = JSON.parse(res.getContentText());
    });
  } catch (eDirect) {
    // Open-Meteo often refuses Google's shared addresses, so fall back to the copy the GitHub job saves (live/weather-actual.json)
    var f = null; try { f = ghReadJson_('live/weather-actual.json'); } catch (eGh) { throw new Error(String(eDirect.message) + '; GitHub copy: ' + String(eGh.message).slice(0, 80)); }
    if (!f || !f.raw || !(new Date().getTime() - f.made < 36 * 3600e3)) throw new Error(String(eDirect.message) + '; GitHub copy missing or old');
    raw = f.raw;
  }
  var days = wxActualDays_(raw, Utilities.formatDate(new Date(), 'GMT', 'yyyy-MM-dd'), have), n = 0;
  Object.keys(days).sort().forEach(function (d) { sh.appendRow([d, new Date(), JSON.stringify(days[d])]); n++; });
  return n;
}

/** Pure: the fields of an inverter reply that look like settings (modes, limits, slots, switches), as { name: value }. */
function capSettingFields_(d) {
  var out = {}, re = /(Limit|Mode|Slot|Enable|Switch|Schedule|Priority|OverDischarge|ForceCharge|Reserve|Backup|Set\b|Set[A-Z0-9]|Cutoff|Maximum|Max[A-Z]|Min[A-Z]|Peak|Shav)/;
  Object.keys(d || {}).forEach(function (k) {
    var v = d[k]; if (v === null || v === '' || typeof v === 'object') return;
    if (/(Today|Total|Month|Year|Power|Energy|Temperature|Voltage|Current|Time$|Str$|Time)/.test(k) && !/(Slot|Schedule)/.test(k)) { if (!/(Set|Limit|Peak|Shav)/.test(k)) return; }   // limits stay, so an import limit or peak-shaving setting would show up
    if (re.test(k)) out[k] = v;
  });
  return out;
}

/** Pure: which settings changed between two snapshots. Returns [{field, old, new}]; the first ever snapshot reports every field once with old = ''. */
function capSettingChanges_(prev, cur) {
  var ch = [], seen = {};
  Object.keys(cur).forEach(function (k) { seen[k] = 1; if (!prev || String(prev[k]) !== String(cur[k])) ch.push({ field: k, old: prev && prev[k] !== undefined ? prev[k] : '', new: cur[k] }); });
  if (prev) Object.keys(prev).forEach(function (k) { if (!seen[k]) ch.push({ field: k, old: prev[k], new: '' }); });
  return ch;
}

/** Every reading: if any setting-like field has changed since last time, write the change to InverterSettings so Solis AI's own changes are on record. */
function captureSettings_(now, d) {
  var props = PropertiesService.getScriptProperties(), cur = capSettingFields_(d), prev = parseJson_(props.getProperty('CAP_SETTINGS'), null);
  var ch = capSettingChanges_(prev, cur); if (!ch.length) return;
  var sh = sheet_('InverterSettings'); if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, SETTINGS_HEAD.length).setValues([SETTINGS_HEAD]).setFontWeight('bold');
  sh.getRange(sh.getLastRow() + 1, 1, ch.length, 4).setValues(ch.map(function (c) { return [now, c.field, c.old, c.new]; }));
  var js = JSON.stringify(cur); if (js.length < 8500) props.setProperty('CAP_SETTINGS', js);
  try {   // the highest battery currents ever set: the battery's real limit, for Helm (plannerOverrides_)
    var mx = parseJson_(props.getProperty('BATT_MAX_A'), null) || {}, c = Number(cur.batteryCMaxiSet), d2 = Number(cur.batteryDMaxiSet), upd = false;
    if (c > (Number(mx.c) || 0) && c < 400) { mx.c = c; upd = true; } if (d2 > (Number(mx.d) || 0) && d2 < 400) { mx.d = d2; upd = true; }
    if (upd) props.setProperty('BATT_MAX_A', JSON.stringify(mx));
  } catch (emx) { /* optional */ }
}

/** Pure: pick the rows of a sheet dump whose first column falls in [fromMs, toMs). */
function capRowsBetween_(rows, fromMs, toMs) { return rows.filter(function (r) { var t = r[0] instanceof Date ? r[0].getTime() : (typeof r[0] === 'number' ? r[0] : Date.parse(r[0])); return t >= fromMs && t < toMs; }); }

/** One finished day's data from every learning sheet, in one object for the archive. */
function archiveDayBuild_(dateStr) {
  var from = dayStartMs_(dateStr), to = nextDayStartMs_(from), cut = function (name, n) { return capRowsBetween_(lastRows_(name, n, from), from, to); };
  var out = { date: dateStr, made: new Date().getTime(), Readings: cut('Readings', 13), PVDetail: cut('PVDetail', 17), PVCheck: cut('PVCheck', 4), Forecasts: cut('Forecasts', 5), Plans: cut('Plans', 10), SolcastSnaps: cut('SolcastSnaps', 5), WeatherFc: cut('WeatherFc', 3), WeatherModels: cut('WeatherModels', 3), RoofForecasts: cut('RoofForecasts', 4), BlendForecasts: cut('BlendForecasts', 7), RoofCheck: cut('RoofCheck', 6), Notes: cut('Notes', 4), InverterSettings: cut('InverterSettings', 4) };
  try { out.Summerhouse = cut('Summerhouse', 12); out.ReadingsHist = cut('ReadingsHist', 13); } catch (es) { /* extras never stop the archive */ }
  try { var zh = sheet_('ZappiHours'), zl = zh.getLastRow(), zk = dayStartMs_(dateStr), zd0 = Utilities.formatDate(new Date(zk + 12 * 3600e3), 'GMT', 'yyyy-MM-dd'); out.ZappiHours = zl >= 2 ? zh.getRange(Math.max(2, zl - 120), 1, Math.min(121, zl - 1), 4).getValues().filter(function (r) { return zappiDateKey_(r[0], zh) === zd0; }).map(function (r) { return [zd0, r[1], r[2], r[3]]; }) : []; } catch (ez) { out.ZappiHours = []; }
  try { out.Daily = tailRows_('Daily', 40, 3); out.Tuning = tailRows_('Tuning', 5, 20); out.Reconcile = tailRows_('Reconcile', 5, 5); } catch (ed) { /* extras never stop the archive */ }
  out.dayPack = archivePack_(dateStr);
  var wa = sheet_('WeatherActual'), wl = wa.getLastRow(), wd = Utilities.formatDate(new Date(from + 12 * 3600e3), 'GMT', 'yyyy-MM-dd');
  if (wl >= 2) wa.getRange(Math.max(2, wl - 20), 1, Math.min(21, wl - 1), 3).getValues().forEach(function (r) { var k = r[0] instanceof Date ? Utilities.formatDate(r[0], 'GMT', 'yyyy-MM-dd') : String(r[0]); if (k === wd) out.WeatherActual = parseJson_(r[2], null); });
  return out;
}

/** Each morning: copy any finished days not yet archived (up to 3 per run, newest first-time covers yesterday) to archive/<date>.json in the private GitHub repo. Nothing happens if GitHub is not set up. */
/** The finished day's picture for the archive. 17 Dec 2026: it used to copy whatever DayPacks held, and from 13 Dec that was a picture saved while the
 *  app was open in the evening (fullDay false, about 41-43 half hours), so the archive, Helm's forecast table and the heater table lost the evening.
 *  dayGetCore_ rebuilds a past day whose saved picture was made before the day ended, and saves the full one. */
function archivePack_(dateStr) {
  try { var p = dayGetCore_(dateStr); if (p && !p.error) return p; } catch (e) { /* fall back to whatever is saved */ }
  var c = dayCacheGet_(dateStr); return c ? c.pack : null;
}

/** From the half-hourly scoreboard job, when it has nothing else to do: one day in the last 10 that was archived from a part-day picture is rebuilt
 *  and archived again (oldest first). Once a day finds nothing, it is not checked again that day. Returns the date rebuilt, or null. */
function archiveRepairOne_(nowMs) {
  if (!ghConfigured_()) return null;
  var props = PropertiesService.getScriptProperties(), now = nowMs || new Date().getTime(), today = localDate_(now), done = props.getProperty('CAP_ARCHIVED') || '';
  if (!done || props.getProperty('CAP_REPAIR_CHECKED') === today) return null;
  for (var k = 10; k >= 1; k--) {
    var d = localDate_(now - k * 86400e3); if (d > done) continue;
    var c = dayCacheGet_(d); if (!c || !c.pack || c.pack.fullDay) continue;
    var o = archiveDayBuild_(d); if (!o.dayPack || !o.dayPack.fullDay) continue;
    ghWriteJson_('archive/' + d + '.json', o, 'Archive ' + d + ' (full day)', true);
    log_('INFO', 'Archive: ' + d + ' rebuilt as a full day');
    return d;
  }
  props.setProperty('CAP_REPAIR_CHECKED', today);
  return null;
}

function archiveDays_() {
  if (!ghConfigured_()) return 0;
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), today = localDate_(now), last = props.getProperty('CAP_ARCHIVED') || '';
  var d = last ? localDate_(dayStartMs_(last) + 36 * 3600e3) : localDate_(now - 86400e3), n = 0;
  while (d < today && n < 3) {
    var o = archiveDayBuild_(d), js = JSON.stringify(o);
    ghWriteJson_('archive/' + d + '.json', o, 'Archive ' + d, true);
    props.setProperty('CAP_ARCHIVED', d); n++; d = localDate_(dayStartMs_(d) + 36 * 3600e3);
  }
  return n;
}

/** Pure: the next 24 whole hours from the GitHub models file ({made, models, raw}), as { first, data: { model: {sw, dni, dif, cloud, temp} } }. Open-Meteo names each series <variable>_<model>. */
function wxModelsSnap_(file, nowMs) {
  var h = file && file.raw && file.raw.hourly; if (!h || !h.time) return null;
  var first = Math.floor(nowMs / 3600e3) * 3600e3, idx = {}; h.time.forEach(function (t, i) { idx[Date.parse(t + ':00Z')] = i; });
  var vars = { sw: 'shortwave_radiation', dni: 'direct_normal_irradiance', dif: 'diffuse_radiation', cloud: 'cloud_cover', temp: 'temperature_2m' }, data = {};
  (file.models || []).forEach(function (m) {
    var o = {}, any = false;
    Object.keys(vars).forEach(function (k) {
      var arr = h[vars[k] + '_' + m] || (file.models.length === 1 ? h[vars[k]] : null), v = [];
      for (var i = 0; i < 24; i++) { var j = idx[first + i * 3600e3], x = arr && j !== undefined ? arr[j] : null; v.push(x === null || x === undefined ? null : Math.round(x * 10) / 10); if (x !== null && x !== undefined) any = true; }
      o[k] = v;
    });
    (CONFIG.arrays || []).forEach(function (a, ai) {
      var rr = file.roofs && file.roofs[a.name] && file.roofs[a.name].hourly, key = ai === 0 ? 'gE' : 'gW'; if (!rr || !rr.time) return;
      var ridx = {}; rr.time.forEach(function (t2, i2) { ridx[Date.parse(t2 + ':00Z')] = i2; });
      var ra = rr['global_tilted_irradiance_' + m] || (file.models.length === 1 ? rr.global_tilted_irradiance : null), rv = [];
      for (var i3 = 0; i3 < 24; i3++) { var j3 = ridx[first + i3 * 3600e3], x3 = ra && j3 !== undefined ? ra[j3] : null; rv.push(x3 === null || x3 === undefined ? null : Math.round(x3 * 10) / 10); }
      o[key] = rv;
    });
    if (any) data[m] = o;
  });
  return Object.keys(data).length ? { first: first, data: data } : null;
}

/** Every three hours: save the other weather models' next-24-hour forecasts, read from the copy the GitHub job keeps (live/models.json). */
function captureWeatherModels_(now) {
  if (!ghConfigured_()) return;
  var props = PropertiesService.getScriptProperties(), ms = now.getTime(), slot = Math.floor(ms / (3 * 3600e3));
  if (Number(props.getProperty('CAP_MOD_SLOT') || 0) === slot) return;
  if (ms - Number(props.getProperty('CAP_MOD_TRY') || 0) < 25 * 60e3) return;   // after a miss, try again in about half an hour, not every tick
  props.setProperty('CAP_MOD_TRY', String(ms));
  var f = parseJson_(ghReadText_('live/models.json'), null); if (!f || !f.made || ms - f.made > 8 * 3600e3) return;
  var s = wxModelsSnap_(f, ms); if (!s) return;
  props.setProperty('CAP_MOD_SLOT', String(slot));
  sheet_('WeatherModels').appendRow([now, s.first, JSON.stringify(s.data)]);
}

/** Owner only: add a dated note (panels cleaned, snow, power cut, a setting changed in the Solis app...) so odd days can be explained later. */
function noteAdd(text, dateStr) {
  requireOwner_();
  var tx = String(text || '').trim().slice(0, 500); if (!tx) throw new Error('Write the note first');
  var d = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '')) ? String(dateStr) : localDate_(new Date().getTime());
  sheet_('Notes').appendRow([new Date(), d, 'owner', tx]);
  return getNotes('');
}
function getNotes(key) {
  if (!isOwner_()) requireView_(key);
  var sh = sheet_('Notes'), last = sh.getLastRow(); if (last < 2) return { notes: [] };
  var vals = sh.getRange(Math.max(2, last - 59), 1, Math.min(60, last - 1), 4).getValues();
  return { notes: vals.map(function (r) { return { t: new Date(r[0]).getTime(), date: r[1] instanceof Date ? localDate_(r[1].getTime()) : String(r[1]), text: String(r[3]) }; }).reverse() };
}

/** Frozen at the time, like Forecasts: what each roof's own forecast said for the next horizon, so the roof charts can show the forecast with no hindsight. */
function saveRoofForecasts_(start, now, pv) {
  if (!pv.__roofF) return;
  var e = [], w = [];
  for (var k = 0; k < CONFIG.horizonSlots; k++) { var s = start + k * SLOT_MS; e.push(Math.round((pv.__roofF.east[s] || 0) * 1000) / 1000); w.push(Math.round((pv.__roofF.west[s] || 0) * 1000) / 1000); }
  sheet_('RoofForecasts').appendRow([start, now, JSON.stringify(e), JSON.stringify(w)]);
}

/** The last n rows of a tab (all columns up to ncols), as plain values. Small tabs only. */
function tailRows_(name, ncols, n) {
  var sh = sheet_(name), last = sh.getLastRow(); if (last < 2) return [];
  var from = Math.max(2, last - n + 1);
  return sh.getRange(from, 1, last - from + 1, Math.min(ncols, sh.getLastColumn() || ncols)).getValues().map(function (r) { return r.map(function (v) { return Object.prototype.toString.call(v) === '[object Date]' ? v.getTime() : v; }); });
}

/** Settings that are safe to share: everything in the Setup list that is not a secret, serial, account, email or key. */
function sharedSettings_() {
  var bad = /KEY|SECRET|TOKEN|VIN|MPAN|SERIAL|_SN$|HUB|ACCOUNT|EMAIL|PROXY|PASS|TUYA|GITHUB|SITE|POSTCODE|URL|ADDRESS|DEVICE/i, out = {};
  SETTINGS.forEach(function (s) { if (s.secret || bad.test(s.name)) return; var v = PropertiesService.getScriptProperties().getProperty(s.name); if (v !== null && v !== '') out[s.name] = String(v).slice(0, 80); });
  return out;
}

/** Pure: text safe to share: long hex or base64 strings (link keys, tokens), web links' query strings and email addresses are blanked. */
function shareClean_(v) {
  if (typeof v !== 'string') return v;
  return v.replace(/([?#&](?:o|k|token|key)=)[^\s&"']+/gi, '$1[hidden]').replace(/\b[0-9a-f]{24,}\b/gi, '[hidden]').replace(/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{36,}\b/g, '[hidden]').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]');
}

/** Pure: the live state document (small, no secrets). */
function stateShareBuild_(now) {
  var o = { made: now.getTime(), build: BUILD_NO, settings: sharedSettings_() };
  var specs = { Daily: [40, 400], OctopusDays: [10, 90], OctopusExport: [5, 90], ZappiHours: [4, 400], ZappiPaid: [4, 60], ZappiStatus: [7, 150], CarLog: [4, 200], Tuning: [5, 60], Reconcile: [5, 30], Rates: [7, 20], Notes: [4, 60], UsageDaily: [6, 60], Runs: [8, 100], ShControl: [6, 120], Plugs: [5, 300], Washer: [8, 200], BlendScores: [10, 30], PlugHours: [4, 120], HelmReal: [11, 60], Helm2Days: [7, 60] };
  Object.keys(specs).forEach(function (k) { try { o[k] = tailRows_(k, specs[k][0], specs[k][1]); } catch (e) { o[k] = []; } });
  var from = dayStartMs_(localDate_(now.getTime()));
  ['Readings:13', 'PVDetail:17', 'RoofCheck:6', 'Plans:10', 'Summerhouse:12'].forEach(function (x) { var a = x.split(':'); try { o['today_' + a[0]] = capRowsBetween_(lastRows_(a[0], Number(a[1]), from), from, from + 86400e3); } catch (e) { o['today_' + a[0]] = []; } });
  try { o.Log = tailRows_('Log', 4, 60).map(function (r) { return r.map(shareClean_); }); } catch (e2) { o.Log = []; }
  try { o.HelmSafety = tailRows_('HelmSafety', 4, 300); } catch (e6) { o.HelmSafety = []; }   // Helm's safety findings, to see why plans were refused (11 Dec 2026)
  try { o.ApiTimes = apiTimes_(); } catch (e3) { o.ApiTimes = []; }
  // Every learned correction in force, so their sizes can be checked from the repo (13 Dec 2026 audit: a correction should only fine-tune)
  try {
    var LP = PropertiesService.getScriptProperties(), rc = null; try { rc = learnedRoofCal_(); } catch (erc) { rc = null; }
    var roof = function (r) { return r ? { cal: Math.round(r.cal * 1000) / 1000, days: r.days, method: r.method } : null; };
    o.Learned = { lossFit: parseJson_(LP.getProperty('LOSS_FIT'), null), loadBias: parseJson_(LP.getProperty('LOAD_BIAS'), null), christmas: (function () { try { return xmasRows_().map(function (r) { return [r.date, r.kwh, r.ref]; }); } catch (e) { return null; } })(), hedge: learnedHedge_(),
      roofs: rc ? { east: roof(rc.east), west: roof(rc.west) } : null, blend: (function () { try { var b = blendState_(); return { w: b.w, calOm: b.calOm, calSc: b.calSc, omRatio: b.omRatio }; } catch (eb) { return null; } })(),
      meter: (function () { try { return meterScale_(); } catch (em) { return null; } })(), shEst: parseJson_(LP.getProperty('SH_EST_SCALE'), null),
      battMaxA: parseJson_(LP.getProperty('BATT_MAX_A'), null), pvCalibration: LP.getProperty('PV_CALIBRATION') || '1', planAdapt: parseJson_(LP.getProperty('PLAN_ADAPT'), null), pvRanges: parseJson_(LP.getProperty('PV_RANGES'), null), solarConf: parseJson_(LP.getProperty('SOLAR_CONF'), null), confTrial: parseJson_(LP.getProperty('CONF_TRIAL'), null), confGate: parseJson_(LP.getProperty('CONF_GATE'), null), shProf: parseJson_(LP.getProperty('SH_PROF'), null) };
  } catch (e7) { o.Learned = null; }
  try { o.Deals = deals_(); } catch (e4d) { o.Deals = null; }   // which deal on which day, for the separate checker
  try { o.ForecastToday = forecastTodayShare_(now.getTime()); } catch (e5) { o.ForecastToday = null; }
  try { var PS = PropertiesService.getScriptProperties(); o.Status = { tapo: parseJson_(PS.getProperty('TAPO_CAPTURE_LAST'), null), tapoCheckAt: Number(PS.getProperty('TAPO_CHECK_AT') || 0), tapoLastMade: Number(PS.getProperty('TAPO_LAST_MADE') || 0), heaterRange: parseJson_(PS.getProperty('SH_HEATER_RANGE'), null), heaterModes: parseJson_(PS.getProperty('SH_HEATER_MODES'), null), heaterSpec: parseJson_(PS.getProperty('SH_HEATER_SPEC'), null), heaterSeen: parseJson_(PS.getProperty('SH_SEEN'), null), heaterShadow: parseJson_(PS.getProperty('SH_SHADOW'), null), heaterMode: parseJson_(PS.getProperty('SH_MODE_SEEN'), null), heaterModeWrite: PS.getProperty('SH_MODE_WRITE') || null, heaterSwitch: parseJson_(PS.getProperty('SH_SWITCH'), null), tickProfile: parseJson_(PS.getProperty('TICK_PROFILE'), null), shCtrl: parseJson_(PS.getProperty('SH_CTRL'), null) }; } catch (e4) { o.Status = null; }
  return o;
}

/** At most every 3 hours: write live/state.json so the whole picture can be read from the repo. Never holds keys. */
function stateShareIfDue_(now) {
  if (!ghConfigured_()) return false;
  var props = PropertiesService.getScriptProperties(), ms = now.getTime();
  if (props.getProperty('STATE_BUILD') === String(BUILD_NO) && ms - Number(props.getProperty('STATE_SHARED') || 0) < 3 * 3600e3 - 60e3) return false;
  props.setProperty('STATE_SHARED', String(ms)); props.setProperty('STATE_BUILD', String(BUILD_NO));
  var o = stateShareBuild_(now), js = JSON.stringify(o);
  if (js.length > 900000) { ['today_PVDetail', 'Log', 'Runs'].forEach(function (k) { if (js.length > 900000) { o[k] = []; js = JSON.stringify(o); } }); }
  ghWriteJson_('live/state.json', o, 'State ' + localDate_(ms), true);
  return true;
}

/** Once per half hour: archive ONE older day, walking back from the first archived day to ARCHIVE_FIRST (default 29 Oct 2026), so history before the archive began is kept too. Stops at the first day with no readings. */
function archiveBackfillIfDue_(now) {
  if (!ghConfigured_()) return 0;
  var props = PropertiesService.getScriptProperties(); if (props.getProperty('CAP_BACKFILL2_DONE')) return 0;
  var first = props.getProperty('ARCHIVE_FIRST') || '2026-10-29', t0 = new Date().getTime(), n = 0;
  while (n < 8 && new Date().getTime() - t0 < 100e3) {
    var cur = props.getProperty('CAP_BACKFILL2') || '2026-11-30', d = localDate_(dayStartMs_(cur) - 12 * 3600e3);
    if (d < first) { props.setProperty('CAP_BACKFILL2_DONE', '1'); log_('INFO', 'History copy finished at ' + cur); break; }
    var o = archiveDayBuild_(d);
    if ((!o.Readings || !o.Readings.length) && !(o.ReadingsHist && o.ReadingsHist.length) && !o.dayPack && !(o.Summerhouse && o.Summerhouse.length)) { props.setProperty('CAP_BACKFILL2_DONE', '1'); log_('INFO', 'History copy finished: no readings before ' + cur); break; }
    o.backfilled = true;
    ghWriteJson_('archive/' + d + '.json', o, 'Archive ' + d + ' (history)', true);
    props.setProperty('CAP_BACKFILL2', d); n++;
  }
  return n;
}

/**
 * For the shared copy: today's solar forecasts as day totals (kWh), as they stood at 6am and as they stand now, from the saved feeds
 * (BlendForecasts: our forecast scaled, Solcast scaled, other models, blend), and the kWh made so far. Lets today's accuracy be checked during the day.
 */
function forecastTodayShare_(nowMs) {
  var start = dayStartMs_(localDate_(nowMs)), end = start + 24 * 3600e3, sh = sheet_('BlendForecasts'), last = sh.getLastRow(); if (last < 2) return null;
  var rows = sh.getRange(Math.max(2, last - 60), 1, Math.min(61, last - 1), 7).getValues().map(function (r) { return { t: Number(r[0]), made: new Date(r[1]).getTime(), om: parseJson_(r[2], null), sc: parseJson_(r[3], null), ens: parseJson_(r[4], null), blend: parseJson_(r[5], null), w: parseJson_(r[6], null) }; });
  function totals(b) {
    if (!b) return null; var o = { made: b.made, w: b.w };
    ['om', 'sc', 'ens', 'blend'].forEach(function (f) { var a = b[f]; if (!a) { o[f] = null; return; } var sum = 0; for (var k = 0; k < a.length; k++) { var t = b.t + k * SLOT_MS; if (t >= start && t < end && a[k] !== null) sum += a[k] * 0.5; } o[f] = Math.round(sum * 100) / 100; });
    return o;
  }
  var at6 = null, newest = null;
  rows.forEach(function (r) { if (r.made <= start + 6.25 * 3600e3 && r.t <= start + 8 * 3600e3 && (!at6 || r.made > at6.made)) at6 = r; if (!newest || r.made > newest.made) newest = r; });
  var rd = lastRows_('Readings', 8, start), made = rd.length ? Number(rd[rd.length - 1][7]) : null;
  return { date: localDate_(nowMs), at6: totals(at6), now: totals(newest), madeKwh: made };
}
