/**
 * Axle Energy grid events (4 Dec 2026, Billy asked to connect it). Axle pays £1 for each kWh the battery exports during a grid event, on top of
 * Agile Outgoing. Axle runs the battery itself during an event; this app only READS the event schedule:
 *   GET https://api.axle.energy/vpp/home-assistant/event   Authorization: Bearer AXLE_TOKEN   (the token from the Axle portal's Home Assistant section)
 * The answer is the next or current event: { start_time, end_time, import_export, opted_out, updated_at }, or nothing.
 * Events are kept in the AxleEvents tab; what each one earned comes from the inverter's export counter during the event (an estimate of what
 * Axle will pay on the smart meter's figure).
 */
var AXLE_URL = 'https://api.axle.energy/vpp/home-assistant/event', AXLE_HEAD = ['start', 'end', 'kind', 'opted_out', 'updated', 'first_seen', 'last_seen'];
var AXLE_PENCE = 100;   // per kWh exported during an event

/** Pure: Axle's answer -> { start, end, kind, optedOut, updated } or null when there is no event. */
function axleParse_(j) {
  if (!j || typeof j !== 'object' || !j.start_time || !j.end_time) return null;
  var s = Date.parse(j.start_time), e = Date.parse(j.end_time); if (!isFinite(s) || !isFinite(e) || e <= s) return null;
  return { start: s, end: e, kind: /import/i.test(String(j.import_export)) ? 'import' : 'export', optedOut: j.opted_out === true || j.opted_out === 'true', updated: Date.parse(j.updated_at) || null };
}

/** Pure: is it time to ask Axle again? Every 10 minutes, every reading from 2 hours before an event until 15 minutes after it. */
function axleDue_(nowMs, lastMs, ev) {
  if (!lastMs) return true;
  var near = ev && nowMs > ev.start - 2 * 3600e3 && nowMs < ev.end + 15 * 60e3;
  return nowMs - lastMs >= (near ? 3 * 60e3 : 10 * 60e3);
}

function axleCaptureSafe_() { try { axleCapture_(false); } catch (e) { var p = PropertiesService.getScriptProperties(); p.setProperty('AXLE_ERR', String(e.message).slice(0, 120)); } }

function axleCapture_(force) {
  var tok = prop_('AXLE_TOKEN'); if (!tok) return null;
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), cur = parseJson_(p.getProperty('AXLE_EVENT'), null);
  if (!force && !axleDue_(now, Number(p.getProperty('AXLE_AT') || 0), cur)) return cur;
  p.setProperty('AXLE_AT', String(now));
  var r = UrlFetchApp.fetch(AXLE_URL, { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json' } }), code = r.getResponseCode();
  if (code === 401 || code === 403) {
    if (p.getProperty('AXLE_ERR') !== 'token refused') log_('WARN', 'Axle: the token was refused (HTTP ' + code + '). Copy it again from the Axle portal\'s Home Assistant section into Settings.');
    p.setProperty('AXLE_ERR', 'token refused'); return cur;
  }
  if (code !== 200 && code !== 204) { p.setProperty('AXLE_ERR', 'Axle answered HTTP ' + code); return cur; }
  var txt = r.getContentText(), ev = axleParse_(txt ? parseJson_(txt, null) : null);
  if (p.getProperty('AXLE_OK') === null) log_('INFO', 'Axle connected: ' + (ev ? 'next event ' + Utilities.formatDate(new Date(ev.start), CONFIG.tz, 'EEE d MMM HH:mm') : 'no event planned yet') + '.');
  p.deleteProperty('AXLE_ERR'); p.setProperty('AXLE_OK', String(now));
  if (ev) axleSave_(ev, now);
  p.setProperty('AXLE_EVENT', JSON.stringify(ev));
  return ev;
}

/** Adds or updates the event in the AxleEvents tab (by its start time). Logs a new one. */
function axleSave_(ev, nowMs) {
  var sh = sheet_('AxleEvents'); if (sh.getLastRow() === 0) sh.appendRow(AXLE_HEAD);
  var last = sh.getLastRow(), at = -1, first = nowMs;
  if (last > 1) sh.getRange(2, 1, last - 1, 6).getValues().forEach(function (r, i) { if (Number(r[0]) === ev.start) { at = i + 2; first = Number(r[5]) || nowMs; } });
  var row = [ev.start, ev.end, ev.kind, ev.optedOut ? 'yes' : '', ev.updated || '', first, nowMs];
  if (at > 0) sh.getRange(at, 1, 1, row.length).setValues([row]);
  else {
    sh.appendRow(row);
    log_('INFO', 'Axle grid event announced: ' + Utilities.formatDate(new Date(ev.start), CONFIG.tz, 'EEE d MMM HH:mm') + '–' + Utilities.formatDate(new Date(ev.end), CONFIG.tz, 'HH:mm') + ' (' + ev.kind + (ev.optedOut ? ', opted out' : '') + ').');
  }
}

/** All saved events, oldest first: [{ start, end, kind, optedOut }]. */
function axleEvents_() {
  var sh = sheet_('AxleEvents'), last = sh.getLastRow(); if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 4).getValues().map(function (r) { return { start: Number(r[0]), end: Number(r[1]), kind: String(r[2]), optedOut: String(r[3]) === 'yes' }; })
    .filter(function (e) { return isFinite(e.start) && isFinite(e.end) && e.end > e.start; }).sort(function (a, b) { return a.start - b.start; });
}

/** Pure: kWh exported between two times, from readings [{ t, exportToday }] (the inverter's day counter; interpolated at the ends, resets at midnight). */
function axleExportKwh_(rs, startMs, endMs) {
  var pts = rs.filter(function (r) { return r.exportToday !== null && r.exportToday !== undefined && isFinite(r.exportToday); }).sort(function (a, b) { return a.t - b.t; });
  function at(ms) {
    var a = null, b = null; pts.forEach(function (r) { if (r.t <= ms) a = r; if (r.t >= ms && !b) b = r; });
    if (!a || !b) return null; if (b.t === a.t) return a.exportToday;
    if (b.exportToday < a.exportToday) return null;   // the counter reset between them
    return a.exportToday + (b.exportToday - a.exportToday) * (ms - a.t) / (b.t - a.t);
  }
  var x0 = at(startMs), x1 = at(endMs); if (x0 === null || x1 === null || x1 < x0) return null;
  return Math.round((x1 - x0) * 100) / 100;
}

/** For the Overview: connection state, the next or current event, and the past events with what they earned. */
function axleView_() {
  if (!prop_('AXLE_TOKEN')) return null;
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), evs = axleEvents_(), out = { ok: Number(p.getProperty('AXLE_OK') || 0) || null, err: p.getProperty('AXLE_ERR') || null, next: null, past: [], earnedP: 0, kwh: 0 };
  evs.forEach(function (e) { if (e.end > now && !out.next) out.next = { start: e.start, end: e.end, kind: e.kind, optedOut: e.optedOut, live: e.start <= now }; });
  var done = evs.filter(function (e) { return e.end <= now; }).slice(-12);
  if (done.length) {
    var rs = readingObjs_(done[0].start - 3600e3);
    done.forEach(function (e) {
      var k = e.optedOut || e.kind !== 'export' ? 0 : axleExportKwh_(rs.filter(function (r) { return r.t >= e.start - 3600e3 && r.t <= e.end + 3600e3; }), e.start, e.end);
      var pe = k === null ? null : Math.round(k * AXLE_PENCE);
      out.past.push({ start: e.start, end: e.end, kind: e.kind, optedOut: e.optedOut, kwh: k, p: pe });
      if (pe) { out.earnedP += pe; out.kwh += k; }
    });
  }
  out.kwh = Math.round(out.kwh * 100) / 100;
  return out;
}

/** Settings button: ask Axle now and show what came back (never the token). Saves any event, as the regular check does. */
function axleTest() {
  var tok = prop_('AXLE_TOKEN'); if (!tok) return 'No Axle token saved yet. Paste it into "Axle Energy token" (Axle Energy grid events) and save, then press this again.';
  var t0 = new Date().getTime(), r = UrlFetchApp.fetch(AXLE_URL, { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json' } }), code = r.getResponseCode(), ms = new Date().getTime() - t0;
  var txt = String(r.getContentText() || '').split(tok).join('[hidden]'), lines = ['Axle answered HTTP ' + code + ' in ' + ms + ' ms.'];
  if (code === 401 || code === 403) return lines.concat(['The token was refused. Copy it again from the Axle portal (Home Assistant section) into Settings, with no spaces before or after it.']).join('\n');
  if (code !== 200 && code !== 204) return lines.concat(['Answer: ' + txt.slice(0, 300)]).join('\n');
  lines.push('Raw answer: ' + (txt ? txt.slice(0, 400) : '(empty: no event planned)'));
  var ev = axleParse_(txt ? parseJson_(txt, null) : null), f = function (x) { return Utilities.formatDate(new Date(x), CONFIG.tz, 'EEE d MMM HH:mm'); };
  var p = PropertiesService.getScriptProperties();
  if (ev) { axleSave_(ev, t0); lines.push('Event: ' + f(ev.start) + ' to ' + Utilities.formatDate(new Date(ev.end), CONFIG.tz, 'HH:mm') + ', ' + ev.kind + (ev.optedOut ? ', you have opted out' : '') + '.'); }
  else lines.push('No event planned right now. That is normal: Axle has 3-6 a month and announces each one about a day ahead.');
  if (p.getProperty('AXLE_OK') === null) log_('INFO', 'Axle connected (test button).');
  p.deleteProperty('AXLE_ERR'); p.setProperty('AXLE_OK', String(t0)); p.setProperty('AXLE_AT', String(t0)); p.setProperty('AXLE_EVENT', JSON.stringify(ev));
  var evs = axleEvents_(); lines.push('Events saved so far: ' + evs.length + (evs.length ? ' (latest ' + f(evs[evs.length - 1].start) + ')' : '') + '. The Overview card updates within about 7 minutes.');
  try { cacheDropBig_('dash'); } catch (ec) { /* the card catches up on its own */ }
  return lines.join('\n');
}

/* ---- Helm and the graphs ---- */
var AXLE_EV_CACHE_ = null;
/** Saved events with when the app first saw them (announced): [{ start, end, kind, optedOut, firstSeen }]. Nothing without a token. Cached per run. */
function axleEventsFull_() {
  if (AXLE_EV_CACHE_) return AXLE_EV_CACHE_;
  if (!prop_('AXLE_TOKEN')) return (AXLE_EV_CACHE_ = []);
  var sh = sheet_('AxleEvents'), last = sh.getLastRow(), out = [];
  if (last >= 2) out = sh.getRange(2, 1, last - 1, 6).getValues().map(function (r) { return { start: Number(r[0]), end: Number(r[1]), kind: String(r[2]), optedOut: String(r[3]) === 'yes', firstSeen: Number(r[5]) || Number(r[0]) }; })
    .filter(function (e) { return isFinite(e.start) && isFinite(e.end) && e.end > e.start; });
  return (AXLE_EV_CACHE_ = out);
}
/** Pure: the extra a kWh exported at ms earns (AXLE_PENCE inside an export event not opted out of, else 0). With refMs, only events already announced
 *  by then count, so a replay never knows about an event before Axle announced it. */
function axleBonusFrom_(evs) {
  var ex = (evs || []).filter(function (e) { return e.kind === 'export' && !e.optedOut; });
  return function (ms, refMs) {
    for (var i = 0; i < ex.length; i++) { var e = ex[i]; if (ms >= e.start && ms < e.end && (refMs === undefined || refMs === null || refMs >= e.firstSeen)) return AXLE_PENCE; }
    return 0;
  };
}
function axleBonusFn_() { try { return axleBonusFrom_(axleEventsFull_()); } catch (e) { return function () { return 0; }; } }
/** The event running at ms (Axle is running the battery), or null. */
function axleActiveAt_(ms) { var e = null; try { axleEventsFull_().forEach(function (x) { if (!x.optedOut && ms >= x.start && ms < x.end) e = x; }); } catch (er) { e = null; } return e; }
/** Events overlapping [a, b) for the graphs: [[start, end, kind, optedOut]]. */
function axleBetween_(a, b) { try { return axleEventsFull_().filter(function (e) { return e.end > a && e.start < b; }).map(function (e) { return [e.start, e.end, e.kind, e.optedOut]; }); } catch (er) { return []; } }
