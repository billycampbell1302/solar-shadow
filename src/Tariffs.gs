/**
 * Tariffs.gs - the Tariffs tab. Scans Octopus's public product list (no key, no login) for the region of the postcode
 * (or the configured region), takes our real half-hour grid purchases from the last couple of weeks, and works out what
 * those same purchases would have cost on each tariff, next to what the current deal actually cost.
 * READ-ONLY: it only reads public prices and our own sheets. The result is kept in the TariffScan sheet so Dad's
 * view-only link can show it without scanning.
 *
 * Honest limits, shown on the page too:
 *  - only Octopus, EDF and E.ON Next publish prices openly (EDF/E.ON one-rate deals come from Tariff Tracker, CC BY 4.0); for anyone else type rows into the OtherTariffs sheet;
 *  - the battery was run for the CURRENT tariff, so time-of-use and Agile rows would do better with their own schedule;
 *  - export earnings are left out of the comparison (they are the same on every row).
 */
var TARIFF_API = 'https://api.oegb-kraken.energy/v1';
var TARIFF_WINDOW_DAYS = 14;
var TARIFF_BUDGET_MS = 150e3, TARIFF_INCOMPLETE_ = false;   // each run fetches for at most 2.5 minutes; a scan that needs more carries on in a fresh run (see tariffScanBg_)

function tariffFetchMany_(urls) {
  var reqs = urls.map(function (u) { return { url: u, muteHttpExceptions: true }; }), res, tries = 0;
  while (true) {
    try { res = typeof UrlFetchApp.fetchAll === 'function' ? UrlFetchApp.fetchAll(reqs) : reqs.map(function (r) { return UrlFetchApp.fetch(r.url, r); }); break; }
    catch (e) { if (++tries > 2) throw e; Utilities.sleep(4000 * tries); }   // "invoked too many times in a short time": wait and try again
  }
  return res.map(function (r) { return r.getResponseCode() === 200 ? parseJson_(r.getContentText(), null) : null; });
}
function tariffGet_(url) { return tariffFetchMany_([url])[0]; }

/** { region:'_A', label, source } from the postcode setting (looked up once and remembered) or from CONFIG. */
function tariffRegion_() {
  var pc = String(prop_('TARIFF_POSTCODE') || '').replace(/\s+/g, '').toUpperCase();
  if (!pc) return { region: '_' + CONFIG.octopus.region, label: 'region ' + CONFIG.octopus.region + ' (from the settings file)', source: 'config' };
  var saved = parseJson_(prop_('TARIFF_REGION'), null);
  if (saved && saved.pc === pc) return { region: saved.region, label: 'postcode ' + pc + ' (region ' + saved.region.slice(1) + ')', source: 'postcode' };
  var j = tariffGet_(TARIFF_API + '/industry/grid-supply-points/?postcode=' + encodeURIComponent(pc));
  var g = j && j.results && j.results[0] && j.results[0].group_id;
  if (!g) throw new Error('Could not find the region for postcode ' + pc + '. Check it in Settings, or clear it to use the default region.');
  PropertiesService.getScriptProperties().setProperty('TARIFF_REGION', JSON.stringify({ pc: pc, region: g }));
  return { region: g, label: 'postcode ' + pc + ' (region ' + g.slice(1) + ')', source: 'postcode' };
}

var TARIFF_REGION_NAMES = { A: 'Eastern England', B: 'East Midlands', C: 'London', D: 'Merseyside and Northern Wales', E: 'West Midlands', F: 'North Eastern England', G: 'North Western England', H: 'Southern England', J: 'South Eastern England', K: 'South Wales', L: 'South Western England', M: 'Yorkshire', N: 'Southern Scotland', P: 'Northern Scotland' };

/**
 * Other suppliers' published one-rate deals from Tariff Tracker (tarifftracker.io): free, no key, CC BY 4.0, refreshed nightly from
 * each supplier's own price endpoint. Today that covers EDF and E.ON Next (British Gas and Scottish Power do not publish prices).
 * Returns { rows, error }.
 */
function tariffTrackerRows_(regionLetter) {
  var name = TARIFF_REGION_NAMES[regionLetter];
  if (!name) return { rows: [], error: 'unknown region' };
  var j = tariffGet_('https://tarifftracker.io/api/v1/energy/tariffs?region=' + encodeURIComponent(name) + '&fuel=electricity');
  if (!j) return { rows: [], error: 'Tariff Tracker did not answer' };
  var arr = Array.isArray(j) ? j : null, k;
  if (!arr) for (k in j) if (Array.isArray(j[k]) && j[k].length && typeof j[k][0] === 'object') { arr = j[k]; break; }
  if (!arr) return { rows: [], error: 'Tariff Tracker answered in a shape we do not know' };
  var rows = arr.filter(function (r) { return r && r.source !== 'octopus' && /^electric/i.test(r.fuel || 'electricity') && r.region === name && /direct/i.test(r.payment || 'direct debit') && !isNaN(Number(r.unit_p_kwh)) && !isNaN(Number(r.standing_p_day)) && (!r.closes || new Date(r.closes).getTime() > new Date().getTime()); });
  return { rows: rows, error: '' };
}

/**
 * Octopus, EDF and E.ON Next all run on the same Kraken platform, which publishes the same open REST product list.
 * Returns { rows, diag } where diag says what happened so a first real scan shows exactly what worked.
 */
var TARIFF_SOURCES = [
  { id: 'octopus', label: 'Octopus', base: 'https://api.oegb-kraken.energy/v1', query: 'brand=OCTOPUS_ENERGY&' },
  { id: 'edf', label: 'EDF', base: 'https://api.edfgb-kraken.energy/v1', query: '' },
  { id: 'eonnext', label: 'E.ON Next', base: 'https://api.eonnext-kraken.energy/v1', query: '' }
];
var TARIFF_W_ = [];
var TARIFF_LISTS = {};
function tariffProducts_(src) {
  if (TARIFF_LISTS[src.id]) return TARIFF_LISTS[src.id];
  var nowL = new Date().getTime(), savedL = tcGet_('plist|' + src.id, (TARIFF_WARM_ ? 3 : 8) * 3600e3, nowL);
  if (savedL) { TARIFF_LISTS[src.id] = savedL; return savedL; }
  var prods = [], url = src.base + '/products/?' + src.query + 'is_business=false&page_size=100', pages = 0;
  while (url && pages++ < 5) { var j = tariffGet_(url); if (!j) break; prods = prods.concat(j.results || []); url = j.next; }
  TARIFF_LISTS[src.id] = prods; if (prods.length) { tcPut_('plist|' + src.id, prods, nowL); tcSave_(nowL); }
  return prods;
}
/**
 * Suppliers keep superseded versions of a deal in the product list ("... v6" beside "... v7.1", or last month's edition). Only the
 * newest version of each deal, by start date then version number, is on sale to new customers, so the others are dropped.
 * Returns the kept products; `.dropped` says how many were ignored.
 */
function tariffLatest_(prods) {
  var key = function (p) {
    return String(p.direction || '') + '|' + String(p.display_name || p.full_name || p.code).toLowerCase().replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}\b/g, '').replace(/\bv\d+(\.\d+)*\b/g, '').replace(/\s+/g, ' ').trim() + (/_GAS(_|$)/.test(String(p.code)) ? '|gas' : '');   // E.ON sells each car deal as two products of one name, electricity and gas: the gas one used to win
  };
  var ver = function (p) { var m = /\bv(\d+)(?:\.(\d+))?/i.exec(String(p.display_name || p.full_name || p.code)); return m ? Number(m[1]) * 1000 + Number(m[2] || 0) : 0; };
  var best = {};
  prods.forEach(function (p) {
    var k = key(p), f = p.available_from ? new Date(p.available_from).getTime() : 0, b = best[k];
    if (!b || f > b.f || (f === b.f && ver(p) > b.v)) best[k] = { p: p, f: f, v: ver(p) };
  });
  var out = prods.filter(function (p) { return best[key(p)].p === p; });
  out.dropped = prods.length - out.length; return out;
}
function tariffOpen_(p, now) { return !p.is_prepay && !p.is_business && (!p.available_to || new Date(p.available_to).getTime() > now) && (!p.available_from || new Date(p.available_from).getTime() <= now); }

/**
 * Export deals (what you are paid per unit sent to the grid) from the same feed. Earnings are worked out on the half-hourly export
 * in `days` (real, or the unexported solar surplus while export is not yet approved). Most suppliers only sell an export deal to
 * people who also buy their electricity, so each row records which supplier it needs.
 */
/** p/kWh a car would pay on this deal: the average of its cheapest 4 hours (8 half-hours) of each recent day. Flat deals: just the rate. */
function tariffCheapP_(rates, days) {
  var sum = 0, n = 0;
  days.forEach(function (d) {
    var v = []; d.slots.forEach(function (s) { var x = tariffRateAt_(rates, s.t); if (x !== null && !isNaN(x)) v.push(x); });
    if (v.length < 8) return; v.sort(function (a, b) { return a - b; });
    var m = 0; for (var i = 0; i < 8; i++) m += v[i]; sum += m / 8; n++;
  });
  return n ? round_(sum / n, 2) : null;
}

/** The rates Dad is on at a date, from Config: cheap-window and day unit rates (p/kWh), the cheap window, and the standing charge (p/day). */

/**
 * Current tariff straight from Octopus, so nothing has to be typed in. With the account key and MPAN saved it reads the meter point's
 * current agreement (tariff code), then the product's public unit rates and standing charge. Returns null when it cannot (no key, offline),
 * and the typed CONFIG values are used instead. Read-only.
 */
function tariffLiveParse_(agreement, product, unitRates, standing, now, tz) {
  var code = String(agreement.tariff_code || ''), m = code.match(/^E-[12]R-(.+)-([A-P])$/);
  if (!m) return null;
  // every rate in force at some point in the last day or the next day (a time-of-use tariff lists its night and day slices separately, so the one active right now is only half the story)
  var live = unitRates.filter(function (r) { return new Date(r.valid_from).getTime() < now + 86400e3 && (!r.valid_to || new Date(r.valid_to).getTime() > now - 86400e3); });
  if (!live.length) live = unitRates.slice(0, 48);
  var lo = Infinity, hi = -Infinity;
  live.forEach(function (r) { lo = Math.min(lo, r.value_inc_vat); hi = Math.max(hi, r.value_inc_vat); });
  var cheap = live.filter(function (r) { return hi - lo > 0.01 && r.value_inc_vat <= lo + 0.01; }).sort(function (x, y) { return Math.abs(new Date(x.valid_from).getTime() - now) - Math.abs(new Date(y.valid_from).getTime() - now); }), from = null, to = null;
  function hrs(iso) { var d = new Date(iso), p = Utilities.formatDate(d, tz || 'Europe/London', 'HH:mm').split(':'); return +p[0] + (+p[1]) / 60; }
  if (cheap.length) { var c = cheap[0]; from = hrs(c.valid_from); to = c.valid_to ? hrs(c.valid_to) : null; }
  var st = null; (standing || []).forEach(function (s) { if (new Date(s.valid_from).getTime() <= now && (!s.valid_to || new Date(s.valid_to).getTime() > now)) st = s.value_inc_vat; });
  return { code: code, product: m[1], region: m[2], name: String((product && product.display_name) || m[1]), variable: !!(product && product.is_variable), night: Math.round(lo * 100) / 100, day: Math.round(hi * 100) / 100, nightFrom: from, nightTo: to, standing: st === null ? null : Math.round(st * 100) / 100, agreementFrom: agreement.valid_from, end: agreement.valid_to ? new Date(agreement.valid_to).getTime() : null, exitP: (function () {
      var regs = (product && (product.single_register_electricity_tariffs || product.four_rate_ev_electricity_tariffs)) || {}, en = regs['_' + m[2]], py = en && (en.direct_debit_monthly || en[Object.keys(en)[0]]);
      return py ? Number(py.exit_fees_inc_vat) || 0 : 0; })(), at: now };
}

/** Account number: typed in Settings (OCTOPUS_ACCOUNT) or asked of Octopus with the API key (GraphQL viewer). */
function tariffAccountNumber_(key) {
  var typed = String(prop_('OCTOPUS_ACCOUNT') || '').trim(); if (typed) return typed;
  var saved = prop_('OCTOPUS_ACCOUNT_FOUND'); if (saved) return saved;
  var gq = 'https://api.oegb-kraken.energy/v1/graphql/', post = function (body, hdr) { return UrlFetchApp.fetch(gq, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: hdr || {}, payload: JSON.stringify(body) }); };
  var r = post({ query: 'mutation($k:String!){obtainKrakenToken(input:{APIKey:$k}){token}}', variables: { k: key } });
  var tok = (parseJson_(r.getContentText(), {}).data || {}).obtainKrakenToken; tok = tok && tok.token;
  if (!tok) throw new Error('Octopus would not give a login token for the API key (HTTP ' + r.getResponseCode() + '). Check the key in Settings.');
  var r2 = post({ query: '{viewer{accounts{number}}}' }, { Authorization: tok });
  var acc = (((parseJson_(r2.getContentText(), {}).data || {}).viewer || {}).accounts || [])[0];
  if (!acc || !acc.number) throw new Error('Could not read the account number from Octopus. Type it into Setup as OCTOPUS_ACCOUNT (looks like A-1234ABCD).');
  PropertiesService.getScriptProperties().setProperty('OCTOPUS_ACCOUNT_FOUND', acc.number);
  return acc.number;
}

function tariffLiveRefresh_(now) {
  var key = prop_('OCTOPUS_API_KEY'), mpan = prop_('OCTOPUS_MPAN');
  if (!key || !mpan) return null;
  var auth = { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') };
  var acct = tariffAccountNumber_(key);
  var r = UrlFetchApp.fetch(TARIFF_API + '/accounts/' + encodeURIComponent(acct) + '/', { muteHttpExceptions: true, headers: auth });
  if (r.getResponseCode() !== 200) throw new Error('Octopus account HTTP ' + r.getResponseCode());
  var props = parseJson_(r.getContentText(), {}).properties || [], pts = [];
  props.forEach(function (p) { (p.electricity_meter_points || []).forEach(function (m) { pts.push(m); }); });
  var mp = pts.filter(function (m) { return String(m.mpan) === String(mpan); })[0] || pts.filter(function (m) { return !m.is_export; })[0];
  if (!mp) throw new Error('No electricity meter point on the account');
  var ag = (mp.agreements || []).filter(function (a) { return new Date(a.valid_from).getTime() <= now && (!a.valid_to || new Date(a.valid_to).getTime() > now); }).pop();
  if (!ag) throw new Error('No current agreement on the meter point');
  var m = String(ag.tariff_code).match(/^E-[12]R-(.+)-([A-P])$/); if (!m) throw new Error('Unexpected tariff code ' + ag.tariff_code);
  var base = TARIFF_API + '/products/' + m[1] + '/', tcode = ag.tariff_code;
  var rs = tariffFetchMany_([base, base + 'electricity-tariffs/' + tcode + '/standard-unit-rates/?page_size=1500&period_from=' + new Date(now - 2 * 86400e3).toISOString() + '&period_to=' + new Date(now + 150 * 86400e3).toISOString(), base + 'electricity-tariffs/' + tcode + '/standing-charges/?page_size=10']);
  var live = tariffLiveParse_(ag, rs[0], (rs[1] && rs[1].results) || [], (rs[2] && rs[2].results) || [], now, CONFIG.tz);
  if (live && live.variable !== undefined && !/agile|tracker/i.test(live.name || '')) tariffHistKeep_((rs[1] && rs[1].results) || [], (rs[2] && rs[2].results) || [], live, now);
  if (live) { live.rates = ddRates_(rs[1] && rs[1].results).map(function (r) { return { f: new Date(r.valid_from).getTime(), to: r.valid_to ? new Date(r.valid_to).getTime() : null, v: Number(r.value_inc_vat) }; }).filter(function (r) { return r.to === null || r.to > now - 3 * 86400e3; }).slice(0, 200);
    var keep = {}; Object.keys(live).forEach(function (k) { if (k !== 'rates') keep[k] = live[k]; }); keep.at = now;   // the rate list is too big for a property
    PropertiesService.getScriptProperties().setProperty('TARIFF_LIVE', JSON.stringify(keep)); PropertiesService.getScriptProperties().deleteProperty('TARIFF_LIVE_ERR'); }
  return live;
}

/**
 * Pure: Octopus's half-hour price list and standing charges -> what each local day costs: [{date, night, day, standing}], for the days that have both a
 * night price (03:00) and a day price (12:00) in the list. rates: [{f, to, v}] ms, to null = open ended.
 */
function tariffDaysFrom_(rates, standing, dates, dayStart) {
  var at = function (list, t) { var o = null; list.forEach(function (r) { if (r.f <= t && (r.to === null || r.to > t)) o = r.v; }); return o; };
  return dates.map(function (d) {
    var s = dayStart(d), n = at(rates, s + 3 * 3600e3), dy = at(rates, s + 12 * 3600e3), st = at(standing || [], s + 12 * 3600e3);
    return n === null || dy === null ? null : { date: d, night: Math.round(n * 100) / 100, day: Math.round(dy * 100) / 100, standing: st === null ? null : Math.round(st * 100) / 100 };
  }).filter(Boolean);
}
/**
 * Pure: the saved price history with these days added. hist: [{from, night, day, standing, ...}] oldest first; days: from tariffDaysFrom_; typed: the
 * Config entry in force; info: {name, nightFrom, nightTo}. The first entry reaches back to the start of the typed tariff when its prices are the same
 * (they matched Octopus every day to 23 Dec 2026). Returns {hist, added: [entries that are new prices, not the first]}.
 */
function tariffHistAdd_(hist, days, typed, typedStanding, info) {
  var h = (hist || []).map(function (x) { return Object.assign({}, x); }), added = [], near = function (a, b, tol) { return a === null || a === undefined || b === null || b === undefined || Math.abs(Number(a) - Number(b)) <= tol; };
  days.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (d) {
    if (Math.abs(d.night - d.day) < 0.01 && Math.abs((typed.night === null || typed.night === undefined ? typed.day : typed.night) - typed.day) > 0.01) return;   // one listed price for a two-price tariff is not trusted
    var e = { from: d.date, night: d.night, day: d.day, standing: d.standing, nightFrom: info.nightFrom, nightTo: info.nightTo, name: info.name, code: info.code };
    if (!h.length) { if (near(d.night, typed.night, 0.02) && near(d.day, typed.day, 0.02) && near(d.standing, typedStanding, 0.02)) e.from = typed.from; h.push(e); return; }
    var cur = null; h.forEach(function (x) { if (x.from <= d.date) cur = x; });
    if (!cur || (near(cur.night, d.night, 0.005) && near(cur.day, d.day, 0.005) && near(cur.standing, d.standing, 0.005))) return;
    var same = h.filter(function (x) { return x.from === d.date; })[0];
    if (same) { Object.assign(same, e); return; }
    h.push(e); added.push(e); h.sort(function (a, b) { return a.from < b.from ? -1 : 1; });
  });
  return { hist: h, added: added };
}
/** Save any new price Octopus lists for yesterday, today or tomorrow, and tell Billy when it is a change. Never throws. */
function tariffHistKeep_(rates, standing, live, now) {
  try {
    var today = localDate_(now), mid = dayStartMs_(today) + 12 * 3600e3, typed = tariffRaw_(today), stT = null;
    (CONFIG.standing || []).forEach(function (x) { if (x.from <= today) stT = x.p; });
    var ms = function (r) { return { f: new Date(r.valid_from).getTime(), to: r.valid_to ? new Date(r.valid_to).getTime() : null, v: Number(r.value_inc_vat) }; };
    var days = tariffDaysFrom_((rates || []).map(ms), (standing || []).map(ms), [localDate_(mid - 86400e3), today, localDate_(mid + 86400e3)], dayStartMs_);
    if (!days.length) return;
    var props = PropertiesService.getScriptProperties(), r = tariffHistAdd_(parseJson_(props.getProperty('TARIFF_HIST'), []), days, typed, stT, { name: live.name, code: live.code, nightFrom: live.nightFrom, nightTo: live.nightTo });
    props.setProperty('TARIFF_HIST', JSON.stringify(r.hist)); TARIFF_HIST_CACHE_ = null;
    r.added.forEach(function (a) {
      var b = null; r.hist.forEach(function (x) { if (x.from < a.from) b = x; });
      var line = (live.name || 'The tariff') + ' from ' + a.from + ': night ' + (b ? b.night + 'p to ' : '') + a.night + 'p, day ' + (b ? b.day + 'p to ' : '') + a.day + 'p' + (a.standing !== null ? ', standing charge ' + (b && b.standing !== null ? b.standing + 'p to ' : '') + a.standing + 'p a day' : '') + '.';
      log_('INFO', 'New electricity prices: ' + line);
      alert_('Electricity prices change on ' + a.from, line + '\nThe app has saved the new prices with their start date. Days before it keep the old ones.');
    });
  } catch (e) { log_('WARN', 'Price history: ' + String(e.message).slice(0, 140)); }
}

/** Overwrite the typed current-tariff entry in memory with what Octopus says (name, rates, window, standing charge). */
function tariffApplyLive_(now) {
  var live = null, dl = dealOn_(deals_().imp, localDate_(now)), left = dl && dl.sid && dl.sid !== 'octopus';   // with another supplier: Octopus has nothing current to give, which is not a fault
  if (left) { live = parseJson_(prop_('TARIFF_LIVE'), null); if (prop_('TARIFF_LIVE_ERR')) PropertiesService.getScriptProperties().deleteProperty('TARIFF_LIVE_ERR'); }
  else try { live = tariffLiveRefresh_(now); } catch (e) { log_('WARN', 'live tariff: ' + e.message); PropertiesService.getScriptProperties().setProperty('TARIFF_LIVE_ERR', String(e.message).slice(0, 200)); live = parseJson_(prop_('TARIFF_LIVE'), null); }
  if (!live) return null;
  var today = Utilities.formatDate(new Date(now), CONFIG.tz || 'Europe/London', 'yyyy-MM-dd'), cur = null;
  cur = tariffRaw_(today);
  if (!cur) return live;
  var flat = Math.abs(live.night - live.day) < 0.01;
  if (flat && Math.abs((cur.night !== null && cur.night !== undefined ? cur.night : cur.day) - cur.day) > 0.01) {   // Octopus listed one rate for a tariff we know has two: keep the typed rates rather than make both the same
    PropertiesService.getScriptProperties().setProperty('TARIFF_LIVE_ERR', 'Octopus listed a single rate for ' + live.name + ', so the typed night and day rates were kept.');
    cur.name = live.name; return null;
  }
  cur.name = live.name; cur.night = live.night; cur.day = live.day; cur.variable = live.variable; cur.fromOctopus = true;
  if (live.nightFrom !== null) { cur.nightFrom = live.nightFrom; if (live.nightTo !== null) cur.nightTo = live.nightTo; }
  if (live.standing !== null) { var st = null; (CONFIG.standing || []).forEach(function (x) { if (x.from <= today) st = x; }); if (st) st.p = live.standing; }
  return live;
}

function tariffCurRates_(date) {
  var cur = tariffAt_(date), st = standingAt_(date);
  if (!cur) return null;
  function hm(h) { var hh = Math.floor(h), mm = Math.round((h - hh) * 60); return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm; }
  return { night: cur.night, day: cur.day, from: hm(cur.nightFrom), to: hm(cur.nightTo), standing: st };
}

/* ---------- Saved price cache -------------------------------------------------------------------------------
 * Product details and past unit rates rarely change, so they are kept in a sheet ("TariffCache") and reused. A scan you start yourself accepts
 * anything saved in the last 8 hours (details: 36 hours), so it only fetches what is missing. The scan that runs by itself every 3 hours
 * refreshes anything older than 3 hours (details: 12), so the saved copy is always fresh and your scan is quick. */
var TC_ = null, TARIFF_WARM_ = false;
function tcTtl_(kind) { return kind === 'cand' ? (TARIFF_WARM_ ? 12 : 36) * 3600e3 : (TARIFF_WARM_ ? 3 : 8) * 3600e3; }
function tcLoad_() {
  if (TC_) return TC_;
  TC_ = {};
  try {
    var sh = sheet_('TariffCache'), n = sh.getLastRow(); if (n < 2) return TC_;
    var parts = {};
    sh.getRange(2, 1, n - 1, 5).getValues().forEach(function (r) { if (r[0]) { (parts[r[0]] = parts[r[0]] || { at: Number(r[1]), n: Number(r[3]), p: [] }).p[Number(r[2])] = String(r[4]); } });
    Object.keys(parts).forEach(function (k) { var e = parts[k]; if (e.p.length === e.n && e.p.every(function (x) { return x !== undefined; })) { try { TC_[k] = { at: e.at, v: JSON.parse(e.p.join('')) }; } catch (x) { /* damaged entry: refetch */ } } });
  } catch (e0) { TC_ = {}; }
  return TC_;
}
function tcGet_(key, maxAgeMs, now) { var e = tcLoad_()[key]; return e && now - e.at < maxAgeMs ? e.v : null; }
function tcPut_(key, v, now) { tcLoad_()[key] = { at: now, v: v, dirty: true }; TC_.__dirty = true; }
/** Writes the whole cache in one go (drops anything older than 3 days). Called after every batch so a run that is cut short still keeps its progress. */
function tcSave_(now) {
  if (!TC_ || !TC_.__dirty) return;
  var rows = [];
  Object.keys(TC_).forEach(function (k) {
    if (k === '__dirty') return; var e = TC_[k]; if (e.seeded) return;   // copies from GitHub are not written back to the sheet
    if (now - e.at > 3 * 86400e3) return;   // (this line had slipped into the comment above until 23 Dec 2026, so old prices were never dropped)
    var txt = JSON.stringify(e.v), n = Math.max(1, Math.ceil(txt.length / 45000));
    for (var i = 0; i < n; i++) rows.push([k, e.at, i, n, txt.slice(i * 45000, (i + 1) * 45000)]);
  });
  try {
    var sh = sheet_('TariffCache'); if (sh.getLastRow() < 1) sh.getRange(1, 1, 1, 5).setValues([['key', 'saved_at', 'part', 'parts', 'json']]);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 5).clearContent();
    if (rows.length) sh.getRange(2, 1, rows.length, 5).setValues(rows);
    TC_.__dirty = false;
  } catch (e) { log_('WARN', 'tariff cache not saved: ' + e.message); }
}
function tcSlim_(d) { var o = {}; Object.keys(d || {}).forEach(function (k) { if (!/^(single|dual)_register_|^sample_|^links$/.test(k)) o[k] = d[k]; }); return o; }

/* ---------- Prices fetched by GitHub ---------------------------------------------------------------------------
 * Fetching hundreds of price lists from Google is slow and capped at 6 minutes a run. A GitHub job (tariffs/fetch.mjs) does the fetching, side by side and
 * with no cap, every 2 hours or on request, and saves live/tariffs.json in the shape of the saved-price cache above. A scan drops that file in first, so
 * almost nothing is left to fetch and the scan is mostly pricing. If the file is missing or old the scan simply fetches as before. */
var TF_PAGES_ = null;   // export prices read off EDF's and Fuse's own pages: {edf12: {p, name, at, err, errAt}, fuse: {...}}
var TF_GH_FILE = 'live/tariffs.json', TF_GH_MAX_MS = 6 * 3600e3;
function tcSeedGithub_(now, region) {
  var info = { used: false, ageMin: null, note: '' };
  if (!ghConfigured_()) { info.note = 'GitHub is not set up'; return info; }
  var f;
  try { f = JSON.parse(ghReadText_(TF_GH_FILE)); } catch (e) { info.note = 'no copy from GitHub yet'; return info; }
  TF_PAGES_ = f.pages || null;
  info.ageMin = Math.round((now - f.made) / 60000); info.file = { made: f.made, from: f.from, until: f.until, region: f.region };
  if (!f.sources || f.region !== region || !(now - f.made < TF_GH_MAX_MS)) { info.note = f.region !== region ? 'copy is for another region' : 'copy is ' + info.ageMin + ' min old'; return info; }
  TC_ = TC_ || {}; var n = 0;   // the copy replaces the saved-price sheet, so the sheet is not even read (it can hold megabytes)
  var put = function (k, v) { var e = TC_[k]; if (!e || e.at < f.made) { TC_[k] = { at: f.made, v: v, seeded: true }; n++; } };
  Object.keys(f.sources).forEach(function (id) {
    var S = f.sources[id];
    if (S.plist && S.plist.length) put('plist|' + id, S.plist);
    Object.keys(S.cand || {}).forEach(function (c) { put('cand|' + id + '|' + f.region + '|' + c, S.cand[c]); });
    Object.keys(S.rates || {}).forEach(function (c) { put('rates|' + id + '|' + c, S.rates[c]); });
  });
  info.used = n > 0; info.entries = n; return info;
}
/** Asks the GitHub job for a fresh copy covering what this scan needs (at most every 30 minutes, and only when the copy is old or does not cover it). */
function tariffAskGithub_(info, now, region, from, until) {
  if (!ghConfigured_()) return;
  var fl = info && info.file, covers = fl && fl.region === region && fl.from <= from && fl.until >= until - 20 * 86400e3 && now - fl.made < 100 * 60e3;
  if (covers) return;
  var props = PropertiesService.getScriptProperties();
  if (now - Number(props.getProperty('TF_GH_ASK') || 0) < 30 * 60e3) return;
  props.setProperty('TF_GH_ASK', String(now));
  try { ghWriteJson_('live/tariff-request.json', { asked: now, region: region, from: from, until: until }, 'Tariff prices request', true); }
  catch (e) { log_('WARN', 'Could not ask GitHub for tariff prices: ' + e.message); }
}

/** Details of each product for the region, from the cache where saved, else fetched. Returns [{p, code, standing}] in product order. */
function tariffCands_(src, regionCode, prods, now, diag, t0) {
  var ent = {}, need = [];
  prods.forEach(function (p) { var e = tcGet_('cand|' + src.id + '|' + regionCode + '|' + p.code, tcTtl_('cand'), now); if (e) ent[p.code] = e; else need.push(p); });
  for (var q = 0; q < need.length; q += 10) {
    if (q) Utilities.sleep(800);
    if (t0 && new Date().getTime() - t0 > TARIFF_BUDGET_MS) { TARIFF_INCOMPLETE_ = true; if (diag) diag.error = 'ran out of time'; break; }
    var batch = need.slice(q, q + 10), got = tariffFetchMany_(batch.map(function (p) { return src.base + '/products/' + p.code + '/'; }));
    batch.forEach(function (p, i) {
      var d = got[i]; if (!d) return;   // not fetched this time: leave it out rather than remember a failure
      var reg1 = d.single_register_electricity_tariffs && d.single_register_electricity_tariffs[regionCode], pay = reg1 && (reg1.direct_debit_monthly || reg1[Object.keys(reg1)[0]]);
      var e = pay && pay.code ? { p: tcSlim_(d), code: pay.code, standing: Number(pay.standing_charge_inc_vat), dd: !!reg1.direct_debit_monthly } : { none: true };
      ent[p.code] = e; tcPut_('cand|' + src.id + '|' + regionCode + '|' + p.code, e, now);
    });
    tcSave_(now);
  }
  // 1 Jan 2027: the product page can give the standing charge for another way to pay (EDF's Standard Variable: 60.5p there, 51.756p on Dad's letter). So for prices that can
  // change, and wherever the page has no Direct Debit entry, it is read from the standing-charge list, which says how each one is paid. Not read: the page's figure stays.
  var ask = prods.filter(function (p) { var e = ent[p.code]; if (!e || e.none || !(e.p.is_variable || e.dd === false)) return false; var k = tcGet_('stand|' + src.id + '|' + e.code, tcTtl_('cand'), now); if (k) { e.standing = k.p; return false; } return true; });
  if (ask.length && !(t0 && new Date().getTime() - t0 > TARIFF_BUDGET_MS)) for (var z = 0; z < ask.length; z += 10) {
    var sb = ask.slice(z, z + 10), sr = tariffFetchMany_(sb.map(function (p) { return src.base + '/products/' + p.code + '/electricity-tariffs/' + ent[p.code].code + '/standing-charges/?page_size=100'; }));
    sb.forEach(function (p, i) { var v = sr[i] ? ddNow_(sr[i].results, now) : null; if (v === null) return; var e = ent[p.code]; if (Math.abs(v - e.standing) > 0.11) log_('INFO', src.label + ' ' + (e.p.display_name || p.code) + ': standing charge by Direct Debit ' + v + 'p (its page says ' + e.standing + 'p).'); e.standing = v; tcPut_('stand|' + src.id + '|' + e.code, { p: v }, now); });
  }
  var out = [];
  prods.forEach(function (p) { var e = ent[p.code]; if (!e) return; if (e.none) { if (diag) diag.skippedMeter++; return; } out.push(e); });
  return out;
}

/** Unit rates for each candidate, from the cache where saved and covering the period, else fetched. Same shape as the API ({results:[...]}). */
function tariffRates_(src, cands, from, until, t0, now, diag) {
  var res = new Array(cands.length), need = [], iso = function (ms) { return new Date(ms).toISOString(); };
  var keyOf = function (c) { return 'rates|' + src.id + '|' + c.code; }, urlOf = function (c) { return src.base + '/products/' + c.p.code + '/electricity-tariffs/' + c.code + '/standard-unit-rates/?page_size=1500&period_from=' + iso(from) + '&period_to=' + iso(until); };
  cands.forEach(function (c, i) {
    var ttl = /agile/i.test(c.p.display_name || c.p.full_name || '') ? Math.min(tcTtl_('rates'), 2 * 3600e3) : tcTtl_('rates'), e = tcGet_(keyOf(c), ttl, now);
    if (e && e.from <= from && e.until >= until - 20 * 86400e3) res[i] = { results: e.rows.map(function (a) { return { valid_from: iso(a[0]), valid_to: a[1] === null ? null : iso(a[1]), value_inc_vat: a[2] }; }) };
    else need.push(i);
  });
  for (var k = 0; k < need.length; k += 10) {
    if (k) Utilities.sleep(800);
    if (new Date().getTime() - t0 > TARIFF_BUDGET_MS) { TARIFF_INCOMPLETE_ = true; if (diag) diag.error = 'ran out of time'; break; }
    var idx = need.slice(k, k + 10), got = tariffFetchMany_(idx.map(function (i) { return urlOf(cands[i]); }));
    idx.forEach(function (i, j) {
      var g = got[j]; if (g && g.next) { var pgs = 0; while (g.next && pgs++ < 8 && new Date().getTime() - t0 < TARIFF_BUDGET_MS) { var nx = tariffGet_(g.next); if (!nx) { g = null; break; } g = { results: g.results.concat(nx.results || []), next: nx.next }; } if (g && g.next) g = null; }   // long lists (half-hourly deals) come in pages: take them all, or none rather than a part
      res[i] = g;
      if (g && g.results && g.results.length) tcPut_(keyOf(cands[i]), { from: from, until: until, rows: ddRates_(g.results).map(function (r) { return [new Date(r.valid_from).getTime(), r.valid_to ? new Date(r.valid_to).getTime() : null, Number(r.value_inc_vat)]; }) }, now);
    });
    tcSave_(now);
  }
  return res;
}

function tariffExports_(src, regionCode, days, from, to, t0, now, useEst) {
  var prods = tariffLatest_(tariffProducts_(src).filter(function (p) { return p.direction === 'EXPORT' && tariffOpen_(p, now); })), details = [], cands = [], out = [];
  cands = tariffCands_(src, regionCode, prods, now, null, t0);
  var res = tariffRates_(src, cands, from, to, t0, now, null);
  cands.forEach(function (c, i) {
    var rr = res[i]; if (!rr || !rr.results || !rr.results.length) return;
    var rates = ddRates_(rr.results).map(function (r) { return { f: new Date(r.valid_from).getTime(), to: r.valid_to ? new Date(r.valid_to).getTime() : null, v: Number(r.value_inc_vat) }; }).sort(function (a, b) { return a.f - b.f; });
    var earn = 0, kwh = 0, lo = 1e9, hi = -1e9, ok = true;
    // peakP: price a battery sale would get. The history gives each half hour of the day an average price (so a lucky one-off spike on one day
    // does not count); the sale goes in that profile's six dearest half hours. slotP is that 48-slot profile.
    var psum = [], pcnt = [], si;
    for (si = 0; si < 48; si++) { psum[si] = 0; pcnt[si] = 0; }
    days.forEach(function (d) { d.slots.forEach(function (s) { var v = tariffRateAt_(rates, s.t); if (v === null || isNaN(v)) { ok = false; return; } var x = useEst ? s.est : s.ex; earn += x * v; kwh += x; if (v < lo) lo = v; if (v > hi) hi = v; var q = Math.round(hourOf_(new Date(s.t)) * 2) % 48; psum[q] += v; pcnt[q]++; }); });
    var prof = [], pk = 0, pkN = 0;
    for (si = 0; si < 48; si++) if (pcnt[si] >= 3) prof.push(psum[si] / pcnt[si]); else prof.push(null);
    var good = prof.filter(function (v) { return v !== null; }).sort(function (x, y) { return y - x; });
    if (good.length >= 24) { var top6 = good.slice(0, 6), sm6 = 0; top6.forEach(function (v) { sm6 += v; }); pk = sm6 / top6.length; pkN = 1; }
    if (!ok) return;
    var nm = String(c.p.display_name || c.p.full_name), blocked = [];
    if (c.p.is_restricted) blocked.push('restricted offer (special customers only)');
    if (/\bzero\b|staff|employee|pilot|trial|loyalty/i.test(nm)) blocked.push('special offer, not open to everyone');
    blocked = blocked.concat(tariffNeedsKit_(nm, c.p.code));
    out.push({ peakP: pkN ? round_(pk, 1) : null, slotP: prof.map(function (v) { return v === null ? null : round_(v, 1); }), name: src.id === 'octopus' ? nm : src.label + ' ' + nm, code: c.p.code, sid: src.id, supplier: src.label, kind: /agile/i.test(nm) ? 'Half-hourly prices (Agile)' : (lo === hi ? 'One rate' : 'Rate changes by time of day'), earnP: round_(earn, 0), lowP: round_(lo, 1), highP: round_(hi, 1), avgP: kwh > 0 ? round_(earn / kwh, 1) : round_(lo, 1), term: Number(c.p.term) || 0, variable: !!c.p.is_variable, exitFeeP: c.p.exit_fees_inc_vat ? Number(c.p.exit_fees_inc_vat) : 0, flux: /flux/i.test(nm), blocked: blocked.join('; ') });
  });
  return out;
}

function tariffKraken_(src, regionCode, days, from, to, cur, nDays, t0, now) {
  var diag = { id: src.id, label: src.label, products: 0, priced: 0, skippedMeter: 0, noRates: 0, error: '' };
  var prods = tariffProducts_(src);
  if (!prods.length) { diag.error = 'did not return a product list'; return { rows: [], diag: diag }; }
  var watch = prods.filter(function (p) { return p.direction !== 'EXPORT' && /intelligent|\bINTELLI/i.test(String(p.display_name || p.full_name || '') + ' ' + p.code); });
  prods = tariffLatest_(prods.filter(function (p) { return p.direction !== 'EXPORT' && tariffOpen_(p, now); }));
  diag.older = prods.dropped; diag.products = prods.length;
  var cands = tariffCands_(src, regionCode, prods, now, diag, t0);
  var res = tariffRates_(src, cands, from, Math.max(to, t0) + 150 * 86400e3, t0, now, diag);
  var rows = [], kwhAll = 0; days.forEach(function (d) { d.slots.forEach(function (s) { kwhAll += s.kwh; }); });
  cands.forEach(function (c, i) {
    var rr = res[i]; if (!rr || !rr.results || !rr.results.length || isNaN(c.standing)) { diag.noRates++; return; }
    var rates = ddRates_(rr.results).map(function (r) { return { f: new Date(r.valid_from).getTime(), to: r.valid_to ? new Date(r.valid_to).getTime() : null, v: Number(r.value_inc_vat) }; }).sort(function (a, b) { return a.f - b.f; });
    var cost = 0, ok = true, lo = 1e9, hi = -1e9;
    days.forEach(function (d) { d.slots.forEach(function (s) { var v = tariffRateAt_(rates, s.t); if (v === null || isNaN(v)) { ok = false; return; } cost += s.kwh * v; if (v < lo) lo = v; if (v > hi) hi = v; }); cost += c.standing; });
    if (!ok) { diag.noRates++; return; }
    var nm = String(c.p.display_name || c.p.full_name), term = Number(c.p.term) || 0;
    var isAgile = /agile/i.test(nm), avgP = kwhAll > 0 ? (cost - c.standing * nDays) / kwhAll : lo;
    var si = []; for (var q = 0; q < 48; q++) si.push(null); (days[days.length - 1].slots || []).forEach(function (s) { si[Math.round(hourOf_(new Date(s.t)) * 2) % 48] = tariffRateAt_(rates, s.t); });   // today's prices through the day, for the full-year run (TariffYear.gs)
    rows.push({ slotI: si, next: c.p.is_variable && !isAgile ? tariffNext_(rates, si, now) : [], known: isAgile ? [] : tariffKnown_(rates, TARIFF_W_, now), sid: src.id, blocked: tariffBlockedBy_(c.p, nm, avgP, isAgile), name: src.id === 'octopus' ? nm : src.label + ' ' + nm, code: c.p.code, supplier: src.label, kind: tariffKind_(c.p, rates), costP: round_(cost, 0), dayP: round_(cost / nDays, 1), diffDayP: round_((cost - cur) / nDays, 1), lowP: round_(lo, 1), highP: round_(hi, 1), standingP: round_(c.standing, 1), term: term, variable: !!c.p.is_variable, cheapP: tariffCheapP_(rates, days), exitFeeP: tariffExitFee_(c.p), ev: /intelligent|ev|electric/i.test(nm) && /intelligent|\bEV\b|GoElectric|Drive/i.test(nm), green: !!c.p.is_green, other: src.id !== 'octopus' });
    diag.priced++;
  });
  diag.watch = watch.map(function (p) {
    var why = !tariffOpen_(p, now) ? 'not on sale to new customers (closed or not started)' : prods.indexOf(p) < 0 ? 'an older version, a newer one is used' : !cands.some(function (c) { return c.p.code === p.code; }) ? 'no electricity tariff for your region/meter in the feed' : rows.some(function (r) { return r.code === p.code; }) ? 'priced and in the list' : 'the feed gave no usable rates';
    return { name: String(p.display_name || p.full_name || p.code), code: p.code, why: why };
  });
  return { rows: rows, diag: diag };
}

/**
 * Why a deal cannot be taken by this house, or '' if it can. Uses Octopus's own "restricted" flag, special-offer names and the
 * equipment in CONFIG.equipment (smart meter, electric car, heat pump, solar, battery).
 */
/** Pure: the Direct Debit prices only. Many flat deals list a dearer price for other ways to pay over the same dates (24 Dec 2026); the lower one is Direct Debit. */
function ddNow_(results, now) { var v = null; ddRates_(results).forEach(function (r) { var x = Number(r.value_inc_vat); if (new Date(r.valid_from).getTime() <= now && (!r.valid_to || new Date(r.valid_to).getTime() > now) && isFinite(x) && (v === null || x < v)) v = x; }); return v; }
function ddRates_(results) {
  var by = {}, out = [];
  (results || []).forEach(function (r) { if (r.payment_method === 'NON_DIRECT_DEBIT') return; var k = r.valid_from + '|' + (r.valid_to || ''); if (by[k] === undefined) { by[k] = out.length; out.push(r); } else if (Number(r.value_inc_vat) < Number(out[by[k]].value_inc_vat)) out[by[k]] = r; });
  return out;
}
function tariffBlockedBy_(p, nm, avgP, isAgile) {   // the kit a deal needs, by name: tariffNeedsKit_
  var eq = CONFIG.equipment || {}, why = [];
  if (p.is_restricted) why.push('restricted offer (special customers only)');
  if (/\bzero\b|staff|employee|pilot|trial|loyalty|existing customer/i.test(nm)) why.push('special offer, not open to everyone');
  if (/\bOEV\b|EV saver/i.test(nm + ' ' + String((p && p.description) || ''))) why.push('only for Octopus Electric Vehicles (OEV) customers');
  if (/intelligent|\bIOG\b|go ?electric|\bEV\b|electric driver|pod power|pod point|charger|drive/i.test(nm) && !eq.ev) why.push('needs an electric car or charger (none yet)');
  why = why.concat(tariffNeedsKit_(nm, p && p.code));
  if (/\bsnug\b|storage heat|night storage/i.test(nm) && !eq.storageHeaters) why.push('designed for electric storage heaters (none here)');
  if (/flux|solar|battery|export bundle/i.test(nm) && !(eq.solar && eq.battery)) why.push('needs solar and a battery');
  if (!isAgile && !p.is_tracker && avgP < 3) why.push('price looks wrong (about 0p)');
  return why.join('; ');
}

/**
 * Pure: what a deal needs that this house doesn't have, from its name and code alone, so a saved comparison can be checked again (tariffRecheck_).
 * 24 Dec 2026 (Billy): EDF's Pod Point deals are only for homes with a Pod Point charger; Dad has a zappi.
 */
function tariffNeedsKit_(nm, code) {
  var eq = CONFIG.equipment || {}, why = [], s = String(nm || '') + ' ' + String(code || '').replace(/_/g, ' ');
  if (/\bpod ?(point|power|drive)\b/i.test(s) && !/pod/i.test(String(eq.evCharger || ''))) why.push('needs a Pod Point charger');
  if (/battery boost/i.test(s)) why.push('needs an E.ON Battery Boost battery');
  if (/export premium/i.test(s)) why.push('needs a system E.ON installed');
  if (/heat ?pump|\bnext pumped\b/i.test(s) && !eq.heatPump) why.push('needs a heat pump');
  if (/\bcosy\b/i.test(s) && !eq.heatPump) why.push('needs a heat pump, electric boiler or electric radiators');
  if (/\bpayg\b|pre-?pay|pay as you go|key and card/i.test(s) && !eq.prepayMeter) why.push('needs a prepayment meter');
  if (/\bscoot\b/i.test(s) && !eq.mobilityScooter) why.push('for mobility scooters');
  if (/do not use/i.test(s)) why.push('a test entry, not a real deal');
  (CONFIG.cantHave || []).forEach(function (c) { if (new RegExp(c.re, 'i').test(s)) why.push(c.why); });   // asked for and refused
  return why;
}
/** Pure: a saved comparison with today's rules applied (import deals; export deals are paired when the scan runs), so a rule added since it was made counts straight away. */
function tariffRecheck_(r) {
  if (!r || !r.tariffs) return r;
  return Object.assign({}, r, { tariffs: r.tariffs.map(function (t) { if (t.blocked) return t; var w = tariffNeedsKit_(t.name, t.code); return w.length ? Object.assign({}, t, { blocked: w.join('; ') }) : t; }) });
}

/** Our real grid purchases, half hour by half hour, over the last complete days that have enough readings. */
/** One finished day as the scan needs it, worked out from the readings (the slow part: several sheet reads). Null when the readings do not cover enough of it. */
function tariffDayBuild_(d) {
  var st = dayStartMs_(d), en = nextDayStartMs_(st), act = dayInputs_(st, en).act;
  if (act.coverage < CONFIG.shadow.minReadingCoverage) return null;
  return { date: d, startMs: st, slots: act.slots.map(function (s) { return { t: s.t, kwh: s.ok ? s.importKwh : 0, cur: s.imp, ex: s.ok ? s.exportKwh : 0, est: s.ok ? Math.max(0, Math.min(CONFIG.planner.exportLimitKw * 0.5, s.pv * 0.5 - s.load * 0.5 - s.chargeKwh)) : 0, expP: s.exp }; }) };
}
/**
 * The last finished days as the scan needs them. A finished day never changes, so each is worked out once and kept in a sheet ("TariffUsage", one row per day,
 * five numbers per half hour); a scan then reads one sheet instead of redoing the readings for every day. The last two days are always redone, in case readings were still arriving.
 */
function tariffUsage_(now) {
  var today = localDate_(now), first = CONFIG.tariffs[0].from, days = [], d = today, guard = 0, keep = {}, sh = null, fresh = [];
  try {
    sh = sheet_('TariffUsage'); var n = sh.getLastRow();
    if (n > 1) sh.getRange(2, 1, n - 1, 2).getValues().forEach(function (r) { var k = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); try { keep[k] = JSON.parse(r[1]); } catch (e) { /* damaged row: redo it */ } });
  } catch (e0) { sh = null; }
  while (guard++ < 60 && days.length < TARIFF_WINDOW_DAYS) {
    d = localDate_(dayStartMs_(d) - 12 * 3600e3);
    if (d < first) break;
    var st = dayStartMs_(d), recent = now - st < 2.5 * 86400e3, c = keep[d], day = null;
    if (c && !recent) {
      if (c.skip) continue;
      if (c.k && c.k.length === 48 * 5) { day = { date: d, startMs: st, slots: [] }; for (var i = 0; i < 48; i++) day.slots.push({ t: st + i * SLOT_MS, kwh: c.k[i], cur: c.k[48 + i], ex: c.k[96 + i], est: c.k[144 + i], expP: c.k[192 + i] }); }
    }
    if (!day && !(c && c.skip && !recent)) {
      day = tariffDayBuild_(d);
      if (!recent) fresh.push([d, JSON.stringify(day ? { k: [].concat(day.slots.map(function (s) { return round_(s.kwh, 4); }), day.slots.map(function (s) { return round_(s.cur, 3); }), day.slots.map(function (s) { return round_(s.ex, 4); }), day.slots.map(function (s) { return round_(s.est, 4); }), day.slots.map(function (s) { return round_(s.expP, 3); })) } : { skip: 1 })]);
    }
    if (day) days.unshift(day);
  }
  if (sh && fresh.length) { try { if (sh.getLastRow() < 1) sh.getRange(1, 1, 1, 2).setValues([['date', 'usage']]); var at = sh.getLastRow() + 1; sh.getRange(at, 1, fresh.length, 2).setValues(fresh.map(function (r) { return [String(r[0]), r[1]]; })); } catch (e1) { log_('WARN', 'tariff usage not saved: ' + e1.message); } }
  var dcap = CONFIG.planner.exportDailyKwh;   // a daily energy limit, if one is set (0 = none; the agreed limit is 6 kW of power): scale each day's estimated export down to it
  if (dcap > 0) days.forEach(function (d) { var tot = 0; d.slots.forEach(function (s) { tot += s.est; }); if (tot > dcap) d.slots.forEach(function (s) { s.est *= dcap / tot; }); });
  return days;
}

/** Price (p/kWh) at time t from rate periods sorted by validFrom. Before the tariff existed it borrows the same time of a later day. */
/**
 * 31 Dec 2026: a variable deal's prices on the days ahead when they change, from the supplier's own list: [{from: 'YYYY-MM-DD', p48}]. A deal entered to start on a later day
 * was saved at today's price (EDF from 1 January went in at December's 26.6p, not January's 33.05p).
 */
function tariffNext_(rates, today48, now) {
  var seen = {}, out = [], last = today48; if (!deal48_(last)) return out;
  rates.map(function (r) { return r.f; }).filter(function (f) { return f > now && f < now + 120 * 86400e3; }).sort(function (a, b) { return a - b; }).forEach(function (f) {
    var ds = localDate_(f), a = dayStartMs_(ds), p = []; if (seen[ds] || ds <= localDate_(now)) return; seen[ds] = 1;
    for (var q = 0; q < 48; q++) p.push(tariffRateAt_(rates, a + q * 1800e3)); if (!deal48_(p)) return;
    if (p.some(function (v, i) { return Math.abs(v - last[i]) > 0.05; })) { out.push({ from: ds, p48: p }); last = p; }
  });
  return out.slice(0, 4);
}
/**
 * Rate changes the supplier has already published: the rates list has entries starting on a future date. For each change the step is the usage-weighted
 * price just after it against just before it. w is the house's grid use by half hour of the day. Half-hourly (Agile) deals are skipped: they move every slot.
 * Returns [{ym:'2027-01', ratio:1.26, ms}] in date order.
 */
function tariffKnown_(rates, w, now) {
  if (!rates || !rates.length) return [];
  var fs = rates.map(function (r) { return r.f; }).filter(function (f) { return f > now + 3 * 86400e3; }).sort(function (a, b) { return a - b; }), out = [], lastD = 0;
  var tot = 0; for (var q0 = 0; q0 < 48; q0++) tot += (w && w[q0]) || 0; if (tot <= 0) { w = []; for (var q1 = 0; q1 < 48; q1++) w.push(1); }
  fs.forEach(function (D) {
    if (lastD && D - lastD < 14 * 86400e3) return;
    var a = 0, b = 0, ok = true;
    for (var q = 0; q < 48; q++) {
      var wq = w[q] || 0, after = tariffRateAt_(rates, D + q * 1800e3), before = tariffRateAt_(rates, D - 86400e3 + q * 1800e3);
      if (after === null || before === null || isNaN(after) || isNaN(before)) { ok = false; break; }
      a += wq * after; b += wq * before;
    }
    lastD = D;
    if (!ok || b <= 0) return;
    var ratio = a / b; if (ratio < 0.5 || ratio > 2 || Math.abs(ratio - 1) < 0.002) return;
    out.push({ ym: Utilities.formatDate(new Date(D + 3600e3), CONFIG.tz || 'Europe/London', 'yyyy-MM'), ratio: Math.round(ratio * 10000) / 10000, ms: D });
  });
  return out;
}

function tariffRateAt_(rates, t) {
  function find(ms) {
    var lo = 0, hi = rates.length - 1, hit = null;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (rates[mid].f <= ms) { hit = rates[mid]; lo = mid + 1; } else hi = mid - 1; }
    return hit && (hit.to === null || ms < hit.to) ? hit.v : null;
  }
  var v = find(t), k;
  for (k = 1; v === null && k <= 90; k++) v = find(t + k * 86400e3);
  return v;
}

/** Pure: the exit fee in pence: the feed's figure, or the one written in the deal's description when the feed leaves it blank. */
function tariffExitFee_(p) {
  if (p && p.exit_fees_inc_vat) return Number(p.exit_fees_inc_vat); var d = String((p && p.description) || '').replace(/<[^>]+>/g, ' '), m = /\u00a3\s?(\d+)\s+(?:early\s+)?exit fee/i.exec(d) || /exit fee of \u00a3\s?(\d+)/i.exec(d);
  return m ? Number(m[1]) * 100 : 0;
}

function tariffKind_(p, rates) {
  var s = {}, n = 0; rates.forEach(function (r) { if (!s[r.v]) { s[r.v] = 1; n++; } });
  var nm = String(p.display_name || p.full_name || '');
  if (/agile/i.test(nm)) return 'Half-hourly prices (Agile)';
  if (p.is_tracker) return 'Tracker (changes daily)';
  if (n >= 3 && rates.length > 40) return 'Half-hourly or daily prices';
  if (n >= 2) return 'Cheap and peak rates by time of day';
  return p.is_variable ? 'One rate, can change' : 'One rate, fixed';
}

function tariffScan() {
  requireOwner_();
  var lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) throw new Error('A scan is already running. Try again in a minute.');
  try { return tariffScanRun_(new Date().getTime()); } finally { lock.releaseLock(); }
}

function tariffScanRun_(now) {
  var T = [], tl = new Date().getTime(), lap = function (label) { var n = new Date().getTime(); T.push([label, Math.round((n - tl) / 100) / 10]); tl = n; try { var s0 = parseJson_(prop_('TARIFF_SCAN_STATE'), null); if (s0 && s0.state === 'running') { s0.note = 'done: ' + label; s0.u = n; PropertiesService.getScriptProperties().setProperty('TARIFF_SCAN_STATE', JSON.stringify(s0)); } } catch (eN) { /* progress note only */ } };   // where the time goes, shown on the page
  var liveCur = tariffApplyLive_(now), outlook = null; lap('Your Octopus account');
  try { outlook = outlookRefresh_(now); } catch (eO) { log_('WARN', 'Cap outlook not refreshed: ' + eO.message); outlook = parseJson_(prop_('OUTLOOK_AUTO'), null); }
  lap('Cap forecast');
  var t0 = new Date().getTime(), reg = tariffRegion_(), days = tariffUsage_(now); lap('Your readings');
  if (!days.length) throw new Error('Needs at least one full day of readings (80% covered). Press "Load past days from Solis" in Settings if the days exist in SolisCloud.');
  var from = days[0].startMs, to = nextDayStartMs_(days[days.length - 1].startMs), nDays = days.length;
  var ghInfo = { used: false, note: '' }; try { ghInfo = tcSeedGithub_(now, reg.region); tariffAskGithub_(ghInfo, now, reg.region, from, to + 160 * 86400e3); } catch (eG) { ghInfo.note = 'GitHub copy failed: ' + String(eG.message).slice(0, 80); }
  lap(ghInfo.used ? 'GitHub price copy (' + ghInfo.entries + ' prices)' : 'GitHub price copy (' + ghInfo.note + ')');
  var kwhTotal = 0; days.forEach(function (d) { d.slots.forEach(function (s) { kwhTotal += s.kwh; }); });
  TARIFF_W_ = []; for (var qw = 0; qw < 48; qw++) TARIFF_W_.push(0); days.forEach(function (d) { d.slots.forEach(function (s) { var qd = Math.round(hourOf_(new Date(s.t)) * 2) % 48; TARIFF_W_[qd] += s.kwh; }); });
  // current deal: what the settings say was charged
  var stand = function (date) { return standingAt_(date); };
  var cur = 0, standSum = 0; days.forEach(function (d) { d.slots.forEach(function (s) { cur += s.kwh * s.cur; }); cur += stand(d.date); standSum += stand(d.date); });
  var curName = CONFIG.tariffs.filter(function (t) { return t.from <= days[days.length - 1].date; }).pop().name;
  TARIFF_LISTS = {}; TARIFF_INCOMPLETE_ = false;
  var exAct = 0, exEst = 0, curEx = 0; days.forEach(function (d) { d.slots.forEach(function (s) { exAct += s.ex; exEst += s.est; }); });
  var useEst = exAct < 2 && exEst > exAct;   // export not running yet (not approved): use the solar left over after the house and battery
  days.forEach(function (d) { d.slots.forEach(function (s) { curEx += (useEst ? s.est : s.ex) * s.expP; }); });
  var exKwh = useEst ? exEst : exAct;
  var out = [], sources = [], partial = false, skipped = 0;
  TARIFF_SOURCES.forEach(function (src) {
    var r;
    try { r = tariffKraken_(src, reg.region, days, from, to, cur, nDays, t0, now); } catch (e) { r = { rows: [], diag: { id: src.id, label: src.label, products: 0, priced: 0, error: e.message } }; }
    lap(src.label + ' import prices'); out = out.concat(r.rows); sources.push(r.diag); if (r.diag.error === 'ran out of time') partial = true; skipped += r.diag.skippedMeter || 0;
  });
  if (TARIFF_INCOMPLETE_) throw new Error('CONTINUE_FETCH');   // prices still missing: everything fetched so far is saved, so the next run carries on from there
  if (!sources[0].priced && sources[0].error) throw new Error('Octopus ' + sources[0].error + '. Try again later.');
  // export deals, per supplier, plus any typed into the OtherExports sheet
  var exps = [];
  TARIFF_SOURCES.forEach(function (src, i) {
    if (sources[i].error && !sources[i].priced) return;
    try { exps = exps.concat(tariffExports_(src, reg.region, days, from, to, t0, now, useEst)); } catch (e) { sources[i].exportError = e.message; }
    lap(src.label + ' export prices');
  });
  if (TARIFF_INCOMPLETE_) throw new Error('CONTINUE_FETCH');
  tariffOtherExports_().forEach(function (o) {
    var e = round_(exKwh * o.rate, 0); exps.push({ peakP: o.rate, name: o.name, code: '', sid: o.sid, supplier: o.needs, kind: 'One rate (entered by hand)', earnP: e, lowP: o.rate, highP: o.rate, avgP: o.rate, term: 0, exitFeeP: 0, flux: false, blocked: tariffNeedsKit_(o.name, '').join('; '), manual: true });
  });
  // a year ahead, Agile Outgoing is taken at what each month really paid last time, not at the last two weeks (Projection.gs)
  var agY = agileYearPays_(); if (agY) exps.forEach(function (e) { if (e.sid === 'octopus' && /agile outgoing/i.test(e.name)) e.monthPays = agY; });
  // 24 Dec 2026: an export deal that pays more at teatime was priced all year at December's average, when nearly all of it is sold then. Each month now
  // gets that deal's own prices against when the sun shines, as Agile does.
  exps.forEach(function (e) { var a = e.slotP; if (e.monthPays || !a || a.length !== 48 || a.some(function (v) { return v === null; }) || Math.max.apply(null, a) - Math.min.apply(null, a) < 0.1) return; e.monthPays = []; for (var m = 0; m < 12; m++) e.monthPays.push(agileMonthPays_(a, m, CONFIG.lat)); });
  exps.sort(function (a, b) { return b.earnP - a.earnP; });
  // other suppliers: rates typed into the OtherTariffs sheet (no free public price feed exists for them)
  tariffOthers_().forEach(function (o) {
    var c = 0, lo = 1e9, hi = -1e9;
    days.forEach(function (d) { d.slots.forEach(function (s) { var h = hourOf_(new Date(s.t)), night = o.night !== null && (o.nightFrom > o.nightTo ? (h >= o.nightFrom || h < o.nightTo) : (h >= o.nightFrom && h < o.nightTo)), v = night ? o.night : o.day; c += s.kwh * v; if (v < lo) lo = v; if (v > hi) hi = v; }); c += o.standing; });
    var so = []; for (var q = 0; q < 48; q++) { var hq = q / 2; so.push(o.night !== null && (o.nightFrom > o.nightTo ? (hq >= o.nightFrom || hq < o.nightTo) : (hq >= o.nightFrom && hq < o.nightTo)) ? o.night : o.day); }
    out.push({ slotI: so, name: o.name, code: '', kind: o.night !== null ? 'Cheap and peak rates by time of day (entered by hand)' : 'One rate (entered by hand)', costP: round_(c, 0), dayP: round_(c / nDays, 1), diffDayP: round_((c - cur) / nDays, 1), lowP: round_(lo, 1), highP: round_(hi, 1), standingP: round_(o.standing, 1), term: o.term, exitFeeP: 0, ev: false, manual: true });
  });
  // Intelligent Octopus Go: if Octopus's feed did not give a usable row, price it from the rates in Config so it can always be compared.
  if (!out.some(function (r) { return /intelligent octopus go/i.test(r.name) && !/flux|max|fixed|saver/i.test(r.name) && !r.manual && r.sid === 'octopus'; })) {   // Flux is a different product, so its presence must not hide plain Intelligent Go
    var ig = (CONFIG.candidateTariffs || []).filter(function (x) { return /intelligent/i.test(x.name); })[0], stg = ig ? { p: ig.standing } : null;
    if (ig && stg) {
      var ic = 0, ilo = 1e9, ihi = -1e9;
      days.forEach(function (d) { d.slots.forEach(function (s) { var h = hourOf_(new Date(s.t)), night = ig.nightFrom > ig.nightTo ? (h >= ig.nightFrom || h < ig.nightTo) : (h >= ig.nightFrom && h < ig.nightTo), v = night ? ig.night : ig.day; ic += s.kwh * v; if (v < ilo) ilo = v; if (v > ihi) ihi = v; }); ic += stg.p; });
      var sg = []; for (var qg = 0; qg < 48; qg++) { var hg = qg / 2; sg.push((ig.nightFrom > ig.nightTo ? (hg >= ig.nightFrom || hg < ig.nightTo) : (hg >= ig.nightFrom && hg < ig.nightTo)) ? ig.night : ig.day); }
      out.push({ slotI: sg, sid: 'octopus', name: ig.name, code: ig.productPrefix || '', supplier: 'Octopus', kind: 'Cheap and peak rates by time of day', costP: round_(ic, 0), dayP: round_(ic / nDays, 1), diffDayP: round_((ic - cur) / nDays, 1), lowP: round_(ilo, 1), highP: round_(ihi, 1), standingP: round_(stg.p, 1), term: 0, variable: true, cheapP: ig.night, exitFeeP: 0, blocked: '', ev: true, manual: true });
    }
  }
  // EDF and E.ON Next one-rate deals from Tariff Tracker
  var tt = { rows: [], error: '' };
  try { tt = tariffTrackerRows_(reg.region.slice(1)); } catch (e) { tt.error = e.message; }
  var haveNative = {}; sources.forEach(function (d) { if (d.priced) haveNative[d.id] = true; });
  tt.rows.filter(function (r) { return !haveNative[r.source]; }).forEach(function (r) {
    var u = Number(r.unit_p_kwh), st = Number(r.standing_p_day), c = kwhTotal * u + st * nDays, sup = r.source === 'eonnext' ? 'E.ON Next' : r.source === 'edf' ? 'EDF' : String(r.supplier || r.source || '');
    out.push({ slotI: tyFlat_(u), name: sup + ' ' + r.tariff, code: String(r.product_code || ''), kind: (r.kind === 'fixed' ? 'One rate, fixed' : 'One rate, can change') + ' (' + sup + ')', costP: round_(c, 0), dayP: round_(c / nDays, 1), diffDayP: round_((c - cur) / nDays, 1), lowP: u, highP: u, standingP: st, term: Number(r.term_months) || 0, exitFeeP: r.exit_fee_gbp ? Number(r.exit_fee_gbp) * 100 : 0, variable: r.kind !== 'fixed', ev: false, other: true });
  });
  var fx = Number(prop_('FIXED_UNIT_P')), fs = Number(prop_('FIXED_STANDING_P'));
  if (fx && !isNaN(fs)) { var fc = kwhTotal * fx + fs * nDays; out.push({ slotI: tyFlat_(fx), name: prop_('FIXED_LABEL') || 'Rate you entered in Settings', code: '', kind: 'One rate (entered by hand)', costP: round_(fc, 0), dayP: round_(fc / nDays, 1), diffDayP: round_((fc - cur) / nDays, 1), lowP: fx, highP: fx, standingP: fs, term: 0, exitFeeP: 0, ev: false, manual: true }); }
  // pair each import deal with the best export deal that goes with it
  function bestExport(row) {
    var sid = row.sid || 'other', best = null;
    exps.forEach(function (e) {
      if (e.blocked) return;
      if (!(e.sid === sid || e.sid === 'any')) return;
      if (e.flux !== /flux/i.test(row.name)) return;            // Flux import and export only come as a pair
      if (!best || e.earnP > best.earnP) best = e;
    });
    return best;
  }
  var curNetP = cur - curEx;
  out.forEach(function (r) {
    var ee = bestExport(r);
    r.exportName = ee ? ee.name : ''; r.exportEarnP = ee ? ee.earnP : 0; r.exportDayP = ee ? round_(ee.earnP / nDays, 1) : 0;
    r.netP = round_(r.costP - r.exportEarnP, 0); r.netDayP = round_(r.netP / nDays, 1); r.diffNetDayP = round_((r.netP - curNetP) / nDays, 1);
  });
  out.sort(function (a, b) { return a.netP - b.netP; });
  // 12 / 18 / 24 / 36 month projection of every deal, import minus export (Projection.gs)
  var exSum = 0, exN = 0; days.forEach(function (d) { d.slots.forEach(function (s) { exSum += s.expP; exN++; }); });
  var curExAvg = exKwh > 0.5 ? curEx / exKwh : (exN ? exSum / exN : 0);
  PROJ_CUR_KNOWN_ = (!dealImport_(localDate_(now)) && liveCur && liveCur.rates && !/agile|tracker/i.test(liveCur.name || '')) ? tariffKnown_(liveCur.rates, TARIFF_W_, now) : [];
  lap('Other deals');
  var pj = projApplyAll_(now, out, exps, (cur - standSum) / Math.max(kwhTotal, 0.001), stand(days[days.length - 1].date), curExAvg, nDays, kwhTotal);
  out.sort(function (a, b) { return a.proj[12][2] - b.proj[12][2]; });
  // every deal through a full year (TariffYear.gs)
  var swE = dealMain_(dealOn_(deals_().imp, localDate_(now))), sw = swE ? dealTariff_(swE, localDate_(now), CONFIG.vatBackFrom) : null, year = null; try { var ci = tyFlat_(null); days[days.length - 1].slots.forEach(function (s) { ci[Math.round(hourOf_(new Date(s.t)) * 2) % 48] = s.cur; }); year = tariffYearApply_(now, out, exps, sw ? sw.p48 : ci, sw ? swE.standing * dealVat_(swE, localDate_(now), CONFIG.vatBackFrom) : stand(days[days.length - 1].date), sw); } catch (eY) { year = { error: String(eY.message).slice(0, 160) }; log_('WARN', 'Deals over a year: ' + year.error); }
  // the prices themselves, for when Dad switches (Deals.gs): kept with the result, not sent to the phones
  var dealList = { imp: out.filter(function (r) { return !r.blocked && deal48_(r.slotI) && !/tracker|agile|half-hourly/i.test(String(r.kind)); }).map(function (r) { return { name: r.name, sid: r.sid || '', code: r.code || '', p48: r.slotI, next: r.next && r.next.length ? r.next : undefined, standing: r.standingP, term: r.term || 0, variable: !!r.variable, exitFeeP: r.exitFeeP || 0 }; }),
    exp: exps.filter(function (e) { return !e.blocked; }).map(function (e) { var ag = e.sid === 'octopus' && /agile outgoing/i.test(e.name), p = deal48_(e.slotP) ? e.slotP : typeof e.avgP === 'number' ? tyFlat_(e.avgP) : null; return { name: e.name, sid: e.sid, kind: ag ? 'agile' : 'slots', p48: ag ? null : p, term: e.term || 0 }; }).filter(function (e) { return e.kind === 'agile' || deal48_(e.p48); }) };
  dealsFollow_(out, now);
  out.forEach(function (r) { delete r.slotI; delete r.next; }); lap('A full year of each deal');
  var rules = {}; exps.forEach(function (e) { rules[e.name] = exportRule_(e.sid, e.name); });
  var res = { deals: dealList, sellRules: rules, year: year, build: (typeof BUILD_NO !== 'undefined' ? BUILD_NO : 0), made: now, region: reg.label, days: nDays, from: days[0].date, to: days[days.length - 1].date, kwh: round_(kwhTotal, 1), current: { liveError: (liveCur && liveCur.at) ? '' : (prop_('OCTOPUS_API_KEY') ? String(prop_('TARIFF_LIVE_ERR') || '') : 'No Octopus API key saved'), fromOctopus: !!(liveCur && liveCur.at), tariffCode: liveCur ? liveCur.code : '', endMs: sw ? dealEndMs_(swE) : liveCur && liveCur.end ? liveCur.end : 0, exitP: sw ? (dealEndMs_(swE) > now ? swE.exitFeeP || 0 : 0) : liveCur && liveCur.exitP ? liveCur.exitP : 0, variableDeal: sw ? !(sw.term && !sw.variable) : liveCur ? !!liveCur.variable : true, switched: !!sw, sid: sw ? sw.sid : 'octopus', name: sw ? sw.name : curName, rates: tariffCurRates_(days[days.length - 1].date), costP: round_(cur, 0), dayP: round_(cur / nDays, 1), exportEarnP: round_(curEx, 0), exportDayP: round_(curEx / nDays, 1), netDayP: round_((cur - curEx) / nDays, 1), exportName: 'Agile Outgoing prices' }, tariffs: out.slice(0, 60), skippedDualRegister: skipped, partial: partial, v: 3, horizons: pj.horizons, exNames: pj.exNames, curProj: pj.curProj, timing: (lap('Projection'), T), curScen: pj.curScen, curScenC: pj.curScenC, curKnown: PROJ_CUR_KNOWN_, outlook: outlook ? { at: outlook.at, updated: outlook.updated || '', rows: outlook.rows || [] } : null, whatIf: pj.whatIf, model: pj.model, exports: exps.slice(0, 20).map(function (e) { var o = {}; Object.keys(e).forEach(function (k) { o[k] = e[k]; }); return o; }), exportMode: useEst ? 'estimated' : 'actual', exportKwh: round_(exKwh, 1), sources: sources, blockedCount: out.filter(function (x) { return x.blocked; }).length, trackerRows: tt.rows.length, trackerError: tt.error, seconds: Math.round((new Date().getTime() - t0) / 1000) };
  res.pages = TF_PAGES_; try { tariffNews_(now, res, exps, null); } catch (eN) { log_('WARN', 'Tariff price changes: ' + eN.message); }
  var json = JSON.stringify(res), sh = sheet_('TariffScan');
  // a spreadsheet cell holds at most 50,000 characters and a full scan is longer than that, so the result is split over several cells of the same row (read back by tariffRead_)
  var parts = [now], CH = 40000, NC = 16; for (var pi = 0; pi < json.length; pi += CH) parts.push(json.slice(pi, pi + CH));
  if (parts.length > NC) throw new Error('The scan result is too long to save (' + json.length + ' characters).');
  while (parts.length < NC) parts.push('');
  if (sh.getLastRow() < 2) sh.appendRow(parts); else sh.getRange(2, 1, 1, NC).setValues([parts]);
  var sp = PropertiesService.getScriptProperties(); sp.setProperty('TARIFF_SIG', tariffSig_(ghInfo.used && ghInfo.file ? ghInfo.file.made : 0, now)); sp.setProperty('TARIFF_SIG_AT', String(now));   // what this result was built from, so the hourly check knows when to redo it
  return res;
}

/** Rows of the OtherExports sheet: name, p/kWh paid for export, and which import supplier it needs (octopus, edf, eonnext, or any). */
function tariffOtherExports_() {
  var sh = sheet_('OtherExports'), last = sh.getLastRow(), out = [], map = { octopus: 'octopus', edf: 'edf', 'e.on next': 'eonnext', eon: 'eonnext', eonnext: 'eonnext', any: 'any', '': 'any' };
  if (last >= 2) sh.getRange(2, 1, last - 1, 3).getValues().forEach(function (r) {
    var name = String(r[0] || '').trim(), rate = Number(r[1]), need = String(r[2] || '').trim().toLowerCase();
    if (!name || r[1] === '' || isNaN(rate) || map[need] === undefined) return;
    out.push({ name: name, rate: rate, sid: map[need], needs: need ? String(r[2]).trim() : 'any' });
  });
  // Fuse Energy: 13p, variable and reviewed every quarter, open to customers of any import supplier; needs an MCS certificate and the network's approval (Fuse's SEG page, checked 24 Dec 2026).
  // EDF's SEG deals open to Dad (EDF page, checked 24 Dec 2026: Export 12m V2 pays 13p fixed for a year to existing EDF electricity customers, no exit fee; it had been left out here as withdrawn, but that was the version before it. The 18p Export Exclusive needs a Contact Solar purchase after 2 Mar 2026, so it isn't listed). EDF's price feed has no export products, so they are built in. E.ON's page (29 Nov 2026): Export Exclusive 13p needs an E.ON Next import tariff (not time-of-use); Flex Export 6p variable does not; Premium 17.5p needs an E.ON-installed system, so is not listed. All E.ON export tariffs need an MCS-certified install and a smart export meter, which is not yet confirmed for Dad; a row of the same name in the sheet replaces one.
  var pg = function (id, d) { var x = TF_PAGES_ && TF_PAGES_[id]; return x && x.p > 0 && x.p < 40 ? x.p : d; };   // today's price off the supplier's page, else the one checked by hand
  var have = {}; out.forEach(function (o) { have[o.name.toLowerCase()] = 1; });
  [['EDF Export 12m V2 (fixed a year, existing EDF customers)', pg('edf12', 13), 'edf'], ['EDF SEG Export Variable Value (EDF customers)', 5.6, 'edf'], ['EDF SEG Export Variable (anyone)', 2, 'any'], ['Fuse Energy export (variable, any import supplier)', pg('fuse', 13), 'any'], ['E.ON Next Export Exclusive v3 (12 months fixed, needs E.ON import)', 13, 'eonnext'], ['E.ON Next Flex Export v1 (variable, any import supplier)', 6, 'any']].forEach(function (d) {
    if (!have[d[0].toLowerCase()]) out.push({ name: d[0], rate: d[1], sid: d[2], needs: d[2] === 'edf' ? 'EDF' : d[2] === 'eonnext' ? 'E.ON Next' : 'any' });
  });
  return out;
}

/** Rows of the OtherTariffs sheet: name, standing p/day, day p/kWh, then optionally night p/kWh with night start and end hours (24h, e.g. 0.5 and 5.5). */
function tariffOthers_() {
  var sh = sheet_('OtherTariffs'), last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 7).getValues().forEach(function (r) {
    var name = String(r[0] || '').trim(), st = Number(r[1]), day = Number(r[2]), nt = r[3] === '' || r[3] === null ? null : Number(r[3]);
    if (!name || isNaN(st) || r[1] === '' || isNaN(day) || r[2] === '') return;
    var nf = Number(r[4]), nto = Number(r[5]);
    if (nt !== null && (isNaN(nt) || r[4] === '' || r[5] === '' || isNaN(nf) || isNaN(nto))) return;
    out.push({ name: name, standing: st, day: day, night: nt, nightFrom: nf, nightTo: nto, term: Number(r[6]) || 0 });
  });
  return out;
}

/** The dashboard's Tariffs tab: the last scan (anyone with the link may read it). */
/** The scan takes minutes, longer than a phone will wait, so it runs in the background: this starts it and returns at once; the page then asks getTariffs for progress. */
function tariffScanState_() {
  var s = parseJson_(prop_('TARIFF_SCAN_STATE'), null), now = new Date().getTime();
  if (s && s.state === 'running' && now - (s.u || s.t) > 9 * 60e3) s = { state: 'error', t: s.t, msg: 'The scan did not finish (it ran out of time). Press Scan again.' };
  return s;
}
/** Anyone with the view link can press Scan: it only reads public prices and Dad's own usage, and a scan that is already running or already up to date is not started again. */
function tariffScanStart(key) { if (!isOwner_()) requireView_(key); return tariffScanKick_(false); }

/**
 * The scan is pre-run: every hour this checks whether anything it depends on has changed (a newer GitHub price copy, a new day, the export or postcode settings)
 * and only then re-runs the whole comparison and saves the result. Opening the Tariffs tab just reads that saved result. When nothing changed, the hourly check
 * costs one tiny read. It also asks GitHub for a fresh price copy when the one there is getting old.
 */
function tariffHead_() {
  if (!ghConfigured_()) return null;
  try { var tx = ghReadText_(TF_GH_FILE), h = /^\{"made":(\d+),"region":"([^"]*)","from":(\d+),"until":(\d+)/.exec(tx.slice(0, 200)); return h ? { made: Number(h[1]), region: h[2], from: Number(h[3]), until: Number(h[4]) } : null; } catch (e) { return null; }
}
function tariffSig_(made, now) { return ['year6', made || 0, localDate_(now), prop_('EXPORT_ENABLED', 'false'), prop_('BROWN_EXPORT_OK', 'false'), prop_('TARIFF_POSTCODE') || ''].join('|'); }
function tariffPeriodic() {
  try {
    var s = tariffScanState_(), now = new Date().getTime(); if (s && s.state === 'running') return;
    var head = tariffHead_(), props = PropertiesService.getScriptProperties();
    if (head && props.getProperty('TARIFF_SIG') === tariffSig_(head.made, now)) {
      if (now - head.made > 100 * 60e3) tariffAskGithub_({ file: head }, now, head.region, head.from, Math.max(head.until, now + 160 * 86400e3));   // nothing to redo, but the copy is ageing
      return;
    }
    tariffScanKick_(true);
  } catch (e) { log_('WARN', 'Periodic tariff scan could not start: ' + e.message); }
}
function tariffDaily() { tariffPeriodic(); }   // the name older triggers still use

/** Makes sure the hourly trigger exists (and removes the older once-a-day and every-3-hours ones). Looks at the trigger list once a day at most. */
function ensureDailyScan_() {
  var props = PropertiesService.getScriptProperties(), day = localDate_(new Date().getTime());
  if (props.getProperty('DAILY_SCAN_CHECKED') === 'v3-' + day) return;
  var have = props.getProperty('TARIFF_TRIGGER') === 'hourly';
  ScriptApp.getProjectTriggers().forEach(function (tr) { var h = tr.getHandlerFunction(); if (h === 'tariffDaily' || (h === 'tariffPeriodic' && !have)) ScriptApp.deleteTrigger(tr); else if (h === 'tariffPeriodic') have = true; });
  if (!have || props.getProperty('TARIFF_TRIGGER') !== 'hourly') { ScriptApp.newTrigger('tariffPeriodic').timeBased().everyHours(1).create(); props.setProperty('TARIFF_TRIGGER', 'hourly'); }
  props.setProperty('DAILY_SCAN_CHECKED', 'v3-' + day);
}

function tariffScanKick_(warm) {
  var s = tariffScanState_(), now = new Date().getTime();
  if (s && s.state === 'running') return s;
  if (!warm) {   // pressed by hand: if the saved result is only minutes old and nothing it depends on has changed, there is nothing to redo
    var head = tariffHead_(), sc = PropertiesService.getScriptProperties();
    var shx = sheet_('TariffScan'), madeSaved = shx.getLastRow() >= 2 ? Number(shx.getRange(2, 1, 1, 1).getValues()[0][0]) || 0 : 0;   // only "fresh" if the saved result really is that recent
    if (head && sc.getProperty('TARIFF_SIG') === tariffSig_(head.made, now) && now - Number(sc.getProperty('TARIFF_SIG_AT') || 0) < 20 * 60e3 && now - madeSaved < 25 * 60e3) return { state: 'fresh', t: now };
  }
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'tariffScanBg_') ScriptApp.deleteTrigger(tr); });
  PropertiesService.getScriptProperties().setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'running', t: now, attempt: 0, warm: !!warm }));
  ScriptApp.newTrigger('tariffScanBg_').timeBased().after(1000).create();
  return { state: 'running', t: now };
}
/** Progress only, from a property: no spreadsheet reads, so checking on a scan never adds to the load that can make Google refuse it. */
function tariffScanPoll(key) { requireView_(key); return { state: tariffScanState_() }; }

function tariffScanBg_() {
  var props = PropertiesService.getScriptProperties(), t0 = new Date().getTime(), st0 = parseJson_(prop_('TARIFF_SCAN_STATE'), null) || {}, attempt = st0.attempt || 0, began = st0.t || t0; TARIFF_WARM_ = !!st0.warm; TC_ = null;
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'tariffScanBg_') ScriptApp.deleteTrigger(tr); });
  try {
    // No script lock here: holding it for minutes blocked the readings, and the state flag already stops two scans running at once.
    tariffScanRun_(new Date().getTime());
    props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'done', t: new Date().getTime(), ms: new Date().getTime() - t0 }));
  } catch (e) {
    // Google refuses a call when too many jobs touch the spreadsheet at once (the readings run every 10 minutes): wait a minute and try again, up to three times
    var pass = st0.pass || 0;
    if (/CONTINUE_FETCH/.test(String(e.message)) && pass < 8) {
      props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'running', t: began, u: new Date().getTime(), attempt: 0, pass: pass + 1, warm: !!st0.warm, note: 'Fetching prices, part ' + (pass + 2) + ' (saved so far is kept)' }));
      try { ScriptApp.newTrigger('tariffScanBg_').timeBased().after(5 * 1000).create(); } catch (e4) { props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'error', t: new Date().getTime(), msg: String(e4.message).slice(0, 300) })); }
    } else if (/CONTINUE_FETCH/.test(String(e.message))) {
      props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'error', t: new Date().getTime(), msg: 'Prices were still being fetched after 8 parts. Press Scan again: what was saved is kept.' }));
    } else if (/simultaneous|too many|try again|service invoked too many/i.test(String(e.message)) && attempt < 3) {
      log_('INFO', 'tariff scan: Google was busy (' + e.message + '), trying again in a minute (' + (attempt + 1) + ' of 3)');
      props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'running', t: began, u: new Date().getTime(), pass: st0.pass || 0, attempt: attempt + 1, warm: !!st0.warm, note: 'Google was busy (' + String(e.message).slice(0, 90) + '), trying again' }));
      try { ScriptApp.newTrigger('tariffScanBg_').timeBased().after(60 * 1000).create(); } catch (e3) { props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'error', t: new Date().getTime(), msg: String(e.message).slice(0, 300) })); }
    } else {
      log_('WARN', 'tariff scan: ' + e.message);
      props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'error', t: new Date().getTime(), msg: String(e.message).slice(0, 300) }));
    }
  }
}

/** The saved scan: every cell of row 2 after the time, joined back together (older saves held it all in one cell). */
function tariffRead_(sh) {
  sh = sh || sheet_('TariffScan'); if (sh.getLastRow() < 2) return null;
  var row = sh.getRange(2, 2, 1, 15).getValues()[0], s = '';
  row.forEach(function (c) { s += String(c === null || c === undefined ? '' : c); });
  return parseJson_(s, null);
}

function getTariffs(key) {
  requireView_(key);
  var sh = sheet_('TariffScan'), r = null;
  if (sh.getLastRow() >= 2) r = tariffRecheck_(tariffRead_(sh));
  if (r) delete r.deals;
  return { scan: r, switched: dealsView_(new Date().getTime()), owner: isOwner_(), postcode: prop_('TARIFF_POSTCODE') || '', generated: new Date().getTime(), state: tariffScanState_() };
}
