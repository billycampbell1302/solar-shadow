/**
 * Learn.gs - teaches the solar forecast what Dad's roof really makes.
 *
 * Each tick logs the forecast for the current half hour (before learning) beside the real solar power.
 * The learner turns that into one correction factor: recent days count most (half life 7 days), and it
 * starts from 1.0 so a few odd days cannot swing it. Ticks where the battery is nearly full are skipped,
 * because the inverter then throttles the panels and real output understates what the roof could make.
 * This is also how the tree shading shows up: as the sun climbs and shading falls, the factor drifts up.
 */

function shade_(d) {
  var m = Number(Utilities.formatDate(d, CONFIG.tz, 'M'));
  return CONFIG.shadeRecovery[m - 1] || 1;
}

function logPvCheck_(now, pv, m) {
  var s = slotStart_(now);
  if (pv[s] === undefined || m.pvKw === null || m.pvKw === undefined) return;
  // the forecast before ANY correction: the two roofs' raw figures added up (so the learned whole-system correction never feeds on its own output)
  var u = pv.__roofU, raw = 0, have = false;
  if (u) Object.keys(u).forEach(function (r) { if (u[r] && u[r][s] !== undefined) { raw += u[r][s]; have = true; } });
  if (!have) raw = pv[s] / (pv.__cal || 1);
  sheet_('PVCheck').appendRow([now, raw, m.pvKw, m.socPct]);
}

/** Pure maths so it can be tested: rows of {t (ms), fc, act, soc, dayKey}. */
function calFromRows_(rows, nowMs, L) {
  var wFc = 0, wAct = 0, days = {};
  rows.forEach(function (r) {
    if (!(r.fc > 0.05) || r.act === null || isNaN(r.act)) return;
    if (r.soc >= L.skipSocPct) return;
    var age = (nowMs - r.t) / 864e5; if (age < 0 || age > L.windowDays) return;
    var w = Math.pow(0.5, age / L.halfLifeDays);
    wFc += w * r.fc; wAct += w * r.act; days[r.dayKey] = 1;
  });
  var n = Object.keys(days).length;
  if (n < 2) return { cal: 1, days: n };
  var cal = (wAct + L.priorWeight) / (wFc + L.priorWeight);
  return { cal: Math.max(L.minCal, Math.min(L.maxCal, cal)), days: n };
}

function learnedCal_() {
  var L = CONFIG.learn, sh = sheet_('PVCheck'), last = sh.getLastRow();
  if (last < 2) return { cal: 1, days: 0 };
  var from = Math.max(2, last - L.windowDays * 48);
  var rows = sh.getRange(from, 1, last - from + 1, 4).getValues().map(function (r) {
    var t = new Date(r[0]);
    return { t: t.getTime(), fc: Number(r[1]), act: r[2] === '' ? null : Number(r[2]), soc: r[3] === '' ? 0 : Number(r[3]), dayKey: Utilities.formatDate(t, CONFIG.tz, 'yyyy-MM-dd') };
  });
  return calFromRows_(rows, Date.now(), L);
}


/**
 * Each roof learns for itself. Pure: rows of {t, fc, act, soc, hour, dayKey} for ONE roof (fc = the roof's own forecast before any correction).
 * Returns { cal, days, byHour[24] }: the roof's overall correction, and a correction for each hour of the local day. A roof with more shade at certain hours
 * (a tree in the morning sun, say) ends up with a lower factor at those hours. Each hour starts from the roof's overall correction and only moves as real days pile up.
 */
function calByHour_(rows, nowMs, L, prior) {
  var base = calFromRows_(rows, nowMs, L), P = prior === undefined ? 6 : prior, wF = [], wA = [], h;
  for (h = 0; h < 24; h++) { wF.push(0); wA.push(0); }
  rows.forEach(function (r) {
    if (!(r.fc > 0.05) || r.act === null || isNaN(r.act) || r.soc >= L.skipSocPct) return;
    var age = (nowMs - r.t) / 864e5; if (age < 0 || age > L.windowDays) return;
    var w = Math.pow(0.5, age / L.halfLifeDays); wF[r.hour] += w * r.fc; wA[r.hour] += w * r.act;
  });
  var by = []; for (h = 0; h < 24; h++) by.push(Math.round(Math.max(L.minCal, Math.min(L.maxCal, (wA[h] + P * base.cal) / (wF[h] + P))) * 1000) / 1000);
  return { cal: base.cal, days: base.days, byHour: by };
}

/** Where the sun is at a moment: { elev (degrees above the horizon), az (degrees clockwise from north) }. Spencer/NOAA formulas, good to about half a degree. */
function sunPos_(ms) {
  var d = new Date(ms), rad = Math.PI / 180, doy = Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400e3), g = 2 * Math.PI * (doy - 1) / 365;
  var dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  var eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  var st = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600 + CONFIG.lon / 15 + eot / 60, w = (st - 12) * 15 * rad, lat = CONFIG.lat * rad;
  var cz = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(w);
  var az = 180 + Math.atan2(Math.sin(w), Math.cos(w) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)) / rad;
  return { elev: 90 - Math.acos(Math.max(-1, Math.min(1, cz))) / rad, az: ((az % 360) + 360) % 360 };
}
/** Which 10-degree slice of the sun's compass direction a half hour (given by its start) falls in, 0 to 35, judged at the middle of the half hour. */
function sunBin_(slotStartMs) { return Math.max(0, Math.min(35, Math.floor(sunPos_(slotStartMs + SLOT_MS / 2).az / 10))); }

/** Like calByHour_ but by where the sun is (10-degree slices of compass direction), not by the clock: a tree or neighbour shades the same sun direction in December and in March. Slices with little data stay close to the roof's overall correction. */
function calBySun_(rows, nowMs, L, prior) {
  var base = calFromRows_(rows, nowMs, L), P = prior === undefined ? 6 : prior, wF = [], wA = [], b;
  for (b = 0; b < 36; b++) { wF.push(0); wA.push(0); }
  rows.forEach(function (r) {
    if (!(r.fc > 0.05) || r.act === null || isNaN(r.act) || r.soc >= L.skipSocPct) return;
    var age = (nowMs - r.t) / 864e5; if (age < 0 || age > L.windowDays) return;
    var w = Math.pow(0.5, age / L.halfLifeDays); wF[r.bin] += w * r.fc; wA[r.bin] += w * r.act;
  });
  var by = []; for (b = 0; b < 36; b++) by.push(Math.round(Math.max(L.minCal, Math.min(L.maxCal, (wA[b] + P * base.cal) / (wF[b] + P))) * 1000) / 1000);
  return { cal: base.cal, days: base.days, byBin: by, weight: wF };
}

/**
 * Pure. How well would each way of correcting a roof have done? Leave-one-day-out: for each day, learn from all the OTHER days and predict that day.
 * rows: [{t, fc, act, soc, hour, bin, dayKey}] for one roof. Methods: raw (the physics as built), overall (one factor), hour (by hour of day), sun (by sun direction), yesterday (the previous day's ratio).
 * Returns null with fewer than 3 usable days, else { days, methods: {name: {n, maeKw, biasPct, dayMaeKwh}}, pred: {name: {t: kW}}, act: {t: kW} }.
 */
function roofMethods_(rows, L) {
  var ok = rows.filter(function (r) { return r.fc > 0.05 && r.act !== null && !isNaN(r.act) && r.soc < L.skipSocPct; }), byDay = {};
  ok.forEach(function (r) { (byDay[r.dayKey] = byDay[r.dayKey] || []).push(r); });
  var days = Object.keys(byDay).filter(function (k) { return byDay[k].length >= 8; }).sort();
  if (days.length < 3) return null;
  var nowMs = Math.max.apply(null, ok.map(function (r) { return r.t; })) + 60000, names = ['raw', 'overall', 'hour', 'sun', 'yesterday'], pred = {}, act = {};
  names.forEach(function (m) { pred[m] = {}; });
  days.forEach(function (d, di) {
    var train = ok.filter(function (r) { return r.dayKey !== d; }), ko = calFromRows_(train, nowMs, L).cal, kh = calByHour_(train, nowMs, L).byHour, ks = calBySun_(train, nowMs, L).byBin, ky = null;
    if (di > 0) { var sF = 0, sA = 0; byDay[days[di - 1]].forEach(function (r) { sF += r.fc; sA += r.act; }); if (sF > 0) ky = Math.max(L.minCal, Math.min(L.maxCal, sA / sF)); }
    byDay[d].forEach(function (r) {
      act[r.t] = r.act; pred.raw[r.t] = r.fc; pred.overall[r.t] = r.fc * ko; pred.hour[r.t] = r.fc * kh[r.hour]; pred.sun[r.t] = r.fc * ks[r.bin];
      if (ky !== null) pred.yesterday[r.t] = r.fc * ky;
    });
  });
  return { days: days.length, methods: roofScoreOf_(pred, act, ok), pred: pred, act: act };
}

/** Pure: turn predictions (per method, by time) and actuals into error figures: mean error in kW, bias %, and the mean error in a day's total kWh (rows are half hours). */
function roofScoreOf_(pred, act, rows) {
  var out = {}, dayOf = {}; (rows || []).forEach(function (r) { dayOf[r.t] = r.dayKey; });
  Object.keys(pred).forEach(function (m) {
    var n = 0, e = 0, sp = 0, sa = 0, dp = {}, da = {};
    Object.keys(pred[m]).forEach(function (t) {
      var a = act[t], p = pred[m][t]; if (a === undefined || p === null || p === undefined) return;
      n++; e += Math.abs(p - a); sp += p; sa += a; var k = dayOf[t] || 'x'; dp[k] = (dp[k] || 0) + p * 0.5; da[k] = (da[k] || 0) + a * 0.5;
    });
    var dk = Object.keys(dp), de = 0; dk.forEach(function (k) { de += Math.abs(dp[k] - da[k]); });
    out[m] = n ? { n: n, maeKw: Math.round(e / n * 1000) / 1000, biasPct: sa > 0 ? Math.round((sp - sa) / sa * 1000) / 10 : null, dayMaeKwh: dk.length ? Math.round(de / dk.length * 100) / 100 : null } : null;
  });
  return out;
}

/** Pure: which method a roof should use. With fewer than 5 days the single overall factor (safest); from 5 days the method with the lowest leave-one-day-out error, but a fancier method has to beat the overall factor by 2% to be used, and raw (no correction) is used if nothing beats it. */
function roofPickMethod_(days, methods) {
  if (days < 2) return 'raw';
  if (days < 5 || !methods || !methods.overall) return 'overall';
  var best = 'overall', bestE = methods.overall.maeKw * 0.98;
  ['hour', 'sun', 'raw'].forEach(function (m) { if (methods[m] && methods[m].maeKw < bestE) { best = m; bestE = methods[m].maeKw; } });
  return best;
}

/** What each roof has learned (beforeMs: only readings from before that moment, to see what it would have known then): { east: {cal, days, byHour, byBin, method}, west: {...} } from the RoofCheck sheet. method says which correction the forecast uses for that roof (see roofPickMethod_).
 *  full = true also returns the leave-one-day-out scores under _score (used by the Solar tab). */
function learnedRoofCal_(full, beforeMs) {
  var L = CONFIG.learn, sh = sheet_('RoofCheck'), last = sh.getLastRow(), none = { cal: 1, days: 0, byHour: [], byBin: [], method: 'raw' };
  if (last < 2) return { east: none, west: none };
  var from = Math.max(2, last - L.windowDays * 48), vals = sh.getRange(from, 1, last - from + 1, 6).getValues(), out = {}, scored = {};
  [['east', 1, 3], ['west', 2, 4]].forEach(function (c) {
    var rows = vals.map(function (r) {
      var t = new Date(r[0]);
      return { t: t.getTime(), fc: Number(r[c[1]]), act: r[c[2]] === '' ? null : Number(r[c[2]]), soc: r[5] === '' ? 0 : Number(r[5]), hour: Number(Utilities.formatDate(t, CONFIG.tz, 'H')), bin: sunBin_(slotStart_(t)), dayKey: Utilities.formatDate(t, CONFIG.tz, 'yyyy-MM-dd') };
    }).filter(function (r) { return r.act !== null && !isNaN(r.fc) && (!beforeMs || r.t < beforeMs); });
    if (!rows.length) { out[c[0]] = none; return; }
    var nowRef = beforeMs || Date.now(), o = calByHour_(rows, nowRef, L), bs = calBySun_(rows, nowRef, L), ms = null;
    try { ms = roofMethods_(rows, L); } catch (e) { ms = null; }
    o.byBin = bs.byBin; o.binWeight = bs.weight; o.method = roofPickMethod_(o.days, ms && ms.methods);
    scored[c[0]] = ms; out[c[0]] = o;
  });
  if (full) out._score = scored;
  return out;
}

/** The correction one roof gets for a half hour (given by its start): by the method that has scored best for that roof, using only that roof's own readings.
 *  There is no whole-system correction any more: "all roofs" is simply the two roofs added up. */
function roofFactor_(rc, name, hour, slotStartMs) {
  var r = rc && rc[name]; if (!r) return 1;
  if (r.days < 2 || r.method === 'raw') return 1;
  if (r.method === 'sun' && r.byBin && r.byBin.length === 36 && slotStartMs !== undefined) return r.byBin[sunBin_(slotStartMs)];
  if (r.method === 'hour' && r.byHour && r.byHour.length === 24) return r.byHour[hour];
  return r.cal;
}

/** Which roof the inverter's first panel string is on. Set PV_STRING1 to "west" if string 1 turns out to be the west roof. */
function roofOfString1_() { return String(prop_('PV_STRING1', 'east')).toLowerCase() === 'west' ? 'west' : 'east'; }

/** Each plan run: this half hour's forecast for each roof (before correction) beside what each roof really made. Needs the per-string readings. */
function logRoofCheck_(now, pv, raw) {
  var s = slotStart_(now), u = pv.__roofU; if (!u || !u.east || u.east[s] === undefined) return;
  var d = raw || {}, k1 = capKw_(d, ['pow1', 'pv1Power', 'pPv1']), k2 = capKw_(d, ['pow2', 'pv2Power', 'pPv2']), e = '', w = '';
  if (roofOfString1_() === 'east') { e = k1; w = k2; } else { e = k2; w = k1; }
  var soc = Number((parseJson_(PropertiesService.getScriptProperties().getProperty('LAST_READING'), {}).m || {}).socPct);
  sheet_('RoofCheck').appendRow([now, u.east[s], u.west[s], e, w, isNaN(soc) ? '' : soc]);
}

/** Pure: score "all roofs" = east + west for every method, using only the half hours where both roofs have a prediction and an actual. se, sw = roofMethods_ results (or null). */
function roofScoreAll_(se, sw) {
  if (!se || !sw) return null;
  var pred = {}, act = {}, rows = [];
  Object.keys(se.act).forEach(function (t) { if (sw.act[t] !== undefined) { act[t] = se.act[t] + sw.act[t]; rows.push({ t: Number(t), dayKey: localDate_(Number(t)) }); } });
  Object.keys(se.pred).forEach(function (m) { pred[m] = {}; Object.keys(se.pred[m]).forEach(function (t) { var a = se.pred[m][t], b = sw.pred[m] ? sw.pred[m][t] : undefined; if (act[t] !== undefined && a !== null && a !== undefined && b !== null && b !== undefined) pred[m][t] = a + b; }); });
  return roofScoreOf_(pred, act, rows);
}


/**
 * Are the inverter's two panel strings the right way round? From the RoofCheck rows (each roof's forecast beside what its string really made), compare the error as labelled
 * with the error if east and west were swapped. A big win for the swap on several days means string 1 is really the other roof. Only reads; changes nothing.
 */
function roofStringCheck_() {
  var sh = sheet_('RoofCheck'), last = sh.getLastRow(), none = { verdict: 'none', days: 0, rows: 0 };
  if (last < 2) return none;
  var from = Math.max(2, last - 21 * 48), vals = sh.getRange(from, 1, last - from + 1, 5).getValues(), eL = 0, eS = 0, n = 0, days = {}, byH = { e: {}, w: {} }, cnt = {};
  vals.forEach(function (r) {
    var fe = Number(r[1]), fw = Number(r[2]), ae = r[3] === '' ? NaN : Number(r[3]), aw = r[4] === '' ? NaN : Number(r[4]);
    if (isNaN(fe) || isNaN(fw) || isNaN(ae) || isNaN(aw) || fe + fw < 0.1) return;
    eL += Math.abs(ae - fe) + Math.abs(aw - fw); eS += Math.abs(ae - fw) + Math.abs(aw - fe); n++;
    var t = new Date(r[0]), h = Number(Utilities.formatDate(t, CONFIG.tz, 'H')); days[Utilities.formatDate(t, CONFIG.tz, 'yyyy-MM-dd')] = 1;
    byH.e[h] = (byH.e[h] || 0) + ae; byH.w[h] = (byH.w[h] || 0) + aw; cnt[h] = (cnt[h] || 0) + 1;
  });
  var nd = Object.keys(days).length;
  if (n < 10) return { verdict: 'early', days: nd, rows: n };
  function peak(o) { var bh = -1, bv = -1; Object.keys(o).forEach(function (h) { var v = o[h] / cnt[h]; if (v > bv) { bv = v; bh = Number(h); } }); return bh; }
  var verdict = (n < 24 || nd < 2) ? 'early' : eS < 0.8 * eL ? 'swapped' : eL < 0.8 * eS ? 'ok' : 'unclear';
  return { verdict: verdict, days: nd, rows: n, labelledMae: round_(eL / n, 3), swappedMae: round_(eS / n, 3), eastPeakHour: peak(byH.e), westPeakHour: peak(byH.w), string1: roofOfString1_() };
}

/** Swap which roof the inverter's first string is on, and swap the stored per-roof readings to match, so the learning stays consistent. Press again to undo. */
function swapRoofStrings_() {
  var props = PropertiesService.getScriptProperties(), now = roofOfString1_(), nxt = now === 'east' ? 'west' : 'east';
  var sh = sheet_('RoofCheck'), last = sh.getLastRow();
  if (last >= 2) { var rg = sh.getRange(2, 4, last - 1, 2), v = rg.getValues(); rg.setValues(v.map(function (r) { return [r[1], r[0]]; })); }
  props.setProperty('PV_STRING1', nxt);
  try { cacheDropBig_('dash'); cacheDropBig_('solar'); } catch (e) { /* no cache */ }
  return 'Done. String 1 is now treated as the ' + nxt + ' roof (it was the ' + now + '), and the stored roof readings were swapped to match. Reload the Solar tab. Press again to undo.';
}


/** Pure: sunlight on a tilted roof (W per square metre) from the flat-ground sunlight, the sun's position and the roof's direction. Splits the flat sunlight into direct and sky light
 *  (Erbs), then adds what a roof of that direction and tilt receives. roofAz is a compass direction (180 = south). Good enough to tell roof directions apart, not to a few percent. */
function roofPoa_(ms, ghi, roofAz, tilt) {
  var sp = sunPos_(ms), rad = Math.PI / 180;
  if (!(ghi > 0) || sp.elev < 3) return 0;
  var d = new Date(ms), doy = Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400e3), se = Math.sin(sp.elev * rad);
  var i0 = 1361 * (1 + 0.033 * Math.cos(2 * Math.PI * doy / 365)), kt = Math.max(0, Math.min(1, ghi / (i0 * se)));
  var fd = kt <= 0.22 ? 1 - 0.09 * kt : kt <= 0.8 ? 0.9511 - 0.1604 * kt + 4.388 * kt * kt - 16.638 * kt * kt * kt + 12.336 * kt * kt * kt * kt : 0.165;
  var dhi = ghi * fd, dni = Math.min(900, (ghi - dhi) / se), t = tilt * rad;
  var cosA = se * Math.cos(t) + Math.cos(sp.elev * rad) * Math.sin(t) * Math.cos((sp.az - roofAz) * rad);
  return dni * Math.max(0, cosA) + dhi * (1 + Math.cos(t)) / 2 + ghi * 0.2 * (1 - Math.cos(t)) / 2;
}

/**
 * Which way does each roof really face? Tries many directions and tilts: for each, the sunlight it would get from the saved weather, scaled by one best-fit number, against what the string
 * really made. The best fit is the direction whose shape of day matches (when it peaks and how wide). pts = [{ms (half-hour start), ghi, east, west}] with kW or null.
 * Returns { east: {n, best:{az, tilt, resid}, config:{resid}}, west: ... } where az is a compass direction. Shade from trees can pull the answer, so it is an estimate.
 */
function roofFit_(pts) {
  var out = {};
  [['east', 0], ['west', 1]].forEach(function (z) {
    var use = pts.filter(function (p) { return p[z[0]] !== null && p[z[0]] !== undefined && p.ghi > 20; });
    if (use.length < 30) { out[z[0]] = { n: use.length, best: null, config: null }; return; }
    var sumAct2 = 0; use.forEach(function (p) { sumAct2 += p[z[0]] * p[z[0]]; });
    function fit(az, tilt) {
      var sm = 0, smm = 0; var m = use.map(function (p) { var v = roofPoa_(p.ms + SLOT_MS / 2, p.ghi, az, tilt); sm += p[z[0]] * v; smm += v * v; return v; });
      if (smm <= 0) return { resid: 1, k: 0 }; var k = sm / smm, r = 0; use.forEach(function (p, i) { var e = p[z[0]] - k * m[i]; r += e * e; });
      return { resid: r / Math.max(sumAct2, 1e-9), k: k };
    }
    var best = null, a, t, tilts = [20, 35, 50];
    for (a = 70; a <= 290; a += 10) for (var ti = 0; ti < tilts.length; ti++) { t = tilts[ti]; var f = fit(a, t); if (!best || f.resid < best.resid) best = { az: a, tilt: t, resid: f.resid, k: f.k }; }
    var cfgA = 180 + CONFIG.arrays[z[1]].azimuth, cfgT = CONFIG.arrays[z[1]].tilt, cf = fit(cfgA, cfgT);
    var gk = z[1] === 0 ? 'gE' : 'gW', gsm = 0, gmm = 0, gOk = use.filter(function (p) { return p[gk] !== null && p[gk] !== undefined; });
    gOk.forEach(function (p) { gsm += p[z[0]] * p[gk]; gmm += p[gk] * p[gk]; });
    var gResid = null, gPerf = null; if (gOk.length >= 30 && gmm > 0) { var gkk = gsm / gmm, gr = 0, ga = 0; gPerf = round_(gkk * 1000 / CONFIG.arrays[z[1]].kwp, 2); gOk.forEach(function (p) { var e = p[z[0]] - gkk * p[gk]; gr += e * e; ga += p[z[0]] * p[z[0]]; }); gResid = round_(gr / Math.max(ga, 1e-9), 3); }
    out[z[0]] = { n: use.length, best: { az: best.az, tilt: best.tilt, resid: round_(best.resid, 3), perf: round_(best.k / (CONFIG.arrays[z[1]].kwp * 1000), 2) }, config: { az: cfgA, tilt: cfgT, gtiResid: gResid, gtiPerf: gPerf, resid: round_(cf.resid, 3), perf: round_(cf.k / (CONFIG.arrays[z[1]].kwp * 1000), 2) } };
  });
  return out;
}
