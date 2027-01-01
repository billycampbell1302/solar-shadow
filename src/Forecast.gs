/**
 * Forecast.gs - solar and house-load forecasts, as maps of slotStartMs -> kW.
 * Solar: Open-Meteo tilted-irradiance forecast for each roof array (free).
 * Solcast and learned bias corrections come later, from the logged data.
 */

var SLOT_MS = 30 * 60 * 1000;
function slotStart_(d) { return Math.floor(d.getTime() / SLOT_MS) * SLOT_MS; }

/**
 * Open-Meteo is a free shared service and Google's servers share addresses with thousands of other scripts, so it sometimes
 * answers "429 too many requests". So the raw forecast is cached for 2 hours, and if Open-Meteo refuses we carry on with the
 * last good copy (up to 12 hours old) instead of failing the plan. The cache holds only the sunlight numbers, nothing private.
 */
var OM_FRESH_MS = 2 * 3600e3, OM_STALE_MS = 12 * 3600e3;

var OM_VARS = 'global_tilted_irradiance,temperature_2m,wind_speed_10m,shortwave_radiation,cloud_cover,wind_direction_10m,precipitation,relative_humidity_2m,direct_normal_irradiance,diffuse_radiation';
function omUrl_(a) {
  return 'https://api.open-meteo.com/v1/forecast?latitude=' + CONFIG.lat + '&longitude=' + CONFIG.lon + '&hourly=' + OM_VARS + '&wind_speed_unit=ms&tilt=' + a.tilt + '&azimuth=' + a.azimuth + '&forecast_days=3&timezone=GMT';
}

/** Ask Open-Meteo directly, one reply per roof array: { name: parsed JSON }. Throws with Open-Meteo's own reason when refused. */
function omFetchRaw_() {
  var raw = {};
  CONFIG.arrays.forEach(function (a) {
    var url = omUrl_(a);
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true }), code = res.getResponseCode();
    if (code === 429 || code >= 500) { Utilities.sleep(2500); res = UrlFetchApp.fetch(url, { muteHttpExceptions: true }); code = res.getResponseCode(); }   // one polite retry
    if (code !== 200) { var why = ''; try { var eb = JSON.parse(res.getContentText()); why = eb.reason || eb.error || ''; } catch (e0) { why = String(res.getContentText()).slice(0, 120); } throw new Error('Open-Meteo HTTP ' + code + (why ? ': ' + String(why).slice(0, 160) : '')); }
    raw[a.name] = JSON.parse(res.getContentText());
  });
  return raw;
}

/** Turn the raw replies (from Open-Meteo directly, or the copy the GitHub job saved) into the shape the planner uses. */
function omParse_(raw, time) {
  var arrays = {}, temp = null, temps = {}, wx = {};
  CONFIG.arrays.forEach(function (a) {
    var j = raw[a.name]; if (!j || !j.hourly) throw new Error('Open-Meteo reply missing for ' + a.name);
    var t = j.hourly.time, g = j.hourly.global_tilted_irradiance, m = {};
    for (var i = 0; i < t.length; i++) m[Date.parse(t[i] + ':00Z')] = Math.round((g[i] || 0) * 10) / 10;   // W/m2, mean of the PRECEDING hour
    arrays[a.name] = m;
    if (temp === null) { temp = j.hourly.temperature_2m[0]; for (var q = 0; q < t.length; q++) { var ms0 = Date.parse(t[q] + ':00Z'); if (j.hourly.temperature_2m[q] !== null) temps[ms0] = j.hourly.temperature_2m[q]; function hv(n) { return j.hourly[n] ? j.hourly[n][q] : null; } wx[ms0] = [hv('wind_speed_10m'), hv('shortwave_radiation'), hv('cloud_cover'), hv('wind_direction_10m'), hv('precipitation'), hv('relative_humidity_2m'), hv('direct_normal_irradiance'), hv('diffuse_radiation')]; } }
  });
  return { time: time, arrays: arrays, temp: temp, temps: temps, wx: wx };
}

function omFetchAll_() { return omParse_(omFetchRaw_(), new Date().getTime()); }

/**
 * Open-Meteo refuses Google's shared addresses (HTTP 429) for hours at a time. A GitHub job (.github/workflows/weather.yml) asks from GitHub's side
 * every hour and saves the raw replies to live/weather.json in the private repo; this reads that copy. null when not set up, too old, or unreadable.
 */
var OM_GH_MAX_MS = 5 * 3600e3;
function omFromGithub_(now) {
  if (!ghConfigured_()) return null;
  var f = null;
  try { f = ghReadJson_('live/weather.json'); } catch (e) { log_('WARN', 'weather copy from GitHub: ' + e.message); }
  omAskGithub_(now, f);
  try {
    if (!f || !f.raw || !(now - f.made < OM_GH_MAX_MS)) return null;
    return omParse_(f.raw, f.made);
  } catch (e2) { log_('WARN', 'weather copy from GitHub: ' + e2.message); return null; }
}

/**
 * GitHub's hourly timer is not dependable (it can be late by hours), so when the saved copy is old or missing we ask for a fresh one: writing a small
 * request file makes the weather job run straight away. At most once every 40 minutes.
 */
function omAskGithub_(now, f) {
  if (f && f.made && now - f.made < 65 * 60e3) return;
  var props = PropertiesService.getScriptProperties();
  if (now - Number(props.getProperty('OM_GH_ASK') || 0) < 30 * 60e3) return;
  props.setProperty('OM_GH_ASK', String(now));
  try { ghWriteJson_('live/weather-request.json', { asked: now }, 'Weather request', true); }
  catch (e) { log_('WARN', 'Could not ask GitHub for a weather copy: ' + e.message); }
}

function omForecast_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  var cache = parseJson_(props.getProperty('OM_CACHE'), null);
  if (cache && now - cache.time < 60 * 60e3) return cache;   // fresh enough: GitHub's copy is hourly
  // Google's shared addresses are refused by Open-Meteo most of the time ("daily limit"), so GitHub's hourly copy comes first; Open-Meteo is asked
  // directly only when that copy is missing or older than 90 minutes.
  var gh = omFromGithub_(now);
  if (gh && now - gh.time < 90 * 60e3 && (!cache || gh.time > cache.time)) { props.setProperty('OM_SRC', 'github|' + now); try { props.setProperty('OM_CACHE', JSON.stringify(gh)); } catch (e) { /* too big */ } return gh; }
  if (cache && now - cache.time < OM_FRESH_MS + 30 * 60e3 && gh && gh.time <= cache.time) return cache;   // GitHub has nothing newer yet: keep ours a little longer
  var failAt = Number(props.getProperty('OM_FAIL_AT') || 0);
  if (failAt && now - failAt < 30 * 60e3) {            // Open-Meteo refused us a moment ago: do not hammer it every reading
    var gh0 = omFromGithub_(now); if (gh0 && (!cache || gh0.time > cache.time)) { props.setProperty('OM_SRC', 'github|' + now); try { props.setProperty('OM_CACHE', JSON.stringify(gh0)); } catch (e) { /* too big */ } return gh0; }
    if (cache && now - cache.time < OM_STALE_MS) return cache;
    throw new Error('Open-Meteo HTTP 429 (paused, retrying soon)');
  }
  try {
    var fresh = omFetchAll_(); props.deleteProperty('OM_FAIL_AT'); props.setProperty('OM_SRC', 'direct|' + now);
    try { props.setProperty('OM_CACHE', JSON.stringify(fresh)); } catch (e) { /* too big for a property: just do without the cache */ }
    return fresh;
  } catch (e2) {
    props.setProperty('OM_FAIL_AT', String(now));
    var gh1 = omFromGithub_(now); if (gh1 && (!cache || gh1.time > cache.time)) { props.setProperty('OM_SRC', 'github|' + now); log_('INFO', 'Open-Meteo refused us (' + e2.message + '); using the copy GitHub saved ' + Math.round((now - gh1.time) / 60000) + ' min ago'); try { props.setProperty('OM_CACHE', JSON.stringify(gh1)); } catch (e) { /* too big */ } return gh1; }
    if (cache && now - cache.time < OM_STALE_MS) { log_('WARN', 'Open-Meteo unavailable (' + e2.message + '), using the forecast from ' + Math.round((now - cache.time) / 60000) + ' min ago'); return cache; }
    throw e2;
  }
}

/** Last resort when Open-Meteo is refusing us and we hold no recent copy: the newest Solcast forecast (already in kW for both roofs). null if none. */
function solcastFallback_() {
  if (!solcastConfigured_()) return null;
  var now = new Date().getTime(), snaps = solcastSnapObjs_(now - 14 * 3600e3), out = {}, nowSlot = slotStart_(new Date()), n = 0;
  for (var k = 0; k < CONFIG.horizonSlots + 4; k++) { var s = nowSlot + k * SLOT_MS, v = fcValueAt_(snaps, s, now); if (v !== null && v !== undefined) { out[s] = Number(v); n++; } }
  if (n < 8) return null;
  out.__temp = Number(parseJson_(PropertiesService.getScriptProperties().getProperty('LAST_READING'), {}).tempC) || 5; out.__cal = 1;
  return out;
}

/** The ONE roof formula: its size, the sunlight on it (W/m2), the performance factor and the tree shade. Used live and when a past half hour is rebuilt. */
function roofKw_(kwp, w, perf, shade) { return kwp * (w / 1000) * perf * shade; }

function solarForecast_() {
  var out = {}, manual = Number(prop_('PV_CALIBRATION', '1')) || 1, om;
  try { om = omForecast_(); }
  catch (e) {
    var fb = solcastFallback_();
    if (!fb) throw e;
    log_('WARN', 'Open-Meteo unavailable (' + e.message + '), planning on the latest Solcast forecast instead');
    return fb;
  }
  var rc = null; try { rc = learnedRoofCal_(); } catch (er) { rc = null; }
  // Each roof is its own model: its size, its own sunlight, the shade, and ONLY the correction learned from that roof's own readings.
  // The whole-system forecast is nothing but the roofs added up. (PV_CALIBRATION is an optional manual multiplier on every roof, default 1.)
  out.__roofU = {}; out.__roofF = {};
  var firstU = 0, firstF = 0, nowSlot0 = slotStart_(new Date());
  CONFIG.arrays.forEach(function (a) {
    var byHourEnd = om.arrays[a.name] || {};
    out.__roofU[a.name] = {}; out.__roofF[a.name] = {};
    for (var k = 0; k < CONFIG.horizonSlots + 4; k++) {
      var s = nowSlot0 + k * SLOT_MS, hourEnd = Math.floor(s / 3600e3) * 3600e3 + 3600e3;
      var w = byHourEnd[hourEnd];
      if (w === undefined) continue;
      var u = roofKw_(a.kwp, w, CONFIG.pvPerformance, shade_(new Date(s))), f = u * roofFactor_(rc, a.name, Number(Utilities.formatDate(new Date(s), CONFIG.tz, 'H')), s) * manual;
      out.__roofU[a.name][s] = u; out.__roofF[a.name][s] = f;
      out[s] = (out[s] || 0) + f;   // the whole-system forecast IS the roofs added up
      if (k === 0) { firstU += u; firstF += f; }
    }
  });
  out.__temp = om.temp;
  out.__cal = firstU > 0 ? firstF / firstU : manual;   // only a readout: the correction the roofs together are getting this half hour
  return out;
}

/**
 * House load for a slot, learned from the Readings sheet.
 * Recent days count more (half-life 14 days). Each weekday-and-half-hour average is pulled towards the
 * all-days average for that half hour, which is itself pulled towards the built-in profile, so a few days of
 * data gives a sensible answer and more data takes over smoothly.
 * Christmas (Christmas.gs) is kept apart: ordinary days are learned from ordinary days (as if the days either side of Christmas met), a Christmas day from
 * all recent days and the same date in earlier years.
 */
function loadModel_() {
  var now = new Date().getTime(), HALF = 14 * 86400e3, K_ALL = 3, K_DOW = 6;
  var today = localDate_(now), X = { d: {}, dw: {}, a: {}, aw: {} }, N = { d: {}, dw: {}, a: {}, aw: {} }, near = false, gap = {}, back = 28;   // X: every recent day; N: ordinary days only
  for (var q = -3; q <= 43 && !near; q++) near = xmasDay_(localDate_(now - q * 86400e3));
  if (near) back = 43;
  var gapOf = function (ds) { if (gap[ds] === undefined) gap[ds] = near ? xmasBetween_(ds, today) : 0; return gap[ds]; };
  var put = function (S, key, slot, kw, w) { S.d[key] = (S.d[key] || 0) + kw * w; S.dw[key] = (S.dw[key] || 0) + w; S.a[slot] = (S.a[slot] || 0) + kw * w; S.aw[slot] = (S.aw[slot] || 0) + w; };
  // When the app runs the summerhouse heater, the heater is planned on its own: take its measured power out of the past house load here,
  // and add back what the heating plan expects for each half hour below.
  var heaterOut = false, hAt = null; try { heaterOut = shControlOn_(); if (heaterOut) hAt = heaterKwAtFn_(now - back * 86400e3); } catch (eh) { heaterOut = false; }
  lastRows_('Readings', 6, now - back * 86400e3).forEach(function (r) {
    var kw = Number(r[4]);
    if (r[4] === '' || isNaN(kw)) return;
    if (heaterOut) {
      var tt = new Date(r[0]).getTime(), dw = dowOf_(new Date(tt)), hh = hourOf_(new Date(tt));
      // a working-day half hour (00:30-17:00: the overnight soak on the cheap rate, then the working day) from before the heater was measured
      // holds an unknown amount of heater: it would count the heater twice (once here, once in the heating plan), so the house's own use is not
      // learned from it. (Until 11 Dec 2026 this started at 05:00, so the overnight soak was learned as house use; found by the house-use engine.)
      if (hAt.known && !hAt.known(tt) && dw >= 1 && dw <= 5 && hh >= 0.5 && hh < 17) return;
      kw = Math.max(0, kw - hAt(tt));
    }
    var t = new Date(r[0]), age = now - t.getTime(), slot = Math.floor(hourOf_(t) * 2) % 48;   // the half hour the reading is in (Math.round put :15-:29 and :45-:59 in the next one: audit 16 Dec 2026, +2.1% MAE)
    var key = dowOf_(t) + ':' + slot, ds = localDate_(t.getTime());
    if (skipDay_(ds)) return;   // a day Helm takes nothing from (Christmas.gs)
    if (age <= 28 * 86400e3) put(X, key, slot, kw, Math.pow(0.5, age / HALF));
    if (near && !xmasDay_(ds)) { var ageN = age - gapOf(ds) * 86400e3; if (ageN <= 28 * 86400e3) put(N, key, slot, kw, Math.pow(0.5, ageN / HALF)); }
  });
  if (!near) N = X;
  var past = null, refNow = 0; if (near) { try { past = xmasPast_(xmasRows_(), today); var rs = 0, rn = 0; for (var u = 0; u < 48; u++) if (N.aw[u] > 0) { rs += N.a[u] / N.aw[u]; rn++; } refNow = rn >= 44 ? rs / rn : 0; } catch (ex) { past = null; } }
  var plannedAt = heaterOut ? heaterPlanFn_(now) : null;
  // LOAD_SOURCE = auto (25 Dec 2026, Billy: it has to learn by itself): Helm's own method, until another one wins the engine's nightly contest (Solar-Model
  // run_house.py: the last 28 days, clear of chance), then the winner, for as long as it goes on winning.
  // LOAD_SOURCE = engine: the house-use engine's forecast replaces the learned base below (Helm's heating plan is still added). Only while
  // the app runs the heater (the engine's forecast leaves the heater out); any half hour the engine does not cover keeps Helm's own method.
  var eng = null; try { var lsrc = String(prop_('LOAD_SOURCE', 'auto')).toLowerCase(); if (heaterOut && lsrc !== 'helm') { eng = smHouseFeed_(); if (lsrc === 'auto' && eng && (!eng.method || eng.method === 'helm')) eng = null; } } catch (ee) { eng = null; }
  var eveBias = 1, eveN = 1; try { var lb = parseJson_(PropertiesService.getScriptProperties().getProperty('LOAD_BIAS'), null); if (lb && lb.r > 0) eveBias = eveN = lb.r; if (lb && lb.nr > 0) eveN = lb.nr; } catch (elb) { eveBias = eveN = 1; }
  return function (d) {
    var dd = near ? localDate_(d.getTime()) : '', xm = near && xmasDay_(dd), S = xm ? X : N, slot = Math.round(hourOf_(d) * 2) % 48;
    if (eng) { var ev = smHouseAt_(eng, d.getTime(), now, 36 * 3600e3); if (ev !== null) return (xm ? xmasBlend_(ev, past, dd, slot, refNow) : ev) + plannedAt(d.getTime()); }
    var key = dowOf_(d) + ':' + slot, prior = fallbackLoad_(d) - (heaterOut ? heaterKw_(d) : 0);
    var allMean = ((S.a[slot] || 0) + K_ALL * prior) / ((S.aw[slot] || 0) + K_ALL);
    var base = ((S.d[key] || 0) + K_DOW * allMean) / ((S.dw[key] || 0) + K_DOW);
    if (slot >= 32) base *= xm || !near ? eveBias : eveN;   // 16:00-24:00: corrected by how the last few evenings really went (loadBiasUpdate_)
    if (xm) base = xmasBlend_(base, past, dd, slot, refNow);
    return heaterOut ? base + plannedAt(d.getTime()) : base;
  };
}

/** The summerhouse heater's power at a moment in the past (kW): the Tapo plug's 5-minute reading where there is one, else the heater's own
 *  heating flag times its measured kW. */
function heaterKwAtFn_(fromMs) {
  var pm = {}, flags = [], kw = heaterRatedKw_();
  try { pm = heaterPowerMap_(fromMs); } catch (e) { pm = {}; }
  try { flags = summerhouseRows_(new Date().getTime()).filter(function (r) { return r.t >= fromMs && r.heat !== null; }); } catch (e2) { flags = []; }
  function near(t) {
    var lo = 0, hi = flags.length - 1; if (hi < 0) return null;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (flags[mid].t < t) lo = mid + 1; else hi = mid; }
    var best = flags[lo], prev = flags[lo - 1]; if (prev && Math.abs(prev.t - t) < Math.abs(best.t - t)) best = prev;
    return best && Math.abs(best.t - t) <= 8 * 60e3 ? best : null;
  }
  var fn = function (t) {
    var k = Math.floor(t / 300000) * 300000; if (pm[k] !== undefined) return pm[k]; if (pm[k - 300000] !== undefined) return pm[k - 300000];
    var b = near(t); return b && b.heat ? kw : 0;
  };
  /** Was the heater's power at t really known (its plug, or its own heating flag)? Before the plug (26 Nov 2026) it mostly was not. */
  fn.known = function (t) { var k = Math.floor(t / 300000) * 300000; return pm[k] !== undefined || pm[k - 300000] !== undefined || near(t) !== null; };
  return fn;
}

/**
 * Pure: how a heating day's energy spreads over the half hours. hist = { date: [24 kWh] } of measured heater days on working days.
 * Returns { night: [48 shares], day: [48 shares] }, each adding to 1 over its own blocks (night soak 00:30-05:30; day 07:00-17:00).
 * With fewer than 2 measured days it uses a front-loaded shape: the heater runs flat out first, then tops up.
 */
function heaterProfile_(hist) {
  var nightS = [], dayS = [], i, ds = Object.keys(hist || {}).filter(function (k) { return Array.isArray(hist[k]) && hist[k].length === 24; });
  for (i = 0; i < 48; i++) { nightS.push(0); dayS.push(0); }
  var inNight = function (s) { return s >= 1 && s < 11; }, inDay = function (s) { return s >= 14 && s < 34; };
  if (ds.length >= 2) {
    ds.forEach(function (k) { for (var s = 0; s < 48; s++) { var e = (Number(hist[k][Math.floor(s / 2)]) || 0) / 2; if (inNight(s)) nightS[s] += e; else if (inDay(s)) dayS[s] += e; } });
  } else {
    for (i = 1; i < 11; i++) nightS[i] = 11 - i;
    for (i = 14; i < 24; i++) dayS[i] = (24 - i) * 0.8;
    for (i = 24; i < 34; i++) dayS[i] = 0.2;
  }
  var tn = nightS.reduce(function (a, b) { return a + b; }, 0), td = dayS.reduce(function (a, b) { return a + b; }, 0);
  return { night: nightS.map(function (v) { return tn > 0 ? v / tn : 0; }), day: dayS.map(function (v) { return td > 0 ? v / td : 0; }), days: ds.length };
}

/** Planned heater kW for the half hour starting at ms, from that day's summerhouse heating plan and the learned shape. */
function heaterPlanFn_(nowMs) {
  var plans = {}, prof = null;
  try { var from = localDate_(nowMs - 21 * 86400e3), H = plugHoursRange_(from, localDate_(nowMs - 86400e3)), hist = {};
    Object.keys(H).forEach(function (ds) { var n = Object.keys(H[ds]).filter(function (k) { return PLUG_HEATER.test(k); })[0], wd = Number(Utilities.formatDate(new Date(dayStartMs_(ds) + 12 * 3600e3), CONFIG.tz, 'u'));
      if (n && shWorkdayAt_(ds, wd)) hist[ds] = H[ds][n]; });
    prof = heaterProfile_(hist); } catch (e) { prof = heaterProfile_({}); }
  return function (ms) {
    var ds = localDate_(ms); if (!plans[ds]) { try { plans[ds] = shPlanFor_(ds, nowMs); } catch (e2) { plans[ds] = {}; } }
    var est = plans[ds] && plans[ds].est; if (!est) return 0;
    var s = Math.round((ms - dayStartMs_(ds)) / SLOT_MS); if (s < 0 || s > 47) return 0;
    return ((est.nightKwh || 0) * prof.night[s] + (est.dayKwh || 0) * prof.day[s]) / 0.5;
  };
}

function fallbackLoad_(d) {
  var h = hourOf_(d), mon = Number(Utilities.formatDate(d, CONFIG.tz, 'M'));
  function bell(x, a, b) { return x <= a || x >= b ? 0 : Math.pow(Math.sin(Math.PI * (x - a) / (b - a)), 1.5); }
  var shape = 0.3 + 0.7 * bell(h, 6.5, 9.5) + 1.1 * bell(h, 16.5, 22);
  var norm = 0; for (var s = 0; s < 48; s++) norm += (0.3 + 0.7 * bell(s / 2, 6.5, 9.5) + 1.1 * bell(s / 2, 16.5, 22)) * 0.5;
  var perDay = CONFIG.houseKwhPerDay * (mon >= 11 || mon <= 2 ? CONFIG.winterLoadFactor : 1);
  return shape * perDay / norm + heaterKw_(d);
}

function heaterKw_(d) {
  var h = hourOf_(d), dow = dowOf_(d), kw = 0;
  CONFIG.heater.schedule.forEach(function (s) { if (s.days.indexOf(dow) >= 0 && h >= s.from && h < s.to) kw = CONFIG.heater.kw; });
  return kw;
}


/**
 * House use from 16:00 to midnight was forecast too high on 8 of 9 days up to 2 Dec 2026 (by about 1 kWh, 15%). Once a day, the evening forecast is
 * nudged by how the last three finished evenings went against what was forecast for them (the heater is off then, so this is the house itself).
 * Multiplicative and damped, so it settles rather than swings: r = r * (actual / forecast)^0.5, kept between 0.85 and 1.15 (0.7 until 13 Dec 2026:
 * a correction is only for fine adjustment; anything bigger means the house model itself needs fixing).
 * Ordinary days have their own (nr): it stands still over Christmas and is used again afterwards (Christmas.gs).
 */
function loadBiasStep_(rPrev, actualKwh, forecastKwh) {
  if (!(forecastKwh > 1) || !(actualKwh >= 0)) return rPrev;
  return Math.round(Math.max(0.85, Math.min(1.15, rPrev * Math.pow(actualKwh / forecastKwh, 0.5))) * 1000) / 1000;
}
function loadBiasUpdate_() {
  var p = PropertiesService.getScriptProperties(), prev = parseJson_(p.getProperty('LOAD_BIAS'), { r: 1 }), today = localDate_(new Date().getTime());
  if (prev.date === today) return prev;
  var sh = sheet_('DayPacks'), last = sh.getLastRow(), A = 0, F = 0, n = 0, seen = {}, xm = xmasDay_(today);
  if (!xm && prev.nr > 0) prev.r = prev.nr;
  if (last >= 2) sh.getRange(Math.max(2, last - (xm ? 12 : 26)), 1, Math.min(xm ? 13 : 27, last - 1), 3).getValues().reverse().forEach(function (r) {
    var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10); if (n >= 3 || seen[ds] || ds >= today || !learnDay_(ds, today) || (!n && prev.upto && !xm && ds <= prev.upto)) return;
    var pk = parseJson_(r[2], null); if (!pk || !pk.fullDay || !pk.loadKw || !pk.loadFcKw) return; seen[ds] = 1;
    var a = 0, f = 0, k = 0; for (var i = 32; i < 48; i++) { if (pk.loadKw[i] !== null && pk.loadFcKw[i] !== null && pk.loadKw[i] !== undefined && pk.loadFcKw[i] !== undefined) { a += pk.loadKw[i] * 0.5; f += pk.loadFcKw[i] * 0.5; k++; } }
    if (k >= 12) { A += a; F += f; n++; }
  });
  var newest = Object.keys(seen).sort().pop();
  var out = { r: n >= 2 ? loadBiasStep_(prev.r || 1, A, F) : (prev.r || 1), date: today, upto: !xm && n >= 2 ? newest : prev.upto || '', days: n, actual: Math.round(A * 10) / 10, forecast: Math.round(F * 10) / 10 };
  out.nr = xm ? prev.nr || prev.r || 1 : out.r;
  p.setProperty('LOAD_BIAS', JSON.stringify(out));
  if (n >= 2) log_('INFO', 'Evening house-use correction x' + out.r + ' (last ' + n + ' evenings: ' + out.actual + ' kWh used, ' + out.forecast + ' forecast).');
  return out;
}
