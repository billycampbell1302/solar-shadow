/**
 * Bright (Hildebrand Glowmarkt): Dad's smart meter through the national smart-meter network (23 Dec 2026, Billy: "connect Bright to get all
 * previous usage data and use it as another data point").
 * It is the same meter Octopus reads, but Bright's half-hours usually arrive within an hour or two, where Octopus's own figures come the next day.
 * So a day Octopus hasn't published yet is costed from Bright's meter readings instead of the inverter's (dashHist_), and the full history back to
 * when the meter started reporting is kept for later checks (base load before the panels, gas).
 * READ ONLY: it signs in, lists the meter's readings and reads half-hours. Nothing is sent to the meter or the supplier.
 * Kept in BrightDays: one row per day and kind (import, export, gas), with the 48 half-hour values.
 */
var BRIGHT_API = 'https://api.glowmarkt.com/api/v0-1', BRIGHT_APP_ID = 'b0f1b774-a586-4f72-9edd-27ead8aa7a8d';   // the Bright app's public application id
var BRIGHT_HEAD = ['date', 'kind', 'kwh', 'cheap_kwh', 'halfhours', 'values', 'loaded'];
var BRIGHT_CHUNK_DAYS = 10;          // the longest range Glowmarkt gives half-hours for in one call
var BRIGHT_BACKFILL_CALLS = 12;      // per run, per kind: 120 days, so 13 months of history arrives within a few hours

function brightConfigured_() { return !!(prop_('BRIGHT_EMAIL') && prop_('BRIGHT_PASSWORD')); }

/** Pure: which of our kinds a Glowmarkt resource classifier is (costs and anything else are left alone). */
function brightKind_(classifier) {
  var c = String(classifier || '').toLowerCase();
  if (/cost|tariff|price/.test(c)) return null;
  if (/^electricity\./.test(c) && /export/.test(c)) return 'export';
  if (c === 'electricity.consumption') return 'import';
  if (c === 'gas.consumption') return 'gas';
  return null;
}

function brightToken_(fresh) {
  var props = PropertiesService.getScriptProperties(), tk = parseJson_(props.getProperty('BRIGHT_TOKEN'), null), now = new Date().getTime();
  if (!fresh && tk && tk.token && tk.exp > now + 3600e3) return tk.token;
  var res = UrlFetchApp.fetch(BRIGHT_API + '/auth', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { applicationId: BRIGHT_APP_ID },
    payload: JSON.stringify({ username: prop_('BRIGHT_EMAIL'), password: prop_('BRIGHT_PASSWORD') }) });
  var j = parseJson_(res.getContentText(), {});
  if (res.getResponseCode() !== 200 || !j.valid || !j.token) throw new Error('Bright sign-in refused (HTTP ' + res.getResponseCode() + '): check the Bright email and password in Settings');
  props.setProperty('BRIGHT_TOKEN', JSON.stringify({ token: j.token, exp: j.exp ? Number(j.exp) * 1000 : now + 5 * 86400e3 }));
  return j.token;
}

function brightGet_(path) {
  var go = function (tok) { return UrlFetchApp.fetch(BRIGHT_API + path, { method: 'get', muteHttpExceptions: true, headers: { applicationId: BRIGHT_APP_ID, token: tok, 'Content-Type': 'application/json' } }); };
  var tryGo = function (tok) { try { return go(tok); } catch (e) { Utilities.sleep(3000); return go(tok); } };   // 30 Dec 2026: 'Address unavailable' now and then; one retry
  var res = tryGo(brightToken_(false));
  if (res.getResponseCode() === 401 || res.getResponseCode() === 403) res = tryGo(brightToken_(true));
  if (res.getResponseCode() >= 500) { Utilities.sleep(3000); res = tryGo(brightToken_(false)); }   // and once for its own 'An error has occurred' (HTTP 500)
  if (res.getResponseCode() !== 200) throw new Error('Bright HTTP ' + res.getResponseCode() + ' for ' + path.split('?')[0] + ': ' + res.getContentText().slice(0, 120));
  return parseJson_(res.getContentText(), null);
}

/** The meter's readings we use: [{id, kind, first, last}] (times in ms), refreshed at most every 6 hours. */
function brightResources_(now) {
  var props = PropertiesService.getScriptProperties(), c = parseJson_(props.getProperty('BRIGHT_RES'), null);
  if (c && now - c.at < 6 * 3600e3 && c.list && c.list.length) return c.list;
  var all = brightGet_('/resource') || [], list = [];
  all.forEach(function (r) {
    var kind = brightKind_(r.classifier); if (!kind || !r.resourceId || list.some(function (x) { return x.kind === kind; })) return;
    var f = null, l = null;
    try { var a = brightGet_('/resource/' + r.resourceId + '/first-time'); f = a && a.data && a.data.firstTs ? Number(a.data.firstTs) * 1000 : null; } catch (e1) { f = null; }
    try { var b = brightGet_('/resource/' + r.resourceId + '/last-time'); l = b && b.data && b.data.lastTs ? Number(b.data.lastTs) * 1000 : null; } catch (e2) { l = null; }
    list.push({ id: String(r.resourceId), kind: kind, first: f, last: l });
  });
  props.setProperty('BRIGHT_RES', JSON.stringify({ at: now, list: list }));
  return list;
}

/** Pure: Glowmarkt readings {data: [[unix s, kWh], ...]} -> [{t ms, kwh}], dropping half-hours after the meter's newest reading (lastMs) and
 *  before its first, which Glowmarkt fills with 0 rather than leaving out. */
function brightParse_(j, firstMs, lastMs) {
  var out = [];
  ((j && j.data) || []).forEach(function (p) {
    if (!p || p.length < 2 || p[1] === null || p[1] === undefined || isNaN(Number(p[1]))) return;
    var t = Number(p[0]) * 1000;
    if (lastMs && t > lastMs) return;
    if (firstMs && t < firstMs) return;
    out.push({ t: t, kwh: Math.max(0, Number(p[1])) });
  });
  return out;
}

/** Pure: half-hours -> per local day {date: {kwh, cheap, n, vals[48]}} (cheap only for import, from the tariff of the day). */
function brightDays_(rows, kind) {
  var by = {};
  rows.forEach(function (r) {
    var ds = localDate_(r.t), slot = Math.round((r.t - dayStartMs_(ds)) / 1800e3), o = by[ds] || (by[ds] = { kwh: 0, cheap: 0, n: 0, vals: {} });
    if (slot < 0 || slot > 49 || o.vals[slot] !== undefined) return;
    o.vals[slot] = Math.round(r.kwh * 1000) / 1000; o.kwh += r.kwh; o.n++;
    if (kind === 'import') {
      try { var t = tariffAt_(ds), h = slot / 2, night = t.nightFrom > t.nightTo ? (h >= t.nightFrom || h < t.nightTo) : (h >= t.nightFrom && h < t.nightTo); if (night) o.cheap += r.kwh; } catch (e) { /* no tariff for that date */ }
    }
  });
  return by;
}

function brightRead_(res, fromMs, toMs) {
  var f = function (ms) { return Utilities.formatDate(new Date(ms), 'UTC', "yyyy-MM-dd'T'HH:mm:ss"); };
  return brightParse_(brightGet_('/resource/' + res.id + '/readings?from=' + f(fromMs) + '&to=' + f(toMs) + '&period=PT30M&function=sum&offset=0'), res.first, res.last);
}

/** Write or update one row per (date, kind). */
function brightStore_(kind, days) {
  var sh = sheet_('BrightDays'); if (sh.getLastRow() < 1) sh.appendRow(BRIGHT_HEAD);
  var last = sh.getLastRow(), at = {}, now = new Date(), add = [], n = 0;
  if (last > 1) sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (r, i) { at[String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10) + '|' + r[1]] = i + 2; });
  Object.keys(days).sort().forEach(function (ds) {
    var o = days[ds], vals = []; for (var s = 0; s < 48; s++) vals.push(o.vals[s] === undefined ? null : o.vals[s]);
    var row = [ds, kind, Math.round(o.kwh * 1000) / 1000, kind === 'import' ? Math.round(o.cheap * 1000) / 1000 : '', o.n, JSON.stringify(vals), now];
    var r = at[ds + '|' + kind];
    if (r) sh.getRange(r, 1, 1, BRIGHT_HEAD.length).setValues([row]); else add.push(row);
    n++;
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, BRIGHT_HEAD.length).setValues(add);
  return n;
}

/** Every hour on the server: the last 3 days again (the network fills gaps late), then up to 120 more days of history per kind, oldest last. */
function brightTick() {
  if (!brightConfigured_()) return 'Add the Bright email and password in Settings first.';
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), st = parseJson_(props.getProperty('BRIGHT_STATE'), {}) || {}, msgs = [];
  try {
    brightResources_(now).forEach(function (res) {
      var s = st[res.kind] || {}, rows = brightRead_(res, dayStartMs_(localDate_(now - 3 * 86400e3)), now);
      var stored = brightStore_(res.kind, brightDays_(rows, res.kind));
      if (!s.oldest) s.oldest = dayStartMs_(localDate_(now - 3 * 86400e3));
      for (var i = 0; i < BRIGHT_BACKFILL_CALLS && !s.done; i++) {
        var to = s.oldest, from = to - BRIGHT_CHUNK_DAYS * 86400e3;
        if (res.first && to <= res.first) { s.done = true; break; }
        var back = brightRead_(res, from, to - 1000);
        if (!back.length || (!res.first && back.every(function (x) { return x.kwh === 0; }))) { s.done = true; break; }
        stored += brightStore_(res.kind, brightDays_(back, res.kind)); s.oldest = from;
      }
      st[res.kind] = s;
      msgs.push(res.kind + ' ' + stored + ' day rows' + (s.done ? '' : ', history still loading'));
    });
    props.setProperty('BRIGHT_STATE', JSON.stringify(st)); props.setProperty('BRIGHT_OK_AT', String(now)); props.deleteProperty('BRIGHT_ERR'); props.deleteProperty('BRIGHT_FAILS');
    return 'Bright: ' + (msgs.join('; ') || 'no electricity or gas readings on this account');
  } catch (e) {
    props.setProperty('BRIGHT_STATE', JSON.stringify(st)); props.setProperty('BRIGHT_ERR', JSON.stringify({ at: now, e: String(e.message).slice(0, 200) }));
    var was = Number(props.getProperty('BRIGHT_FAILS') || 0) + 1; props.setProperty('BRIGHT_FAILS', String(was));
    if (was >= 2) log_('WARN', 'Bright: ' + String(e.message).slice(0, 160) + (was > 2 ? ' (' + was + ' hours running)' : ''));   // one bad hour is Bright's own hiccup; the next hour fetches the same 3 days again
    return 'Bright: ' + e.message;
  }
}

/** Finished days of meter import from Bright, shaped like OctopusDays rows [date, import kWh, cheap kWh, half-hours], complete days only. */
function brightImportDays_() {
  var o = {};
  try {
    var sh = sheet_('BrightDays'), last = sh.getLastRow(); if (last < 2) return o;
    var today = localDate_(new Date().getTime());
    sh.getRange(2, 1, last - 1, 5).getValues().forEach(function (r) {
      var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10);
      if (r[1] !== 'import' || ds >= today || Number(r[4]) < 46 || r[3] === '') return;
      o[ds] = [ds, Number(r[2]), Number(r[3]), Number(r[4])];
    });
  } catch (e) { /* no sheet yet */ }
  return o;
}

/** For the sources list: what Bright holds. */
function brightStatus_(now) {
  if (!brightConfigured_()) return null;
  var props = PropertiesService.getScriptProperties(), er = parseJson_(props.getProperty('BRIGHT_ERR'), null), st = parseJson_(props.getProperty('BRIGHT_STATE'), {}) || {}, kinds = {};
  try { var sh = sheet_('BrightDays'), last = sh.getLastRow(); if (last > 1) sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (r) { var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10), k = kinds[r[1]] || (kinds[r[1]] = { n: 0, a: ds, b: ds }); k.n++; if (ds < k.a) k.a = ds; if (ds > k.b) k.b = ds; }); } catch (e) { kinds = {}; }
  var names = { import: 'electricity bought', export: 'electricity sold', gas: 'gas' };
  var text = Object.keys(kinds).length ? Object.keys(kinds).map(function (k) { return names[k] + ': ' + kinds[k].n + ' days, ' + kinds[k].a + ' to ' + kinds[k].b + (st[k] && !st[k].done ? ' (older history still loading)' : ''); }).join('; ') + '.' : 'Nothing loaded yet (it runs every hour).';
  if (er && (!props.getProperty('BRIGHT_OK_AT') || er.at > Number(props.getProperty('BRIGHT_OK_AT')))) text += ' Last problem: ' + er.e + '.';
  return { state: er && er.at > Number(props.getProperty('BRIGHT_OK_AT') || 0) ? 'warn' : Object.keys(kinds).length ? 'ok' : 'wait', head: 'Bright (the smart meter, sooner than Octopus)', text: text };
}
