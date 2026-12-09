/**
 * Solis.gs - READ-ONLY access to the Solis Cloud API.
 * There are deliberately no functions here that write settings. Shadow mode
 * cannot change anything on the inverter. Control comes later, in a separate
 * file, behind guard rails.
 *
 * Signing: HMAC-SHA1 over "POST\n<Content-MD5>\n<Content-Type>\n<Date>\n<path>",
 * Authorization header "API <keyId>:<signature>".
 */

// READ-ONLY LOCK. Every Solis request goes through solisPost_, and this list is the only thing it will
// send. Control paths (/v2/api/control and anything else) are refused here, before any network call.
// There is no write code in this project; this is the second safeguard in case some is added later.
var SOLIS_READ_PATHS = ['/v1/api/inverterList', '/v1/api/inverterDetail', '/v1/api/stationDetail', '/v1/api/userStationList', '/v1/api/inverterDay', '/v2/api/atRead'];   // atRead reads one setting (Control.gs: once a day, to see whether control access has been granted)

/**
 * Solis signs the Content-Type into the request signature, and the live server wants plain 'application/json'
 * (the PDF spec says ';charset=UTF-8', which it rejects with 403 "wrong sign"). We try plain first and, only on "wrong sign",
 * the other form once, and remember whichever works in SOLIS_CTYPE. Both attempts are the same read-only request.
 */
var SOLIS_CTYPES = ['application/json', 'application/json;charset=UTF-8'];

function solisPost_(path, bodyObj) {
  if (SOLIS_READ_PATHS.indexOf(path) < 0)
    throw new Error('READ-ONLY lock: ' + path + ' is not an allowed Solis path. Shadow mode never writes to the inverter.');
  var keyId = prop_('SOLIS_KEY_ID'), secret = prop_('SOLIS_KEY_SECRET');
  if (!keyId || !secret) throw new Error('Set SOLIS_KEY_ID and SOLIS_KEY_SECRET in Script Properties');
  var body = JSON.stringify(bodyObj || {});
  var md5 = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, body, Utilities.Charset.UTF_8));
  var base = prop_('SOLIS_PROXY_URL', CONFIG.solisBase);  // set SOLIS_PROXY_URL if Apps Script cannot reach port 13333
  var remembered = prop_('SOLIS_CTYPE'), tries = remembered ? [remembered] : SOLIS_CTYPES.slice(), text = '', code = 0;
  for (var i = 0; i < tries.length; i++) {
    var ctype = tries[i], date = Utilities.formatDate(new Date(), 'GMT', "EEE, d MMM yyyy HH:mm:ss 'GMT'");
    var canon = ['POST', md5, ctype, date, path].join('\n');
    var sig = Utilities.base64Encode(Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_1, canon, secret));
    var res = UrlFetchApp.fetch(base + path, {
      method: 'post', contentType: ctype, payload: body, muteHttpExceptions: true,
      headers: { 'Content-MD5': md5, 'Date': date, 'Authorization': 'API ' + keyId + ':' + sig,
                 'X-Proxy-Token': prop_('SOLIS_PROXY_TOKEN', '') }
    });
    code = res.getResponseCode(); text = res.getContentText();
    if (code === 200) { if (!remembered && SOLIS_CTYPES.length > 1) PropertiesService.getScriptProperties().setProperty('SOLIS_CTYPE', ctype); break; }
    if (!(code === 403 && /wrong sign/i.test(text)) || i === tries.length - 1) break;   // only a signature mismatch is worth the other form
  }
  if (code !== 200) throw new Error('Solis HTTP ' + code + ': ' + text.slice(0, 300) + (code === 403 && /wrong sign/i.test(text) ? ' (Check the KeyID and KeySecret were pasted exactly, with no extra characters.)' : ''));
  var json = JSON.parse(text);
  if (!json.success) throw new Error('Solis API: ' + (json.msg || text.slice(0, 300)));
  return json.data;
}

/** First thing to run after adding keys: lists your inverters and shows the raw fields. */
function testSolis() {
  var list = solisPost_('/v1/api/inverterList', { pageNo: 1, pageSize: 20 });
  var recs = (list.page && list.page.records) || list.records || [];
  Logger.log('Inverters found: ' + recs.length);
  recs.forEach(function (r) { Logger.log('sn=' + r.sn + ' id=' + r.id + ' station=' + r.stationName); });
  if (recs.length) {
    var d = solisPost_('/v1/api/inverterDetail', { sn: recs[0].sn });
    Logger.log(JSON.stringify(d));
    rawSheet_().appendRow([new Date(), JSON.stringify(d)]);
    Logger.log('Mapped reading: ' + JSON.stringify(mapDetail_(d)));
  }
}

function readSolis_() {
  var sn = prop_('SOLIS_INVERTER_SN');
  if (!sn) throw new Error('Set SOLIS_INVERTER_SN in Script Properties (run testSolis to see it)');
  var d = solisPost_('/v1/api/inverterDetail', { sn: sn });
  return { raw: d, m: mapDetail_(d) };
}

// Field names differ between inverter families and API versions, so each value is
// looked up under several likely names. The first real response (see Raw sheet)
// confirms which ones match; unmatched values stay blank and are listed by testSolis.
function num_(d, names) {
  for (var i = 0; i < names.length; i++) {
    var v = d[names[i]];
    if (v !== undefined && v !== null && v !== '') {
      var n = Number(v);
      if (!isNaN(n)) return { v: n, unit: d[names[i] + 'Str'] || '' };
    }
  }
  return null;
}
function kw_(d, names) {
  var r = num_(d, names); if (!r) return null;
  return r.unit === 'W' ? r.v / 1000 : (r.unit === 'MW' ? r.v * 1000 : r.v);
}
function kwh_(d, names) {
  var r = num_(d, names); if (!r) return null;
  return r.unit === 'Wh' ? r.v / 1000 : (r.unit === 'MWh' ? r.v * 1000 : r.v);
}
function neg_(v) { return v === null || v === undefined ? v : (v === 0 ? 0 : -v); }
function mapDetail_(d) {
  var soc = num_(d, ['batteryCapacitySoc', 'socDischargeSet', 'soc']);
  // Solar now: this hybrid reports dcPac as 0 all day (found 30 Nov 2026), so add up the two panel strings when they are there.
  var p1 = kw_(d, ['pow1', 'pv1Power', 'pPv1']), p2 = kw_(d, ['pow2', 'pv2Power', 'pPv2']), dc = kw_(d, ['dcPac', 'pvPower', 'pac1']);
  var pv = (p1 !== null || p2 !== null) && !(dc > 0) ? Math.round(((p1 || 0) + (p2 || 0)) * 1000) / 1000 : dc;
  return {
    socPct: soc ? soc.v : null,
    pvKw: pv,
    acKw: kw_(d, ['pac']),
    loadKw: kw_(d, ['familyLoadPower', 'homeLoadPower']),
    gridKw: neg_(kw_(d, ['psum', 'pSum'])),                 // Solis reports the meter power positive when SELLING; the app everywhere else uses positive = buying, so flip it (confirmed 29 Nov 2026: showed 'importing' while exporting)
    battKw: kw_(d, ['batteryPower', 'storageBatteryPower']), // + charging, - discharging (checked 5 Dec 2026 against the charge/discharge counters: 266 readings, no exceptions)
    pvTodayKwh: kwh_(d, ['eToday', 'dailyEnergy']),
    importTodayKwh: kwh_(d, ['gridPurchasedTodayEnergy', 'homeGridTodayEnergy']),
    exportTodayKwh: kwh_(d, ['gridSellTodayEnergy', 'gridFeedTodayEnergy']),
    loadTodayKwh: kwh_(d, ['homeLoadTodayEnergy', 'familyLoadTodayEnergy']),
    chargeTodayKwh: kwh_(d, ['batteryTodayChargeEnergy', 'batteryChargeTodayEnergy']),
    dischargeTodayKwh: kwh_(d, ['batteryTodayDischargeEnergy', 'batteryDischargeTodayEnergy']),
    dataMs: Number(d && d.dataTimestamp) > 1.5e12 ? Number(d.dataTimestamp) : null   // when the inverter itself took this reading (SolisCloud can hand back old data if the logger drops off)
  };
}
