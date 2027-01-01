/**
 * HelmReal.gs - what the battery policies would REALLY have cost (21 Dec 2026, Billy: "it needs to be realistic: if Helm does the same as Solis AI then
 * no saving, if different then show the saving, or if it cost more"). The one source for Helm's cost on every screen and in the weekly report.
 *
 * Why: the half-hour replay (Score.gs) charged Solis AI for the small amounts the house draws from the grid all day while the battery runs it (about
 * 1 kWh a day at the day rate, confirmed by the smart meter), but gave Helm, plain fill and hindsight a battery with none; and a run that ended the day
 * with less in the battery got that energy free. That showed savings on days when Helm did the same as Solis AI.
 *
 * How: each finished day is re-run minute by minute with what really happened (house use, solar, grid, battery gauge: SolisCloud's minute records in
 * archive/solis5), changing only what Helm decided. The battery's own response comes from that day's gauge. The battery left at midnight is valued at the
 * night rate. As a test, Solis AI's own actions go through the same run ('copy'): it must come out near nothing. A difference under 10p, or no bigger
 * than that day's test error, counts as the same.
 * Days without minute records use the day picture ('half': the small draws and midnight battery allowed for, 25p counts as the same).
 * The Daily sheet keeps the raw replay, unchanged; helmRealApply_ puts these figures in its place wherever a screen reads it.
 */
var HELMREAL_HEAD = ['date', 'method', 'real_p', 'copy_p', 'helm_raw_p', 'plain_raw_p', 'helm_diff_p', 'plain_diff_p', 'perfect_diff_p', 'made', 'wear_diff_kwh'];   // wear_diff_kwh (21 Dec 2026): battery kWh given out, Helm minus Solis AI, from the same minute run
var HELMREAL_MIN_FROM = '2026-12-12', HELMREAL_SAME_P = 10, HELMREAL_SAME_HALF_P = 25;   // Solis has given 1-minute records since 12 Dec 2026

/** Pure: a difference too small to be sure of is no difference. */
function helmRealTol_(v, tol) { return v === null || v === undefined || isNaN(v) ? null : Math.abs(v) >= tol ? Math.round(v * 10) / 10 : 0; }

/** Pure: one finished day re-run minute by minute. pack: the day picture; recs: SolisCloud's records for the day. Returns { real, copy, helm, plain } in
 *  pence, the last three against the real day (minus = cheaper), or null when there is too little to go on. */
function helmRealDay_(pack, recs) {
  if (!pack || !pack.paths || !pack.paths.ours || !pack.oursActions || !recs || recs.length < 200) return null;
  var F = function (x, k) { var v = Number(x[k]); return isFinite(v) ? v : 0; }, t0 = pack.startMs, n = Math.max(46, pack.fullDay ? pack.n || 48 : 48);
  var ok = function (a) { return (a || []).filter(function (x) { return typeof x === 'number'; }); }, ip = ok(pack.impP); if (!ip.length) return null;
  var night = Math.min.apply(null, ip), day = Math.max.apply(null, ip), imp = [], exp = [], car = [], i;
  var split = day - night >= 1, cheap = function (k) { return split && imp[k] < night + 1; };   // 31 Dec 2026: on a day with one price no half hour is the cheap rate
  for (i = 0; i < n; i++) { imp.push(pack.impP[i] || day); exp.push(typeof (pack.expP || [])[i] === 'number' ? pack.expP[i] : 14); car.push((pack.carKw || [])[i] || 0); }
  var R = recs.slice().sort(function (a, b) { return Number(a.dataTimestamp) - Number(b.dataTimestamp); }), M = [];
  for (i = 0; i + 1 < R.length; i++) {
    var t = Number(R[i].dataTimestamp), s = Math.floor((t - t0) / 1800000), soc = F(R[i], 'batteryCapacitySoc');
    if (s >= 0 && s < n && soc > 0) M.push({ i: s, h: Math.min(Number(R[i + 1].dataTimestamp) - t, 9e5) / 3.6e6, net: (F(R[i], 'familyLoadPower') - F(R[i], 'pac')) / 1000, g: -F(R[i], 'pSum') / 1000, soc: soc });
  }
  if (M.length < 200) return null;
  // the battery's own response this day: grid-side kWh per 1% of the gauge, in and out
  var up = 0, dn = 0, ri = 0, dr = 0;
  for (i = 0; i + 1 < M.length; i++) { var b0 = M[i].g - M[i].net, ds = M[i + 1].soc - M[i].soc; if (b0 > 0) up += b0 * M[i].h; else dn -= b0 * M[i].h; if (ds > 0) ri += ds; else dr -= ds; }
  var kc = ri > 0 ? up / ri : 0.16, kd = dr > 0 ? dn / dr : 0.145, floor = 12, end = M[M.length - 1].soc, dg = 0, dh = 0;
  M.forEach(function (m) { if (!cheap(m.i) && m.soc > 13 && m.g > -0.4 && m.g < 0.5) { dg += m.g * m.h; dh += m.h; } });
  var drip = dh > 0 ? dg / dh : 0;   // kW from the grid while the battery is running the house
  var price = function (k, kwh) { return kwh > 0 ? kwh * imp[k] : kwh * (car[k] > 0.05 ? imp[k] : exp[k]); };   // sold while the car charges: it goes into the car
  var real = 0; M.forEach(function (m) { real += price(m.i, m.g * m.h); });
  var dis = 0;   // 21 Dec 2026: the battery kWh the last run gave out (for battery wear, from the same run as the money)
  function run(lab, path, sellKw) {
    var soc = M[0].soc, c = 0, last = -1, l = null, step = 0; dis = 0;
    M.forEach(function (m) {
      if (m.i !== last) { last = m.i; l = lab[m.i] || 'SELF_USE'; var a = path[m.i], b1 = path[m.i + 1]; step = typeof a === 'number' && typeof b1 === 'number' ? b1 - a : 0; }
      var at = soc <= floor + 0.01, b;
      if (l === 'GRID_CHARGE' && step > 0 && soc < 99.9) b = step * kc / 0.5;
      else if (l === 'GRID_CHARGE' || l === 'HOLD') b = soc < 99.9 ? Math.max(0, -m.net) : 0;
      else if (l === 'EXPORT' && sellKw && typeof sellKw[m.i] === 'number') { b = Math.max(-7.5, Math.min(7.5, -sellKw[m.i] - m.net)); if (b < 0 && at) b = Math.max(0, -m.net); if (soc >= 99.9 && b > 0) b = 0; }   // sold at a set power at the meter (Helm 2.0)
      else if (l === 'COVER' && m.net <= 0) b = 0;   // the sun is sold, not stored
      else if (l === 'EXPORT' && step < 0 && !at) b = step * kd / 0.5;
      else if (at) b = Math.max(0, -m.net);
      else { b = (m.soc > 12.5 && !cheap(m.i) && m.g > -0.4 ? m.g : drip) - m.net; if (soc >= 99.9 && b > 0) b = 0; }
      var soc0 = soc; c += price(m.i, (m.net + b) * m.h); soc = Math.max(floor, Math.min(100, soc + b * m.h / (b > 0 ? kc : kd))); if (soc < soc0) dis += (soc0 - soc) * kd;
    });
    return c + (end - soc) * kc * night - real;
  }
  // what the inverter really did, read back from its records (Solis AI until 30 Dec 2026; since then its own self-use or the schedule Helm set).
  // 31 Dec 2026: the battery running the house in the cheap hours, as on plain self-use, is read as that and not as holding, or the day would fail its own check.
  var half = [], copy = [], first = {}, sumB = {}, sumG = {};
  M.forEach(function (m) { if (first[m.i] === undefined) first[m.i] = m.soc; sumB[m.i] = (sumB[m.i] || 0) + (m.g - m.net) * m.h; sumG[m.i] = (sumG[m.i] || 0) + m.g * m.h; });
  for (i = n; i >= 0; i--) half[i] = first[i] !== undefined ? first[i] : i === n ? end : half[i + 1];
  for (i = 0; i < n; i++) copy.push(cheap(i) && (sumB[i] || 0) > 0.15 ? 'GRID_CHARGE' : (sumG[i] || 0) < -0.25 ? 'EXPORT' : cheap(i) && (sumB[i] || 0) > -0.1 ? 'HOLD' : 'SELF_USE');
  var fillL = [], fillP = []; for (i = 0; i <= n; i++) { fillL.push(cheap(i) ? 'GRID_CHARGE' : 'SELF_USE'); fillP.push(21.8 * i); }
  var cC = run(copy, half), dC = dis, cH = run(pack.oursActions, pack.paths.ours, pack.oursSellKw), dHl = dis, cP = run(fillL, fillP), dP = dis;
  // 27 Dec 2026: hindsight's own battery path goes through the same run. It used to be priced from half hours only, which made it look about 23p a day better than
  // it could really have been, and Helm's gap to it three times too big (35p a day against 12p, 12-25 Dec).
  var cF = null, PF = pack.paths.perfect; if (PF && PF.length >= 46) cF = run(helmRealLabels_(PF, pack.loadKw, pack.pvKw, imp, split ? night : -1e9, kd), PF);
  // wear: Helm's kWh given out against Solis AI's own actions in the same run; no bigger than the run's own error (copy against the real day) is the same
  var wTol = Math.max(0.2, Math.abs(dC - dn)), wd = dHl - dC;
  return { real: real, copy: cC, helm: cH, plain: cP, perfect: cF, outKwh: dHl, wearDiffKwh: Math.abs(wd) <= wTol ? 0 : Math.round(wd * 100) / 100 };
}

/** Pure: what a battery path (% at each half hour) was doing: charging on the cheap rate, holding there, selling (more out than the house needs), else running the house. */
function helmRealLabels_(path, load, pv, imp, night, kd) {
  var out = [], num = function (a, i) { return a && typeof a[i] === 'number' ? a[i] : 0; };
  for (var i = 0; i < imp.length; i++) {
    var a = path[i], b = path[i + 1], st = typeof a === 'number' && typeof b === 'number' ? b - a : 0, net = Math.max(0, (num(load, i) - num(pv, i)) * 0.5), cheap = imp[i] < night + 1;
    out.push(cheap && st > 0.3 ? 'GRID_CHARGE' : st < 0 && -st * kd > net + 0.12 ? 'EXPORT' : cheap && Math.abs(st) <= 0.3 ? 'HOLD' : 'SELF_USE');
  }
  return out;
}

/** Pure: the same allowances from a day picture's half hours: the small grid draws while the battery runs the house, and the battery left at the end.
 *  costP { solis, ours, plain, perfect } (raw replay, pence). Returns { helm, plain, perfect } against the real cost, untrimmed. */
function helmRealHalf_(pack, costP) {
  var P = pack && pack.paths, A = P && P.actual, C = costP || {}; if (!A || !P.ours || !pack.impP) return null;
  var ip = pack.impP.filter(function (x) { return typeof x === 'number'; }); if (!ip.length || typeof C.solis !== 'number' || typeof C.ours !== 'number') return null;
  var night = Math.min.apply(null, ip), day = Math.max.apply(null, ip), drip = 0, isN = function (x) { return typeof x === 'number'; };
  if (day - night < 1) {   // 1 Jan 2027 (Billy: "How would helm save 14p today we have been in self use all day?"): with one price there is no cheap rate to allow for. What the replay leaves out is the inverter's own draw while the battery is idle
    if (!isN(pack.idleKwh)) return null;
    var nf = Math.min(A.length, P.ours.length) - 1; while (nf > 0 && !isN(A[nf])) nf--;
    var flat1 = function (c, path) { return !isN(c) || !path || !isN(path[nf]) ? null : c - C.solis + pack.idleKwh * night + (A[nf] - path[nf]) * 0.162 * night; };
    return { helm: flat1(C.ours, P.ours), plain: flat1(C.plain, P.plain), perfect: helmRealTol_(flat1(C.perfect, P.perfect), HELMREAL_SAME_HALF_P) };
  }
  (pack.importKwh || []).forEach(function (q, i) { if (isN(q) && q > 0 && q < 0.35 && pack.impP[i] > night + 1 && isN(A[i]) && isN(A[i + 1]) && Math.min(A[i], A[i + 1]) > 13) drip += q; });
  var n = Math.min(A.length, P.ours.length) - 1; while (n > 0 && !isN(A[n])) n--;
  var one = function (c, path) {
    if (!isN(c) || !path || !isN(path[n])) return null;
    var empty = path.slice(13, n + 1).some(function (v) { return isN(v) && v <= 12.6; });   // it ran out: those small draws would have been bought later anyway
    return c - C.solis + (empty ? 0 : drip * (day - night / 0.814)) + (A[n] - path[n]) * 0.162 / 0.885 * night;
  };
  return { helm: one(C.ours, P.ours), plain: one(C.plain, P.plain), perfect: one(C.perfect, P.perfect) };
}

var HELMREAL_MEMO_ = null;
/** { date: { method, copy, diff, plainDiff, perfDiff, raw, plainRaw } } from the HelmReal sheet. */
function helmRealMap_() {
  if (HELMREAL_MEMO_) return HELMREAL_MEMO_;
  var out = {}, sh = sheet_('HelmReal'), last = sh.getLastRow(), num = function (v) { return v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v); };
  if (last >= 2) sh.getRange(2, 1, last - 1, HELMREAL_HEAD.length).getValues().forEach(function (r, i) {
    out[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = { row: i + 2, method: String(r[1]), copy: num(r[3]), raw: num(r[4]), plainRaw: num(r[5]), diff: num(r[6]), plainDiff: num(r[7]), perfDiff: num(r[8]), made: num(r[9]), wear: num(r[10]) };
  });
  return HELMREAL_MEMO_ = out;
}

/**
 * Pure (31 Dec 2026, Billy): Helm against the simple schedule anyone could set in the Solis app: fill to 100% every night at the cheap rate, then run the house. It replaced
 * "beats Solis AI", which could never finish once Solis AI was off (30 Dec), and self-use would be too easy to beat. Both go through the same minute-by-minute run, so what
 * they share cancels out. map: helmRealMap_(). flat(date): one price all day, so there was nothing to choose. The newest G.minDays days count.
 * Returns { n, days: [{date, diff}] newest first (minus = Helm cheaper, pence), totalP, better, dearer, flat, left (no minute records that day), state }.
 */
var HELM_SIMPLE_ = { from: '2027-01-01', minDays: 21, sameP: 10, maxDearer: 2 };
function helmSimple_(map, flat, G) {
  G = G || HELM_SIMPLE_; var o = { n: 0, days: [], totalP: 0, better: 0, dearer: 0, flat: 0, left: 0, state: 'wait' }, isN = function (v) { return typeof v === 'number' && isFinite(v); };
  Object.keys(map || {}).filter(function (d) { return d >= G.from; }).sort().reverse().forEach(function (d) {
    if (o.n >= G.minDays) return; var m = map[d]; if (flat && flat(d)) { o.flat++; return; }
    if (m.method !== 'min' || !isN(m.raw) || !isN(m.plainRaw)) { o.left++; return; }
    var x = Math.round((m.raw - m.plainRaw) * 10) / 10; o.n++; o.days.push({ date: d, diff: x }); o.totalP += x; if (x <= -G.sameP) o.better++; else if (x > G.sameP) o.dearer++;
  });
  o.totalP = Math.round(o.totalP * 10) / 10;
  if (o.n >= G.minDays) o.state = o.totalP <= -G.sameP && o.dearer <= G.maxDearer ? 'ok' : 'warn';
  return o;
}

/** Pure: Daily rows (objects) with Helm's, plain fill's and hindsight's costs made realistic. The real cost is untouched. A day not worked out yet
 *  counts as the same as Solis AI until it is. fair: the method used ('min', 'half' or 'wait'). */
function helmRealRows_(rows, map) {
  return rows.map(function (o) {
    var so = Number(o.solis_cost_p); if (o.fair || o.ours_cost_p === '' || o.ours_cost_p === null || o.ours_cost_p === undefined || o.solis_cost_p === '' || isNaN(so)) return o;
    var m = map[o.date], d = function (k) { return m && m[k] !== null && m[k] !== undefined ? m[k] : 0; }, r1 = function (v) { return Math.round(v * 10) / 10; };
    return Object.assign({}, o, { ours_cost_p: r1(so + d('diff')), plain_cost_p: r1(so + d('plainDiff')), perfect_cost_p: r1(so + d('perfDiff')), fair: m ? m.method : 'wait' });
  });
}
/** Pure: what Helm would have saved that day (pence, + = cheaper than Solis AI) from a row helmRealRows_ has done. The one figure every screen shows: both costs come from the
 *  same replay, so never take it from the bill (24 Dec 2026: Home said 16p and the Helm tab "same"). null when not scored, or not worked out yet. */
function helmSaveP_(o) {
  var s = o.solis_cost_p, h = o.ours_cost_p, no = function (v) { return v === '' || v === null || v === undefined || isNaN(Number(v)); };
  return o.status !== 'ok' || o.fair === 'wait' || no(s) || no(h) ? null : Math.round((Number(s) - Number(h)) * 10) / 10;
}
/**
 * Pure: do the figures that show on more than one screen agree? (24 Dec 2026, Billy: "we need to be checking for duplicate mismatch figures on everything we do")
 * log: the dashboard's day rows (Home, Money and the Helm tab's table); pics: {date: day picture} (Energy and the Helm tab's day view); months: Money's months.
 * from: the oldest day looked at. Returns { n: days compared, bad: ["Solar made on 2026-12-22: 4.5 and 4.2 kWh", ...] }.
 */
function figuresAgree_(log, pics, months, from) {
  var bad = [], n = 0, isN = function (v) { return v !== null && v !== undefined && v !== '' && isFinite(Number(v)); }, by = {};
  var cmp = function (what, ds, a, b, tol, unit) { if (isN(a) && isN(b) && Math.abs(a - b) > tol) bad.push(what + ' on ' + ds + ': ' + Math.round(a * 10) / 10 + ' and ' + Math.round(b * 10) / 10 + unit); };
  (log || []).forEach(function (r) {
    if (isN(r.dad_p)) { var k = String(r.date).slice(0, 7), m = by[k] = by[k] || { d: 0, p: 0 }; m.d++; m.p += Number(r.dad_p); }
    var P = pics && pics[r.date], T, C; if (!P || r.status !== 'ok' || r.date < from) return;
    n++; P = helmRealPack_(P); T = P.totals || {}; C = P.costP;
    cmp('Solar made', r.date, r.pv_kwh, T.pvKwh, 0.15, ' kWh'); cmp('House use', r.date, r.load_kwh, T.loadKwh, 0.15, ' kWh');
    if (C && !P.helmWait) cmp('Helm\'s saving', r.date, r.helm_save_p, isN(C.solis) && isN(C.ours) ? C.solis - C.ours : null, 1, 'p');
  });
  (months || []).forEach(function (m) { var q = by[m.ym]; if (q && q.d === m.days) cmp('Dad\'s cost', m.ym, m.costP, q.p, 2, 'p'); });
  return { n: n, bad: bad };
}
function helmRealApply_(rows) { try { return helmRealRows_(rows, helmRealMap_()); } catch (e) { log_('WARN', 'Helm\'s real cost: ' + String(e.message).slice(0, 120)); return rows; } }

/** A day picture with its costs made realistic (a copy; the saved picture keeps the raw replay in costRawP). Today so far uses the half-hour allowances. */
function helmRealPack_(pack) {
  try {
    if (!pack || pack.error || !pack.costP || pack.costRawP) return pack;
    var C = pack.costP, r1 = function (v) { return Math.round(v * 10) / 10; }, D;
    if (pack.fullDay) { var m = helmRealMap_()[pack.date]; D = m ? { ours: m.diff, plain: m.plainDiff, perfect: m.perfDiff } : { ours: 0, plain: 0, perfect: 0 }; if (!m) pack = Object.assign({}, pack, { helmWait: true }); }
    else if (skipDay_(pack.date)) D = { ours: 0, plain: 0, perfect: 0 };   // what was done to the battery today was on purpose: Helm isn't compared with it
    else {
      var h = helmRealHalf_(pack, C); if (!h) return pack; var tl = function (v) { return helmRealTol_(v, HELMREAL_SAME_HALF_P) || 0; };
      D = { ours: tl(h.helm), plain: tl(h.plain) }; D.perfect = Math.min(0, D.ours, D.plain, h.perfect === null ? 0 : h.perfect);
    }
    return Object.assign({}, pack, { costRawP: C, fair: true, costP: { solis: C.solis, ours: r1(C.solis + (D.ours || 0)), perfect: r1(C.solis + (D.perfect || 0)), plain: r1(C.solis + (D.plain || 0)) } });
  } catch (e) { return pack; }
}

/** Work out up to `max` finished days not done yet: newest first, minute records where there are any (kept trying for 3 days while they are not in). */
function helmRealFill_(nowMs, max) {
  var now = nowMs || new Date().getTime(), sh = sheet_('Daily'), last = sh.getLastRow(), today = localDate_(now), done = [], tries = 0; if (last < 2) return 'nothing scored';
  var hs = sheet_('HelmReal'); if (hs.getLastRow() < 1) hs.appendRow(HELMREAL_HEAD);
  HELMREAL_MEMO_ = null; var map = helmRealMap_(), rows = sh.getRange(2, 1, last - 1, DAILY_HEAD.length).getValues(), PR = PropertiesService.getScriptProperties(), redo = parseJson_(PR.getProperty('HELMREAL_PERF'), {}) || {};   // redo: minute days whose hindsight has been re-run since 27 Dec 2026
  for (var i = rows.length - 1; i >= 0 && done.length < (max || 2) && tries < 4; i--) {
    var r = rows[i], ds = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10), m = map[ds]; if (ds >= today || r[1] !== 'ok') continue;
    if (skipDay_(ds)) { if (!m) helmRealSave_(hs, map, ds, ['none', '', '', '', '', '', '', '']); continue; }   // a day Helm takes nothing from (Christmas.gs): no score, for or against
    var minute = ds >= HELMREAL_MIN_FROM && ghConfigured_(), recent = now - dayStartMs_(ds) < 4 * 86400e3;
    var again = m && m.method === 'min' && ds < '2026-12-28' && !(redo[ds] >= 3);   // 27 Dec 2026: hindsight corrected, once for each day already done
    if (!again && m && ((m.method === 'min' && m.wear !== null) || !minute || now - m.made > 4 * 86400e3) && !(m.method === 'min' && m.wear === null)) continue;   // 21 Dec 2026: minute days without the wear column yet are worked out again once
    tries++;
    var res = null, meth = 'half', pk = null; try { pk = dayGetCore_(ds); } catch (ep) { pk = null; }
    if (!pk || pk.error || !pk.paths) { if (!m && !recent) { helmRealSave_(hs, map, ds, ['none', '', '', '', '', '', '', '']); } continue; }
    var C = { solis: Number(r[11]), ours: Number(r[12]), perfect: Number(r[13]), plain: Number(r[14]) }, h = helmRealHalf_(pk, C);
    if (minute) { try { var f = ghReadJson_('archive/solis5/' + ds + '.json'); res = helmRealDay_(pk, f.records); if (res && Math.abs(res.copy) <= 15) meth = 'min'; else res = null; } catch (e) { res = null; } }
    if (again) { redo[ds] = res ? 9 : (redo[ds] || 0) + 1; PR.setProperty('HELMREAL_PERF', JSON.stringify(redo)); }   // tried 3 times when its minute records can't be read
    if (m && meth === 'half') continue;   // still no minute records: keep what there is
    if (!res && !h) { if (!recent) helmRealSave_(hs, map, ds, ['none', '', '', '', '', '', '', '']); continue; }
    var tol = res ? Math.max(HELMREAL_SAME_P, Math.abs(res.copy)) : HELMREAL_SAME_HALF_P, a = res || h, dH = helmRealTol_(a.helm, tol) || 0, dP = helmRealTol_(a.plain, tol) || 0;
    var pfR = res ? (res.perfect !== null && res.perfect !== undefined ? helmRealTol_(res.perfect, tol) || 0 : 0) : h && h.perfect !== null ? h.perfect : 0, pf = Math.min(0, dH, dP, pfR), rr = function (v) { return v === null || v === undefined ? '' : Math.round(v * 10) / 10; };
    if (again && res) { dH = m.diff; dP = m.plainDiff; pf = Math.min(0, dH, dP, pfR); a = { helm: m.raw, plain: a.plain }; }   // only hindsight is corrected: Helm's and the plain fill's own figures for a finished day stay as they were
    helmRealSave_(hs, map, ds, [meth, res ? rr(res.real) : rr(C.solis), res ? rr(res.copy) : '', rr(a.helm), rr(a.plain), dH, dP, rr(pf)], res ? res.wearDiffKwh : '');
    done.push(ds + ' ' + meth);
  }
  HELMREAL_MEMO_ = null;
  if (done.length) { PropertiesService.getScriptProperties().setProperty('HELMREAL_AT', String(now)); try { log_('INFO', 'Helm\'s real cost worked out: ' + done.join(', ')); } catch (el) { /* only a note */ } }
  return done.length ? done.join(', ') : 'up to date';
}
function helmRealSave_(sh, map, ds, v, wear) {
  var m = map[ds], row = [ds].concat(v, [m && m.made > 1 ? m.made : new Date().getTime(), wear === undefined || wear === null ? '' : wear]);
  if (m && m.row) sh.getRange(m.row, 1, 1, row.length).setValues([row]); else { sh.appendRow(row); map[ds] = { row: sh.getLastRow(), method: v[0], made: 1 }; }
}

if (typeof module !== 'undefined') module.exports = { helmRealDay_: helmRealDay_, helmRealHalf_: helmRealHalf_, helmRealLabels_: helmRealLabels_, helmRealRows_: helmRealRows_, helmRealTol_: helmRealTol_, helmSaveP_: helmSaveP_, figuresAgree_: figuresAgree_, helmRealPack_: helmRealPack_, helmSimple_: helmSimple_, HELM_SIMPLE_: HELM_SIMPLE_ };
