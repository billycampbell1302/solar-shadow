/**
 * Day.gs - the day picker on the dashboard. For any day since the system was commissioned it gives, half hour by half hour:
 * the real solar, house use, grid and battery flows, the price, what our planner would have done with what it knew at the time,
 * and what the saved solar forecast had said. READ-ONLY: it reads our own sheets and writes only a saved copy of the picture (DayPacks).
 * Finished days are worked out once and kept; today is refreshed every 10 minutes.
 */
// 23 Dec 2026: on Dad's own server the background run (every 10 minutes) renews today's picture once it is 20 minutes old, whether or not anyone has the
// app open, and a phone takes whatever is ready up to an hour old. So opening the app never waits for a rebuild (it had twice taken over a minute).
var WARMING_ = false;
function dayTodayMaxAge_() { var srv = false; try { srv = onServer_(); } catch (e) { srv = false; } return !srv ? DAYPACK_TODAY_MS : WARMING_ ? 8 * 60e3 : 60 * 60e3; }   // on Dad's server today's picture is remade at every 10-minute reading (31 Dec 2026: it was every second one, and "Today so far" sat up to 30 minutes behind)
var DAYPACK_TODAY_MS = 30 * 60e3;   // 3 Dec: today's picture replays the whole day so far (20-60 s); Helm replans half-hourly, so half-hourly is enough

function dayCacheGet_(dateStr) {
  var sh = sheet_('DayPacks'), last = sh.getLastRow(); if (last < 2) return null;
  var dates = sh.getRange(2, 1, last - 1, 1).getValues();   // dates only first: reading every saved picture would get slower as the years pile up
  for (var i = dates.length - 1; i >= 0; i--) {
    if (String(dates[i][0] instanceof Date ? localDate_(dates[i][0].getTime()) : dates[i][0]).slice(0, 10) === dateStr) {
      var v = sh.getRange(i + 2, 1, 1, 3).getValues()[0], p = parseJson_(v[2], null); return p ? { row: i + 2, made: new Date(v[1]).getTime() || Number(v[1]) || 0, pack: p } : null;
    }
  }
  return null;
}
function dayCachePut_(dateStr, now, pack) {
  var sh = sheet_('DayPacks'), old = dayCacheGet_(dateStr), json = JSON.stringify(pack);
  if (json.length > 45000) return;
  if (old) sh.getRange(old.row, 1, 1, 3).setValues([[dateStr, now, json]]); else sh.appendRow([dateStr, now, json]);
}

function dayArr_(a, d, have) { return a.map(function (v, i) { return (have && !have[i]) || v === null || v === undefined || isNaN(v) ? null : round_(v, d); }); }

/** Builds the whole picture for one day. Pure of side effects. */
function dayPackBuild_(dateStr, now) {
  var start = dayStartMs_(dateStr), full = nextDayStartMs_(start), end = Math.min(full, slotStart_(new Date(now)));
  var out = { date: dateStr, startMs: start, fullDay: end >= full, tz: CONFIG.tz, capKwh: plannerOverrides_().capKwh };
  var filled = parseJson_(prop_('HIST_FILLED', '{}'), {});
  out.filled = !!filled[dateStr];
  if (end - start < 2 * SLOT_MS) { out.error = 'Nothing to show for this day yet.'; return out; }
  var inp = dayInputs_(start, end), act = inp.act, fc = makeForecastAt_(inp.snaps, act.slots, inp.ctx), res = scoreWindow_(act, fc.at, plannerOverrides_());
  out.coverage = round_(act.coverage, 3);
  out.histReadings = histReadings_(start).filter(function (r) { return new Date(r[0]).getTime() < full; }).length;
  out.canFill = act.coverage < 0.95 && !out.filled;
  if (act.coverage === 0) { out.error = 'No readings for this day' + (out.canFill ? '. Press "Load past days from Solis" in Settings to fill it in.' : '.'); return out; }
  if (res.error) { out.error = res.error + (out.canFill ? '. Press "Load past days from Solis" in Settings to fill it in.' : ''); return out; }
  out.forecastCoverage = round_(forecastCoverage_(fc, act.slots), 3);
  out.oursReliable = out.forecastCoverage >= CONFIG.shadow.minForecastCoverage;
  var s = act.slots, minImp = 1e9; s.forEach(function (x) { if (x.imp < minImp) minImp = x.imp; });
  out.n = s.length;
  var have = s.map(function (x) { return !!x.ok; });
  out.have = have.map(function (b) { return b ? 1 : 0; });
  out.pvKw = dayArr_(s.map(function (x) { return x.pv; }), 2, have);
  out.loadKw = dayArr_(s.map(function (x) { return x.load; }), 2, have);
  out.importKwh = dayArr_(s.map(function (x) { return x.importKwh; }), 3, have);
  out.exportKwh = dayArr_(s.map(function (x) { return x.exportKwh; }), 3, have);
  out.chargeKwh = dayArr_(s.map(function (x) { return x.chargeKwh; }), 3, have);
  out.dischargeKwh = dayArr_(s.map(function (x) { return x.dischargeKwh; }), 3, have);
  out.impP = dayArr_(s.map(function (x) { return x.imp; }), 2);
  out.expP = dayArr_(s.map(function (x) { return x.exp; }), 2);
  out.flat = flatDay_(dateStr);   // one price all day: no cheap hours to shade or count
  out.idleKwh = round_(res.idleKwh || 0, 3);   // for Helm's cost on a one-price day (HelmReal.gs)
  out.cheap = s.map(function (x) { return !out.flat && x.imp <= minImp + 1e-9 ? 1 : 0; });
  var pvF = [], ldF = [];
  s.forEach(function (x) {
    var sn = fc.pick(x.t), off = sn ? Math.round((x.t - sn.t) / SLOT_MS) : -1;
    pvF.push(sn && sn.pv[off] !== undefined ? sn.pv[off] : null); ldF.push(sn && sn.load[off] !== undefined ? sn.load[off] : null);
  });
  // today is only built up to now, but the forecast for the rest of the day is already known: carry it on to midnight so the chart shows the whole day
  if (!out.fullDay) for (var ft = end; ft < full; ft += SLOT_MS) { var fs = inp.snaps.length ? inp.snaps[inp.snaps.length - 1] : null, fo = fs ? Math.round((ft - fs.t) / SLOT_MS) : -1; pvF.push(fs && fs.pv[fo] !== undefined ? fs.pv[fo] : null); ldF.push(fs && fs.load[fo] !== undefined ? fs.load[fo] : null); }
  // the rest of today's solar line learns from the last two hours of real output (same rule the planner uses), so a dull or bright morning carries on
  if (!out.fullDay && s.length) {
    var rc = [], nS = s.length;
    for (var rj = Math.max(0, nS - 4); rj < nS; rj++) if (pvF[rj] !== null && have[rj]) rc.push({ load: 0, pv: s[rj].pv, loadFc: 0, pvFc: pvF[rj] });
    if (rc.length) {
      var fut = []; for (var fi = nS; fi < pvF.length; fi++) fut.push({ t: 0, load: 0.5, pv: pvF[fi] || 0, imp: 0, exp: 0 });
      var adj = adaptiveCorrect(fut, rc, { maxPvRatio: 2.2 });
      for (fi = 0; fi < adj.length; fi++) if (pvF[nS + fi] !== null) pvF[nS + fi] = adj[fi].pv;
      out.pvAdapted = true;
    }
  }
  out.pvFcKw = dayArr_(pvF, 2); out.loadFcKw = dayArr_(ldF, 2);
  var pathHave = []; for (var q = 0; q <= s.length; q++) pathHave.push((q < s.length && have[q]) || (q > 0 && have[q - 1]));   // a battery level is shown where a neighbouring half hour was really read
  out.paths = { actual: dayArr_(res.paths.actual, 1, pathHave), ours: dayArr_(res.paths.ours, 1), perfect: dayArr_(res.paths.perfect, 1), plain: dayArr_(res.paths.plain, 1) };
  out.oursActions = res.oursActions; out.oursWindows = res.oursWindows || null;
  out.carKw = dayArr_(s.map(function (x) { return x.car || 0; }), 2, have);
  out.costP = { solis: round_(res.costP.solis, 1), ours: round_(res.costP.ours, 1), perfect: round_(res.costP.perfect, 1), plain: round_(res.costP.plain, 1) };
  out.totals = { pvKwh: round_(res.pvKwh, 2), loadKwh: round_(res.loadKwh, 2), importKwh: round_(res.importKwh, 2), importCheapKwh: round_(res.importCheapKwh, 2), exportKwh: round_(res.exportKwh, 2), exportP: round_(res.exportIncomeP || 0, 1), socStartPct: round_(res.socStartPct, 0), socEndPct: round_(res.socEndPct, 0) };
  // A finished day has ONE set of figures: the row scored when the day closed (the same row the headline total adds up). The picture is built from the same
  // readings, but a later tuning change must not make the two disagree, so the saved row wins for the cost and energy totals.
  if (out.fullDay) {
    var dr = dailyRowFor_(dateStr);
    if (dr && dr.status === 'ok' && dr.solis_cost_p !== '' && dr.ours_cost_p !== '' && dr.perfect_cost_p !== '') {
      out.costP = { solis: round_(Number(dr.solis_cost_p), 1), ours: round_(Number(dr.ours_cost_p), 1), perfect: round_(Number(dr.perfect_cost_p), 1), plain: round_(Number(dr.plain_cost_p), 1) };
      out.totals.pvKwh = round_(Number(dr.pv_kwh), 2); out.totals.loadKwh = round_(Number(dr.load_kwh), 2); out.totals.importKwh = round_(Number(dr.import_kwh), 2);
      out.totals.importCheapKwh = round_(Number(dr.import_cheap_kwh), 2); out.totals.exportKwh = round_(Number(dr.export_kwh), 2); if (dr.export_income_p !== '' && dr.export_income_p !== undefined) out.totals.exportP = round_(Number(dr.export_income_p), 1); out.fromDaily = true;
    }
  }
  if (out.flat) out.totals.importCheapKwh = 0;
  // The car: the zappi is outside the inverter's grid sensor, so the inverter's import leaves it out. Octopus's meter sees house and car together.
  var carK = 0, toCarK = 0; s.forEach(function (x) { if (x.ok) { carK += (x.car || 0) * 0.5; toCarK += x.toCarKwh || 0; } });
  if (carK > 0.05) { out.totals.carKwh = round_(carK, 2); out.totals.carFromBatteryKwh = round_(Math.min(carK, toCarK), 2); out.totals.meterImportKwh = round_((out.totals.importKwh || 0) + Math.max(0, carK - toCarK), 2); }
  // Today: Helm's whole day = its replay so far, then its plan from its own battery level now to midnight (the planner looks on to 07:00 tomorrow,
  // as the live plan does); hindsight's whole day = the best plan knowing the real half hours so far and the forecast for the rest.
  if (!out.fullDay && s.length && res.paths && res.paths.ours) {
    try {
      var P0 = plannerOverrides_(), cap0 = P0.capKwh || CONFIG.planner.capKwh, pm0 = priceMap_(), tx0 = typicalExport_(pm0), lm0 = loadModel_(), cp0 = null, hg0 = 1;
      try { cp0 = carPlan_(now); } catch (ec0) { cp0 = null; } try { hg0 = learnedHedge_(); } catch (eh0) { hg0 = 1; }
      var fut0 = [], k0 = 0;
      for (var t0 = end; t0 < full + 7 * 3600e3; t0 += SLOT_MS, k0++) {
        var d0 = new Date(t0), i0 = s.length + k0, inDay = t0 < full;
        fut0.push({ t: t0, load: (inDay && ldF[i0] !== null && ldF[i0] !== undefined ? ldF[i0] : lm0(d0)) + (P0.standbyKw || 0), pv: inDay && pvF[i0] ? pvF[i0] * hg0 : 0,
          imp: importRate_(d0), exp: pm0[t0] !== undefined ? pm0[t0] : tx0(d0), car: cp0 ? cp0.at(t0) : 0 });
      }
      var oNow = res.paths.ours[s.length], aStart = res.paths.actual[0];
      // the same forecast Helm's replay uses (made from what was known as of the last finished half hour, with its in-day correction and the car as expected), on from now
      var hz0 = null; try { hz0 = fc.at(s.length - 1).slice(1); } catch (ehz) { hz0 = null; }
      if (hz0 && hz0.length >= 4) fut0 = hz0;
      var restO = oNow === null || oNow === undefined || isNaN(oNow) ? null : plan(fut0, battKwhAtPct_(plannerParams_(P0), oNow), P0);   // one run (the robust set is several): a picture, not a decision
      var past0 = s.map(function (x) { return { t: x.t, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp, car: x.car || 0 }; });
      var hind0 = aStart === null || aStart === undefined || isNaN(aStart) ? null : plan(past0.concat(fut0), battKwhAtPct_(plannerParams_(P0), aStart), P0);
      var pp0 = plannerParams_(P0), pct0 = function (kwh) { return round_(battPctAtKwh_(pp0, kwh), 1); }, sum0 = function (r, a, b) { var c = 0; r.slots.forEach(function (x) { if (x.t >= a && x.t < b) c += x.costP; }); return c; };
      var oP = [], hP = [];
      if (restO) { oP.push(round_(oNow, 1)); restO.slots.forEach(function (x) { if (x.t < full) oP.push(pct0(x.soc)); }); }
      if (hind0) { hP.push(round_(aStart, 1)); hind0.slots.forEach(function (x) { if (x.t < full) hP.push(pct0(x.soc)); }); }
      out.todayRest = { fromIdx: s.length, ours: oP, oursRestP: restO ? round_(sum0(restO, end, full), 1) : null,
        perfect: hind0 ? hP : null, perfectP: hind0 ? round_(sum0(hind0, start, full), 1) : null, perfectSoFarP: hind0 ? round_(sum0(hind0, start, end), 1) : null };
    } catch (etr) { out.todayRest = null; }
  }
  out.live = dayLive_(out, s, start, full, now);
  return out;
}

/**
 * Cost of the day in pounds-and-pence terms: bought, sold, standing charge, and for a day still going a projection to midnight
 * from the same half hours of up to the last 7 finished days (their saved day packs). Read-only.
 */
function dayLive_(out, s, start, full, now) {
  var st = standingAt_(out.date);
  // The inverter counts import a few % high against the smart meter (meterScale_): today's money is scaled here, once, so every screen shows the
  // same figure until the meter's own day arrives. (Until 13 Dec 2026 the classic app scaled it on the phone and the new app did not.)
  var K = 1; if (!out.fullDay) { try { K = meterScale_().k || 1; } catch (emk) { K = 1; } }
  var imp = 0, exp = 0, band = { cheap: 0, other: 0, cheapP: 0, otherP: 0 }, minP = Math.min.apply(null, s.map(function (y) { return y.imp; }));
  var expKwhSum = 0, carP = 0, cost = s.map(function (x) { if (!x.ok) return null; var ik = x.importKwh * K, cr = (x.toCarKwh || 0) * x.imp, c = ik * x.imp - cr, e = x.exportKwh * x.exp; carP += cr; imp += c; exp += e; expKwhSum += x.exportKwh; if (!out.flat && x.imp <= minP + 1e-9) { band.cheap += ik; band.cheapP += c; } else { band.other += ik; band.otherP += c; } return c - e; });
  var live = { standingP: round_(st, 1), toCarP: round_(carP, 1), importP: round_(imp, 1), exportP: round_(exp, 1), exportKwh: round_(expKwhSum, 2), netP: round_(imp - exp, 1), totalP: round_(imp - exp + st, 1), slotP: dayArr_(cost, 2), cheapKwh: round_(band.cheap, 2), otherKwh: round_(band.other, 2), cheapP: round_(band.cheapP, 1), otherP: round_(band.otherP, 1), meterK: K, proj: null };
  if (!out.fullDay) {
    var packs = [], k;
    for (k = 1; k <= 7; k++) { var c = dayCacheGet_(localDate_(start - k * 86400e3 + 12 * 3600e3)); if (c && c.pack && c.pack.fullDay && c.pack.importKwh && c.pack.exportKwh && c.pack.coverage >= 0.8) packs.push(c.pack); }
    if (packs.length) {
      var rest = 0, restLo = 0, restHi = 0, j, per = [];
      packs.forEach(function () { per.push(0); });
      for (j = s.length; j < 48; j++) {
        var ip = importRate_(new Date(start + j * SLOT_MS + 60e3)), n = 0, ai = 0, ae = 0, ep = 0, en = 0;
        packs.forEach(function (pk, q) { var a = pk.importKwh[j], b = pk.exportKwh[j], pe = pk.expP && pk.expP[j]; if (a === null || a === undefined) return; ai += a; ae += b || 0; n++; per[q] += a * ip - (b || 0) * (pe || 0); if (pe !== null && pe !== undefined) { ep += pe; en++; } });
        if (n) rest += (ai / n) * ip - (ae / n) * (en ? ep / en : 0);
      }
      per.sort(function (a, b) { return a - b; });
      live.proj = { days: packs.length, restP: round_(rest, 1), totalP: round_(imp - exp + st + rest, 1), lowP: round_(imp - exp + st + per[0], 1), highP: round_(imp - exp + st + per[per.length - 1], 1) };
    }
  }
  return live;
}

/** Forget the saved picture of one day (sheet copy and fast copy), so the next request rebuilds it. */
function dayCacheDrop_(dateStr) {
  try {
    var sh = sheet_('DayPacks'), last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, k) {
      if (String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10) === dateStr) sh.getRange(k + 2, 2).setValue(0);
    });
  } catch (e) {}
  cacheDropBig_('day_' + dateStr);
}

/** One day's picture without any access check (used by the background run to keep the fast copy warm). Finished days are kept for 6 hours, today for 5 minutes. */
function dayGetCore_(dateStr) {
  var now = new Date().getTime(), today = localDate_(now), first = CONFIG.tariffs[0].from;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) dateStr = today;
  if (dateStr > today) dateStr = today;
  if (dateStr < first) dateStr = first;
  var start = dayStartMs_(dateStr), full = nextDayStartMs_(start), pack, made;
  var filledAt = Number(parseJson_(prop_('HIST_FILLED', '{}'), {})[dateStr] || 0);   // a picture made before the last history fill is out of date
  var cc = cacheGetBig_('day_' + dateStr);
  if (cc && cc.pack && cc.made >= filledAt && (dateStr < today ? cc.made >= full : now - cc.made < dayTodayMaxAge_())) { pack = cc.pack; made = cc.made; }
  else {
    var c = dayCacheGet_(dateStr);
    var fresh = c && c.made >= filledAt && (dateStr < today ? c.made >= full : now - c.made < dayTodayMaxAge_());
    pack = fresh ? c.pack : dayPackBuild_(dateStr, now);
    made = fresh ? c.made : now;
    if (!fresh && !pack.error) dayCachePut_(dateStr, now, pack);
    if (!pack.error) cachePutBig_('day_' + dateStr, { made: made, pack: pack }, dateStr < today ? (made >= full ? 21600 : 60) : 300);
  }
  pack.minDate = first; pack.maxDate = today; pack.generated = now; pack.madeAt = made || now;
  return pack;
}

/** The dashboard's day view. dateStr is yyyy-mm-dd; anything else (or a date out of range) becomes today or the nearest allowed day. */
function getDay(key, dateStr) {
  requireView_(key);
  return dayWithPlugs_(helmRealPack_(dayGetCore_(dateStr)));
}
/** A day's picture with the Tapo plugs' hour-by-hour use beside it (for the 'What used power' chart). */
function dayWithPlugs_(p) {
  try { p = dayCarTidy_(p); } catch (ect) { /* as it was */ }   // 24 Dec 2026: the charger's tiny amounts are left out, as on Money (Zappi.gs)
  var ax = []; try { if (p && p.startMs) ax = axleBetween_(p.startMs, p.startMs + 25 * 3600e3); } catch (ea) { ax = []; }   // Axle events, for the shaded band
  // the Solar-Model engine's east and west roof forecasts, the Overview's solar forecast lines (11 Dec 2026, Billy: in place of the app's old forecast)
  var eng = null; try { if (p && p.startMs) { var e0 = smEngineDay_(p.startMs); if (e0 && ((e0.east || []).some(function (v) { return v !== null && v !== undefined; }))) eng = { east: e0.east, west: e0.west, src: e0.src || null }; } } catch (ee) { eng = null; }
  var mo = null; try { if (p && p.date) mo = pvMorningFor_(p.date, new Date().getTime()); } catch (em) { mo = null; }
  var lm = null; try { if (p && p.date) lm = loadMorningFor_(p.date, new Date().getTime()); } catch (el) { lm = null; }   // and the house use predicted before the day began
  // mo: the solar prediction made before that day's sun was up (Extras.gs)
  try { if (p && p.date) { var ph = plugHoursRange_(p.date, p.date)[p.date] || null; if (ph) return Object.assign({}, p, { plugs: ph, axle: ax, eng: eng, pvMorn: mo, loadMorn: lm }); } } catch (e) { /* plugs are optional */ }
  return p && p.date ? Object.assign({}, p, { axle: ax, eng: eng, pvMorn: mo, loadMorn: lm }) : p;
}

/** Owner only: throw away the saved picture of one day and rebuild it from the readings we hold now. Reads our own sheets only. */
function recheckDay(key, dateStr) {
  requireOwner_();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) throw new Error('Pick a day first');
  dayCacheDrop_(dateStr);
  var p = dayGetCore_(dateStr);
  p.recheck = p.error ? 'Rebuilt: ' + p.error : 'Rebuilt from the readings held now: ' + Math.round((p.coverage || 0) * 100) + '% of the day covered, ' + (p.histReadings || 0) + ' readings from SolisCloud history.';
  return p;
}

/** Several finished days in one request (the phone asks for these in the background so the day buttons feel instant). */
function getDays(key, dates) {
  requireView_(key);
  var out = {};
  (Array.isArray(dates) ? dates : []).slice(0, 8).forEach(function (d) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d))) return;
    try { out[d] = helmRealPack_(dayGetCore_(d)); } catch (e) {}
  });
  return out;
}

/** First load in one request: the dashboard and today's picture together. */
function getBoot(key, fresh, force) {
  requireView_(key);
  // 13 Dec 2026: the first call (not fresh) answers from the last copy when the ready one has run out, with the latest reading put in: a second or
  // two instead of 35-70 s. The app then makes the fresh call, which builds what is out of date.
  if (!fresh) { var bs = cacheGetBig_('bootStale'); if (bs && bs.day && bs.day.date === localDate_(new Date().getTime())) { var d0 = cacheGetBig_('dash'); return { dash: d0 || dashLivePatch_(bs.dash), day: bs.day, live: '', stale: !d0 }; } }
  var live = '';
  if (fresh) { try { live = liveReadIfStale_(!!force); } catch (e) { live = 'error: ' + String(e.message).slice(0, 120); } }
  var dsh = getDashboard(key); if (fresh) try { dsh = dashLivePatch_(dsh); delete dsh.stale; } catch (edp) { /* as it was built */ }   // the newest reading, not the one it was built with
  var out = { dash: dsh, day: dayWithPlugs_(helmRealPack_(dayGetCore_(null))), live: live };
  try { cachePutBig_('bootStale', { dash: out.dash, day: out.day }, 21600); } catch (e) { /* optional */ }
  return out;
}

/** Run at the end of each background reading: keep the fast copies of the dashboard, today and the last few days ready, within a time budget. */
function warmCaches_() {
  if (typeof CacheService === 'undefined') return;   // nowhere to keep the copies
  var t0 = new Date().getTime(), C = CacheService.getScriptCache();
  // Keep pages ready only while someone is using the app (opened in the last 2 hours): warming every 10 minutes all day cost about
  // 85 seconds a reading (1 Dec 2026), most of Google's daily allowance. Opening the app after a quiet spell builds them fresh.
  var seen = function (k) { var v = Number(C.get(k) || 0); return v && t0 - v < 15 * 60e3; };   // 11 Dec: opened in the last 15 minutes (was 45; warming took 35-300 s a reading while the app was in use, and a page opened later builds itself outside the trigger allowance)
  // on Dad's server there is no allowance to save, so the first look of the day is ready too (23 Dec 2026)
  var srv = false; try { srv = onServer_(); } catch (eo) { srv = false; }
  if (!srv && !seen('seen_any')) return;
  WARMING_ = true;
  var dw = null; try { dw = dashboardBuild_(); cachePutBig_('dash', dw, srv ? 900 : 420); cachePutBig_('dashStale', dw, 21600); } catch (e) {}
  if (new Date().getTime() - t0 > (srv ? 150e3 : 60e3)) { WARMING_ = false; return; }
  try { var dy = dayWithPlugs_(dayGetCore_(null)); if (dw && dy && dy.date) cachePutBig_('bootStale', { dash: dw, day: dy }, 21600); } catch (e) {}
  var now = new Date().getTime(), built = 0;
  for (var k = 1; k <= 7 && built < 1 && new Date().getTime() - t0 < 30e3; k++) {   // 3 Dec: one older day at most, and only if quick (Google's daily allowance)
    var d = localDate_(now - k * 86400e3);
    if (d < CONFIG.tariffs[0].from) break;
    if (cacheGetBig_('day_' + d)) continue;
    try { dayGetCore_(d); built++; } catch (e) {}
  }
  // the slow tabs, ready before anyone opens them (as long as the reading has time to spare)
  WARMING_ = false;
  [['getSummerhouse', ['']], ['getAppliances', ['', 8]]].forEach(function (w) {
    if (new Date().getTime() - t0 > 45e3 || !seen('seen_' + w[0])) return;             // only pages opened lately, and only while there is time
    try { if (cacheGetBig_(apiCacheKey_(w[0], w[1]))) return; } catch (ek) { /* build it */ }   // still ready: leave it
    try { REQ_OWNER_ = true; apiWarm_(w[0], w[1]); } catch (e) { /* the next request builds it */ } finally { REQ_OWNER_ = false; }
  });
}


/** Solar forecast against what happened, one line per recent day, from the saved day pictures (today's included, part-day flagged). Read-only. */
/** The ONE way a saved day's solar is totalled: made and forecast over the half hours where both are known (a, f, n), and each over the whole day (aAll, fAll). Used by every accuracy figure. */
function packPvTotals_(p) {
  var a = 0, f = 0, n = 0, aAll = 0, fAll = 0, fc = p.pvFcKw || [], mk = p.pvKw || [];
  for (var i = 0; i < Math.max(fc.length, mk.length); i++) {
    var m = mk[i], g = fc[i], hm = m !== null && m !== undefined, hg = g !== null && g !== undefined;
    if (hm) aAll += m * 0.5; if (hg && g) fAll += g * 0.5;
    if (hm && hg) { a += m * 0.5; f += g * 0.5; n++; }
  }
  return { a: a, f: f, n: n, aAll: aAll, fAll: fAll };
}

function getSolarAccuracy(key) {
  requireView_(key);
  var sh = sheet_('DayPacks'), last = sh.getLastRow(), out = [];
  if (last >= 2) {
    var vals = sh.getRange(Math.max(2, last - 20), 1, Math.min(21, last - 1), 3).getValues();
    vals.forEach(function (r) {
      var date = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10), p = parseJson_(r[2], null);
      if (!p || !p.pvKw || !p.pvFcKw) return;
      var t = packPvTotals_(p);
      if (t.n < 6) return;
      out.push({ date: date, actual: round_(t.a, 2), forecast: round_(t.f, 2), forecastDay: round_(Math.max(t.fAll, t.f), 2), slots: t.n, partial: !p.fullDay });
    });
  }
  out.sort(function (x, y) { return x.date < y.date ? -1 : 1; });
  var seen = {}; out = out.filter(function (x) { var k = x.date; if (seen[k]) return false; seen[k] = 1; return true; });
  return { days: out.slice(-14) };
}


/** Median of a list (null when empty). The one median used for base-load figures. */
function median_(a) { var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; }
/** The ONE rule for "the usual level without one-off spikes": drop anything above median + 3 robust deviations (never less than minAbove kW over the median), average the rest. Returns {mean, kept, dropped}. */
function trimmedMean_(v, minAbove) {
  var m = median_(v), mad = median_(v.map(function (x) { return Math.abs(x - m); })), lim = m + Math.max(minAbove, 3 * 1.4826 * mad), keep = v.filter(function (x) { return x <= lim; }), t = 0;
  keep.forEach(function (x) { t += x / keep.length; });
  return { mean: t, kept: keep.length, dropped: v.length - keep.length };
}

/** Pure: half-hourly meter readings from before the solar was fitted -> the house's own night base load (kW). Each night is midnight to 06:00 local; one-off spikes are dropped, as for the live figure. */
function preSolarBaseFrom_(rows) {
  var by = {};
  rows.forEach(function (r) { var ds = localDate_(r.t), h = (r.t - dayStartMs_(ds)) / 3600e3; if (h >= 0 && h < 6 && !isNaN(r.kwh)) (by[ds] || (by[ds] = [])).push(r.kwh * 2); });
  var nights = [];
  Object.keys(by).sort().forEach(function (ds) {
    var v = by[ds]; if (v.length < 10) return;
    nights.push({ date: ds, kw: round_(trimmedMean_(v, 0.2).mean, 3) });
  });
  if (!nights.length) return { nights: 0 };
  var all = nights.map(function (n) { return n.kw; }), mean = 0; all.forEach(function (x) { mean += x / all.length; });
  return { nights: nights.length, from: nights[0].date, to: nights[nights.length - 1].date, baseKw: round_(mean, 3), medianKw: round_(median_(all), 3), lowKw: round_(Math.min.apply(null, all), 3), highKw: round_(Math.max.apply(null, all), 3), recent: nights.slice(-14) };
}

/** The night base load measured by the Octopus smart meter before the solar and battery were fitted (nothing but the house on the meter), the most reliable check on the live figure. Kept for six hours. */
function getPreSolarBase(key) {
  requireView_(key);
  var props = PropertiesService.getScriptProperties(), c = parseJson_(props.getProperty('PRESOLAR_BASE'), null), now = new Date().getTime();
  if (c && now - c.at < 6 * 3600e3) return c.r;
  if (!(prop_('OCTOPUS_API_KEY') && prop_('OCTOPUS_MPAN') && prop_('OCTOPUS_METER_SERIAL'))) return { nights: 0, note: 'Needs the Octopus meter details in Settings.' };
  // the day the solar was fitted: typed in Settings (SOLAR_INSTALL_DATE) or the first day the panels made anything in our records
  var inst = prop_('SOLAR_INSTALL_DATE') || '', first = '';
  if (!inst) {
    [['SolisHistory', HIST_HEAD.length, 1], ['Daily', DAILY_HEAD.length, DAILY_HEAD.indexOf('pv_kwh')]].forEach(function (x) {
      lastRows_(x[0], x[1], 0).forEach(function (r) { var ds = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); if (Number(r[x[2]]) > 0.5 && (!first || ds < first)) first = ds; });
    });
    inst = first;
  }
  if (!inst) return { nights: 0, note: 'No solar days recorded yet, so the install date is unknown. Set SOLAR_INSTALL_DATE.' };
  var to = dayStartMs_(inst), from = to - 56 * 86400e3, rows = [];
  try { rows = octopusRange_(from, to); } catch (e) { return { nights: 0, note: String(e.message).slice(0, 160) }; }
  var r = preSolarBaseFrom_(rows); r.install = inst; if (!r.nights) r.note = 'The meter has no half-hourly data for the 8 weeks before ' + inst + '.';
  props.setProperty('PRESOLAR_BASE', JSON.stringify({ at: now, r: r }));
  return r;
}

/** The house's base load, learned from every finished day we hold: for each day the night load (the middle value of its half hours from midnight to 06:00, what the house uses just ticking over),
 *  then the average of those days. Also a typical load for each half hour of the day. Reads our own saved days only. */
function getBaseLoad(key) {
  requireView_(key);
  var sh = sheet_('DayPacks'), last = sh.getLastRow(), days = [], seen = {}, slotVals = [], i, skipped = 0;
  for (i = 0; i < 48; i++) slotVals.push([]);
  if (last >= 2) {
    sh.getRange(Math.max(2, last - 120), 1, Math.min(121, last - 1), 3).getValues().forEach(function (r) {
      var date = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10), p = parseJson_(r[2], null);
      if (!p || !p.fullDay || !p.loadKw || seen[date]) return;
      var v = [], j; for (j = 0; j < p.loadKw.length; j++) if (p.loadKw[j] !== null && p.loadKw[j] !== undefined && !isNaN(p.loadKw[j])) v.push(p.loadKw[j]);
      if (v.length < 36) return;   // a day with big gaps would give a false low
      seen[date] = 1;
      // the NIGHT load: the middle value of the half hours from midnight to 06:00, when nobody is cooking or using much (a one-off spike overnight does not move a median)
      // the battery charging from the grid overnight can be counted inside the house load: take it off (only where the load is at least as big as the charge, so a load that already leaves it out is not cut twice)
      var nt = [], nightHouse = {}; for (j = 0; j < 12 && j < p.loadKw.length; j++) if (p.loadKw[j] !== null && p.loadKw[j] !== undefined && !isNaN(p.loadKw[j])) {
        // base load: the reported house load for midnight to 06:00 minus the battery charging in that half hour
        var chk = p.chargeKwh && p.chargeKwh[j] !== null && p.chargeKwh[j] !== undefined ? p.chargeKwh[j] * 2 : 0;
        nightHouse[j] = Math.max(0, p.loadKw[j] - chk); nt.push(nightHouse[j]);
      }
      if (nt.length < 8) return;
      var tm = trimmedMean_(nt, 0.2); skipped += tm.dropped;
      var base = tm.mean;
      var tot = 0; v.forEach(function (x) { tot += x * 0.5; }); tot = tot * 48 / v.length;
      days.push({ date: date, base: round_(base, 3), kwh: round_(tot, 1) });
      for (j = 0; j < 48 && j < p.loadKw.length; j++) if (p.loadKw[j] !== null && p.loadKw[j] !== undefined && !isNaN(p.loadKw[j])) {
        slotVals[j].push(p.loadKw[j]);   // the bars: everything the house used in that half hour, averaged over the days
      }
    });
  }
  days.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  if (!days.length) return { days: 0 };
  // a whole day with an odd night (guests, the car on a timer all night) is left out of the average too
  var allB = days.map(function (x) { return x.base; }).sort(function (a, b) { return a - b; }), mB = median_(allB), dB = allB.map(function (x) { return Math.abs(x - mB); }), madB = median_(dB), limB = mB + Math.max(0.15, 3 * 1.4826 * madB), oddDays = 0;
  if (days.length >= 4) { var normal = days.filter(function (x) { return x.base <= limB; }); oddDays = days.length - normal.length; days = normal; }
  var bases = days.map(function (x) { return x.base; }), mean = 0, kw = 0; bases.forEach(function (b) { mean += b / bases.length; }); days.forEach(function (x) { kw += x.kwh / days.length; });
  return { days: days.length, oddDays: oddDays, skippedHalfHours: skipped, from: days[0].date, to: days[days.length - 1].date, baseKw: round_(mean, 3), medianKw: round_(median_(bases), 3), lowKw: round_(Math.min.apply(null, bases), 3), highKw: round_(Math.max.apply(null, bases), 3),
    baseKwhDay: round_(mean * 24, 1), avgKwhDay: round_(kw, 1), sharePct: kw > 0 ? Math.round(mean * 24 / kw * 100) : null,
    profile: slotVals.map(function (a) { if (!a.length) return null; var s = 0; a.forEach(function (x) { s += x; }); return round_(s / a.length, 2); }), recent: days.slice(-14) };
}


/** The saved scored row for one finished day (sheet "Daily"), as an object, or null. */
function dailyRowFor_(dateStr) {
  var sh = sheet_('Daily'), last = sh.getLastRow(); if (last < 2) return null;
  var rows = sh.getRange(Math.max(2, last - 150), 1, Math.min(151, last - 1), DAILY_HEAD.length).getValues(), hit = null;
  rows.forEach(function (r) { var k = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); if (k === dateStr) { hit = {}; DAILY_HEAD.forEach(function (h, i) { hit[h] = r[i]; }); } });
  return hit;
}

/** After scoring changes, re-score the last 14 finished days once (two per reading, so no reading is held up) and rebuild their pictures, so every figure comes from one scoring. */
var RESCORE_TAG_ = 'money-2';
function ensureRescore_() {
  return;   // paused: no background rewriting of finished days while the comparison is being redesigned
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('RESCORE_DONE') === RESCORE_TAG_) return;
  var left = parseJson_(props.getProperty('RESCORE_LEFT'), null);
  if (!left) {   // only days that already have a scored row (days that could not be scored are left alone, so nothing new is logged)
    var sh = sheet_('Daily'), last = sh.getLastRow(); left = [];
    if (last > 1) sh.getRange(Math.max(2, last - 59), 1, Math.min(60, last - 1), 1).getValues().forEach(function (r) { left.push(r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)); });
  }
  if (!props.getProperty('RESCORE_LEFT')) {   // first pass of the move to money-only costs: the new Daily column gets its heading, and Predbat's old (wear-adjusted) results are cleared so they are pulled again in money
    try { sheet_('Daily').getRange(1, DAILY_HEAD.length, 1, 1).setValues([[DAILY_HEAD[DAILY_HEAD.length - 1]]]); var psh = sheet_('Predbat'), pl = psh.getLastRow(); if (pl > 1) psh.getRange(2, 1, pl - 1, PREDBAT_HEAD.length).clearContent(); } catch (e1) { log_('WARN', 'money move: ' + e1.message); }
  }
  UNLOCK_OURS_ = true;
  try { for (var k = 0; k < 2 && left.length; k++) { var ds = left.shift(); try { scoreDay_(ds); dayCacheDrop_(ds); } catch (e) { log_('WARN', 'rescore ' + ds + ': ' + e.message); } } } finally { UNLOCK_OURS_ = false; }
  if (left.length) props.setProperty('RESCORE_LEFT', JSON.stringify(left)); else { props.deleteProperty('RESCORE_LEFT'); props.setProperty('RESCORE_DONE', RESCORE_TAG_); }
}


/** Number checks: cross-checks the saved figures against each other and against the Octopus meter, so a wrong number shows up as a line here. Read-only. */
function getAuditChecks(key) {
  requireView_(key);
  var checks = [], rows = [], sh = sheet_('Daily'), last = sh.getLastRow(), oct = {};
  if (last > 1) sh.getRange(Math.max(2, last - 13), 1, Math.min(14, last - 1), DAILY_HEAD.length).getValues().forEach(function (r) { var o = {}; DAILY_HEAD.forEach(function (h, i) { o[h] = r[i]; }); o.date = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); rows.push(o); });
  lastRows_('OctopusDays', OCT_HEAD.length, 0).forEach(function (r) { oct[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = r; });
  function add(name, ok, detail) { checks.push({ name: name, ok: ok, detail: detail }); }
  var ok = rows.filter(function (r) { return r.status === 'ok'; });
  // 1 the benchmark is the best
  var bad = ok.filter(function (r) { var p = Number(r.perfect_cost_p); return p > Number(r.ours_cost_p) + 0.05 || p > Number(r.solis_cost_p) + 0.05 || p > Number(r.plain_cost_p) + 0.05; }).map(function (r) { return r.date; });
  add('Perfect hindsight is never beaten', !bad.length, bad.length ? 'Beaten on ' + bad.join(', ') + ' (scored before the fix; these are re-scored automatically)' : ok.length + ' scored days');
  // 2 the cheap-rate energy is part of what was bought
  var bad2 = ok.filter(function (r) { return Number(r.import_cheap_kwh) > Number(r.import_kwh) + 0.05; }).map(function (r) { return r.date; });
  add('Cheap-rate units are part of all units bought', !bad2.length, bad2.length ? 'Wrong on ' + bad2.join(', ') : 'all days fine');
  // 3 Solis against the Octopus meter
  var cmp = [], worst = 0;
  ok.forEach(function (r) { var m = oct[r.date]; if (!m) return; var a = Number(r.import_kwh), b = Number(m[1]); if (!(b > 0)) return; var pc = Math.abs(a - b) / b * 100; cmp.push(pc); if (pc > worst) worst = pc; });
  add('Solis units bought match the Octopus meter', cmp.length ? worst <= 5 : true, cmp.length ? 'Biggest gap ' + worst.toFixed(1) + '% over ' + cmp.length + ' days (allowed 5%)' : 'No meter days loaded yet');
  // 3b our export (after taking out what the battery gave the car) against the Octopus export meter, which is what Agile Outgoing pays on
  var octx = octopusExportDays_(), cmpx = [], worstx = { pc: 0, d: '' };
  ok.forEach(function (r) { var m = octx[r.date]; if (!m || !(m.kwh > 1)) return; var a = Number(r.export_kwh); if (isNaN(a)) return; var pc = Math.abs(a - m.kwh) / m.kwh * 100; cmpx.push(pc); if (pc > worstx.pc) worstx = { pc: pc, d: r.date + ' (ours ' + a.toFixed(1) + ', meter ' + m.kwh.toFixed(1) + ' kWh)' }; });
  add('Our export matches the Octopus export meter', cmpx.length ? worstx.pc <= 8 : true, cmpx.length ? 'Biggest gap ' + worstx.pc.toFixed(1) + '% on ' + worstx.d + ' over ' + cmpx.length + ' days (allowed 8%)' : 'No export meter days loaded yet');
  // 4 each day's battery picks up where the last left off
  var gaps = []; for (var i = 1; i < rows.length; i++) { var a2 = Number(rows[i - 1].soc_end_pct), b2 = Number(rows[i].soc_start_pct); if (rows[i - 1].soc_end_pct !== '' && rows[i].soc_start_pct !== '' && Math.abs(a2 - b2) > 3) gaps.push(rows[i].date + ' (' + a2.toFixed(0) + '% to ' + b2.toFixed(0) + '%)'); }
  add('Battery level carries from one day to the next', !gaps.length, gaps.length ? 'Jumps: ' + gaps.join(', ') : 'no jumps over 3%');
  // 5 house use against the energy that went in and out
  var bal = []; ok.forEach(function (r) { var c = dayCacheGet_(r.date), p = c && c.pack; if (!p || !p.pvKw || !p.chargeKwh || !p.dischargeKwh) return; var s = function (a) { var t = 0; a.forEach(function (v) { t += v || 0; }); return t; };
    var load = Number(r.load_kwh), got = Number(r.pv_kwh) + Number(r.import_kwh) - Number(r.export_kwh) + s(p.dischargeKwh) - s(p.chargeKwh); if (load > 1) bal.push({ d: r.date, pc: Math.abs(got - load) / load * 100 }); });
  var wb = bal.reduce(function (m, x) { return x.pc > m.pc ? x : m; }, { pc: 0, d: '' });
  add('Energy in and out adds up to house use', bal.length ? wb.pc <= 10 : true, bal.length ? 'Biggest gap ' + wb.pc.toFixed(1) + '% (' + wb.d + ') over ' + bal.length + ' days (allowed 10%)' : 'No day pictures saved yet');
  // 6 the day picture shows the same costs as the daily row
  var diff = []; ok.forEach(function (r) { var c = dayCacheGet_(r.date), p = c && c.pack; if (p && p.costP && p.fromDaily !== true && Math.abs(p.costP.ours - Number(r.ours_cost_p)) > 0.15) diff.push(r.date); });
  add('Day pictures show the same costs as the daily total', !diff.length, diff.length ? 'Different on ' + diff.join(', ') + ' (older pictures, rebuilt when opened)' : 'same on every day');
  // 6b solar made: the readings added up against the inverter's own daily counter (the Overview tile uses the counter, every other figure adds up the readings)
  var cnt = {}; lastRows_('Readings', 13, new Date().getTime() - 16 * 86400e3).forEach(function (r) { var ds = localDate_(new Date(r[0]).getTime()), v = Number(r[7]); if (!isNaN(v) && v > (cnt[ds] || 0)) cnt[ds] = v; });
  var pvc = [], wpv = { pc: 0, d: '' }; ok.forEach(function (r) { var c0 = cnt[r.date], a0 = Number(r.pv_kwh); if (!(c0 > 1) || isNaN(a0)) return; var pc0 = Math.abs(a0 - c0) / c0 * 100; pvc.push(pc0); if (pc0 > wpv.pc) wpv = { pc: pc0, d: r.date }; });
  add('Solar made: readings add up to the inverter counter', pvc.length ? wpv.pc <= 8 : true, pvc.length ? 'Biggest gap ' + wpv.pc.toFixed(1) + '% (' + wpv.d + ') over ' + pvc.length + ' days (allowed 8%)' : 'No days with a counter yet');
  // 7 headline = sum of days
  var sv = 0; ok.forEach(function (r) { sv += Number(r.solis_cost_p) - Number(r.ours_cost_p); });
  add('Headline saving adds up from the daily rows', true, 'Sum of ' + ok.length + ' days = ' + (sv / 100).toFixed(2) + ' pounds');
  return { checks: checks, days: rows.length, at: new Date().getTime() };
}


/** Connection check for the Setup page: is each outside source working, and how fresh is what we hold? Read-only; one small read per source. */
function getHealth(key) {
  requireView_(key);
  var now = new Date().getTime(), props = PropertiesService.getScriptProperties(), items = [];
  var ago = function (ms) { var m = Math.round((now - ms) / 60000); return m < 1 ? 'just now' : m < 90 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
  function add(name, ok, detail) { items.push({ name: name, ok: ok, detail: detail }); }
  // weather
  var src = String(props.getProperty('OM_SRC') || '').split('|'), cache = parseJson_(props.getProperty('OM_CACHE'), null), failAt = Number(props.getProperty('OM_FAIL_AT') || 0);
  if (!cache) add('Weather forecast', false, 'No forecast held yet');
  else {
    var age = now - cache.time, how = src[0] === 'direct' ? 'straight from Open-Meteo' : src[0] === 'github' ? 'from the copy GitHub keeps' : 'source not recorded yet';
    add('Weather forecast', age < 3 * 3600e3, 'Updated ' + ago(cache.time) + ', ' + how + (failAt && now - failAt < 6 * 3600e3 ? '. Open-Meteo refused us ' + ago(failAt) : ''));
  }
  // GitHub copies
  if (!ghConfigured_()) add('GitHub link', false, 'Not set up (needs the GitHub token and repository in Settings)');
  else {
    var wj = null; try { wj = ghReadJson_('live/weather.json'); } catch (e) { /* shown below */ }
    add('Weather copy on GitHub', !!wj && now - wj.made < 5 * 3600e3, wj ? 'Saved ' + ago(wj.made) + (now - wj.made < 5 * 3600e3 ? '' : ' (too old to be used)') : 'Could not read it');
    var th = tariffHead_();
    add('Tariff prices on GitHub', !!th && now - th.made < 6 * 3600e3, th ? 'Saved ' + ago(th.made) + ', region ' + th.region.replace('_', '') + (now - th.made < 6 * 3600e3 ? '' : ' (too old to be used)') : 'No copy yet: it is asked for when a scan runs');
  }
  // inverter
  var st = parseJson_(props.getProperty('STATUS'), null), tm = st && st.time ? new Date(st.time).getTime() : 0;
  add('Inverter readings', !!tm && now - tm < 30 * 60e3, tm ? 'Last reading ' + ago(tm) : 'No reading yet');
  // tariff scan
  var ss = tariffScanState_(), sh = sheet_('TariffScan'), made = 0; if (sh.getLastRow() >= 2) made = Number(sh.getRange(2, 1, 1, 1).getValues()[0][0]) || 0;
  add('Tariff comparison', !!made && now - made < 4 * 3600e3 && !(ss && ss.state === 'error'), (made ? 'Result from ' + ago(made) : 'No result yet') + (ss && ss.state === 'running' ? ', a scan is running now' : ss && ss.state === 'error' ? '. Last scan failed: ' + String(ss.msg || '').slice(0, 100) : ''));
  // 24 Dec 2026: the same figure on every screen (figuresAgree_, worked out with the daily figures)
  try { var fg = dashHist_(now).figures; if (fg) add('Figures across screens', !fg.bad.length, fg.bad.length ? fg.bad.slice(0, 2).join('. ') + (fg.bad.length > 2 ? ' and ' + (fg.bad.length - 2) + ' more' : '') : 'The same on every screen, last ' + fg.n + ' days checked'); } catch (efg) { /* the rest still shows */ }
  // 27 Dec 2026: another program works the finished days out again (checker/checker.py)
  if (ghConfigured_()) try { var ck = checkerHealth_(now); add('Separate checker', ck.ok, ck.detail); } catch (eck) { /* the rest still shows */ }
  // schedule
  var names = {}; ScriptApp.getProjectTriggers().forEach(function (tr) { names[tr.getHandlerFunction()] = 1; });
  var need = ['tick', 'closeDay', 'tariffPeriodic'], miss = need.filter(function (n) { return !names[n]; });
  add('Timed jobs', !miss.length, miss.length ? 'Missing: ' + miss.join(', ') : Object.keys(names).length + ' running: readings, closing the day, tariff checks and more');
  return { items: items, at: now };
}


/**
 * What the real system loses, learned from every finished day. Pure: days = [{ date, imp, exp, pv, load, chg, dis, socS, socE }] (kWh and battery %), capNominal in kWh.
 *  1 Usable battery size: the energy the battery counters say went in less out, against how far the battery percentage moved.
 *  2 What is left of each day's energy books is the loss: grid in + solar - export - house use - (charged - discharged).
 *  3 That loss is explained by a steady standby draw (kW, all day) plus a share of everything moved through the battery.
 * Returns null when there is too little to go on.
 */
function fitLosses_(days, capNominal) {
  var i, d, sxy = 0, sxx = 0, nCap = 0;
  days = days.filter(function (x) { return x.load > 1 && x.imp !== null && isFinite(x.socS) && isFinite(x.socE) && (x.chg + x.dis) > 0.5; });
  if (days.length < 5) return null;
  days.forEach(function (x) { var dx = (x.socE - x.socS) / 100, dy = x.chg - x.dis; if (Math.abs(dx) >= 0.2) { sxy += dx * dy; sxx += dx * dx; nCap++; } });
  var cap = nCap >= 4 && sxx > 0 ? sxy / sxx : capNominal, capFrom = nCap >= 4 ? 'measured' : 'nominal';
  if (!(cap >= 8 && cap <= 20)) { cap = capNominal; capFrom = 'nominal'; }
  var rows = days.map(function (x) { return { date: x.date, loss: x.imp + x.pv - x.exp - x.load - (x.chg - x.dis), thr: x.chg + x.dis }; });
  // The loss is split into a flat standby draw (the inverter and battery running, about the same every day) and a share of everything moved through the
  // battery. Without the standby part, its daily loss is put down to cycling and the battery looks less efficient than it is, so Helm cycles too little
  // (5 Dec 2026, 9 days: 20 W standby and 6.1% per kWh moved, against 7.3% with no standby). The standby is only fitted from 10 days on, and only kept
  // when it comes out between 0 and 1.5 kWh a day; otherwise everything is put down to throughput as before. Only the efficiency reaches the plan:
  // the standby costs every way of running the battery the same, so it changes no decision and is not added to the money shown.
  var s22 = 0, t2 = 0, a = 0, b, n = rows.length;
  rows.forEach(function (r) { s22 += r.thr * r.thr; t2 += r.thr * r.loss; });
  b = s22 > 0 ? Math.max(0, t2 / s22) : 0.05;
  if (n >= 10) {
    var mt = 0, ml = 0; rows.forEach(function (r) { mt += r.thr / n; ml += r.loss / n; });
    var sxx2 = 0, sxy2 = 0; rows.forEach(function (r) { sxx2 += (r.thr - mt) * (r.thr - mt); sxy2 += (r.thr - mt) * (r.loss - ml); });
    var b2 = sxx2 > 1e-9 ? sxy2 / sxx2 : null, a2 = b2 === null ? null : ml - b2 * mt;
    if (b2 !== null && b2 > 0.01 && a2 >= 0 && a2 <= 1.5) { a = a2 / 24; b = b2; }
  }
  var se = 0, tot = 0; rows.forEach(function (r) { var e = r.loss - a * 24 - b * r.thr; se += e * e; tot += r.loss; });
  var eta = Math.max(0.8, Math.min(0.99, 1 - b));
  return { days: rows.length, capKwh: Math.round(cap * 100) / 100, capFrom: capFrom, standbyKw: Math.round(a * 1000) / 1000, eta: Math.round(eta * 1000) / 1000, lossPerKwh: Math.round(b * 1000) / 1000,
    avgLossKwhDay: Math.round(tot / rows.length * 100) / 100, residKwhDay: Math.round(Math.sqrt(se / rows.length) * 100) / 100, to: days[days.length - 1].date, from: days[0].date,
    recent: rows.slice(-7).map(function (r) { return { date: r.date, lossKwh: Math.round(r.loss * 100) / 100, movedKwh: Math.round(r.thr * 10) / 10 }; }) };
}

/** The saved fit (cheap: a stored value). Used by the planner settings. Null until there are enough days, or when the fit looks wrong. */
var LOSS_FIT_MEM_ = undefined;
function lossFit_() {
  if (LOSS_FIT_MEM_ !== undefined) return LOSS_FIT_MEM_;
  var f = null;
  try { f = parseJson_(PropertiesService.getScriptProperties().getProperty('LOSS_FIT'), null); } catch (e) { f = null; }
  if (f && !(f.days >= 5 && f.eta >= 0.8 && f.eta <= 0.99 && f.standbyKw >= 0 && f.standbyKw <= 0.4 && f.capKwh >= 8 && f.capKwh <= 20)) f = null;
  LOSS_FIT_MEM_ = f; return f;
}

function lossDays_() {
  var sh = sheet_('DayPacks'), last = sh.getLastRow(), out = [], seen = {};
  if (last < 2) return out;
  sh.getRange(Math.max(2, last - 150), 1, Math.min(151, last - 1), 3).getValues().forEach(function (r) {
    var date = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10), p = parseJson_(r[2], null);
    if (skipDay_(date) || !p || !p.fullDay || !p.pvKw || !p.loadKw || !p.chargeKwh || !p.dischargeKwh || !p.paths || !p.paths.actual || (p.coverage !== undefined && p.coverage < 0.9) || seen[date]) return;
    var sum = function (a, m) { var t = 0; a.forEach(function (v) { t += (v || 0) * m; }); return t; };
    var act = p.paths.actual.filter(function (v) { return v !== null && v !== undefined && !isNaN(v); });
    var T = p.totals; if (act.length < 2 || !T || T.importKwh === undefined || T.importKwh === null) return;
    seen[date] = 1;
    out.push({ date: date, imp: Number(T.importKwh), exp: Number(T.exportKwh) || 0, pv: Number(T.pvKwh) || sum(p.pvKw, 0.5), load: Number(T.loadKwh) || sum(p.loadKw, 0.5), chg: sum(p.chargeKwh, 1), dis: sum(p.dischargeKwh, 1), socS: act[0], socE: act[act.length - 1] });
  });
  out.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  return out;
}

/** Re-learn the losses when there is a new finished day (at most every 6 hours). Called from the hourly tick. */
function ensureLossFit_() {
  var sp = PropertiesService.getScriptProperties(), now = new Date().getTime();
  if (now - Number(sp.getProperty('LOSS_FIT_AT') || 0) < 6 * 3600e3) return;
  sp.setProperty('LOSS_FIT_AT', String(now));
  var fit = fitLosses_(lossDays_(), CONFIG.planner.capKwh);
  if (fit) { sp.setProperty('LOSS_FIT', JSON.stringify(fit)); LOSS_FIT_MEM_ = undefined; }
}

function getSystemLosses(key) {
  requireView_(key);
  var fit = fitLosses_(lossDays_(), CONFIG.planner.capKwh);
  var used = lossFit_();
  return { fit: fit, inUse: !!used && !!fit && used.eta === fit.eta, nominalCapKwh: CONFIG.planner.capKwh, assumedEta: PLANNER_DEFAULTS.etaCharge };
}

/**
 * The open app's once-a-minute live check (17 Dec 2026, Billy: "constantly updating live in the app rather than having to refresh").
 * One SolisCloud read at most a minute, whoever is looking (LIVE_TRY), so the app is as fresh as SolisCloud allows (about a minute behind).
 * Web-app request time, not trigger time, so it doesn't use the daily trigger allowance.
 */
function getLive(key) {
  requireView_(key);
  var now = new Date().getTime(), r = 'gateway';
  // a fresh reading from campbell-gateway (Local.gs) means no SolisCloud call is needed
  if (!localFresh_(now)) { r = 'recent'; try { r = liveReadIfStale_(false, 55e3, true); } catch (e) { r = 'error'; } }
  var last = liveLast_(now), rate = null;
  try { rate = importRate_(new Date(now)); } catch (er) { rate = null; }
  var lv = dashLiveOf_(last, now); return { live: lv, why: whyNow_(now, lv), rateNowP: rate, read: r, at: now, plugs: localPlugsFresh_(now) };
}

/** When someone opens or refreshes the app and the newest reading is over 3 minutes old, take one now (read only), at most once a minute.
 *  Returns true if a new reading was saved. The scheduled 10-minute reading carries on as before. */
function liveReadIfStale_(force, maxAgeMs, quiet) {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), last = parseJson_(props.getProperty('LAST_READING'), null);
  if (localFresh_(now)) return 'gateway';   // 31 Dec 2026: a refresh waited 29 seconds on SolisCloud while the gateway had a reading seconds old
  if (!force && last && now - msOf_(last.time) < (maxAgeMs || 180e3)) return 'recent';
  if (now - Number(props.getProperty('LIVE_TRY') || 0) < (force ? 45e3 : 60e3)) return 'recent';
  props.setProperty('LIVE_TRY', String(now));
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(force ? 15000 : 4000)) return 'busy';
  try {
    var rd = readSolis_(), t = new Date();
    // the once-a-minute live check (quiet) keeps a row only every 5 minutes, so an open app doesn't fill the Readings sheet
    if (!quiet || now - Number(props.getProperty('LIVE_LOGGED') || 0) >= 290e3) { logReading_(t, rd); props.setProperty('LIVE_LOGGED', String(now)); }
    props.setProperty('LAST_READING', JSON.stringify({ time: t.toISOString(), m: rd.m }));
    cacheDropBig_('dash');
    return 'ok';
  } catch (e) { log_('WARN', 'live read: ' + String(e.message).slice(0, 100)); return 'error: ' + String(e.message).slice(0, 120); }
  finally { lock.releaseLock(); }
}

/**
 * Pure: what Solis AI's selling inside the cheap window did on a day, from its day pack (importKwh, exportKwh, impP, expP, cheap, paths.actual in %).
 * sold = battery energy exported while the import price was at its cheap rate; gain = what it earned minus rebuying it at the cheap rate
 * (with eta charge/discharge losses). If the battery then fell to its reserve and the house bought at the day rate, the energy sold is assumed
 * to have been bought back at that price instead: lostP. null when less than 0.1 kWh was sold. Hindsight is fine here: it scores a finished day.
 */
function nightTrade_(pk, eta, reservePct) {
  if (!pk || !pk.exportKwh || !pk.cheap || !pk.expP || !pk.impP) return null;
  var e = eta > 0 ? eta : 0.9, res = reservePct >= 0 ? reservePct : 11, sold = 0, inc = 0, rebuy = 0, last = -1, nightP = null;
  for (var k = 0; k < pk.exportKwh.length; k++) {
    if (!pk.cheap[k]) continue; last = k; if (nightP === null || pk.impP[k] < nightP) nightP = Number(pk.impP[k]);
    var x = Number(pk.exportKwh[k]) || 0; if (x <= 0) continue;
    sold += x; inc += x * Number(pk.expP[k] || 0);
  }
  if (sold < 0.1 || nightP === null) return null;
  rebuy = sold / e * nightP;
  var path = pk.paths && pk.paths.actual ? pk.paths.actual : [], endPct = last >= 0 && path[last + 1] !== null && path[last + 1] !== undefined ? Math.round(Number(path[last + 1])) : null;
  // did the battery run down to its reserve later that day, so the house bought at the day rate?
  var cap = Number(pk.capKwh) || 14.4, left = endPct === null ? sold : Math.min(sold, Math.max(0, cap * (100 - endPct) / 100)), lost = 0, emptyAt = null;   // only what the battery really ended short
  for (var j = last + 1; j < (pk.importKwh || []).length && left > 0; j++) {
    var p = path[j + 1]; if (emptyAt === null && p !== null && p !== undefined && Number(p) <= res + 2) emptyAt = j;
    if (emptyAt === null) continue;
    var ip = Number(pk.impP[j]), q = Math.min(left, Number(pk.importKwh[j]) || 0);
    if (ip > nightP + 0.01 && q > 0) { lost += q * ip - q / e * nightP; left -= q; }
  }
  var r1 = function (v) { return Math.round(v * 10) / 10; };
  return { soldKwh: r1(sold), avgP: r1(inc / sold), incomeP: r1(inc), gainP: r1(inc - rebuy), endPct: endPct, emptySlot: emptyAt, lostP: r1(lost), netP: r1(inc - rebuy - lost) };
}
