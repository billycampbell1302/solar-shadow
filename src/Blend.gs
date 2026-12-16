/**
 * Blend.gs - a blended solar forecast, run in the background so it can be tested before anything relies on it.
 *
 * Three feeds, each corrected for its own habits:
 *   om   our usual forecast (Open-Meteo sunlight on the roofs, with the learned correction), scaled by how it has run against the panels
 *        over the last two weeks (calOm, from forecasts made 3+ hours ahead: it ran about 40% low in late November 2026),
 *   sc   Solcast, scaled by how much it has over- or under-called against what the panels made,
 *   ens  the usual forecast scaled by what the other weather models say about the sunshine (their median against Open-Meteo's own).
 * They are mixed with weights that follow how close each has been lately (smaller misses earn more weight), starting from a sensible prior.
 * Every half hour the three feeds and the blend are saved as they were (BlendForecasts), so the blend is scored later with no hindsight, against our usual forecast.
 * The planner keeps using our usual forecast until the blend has proved itself.
 */

var BLEND_SLOTS = 96;   // 48 hours, as far as the planner looks (was 24 hours, so tomorrow afternoon had no saved blend before midday)
var BLEND_PRIOR = { om: 0.5, sc: 0.3, ens: 0.2 };
var BLENDSCORE_HEAD = ['date', 'days', 'slots', 'mae_om', 'mae_sc', 'mae_ens', 'mae_blend', 'w_om', 'w_sc', 'w_ens'];
var BLENDFC_HEAD = ['slot_start_ms', 'made', 'om_json', 'sc_json', 'ens_json', 'blend_json', 'weights_json', 'roofs_json'];

function blendClamp_(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function blendMedian_(a) { var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; }

/** Pure: the other models' sunshine against Open-Meteo's own, hour by hour: ratio[0..23] (1 where there is too little sun to tell, or fewer than two other models). data = { model: {sw: [24]} } as saved in WeatherModels. */
function blendEnsRatios_(data, key) {
  key = key || 'sw';
  var bm = data && data.best_match && data.best_match[key]; if (!bm) return null;
  var others = Object.keys(data).filter(function (m) { return m !== 'best_match' && data[m][key]; }); if (others.length < 2) return null;
  var out = [];
  for (var h = 0; h < 24; h++) {
    var base = bm[h]; if (base === null || base === undefined || base < 30) { out.push(1); continue; }
    var rs = []; others.forEach(function (m) { var v = data[m][key][h]; if (v !== null && v !== undefined) rs.push(v / base); });
    out.push(rs.length >= 2 ? blendClamp_(blendMedian_(rs), 0.6, 1.4) : 1);
  }
  return out;
}

/** Pure: mix the feeds for one slot. v = {om, sc, ens} (null when missing), w = weights. Missing feeds drop out and the rest share the weight. */
function blendCombine_(v, w) {
  var s = 0, t = 0; ['om', 'sc', 'ens'].forEach(function (k) { if (v[k] !== null && v[k] !== undefined && w[k] > 0) { s += w[k] * v[k]; t += w[k]; } });
  return t > 0 ? s / t : (v.om !== null && v.om !== undefined ? v.om : null);
}

/** Pure: weights from recent misses. mae = {om, sc, ens, n_om, n_sc, n_ens}; prior = starting weights; daysScored decides how far to trust the data (full trust after 10 days). A feed with fewer than 40 scored half hours keeps only its prior share. Smaller misses earn more weight (1 / miss squared). */
function blendWeightsFrom_(mae, prior, daysScored) {
  var lam = blendClamp_(daysScored / 10, 0, 1), keys = ['om', 'sc', 'ens'], ptot = 0, inv = {}, itot = 0, mass = 0, out = {}, s = 0;
  keys.forEach(function (k) { ptot += prior[k]; });
  keys.forEach(function (k) { if (mae['n_' + k] >= 40 && mae[k] !== null && mae[k] !== undefined) { inv[k] = 1 / Math.pow(Math.max(mae[k], 0.05), 2); itot += inv[k]; mass += ptot > 0 ? prior[k] / ptot : 0; } });
  if (!itot) { keys.forEach(function (k) { out[k] = ptot > 0 ? prior[k] / ptot : 0; s += out[k]; }); }
  else keys.forEach(function (k) { var p = ptot > 0 ? prior[k] / ptot : 0; out[k] = (1 - lam) * p + (inv[k] !== undefined ? lam * (inv[k] / itot) * mass : 0); s += out[k]; });
  keys.forEach(function (k) { out[k] = s > 0 ? Math.round(out[k] / s * 1000) / 1000 : 0; });
  return out;
}

/** The starting weights and Solcast's scale, from the day-by-day Solcast against Open-Meteo scorecard (ForecastCompare) we already keep. */
function blendPrior_() {
  var sh = sheet_('ForecastCompare'), last = sh.getLastRow(), out = { w: { om: BLEND_PRIOR.om, sc: BLEND_PRIOR.sc, ens: BLEND_PRIOR.ens }, calSc: 1 };
  if (last < 3) return out;
  var vals = sh.getRange(Math.max(2, last - 13), 1, Math.min(14, last - 1), 9).getValues(), a = 0, s = 0, eo = 0, es = 0, n = 0;
  vals.forEach(function (r) { var act = Number(r[1]), sc = Number(r[3]), mo = Number(r[6]), ms = Number(r[7]); if (!(act > 0) || !(sc > 0)) return; a += act; s += sc; if (mo > 0 && ms > 0) { eo += 1 / (mo * mo); es += 1 / (ms * ms); n++; } });
  if (s > 0) out.calSc = Math.round(blendClamp_(a / s, 0.6, 1.4) * 1000) / 1000;
  if (n >= 3) { var t = eo + es; out.w = { om: Math.round(eo / t * (1 - BLEND_PRIOR.ens) * 1000) / 1000, sc: Math.round(es / t * (1 - BLEND_PRIOR.ens) * 1000) / 1000, ens: BLEND_PRIOR.ens }; }
  return out;
}

function blendState_() {
  var st = parseJson_(PropertiesService.getScriptProperties().getProperty('BLEND_STATE'), null);
  return st && st.w ? st : blendPrior_();
}

/** The most recent saved weather-model snapshot as an hourly ratio table keyed from its first hour. null when there is none or it is old. */
function blendEns_(nowMs) {
  var sh = sheet_('WeatherModels'), last = sh.getLastRow(); if (last < 2) return null;
  var r = sh.getRange(last, 1, 1, 3).getValues()[0], made = new Date(r[0]).getTime(); if (nowMs - made > 9 * 3600e3) return null;
  var d = parseJson_(r[2], null), ratio = d ? blendEnsRatios_(d) : null; if (!ratio) return null;
  return { first: Number(r[1]), ratio: ratio, roof: { east: blendEnsRatios_(d, 'gE'), west: blendEnsRatios_(d, 'gW') } };
}

/** Every plan run: save the feeds and the blend, as they stand now, for the next 24 hours: for the whole system and for each roof. A roof's blend uses that roof's own forecast, that roof's own sunlight from the other weather models, and the weights learned on that roof's own readings. Solcast only gives one figure for the whole site, so each roof takes it in proportion. pv = the usual forecast map from solarForecast_. */
function saveBlend_(start, now, pv) {
  var st = blendState_(), ens = blendEns_(now), sc = [], om = [], en = [], bl = [], scSnaps = [], calOm = st.calOm > 0 ? st.calOm : 1;
  try { scSnaps = solcastSnapObjs_(now - 2 * 86400e3); } catch (e) { scSnaps = []; }
  var anySc = false, anyEns = !!ens, roofs = {};
  ['east', 'west'].forEach(function (r) { roofs[r] = { om: [], sc: [], ens: [], blend: [], w: st.roof && st.roof[r] && st.roof[r].w ? st.roof[r].w : st.w, anySc: false, anyEns: false }; });
  for (var k = 0; k < BLEND_SLOTS; k++) {
    var s = start + k * SLOT_MS, o = (pv[s] === undefined ? 0 : pv[s]) * calOm, c = fcValueAt_(scSnaps, s, now), e = null;
    if (c !== null && c !== undefined) { c = c * st.calSc; anySc = true; } else c = null;
    var idx = Math.round((Math.floor(s / 3600e3) * 3600e3 + 3600e3 - (ens ? ens.first : 0)) / 3600e3), inside = ens && idx >= 0 && idx < 24;
    if (ens) e = inside ? o * ens.ratio[idx] : o;
    om.push(Math.round(o * 1000) / 1000); sc.push(c === null ? null : Math.round(c * 1000) / 1000); en.push(e === null ? null : Math.round(e * 1000) / 1000);
    var b = blendCombine_({ om: o, sc: c, ens: e }, st.w); bl.push(b === null ? null : Math.round(b * 1000) / 1000);
    ['east', 'west'].forEach(function (r) {
      var R = roofs[r], orr = (pv.__roofF && pv.__roofF[r] && pv.__roofF[r][s] !== undefined ? pv.__roofF[r][s] : 0) * calOm, cr = null, er = null;
      if (c !== null && o > 0.05) { cr = orr * (c / o); R.anySc = true; }
      if (ens) { var rat = ens.roof && ens.roof[r] ? ens.roof[r] : ens.ratio; er = inside ? orr * rat[idx] : orr; R.anyEns = true; }
      var br = blendCombine_({ om: orr, sc: cr, ens: er }, R.w);
      R.om.push(Math.round(orr * 1000) / 1000); R.sc.push(cr === null ? null : Math.round(cr * 1000) / 1000); R.ens.push(er === null ? null : Math.round(er * 1000) / 1000); R.blend.push(br === null ? null : Math.round(br * 1000) / 1000);
    });
  }
  // the whole-system blend and ensemble line ARE the two roofs added up, so all three always agree
  for (var q = 0; q < BLEND_SLOTS; q++) {
    var be = roofs.east.blend[q], bw = roofs.west.blend[q]; if (be !== null && bw !== null) bl[q] = Math.round((be + bw) * 1000) / 1000;
    var ee = roofs.east.ens[q], ew = roofs.west.ens[q]; if (ee !== null && ew !== null) en[q] = Math.round((ee + ew) * 1000) / 1000;
  }
  var rj = {}; ['east', 'west'].forEach(function (r) { var R = roofs[r]; rj[r] = { om: R.om, sc: R.anySc ? R.sc : null, ens: R.anyEns ? R.ens : null, blend: R.blend }; });
  sheet_('BlendForecasts').appendRow([start, now, JSON.stringify(om), anySc ? JSON.stringify(sc) : '', anyEns ? JSON.stringify(en) : '', JSON.stringify(bl), JSON.stringify({ om: st.w.om, sc: st.w.sc, ens: st.w.ens, calOm: calOm }), JSON.stringify(rj)]);
}

/** Pure: pick the saved feeds that were current for a slot: the newest snapshot made at least leadMs before the slot, with the slot inside its 24 hours. snaps = [{made, t, om, sc, ens, blend}] */
function blendPick_(snaps, slotMs, leadMs) {
  var best = null;
  for (var i = 0; i < snaps.length; i++) { var s = snaps[i]; if (s.made <= slotMs - leadMs && s.t <= slotMs && slotMs < s.t + BLEND_SLOTS * SLOT_MS && (!best || s.made > best.made)) best = s; }
  if (!best) return null; var off = Math.round((slotMs - best.t) / SLOT_MS);
  return { om: best.om ? best.om[off] : null, sc: best.sc ? best.sc[off] : null, ens: best.ens ? best.ens[off] : null, blend: best.blend ? best.blend[off] : null };
}

/** Pure: how far each feed missed, over the given days. days = [{start, actual: [48 kW or null]}]. Only half hours with some sun count. Returns {om, sc, ens, blend, n_*, nDays}. */
function blendScore_(snaps, days, leadMs) {
  var acc = { om: [0, 0], sc: [0, 0], ens: [0, 0], blend: [0, 0] }, used = {};
  days.forEach(function (d) {
    for (var k = 0; k < d.actual.length; k++) {
      var a = d.actual[k]; if (a === null || a === undefined) continue;
      var p = blendPick_(snaps, d.start + k * SLOT_MS, leadMs); if (!p || p.om === null || p.om === undefined || p.blend === null || p.blend === undefined) continue;
      if (a < 0.05 && p.om < 0.05) continue;
      Object.keys(acc).forEach(function (f) { if (p[f] !== null && p[f] !== undefined) { acc[f][0] += Math.abs(p[f] - a); acc[f][1]++; } });
      used[d.start] = 1;
    }
  });
  var out = { nDays: Object.keys(used).length };
  Object.keys(acc).forEach(function (f) { out[f] = acc[f][1] ? Math.round(acc[f][0] / acc[f][1] * 1000) / 1000 : null; out['n_' + f] = acc[f][1]; });
  return out;
}

/**
 * Pure: how our own forecast has run against what the panels made, as a scale for it. Only past days and forecasts made at least 3 hours ahead
 * (no hindsight). Each snapshot's om was saved already multiplied by the scale in force then (snap.calOm), so that is undone first.
 * Trust grows with the days scored (full after 5); the scale stays within 0.5-2. Returns { calOm, ratio, nDays }.
 */
function blendOmScale_(snaps, days, leadMs) {
  var act = 0, om = 0, used = {};
  days.forEach(function (d) {
    for (var k = 0; k < d.actual.length; k++) {
      var a = d.actual[k], t = d.start + k * SLOT_MS; if (a === null || a === undefined) continue;
      var best = null; snaps.forEach(function (x) { if (x.made <= t - leadMs && x.t <= t && t < x.t + BLEND_SLOTS * SLOT_MS && (!best || x.made > best.made)) best = x; });
      if (!best || !best.om) continue;
      var o = best.om[Math.round((t - best.t) / SLOT_MS)]; if (o === null || o === undefined) continue; o = o / (best.calOm || 1);
      if (a < 0.05 && o < 0.05) continue;
      act += a; om += o; used[d.start] = 1;
    }
  });
  var n = Object.keys(used).length; if (!(om > 0.5) || n < 2) return { calOm: 1, ratio: null, nDays: n };
  var ratio = blendClamp_(act / om, 0.5, 2), lam = blendClamp_(n / 5, 0, 1);
  return { calOm: Math.round((1 + lam * (ratio - 1)) * 1000) / 1000, ratio: Math.round(act / om * 1000) / 1000, nDays: n };
}

/** Each morning: score the last two weeks of saved feeds against what the panels really made, set tomorrow's weights, and keep a line of history. */
function blendLearn_() {
  var now = new Date().getTime(), prior = blendPrior_(), st = { w: prior.w, calSc: prior.calSc, made: now };
  var bl = sheet_('BlendForecasts').getLastRow(), snaps = [];
  if (bl >= 2) sheet_('BlendForecasts').getRange(Math.max(2, bl - 14 * 48), 1, Math.min(14 * 48 + 1, bl - 1), 8).getValues().forEach(function (r) {
    var o = parseJson_(r[2], null), s = parseJson_(r[3], null), e = parseJson_(r[4], null), b = parseJson_(r[5], null);
    var wj = parseJson_(r[6], null); if (o && b) snaps.push({ t: Number(r[0]), made: new Date(r[1]).getTime(), om: o, sc: s, ens: e, blend: b, calOm: wj && wj.calOm ? Number(wj.calOm) : 1 });
  });
  var days = [], dp = sheet_('DayPacks'), dl = dp.getLastRow();
  if (dl >= 2) dp.getRange(Math.max(2, dl - 16), 1, Math.min(17, dl - 1), 3).getValues().forEach(function (r) {
    var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10), pk = parseJson_(r[2], null);
    if (pk && pk.fullDay && pk.pvKw) days.push({ start: dayStartMs_(ds), actual: pk.pvKw });
  });
  var sc = blendScore_(snaps, days, 3 * 3600e3);
  if (sc.nDays >= 1) st.w = blendWeightsFrom_(sc, prior.w, sc.nDays);
  var oms = blendOmScale_(snaps, days, 3 * 3600e3); st.calOm = oms.calOm; st.omRatio = oms.ratio;
  st.score = { all: sc };
  // each roof scored against its own string readings, with its own weights
  try { st.roof = blendLearnRoofs_(bl, prior, now); for (var rk in st.roof) st.score[rk] = st.roof[rk].score; } catch (er) { /* roofs are optional */ }
  PropertiesService.getScriptProperties().setProperty('BLEND_STATE', JSON.stringify(st));
  var sh = sheet_('BlendScores'); if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, BLENDSCORE_HEAD.length).setValues([BLENDSCORE_HEAD]).setFontWeight('bold');
  sh.appendRow([localDate_(now), sc.nDays, sc.n_om, sc.om, sc.sc, sc.ens, sc.blend, st.w.om, st.w.sc, st.w.ens]);
  return st;
}

/** Pure: the forecast lines for a whole day, for the chart. Slots already past use the feeds as they stood at the time (newest snapshot made at or before the slot, no older than 3 hours); slots still to come use the newest snapshot of all, so the line carries on to midnight (or into tomorrow) and keeps adapting until the time has passed. */
function blendDayLine_(snaps, startMs, nowSlotMs) {
  var out = { blend: [], om: [], sc: [], ens: [] }, newest = null;
  snaps.forEach(function (s) { if (!newest || s.made > newest.made) newest = s; });
  for (var k = 0; k < 48; k++) {
    var s2 = startMs + k * SLOT_MS, p = null;
    if (s2 < nowSlotMs) { var best = null; snaps.forEach(function (x) { if (x.t <= s2 && s2 - x.t <= 6 * SLOT_MS && (!best || x.t > best.t)) best = x; }); if (best) { var off = Math.round((s2 - best.t) / SLOT_MS); p = { blend: best.blend[off], om: best.om[off], sc: best.sc ? best.sc[off] : null, ens: best.ens ? best.ens[off] : null }; } }
    else if (newest && s2 >= newest.t && s2 < newest.t + BLEND_SLOTS * SLOT_MS) { var o2 = Math.round((s2 - newest.t) / SLOT_MS); p = { blend: newest.blend[o2], om: newest.om[o2], sc: newest.sc ? newest.sc[o2] : null, ens: newest.ens ? newest.ens[o2] : null }; }
    ['blend', 'om', 'sc', 'ens'].forEach(function (f) { out[f].push(p && p[f] !== undefined ? p[f] : null); });
  }
  return out;
}

/** Pure: the snapshots of one roof, from rows of the saved feeds. rows = [{t, made, roofs}] */
function blendRoofSnaps_(rows, roof) {
  var out = [];
  rows.forEach(function (r) { var q = r.roofs && r.roofs[roof]; if (q && q.om && q.blend) out.push({ t: r.t, made: r.made, om: q.om, sc: q.sc, ens: q.ens, blend: q.blend }); });
  return out;
}

/** Each morning: weights for each roof from how its own feeds missed that roof's own string readings over the last two weeks. */
function blendLearnRoofs_(blastRow, prior, now) {
  var rows = [];
  if (blastRow >= 2) sheet_('BlendForecasts').getRange(Math.max(2, blastRow - 14 * 48), 1, Math.min(14 * 48 + 1, blastRow - 1), 8).getValues().forEach(function (r) { var rj = parseJson_(r[7], null); if (rj) rows.push({ t: Number(r[0]), made: new Date(r[1]).getTime(), roofs: rj }); });
  var pd = lastRows_('PVDetail', 15, now - 15 * 86400e3).map(function (r) { return { t: new Date(r[0]).getTime(), s1: r[1] === '' ? null : Number(r[1]), s2: r[2] === '' ? null : Number(r[2]), lim: 0 }; });
  var today = localDate_(now), byDay = {}; pd.forEach(function (r) { var d = localDate_(r.t); if (d < today) (byDay[d] = byDay[d] || []).push(r); });
  var east1 = roofOfString1_() === 'east', out = {};
  ['east', 'west'].forEach(function (roof) {
    var days = []; Object.keys(byDay).forEach(function (d) { var st0 = dayStartMs_(d), ss = solStringSlots_(byDay[d], st0), act = (roof === 'east') === east1 ? ss.s1 : ss.s2; if (act.filter(function (v) { return v !== null; }).length >= 12) days.push({ start: st0, actual: act }); });
    var sc = blendScore_(blendRoofSnaps_(rows, roof), days, 3 * 3600e3), w = prior.w;
    if (sc.nDays >= 1) w = blendWeightsFrom_(sc, prior.w, sc.nDays);
    out[roof] = { w: w, score: { om: sc.om, sc: sc.sc, ens: sc.ens, blend: sc.blend, nDays: sc.nDays } };
  });
  return out;
}

/**
 * The solar forecast the planner uses: the blend of our own forecast, Solcast (scaled by how it has really done) and the other weather models,
 * with the weights learned from how close each has been (BlendScores). On the data to 30 Nov 2026 our own forecast ran 24-64% low on most days
 * and Solcast missed by about a third less, so the blend now leads. PV_SOURCE = "ours" switches back to our own forecast alone.
 * Slots with no Solcast or weather-model figure keep our own forecast. The per-roof figures (__roofU, __roofF) are passed through unchanged.
 */
function planPv_(pv, nowMs) {
  var src = String(prop_('PV_SOURCE', 'blend')).toLowerCase();
  if (src === 'ours') return pv;
  if (src === 'engine') {          // the separate Solar-Model engine; if its forecast is missing or over 3 hours old, the blend is used
    var eng = null; try { eng = smEnginePlanPv_(smFeed_(), slotStart_(new Date(nowMs)), CONFIG.horizonSlots + 4, smEngineMaxAgeMs_(nowMs), nowMs); } catch (e0) { eng = null; }
    if (eng) {
      var o2 = {}; Object.keys(pv).forEach(function (k) { o2[k] = pv[k]; });
      Object.keys(eng).forEach(function (k) { o2[k] = eng[k]; });
      o2.__src = 'engine';
      return o2;
    }
  }
  var st = blendState_(), ens = null, sc = [], out = {}, n = 0;
  try { ens = blendEns_(nowMs); } catch (e) { ens = null; }
  try { sc = solcastSnapObjs_(nowMs - 2 * 86400e3); } catch (e2) { sc = []; }
  Object.keys(pv).forEach(function (k) { if (k.indexOf('__') === 0) out[k] = pv[k]; else out[k] = pv[k]; });
  var start = slotStart_(new Date(nowMs));
  for (var k = 0; k < CONFIG.horizonSlots + 4; k++) {
    var s = start + k * SLOT_MS, o = pv[s]; if (o === undefined) continue; o = o * (st.calOm > 0 ? st.calOm : 1);
    var c = fcValueAt_(sc, s, nowMs); c = c === null || c === undefined ? null : c * st.calSc;
    var e = null; if (ens) { var idx = Math.round((Math.floor(s / 3600e3) * 3600e3 + 3600e3 - ens.first) / 3600e3); if (idx >= 0 && idx < 24) e = o * ens.ratio[idx]; }
    var b = blendCombine_({ om: o, sc: c, ens: e }, st.w);
    if (b !== null && b !== undefined && !isNaN(b)) { out[s] = Math.max(0, b); if (c !== null || e !== null) n++; }
  }
  out.__src = n ? 'blend' : 'ours'; out.__w = st.w; out.__calOm = st.calOm || 1;
  return out;
}
