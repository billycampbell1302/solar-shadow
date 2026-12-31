/**
 * Zappi.gs - READ-ONLY reading of the Zappi's charging history from myenergi, so the cost of one car's charging can be worked out.
 * It never sends a command to the Zappi or the hub. Settings: ZAPPI_HUB (hub serial), ZAPPI_KEY (API key made in the myenergi app by the account holder),
 * ZAPPI_CAR (which car the charger feeds, billy or dad; default billy).
 * Per hour (UTC) the Zappi reports energy it "boosted" (taken from the grid, including scheduled charging) and "diverted" (spare solar), in joules.
 * Cost of a week: boosted kWh x the import rate in force, diverted kWh x the export rate (what Dad gives up by not selling it).
 * The myenergi reply layout is read defensively and is shown by the "Read the Zappi now" button, so a mismatch can be corrected quickly.
 */
function zappiMd5_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s, Utilities.Charset.UTF_8).map(function (b) { return ('0' + (b < 0 ? b + 256 : b).toString(16)).slice(-2); }).join(''); }

/** Pure: the Authorization header answering a Digest challenge (RFC 2617, MD5). */
function zappiDigestHeader_(challenge, user, pass, method, uri, cnonce) {
  var f = {}; String(challenge || '').replace(/(\w+)=(?:"([^"]*)"|([^,\s]*))/g, function (m, k, q, u) { f[k.toLowerCase()] = q !== undefined ? q : u; return m; });
  var nc = '00000001', ha1 = zappiMd5_(user + ':' + f.realm + ':' + pass), ha2 = zappiMd5_(method + ':' + uri), qop = /auth/.test(f.qop || '') ? 'auth' : '';
  var resp = qop ? zappiMd5_([ha1, f.nonce, nc, cnonce, qop, ha2].join(':')) : zappiMd5_(ha1 + ':' + f.nonce + ':' + ha2);
  return 'Digest username="' + user + '", realm="' + f.realm + '", nonce="' + f.nonce + '", uri="' + uri + '", algorithm=MD5, response="' + resp + '"' + (qop ? ', qop=auth, nc=' + nc + ', cnonce="' + cnonce + '"' : '') + (f.opaque ? ', opaque="' + f.opaque + '"' : '');
}

function zappiHeader_(headers, name) { var k = Object.keys(headers || {}).filter(function (x) { return x.toLowerCase() === name.toLowerCase(); })[0]; return k ? headers[k] : ''; }

/** GET a myenergi path with Digest auth (user = hub serial, password = API key). Follows the "asn" server the director names. */
function zappiGet_(path) {
  var user = String(prop_('ZAPPI_HUB', '') || '').trim(), pass = String(prop_('ZAPPI_KEY', '') || '').trim();
  if (!user || !pass) throw new Error('no Zappi hub serial or key set');
  var props = PropertiesService.getScriptProperties(), host = props.getProperty('ZAPPI_HOST') || 'director.myenergi.net';
  for (var hop = 0; hop < 3; hop++) {
    var url = 'https://' + host + path, opt = { method: 'get', muteHttpExceptions: true, followRedirects: false };
    var r = UrlFetchApp.fetch(url, opt);
    if (r.getResponseCode() === 401) {
      var cn = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
      opt.headers = { Authorization: zappiDigestHeader_(zappiHeader_(r.getHeaders(), 'WWW-Authenticate'), user, pass, 'GET', path, cn) };
      r = UrlFetchApp.fetch(url, opt);
    }
    var asn = String(zappiHeader_(r.getHeaders(), 'X_MYENERGI-asn') || '').trim();
    if (asn && asn !== host && asn !== '?' ) { host = asn; props.setProperty('ZAPPI_HOST', asn); continue; }
    if (r.getResponseCode() === 401) throw new Error('myenergi refused the hub serial or key (HTTP 401)');
    if (r.getResponseCode() !== 200) throw new Error('myenergi HTTP ' + r.getResponseCode());
    return JSON.parse(r.getContentText());
  }
  throw new Error('myenergi server redirects did not settle');
}

/** Pure: the Zappi serial from a status reply ({zappi:[{sno}]}) or '' . */
function zappiSerial_(j) { var z = j && j.zappi && j.zappi[0]; return z && z.sno ? String(z.sno) : ''; }

/** Pure: the hourly rows of a jdayhour reply as [{date, hr, boostKwh, divertKwh}] (UTC date and hour). Joules to kWh. */
function zappiParseHours_(j) {
  var key = Object.keys(j || {}).filter(function (k) { return Array.isArray(j[k]); })[0], out = [];
  (key ? j[key] : []).forEach(function (r) {
    if (!r || r.yr === undefined || r.mon === undefined || r.dom === undefined) return;
    var b = (Number(r.h1b) || 0) / 3.6e6, d = (Number(r.h1d) || 0) / 3.6e6;
    out.push({ date: r.yr + '-' + ('0' + r.mon).slice(-2) + '-' + ('0' + r.dom).slice(-2), hr: Number(r.hr) || 0, boostKwh: Math.round(b * 1000) / 1000, divertKwh: Math.round(d * 1000) / 1000 });
  });
  return out;
}

/** Pure: cost of rows. priceFn(ms) -> {imp, exp} pence per kWh. Returns totals. */
function zappiCost_(rows, priceFn, battAt) {
  var t = { gridKwh: 0, solarKwh: 0, gridP: 0, solarP: 0 };
  rows.forEach(function (r) {
    var ms = Date.UTC(+r.date.slice(0, 4), +r.date.slice(5, 7) - 1, +r.date.slice(8, 10), r.hr), p = priceFn(ms), bs = zappiBattSplit_(r.boostKwh, ms, p.imp, battAt, priceFn);
    t.gridKwh += r.boostKwh; t.solarKwh += r.divertKwh; t.gridP += bs.gridKwh * p.imp + bs.battP; t.solarP += r.divertKwh * p.exp;
  });
  t.totalP = t.gridP + t.solarP; t.kwh = t.gridKwh + t.solarKwh; return t;
}

/** Sheets turns a typed "2026-11-30" into a real date, so a stored day can come back as a Date. Always read it back as yyyy-mm-dd. */
function zappiDateKey_(v, sh) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    var tz = 'UTC'; try { tz = sh.getParent().getSpreadsheetTimeZone() || 'UTC'; } catch (e) { /* keep UTC */ }
    return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  }
  return String(v);
}

function zappiDateUtc_(ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate(); }

/** Read the Zappi's hours for the last `days` days and store them (replacing any stored hours for those dates). Returns one line. */
function zappiCapture_(now, days) {
  if (!String(prop_('ZAPPI_HUB', '') || '').trim() || !String(prop_('ZAPPI_KEY', '') || '').trim()) return 'No Zappi hub serial or key is saved in Settings.';
  var props = PropertiesService.getScriptProperties(), sno = props.getProperty('ZAPPI_SNO');
  if (!sno) { sno = zappiSerial_(zappiGet_('/cgi-jstatus-Z')); if (!sno) return 'Connected to myenergi, but no Zappi was listed on this hub.'; props.setProperty('ZAPPI_SNO', sno); }
  var rows = [], ms = now.getTime();
  for (var i = 0; i < days; i++) rows = rows.concat(zappiParseHours_(zappiGet_('/cgi-jdayhour-Z' + sno + '-' + zappiDateUtc_(ms - i * 86400e3))));
  var sh = sheet_('ZappiHours'), have = {}; rows.forEach(function (r) { have[r.date] = 1; });
  var last = sh.getLastRow(), keep = [];
  if (last >= 2) sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r) { var k = zappiDateKey_(r[0], sh); if (!have[k]) keep.push([k, r[1], r[2], r[3]]); });
  var all = keep.concat(rows.map(function (r) { return [r.date, r.hr, r.boostKwh, r.divertKwh]; }));
  if (last >= 2) sh.getRange(2, 1, last - 1, 4).clearContent();
  if (all.length) { sh.getRange(2, 1, all.length, 1).setNumberFormat('@'); sh.getRange(2, 1, all.length, 4).setValues(all); }
  var kwh = rows.reduce(function (a, r) { return a + r.boostKwh + r.divertKwh; }, 0);
  return 'Zappi ' + sno + ': read ' + rows.length + ' hours over the last ' + days + ' days, ' + (Math.round(kwh * 10) / 10) + ' kWh into the car.';
}

/** Hourly in the plan run (gated): keep yesterday and today up to date. */
function zappiCaptureIfDue_(now) {
  if (!String(prop_('ZAPPI_KEY', '') || '').trim()) return;
  var props = PropertiesService.getScriptProperties(), h = Math.floor(now.getTime() / 3600e3);
  if (props.getProperty('ZAPPI_HOUR') === String(h)) return;
  props.setProperty('ZAPPI_HOUR', String(h)); zappiCapture_(now, 2);
}

/** Every stored Zappi hour, one row per date+hour (a repeated hour keeps the latest copy). */
function zappiRowsAll_() {
  var sh = sheet_('ZappiHours'), last = sh.getLastRow(), seen = {}, rows = [];
  if (last < 2) return rows;
  sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r) {
    var k = zappiDateKey_(r[0], sh); if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
    var row = { date: k, hr: Number(r[1]), boostKwh: Number(r[2]) || 0, divertKwh: Number(r[3]) || 0 }, id = k + '|' + row.hr;
    if (seen[id] !== undefined) rows[seen[id]] = row; else { seen[id] = rows.length; rows.push(row); }
  });
  return rows;
}

/**
 * Pure: which car a charging session went into, from the cars' battery readings (Tessie or typed, CarLog rows {t, car, soc}).
 * The car whose battery rose most across the session (last reading up to 24 h before its start, first reading up to 12 h after its
 * end), if it rose by 2 % or more; otherwise null (not known). With one charger only one car charges at a time.
 */
function zappiCarOfSession_(startMs, endMs, carRows) {
  var best = null, bestRise = 2 - 1e-9, byCar = {};
  (carRows || []).forEach(function (r) { (byCar[r.car] = byCar[r.car] || []).push(r); });
  Object.keys(byCar).forEach(function (car) {
    var rs = byCar[car], before = null, after = null;
    rs.forEach(function (r) {
      if (r.t <= startMs && r.t >= startMs - 24 * 3600e3 && (!before || r.t > before.t)) before = r;
      if (r.t >= endMs && r.t <= endMs + 12 * 3600e3 && (!after || r.t < after.t)) after = r;
    });
    if (before && after && after.soc - before.soc > bestRise) { bestRise = after.soc - before.soc; best = car; }
  });
  return best;
}

/**
 * Pure: each zappi hour row gets .car ('billy' or 'dad'). Hours with charging that follow each other (gaps under 2 hours) make one
 * session, attributed by zappiCarOfSession_. twoCars false (Dad's car not on yet): every hour is dflt. Unknown sessions: dflt.
 */
function zappiRowsByCar_(rows, carRows, dflt, twoCars) {
  var out = rows.map(function (r) { return Object.assign({}, r, { car: dflt }); });
  if (!twoCars) return out;
  var idx = out.map(function (r, i) { return { i: i, m: Date.UTC(+r.date.slice(0, 4), +r.date.slice(5, 7) - 1, +r.date.slice(8, 10), r.hr), on: r.boostKwh + r.divertKwh > 0.05 }; })
    .filter(function (x) { return x.on; }).sort(function (a, b) { return a.m - b.m; });
  var sessions = [];
  idx.forEach(function (x) { var s = sessions[sessions.length - 1]; if (s && x.m - s.end < 2 * 3600e3) { s.end = x.m + 3600e3; s.rows.push(x.i); } else sessions.push({ start: x.m, end: x.m + 3600e3, rows: [x.i] }); });
  sessions.forEach(function (s) { var c = zappiCarOfSession_(s.start, s.end, carRows) || dflt; s.rows.forEach(function (i) { out[i].car = c; }); });
  return out;
}

/**
 * Pure: only real charges. The zappi logs small amounts with no car plugged in (0.2-0.4 kWh, from 21 Dec 2026; Billy: no car took it), and those were
 * billed to him. Hours with power that follow each other (gaps under 2 hours) are one charge; a charge under ZAPPI_MIN_KWH in all is left out.
 */
var ZAPPI_MIN_KWH = 1;
function zappiRealRows_(rows) {
  var on = (rows || []).map(function (r, i) { return { i: i, k: r.boostKwh + r.divertKwh, m: Date.UTC(+r.date.slice(0, 4), +r.date.slice(5, 7) - 1, +r.date.slice(8, 10), r.hr) }; })
    .filter(function (x) { return x.k > 0; }).sort(function (a, b) { return a.m - b.m; }), ses = [], drop = {};
  on.forEach(function (x) { var s = ses[ses.length - 1]; if (s && x.m - s.end < 2 * 3600e3) { s.end = x.m + 3600e3; s.k += x.k; s.i.push(x.i); } else ses.push({ end: x.m + 3600e3, k: x.k, i: [x.i] }); });
  ses.forEach(function (s) { if (s.k < ZAPPI_MIN_KWH) s.i.forEach(function (i) { drop[i] = 1; }); });
  return (rows || []).filter(function (r, i) { return !drop[i]; });
}

/**
 * Pure: the same rule for a day's picture, so Energy and Money give one figure for the car. carKw: average kW in each half hour, null where unknown.
 * Runs of charging (gaps under 2 hours) under ZAPPI_MIN_KWH in all are taken out. Returns the picture itself when nothing changes.
 */
function dayCarTidy_(p) {
  p = dayCarEdges_(p);
  var c = p && p.carKw; if (!c || !c.length) return p;
  var runs = [], out = c.slice(), cut = 0;
  c.forEach(function (v, i) { v = Number(v) || 0; if (v <= 0) return; var s = runs[runs.length - 1]; if (s && i - s.end <= 4) { s.end = i; s.k += v / 2; s.i.push(i); } else runs.push({ end: i, k: v / 2, i: [i] }); });
  runs.forEach(function (s) { if (s.k < ZAPPI_MIN_KWH) { cut += s.k; s.i.forEach(function (i) { out[i] = 0; }); } });
  if (!(cut > 0)) return p;
  var T = Object.assign({}, p.totals || {}), was = Number(T.carKwh) || 0, now = Math.max(0, Math.round((was - cut) * 100) / 100);
  if (was > 0) {
    if (now < 0.05) { delete T.carKwh; delete T.carFromBatteryKwh; delete T.meterImportKwh; }
    else { T.carKwh = now; if (T.meterImportKwh !== undefined && T.meterImportKwh !== null) T.meterImportKwh = Math.round((T.meterImportKwh - cut) * 100) / 100; }
  }
  return Object.assign({}, p, { carKw: out, totals: T });
}

/** Pure: pictures saved before 25 Dec 2026 split every charging hour evenly, so a 00:30 start looked like midnight. Puts the first and last hour right (carHalves_, Score.gs). */
function dayCarEdges_(p) {
  var c = p && p.carKw; if (!c || c.length !== 48) return p;   // the two days a year the clocks change are left as saved
  var hr = function (j) { return j < 0 || j > 23 ? 0 : ((Number(c[2 * j]) || 0) + (Number(c[2 * j + 1]) || 0)) / 2; }, out = c.slice(), any = false;
  for (var j = 0; j < 24; j++) {
    var a = c[2 * j], b = c[2 * j + 1]; if (typeof a !== 'number' || typeof b !== 'number' || a !== b || !(a > 0)) continue;
    var h = carHalves_(hr(j), hr(j - 1), hr(j + 1)); if (h[0] === h[1]) continue;
    out[2 * j] = Math.round(h[0] * 200) / 100; out[2 * j + 1] = Math.round(h[1] * 200) / 100; any = true;
  }
  return any ? Object.assign({}, p, { carKw: out }) : p;
}

/** The zappi hours that went into Billy's car (Billy pays Dad for these). All of them until Dad's car is on. */
function zappiBillyRows_(rows) {
  rows = zappiRealRows_(rows);
  var dflt = String(prop_('ZAPPI_CAR', 'billy')).toLowerCase() === 'dad' ? 'dad' : 'billy', two = String(prop_('CAR_DAD', 'off')).toLowerCase() === 'on';
  if (!two) return dflt === 'billy' ? rows : [];
  var cr = []; try { cr = carLogRows_(); } catch (e) { cr = []; }
  return zappiRowsByCar_(rows, cr, dflt, true).filter(function (r) { return r.car === 'billy'; });
}

/** What has been paid so far: {date: {kwh, p, t}} summed over the ZappiPaid sheet. */
function zappiPaidMap_() {
  var sh = sheet_('ZappiPaid'), last = sh.getLastRow(), out = {};
  if (last < 2) return out;
  var seen = [];
  sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r) {
    var k = zappiDateKey_(r[0], sh); if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
    // the same day and amount saved twice within two minutes is one payment: the app used to send a slow tap again (7 Dec, and 5, 6, 10 and 13 Dec 2026)
    if (seen.some(function (q) { return q[0] === k && q[1] === Number(r[1]) && q[2] === Number(r[2]) && Math.abs(q[3] - (Number(r[3]) || 0)) < 120e3; })) return;
    seen.push([k, Number(r[1]), Number(r[2]), Number(r[3]) || 0]);
    var o = out[k] = out[k] || { kwh: 0, p: 0, t: 0 }; o.kwh += Number(r[1]) || 0; o.p += Number(r[2]) || 0; o.t = Math.max(o.t, Number(r[3]) || 0);
  });
  return out;
}

/**
 * Pure: of an hour's grid-side charging (boost kWh), how much came out of Dad's house battery. The zappi is outside the inverter's grid sensor, so when
 * Solis sells from the battery while the car charges, the car takes it and Octopus pays Dad nothing (4 Dec 2026, Billy: pay Dad the export price for it
 * so he does not lose out). battAt(hourMs) -> [{ ms, kwh }] for the hour's half hours (what the inverter logged as export that went to the car).
 * That part is priced at the higher of the export price then and the import price (Dad is never worse off than before); the rest at the import price.
 */
function zappiBattSplit_(boostKwh, hourMs, imp, battAt, priceFn) {
  var out = { gridKwh: boostKwh, battKwh: 0, battP: 0 }; if (typeof battAt !== 'function' || !(boostKwh > 0)) return out;
  var hs = battAt(hourMs) || [], tot = 0; hs.forEach(function (x) { tot += Math.max(0, x.kwh || 0); }); if (tot <= 1e-6) return out;
  var take = Math.min(boostKwh, tot);
  hs.forEach(function (x) { var k = take * Math.max(0, x.kwh || 0) / tot; if (k <= 0) return; var e = Number(priceFn(x.ms).exp); out.battKwh += k; out.battP += k * Math.max(imp, isFinite(e) ? e : imp); });
  out.gridKwh = boostKwh - out.battKwh; return out;
}

/** Pure: one entry per day from the hours, with paid and still-owed amounts. priceFn(ms) -> {imp, exp}. battAt as zappiBattSplit_ (optional). */
function zappiLedger_(rows, priceFn, paid, battAt) {
  var days = {};
  function add(d, k, rate, kwh, pence) { if (kwh <= 0) return; var key = k === 'battery' ? k : k + '|' + (Math.round(rate * 10) / 10), o = d.parts[key] = d.parts[key] || { k: k, rate: Math.round(rate * 10) / 10, kwh: 0, p: 0 }; o.kwh += kwh; o.p += pence === undefined ? kwh * rate : pence; if (k === 'battery') o.rate = Math.round(o.p / o.kwh * 10) / 10; }
  rows.forEach(function (r) {
    // the zappi's hours are UTC; each is filed under its UK day (13 Dec 2026: before this, from 29 March the 00:00-01:00 UK hour would land on the day before)
    var m = Date.UTC(+r.date.slice(0, 4), +r.date.slice(5, 7) - 1, +r.date.slice(8, 10), r.hr), dk = typeof localDate_ === 'function' ? localDate_(m) : r.date;
    var d = days[dk] = days[dk] || { date: dk, kwh: 0, p: 0, parts: {} }, pr = priceFn(m);
    var bs = zappiBattSplit_(r.boostKwh, m, pr.imp, battAt, priceFn);
    d.kwh += r.boostKwh + r.divertKwh; d.p += bs.gridKwh * pr.imp + bs.battP + r.divertKwh * pr.exp; add(d, 'grid', pr.imp, bs.gridKwh); add(d, 'battery', 0, bs.battKwh, bs.battP); add(d, 'solar', pr.exp, r.divertKwh);
  });
  return Object.keys(days).sort().map(function (k) {
    var d = days[k], pd = paid && paid[k] ? paid[k] : { kwh: 0, p: 0, t: 0 }, owedKwh = Math.max(0, d.kwh - pd.kwh), owedP = Math.max(0, d.p - pd.p);
    if (owedKwh < 0.051) { owedKwh = 0; owedP = 0; }   // payments are saved to 0.1 kWh, so up to 0.05 can be left over
    var parts = Object.keys(d.parts).map(function (x) { var o = d.parts[x]; return { k: o.k, rate: o.rate, kwh: round_(o.kwh, 2), p: Math.round(o.p) }; }).sort(function (a, b) { return a.k < b.k ? -1 : a.k > b.k ? 1 : a.rate - b.rate; });
    return { date: k, kwh: round_(d.kwh, 1), p: Math.round(d.p), paidKwh: round_(pd.kwh, 1), paidP: Math.round(pd.p), paidAt: pd.t || null, owedKwh: round_(owedKwh, 1), owedP: Math.round(owedP), status: owedKwh === 0 && d.kwh > 0 ? 'paid' : pd.kwh > 0 ? 'part' : 'owed', parts: parts };
  }).filter(function (d) { return d.kwh > 0; });
}

/** Pure: add up the parts of several ledger days into one breakdown (same kind and rate together). */
function zappiPartsTotal_(ledger) {
  var m = {};
  ledger.forEach(function (d) { (d.parts || []).forEach(function (x) { var key = x.k === 'battery' ? x.k : x.k + '|' + x.rate, o = m[key] = m[key] || { k: x.k, rate: x.rate, kwh: 0, p: 0 }; o.kwh += x.kwh; o.p += x.p; }); });
  return Object.keys(m).map(function (k) { var o = m[k]; return { k: o.k, rate: o.k === 'battery' && o.kwh > 0 ? Math.round(o.p / o.kwh * 10) / 10 : o.rate, kwh: round_(o.kwh, 1), p: Math.round(o.p) }; }).sort(function (a, b) { return a.k < b.k ? -1 : a.k > b.k ? 1 : a.rate - b.rate; });
}

/** The charging for the Cars tab: last 7 days, plus every stored day with what is paid and what is owed. null when nothing is stored. */
function zappiWeek_(now) {
  var all = zappiBillyRows_(zappiRowsAll_()); if (!all.length) return null;
  var ms = now.getTime(), from = localDate_(ms - 6 * 86400e3), ctx = scoreCtx_();   // UK days (a UTC row from late on the day before is kept by the filter below and filed by the ledger)
  // The Zappi reports whole hours. An hour that crosses the start or end of a cheap window (00:30 on Go) is priced at the cheaper half, because the charger runs inside the window.
  var priceFn = function (m) { return { imp: Math.min(ctx.rateAt(m), ctx.rateAt(m + 1800e3)), exp: ctx.expAt(m, ms) }; };
  var rows = all.filter(function (r) { return localDate_(Date.UTC(+r.date.slice(0, 4), +r.date.slice(5, 7) - 1, +r.date.slice(8, 10), r.hr)) >= from; }); if (!rows.length) rows = all.slice(-24);
  var battAt = null; try { battAt = carBattAt_(); } catch (eb) { battAt = null; }
  var t = zappiCost_(rows, priceFn, battAt), ledger = zappiLedger_(all, priceFn, zappiPaidMap_(), battAt), owedP = 0, owedKwh = 0, paidP = 0, paidKwh = 0;
  ledger.forEach(function (d) { owedP += d.owedP; owedKwh += d.owedKwh; paidP += d.paidP; paidKwh += Math.min(d.paidKwh, d.kwh); });
  var wk = zappiLedger_(rows, priceFn, null, battAt);
  return { car: String(prop_('ZAPPI_CAR', 'billy')).toLowerCase() === 'dad' ? 'dad' : 'billy', kwh: round_(t.kwh, 1), gridKwh: round_(t.gridKwh, 1), solarKwh: round_(t.solarKwh, 1), gridP: Math.round(t.gridP), solarP: Math.round(t.solarP), totalP: Math.round(t.totalP), from: from,
    days: wk.map(function (d) { return [d.date, d.kwh, d.p]; }), ledger: ledger, owedP: owedP, owedKwh: round_(owedKwh, 1), paidP: paidP, paidKwh: round_(paidKwh, 1), firstDay: ledger.length ? ledger[0].date : null, parts: zappiPartsTotal_(ledger), allKwh: round_(owedKwh + paidKwh, 1) };
}

/** Owner only: mark days as paid ('all' or a list of yyyy-mm-dd). Stores what was owed at that moment. Returns the refreshed Cars model. */
function zappiMarkPaid(dates) {
  requireOwner_();
  var now = new Date(), week = zappiWeek_(now); if (!week) throw new Error('No charging has been read yet');
  var want = dates === 'all' ? null : [].concat(dates || []).map(String);
  if (want) want.forEach(function (d) { if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('Bad date'); });
  var rows = week.ledger.filter(function (d) { return d.owedKwh > 0 && (!want || want.indexOf(d.date) >= 0); }).map(function (d) { return [d.date, d.owedKwh, d.owedP, now.getTime()]; });
  if (!rows.length) return getCars('');
  var sh = sheet_('ZappiPaid'); if (sh.getLastRow() < 1) sh.appendRow(['date_utc', 'kwh_paid', 'pence_paid', 'paid_at_ms']);
  var at = sh.getLastRow() + 1;
  sh.getRange(at, 1, rows.length, 1).setNumberFormat('@'); sh.getRange(at, 1, rows.length, 4).setValues(rows);
  // 18 Dec 2026 (Billy): Dad's phone hears about it, once for each payment (31 Dec): a day paid, undone and paid again isn't told a second time
  var paid = { p: rows.reduce(function (a, r) { return a + Number(r[2]); }, 0), kwh: rows.reduce(function (a, r) { return a + Number(r[1]); }, 0), n: rows.length };
  try {
    var tell = zappiUntold_(rows, week.ledger, parseJson_(prop_('PAID_TOLD'), {}) || {});
    if (tell.length) carPaidNotify_(tell.reduce(function (a, r) { return a + Number(r[2]); }, 0), tell.reduce(function (a, r) { return a + Number(r[1]); }, 0), tell.map(function (r) { return r[0]; }));
  } catch (en) { /* the payment is saved either way */ }
  return Object.assign({}, getCars(''), { paidNow: paid });
}

/** Pure: of the payments just saved, the ones Dad hasn't been told of. told: {date: kWh he was told of before it was undone}. A real top-up (over 0.25 kWh more) is told. */
function zappiUntold_(rows, ledger, told) {
  return rows.filter(function (r) { var d = ledger.filter(function (x) { return x.date === r[0]; })[0], total = Number(r[1]) + (d ? d.paidKwh || 0 : 0); return !(told[r[0]] > 0 && total <= told[r[0]] + 0.25); });
}
/** Owner only: take a day back to unpaid (undo a mistaken tap). */
function zappiUnpay(date) {
  requireOwner_();
  var d = String(date || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('Bad date');
  var sh = sheet_('ZappiPaid'), last = sh.getLastRow();
  try {   // Dad has already been told of this payment: remember it, so paying it again doesn't tell him twice (31 Dec 2026)
    var was = zappiPaidMap_()[d], told = parseJson_(prop_('PAID_TOLD'), {}) || {};
    if (was && was.kwh > 0) { told[d] = Math.max(Number(told[d]) || 0, was.kwh); var ks = Object.keys(told).sort().slice(-60), t2 = {}; ks.forEach(function (k) { t2[k] = told[k]; }); PropertiesService.getScriptProperties().setProperty('PAID_TOLD', JSON.stringify(t2)); }
  } catch (et) { /* only for the notification */ }
  if (last >= 2) { var v = sh.getRange(2, 1, last - 1, 1).getValues(); for (var i = v.length - 1; i >= 0; i--) if (zappiDateKey_(v[i][0], sh) === d) sh.deleteRows(i + 2, 1); }
  return getCars('');
}

/*
 * The zappi's charge mode and what it is doing (read-only, myenergi status), recorded every reading from 23:30 to 06:30 and every half hour
 * otherwise, so the app can show which mode it charged in overnight (Eco only adds spare power to its 1.4 kW minimum; Fast takes up to 7.4 kW).
 */
var ZAPPI_MODES = { 1: 'Fast', 2: 'Eco', 3: 'Eco+', 4: 'Stopped' }, ZAPPI_STATES = { 1: 'paused', 3: 'charging', 4: 'boosting', 5: 'complete' };

/** Pure: the zappi's status from a myenergi reply. */
function zappiStatusParse_(j) {
  var z = j && j.zappi && j.zappi[0]; if (!z) return null;
  return { mode: ZAPPI_MODES[Number(z.zmo)] || ('mode ' + z.zmo), zmo: Number(z.zmo), state: ZAPPI_STATES[Number(z.sta)] || ('state ' + z.sta), plug: String(z.pst || ''),
    chargeW: Number(z.div) || 0, gridW: z.grd === undefined ? null : Number(z.grd), boostKwh: z.tbk === undefined ? null : Number(z.tbk) };
}

function zappiStatusSafe_() {
  try {
    if (!String(prop_('ZAPPI_KEY', '') || '').trim()) return;
    var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), h = Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'H')) + Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'm')) / 60;
    var night = h >= 23.5 || h < 6.5, gap = night ? 8 * 60e3 : 28 * 60e3;
    if (now - Number(p.getProperty('ZAPPI_STATUS_AT') || 0) < gap) return;
    p.setProperty('ZAPPI_STATUS_AT', String(now));
    var st = zappiStatusParse_(zappiGet_('/cgi-jstatus-Z')); if (!st) return;
    var sh = sheet_('ZappiStatus'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'mode', 'state', 'plug', 'charge_w', 'grid_w', 'boost_kwh']);
    sh.appendRow([new Date(now), st.mode, st.state, st.plug, st.chargeW, st.gridW === null ? '' : st.gridW, st.boostKwh === null ? '' : st.boostKwh]);
    p.setProperty('ZAPPI_STATUS', JSON.stringify(Object.assign({ t: now }, st)));
  } catch (e) { /* the hourly kWh still come through */ }
}

/** Pure: last night's charging (22:00 to 07:00) from status rows [{t, mode, state, chargeW}]: the modes seen while plugged in, and its charge rate. */
function zappiNight_(rows, nightStartMs) {
  var a = nightStartMs - 2 * 3600e3, b = nightStartMs + 7 * 3600e3, seen = {}, n = 0, w = 0, mx = 0;
  rows.forEach(function (r) { if (r.t < a || r.t > b) return; seen[r.mode] = (seen[r.mode] || 0) + 1; if (r.chargeW > 50) { n++; w += r.chargeW; if (r.chargeW > mx) mx = r.chargeW; } });
  var modes = Object.keys(seen).sort(function (x, y) { return seen[y] - seen[x]; });
  return modes.length ? { modes: modes, avgW: n ? Math.round(w / n) : 0, maxW: Math.round(mx), samples: n } : null;
}

/** For the Cars page: the zappi now, and last night. */
function zappiStatusView_(now) {
  var p = PropertiesService.getScriptProperties(), cur = parseJson_(p.getProperty('ZAPPI_STATUS'), null), rows = [];
  try { rows = tailRows_('ZappiStatus', 7, 200).map(function (r) { return { t: r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime(), mode: String(r[1]), state: String(r[2]), chargeW: Number(r[4]) || 0 }; }); } catch (e) { rows = []; }
  var ds = localDate_(now), start = dayStartMs_(ds); if (now < start + 5.5 * 3600e3) start = dayStartMs_(localDate_(now - 24 * 3600e3));
  return { now: cur, night: zappiNight_(rows, start), nightDate: localDate_(start + 3600e3) };
}


/**
 * Pure: the car's expected charging for the planner. rows: zappi hours [{date, hr (UTC), boostKwh, divertKwh}] for recent days; status: the latest zappi
 * status {t, plug, chargeW} or null; nowMs. Learns the usual night (00:00-07:00 local) from nights the car charged (2 kWh or more) in the last 14 days,
 * and how often it charges. Tonight counts as certain when the car is plugged in or charging, as unlikely when the zappi says it is unplugged during the
 * night, and otherwise at the usual rate. Returns { at(slotMs) -> kW, nightKwh, chance, nights, basis } or null when there is nothing to learn from.
 */
/**
 * How much the car needs tonight, from its battery % and charge limit (Tessie): (limit - battery) x grid kWh per 1%.
 * The grid kWh per 1% is learned from nights the zappi charged while Tessie watched the battery rise (charger losses included);
 * until there are 2 such nights it uses 0.8 (a 72 kWh battery charged at about 90%). null when Tessie has nothing recent (12 hours).
 */
var CAR_KWH_PER_PCT = 0.8;
function carNeedFrom_(tess, perPct, nowMs) {
  if (!tess || tess.soc === null || tess.soc === undefined || !tess.limit || nowMs - tess.t > 12 * 3600e3) return null;
  var k = perPct && perPct.k ? perPct.k : CAR_KWH_PER_PCT, gap = Math.max(0, Number(tess.limit) - Number(tess.soc));
  return { kwh: Math.round(gap * k * 10) / 10, soc: Number(tess.soc), limit: Number(tess.limit), k: k, learned: !!(perPct && perPct.k) };
}
/** Pure: grid kWh per 1% of the car's battery, from zappi night hours and the CarLog battery readings. { k, nights } with k null until 2 good nights. */
function carKwhPerPct_(zrows, carRows, hourOf) {
  var hr = hourOf || function (ms) { return new Date(ms).getUTCHours(); }, nights = {};
  zrows.forEach(function (r) {
    var p = r.date.split('-'), ms = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]), r.hr), h = hr(ms); if (h >= 7) return;
    var key = ms - h * 3600e3; nights[key] = (nights[key] || 0) + (r.boostKwh || 0) + (r.divertKwh || 0);
  });
  var log = carRows.slice().sort(function (a, b) { return a.t - b.t; }), ks = [];
  Object.keys(nights).forEach(function (key) {
    var m = Number(key), kwh = nights[key]; if (kwh < 3) return;
    var before = null, after = null;
    log.forEach(function (c) { if (c.t >= m - 6 * 3600e3 && c.t <= m + 0.5 * 3600e3) before = c; if (!after && c.t >= m + 5.5 * 3600e3 && c.t <= m + 10 * 3600e3) after = c; });
    if (!before || !after || (before.odo !== null && after.odo !== null && before.odo !== '' && after.odo !== '' && Math.abs(after.odo - before.odo) > 1)) return;   // driven in between: no good
    var d = after.soc - before.soc; if (d < 5) return;
    var k = kwh / d; if (k >= 0.5 && k <= 1.3) ks.push({ m: m, k: k });
  });
  ks.sort(function (a, b) { return b.m - a.m; }); ks = ks.slice(0, 10).map(function (x) { return x.k; }).sort(function (a, b) { return a - b; });
  return { k: ks.length >= 2 ? Math.round(ks[Math.floor(ks.length / 2)] * 1000) / 1000 : null, nights: ks.length };
}
/** The hours a car may charge overnight, 22:00 to 07:00, so a cheap window that starts at 23:00 or 23:30 is seen whole (24 Dec 2026; it was 00:00 to 07:00, enough for Go). Hour of the day -> 0 (22:00) to 8 (06:00), or 9 and over by day. */
var CAR_NIGHT_H = 9;
function carHourIx_(h) { return (Math.floor(h + 1e-6) + 2) % 24; }
/** Pure: spread kWh over the night hours the car usually charges in (or midnight to 6 when nothing is known), at most 7.2 kWh an hour, half that in the hours either end. prof: 9 hours from 22:00. */
function carSpread_(kwh, prof) {
  var out = [0, 0, 0, 0, 0, 0, 0, 0, 0], hours = [], tot = prof.reduce(function (a, b) { return a + b; }, 0);
  for (var h = 0; h < CAR_NIGHT_H; h++) if (tot > 1 ? prof[h] > 0.1 * Math.max.apply(null, prof) : (h >= 2 && h <= 7)) hours.push(h);
  var left = kwh;
  hours.forEach(function (h, i) { var cap = tot > 1 ? 7.2 : (h === 2 || h === 7 ? 3.6 : 7.2); if (tot > 1 && (i === 0 || i === hours.length - 1)) cap = Math.max(cap / 2, Math.min(cap, prof[h] * 1.2)); var x = Math.min(cap, left); out[h] = x; left -= x; });
  return out;
}

/** For carPlanFrom_: is this half hour on the cheap rate? Remembered, as a replay asks thousands of times. */
function carCheapFn_() {
  var seen = {};
  return function (ms) { var k = Math.floor(ms / 1800e3); if (seen[k] === undefined) { var d = new Date(k * 1800e3); seen[k] = importRate_(d) <= tariffAt_(localDate_(k * 1800e3)).night + 0.01; } return seen[k]; };
}

/**
 * cheap(ms): is that half hour on the cheap rate (optional). 24 Dec 2026, found by comparing Helm with Predbat:
 *  - The usual night is kept by the hour, but was looked up with half hours too (1.5), found nothing and read as "no car". So Helm saw the car stop every other half
 *    hour and planned to sell in the gaps, into the car.
 *  - One night still charging at 06:00 made the average say "a little at 06:00" every day, and Helm sold battery power to a car that wasn't there, at the day rate's
 *    value. The car charges on the cheap rate, so nothing is expected outside it, and the first and last hours' charge falls in the cheap half.
 */
function carPlanFrom_(rows, status, nowMs, hourOf, need, cheap) {
  var hr = hourOf || function (ms) { return new Date(ms).getUTCHours(); };
  var days = {}, from = nowMs - 14 * 86400e3, dNow = new Date(nowMs).toISOString().slice(0, 10), xm = typeof xmasDay_ === 'function' && !xmasDay_(dNow);
  if (xm) for (var g = 1, k0 = 0; g <= 28 && k0 < 14; g++) { if (!xmasDay_(new Date(nowMs - g * 86400e3).toISOString().slice(0, 10))) k0++; from = nowMs - g * 86400e3; }   // 14 ordinary nights: Christmas is left out
  rows.forEach(function (r) {
    if (xm && xmasDay_(r.date)) return;
    var p = r.date.split('-'), ms = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]), r.hr); if (ms < from || ms >= nowMs) return;
    var h = carHourIx_(hr(ms)); if (h >= CAR_NIGHT_H) return;
    var key = Math.floor((ms - h * 3600e3) / 86400e3); days[key] = days[key] || { kwh: 0, byH: [0, 0, 0, 0, 0, 0, 0, 0, 0] };
    var k = (r.boostKwh || 0) + (r.divertKwh || 0); days[key].kwh += k; days[key].byH[h] += k;
  });
  var hNow = carHourIx_(hr(nowMs)); if (hNow < 2) delete days[Math.floor((nowMs - hNow * 3600e3) / 86400e3)];   // tonight has hardly begun: not yet a night without a charge
  var keys = Object.keys(days); if (keys.length < 3) return null;
  var charged = keys.filter(function (k) { return days[k].kwh >= 2; }), prof = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  charged.forEach(function (k) { for (var h = 0; h < CAR_NIGHT_H; h++) prof[h] += days[k].byH[h] / charged.length; });
  var chance = charged.length / keys.length, basis = 'usual (' + charged.length + ' of the last ' + keys.length + ' nights)';
  var fresh = status && nowMs - status.t < 60 * 60e3, plug = fresh ? String(status.plug || '') : '';
  if (/^(B1|B2|C1|C2)$/.test(plug)) { chance = 1; basis = 'plugged in now'; }
  else if (plug === 'A' && hNow < CAR_NIGHT_H) { chance = 0; basis = 'unplugged tonight'; }
  var night = prof.reduce(function (a, b) { return a + b; }, 0), use = prof, needTxt = null;
  if (need) {   // the car's own battery says how much it needs: same hours, that amount
    use = carSpread_(need.kwh, prof);
    needTxt = need.kwh < 0.5 ? 'battery ' + need.soc + '%, already at its ' + need.limit + '% limit' : 'needs ' + need.kwh + ' kWh (battery ' + need.soc + '% to ' + need.limit + '%)';
    basis += '; ' + needTxt;
  }
  return {
    chance: chance, nightKwh: night, nights: charged.length, basis: basis, needKwh: need ? need.kwh : null,
    at: function (ms) {   // average kW in that half hour
      if (ms - nowMs > 24 * 3600e3) return 0; var h = carHourIx_(hr(ms)); if (h >= CAR_NIGHT_H) return 0;
      if (typeof cheap !== 'function') return chance * use[h];   // kWh in that hour = average kW across it
      var other = Math.floor(ms / 1800e3) % 2 ? ms - 1800e3 : ms + 1800e3;
      if (!cheap(ms)) return 0;
      return chance * (cheap(other) ? use[h] : Math.min(7.4, 2 * use[h]));
    }
  };
}

/** The car's expected charging for the live plan (null when the zappi is not set up or the inverter can see it). */
function carPlan_(nowMs) {
  try {
    if (!String(prop_('ZAPPI_KEY', '') || '').trim() || String(prop_('ZAPPI_SEEN', '')) === 'true') return null;
    var P = PropertiesService.getScriptProperties(), rows = zappiRowsAll_(), hf = function (ms) { return hourOf_(new Date(ms)); }, need = null;
    try {
      var tess = parseJson_(P.getProperty('TESSIE_NOW_billy'), null);
      if (tess) {
        var per = parseJson_(P.getProperty('CAR_KWH_PER_PCT'), null);
        if (!per || nowMs - per.at > 24 * 3600e3) {
          var cl = []; lastRows_('CarLog', 4, nowMs - 30 * 86400e3).forEach(function (r) { if (String(r[1]) === 'billy') cl.push({ t: Number(r[0]), soc: Number(r[2]), odo: r[3] === '' ? null : Number(r[3]) }); });
          per = carKwhPerPct_(rows, cl, hf); per.at = nowMs; P.setProperty('CAR_KWH_PER_PCT', JSON.stringify(per));
        }
        need = carNeedFrom_(tess, per, nowMs);
      }
    } catch (et) { need = null; }
    return carPlanFrom_(rows, parseJson_(P.getProperty('ZAPPI_STATUS'), null), nowMs, hf, need, carCheapFn_());
  } catch (e) { return null; }
}


/* Car charging that came out of Dad's house battery, per half hour (the inverter logged it as export; carOutsideCt_ moves it to toCarKwh).
 * Saved when a day is scored, in the CarFromBattery tab: date, day start (ms), 48 kWh as JSON. */
function carBattOf_(slots) {
  var any = false, kwh = (slots || []).map(function (s) { var v = Math.round((s.toCarKwh || 0) * 1000) / 1000; if (v > 0) any = true; return [s.t, v]; });
  return any ? kwh.filter(function (x) { return x[1] > 0; }) : null;
}
function carBattSave_(dateStr, pairs) {
  var sh = sheet_('CarFromBattery'); if (sh.getLastRow() === 0) sh.appendRow(['date', 'slots_json']);
  var last = sh.getLastRow(), at = -1;
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, i) { if (String(r[0]).replace(/^'/, '') === dateStr) at = i + 2; });
  var row = ["'" + dateStr, JSON.stringify(pairs || [])];
  if (at > 0) sh.getRange(at, 1, 1, 2).setValues([row]); else sh.appendRow(row);
}
/** hourMs -> [{ ms, kwh }] from the CarFromBattery tab (all days). */
function carBattAt_() {
  var sh = sheet_('CarFromBattery'), last = sh.getLastRow(), byHour = {};
  if (last >= 2) sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (r) {
    (parseJson_(r[1], []) || []).forEach(function (x) { var h = Math.floor(Number(x[0]) / 3600e3) * 3600e3; (byHour[h] = byHour[h] || []).push({ ms: Number(x[0]), kwh: Number(x[1]) || 0 }); });
  });
  return function (hourMs) { return byHour[hourMs] || []; };
}
/** One-off, one day per reading: the days already scored before this was saved (the car's charging nights from late November). */
function carBattBackfill_() {
  var p = PropertiesService.getScriptProperties(), st = parseJson_(p.getProperty('CARBATT_FILL'), null); if (st && st.done) return;
  if (!st) {
    var days = {}; zappiRowsAll_().forEach(function (r) { if (r.boostKwh > 0.05) days[r.date] = 1; });
    var today = localDate_(new Date().getTime()); st = { todo: Object.keys(days).filter(function (d) { return d < today; }).sort(), done: false };
  }
  var d = st.todo.shift();
  if (d) { st.n = (st.n || 0) + 1; try { var start = dayStartMs_(d), inp = dayInputs_(start, nextDayStartMs_(start)), cb = carBattOf_(inp.act.slots); carBattSave_(d, cb || []); } catch (e) { log_('WARN', 'Car from battery ' + d + ': ' + String(e.message).slice(0, 100)); } }
  if (!st.todo.length) { st.done = true; if (st.n) log_('INFO', 'Billy\'s charging: the nights the car took power from Dad\'s battery are now priced at the export price.'); }
  p.setProperty('CARBATT_FILL', JSON.stringify(st));
}

/**
 * Billy's car charging by LOCAL day, for the Results tab: { 'yyyy-mm-dd': { kwh, p, gridNightKwh, gridDayKwh, gridP, battKwh, battP, solarKwh, solarP,
 * expOverP, spans: [[fromMs, toMs]] } }. Priced exactly as the Cars tab prices it (grid at the import rate, battery at the higher of the export and import
 * price, solar at the export price). expOverP: what the inverter counted as export but the car took (battery and solar), at the export price.
 * Only Billy's car's sessions (with Dad's car on, each session goes to the car whose battery rose: zappiRowsByCar_). Null when the only car on the charger is Dad's.
 */
function carByLocalDay_(nowMs) {
  var rows = zappiBillyRows_(zappiRowsAll_());
  if (!rows.length) return String(prop_('ZAPPI_CAR', 'billy')).toLowerCase() === 'dad' && String(prop_('CAR_DAD', 'off')).toLowerCase() !== 'on' ? null : {};
  var ctx = scoreCtx_(), battAt = null; try { battAt = carBattAt_(); } catch (eb) { battAt = null; }
  var priceFn = function (m) { return { imp: Math.min(ctx.rateAt(m), ctx.rateAt(m + 1800e3)), exp: ctx.expAt(m, nowMs) }; };
  return carDaysFrom_(rows, priceFn, battAt, function (d) { return tariffAt_(d).night; });
}

/** Pure: the work of carByLocalDay_. nightOf(date) -> the cheap rate that day, p/kWh. */
function carDaysFrom_(rows, priceFn, battAt, nightOf) {
  var out = {};
  rows.forEach(function (r) {
    if (!(r.boostKwh + r.divertKwh > 0)) return;
    var m = Date.UTC(+r.date.slice(0, 4), +r.date.slice(5, 7) - 1, +r.date.slice(8, 10), r.hr), d = localDate_(m), pr = priceFn(m), bs = zappiBattSplit_(r.boostKwh, m, pr.imp, battAt, priceFn);
    var o = out[d] = out[d] || { kwh: 0, p: 0, gridNightKwh: 0, gridDayKwh: 0, gridP: 0, battKwh: 0, battP: 0, solarKwh: 0, solarP: 0, expOverP: 0, hours: [] };
    var night = pr.imp <= nightOf(d) + 0.01, e = isFinite(Number(pr.exp)) ? Number(pr.exp) : 0;
    o.kwh += r.boostKwh + r.divertKwh; if (night) o.gridNightKwh += bs.gridKwh; else o.gridDayKwh += bs.gridKwh;
    o.gridP += bs.gridKwh * pr.imp; o.battKwh += bs.battKwh; o.battP += bs.battP; o.solarKwh += r.divertKwh; o.solarP += r.divertKwh * e;
    o.expOverP += (bs.battKwh + r.divertKwh) * e; o.p = o.gridP + o.battP + o.solarP;
    if (r.boostKwh + r.divertKwh > 0.05) o.hours.push(m);
  });
  Object.keys(out).forEach(function (d) {
    var o = out[d], hs = o.hours.sort(function (a, b) { return a - b; }), spans = [];
    hs.forEach(function (m) { var s = spans[spans.length - 1]; if (s && m - s[1] < 1) s[1] = m + 3600e3; else spans.push([m, m + 3600e3]); });
    o.spans = spans; delete o.hours;
    ['kwh', 'gridNightKwh', 'gridDayKwh', 'battKwh', 'solarKwh'].forEach(function (k) { o[k] = round_(o[k], 2); });
    ['p', 'gridP', 'battP', 'solarP', 'expOverP'].forEach(function (k) { o[k] = round_(o[k], 1); });
  });
  return out;
}

/**
 * Pure: splits each Results day into Dad's share and Billy's car, and says why a day of Dad's cost clearly more than usual. rows are the log rows
 * (actual_bill_p = energy bought + standing charge, export_p = export paid, src 'meter' when the Octopus meter's import is used: that includes the car,
 * because the zappi is on Dad's meter; 'inverter' when it is not in yet: the inverter does not see the car). car from carByLocalDay_, heater
 * { date: { kwh, p } } from the summerhouse heater's plug. Adds r.car, r.dad_p (Dad's share after export), r.parts and, on a dear day, r.why.
 */
function logSplit_(rows, car, heater, tariffOf) {
  var r2 = function (v) { return Math.round(v * 10) / 10; };
  rows.forEach(function (r) {
    if (r.actual_bill_p === null || r.actual_bill_p === undefined) return;
    var c = car && car[r.date], meter = r.src === 'meter', t = tariffOf(r.date), net = r.actual_bill_p - (r.export_p || 0);
    var imp = Number(r.import_kwh), ch = Number(r.import_cheap_kwh), st = standingAt_(r.date);
    var nightKwh = isFinite(ch) ? ch : null, dayKwh = isFinite(imp) && isFinite(ch) ? imp - ch : null, exportP = r.export_p || 0, creditP = 0;
    if (c) {
      if (meter) { if (nightKwh !== null) nightKwh = Math.max(0, nightKwh - c.gridNightKwh); if (dayKwh !== null) dayKwh = Math.max(0, dayKwh - c.gridDayKwh); }
      // 21 Dec 2026: export_p already leaves out what went into the car (the Daily row since 2 Dec, and Octopus's export meter), so it is not taken off again here
      creditP = c.battP + c.solarP;
      r.car = { kwh: c.kwh, p: Math.round(c.p), spans: c.spans, gridKwh: round_(c.gridNightKwh + c.gridDayKwh, 1), gridP: r2(c.gridNightKwh * t.night + c.gridDayKwh * t.day), dayKwh: round_(c.gridDayKwh, 1), battKwh: round_(c.battKwh, 1), solarKwh: round_(c.solarKwh, 1) };
      r.dad_p = r2(meter ? net - c.p : net - creditP);
    } else r.dad_p = r2(net);
    var h = heater && heater[r.date];
    r.parts = { nightKwh: nightKwh === null ? null : round_(nightKwh, 1), nightP: nightKwh === null ? null : r2(nightKwh * t.night), dayKwh: dayKwh === null ? null : round_(dayKwh, 1), dayP: dayKwh === null ? null : r2(dayKwh * t.day),
      standingP: r2(st), exportP: r2(exportP), creditP: r2(creditP), heaterKwh: h ? round_(h.kwh, 1) : null, heaterP: h ? r2(h.p) : null,
      houseKwh: isFinite(Number(r.load_kwh)) && r.load_kwh !== '' ? round_(Number(r.load_kwh) - (h ? h.kwh : 0), 1) : null, pvKwh: isFinite(Number(r.pv_kwh)) && r.pv_kwh !== '' ? round_(Number(r.pv_kwh), 1) : null };
  });
  // a dear day: Dad's share well above the usual (the middle value of the 14 days before it, at least 3 of them; an average would be pulled about by
  // the odd day of big night selling)
  var good = rows.filter(function (r) { return (r.status === 'ok' || r.status === 'history') && r.dad_p !== undefined && r.parts; });
  good.forEach(function (r, i) {
    var base = good.slice(Math.max(0, i - 14), i); if (base.length < 3) return;
    var med = function (v) { v = v.slice().sort(function (a, b) { return a - b; }); var n = v.length; return n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2; };
    var avg = function (k) { var v = base.filter(function (b) { return b.parts[k] !== null && b.parts[k] !== undefined; }).map(function (b) { return b.parts[k]; }); return v.length >= 3 ? med(v) : null; };
    var avgDad = med(base.map(function (b) { return b.dad_p; })), over = r.dad_p - avgDad;
    if (!(over > Math.max(30, 0.2 * Math.abs(avgDad)))) return;
    var P = r.parts, drivers = [], ctx = [];
    function drv(label, p, detail) { if (p !== null && p > 5) drivers.push({ label: label, p: Math.round(p), detail: detail }); }
    var aD = avg('dayP'), aN = avg('nightP'), aE = avg('exportP'), aC = avg('creditP'), aDk = avg('dayKwh'), aNk = avg('nightKwh');
    if (aD !== null && P.dayP !== null) drv(tariffOf(r.date).day - tariffOf(r.date).night > 0.05 ? 'Bought at the day rate' : 'Bought, at one price all day', P.dayP - aD, round_(P.dayKwh, 1) + ' kWh, usually ' + round_(aDk, 1));
    if (aN !== null && P.nightP !== null) drv('Bought at the night rate', P.nightP - aN, round_(P.nightKwh, 1) + ' kWh, usually ' + round_(aNk, 1));
    if (aE !== null) drv('Less paid for export', aE - P.exportP, Math.round(P.exportP) + 'p, usually ' + Math.round(aE) + 'p');
    if (aC !== null) drv('Less paid by Billy for battery and solar power', aC - P.creditP, Math.round(P.creditP) + 'p, usually ' + Math.round(aC) + 'p');
    drivers.sort(function (a, b) { return b.p - a.p; });
    var rest = over - drivers.reduce(function (a, x) { return a + x.p; }, 0);
    if (rest > 15) drivers.push({ label: 'Other, smaller differences', p: Math.round(rest), detail: 'export, standing charge and a usual day being a mix of days' });
    var aH = avg('heaterKwh'), aHp = avg('heaterP'), aL = avg('houseKwh'), aPv = avg('pvKwh');
    if (P.heaterKwh !== null && aH !== null && (P.heaterKwh - aH > 0.5 || P.heaterP - aHp > 10)) ctx.push({ label: 'Summerhouse heater', text: round_(P.heaterKwh, 1) + ' kWh (' + Math.round(P.heaterP) + 'p), usually ' + round_(aH, 1) + ' kWh (' + Math.round(aHp) + 'p)' });
    if (P.houseKwh !== null && aL !== null && P.houseKwh - aL > 1) ctx.push({ label: 'Rest of the house', text: round_(P.houseKwh, 1) + ' kWh, usually ' + round_(aL, 1) });
    if (P.pvKwh !== null && aPv !== null && aPv - P.pvKwh > 1) ctx.push({ label: 'Solar', text: round_(P.pvKwh, 1) + ' kWh, usually ' + round_(aPv, 1) });
    r.why = { avgP: Math.round(avgDad), overP: Math.round(over), days: base.length, drivers: drivers, context: ctx };
  });
  return rows;
}

/** The summerhouse heater's use and cost by day, from its plug: { date: { kwh, p } }. */
function heaterByDay_(from, to) {
  // 13 Dec 2026: the same measured days the summerhouse uses (hourly kWh split by the 5-minute power), so the Results tab and the Summerhouse
  // card can never disagree. Priced there too (31 Dec 2026).
  var X = shPlugExactDays_(from, to), out = {};
  Object.keys(X).forEach(function (d) { out[d] = { kwh: round_(X[d].kwh, 2), p: X[d].p }; });
  return out;
}
