/**
 * Solar.gs - the Solar tab: everything the solar prediction is built from and checked against, in one read-only call.
 * Reads our own sheets only (PVDetail, WeatherFc, WeatherActual, DayPacks, PVCheck) and the learned settings.
 */

function solSheetInfo_(name) {
  var sh = sheet_(name), last = sh.getLastRow(), o = { name: name, rows: Math.max(0, last - 1), from: null, to: null };
  if (last >= 2) { var a = sh.getRange(2, 1, 1, 1).getValues()[0][0], b = sh.getRange(last, 1, 1, 1).getValues()[0][0]; o.from = a instanceof Date ? a.getTime() : (Date.parse(a) || null); o.to = b instanceof Date ? b.getTime() : (Date.parse(b) || null); }
  return o;
}

/** Pure: PVDetail rows ({t, s1, s2, lim}) -> 48 half-hour averages for the local day starting at startMs. */
function solStringSlots_(rows, startMs) {
  var s1 = [], s2 = [], n1 = [], n2 = [], lim = [], i;
  for (i = 0; i < 48; i++) { s1.push(0); s2.push(0); n1.push(0); n2.push(0); lim.push(0); }
  rows.forEach(function (r) {
    var k = Math.floor((r.t - startMs) / 1800e3); if (k < 0 || k > 47) return;
    if (r.s1 !== null && !isNaN(r.s1)) { s1[k] += r.s1; n1[k]++; } if (r.s2 !== null && !isNaN(r.s2)) { s2[k] += r.s2; n2[k]++; } if (r.lim === 1) lim[k]++;
  });
  return { s1: s1.map(function (v, k) { return n1[k] ? round_(v / n1[k], 3) : null; }), s2: s2.map(function (v, k) { return n2[k] ? round_(v / n2[k], 3) : null; }), limited: lim };
}

/** Pure: the sunlight forecast the model had for each UTC hour of a date, using the newest snapshot made at least leadH hours before that hour. snaps = [{made, first, d}] */
function solFcHours_(snaps, dateStr, leadH, nowMs) {
  var base = Date.parse(dateStr + 'T00:00:00Z'), out = { gE: [], gW: [], sw: [], cloud: [], temp: [], wind: [], rain: [], hum: [], dir: [] };
  function cov(s, ms) { var a = s.d && (s.d.sw || s.d.temp || s.d.gE), n = a && a.length ? a.length : 24; return ms >= s.first && ms < s.first + n * 3600e3; }
  for (var h = 0; h < 24; h++) {
    var ms = base + h * 3600e3, best = null, future = nowMs !== undefined && ms >= nowMs;
    // hours still to come: the newest forecast (it keeps adapting); hours gone: the newest made leadH before, else the newest made before the hour (never later = no hindsight)
    snaps.forEach(function (s) { if (cov(s, ms) && (future ? s.made <= nowMs : s.made <= ms - leadH * 3600e3) && (!best || s.made > best.made)) best = s; });
    if (!best && !future) snaps.forEach(function (s) { if (cov(s, ms) && s.made <= ms && (!best || s.made > best.made)) best = s; });
    var i = best ? Math.round((ms - best.first) / 3600e3) : -1;
    ['gE', 'gW', 'sw', 'cloud', 'temp', 'wind', 'rain', 'hum', 'dir'].forEach(function (k) { out[k].push(best && best.d[k] ? best.d[k][i] : null); });
  }
  return out;
}

/** Pure: one roof's forecast (kW) for the half hour starting at slotMs, rebuilt from the hourly sunlight forecast that was saved before that half hour (the newest snapshot made at or before it, no more than 6 hours earlier). Same sums as the live forecast: size x sunlight x panel performance x shade x correction. null when no forecast had been saved yet. snaps = [{made, first, d: {key: [..]}}]. */
function solRoofFromWx_(snaps, slotMs, key, kwp, perf, shade, corr) {
  var hourEnd = Math.floor(slotMs / 3600e3) * 3600e3 + 3600e3, best = null;
  snaps.forEach(function (s) { var a = s.d && s.d[key]; if (a && s.made <= slotMs && slotMs - s.made <= 6 * 3600e3 && hourEnd >= s.first && hourEnd < s.first + a.length * 3600e3 && (!best || s.made > best.made)) best = s; });
  if (!best) return null; var g = best.d[key][Math.round((hourEnd - best.first) / 3600e3)];
  return g === null || g === undefined ? null : Math.round(roofKw_(kwp, g, perf, shade) * corr * 1000) / 1000;
}

/** Pure: the hourly sunlight forecast labelled at exactly ms (an hour end), from the newest snapshot made at least leadH hours before ms. null when none holds it. */
function solFcAt_(snaps, ms, leadH) {
  var best = null;
  snaps.forEach(function (s) { if (s.made <= ms - leadH * 3600e3 && ms >= s.first && ms < s.first + 24 * 3600e3 && (!best || s.made > best.made)) best = s; });
  if (!best) return null; var i = Math.round((ms - best.first) / 3600e3);
  return { gE: best.d.gE ? best.d.gE[i] : null, gW: best.d.gW ? best.d.gW[i] : null };
}

/** Pure: for each model, its sunshine (and cloud) for each UTC hour of a date, from the newest snapshot made at least leadH hours before that hour. snaps = [{made, first, d: {model: {sw, cloud...}}}] */
function solModelDay_(snaps, dateStr, leadH) {
  var base = Date.parse(dateStr + 'T00:00:00Z'), out = {};
  for (var h = 0; h < 24; h++) {
    var ms = base + h * 3600e3, best = null;
    snaps.forEach(function (s) { if (s.made <= ms - leadH * 3600e3 && ms >= s.first && ms < s.first + 24 * 3600e3 && (!best || s.made > best.made)) best = s; });
    if (!best) continue; var i = Math.round((ms - best.first) / 3600e3);
    Object.keys(best.d).forEach(function (m) { var o = out[m] || (out[m] = { sw: [], cloud: [] }); o.sw[h] = best.d[m].sw ? best.d[m].sw[i] : null; o.cloud[h] = best.d[m].cloud ? best.d[m].cloud[i] : null; });
  }
  Object.keys(out).forEach(function (m) { for (var h2 = 0; h2 < 24; h2++) { if (out[m].sw[h2] === undefined) out[m].sw[h2] = null; if (out[m].cloud[h2] === undefined) out[m].cloud[h2] = null; } });
  return out;
}

/** Pure: how close each model was to the real sunshine over the given dates. actualByDate = { date: [24 hourly sw] }. Returns [{model, maeW, biasPct, days}] best first. Only daylight hours count. */
function solModelScore_(snaps, actualByDate, leadH) {
  var acc = {};
  Object.keys(actualByDate).forEach(function (ds) {
    var act = actualByDate[ds], md = solModelDay_(snaps, ds, leadH);
    Object.keys(md).forEach(function (m) {
      var e = 0, n = 0, fs = 0, as = 0;
      for (var h = 0; h < 24; h++) { var a = act[h], f = md[m].sw[h]; if (a === null || a === undefined || f === null || f === undefined || a < 20) continue; e += Math.abs(f - a); fs += f; as += a; n++; }
      if (n < 3) return; var o = acc[m] || (acc[m] = { e: 0, n: 0, f: 0, a: 0, days: 0 }); o.e += e; o.n += n; o.f += fs; o.a += as; o.days++;
    });
  });
  return Object.keys(acc).map(function (m) { var o = acc[m]; return { model: m, maeW: round_(o.e / o.n, 1), biasPct: o.a > 0 ? round_((o.f - o.a) / o.a * 100, 0) : null, days: o.days }; }).sort(function (x, y) { return x.maeW - y.maeW; });
}

/** Pure: each roof's own forecast for each half hour of a day. Half hours already past use the snapshot saved at the time (the newest one made at or before it, no older than 3 hours, as for the main forecast). Half hours still to come use the newest snapshot of all, so the line runs on to midnight (or into tomorrow) and keeps adapting until the time has passed. snaps = [{t, east:[kW], west:[kW]}] sorted by t. */
function solRoofFcFromSnaps_(snaps, startMs, nowSlotMs) {
  var e = [], w = [], newest = snaps.length ? snaps[snaps.length - 1] : null;
  for (var k = 0; k < 48; k++) {
    var s = startMs + k * 1800e3, best = null, past = nowSlotMs === undefined || s < nowSlotMs;
    if (past) { for (var i = 0; i < snaps.length; i++) { if (snaps[i].t <= s) best = snaps[i]; else break; } var off0 = best ? Math.round((s - best.t) / 1800e3) : -1; if (!(best && off0 >= 0 && off0 <= 6)) best = null; }
    else best = newest;
    var off = best ? Math.round((s - best.t) / 1800e3) : -1;
    if (best && off >= 0 && best.east[off] !== undefined && best.west[off] !== undefined) { e.push(best.east[off]); w.push(best.west[off]); } else { e.push(null); w.push(null); }
  }
  return { east: e, west: w };
}

function solSum_(a) { var s = 0, n = 0; (a || []).forEach(function (v) { if (v !== null && v !== undefined && !isNaN(v)) { s += v; n++; } }); return n ? s : null; }

function getSolarModel(key, dateStr) {
  requireView_(key);
  var now = new Date().getTime(), today = localDate_(now), tomorrow = localDate_(nextDayStartMs_(dayStartMs_(today)) + 3600e3), nowSlot = slotStart_(new Date(now)), date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '')) ? String(dateStr) : today;
  if (date > tomorrow) date = tomorrow;
  var kwpE = CONFIG.arrays[0].kwp, kwpW = CONFIG.arrays[1].kwp;
  var hedge = 1; try { hedge = learnedHedge_(); } catch (e1) { /* optional */ }
  var out = { date: date, today: today, tomorrow: tomorrow, config: { arrays: CONFIG.arrays, hedge: hedge, shade: CONFIG.shadeRecovery[Number(date.slice(5, 7)) - 1] || 1 } };
  out.capture = ['PVDetail', 'WeatherFc', 'WeatherModels', 'WeatherActual', 'RawHourly', 'InverterSettings', 'Notes', 'RoofForecasts', 'RoofCheck', 'BlendForecasts', 'BlendScores', 'PVCheck', 'SolcastSnaps'].map(solSheetInfo_);
  // the chosen day, half hour by half hour
  var start = dayStartMs_(date), end = nextDayStartMs_(start), c = dayCacheGet_(date), p = c ? c.pack : null;
  var rows = lastRows_('PVDetail', 15, start - 3600e3).map(function (r) { return { t: new Date(r[0]).getTime(), s1: r[1] === '' ? null : Number(r[1]), s2: r[2] === '' ? null : Number(r[2]), lim: r[14] === '' ? null : Number(r[14]) }; });
  var dayRows = rows.filter(function (r) { return r.t >= start && r.t < end; }), ss = solStringSlots_(dayRows, start);
  out.day = { startMs: start, pvKw: p ? p.pvKw : null, pvFcKw: p ? p.pvFcKw : null, east: roofOfString1_() === 'east' ? ss.s1 : ss.s2, west: roofOfString1_() === 'east' ? ss.s2 : ss.s1, limited: ss.limited, stringsFound: dayRows.some(function (r) { return r.s1 !== null || r.s2 !== null; }) };
  // weather behind the forecast, against what really happened
  var wd = Utilities.formatDate(new Date(start + 12 * 3600e3), 'GMT', 'yyyy-MM-dd'), act = null;
  var wa = sheet_('WeatherActual'), wl = wa.getLastRow();
  if (wl >= 2) wa.getRange(Math.max(2, wl - 40), 1, Math.min(41, wl - 1), 3).getValues().forEach(function (r) { var k = r[0] instanceof Date ? Utilities.formatDate(r[0], 'GMT', 'yyyy-MM-dd') : String(r[0]); if (k === wd) act = parseJson_(r[2], null); });
  var snaps = [], fl = sheet_('WeatherFc').getLastRow();
  if (fl >= 2) sheet_('WeatherFc').getRange(Math.max(2, fl - 130), 1, Math.min(131, fl - 1), 3).getValues().forEach(function (r) { var d = parseJson_(r[2], null); if (d) snaps.push({ made: new Date(r[0]).getTime(), first: Number(r[1]), d: d }); });
  var soFar = false;
  if (!act && wd === Utilities.formatDate(new Date(now), 'GMT', 'yyyy-MM-dd')) { try { act = wxTodaySoFar_(now); soFar = !!act; } catch (eSf) { act = null; } }
  out.day.weather = { date: wd, forecast: solFcHours_(snaps, wd, 6, now), actual: act, soFar: soFar, upto: soFar ? act.upto : null };
  // which way each roof really faces: the last few days of each string against the saved sunlight forecast for those hours (nothing is changed by this, it is only an estimate)
  try {
    var fitFrom = now - 8 * 86400e3, fitRows = lastRows_('PVDetail', 15, fitFrom).map(function (r) { return { t: new Date(r[0]).getTime(), s1: r[1] === '' ? null : Number(r[1]), s2: r[2] === '' ? null : Number(r[2]), lim: r[14] === '' ? 0 : Number(r[14]) }; }).filter(function (r) { return !r.lim; });
    var slotAcc = {}; fitRows.forEach(function (r) { var k = slotStart_(new Date(r.t)); var o = slotAcc[k] || (slotAcc[k] = { a: 0, b: 0, n: 0 }); if (r.s1 !== null && r.s2 !== null) { o.a += r.s1; o.b += r.s2; o.n++; } });
    var fitPts = [], e1 = roofOfString1_() === 'east';
    Object.keys(slotAcc).forEach(function (k) {
      var ms = Number(k), o = slotAcc[k]; if (o.n < 2) return;
      var hourEnd = Math.floor(ms / 3600e3) * 3600e3 + 3600e3, best = null;
      snaps.forEach(function (s) { var sw = s.d && s.d.sw; if (sw && s.made <= ms && ms - s.made <= 6 * 3600e3 && hourEnd >= s.first && hourEnd < s.first + sw.length * 3600e3 && (!best || s.made > best.made)) best = s; });
      if (!best) return; var g = best.d.sw[Math.round((hourEnd - best.first) / 3600e3)]; if (g === null || g === undefined) return;
      var s1v = o.a / o.n, s2v = o.b / o.n; var gE = best.d.gE ? best.d.gE[Math.round((hourEnd - best.first) / 3600e3)] : null, gW = best.d.gW ? best.d.gW[Math.round((hourEnd - best.first) / 3600e3)] : null; fitPts.push({ ms: ms, ghi: g, gE: gE, gW: gW, east: e1 ? s1v : s2v, west: e1 ? s2v : s1v });
    });
    out.roofFit = roofFit_(fitPts);
  } catch (efit) { out.roofFit = { error: String(efit && efit.message ? efit.message : efit).slice(0, 120) }; log_('WARN', 'roof fit: ' + String(efit && efit.message ? efit.message : efit).slice(0, 120)); }

  // each roof's own forecast, saved at the time, and what each roof has learned about itself
  var rsn = [], rl = sheet_('RoofForecasts').getLastRow();
  if (rl >= 2) sheet_('RoofForecasts').getRange(Math.max(2, rl - 150), 1, Math.min(151, rl - 1), 4).getValues().forEach(function (r) { var ea = parseJson_(r[2], null), we = parseJson_(r[3], null); if (ea && we) rsn.push({ t: Number(r[0]), east: ea, west: we }); });
  rsn.sort(function (x, y) { return x.t - y.t; });
  var rf = solRoofFcFromSnaps_(rsn, start, nowSlot); out.day.eastFc = rf.east; out.day.westFc = rf.west;
  var rcal = null; try { rcal = learnedRoofCal_(true); } catch (e3) { rcal = null; }
  if (rcal && rcal._score) {   // how each way of correcting a roof would have done, tested by predicting every day from all the others
    var scE = rcal._score.east, scW = rcal._score.west;
    try { out.stringCheck = roofStringCheck_(); } catch (esc) { out.stringCheck = { verdict: 'error', msg: String(esc && esc.message ? esc.message : esc).slice(0, 140) }; log_('WARN', 'string check: ' + String(esc && esc.message ? esc.message : esc).slice(0, 120)); }
    out.roofScore = { days: { east: scE ? scE.days : 0, west: scW ? scW.days : 0 }, east: scE ? scE.methods : null, west: scW ? scW.methods : null, all: roofScoreAll_(scE, scW), used: { east: rcal.east.method, west: rcal.west.method } };
    delete rcal._score;
  }
  out.config.roofCal = rcal;
  // half hours before the roof forecasts began to be saved: rebuilt from the hourly weather copies saved at the time (nothing later is used)
  var manualMul = Number(prop_('PV_CALIBRATION', '1')) || 1;
  [['east', 'gE', 0, out.day.eastFc], ['west', 'gW', 1, out.day.westFc]].forEach(function (z) {
    for (var bk = 0; bk < 48; bk++) { var bs2 = start + bk * 1800e3; if (bs2 >= nowSlot || (z[3][bk] !== null && z[3][bk] !== undefined)) continue;
      var rcc = roofFactor_(rcal, z[0], Number(Utilities.formatDate(new Date(bs2), CONFIG.tz, 'H')), bs2) * manualMul;
      z[3][bk] = solRoofFromWx_(snaps, bs2, z[1], CONFIG.arrays[z[2]].kwp, CONFIG.pvPerformance, shade_(new Date(bs2)), rcc); }
  });
  // the same half hours rebuilt from the saved weather using ONLY what the roofs had learned from days before this one (no hindsight: nothing from this day or later is used)
  var rcalThen = null; try { rcalThen = learnedRoofCal_(false, start); } catch (e4) { rcalThen = null; }
  [['east', 'gE', 0, 'eastRe'], ['west', 'gW', 1, 'westRe']].forEach(function (z) {
    var arr = [];
    for (var rb = 0; rb < 48; rb++) { var bs3 = start + rb * 1800e3, vv = null;
      if (bs3 < nowSlot) { var rc3 = roofFactor_(rcalThen, z[0], Number(Utilities.formatDate(new Date(bs3), CONFIG.tz, 'H')), bs3) * manualMul; vv = solRoofFromWx_(snaps, bs3, z[1], CONFIG.arrays[z[2]].kwp, CONFIG.pvPerformance, shade_(new Date(bs3)), rc3); }
      arr.push(vv); }
    out.day[z[3]] = arr;
  });
  // the rest of today has been adjusted by how the last two hours really went (the planner's own rule); the roofs and the blend get the same adjustment, so everything stays comparable
  var fr = lastRows_('Forecasts', 5, now - 4 * 3600e3), fnew = fr.length ? fr[fr.length - 1] : null, fpv = fnew ? parseJson_(fnew[3], null) : null;
  var ratio = []; for (var rk = 0; rk < 48; rk++) { var rs = start + rk * 1800e3, ro = fpv && fnew ? Math.round((rs - Number(fnew[0])) / 1800e3) : -1; ratio.push(rs >= nowSlot && p && p.pvFcKw && p.pvFcKw[rk] !== null && p.pvFcKw[rk] !== undefined && ro >= 0 && fpv[ro] > 0.05 ? Math.max(0, Math.min(3, p.pvFcKw[rk] / fpv[ro])) : 1); }
  function adj_(a) { return (a || []).map(function (v, i) { return v === null || v === undefined ? v : Math.round(v * ratio[i] * 1000) / 1000; }); }
  out.day.eastFc = adj_(out.day.eastFc); out.day.westFc = adj_(out.day.westFc);
  // all panels = east + west, half hour by half hour (the saved forecasts are the full best guess; the planner's cautious 80% is applied only inside the planner)
  var histFc = p && p.pvFcKw ? p.pvFcKw : [];   // half hours from before the roof forecasts were first saved: the whole-system forecast saved at the time
  out.day.pvFcKw = out.day.eastFc.map(function (v, i) { var w2 = out.day.westFc[i]; return v === null || v === undefined || w2 === null || w2 === undefined ? (start + i * 1800e3 < nowSlot && histFc[i] !== undefined ? histFc[i] : null) : Math.round((v + w2) * 1000) / 1000; });
  // what was made: the two roofs added up (the saved day can lag a little behind the latest readings)
  var packKw = out.day.pvKw || [];
  out.day.pvKw = out.day.east.map(function (v, i) { var w2 = out.day.west[i]; return v !== null && v !== undefined && w2 !== null && w2 !== undefined ? Math.round((v + w2) * 1000) / 1000 : (packKw[i] !== undefined ? packKw[i] : null); });
  // the blended forecast (being tested) and how it is scoring
  var bsn = [], bl = sheet_('BlendForecasts').getLastRow();
  if (bl >= 2) sheet_('BlendForecasts').getRange(Math.max(2, bl - 150), 1, Math.min(151, bl - 1), 8).getValues().forEach(function (r) { var o1 = parseJson_(r[2], null), s1 = parseJson_(r[3], null), e1 = parseJson_(r[4], null), b1 = parseJson_(r[5], null); if (o1 && b1) bsn.push({ t: Number(r[0]), made: new Date(r[1]).getTime(), om: o1, sc: s1, ens: e1, blend: b1, roofs: parseJson_(r[7], null) }); });
  var bline = blendDayLine_(bsn, start, nowSlot); out.day.blendFc = adj_(bline.blend); out.day.feeds = { om: adj_(bline.om), sc: adj_(bline.sc), ens: adj_(bline.ens) };
  // each roof's own blend and Solcast view (from that roof's own saved feeds)
  ['east', 'west'].forEach(function (rn) { var rl2 = blendDayLine_(blendRoofSnaps_(bsn, rn), start, nowSlot); out.day[rn + 'Feeds'] = { blend: adj_(rl2.blend), sc: adj_(rl2.sc), ens: adj_(rl2.ens), om: adj_(rl2.om) }; });
  // all panels = east + west for every blend line too (older saved rows were mixed for the whole system on its own)
  function sumLine_(a, b, fb) { return (fb || []).map(function (v, i) { var x = a && a[i], y = b && b[i]; return x !== null && x !== undefined && y !== null && y !== undefined ? Math.round((x + y) * 1000) / 1000 : v; }); }
  var EF = out.day.eastFeeds, WF = out.day.westFeeds;
  out.day.blendFc = sumLine_(EF.blend, WF.blend, out.day.blendFc);
  ['om', 'sc', 'ens'].forEach(function (f) { out.day.feeds[f] = sumLine_(EF[f], WF[f], out.day.feeds[f]); });
  // the separate Solar-Model engine for this day: past days as it forecast them the day before, today and later its latest forecast
  try {
    var eng = smEngineDay_(start);
    if (eng) {
      var engSum = (eng.east || []).map(function (v, i) { var w3 = (eng.west || [])[i]; return v === null || v === undefined || w3 === null || w3 === undefined ? null : Math.round((v + w3) * 1000) / 1000; });
      EF.eng = eng.east; WF.eng = eng.west; out.day.feeds.eng = engSum; out.day.engSrc = eng.src;
      // the engine is THE forecast shown on this page whenever it covers the day (the others are still saved, for accuracy checks only)
      if (engSum.some(function (v) { return v !== null && v !== undefined; })) {
        out.day.eastFc = (eng.east || []).slice(); out.day.westFc = (eng.west || []).slice(); out.day.pvFcKw = engSum; out.day.fcSrc = 'engine';
      }
    }
  } catch (eE) { /* no engine line: the page shows the others */ }
  var bs = sheet_('BlendScores'), bsl = bs.getLastRow(); out.blend = { state: blendState_(), history: bsl >= 2 ? bs.getRange(Math.max(2, bsl - 13), 1, Math.min(14, bsl - 1), 10).getValues().map(function (r) { return { date: r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]), days: r[1], n: r[2], om: r[3], sc: r[4], ens: r[5], blend: r[6], wom: r[7], wsc: r[8], wens: r[9] }; }) : [] };
  // the other weather models, and which has been closest
  var msnaps = [], ml = sheet_('WeatherModels').getLastRow();
  if (ml >= 2) sheet_('WeatherModels').getRange(Math.max(2, ml - 90), 1, Math.min(91, ml - 1), 3).getValues().forEach(function (r) { var d = parseJson_(r[2], null); if (d) msnaps.push({ made: new Date(r[0]).getTime(), first: Number(r[1]), d: d }); });
  var actDays = {}; if (wl >= 2) wa.getRange(Math.max(2, wl - 8), 1, Math.min(9, wl - 1), 3).getValues().forEach(function (r) { var k2 = r[0] instanceof Date ? Utilities.formatDate(r[0], 'GMT', 'yyyy-MM-dd') : String(r[0]), j = parseJson_(r[2], null); if (j && j.sw) actDays[k2] = j.sw; });
  out.day.models = solModelDay_(msnaps, wd, 6); out.modelScore = solModelScore_(msnaps, actDays, 6);
  // notes written for this day
  var nl = sheet_('Notes').getLastRow(); out.day.notes = [];
  if (nl >= 2) sheet_('Notes').getRange(Math.max(2, nl - 59), 1, Math.min(60, nl - 1), 4).getValues().forEach(function (r) { var nd = r[1] instanceof Date ? localDate_(r[1].getTime()) : String(r[1]); if (nd === date) out.day.notes.push(String(r[3])); });
  // the last 14 days: the sunlight error and how well the roofs turned sunlight into power
  var sh = sheet_('DayPacks'), last = sh.getLastRow(), days = [];
  if (last >= 2) sh.getRange(Math.max(2, last - 20), 1, Math.min(21, last - 1), 3).getValues().forEach(function (r) {
    var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10), pk = parseJson_(r[2], null); if (!pk || !pk.pvKw || !pk.fullDay) return;
    var tt = packPvTotals_(pk);
    days.push({ date: ds, actual: round_(tt.aAll, 2), forecast: round_(tt.fAll, 2), startMs: dayStartMs_(ds) });
  });
  var seen = {}; days = days.filter(function (x) { if (seen[x.date]) return false; seen[x.date] = 1; return true; }).sort(function (x, y) { return x.date < y.date ? -1 : 1; }).slice(-14);
  if (days.length) {
    var from = days[0].startMs, all = lastRows_('PVDetail', 15, from).map(function (r) { return { t: new Date(r[0]).getTime(), s1: r[1] === '' ? null : Number(r[1]), s2: r[2] === '' ? null : Number(r[2]), lim: null }; });
    var wmap = {}; if (wl >= 2) wa.getRange(Math.max(2, wl - 40), 1, Math.min(41, wl - 1), 3).getValues().forEach(function (r) { var k = r[0] instanceof Date ? Utilities.formatDate(r[0], 'GMT', 'yyyy-MM-dd') : String(r[0]); wmap[k] = parseJson_(r[2], null); });
    days.forEach(function (x) {
      var sl = solStringSlots_(all.filter(function (r) { return r.t >= x.startMs && r.t < x.startMs + 86400e3; }), x.startMs), e = solSum_(sl.s1), w = solSum_(sl.s2);
      x.east = e === null ? null : round_(e * 0.5, 2); x.west = w === null ? null : round_(w * 0.5, 2);
      var wk = Utilities.formatDate(new Date(x.startMs + 12 * 3600e3), 'GMT', 'yyyy-MM-dd'), a = wmap[wk], fc = solFcHours_(snaps, wk, 6);
      if (a) { var sE = solSum_(a.gE), sW = solSum_(a.gW); x.sunE = sE === null ? null : round_(sE / 1000, 2); x.sunW = sW === null ? null : round_(sW / 1000, 2); }
      var fE = solSum_(fc.gE), fW = solSum_(fc.gW); x.fcSunE = fE === null ? null : round_(fE / 1000, 2); x.fcSunW = fW === null ? null : round_(fW / 1000, 2);
      if (x.sunE !== undefined && x.sunE !== null && x.sunW !== null && x.sunW !== undefined) { var pot = kwpE * x.sunE + kwpW * x.sunW; x.ratioPct = pot > 0.5 ? round_(x.actual / pot * 100, 0) : null; }
      delete x.startMs;
    });
  }
  out.days = days;
  return out;
}
