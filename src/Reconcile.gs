/**
 * Reconcile.gs - the live numbers come from Solis's counters; Octopus's meter data arrives about two days late.
 * When it does, this compares the two for each finished day, so you can see how far Solis's import figure
 * can be trusted. Needs Script Properties OCTOPUS_API_KEY, OCTOPUS_MPAN and OCTOPUS_METER_SERIAL (all on Dad's
 * Octopus account; the key must be a new one, not the one that was exposed). Without them it quietly does nothing.
 * Read-only: it never changes any scored result. It only reports the drift.
 */

function octopusConsumption_(fromMs, toMs) {
  var key = prop_('OCTOPUS_API_KEY'), mpan = prop_('OCTOPUS_MPAN'), sn = prop_('OCTOPUS_METER_SERIAL');
  var url = 'https://api.oegb-kraken.energy/v1/electricity-meter-points/' + mpan + '/meters/' + sn + '/consumption/?page_size=250&order_by=period' +
    '&period_from=' + new Date(fromMs).toISOString() + '&period_to=' + new Date(toMs).toISOString();
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') } });
  if (res.getResponseCode() !== 200) throw new Error('Octopus consumption HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 150));
  var out = [], j = JSON.parse(res.getContentText());
  (j.results || []).forEach(function (r) { out.push({ t: new Date(r.interval_start).getTime(), kwh: Number(r.consumption) }); });
  return out;
}

function reconcile() {
  if (!prop_('OCTOPUS_API_KEY') || !prop_('OCTOPUS_MPAN') || !prop_('OCTOPUS_METER_SERIAL')) return 'no Octopus account details set';
  var sh = sheet_('Reconcile'), have = {}, last = sh.getLastRow(), done = 0;
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = true; });
  var todayStart = dayStartMs_(localDate_(new Date().getTime()));
  for (var back = 7; back >= 1; back--) {
    var s = dayStartMs_(localDate_(todayStart - (back * 24 - 12) * 3600e3)), ds = localDate_(s), e = nextDayStartMs_(s);
    if (have[ds]) continue;
    var rows = octopusConsumption_(s, e);
    if (rows.length < 46) continue;                       // Octopus has not delivered that whole day yet
    var kwh = 0, cost = 0;
    rows.forEach(function (r) { kwh += r.kwh; cost += r.kwh * importRate_(new Date(r.t)); });
    var solis = 0;
    readingObjs_(s).forEach(function (r) { if (r.t >= s && r.t < e && r.importToday !== '' && Number(r.importToday) > solis) solis = Number(r.importToday); });
    var diff = kwh > 0.5 ? (solis - kwh) / kwh * 100 : null;
    sh.appendRow([ds, Math.round(kwh * 100) / 100, Math.round(solis * 100) / 100, diff === null ? '' : Math.round(diff * 10) / 10, Math.round(cost)]);
    done++;
  }
  var vals = lastRows_('Reconcile', 5, 0).filter(function (r) { return r[3] !== '' && !isNaN(Number(r[3])); }).slice(-7).map(function (r) { return Number(r[3]); });
  var avg = vals.length ? vals.reduce(function (a, v) { return a + Math.abs(v); }, 0) / vals.length : null;
  PropertiesService.getScriptProperties().setProperty('RECON_STATUS', JSON.stringify({ time: new Date().toISOString(), days: vals.length, avgAbsPct: avg === null ? null : Math.round(avg * 10) / 10 }));
  return 'reconciled ' + done + ' new days';
}

/**
 * Octopus meter days: the smart meter is what Dad is billed on, so for every finished day Octopus has delivered we keep
 * the meter's grid import and its cheap-rate part, and the Daily log uses those instead of the inverter's counters.
 * Read-only, one request for the whole range, never scored. Octopus data arrives about a day late, so the newest day or two stay on Solis figures.
 */
var OCT_HEAD = ['date', 'import_kwh', 'cheap_kwh', 'halfhours', 'loaded'];

/**
 * Meter readings for a stretch of any length: { t, kwh } in time order, each half hour once. 25 Dec 2026: asked for in pieces of 40 days, so each answer
 * is one page (2,000 rows). Octopus's second page doesn't follow on from the first: some half hours came twice and as many were missing (649 of 2,977 in the
 * meter history of 11 Dec). No bill was affected: those are loaded a few days at a time.
 */
var OCT_PIECE = 40 * 86400e3;
function octopusRange_(fromMs, toMs, pt) {
  var seen = {}, out = [];
  for (var a = fromMs, k = 0; a < toMs && k < 60; a += OCT_PIECE, k++) octopusPiece_(a, Math.min(toMs, a + OCT_PIECE), pt).forEach(function (r) { if (!seen[r.t]) { seen[r.t] = 1; out.push(r); } });
  return out.sort(function (x, y) { return x.t - y.t; });
}
function octopusPiece_(fromMs, toMs, pt) {
  var key = prop_('OCTOPUS_API_KEY'), mpan = pt ? pt.mpan : prop_('OCTOPUS_MPAN'), sn = pt ? pt.sn : prop_('OCTOPUS_METER_SERIAL');
  var url = 'https://api.oegb-kraken.energy/v1/electricity-meter-points/' + mpan + '/meters/' + sn + '/consumption/?page_size=2000&order_by=period' +
    '&period_from=' + new Date(fromMs).toISOString() + '&period_to=' + new Date(toMs).toISOString(), out = [], pages = 0;
  while (url && pages < 6) {
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') } });
    if (res.getResponseCode() !== 200) throw new Error('Octopus consumption HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 150));
    var j = JSON.parse(res.getContentText());
    (j.results || []).forEach(function (r) { out.push({ t: new Date(r.interval_start).getTime(), kwh: Number(r.consumption) }); });
    url = j.next || null; pages++;
  }
  return out;
}

/** Pure: half-hour readings -> per local day { imp, cheap, n }. Only days with a (nearly) complete set are returned. */
function octopusDaySums_(rows) {
  var by = {};
  rows.forEach(function (r) {
    var ds = localDate_(r.t), t = tariffAt_(ds), h = (r.t - dayStartMs_(ds)) / 3600e3;
    var night = t.nightFrom > t.nightTo ? (h >= t.nightFrom || h < t.nightTo) : (h >= t.nightFrom && h < t.nightTo);
    var o = by[ds] || (by[ds] = { imp: 0, cheap: 0, n: 0 });
    o.imp += r.kwh; if (night) o.cheap += r.kwh; o.n++;
  });
  var out = {}; Object.keys(by).forEach(function (d) { if (by[d].n >= 46) out[d] = by[d]; });
  return out;
}

function octopusDaysLoad() {
  if (!prop_('OCTOPUS_API_KEY') || !prop_('OCTOPUS_MPAN') || !prop_('OCTOPUS_METER_SERIAL')) throw new Error('Save the Octopus key, MPAN and meter serial in Settings first');
  var have = {}, sh = sheet_('OctopusDays'), first = CONFIG.tariffs[0].from, todayStart = dayStartMs_(localDate_(new Date().getTime()));
  lastRows_('OctopusDays', OCT_HEAD.length, 0).forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = 1; });
  var fromMs = dayStartMs_(first), d = first, any = false;
  for (var i = 0; i < 400 && dayStartMs_(d) < todayStart; i++) { if (!have[d]) { fromMs = dayStartMs_(d); any = true; break; } d = localDate_(dayStartMs_(d) + 36 * 3600e3); }
  if (!any) return 'Octopus meter days are all up to date.';
  var sums = octopusDaySums_(octopusRange_(fromMs, todayStart)), added = 0, days = Object.keys(sums).sort();
  days.forEach(function (ds) {
    if (have[ds] || dayStartMs_(ds) < dayStartMs_(first)) return;
    sh.appendRow([ds, Math.round(sums[ds].imp * 100) / 100, Math.round(sums[ds].cheap * 100) / 100, sums[ds].n, new Date()]); added++;
  });
  log_('INFO', 'Octopus meter days: added ' + added);
  return 'Added ' + added + ' day' + (added === 1 ? '' : 's') + ' of Octopus meter data' + (days.length ? ' (' + days[0] + ' to ' + days[days.length - 1] + ')' : '') + '. The newest day or two may not be available yet; they stay on Solis figures until Octopus delivers them.';
}

/** Pure: the days among rows [date, .., half hours] from `from` on that came with some half hours missing (48 a day; 46 or 50 when the clocks change). */
function octopusShortDays_(rows, nIx, from) {
  return rows.map(function (r) { return { date: r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, '').slice(0, 10), n: Number(r[nIx]) }; })
    .filter(function (x) { return x.date >= from && x.n > 0 && x.n < Math.round((nextDayStartMs_(dayStartMs_(x.date)) - dayStartMs_(x.date)) / 1800e3); });
}
/** 27 Dec 2026: a day is taken once 46 half hours are in, so one that arrived a little short stayed short (21 Dec's export: 46 of 48). Once a day, any such day of the last 12 is asked for again and replaced if there is more. */
function octopusShort_(nowMs) {
  var P = PropertiesService.getScriptProperties(), ds = localDate_(nowMs); if (P.getProperty('OCT_SHORT_AT') === ds) return 0;
  P.setProperty('OCT_SHORT_AT', ds); var from = localDate_(nowMs - 12 * 86400e3), done = 0, r2 = function (v, k) { return Math.round(v * k) / k; };
  [['OctopusDays', OCT_HEAD.length, null], ['OctopusExport', OCTX_HEAD.length, 1]].forEach(function (S) {
    var short = octopusShortDays_(lastRows_(S[0], S[1], 0), 3, from); if (!short.length) return;
    var pt = null; if (S[2]) { pt = octopusExportPoint_(); if (!pt) return; }
    var sh = sheet_(S[0]), pm = S[2] ? priceMap_() : null, liveMs = S[2] ? exportLiveMs_() : 0;
    short.forEach(function (x) {
      var a = dayStartMs_(x.date), got = octopusRange_(a, nextDayStartMs_(a), pt), o = (S[2] ? octopusExportSums_(got, function (ms) { return ms < liveMs ? 0 : pm[ms]; }) : octopusDaySums_(got))[x.date];
      if (!o || !(o.n > x.n)) return;
      dayRowsDrop_(S[0], x.date); sh.appendRow(S[2] ? [x.date, r2(o.kwh, 100), o.p === null ? '' : r2(o.p, 10), o.n, new Date()] : [x.date, r2(o.imp, 100), r2(o.cheap, 100), o.n, new Date()]); done++;
      log_('INFO', S[0] + ' ' + x.date + ': ' + o.n + ' half hours now, ' + x.n + ' before');
    });
  });
  return done;
}

/**
 * 21 Dec 2026 (Billy: yesterday's Octopus bill was still blank): Octopus publishes a day's meter readings some time the next day, often after the
 * 06:40 morning job. So from 07:00 to 22:00, while yesterday's import or export is missing, it is asked again every 2 hours. Never throws.
 */
function octopusCatchUp_(nowMs) {
  try {
    if (!prop_('OCTOPUS_API_KEY') || !prop_('OCTOPUS_MPAN') || !prop_('OCTOPUS_METER_SERIAL')) return;
    var hr = Number(Utilities.formatDate(new Date(nowMs), CONFIG.tz, 'H')); if (hr < 7 || hr >= 22) return;
    var props = PropertiesService.getScriptProperties(); if (nowMs - Number(props.getProperty('OCT_CATCHUP_AT') || 0) < 2 * 3600e3) return;
    var yest = localDate_(dayStartMs_(localDate_(nowMs)) - 12 * 3600e3), dOf = function (r) { return r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); };
    var haveImp = lastRows_('OctopusDays', OCT_HEAD.length, dayStartMs_(yest) - 3 * 86400e3).some(function (r) { return dOf(r) === yest; });
    var haveExp = true; try { haveExp = lastRows_('OctopusExport', OCTX_HEAD.length, dayStartMs_(yest) - 3 * 86400e3).some(function (r) { return dOf(r) === yest; }); } catch (ex) { haveExp = true; }
    octopusShort_(nowMs);
    if (haveImp && haveExp) return;
    props.setProperty('OCT_CATCHUP_AT', String(nowMs));
    if (!haveImp) octopusDaysLoad();
    if (!haveExp) octopusExportLoad();
  } catch (e) { try { log_('WARN', 'Octopus catch-up: ' + String(e.message).slice(0, 140)); } catch (e2) { /* nothing more */ } }
}

/**
 * How the Octopus meter's import compares with the inverter's own count, over the last 14 days both were read: meter / inverter.
 * The inverter has read 3-5% high every day since 22 Nov 2026, so live costs are scaled by this until the meter's own day arrives.
 * 1 when there is not enough to go on (fewer than 3 days) or the figure looks wrong (outside 0.85-1.10).
 */
function meterScale_() {
  var sh = sheet_('Reconcile'), last = sh.getLastRow(); if (last < 2) return { k: 1, days: 0 };
  var vals = sh.getRange(Math.max(2, last - 13), 1, Math.min(14, last - 1), 3).getValues(), m = 0, i = 0, n = 0;
  vals.forEach(function (r) { var a = Number(r[1]), b = Number(r[2]); if (a > 1 && b > 1 && Math.abs(a / b - 1) < 0.2) { m += a; i += b; n++; } });
  if (n < 3 || !(i > 0)) return { k: 1, days: n };
  var k = m / i; if (k < 0.85 || k > 1.10) return { k: 1, days: n };
  return { k: Math.round(k * 1000) / 1000, days: n };
}


/**
 * Octopus export meter: what the smart meter says left the house, which is what Agile Outgoing pays on.
 * The inverter's own export figure can't see the car (its clamp is after the car's branch), so this is the true figure.
 * The export meter point is found on Dad's account (is_export), or typed into Setup. Read-only, one request a day.
 */
var OCTX_HEAD = ['date', 'export_kwh', 'export_p', 'halfhours', 'loaded'];

/** Pure: the export meter point on an Octopus account document -> { mpan, sn }, or null. */
function octopusExportPick_(acc, mpanWanted, importSn) {
  var pts = [];
  ((acc && acc.properties) || []).forEach(function (p) { (p.electricity_meter_points || []).forEach(function (m) { pts.push(m); }); });
  var ex = pts.filter(function (m) { return mpanWanted ? String(m.mpan) === String(mpanWanted) : !!m.is_export; })[0];
  if (!ex) return null;
  var ms = (ex.meters || []).filter(function (x) { return x && x.serial_number; });
  var sn = ms.length ? ms[ms.length - 1].serial_number : importSn;
  return sn ? { mpan: String(ex.mpan), sn: String(sn) } : null;
}

function octopusExportPoint_() {
  var m = String(prop_('OCTOPUS_EXPORT_MPAN') || '').trim(), s = String(prop_('OCTOPUS_EXPORT_SERIAL') || '').trim();
  if (m && s) return { mpan: m, sn: s };
  var saved = parseJson_(prop_('OCTOPUS_EXPORT_FOUND') || '', null);
  if (saved && saved.mpan && saved.sn && (!m || saved.mpan === m)) return saved;
  var key = prop_('OCTOPUS_API_KEY'); if (!key) return null;
  var r = UrlFetchApp.fetch(TARIFF_API + '/accounts/' + encodeURIComponent(tariffAccountNumber_(key)) + '/', { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') } });
  if (r.getResponseCode() !== 200) throw new Error('Octopus account HTTP ' + r.getResponseCode());
  var pt = octopusExportPick_(parseJson_(r.getContentText(), {}), m, prop_('OCTOPUS_METER_SERIAL'));
  if (pt) PropertiesService.getScriptProperties().setProperty('OCTOPUS_EXPORT_FOUND', JSON.stringify(pt));
  return pt;
}

/** Pure: half-hour export readings -> per local day { kwh, p, n }; p is null when a price is missing. Only (nearly) whole days. */
function octopusExportSums_(rows, priceAt) {
  var by = {};
  rows.forEach(function (r) {
    var ds = localDate_(r.t), o = by[ds] || (by[ds] = { kwh: 0, p: 0, n: 0 }), pr = priceAt(r.t);
    o.kwh += r.kwh; o.n++;
    if (o.p !== null) o.p = pr === undefined || pr === null || isNaN(pr) ? (r.kwh > 0.001 ? null : o.p) : o.p + r.kwh * pr;
  });
  var out = {}; Object.keys(by).forEach(function (d) { if (by[d].n >= 46) out[d] = by[d]; });
  return out;
}

function octopusExportLoad() {
  if (!prop_('OCTOPUS_API_KEY')) throw new Error('Save the Octopus key in Settings first');
  var pt = octopusExportPoint_(); if (!pt) return 'No export meter found on the Octopus account. Type the export MPAN and serial into Setup.';
  var have = {}, sh = sheet_('OctopusExport'), todayStart = dayStartMs_(localDate_(new Date().getTime()));
  lastRows_('OctopusExport', OCTX_HEAD.length, 0).forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = 1; });
  var keys = Object.keys(have).sort();
  var fromMs = keys.length ? dayStartMs_(localDate_(dayStartMs_(keys[keys.length - 1]) + 36 * 3600e3)) : dayStartMs_(localDate_(todayStart - 45 * 86400e3));
  if (fromMs >= todayStart) return 'Octopus export days are all up to date.';
  var pm = priceMap_(), liveMs = exportLiveMs_();
  var sums = octopusExportSums_(octopusRange_(fromMs, todayStart, pt), function (ms) { return ms < liveMs ? 0 : pm[ms]; }), added = 0;
  Object.keys(sums).sort().forEach(function (ds) {
    if (have[ds]) return; var o = sums[ds];
    sh.appendRow([ds, Math.round(o.kwh * 100) / 100, o.p === null ? '' : Math.round(o.p * 10) / 10, o.n, new Date()]); added++;
  });
  log_('INFO', 'Octopus export days: added ' + added + ' (meter ' + pt.mpan.slice(-4) + ')');
  return 'Added ' + added + ' day' + (added === 1 ? '' : 's') + ' of Octopus export meter data.';
}

/** Octopus export days keyed by date: { kwh, p }. */
function octopusExportDays_() {
  var o = {};
  try { lastRows_('OctopusExport', OCTX_HEAD.length, 0).forEach(function (r) { var ds = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); o[ds] = { kwh: Number(r[1]), p: r[2] === '' || r[2] === null ? null : Number(r[2]) }; }); } catch (e) { /* no sheet yet */ }
  return o;
}
