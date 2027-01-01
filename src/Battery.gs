/**
 * Battery.gs - the battery as it really behaves, learned from minute readings (18 Dec 2026, Billy: "is this as accurate as possible").
 *
 * The battery drain review (project doc, 17 Dec) found that the battery's own gauge, not the weather, sets how far the battery really goes:
 * each 1% of the gauge holds a different amount of energy depending on where it is (the bottom third holds more than the middle), and the
 * amount drifts over weeks. Learning from half-hour totals left Helm about 80 minutes out on when the battery runs empty; learning from minute
 * readings of battery power against the gauge, with a figure for each 1% of the gauge, is what this file does (see the test notes in the
 * project doc "battery drain review" for how close it gets).
 *
 * Sources, best first: the gateway's own minute readings (BattLog sheet, from campbell-gateway over port 502) when they cover most of a day,
 * otherwise SolisCloud's minute records for that day (read once a day by SolisDays.gs, and for older days from archive/solis5 on GitHub).
 * Per day: battery-side kWh and gauge steps in each 10% band, charging and draining separately (BattDays sheet). From the last 21 days:
 *   - curveD / curveC: battery-side kWh per 1% of the gauge, for each 1% (100 figures), draining and charging;
 *   - a, s: battery kWh drained = a x kWh delivered to the house + s x hours (the inverter's conversion and its own running draw);
 *   - c: battery kWh stored per kWh taken from the house side when charging;
 *   - floorPct: where the gauge stops at the bottom (12% on the gauge, though Solis AI's setting is 11%).
 * plannerOverrides_ gives these to the planner (gaugeCurve, floorPct, efficiencies, standbyKw), and every conversion between the gauge and kWh
 * goes through battKwhAtPct_ / battPctAtKwh_ (Planner.gs). Temperature is recorded but not used: no effect was found (re-test after a cold spell).
 */
var BATT_DAYS_HEAD = ['date', 'source', 'json'];
var BATT_LOG_HEAD = ['time', 'soc_pct', 'batt_w', 'batt_v', 'batt_a', 'soh_pct', 'load_w', 'grid_w', 'pv_w', 'inverter_c'];
var BATT_MODEL_DAYS = 21, BATT_MODEL_MIN_DAYS = 7, BATT_LOG_KEEP_DAYS = 21, BATT_STATS_V = 2;   // v2: one figure per 1% of the gauge

/** Pure: band (0-9) of a gauge reading. */
function battBand_(pct) { return Math.min(9, Math.max(0, Math.floor(Number(pct) / 10))); }

/**
 * Pure: one day's statistics from time-ordered records [{t (ms), soc (%), pw (battery W, + charging), ac (battery W on the house side, + charging,
 * or null)}]. Energy is counted between changes of the gauge within one direction of flow; a gap over 7 minutes starts afresh.
 */
function battDayStats_(recs) {
  var o = { dE: [], dP: [], cE: [], cP: [], dcOut: 0, acOut: 0, hOut: 0, dcIn: 0, acIn: 0, floorPct: null, n: recs.length, minutes: 0 }, b;
  for (b = 0; b < 100; b++) { o.dE.push(0); o.dP.push(0); o.cE.push(0); o.cP.push(0); }   // one entry per 1% of the gauge: the step from b+1 down to b, or b up to b+1
  var E = 0, lastG = null, lo = 1e9, atLo = 0, i;
  for (i = 0; i + 1 < recs.length; i++) {
    var r0 = recs[i], r1 = recs[i + 1], dts = (r1.t - r0.t) / 1000;
    if (!(dts > 0 && dts <= 420) || r0.soc === null || r0.pw === null || r1.soc === null) { lastG = null; E = 0; continue; }
    o.minutes += dts / 60;
    if (lastG === null) { lastG = r0.soc; E = 0; }
    E += r0.pw * dts / 3.6e6;
    if (r0.pw < -30 && r0.ac !== null && r0.ac !== undefined) { o.dcOut += -r0.pw * dts / 3.6e6; o.acOut += Math.max(0, -r0.ac) * dts / 3.6e6; o.hOut += dts / 3600; }
    else if (r0.pw > 30 && r0.ac !== null && r0.ac !== undefined) { o.dcIn += r0.pw * dts / 3.6e6; o.acIn += Math.max(0, r0.ac) * dts / 3.6e6; }
    if (r1.soc !== lastG) {
      // the energy is shared equally over the 1% steps crossed (each step is the 1% between level b and b+1)
      var down = r1.soc < lastG, steps = Math.abs(r1.soc - lastG), lo = Math.min(r1.soc, lastG), k;
      if (steps >= 1 && steps <= 5) for (k = 0; k < steps; k++) {
        var lv = Math.min(99, Math.max(0, Math.round(lo + k)));
        if (down && E < 0) { o.dE[lv] += -E / steps; o.dP[lv] += 1; }
        else if (!down && E > 0) { o.cE[lv] += E / steps; o.cP[lv] += 1; }
      }
      lastG = r1.soc; E = 0;
    }
  }
  recs.forEach(function (r) { if (r.soc !== null && r.soc < lo) lo = r.soc; });
  recs.forEach(function (r) { if (r.soc !== null && r.soc === lo) atLo++; });
  if (lo <= 20 && atLo >= 10) o.floorPct = lo;
  var rd = function (v) { return Math.round(v * 10000) / 10000; };
  ['dE', 'dP', 'cE', 'cP'].forEach(function (k) { o[k] = o[k].map(rd); });
  ['dcOut', 'acOut', 'hOut', 'dcIn', 'acIn', 'minutes'].forEach(function (k) { o[k] = rd(o[k]); });
  return o;
}

/** Pure: SolisCloud day records (inverterDay) to the common shape. pSum is positive when exporting; pac is solar on the house side. */
function battRecsFromSolis_(rows) {
  return (rows || []).map(function (r) {
    var t = Number(r.dataTimestamp) || (r.timeStr ? new Date(String(r.timeStr).replace(' ', 'T') + 'Z').getTime() : null);
    var soc = r.batteryCapacitySoc, pw = r.batteryPower, load = r.familyLoadPower, ps = r.pSum !== undefined ? r.pSum : r.psum, pac = r.pac;
    var ok = function (v) { return v !== null && v !== undefined && v !== '' && !isNaN(Number(v)); };
    return { t: t, soc: ok(soc) ? Number(soc) : null, pw: ok(pw) ? Number(pw) : null, ac: ok(load) && ok(ps) ? (ok(pac) ? Number(pac) : 0) - Number(ps) - Number(load) : null };
  }).filter(function (x) { return x.t; }).sort(function (a, b) { return a.t - b.t; });
}

/** Pure: BattLog rows (the gateway's minute readings) to the common shape. grid_w is positive when importing. */
function battRecsFromLog_(rows) {
  return (rows || []).map(function (r) {
    var t = r[0] instanceof Date ? r[0].getTime() : Number(r[0]) || new Date(r[0]).getTime(), n = function (v) { return v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v); };
    var load = n(r[6]), grid = n(r[7]), pv = n(r[8]);
    return { t: t, soc: n(r[1]), pw: n(r[2]), ac: load !== null && grid !== null ? (pv || 0) + grid - load : null };
  }).filter(function (x) { return x.t; }).sort(function (a, b) { return a.t - b.t; });
}

/**
 * Pure: the battery model from day statistics [{date, t (day start ms), stats}] within the last BATT_MODEL_DAYS days of nowMs. Null with fewer
 * than BATT_MODEL_MIN_DAYS days. A band with under 15 gauge steps uses the overall figure for its direction.
 */
function battModelFrom_(days, nowMs) {
  var from = nowMs - BATT_MODEL_DAYS * 86400e3, use = (days || []).filter(function (d) { return d && d.stats && d.t >= from && d.t < nowMs; });
  if (use.length < BATT_MODEL_MIN_DAYS) return null;
  var dE = [], dP = [], cE = [], cP = [], b, floors = [], dc = 0, acIn = 0, rows = [];
  for (b = 0; b < 100; b++) { dE.push(0); dP.push(0); cE.push(0); cP.push(0); }
  use.forEach(function (d) {
    var s = d.stats; if (!s.dE || s.dE.length !== 100) return;
    for (b = 0; b < 100; b++) { dE[b] += s.dE[b] || 0; dP[b] += s.dP[b] || 0; cE[b] += s.cE[b] || 0; cP[b] += s.cP[b] || 0; }
    if (s.floorPct) floors.push(s.floorPct);
    dc += s.dcIn || 0; acIn += s.acIn || 0;
    if (s.acOut > 0.5 && s.hOut > 0.5) rows.push([s.acOut, s.hOut, s.dcOut]);
  });
  var sum = function (a) { return a.reduce(function (x, y) { return x + y; }, 0); };
  var kD = sum(dE) / Math.max(1e-9, sum(dP)), kC = sum(cE) / Math.max(1e-9, sum(cP));
  if (!(kD > 0.05 && kD < 0.4 && kC > 0.05 && kC < 0.4)) return null;
  // each 1% of the gauge: its own figure with 8 or more steps seen, else the average of its 10% band, else the overall figure. (18 Dec: below
  // about 21% each 1% held 0.24-0.49 kWh, two to three times the middle; ten-point bands smeared that and put Helm 40 minutes early on empty)
  var curveOf = function (E, P, k) {
    var band = [], i, j; for (i = 0; i < 10; i++) { var e = 0, n = 0; for (j = i * 10; j < i * 10 + 10; j++) { e += E[j]; n += P[j]; } band.push(n >= 15 ? e / n : k); }
    return E.map(function (e, l) { return P[l] >= 8 ? e / P[l] : band[Math.floor(l / 10)]; });
  };
  var curveD = curveOf(dE, dP, kD), curveC = curveOf(cE, cP, kC);
  // battery kWh drained = a x house-side kWh + s x hours, least squares over the days
  var a = null, s = 0;
  if (rows.length >= 5) {
    var Sxx = 0, Sxh = 0, Shh = 0, Sxy = 0, Shy = 0;
    rows.forEach(function (r) { Sxx += r[0] * r[0]; Sxh += r[0] * r[1]; Shh += r[1] * r[1]; Sxy += r[0] * r[2]; Shy += r[1] * r[2]; });
    var det = Sxx * Shh - Sxh * Sxh; if (Math.abs(det) > 1e-9) { a = (Sxy * Shh - Shy * Sxh) / det; s = (Sxx * Shy - Sxh * Sxy) / det; }
  }
  if (a === null || a < 0.95 || a > 1.25 || s < 0 || s > 0.2) { var ao = sum(rows.map(function (r) { return r[0]; })), dco = sum(rows.map(function (r) { return r[2]; })); a = ao > 0 ? dco / ao : 1.05; s = 0; }
  var c = acIn > 1 ? dc / acIn : 0.95; if (!(c > 0.8 && c <= 1.0)) c = Math.min(1, Math.max(0.8, c || 0.95));
  floors.sort(function (x, y) { return x - y; });
  var r4 = function (v) { return Math.round(v * 10000) / 10000; };
  return { n: use.length, from: use.map(function (d) { return d.date; }).sort()[0], curveD: curveD.map(r4), curveC: curveC.map(r4), kD: r4(kD), kC: r4(kC), a: r4(a), s: r4(s), c: r4(c),
    floorPct: floors.length >= 3 ? floors[Math.floor(floors.length / 2)] : null, sources: use.reduce(function (m, d) { m[d.source || 'solis'] = (m[d.source || 'solis'] || 0) + 1; return m; }, {}) };
}

/** Pure: the planner settings for a battery model: counted in battery-side kWh along the drain curve. Charging moves the gauge along the charge
 *  curve, so the charge efficiency carries the difference between the two (kD / kC). */
function battPlannerOver_(m) {
  if (!m || !m.curveD) return null;
  return { gaugeCurve: m.curveD.slice(), floorPct: m.floorPct || 12, etaDischarge: 1 / m.a, etaCharge: Math.min(1, m.c * m.kD / m.kC), standbyKw: m.s };
}

/** Save one day's statistics (replacing any earlier ones for that date unless they came from a better source). */
function battDaySave_(dateStr, source, stats) {
  if (skipDay_(dateStr)) return false;   // a day Helm takes nothing from (Christmas.gs)
  if (!stats || stats.minutes < 18 * 60) return false;   // under 18 hours of readings: not a day to learn from
  var sh = sheet_('BattDays'); if (sh.getLastRow() < 1) sh.appendRow(BATT_DAYS_HEAD);
  var last = sh.getLastRow(), row = null, prevSrc = null;
  if (last >= 2) sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (r, i) { var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, ''); if (d === dateStr) { row = i + 2; prevSrc = String(r[1]); } });
  if (row && prevSrc === 'gateway' && source !== 'gateway') return false;
  var vals = [["'" + dateStr, source, JSON.stringify(stats)]];
  if (row) sh.getRange(row, 1, 1, 3).setValues(vals); else sh.appendRow(vals[0]);
  battModelRefresh_();
  return true;
}

/** Recompute the model from the BattDays sheet and keep it in BATT_MODEL (plannerOverrides_ reads only that). */
function battModelRefresh_() {
  var sh = sheet_('BattDays'), last = sh.getLastRow(), days = [];
  if (last >= 2) sh.getRange(Math.max(2, last - 60), 1, Math.min(61, last - 1), 3).getValues().forEach(function (r) {
    var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, ''), st = parseJson_(r[2], null);
    if (st && /^\d{4}-\d{2}-\d{2}$/.test(d) && !skipDay_(d)) days.push({ date: d, t: dayStartMs_(d), source: String(r[1]), stats: st });
  });
  var m = battModelFrom_(days, dayStartMs_(localDate_(new Date().getTime())));
  PropertiesService.getScriptProperties().setProperty('BATT_MODEL', JSON.stringify(m ? Object.assign({ at: new Date().getTime() }, m) : { at: new Date().getTime(), none: true, days: days.length }));
  return m;
}

/** The current battery model, or null. */
function battModel_() { var m = parseJson_(PropertiesService.getScriptProperties().getProperty('BATT_MODEL'), null); return m && m.curveD ? m : null; }

/** From gatewayPost_: keep each minute's battery reading in BattLog (21 days). Never throws. */
function battLogAdd_(nowMs, dec, raw) {
  try {
    var m = dec && dec.m ? dec.m : {}, x = dec && dec.extra ? dec.extra : {}, u = function (a) { var v = raw ? raw[String(a)] : null; return v === undefined || v === null || isNaN(Number(v)) ? null : Number(v); };
    var dir = x.battDir, aRaw = u(33134), amps = aRaw === null ? '' : Math.round((dir === 1 ? -1 : 1) * aRaw) / 10;
    var w = function (kw) { return kw === null || kw === undefined ? '' : Math.round(kw * 1000); };
    var sh = sheet_('BattLog'); if (sh.getLastRow() < 1) sh.appendRow(BATT_LOG_HEAD);
    sh.appendRow([new Date(nowMs), m.socPct === null ? '' : m.socPct, w(m.battKw), x.battV === null ? '' : x.battV, amps, u(33140) === null ? '' : u(33140), w(m.loadKw), w(m.gridKw), w(m.pvKw), x.tempC === null ? '' : x.tempC]);
    var props = PropertiesService.getScriptProperties(), day = localDate_(nowMs);
    if (props.getProperty('BATT_LOG_PRUNED') !== day) { props.setProperty('BATT_LOG_PRUNED', day); battLogPrune_(nowMs); }
  } catch (e) { /* the battery log never stops a reading */ }
}

function battLogPrune_(nowMs) {
  var sh = sheet_('BattLog'), last = sh.getLastRow(); if (last < 3) return;
  var cut = nowMs - BATT_LOG_KEEP_DAYS * 86400e3, ts = sh.getRange(2, 1, last - 1, 1).getValues(), n = 0;
  while (n < ts.length && (ts[n][0] instanceof Date ? ts[n][0].getTime() : new Date(ts[n][0]).getTime()) < cut) n++;
  if (n > 0) sh.deleteRows(2, n);
}

/** The gateway's readings for one day from BattLog (common shape), or []. */
function battLogDay_(dateStr) {
  var sh = sheet_('BattLog'), last = sh.getLastRow(); if (last < 2) return [];
  var s = dayStartMs_(dateStr), e = nextDayStartMs_(s);
  return battRecsFromLog_(sh.getRange(2, 1, last - 1, BATT_LOG_HEAD.length).getValues().filter(function (r) { var t = r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime(); return t >= s && t < e; }));
}

/** Daily job: yesterday from the gateway when it covers most of the day; then up to 3 missing days of the last 21 from archive/solis5. */
function battDaily_(maxDays) {
  var now = new Date().getTime(), yday = localDate_(now - 86400e3), done = [];
  try { var g = battDayStats_(battLogDay_(yday)); if (g.minutes >= 20 * 60 && battDaySave_(yday, 'gateway', g)) done.push(yday + ' gateway'); } catch (eg) { /* SolisCloud's copy is used instead */ }
  if (!ghConfigured_()) return done.join(', ') || 'GitHub not set up';
  var sh = sheet_('BattDays'), last = sh.getLastRow(), have = {};
  if (last >= 2) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, '')] = true; });
  var t0 = new Date().getTime(), n = 0;
  for (var k = 1; k <= BATT_MODEL_DAYS && n < (maxDays || 3); k++) {
    var d = localDate_(now - k * 86400e3); if (have[d] || skipDay_(d)) continue;
    if (new Date().getTime() - t0 > 90e3) break;
    try { var f = ghReadJson_('archive/solis5/' + d + '.json'); if (battDaySave_(d, 'solis', battDayStats_(battRecsFromSolis_(f.records)))) { done.push(d); n++; } } catch (e) { /* not archived yet */ }
  }
  if (!done.length) battModelRefresh_();
  return done.length ? 'learned ' + done.join(', ') : 'nothing new';
}

/** From SolisDays.gs, when a day's SolisCloud minute records have just been read. Never throws. */
function battFromSolisDay_(dateStr, rows) {
  try { return battDaySave_(dateStr, 'solis', battDayStats_(battRecsFromSolis_(rows))); } catch (e) { return false; }
}
