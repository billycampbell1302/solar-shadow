/**
 * DataCheck.gs - looks through the finished days for things that don't look right (24 Dec 2026, Billy asked for it after tiny car charges with no car
 * plugged in went unnoticed). Read only: it looks at records already saved and changes nothing on any device.
 *
 *  - Each finished day becomes one row of the DataChecks tab (dataDay_), from the minute records in archive/solis5.
 *  - The Helm page shows the nights Solis AI stopped charging early and what that cost, and anything odd in the last 7 days.
 *  - On Sunday, anything odd is emailed to Billy once. A quiet week sends nothing.
 */
var DATACHECK_HEAD = ['date', 'stats', 'made'], DATACHECK_FROM = '2026-11-05';   // the overnight charging starts on 5 Nov

/**
 * Pure: one day's figures. recs: SolisCloud's records {timeStr (UK time), batteryCapacitySoc, batteryPower (W, + charging), familyLoadPower, pSum (W, + export)}.
 * T: { day, night (p/kWh), nightFrom, nightTo (hours) }; kwhPerPct: what 1% of the battery holds. null when under 20 hours are covered.
 * early: the battery stopped charging below 98%, at least 30 minutes before the cheap rate ended, with that last half hour idle.
 */
function dataDay_(recs, T, kwhPerPct) {
  var n = function (v) { return v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v); }, R = [], a = T.nightFrom, b = T.nightTo;
  (recs || []).forEach(function (r) { var m = String(r.timeStr || '').match(/ (\d\d):(\d\d):(\d\d)/); if (m) R.push({ h: Number(m[1]) + m[2] / 60 + m[3] / 3600, soc: n(r.batteryCapacitySoc), w: n(r.batteryPower), load: n(r.familyLoadPower), g: n(r.pSum) }); });
  R.sort(function (x, y) { return x.h - y.h; }); if (R.length < 20) return null;
  var o = { top: null, end: null, floorKwh: 0, dayBuyKwh: 0, useKwh: 0, nightSellKwh: 0, gapMin: 0 }, cover = 0, lastCh = null, idle = [], loads = [];
  R.forEach(function (r, i) {
    var dt = i ? r.h - R[i - 1].h : 0; if (dt * 60 > o.gapMin) o.gapMin = Math.round(dt * 60); dt = Math.min(dt, 0.5); cover += dt;
    var buy = r.g !== null ? Math.max(0, -r.g) / 1000 * dt : 0; if (r.load !== null) o.useKwh += r.load / 1000 * dt;
    if (r.h >= a && r.h < b) {
      if (r.soc !== null) { o.top = Math.max(o.top || 0, r.soc); o.end = r.soc; }
      if (r.w !== null && r.w > 200) lastCh = r.h;
      if (r.g !== null) o.nightSellKwh += Math.max(0, r.g) / 1000 * dt;
      if (r.h >= b - 0.5 && r.w !== null) idle.push(Math.abs(r.w));
    } else { o.dayBuyKwh += buy; if (r.soc !== null && r.soc <= 13) o.floorKwh += buy; }
    if (r.h >= 9 && r.h < 16 && r.load !== null) loads.push(r.load);
  });
  if (cover < 20) return null;
  loads.sort(function (x, y) { return x - y; }); idle.sort(function (x, y) { return x - y; });
  o.baseW = loads.length ? Math.round(loads[Math.floor(loads.length * 0.1)]) : null;
  o.early = lastCh !== null && o.top !== null && o.top < 98 && lastCh <= b - 0.5 && idle.length > 0 && idle[Math.floor(idle.length / 2)] < 100;
  o.stopH = lastCh === null ? null : Math.round(lastCh * 100) / 100;
  var short = o.early ? Math.min((100 - o.top) * kwhPerPct, o.floorKwh) : 0;   // only what the house then had to buy at the day rate
  o.lostP = Math.round(Math.max(0, short * (T.day - T.night / 0.9)) * 10) / 10;
  ['floorKwh', 'dayBuyKwh', 'useKwh', 'nightSellKwh'].forEach(function (k) { o[k] = Math.round(o[k] * 100) / 100; });
  return o;
}

/**
 * Pure: anything odd in the last 7 finished days. days: [{date, s (dataDay_), meterGap (Octopus's meter less the inverter and the car, kWh, or null)}] oldest first;
 * zappi: [{date, hr (UTC), kwh}] charges left out as too small to be a car. Returns [{key, head, text}]. Compared with the 3 weeks before, so the seasons don't count.
 */
function dataOdd_(days, zappi) {
  var out = [], wk = days.slice(-7), pre = days.slice(0, -7).filter(function (d) { return typeof xmasDay_ !== 'function' || !xmasDay_(d.date); }).slice(-21), r1 = function (v) { return Math.round(v * 10) / 10; };
  var med = function (a) { a = a.filter(function (v) { return v !== null && v !== undefined && isFinite(v); }).sort(function (x, y) { return x - y; }); return a.length ? a[Math.floor(a.length / 2)] : null; };
  if (wk.length < 5) return out;
  var from = wk[0].date, z = (zappi || []).filter(function (x) { return x.date >= from; });
  var early = wk.filter(function (d) { return d.s.early && !(d.date > '2026-12-31'); }), lost = early.reduce(function (t, d) { return t + d.s.lostP; }, 0);
  if (early.length >= 3) out.push({ key: 'early', head: 'Solis AI stopped charging early on ' + early.length + ' of the last ' + wk.length + ' nights', text: 'It stopped at ' + Math.min.apply(null, early.map(function (d) { return d.s.top; })) + ' to ' + Math.max.apply(null, early.map(function (d) { return d.s.top; })) + '% with cheap rate left.' + (lost >= 1 ? ' The house then bought about ' + Math.round(lost) + 'p more than it needed to.' : ' It made no difference to the cost this time.') });
  if (z.length) out.push({ key: 'zappi', head: 'The car charger logged ' + z.length + ' tiny amount' + (z.length === 1 ? '' : 's'), text: z.slice(-6).map(function (x) { return zapWhen_(x) + ' (' + x.kwh.toFixed(1) + ' kWh)'; }).join(', ') + '. Too small to be a car, so it looks like the charger miscounting. Nobody is billed for it. The myenergi app can show more.' });
  if (pre.length >= 14) {
    var b0 = med(pre.map(function (d) { return d.s.baseW; })), b1 = med(wk.map(function (d) { return d.s.baseW; }));
    if (b0 !== null && b1 !== null && b1 - b0 >= 200 && b1 >= b0 * 1.35) out.push({ key: 'base', head: 'Something may have been left on', text: 'The least the house uses in the day has gone from about ' + Math.round(b0 / 10) * 10 + ' W to ' + Math.round(b1 / 10) * 10 + ' W.' });
    var u0 = med(pre.map(function (d) { return d.s.useKwh; })), u1 = med(wk.map(function (d) { return d.s.useKwh; }));
    if (u0 && u1 >= u0 * 1.35) out.push({ key: 'use', head: 'The house is using more than usual', text: 'A usual day was ' + r1(u1) + ' kWh this week, against ' + r1(u0) + ' kWh in the 3 weeks before.' });
    var g0 = med(pre.map(function (d) { return d.meterGap; }));
    if (g0 !== null) wk.forEach(function (d) { if (d.meterGap !== null && Math.abs(d.meterGap - g0) >= 3) out.push({ key: 'meter', head: 'Octopus\'s meter and the inverter disagree on ' + d.date.slice(8) + '/' + d.date.slice(5, 7), text: 'By ' + r1(Math.abs(d.meterGap - g0)) + ' kWh more than usual.' }); });
  }
  wk.forEach(function (d) { if (d.s.gapMin >= 30) out.push({ key: 'gap', head: 'Readings missing on ' + d.date.slice(8) + '/' + d.date.slice(5, 7), text: 'For ' + d.s.gapMin + ' minutes.' }); });
  return out;
}

/** 'Thu 24 Dec 2pm', UK time. */
function zapWhen_(x) {
  var p = x.date.split('-').map(Number), t = Date.UTC(p[0], p[1] - 1, p[2], x.hr || 0), h = Number(Utilities.formatDate(new Date(t), 'Europe/London', 'H'));
  return Utilities.formatDate(new Date(t), 'Europe/London', 'EEE d MMM') + ' ' + (h % 12 || 12) + (h < 12 ? 'am' : 'pm');
}

function dataMap_() {
  var out = {}; lastRows_('DataChecks', 3, 0).forEach(function (r) { var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, '').slice(0, 10), s = parseJson_(r[1], null); if (s) out[d] = s; });
  return out;
}

/** Work out up to max finished days not done yet, newest first. */
function dataFill_(nowMs, max) {
  if (!ghConfigured_()) return 'GitHub not set up';
  var sh = sheet_('DataChecks'); if (sh.getLastRow() < 1) sh.appendRow(DATACHECK_HEAD);
  var have = dataMap_(), done = 0;
  for (var k = 1; k <= 35 && done < max; k++) {
    var ds = localDate_(nowMs - k * 86400e3); if (ds < DATACHECK_FROM) break; if (have[ds]) continue;
    var f = null; try { f = ghReadJson_('archive/solis5/' + ds + '.json'); } catch (e) { continue; }   // not archived yet: tried again tomorrow
    var t = tariffAt_(ds), s = dataDay_(f && f.records, { day: t.day, night: t.night, nightFrom: t.nightFrom === undefined ? 0.5 : Number(t.nightFrom), nightTo: t.nightTo === undefined ? 5.5 : Number(t.nightTo) }, 0.145);
    sh.appendRow(["'" + ds, JSON.stringify(s || { none: 1 }), new Date(nowMs)]); done++;
  }
  return done + ' days checked';
}

/** The last 28 finished days with the meter gap, and the charger's tiny amounts. */
function dataDays_(nowMs) {
  var map = dataMap_(), from = localDate_(nowMs - 45 * 86400e3), oct = {}, car = {}, imp = {}, z = [];
  try { lastRows_('OctopusDays', 2, 0).forEach(function (r) { oct[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = Number(r[1]); }); } catch (e) { /* no meter days */ }
  try {
    var all = zappiRowsAll_(), real = zappiRealRows_(all), keep = {}; real.forEach(function (r) { keep[r.date + '|' + r.hr] = 1; });
    all.forEach(function (r) { var k = r.boostKwh + r.divertKwh; car[r.date] = (car[r.date] || 0) + r.boostKwh; if (k > 0 && !keep[r.date + '|' + r.hr]) z.push({ date: r.date, hr: r.hr, kwh: k }); });
  } catch (e2) { /* no charger */ }
  try { lastRows_('Reconcile', 3, 0).forEach(function (r) { var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); if (Number(r[2]) > 0) imp[d] = Number(r[2]); }); } catch (e3) { /* optional */ }
  var days = Object.keys(map).filter(function (d) { return d >= from && !map[d].none; }).sort().map(function (d) {
    // what the battery sold while the car charged went into the car, so the meter never saw it (20 Dec 2026)
    return { date: d, s: map[d], meterGap: oct[d] > 0 && imp[d] > 0 && car[d] !== undefined ? oct[d] - imp[d] - car[d] + Math.min(car[d], map[d].nightSellKwh || 0) : null }; });
  return { days: days, zappi: z };
}

/** For the Helm page. null until there are days. */
function dataView_(nowMs) {
  var D = dataDays_(nowMs); if (!D.days.length) return null;
  var last = D.days.filter(function (d) { return d.date <= '2026-12-31'; }).slice(-14);   // the nights Solis AI ran: its last was the 31st's. Later nights are watched by schedWatch_ (Control.gs)
  return { odd: dataOdd_(D.days, D.zappi).filter(function (x) { return x.key !== 'early'; }), n: last.length, lostP: Math.round(last.reduce(function (t, d) { return t + (d.s.early ? d.s.lostP : 0); }, 0)),
    early: last.filter(function (d) { return d.s.early; }).reverse().map(function (d) { return { date: d.date, top: d.s.top, stopH: d.s.stopH, lostP: d.s.lostP }; }) };
}

/** The daily job: new days, and on Sunday one email if anything looks odd. */
function dataDaily_(nowMs) {
  var r = dataFill_(nowMs, onServer_() ? 35 : 6), p = PropertiesService.getScriptProperties(), today = localDate_(nowMs);
  if (Utilities.formatDate(new Date(nowMs), CONFIG.tz, 'u') === '7' && p.getProperty('DATACHECK_SENT') !== today) {
    var D = dataDays_(nowMs), odd = dataOdd_(D.days, D.zappi); p.setProperty('DATACHECK_SENT', today);
    if (odd.length) alert_('Weekly check: ' + odd.length + ' thing' + (odd.length === 1 ? '' : 's') + ' to look at', odd.map(function (x) { return x.head + '. ' + x.text; }).join('\n\n'));
    r += ', ' + odd.length + ' odd this week';
  }
  return r;
}
