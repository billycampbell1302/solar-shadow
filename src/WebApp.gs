/**
 * WebApp.gs - the dashboard. Deploy as a web app: execute as you, access only you.
 * READ-ONLY: the page only shows readings, plans and scores. It has no buttons that change anything.
 */
/**
 * Access: deploy as "Execute as me" and "Anyone with a Google account".
 *  - The owner (Billy, recognised by his Google sign-in) sees everything, including the Setup tab.
 *  - Anyone else needs the private view link (?k=...), which the owner creates in Settings. It shows the dashboard only: no keys, no buttons.
 *  - Everyone else gets a blank "not available" page.
 */
var REQ_OWNER_ = false; // true only for the current request when the phone-site owner key was supplied
function isOwner_() {
  if (REQ_OWNER_) return true;
  try {
    var a = Session.getActiveUser().getEmail(), e = Session.getEffectiveUser().getEmail();
    return !!a && a === e;
  } catch (err) { return false; }
}
function keyOk_(key) {
  var k = prop_('VIEW_KEY'), g = String(key || '');
  if (!k || g.length !== k.length) return false;
  var d = 0; for (var i = 0; i < k.length; i++) d |= k.charCodeAt(i) ^ g.charCodeAt(i);
  return d === 0;
}
function canView_(key) { return isOwner_() || keyOk_(key); }
function requireView_(key) { if (!canView_(key)) throw new Error('Not allowed'); }
function requireOwner_() { if (!isOwner_()) throw new Error('Only the owner can do that'); }

function doGet(e) {
  if (e && e.parameter && e.parameter.presence) return presenceHook_(e.parameter);   // Alexa (URL Switch): someone came into the summerhouse
  if (e && e.parameter && e.parameter.api) return e.parameter.fn ? apiJsonp_(e.parameter) : apiJson_({ ok: true, ping: true });
  var key = e && e.parameter && e.parameter.k ? String(e.parameter.k) : '', owner = isOwner_();
  if (!owner && !keyOk_(key)) return HtmlService.createHtmlOutput('<p style="font:16px system-ui;padding:24px">This page is not available.</p>').setTitle('Not available');
  var t = HtmlService.createTemplateFromFile('App');   // the old page (Index.html, ?ui=classic) went on 24 Dec 2026
  t.access = JSON.stringify({ owner: owner, key: owner ? '' : key }).replace(/</g, '\\u003c');
  // The two capable tags make "Add to Home Screen" open it full screen like an app (no browser bars). Apps Script allows only these meta tags.
  return t.evaluate().setTitle('Solar shadow run').addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover').addMetaTag('apple-mobile-web-app-capable', 'yes').addMetaTag('mobile-web-app-capable', 'yes');
}

// ---------------------------------------------------------------- JSON API for the static phone site (GitHub Pages)
// Only these functions can be called from outside, and each still checks view/owner access itself.
// 24 Dec 2026: the calls only the classic page made are off this list, so nothing outside can ask for its figures
var API_FUNCS_ = ['getLive', 'getBattery2', 'getBoot', 'getAppliances', 'plugSwitch', 'shCalAdd', 'shCalRemove', 'getActions', 'getDeals', 'dealPick', 'actionSet', 'actionAdd', 'actionRemove', 'getHelm', 'askHelm', 'getCars', 'getDay', 'getMinutes', 'getInverterDay', 'getControl', 'ctlAsk', 'pushPublicKey', 'pushSubscribe', 'pushUnsubscribe', 'pushTest', 'pushPrefs', 'getHealth', 'getSetup', 'getAppVersion', 'getSummerhouse', 'getTariffs', 'dealSwitch', 'dealUndo', 'getGasTariffs', 'zappiMarkPaid', 'zappiUnpay', 'createViewLink', 'removeViewLink', 'runSetupAction', 'saveSetting'];
function apiJson_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function ownerKeyOk_(key) {
  var k = prop_('OWNER_KEY'), g = String(key || '');
  if (!k || k.length < 32 || g.length !== k.length) return false;
  var d = 0; for (var i = 0; i < k.length; i++) d |= k.charCodeAt(i) ^ g.charCodeAt(i);
  return d === 0;
}
// Read-only pages that are slow to build and the same for everyone who may see them: kept ready for this many seconds. The access check
// still runs on every request; only the building is skipped. noCache (pull to refresh) always builds afresh.
var API_CACHE_S_ = { getBattery2: 300, getCars: 600, getSummerhouse: 150, getAppliances: 1500, getHelm: 300, getGasTariffs: 1500 };   // the two slowest pages last 25 min and are rebuilt by the warm-up only while someone is using the app; pull to refresh always builds fresh
/* 31 Dec 2026 (Billy: "Mark as paid doesn't always work, I click it and they come back"): the payment was saved, but the page's ready copy was cleared under
 * a name it isn't kept under, so for up to 10 minutes the app was handed the copy from before. Each ready copy now carries a change number, and every change
 * made in the app moves it on, so a copy from before a change (or one still being built while it was made) is never handed out again. */
var API_TOUCHES_ = { zappiMarkPaid: ['getCars'], zappiUnpay: ['getCars'], shCalAdd: ['getSummerhouse'], shCalRemove: ['getSummerhouse'], plugSwitch: ['getSummerhouse', 'getAppliances'], ctlAsk: ['getHelm'] };
/** The ready copies a call makes out of date: named above, none for reading, phone alerts, the to-do list and questions, otherwise (settings, tools, tariffs) all of them. */
function apiTouches_(fn) { return API_TOUCHES_[fn] || (/^(get|push|action|ask|createView|removeView)/.test(fn) ? [] : ['all']); }
function apiRev_(fn) { var p = PropertiesService.getScriptProperties(); return (p.getProperty('APIREV_all') || '0') + '.' + (p.getProperty('APIREV_' + fn) || '0'); }
function apiBump_(fn) { var p = PropertiesService.getScriptProperties(); apiTouches_(fn).forEach(function (k) { p.setProperty('APIREV_' + k, String((Number(p.getProperty('APIREV_' + k)) || 0) + 1)); }); }
function apiCacheKey_(fn, args) { return 'api_' + fn + '_' + apiRev_(fn) + '_' + (REQ_OWNER_ ? 'o' : 'v') + String(typeof BUILD_ID === 'undefined' ? '' : BUILD_ID).slice(0, 6) + '_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify((args || []).slice(1)))).slice(0, 16); }
/** Build a cached page now (background warming). Same key as a request would use. */
function apiWarm_(fn, args) { var ck = apiCacheKey_(fn, args), r = (typeof globalThis !== 'undefined' ? globalThis : this)[fn].apply(null, args); cachePutBig_(ck, { r: r }, API_CACHE_S_[fn] || 300); return r; }
function apiCall_(fn, args, ownerKey, noCache) {
  var out, t0 = new Date().getTime(), hit = false;
  try {
    if (API_FUNCS_.indexOf(fn) < 0) throw new Error('Unknown call');
    REQ_OWNER_ = ownerKey ? ownerKeyOk_(ownerKey) : false;
    var a = Array.isArray(args) ? args : [], ttl = API_CACHE_S_[fn], r;
    // the minute-by-minute live check doesn't count as 'using the app': it would keep the background warming running all the time
    if (fn !== 'getLive') try { CacheService.getScriptCache().put('seen_' + fn, String(t0), 21600); CacheService.getScriptCache().put('seen_any', String(t0), 21600); } catch (es) { /* only used to decide what to keep ready */ }
    if (ttl) {
      requireView_(a[0]);
      var ck = apiCacheKey_(fn, a), c = noCache ? null : cacheGetBig_(ck);
      if (c && c.r !== undefined) { r = c.r; hit = true; }
      else { r = (typeof globalThis !== 'undefined' ? globalThis : this)[fn].apply(null, a); try { cachePutBig_(ck, { r: r }, ttl); } catch (ec) { /* too big to keep: fine */ } }
    } else { try { r = (typeof globalThis !== 'undefined' ? globalThis : this)[fn].apply(null, a); } finally { apiBump_(fn); } }
    out = { ok: true, r: r };
  } catch (err) { out = { ok: false, e: String(err && err.message ? err.message : err).slice(0, 300) }; }
  REQ_OWNER_ = false;
  apiTime_(fn, new Date().getTime() - t0, hit, out.ok);
  return out;
}
/** Keep the last 80 request timings (for the audit; shared in live/state.json as ApiTimes). */
function apiTime_(fn, ms, hit, ok) {
  try { var c = CacheService.getScriptCache(), L = parseJson_(c.get('API_TIMES'), []) || []; L.push([new Date().getTime(), fn, ms, hit ? 1 : 0, ok ? 1 : 0]); if (L.length > 80) L = L.slice(-80); c.put('API_TIMES', JSON.stringify(L), 21600); } catch (e) { /* timing is optional */ }
}
function apiTimes_() { try { return parseJson_(CacheService.getScriptCache().get('API_TIMES'), []) || []; } catch (e) { return []; } }
/** POST body is text/plain JSON: {fn, args, o}. o = owner key (optional). View access comes from the key inside args, as on the normal page. */
function doPost(e) {
  var b = {};
  try { b = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return apiJson_({ ok: false, e: 'Bad request' }); }
  if (b.srv) { var sv; try { sv = serverPost_(b); } catch (es) { sv = { ok: false, e: String(es.message).slice(0, 200) }; } return apiJson_(sv); }   // the Oracle server move (Server.gs)
  if (b.gw === 1 || b.gw === 2 || b.gw === 3) { var g; try { g = gatewayPost_(b); } catch (eg) { g = { ok: false, e: String(eg.message).slice(0, 200) }; } return apiJson_(g); }   // campbell-gateway's once-a-minute local reading (Local.gs)
  return apiJson_(apiCall_(b.fn, b.args, b.o, b.nc === 1));
}
/** Script-tag route for browsers that block the normal request: GET ?api=1&fn=getX&a=<json args>&o=<owner key>&cb=<callback>. Read-only functions (get...) only. */
function apiJsonp_(p) {
  var cb = String(p.cb || ''); if (!/^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(cb)) return apiJson_({ ok: false, e: 'Bad callback' });
  var out, args = [];
  try { args = JSON.parse(p.a || '[]'); } catch (err) { args = null; }
  if (!args || !/^get[A-Z]/.test(String(p.fn || ''))) out = { ok: false, e: 'Not allowed' }; else out = apiCall_(String(p.fn), args, p.o);
  return ContentService.createTextOutput(cb + '(' + JSON.stringify(out) + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
}
/** Run once from the Apps Script editor (Run > makePhoneOwnerLink). The link shows in the editor's own execution log only, never in the app's Log sheet
 *  (the sheet's last lines are copied to the public repo). Re-running replaces the old one. */
function makePhoneOwnerLink() {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Math.random() + new Date().getTime()), key = '';
  for (var i = 0; i < bytes.length; i++) key += ((bytes[i] & 255) + 256).toString(16).slice(1);
  PropertiesService.getScriptProperties().setProperty('OWNER_KEY', key);
  var base = prop_('APP_URL') || '(set APP_URL first)';
  var link = base + '?o=' + key;
  Logger.log(link);
  log_('INFO', 'A new owner link was made. It is only in the editor\'s execution log.');
  return link;
}

/** Owner only: create (or replace) the private view-only link to share with Dad. Replacing it cancels the old link. */
function createViewLink() {
  requireOwner_();
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(Math.random()) + new Date().getTime() + String(Math.random()));
  var key = ''; for (var i = 0; i < bytes.length; i++) key += ((bytes[i] & 255) + 256).toString(16).slice(1);
  key += Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('VIEW_KEY', key);
  log_('INFO', 'View link created');
  return { url: (prop_('APP_URL') || ScriptApp.getService().getUrl()) + '?k=' + key };
}
function removeViewLink() {
  requireOwner_();
  PropertiesService.getScriptProperties().deleteProperty('VIEW_KEY'); log_('INFO', 'View link removed'); return true;
}

/** Small helpers to keep a big result in the script cache (each cache value is limited to about 100 KB, so it is stored in pieces). Never required: any problem just means no cache. */
function cachePutBig_(name, obj, ttlSec) {
  try {
    if (typeof CacheService === 'undefined') return;
    var str = JSON.stringify(obj), n = Math.ceil(str.length / 40000), m = {};
    if (n > 20) return;
    for (var i = 0; i < n; i++) m[name + '_' + i] = str.slice(i * 40000, (i + 1) * 40000);
    m[name + '_n'] = String(n);
    CacheService.getScriptCache().putAll(m, ttlSec);
  } catch (e) {}
}
function cacheGetBig_(name) {
  try {
    if (typeof CacheService === 'undefined') return null;
    var c = CacheService.getScriptCache(), n = Number(c.get(name + '_n') || 0); if (!n) return null;
    var keys = []; for (var i = 0; i < n; i++) keys.push(name + '_' + i);
    var got = c.getAll(keys), str = ''; for (var j = 0; j < n; j++) { if (got[keys[j]] === undefined || got[keys[j]] === null) return null; str += got[keys[j]]; }
    return JSON.parse(str);
  } catch (e) { return null; }
}

function cacheDropBig_(name) {
  try {
    if (typeof CacheService === 'undefined') return;
    var c = CacheService.getScriptCache(), n = Number(c.get(name + '_n') || 0), keys = [name + '_n'];
    for (var i = 0; i < n; i++) keys.push(name + '_' + i);
    c.removeAll(keys);
  } catch (e) {}
}

function parseJson_(s, fallback) { try { return s ? JSON.parse(s) : fallback; } catch (e) { return fallback; } }
function msOf_(v) { return v instanceof Date ? v.getTime() : (typeof v === 'number' ? v : new Date(v).getTime()); }

/** Kept for the earlier phone page and the tests. */
function getStatus(key) {
  requireView_(key);
  var s = parseJson_(PropertiesService.getScriptProperties().getProperty('STATUS'), {});
  var sh = sheet_('PlanLatest'), n = Math.min(Math.max(sh.getLastRow() - 1, 0), 24), plan = [];
  if (n > 0) plan = sh.getRange(2, 1, n, 9).getValues().map(function (r) {
    return { t: Utilities.formatDate(new Date(r[0]), CONFIG.tz, 'EEE HH:mm'), action: r[1], batt: r[2], grid: r[3], soc: r[4], imp: r[7], exp: r[8] };
  });
  s.plan = plan;
  s.fails = Number(PropertiesService.getScriptProperties().getProperty('FAILS') || 0);
  return s;
}

/** Everything the dashboard shows, in one call. Plain numbers and strings only (no Date objects). */
function getDashboard(key, allowStale) {
  requireView_(key);
  var hit = cacheGetBig_('dash'); if (hit) return hit; // same numbers for every viewer; the background run keeps it fresh, otherwise rebuilt here
  // 13 Dec 2026: the app's first call takes the last copy (up to 6 hours old) with the latest reading put in, so it shows at once; its second
  // call builds the fresh one (that took 35-70 s cold, 13 Dec)
  if (allowStale) { var st = cacheGetBig_('dashStale'); if (st) return dashLivePatch_(st); }
  var out = dashboardBuild_();
  cachePutBig_('dash', out, onServer_() ? 900 : 420); cachePutBig_('dashStale', out, 21600);
  return out;
}
/** The live reading, the price now and the plan's current half hour put into an older dashboard copy (cheap: properties only). */
function dashLivePatch_(d) {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), last = liveLast_(now, parseJson_(props.getProperty('LAST_READING'), null));
  var L = dashLiveOf_(last, now); if (L) { if (d.live) ['loadTodayKwh', 'chargeTodayKwh', 'dischargeTodayKwh'].forEach(function (k) { if ((L[k] === null || L[k] === undefined) && d.live[k] !== undefined) L[k] = d.live[k]; }); d.live = L; }
  try { d.rateNowP = importRate_(new Date(now)); } catch (e) { /* keep */ }
  if (d.plan && d.plan.length) { d.plan = d.plan.filter(function (r) { return r.t + 1800e3 > now; }); var pn = d.plan[0]; if (pn && pn.expP !== undefined) d.expNowP = pn.expP; }
  d.why = whyNow_(now, d.live); d.stale = true; return d;
}
function dashLiveOf_(last, now) {
  return last ? { time: msOf_(last.time), ageMin: Math.round((now - msOf_(last.time)) / 60000), socPct: last.m.socPct, pvKw: last.m.pvKw, loadKw: last.m.loadKw, gridKw: last.m.gridKw,
    battKw: last.m.battKw, src: last.src || 'solis', pvTodayKwh: last.m.pvTodayKwh, importTodayKwh: last.m.importTodayKwh, exportTodayKwh: last.m.exportTodayKwh, loadTodayKwh: last.m.loadTodayKwh, chargeTodayKwh: last.m.chargeTodayKwh, dischargeTodayKwh: last.m.dischargeTodayKwh } : null;
}
function dashboardBuild_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  var status = parseJson_(props.getProperty('STATUS'), {}), last = parseJson_(props.getProperty('LAST_READING'), null);
  // after an update, rebuild today's scoreboard once straight away rather than wait for the next half hour, so new figures appear at once
  if (props.getProperty('TODAY_BUILD') !== String(BUILD_NO)) { props.setProperty('TODAY_BUILD', String(BUILD_NO)); try { scoreTodayBody_(); } catch (eT) { log_('WARN', 'scoreboard rebuild: ' + eT.message); } }
  var today = parseJson_(props.getProperty('TODAY_SCORE'), null);
  var out = { generated: now, tz: CONFIG.tz, mode: 'READ-ONLY', sample: false };

  out.live = dashLiveOf_(liveLast_(now, last), now);
  if (out.live && (out.live.loadTodayKwh === null || out.live.chargeTodayKwh === null || out.live.dischargeTodayKwh === null || out.live.loadTodayKwh === undefined)) {
    try { var ft = dayFlowTotals_(now); if (ft) { ['loadTodayKwh', 'chargeTodayKwh', 'dischargeTodayKwh'].forEach(function (k) { if (out.live[k] === null || out.live[k] === undefined) { out.live[k] = ft[k]; out.live.totalsEstimated = true; } }); } } catch (eft) { log_('WARN', 'day totals: ' + String(eft.message).slice(0, 100)); }
  }
  out.why = whyNow_(now, out.live);   // 30 Dec 2026: Why.gs
  out.rateNowP = importRate_(new Date(now));
  out.homePlugs = localPlugsFresh_(now);   // 18 Dec 2026: the plugs as read at home by the gateway, when under 5 minutes old
  try {   // the car's charging today: the zappi's hours only change hourly, so kept for 20 minutes (11 Dec 2026)
    var ctc = typeof CacheService !== 'undefined' ? CacheService.getScriptCache().get('carToday') : null;
    if (ctc) out.carToday = JSON.parse(ctc);
    else {
      var zw = zappiWeek_(new Date(now)), zd = localDate_(now), zt = ((zw && zw.ledger) || []).filter(function (d) { return d.date === zd; })[0]; out.carToday = zt ? { car: zw.car, kwh: zt.kwh, p: zt.p, parts: zt.parts } : (zw ? { car: zw.car, kwh: 0, p: 0, parts: [] } : null);
      try { CacheService.getScriptCache().put('carToday', JSON.stringify(out.carToday), 1200); } catch (ecp) { /* optional */ }
    }
  } catch (ez) { out.carToday = null; }
  try { out.expNowP = round_(scoreCtx_().expAt(slotStart_(new Date(now)), now), 1); } catch (eex) { out.expNowP = null; }   // what a kWh sold would earn this half hour
  try { out.axle = axleView_(); } catch (eax) { out.axle = { err: String(eax.message).slice(0, 80) }; }
  try { out.pvTomorrowConf = confTomorrow_(now); } catch (epc) { out.pvTomorrowConf = null; }
  try { out.pvTomorrowKwh = pvTomorrow_(now); } catch (ept) { out.pvTomorrowKwh = null; }   // 24 Dec 2026: Extras.gs
  out.tariff = currentTariff_().name;
  out.capKwh = plannerOverrides_().capKwh;
  out.exportEnabled = !!status.exportEnabled;
  out.sell = status.sell || null;   // best times to sell over the next day if export were on

  // our plan for the next 24 hours (what it would do if it were in charge)
  var ps = sheet_('PlanLatest'), n = Math.min(Math.max(ps.getLastRow() - 1, 0), 48), plan = [];
  if (n > 0) plan = ps.getRange(2, 1, n, 9).getValues().map(function (r) {
    return { t: msOf_(r[0]), action: r[1], battKw: r[2], gridKw: r[3], socKwh: r[4], loadKw: r[5], pvKw: r[6], impP: r[7], expP: r[8] };
  });
  out.plan = plan;
  out.planNow = status.time ? { time: msOf_(status.time), action: status.action, battKw: status.battKw, gridKw: status.gridKw, costP: status.costP } : null;

  out.today = today;
  var pl = parseJson_(props.getProperty('PREDBAT_LIVE'), null);
  if (today && !today.error && pl && pl.date === today.date) today.predbat = pl;

  // finished days, the daily log and the rest that only change a few times a day: kept ready for 3 hours (11 Dec 2026, Billy: "everything takes a
  // very long time to load" - built fresh, these 15 or so sheet reads took most of a minute whenever the 7-minute copy had run out)
  var H = dashHist_(now);
  ['log', 'carOwner', 'forecast', 'meter', 'solarBias', 'months'].forEach(function (k) { if (H[k] !== undefined) out[k] = H[k]; });
  try { out.trouble = troublesNow_(now); } catch (eT) { out.trouble = []; }
  out.tariffBrief = parseJson_(prop_('TARIFF_BRIEF', ''), null);
  out.payback = H.months ? payback_(H.months, prop_('SYSTEM_COST')) : null;   // worked out here, so a price typed into Settings shows straight away

  // data quality and learning
  var cov = today && !today.error ? today.coverage : null, fcov = today && !today.error ? today.forecastCoverage : null;
  var cal = Number(status.pvCal || 1);
  out.quality = {
    fails: Number(props.getProperty('FAILS') || 0), readEveryMin: CONFIG.readEveryMin,
    coverageToday: cov, forecastCoverageToday: fcov,
    solarBiasPct: H.solarBias && H.solarBias.sf >= 3 && H.solarBias.sa > 0 && cal > 0 ? Math.round((H.solarBias.sa / (H.solarBias.sf * cal) - 1) * 1000) / 10 : null,
    pvCal: status.pvCal === undefined ? null : Math.round(Number(status.pvCal) * 1000) / 1000,
    hedge: status.hedge === undefined ? learnedHedge_() : status.hedge,
    rates: parseJson_(props.getProperty('RATES_CHECK'), null),
    reconcile: parseJson_(props.getProperty('RECON_STATUS'), null)
  };
  return out;
}

/** The slow, mostly-daily part of the dashboard (finished days, the daily log with Billy's car split, Predbat, forecasts, meter scale, tuning),
 *  kept in the cache for 3 hours and rebuilt after an update, a new day, or a change in the Daily, Octopus or Predbat sheets' length. */
function dashHist_(now) {
  var key = [BUILD_NO, localDate_(now), Math.floor(Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'H')) / 3)];
  try { key.push(PropertiesService.getScriptProperties().getProperty('HELMREAL_AT') || ''); ['Daily', 'OctopusDays', 'Predbat'].forEach(function (n) { key.push(sheet_(n).getLastRow()); }); key.push(PropertiesService.getScriptProperties().getProperty('BRIGHT_OK_AT') || ''); } catch (ek) { key.push('x'); }
  key = key.join('|');
  var hit = cacheGetBig_('dashHist'); if (hit && hit.key === key) return hit;
  var H = dashHistBuild_(now); H.key = key;
  cachePutBig_('dashHist', H, 10800);
  return H;
}

function dashHistBuild_(now) {
  var H = {};
  try { H.meter = meterScale_(); } catch (emk) { H.meter = { k: 1, days: 0 }; }
  // finished days
  var ds = sheet_('Daily'), dl = ds.getLastRow(), daily = [];
  if (dl > 1) {
    var from = Math.max(2, dl - 119);
    ds.getRange(from, 1, dl - from + 1, DAILY_HEAD.length).getValues().forEach(function (r) {
      var o = {}; DAILY_HEAD.forEach(function (h, i) { o[h] = r[i]; });
      o.date = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10);
      daily.push(o);
    });
  }
  daily = helmRealApply_(daily);   // 21 Dec 2026: Helm's cost as it would really have been (HelmReal.gs)
  // Daily log: every finished day we hold (our own scored days, plus any loaded from SolisCloud history), costed as a real bill
  var logDays = {}, hist = lastRows_('SolisHistory', HIST_HEAD.length, 0);
  hist.forEach(function (r) {
    var ds = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10);
    logDays[ds] = { date: ds, status: 'history', pv_kwh: r[1], load_kwh: r[2], import_kwh: r[3], import_cheap_kwh: r[4], export_kwh: r[5], notes: 'Loaded from SolisCloud history' };
  });
  daily.forEach(function (o) { logDays[o.date] = o; });
  var oct = {};
  lastRows_('OctopusDays', OCT_HEAD.length, 0).forEach(function (r) { oct[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = r; });
  // 23 Dec 2026: a day Octopus hasn't published yet uses the same meter's readings from Bright, which arrive within hours (Bright.gs)
  try { var bdays = brightImportDays_(); Object.keys(bdays).forEach(function (d) { if (!oct[d]) oct[d] = bdays[d]; }); } catch (ebr) { /* optional */ }
  var octx = octopusExportDays_();
  var pr = {};
  lastRows_('Predbat', PREDBAT_HEAD.length, 0).forEach(function (r) { pr[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = r; });
  var nights = {}, pics = {}; try { var dps = sheet_('DayPacks'), dpl = dps.getLastRow(); if (dpl >= 2) dps.getRange(Math.max(2, dpl - 60), 1, Math.min(61, dpl - 1), 3).getValues().forEach(function (r) { var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).replace(/^'/, '').slice(0, 10), pk = parseJson_(r[2], null); if (pk && pk.fullDay) pics[ds] = pk; if (pk && pk.fullDay) nights[ds] = nightTrade_(pk, 0.9, Math.round((CONFIG.planner.reserveFrac || 0.11) * 100)); }); } catch (eN) { nights = {}; }
  // 23 Dec 2026: until the meter's day arrives, the inverter's import is brought down by how much it has read above the meter lately (meterScale_), as
  // today's already is. Tested on 16 days with only earlier days known: the bill was 16p out on average (always too high) and is now 7.5p, either way.
  var mk = 1; try { mk = (H.meter && H.meter.k) || meterScale_().k || 1; } catch (emk2) { mk = 1; }
  var logRows = Object.keys(logDays).sort().map(function (k) {
    var o = logDays[k], st = 0, t = tariffAt_(o.date);
    st = standingAt_(o.date);
    var om = oct[o.date], src = om ? 'meter' : 'inverter';
    var imp = om ? Number(om[1]) : round_(Number(o.import_kwh) * mk, 2), ch = om ? Number(om[2]) : round_(Number(o.import_cheap_kwh) * mk, 2), load = Number(o.load_kwh);
    if (!isNaN(ch) && flatDay_(o.date)) ch = 0;   // one price all day: none of it was the cheap rate
    var bill = isNaN(imp) || isNaN(ch) ? null : ch * t.night + (imp - ch) * t.day + st;
    var ns = Number(o.nosolar_cost_p);
    return { date: o.date, status: o.status, nosolar_bill_p: o.nosolar_cost_p === '' || o.nosolar_cost_p === undefined || isNaN(ns) ? null : ns + st,
      notes: o.notes, pv_kwh: o.pv_kwh, load_kwh: o.load_kwh, import_kwh: isNaN(imp) ? o.import_kwh : imp, import_cheap_kwh: isNaN(ch) ? null : ch, src: src,
      helm_save_p: helmSaveP_(o),   // Helm's other costs are not in this row: they are replay money, not bills, and must not be set against one (24 Dec 2026)
      actual_bill_p: bill, night: nights[o.date] || null, export_kwh: octx[o.date] ? octx[o.date].kwh : (o.export_kwh === '' || o.export_kwh === undefined ? null : Number(o.export_kwh)),
      export_p: octx[o.date] && octx[o.date].p !== null ? Math.round(octx[o.date].p * 10) / 10 : o.export_income_p === '' || o.export_income_p === undefined || o.export_income_p === null || isNaN(Number(o.export_income_p)) ? null : Math.round(Number(o.export_income_p) * 10) / 10 };
  });
  // Billy's car and Dad's share of each day, and why a dear day cost more (10 Dec 2026, Billy)
  try { var car0 = carByLocalDay_(now), hfrom = localDate_(now - 40 * 86400e3); logSplit_(logRows, car0, heaterByDay_(hfrom, localDate_(now)), tariffAt_); H.carOwner = car0 === null ? 'dad' : 'billy'; } catch (eLs) { log_('WARN', 'Results split: ' + String(eLs.message).slice(0, 120)); }
  try { H.months = moneyMonthsKeep_(logRows); } catch (emo) { H.months = null; log_('WARN', 'Month by month: ' + String(emo.message).slice(0, 120)); }   // 24 Dec 2026: Extras.gs
  daily.forEach(function (o) { var r = pr[o.date]; o.predbat_cost_p = r ? r[1] : null; o.soc_cheap_end_predbat = r && r[3] !== '' ? r[3] : null; });
  var cmp = lastRows_('ForecastCompare', COMPARE_HEAD.length, 0).slice(0, 14).map(function (r) {
    var o = {}; COMPARE_HEAD.forEach(function (h, i) { o[h] = r[i]; }); o.date = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); return o; }).reverse();
  H.forecast = { enabled: solcastConfigured_(), days: cmp };
  H.daily = daily;
  H.log = logRows;
  try { H.figures = figuresAgree_(logRows, pics, H.months, localDate_(now - 15 * 86400e3)); } catch (eFg) { H.figures = null; }   // 24 Dec 2026: shown on the System page, and on Home if any differ
  var pc = lastRows_('PVCheck', 3, now - 7 * 86400e3), sf = 0, sa = 0;
  pc.forEach(function (r) { var f = Number(r[1]), a = Number(r[2]); if (f > 0.1 && !isNaN(a)) { sf += f; sa += a; } });
  H.solarBias = { sf: sf, sa: sa };
  return H;
}

/** Today's house use and battery charge/discharge worked out from the saved readings, for when the inverter does not report them under a name we know.
 *  Integrates the power readings (gaps over 25 minutes are not bridged). The battery's sign convention is not assumed: it is chosen so the net matches
 *  house use - solar - bought + sold from the inverter's own energy counters. Returns null when there is too little to go on. */
function dayFlowTotals_(nowMs) {
  var start = dayStartMs_(localDate_(nowMs)), rows = readingObjs_(start).filter(function (r) { return r.t >= start && r.t <= nowMs; }).sort(function (a, b) { return a.t - b.t; });
  if (rows.length < 3) return null;
  var load = 0, pos = 0, neg = 0, i;
  for (i = 1; i < rows.length; i++) {
    var a = rows[i - 1], b = rows[i], h = (b.t - a.t) / 3600e3;
    if (h <= 0 || h > 25 / 60) continue;
    if (a.loadKw !== null && b.loadKw !== null && a.loadKw !== '' && b.loadKw !== '') load += (Number(a.loadKw) + Number(b.loadKw)) / 2 * h;
    if (a.battKw !== null && b.battKw !== null && a.battKw !== '' && b.battKw !== '') { var x = (Number(a.battKw) + Number(b.battKw)) / 2; if (x > 0) pos += x * h; else neg += -x * h; }
  }
  var last = rows[rows.length - 1], net = null;
  if ([last.pvToday, last.importToday, last.exportToday].every(function (v) { return v !== null && v !== '' && !isNaN(Number(v)); })) net = load - Number(last.pvToday) - Number(last.importToday) + Number(last.exportToday);
  var sign = net === null || Math.abs((pos - neg) - net) <= Math.abs((neg - pos) - net) ? 1 : -1;
  return { loadTodayKwh: round_(load, 1), dischargeTodayKwh: round_(sign > 0 ? pos : neg, 1), chargeTodayKwh: round_(sign > 0 ? neg : pos, 1) };
}
