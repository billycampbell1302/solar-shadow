/**
 * Tapo.gs - Dad's Tapo plugs (power now, energy today), read from GitHub's copy.
 *
 * Google's servers can't open a secure link to TP-Link's newer servers (private certificates; tested 30 Nov 2026, refused even with the
 * check off). So a GitHub job (plugs/read.mjs, run with the hourly weather copy) reads the plugs, with certificates checked, and saves
 * live/plugs.json in the private repo. This file only reads that copy, and can ask GitHub for a fresh read by writing
 * live/plugs-request.json. The Tapo login lives only in the repo's Actions secrets (TAPO_EMAIL, TAPO_PASSWORD), not here.
 * READ-ONLY: the job's allowlists contain no command that switches a plug.
 */
var TAPO_COPY = 'live/plugs.json', TAPO_ASK = 'live/plugs-request.json';
var TAPO_OLD_PROPS = ['TAPO_EMAIL', 'TAPO_PASSWORD', 'TAPO_SESSION', 'TAPO_MFA', 'TAPO_NBU', 'TAPO_UUID', 'TAPO_DEVICES', 'TAPO_OK', 'TAPO_FAIL_AT', 'TAPO_TOKEN'];

/** Forgets the Tapo login and sessions the earlier direct version stored here (the login now lives only in GitHub's secrets). */
function tapoForgetOld_() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('TAPO_CLEANED') === '1') return;
  TAPO_OLD_PROPS.forEach(function (k) { p.deleteProperty(k); });
  p.setProperty('TAPO_CLEANED', '1');
}

/** Pure: the rows to save from a copy, only if it is newer than the last one saved. [[time, plug, power_w, today_kwh, month_kwh]] */
function tapoRows_(copy, lastMade) {
  if (!copy || !copy.made || copy.made <= (lastMade || 0)) return [];
  return (copy.plugs || []).filter(function (p) { return p.ok; }).map(function (p) {
    return [new Date(copy.made), p.name, p.w === null ? '' : p.w, p.todayKwh === null ? '' : p.todayKwh, p.monthKwh === null ? '' : p.monthKwh];
  });
}

/** Pure: plain-words summary of a copy. */
function tapoSummary_(copy, nowMs) {
  if (!copy) return 'GitHub has no plug readings yet.';
  var mins = Math.round((nowMs - copy.made) / 60000), out = ['Last read by GitHub ' + (mins < 1 ? 'just now' : mins + ' min ago') + ': ' + copy.status];
  (copy.plugs || []).forEach(function (p) {
    out.push(p.name + (p.model ? ' (' + p.model + ')' : '') + ': ' + (p.ok ? (p.w === null ? '?' : p.w + ' W now') + ', ' + (p.todayKwh === null ? '?' : p.todayKwh.toFixed(2) + ' kWh today') : 'no reading') + '.');
  });
  return out.join('\n');
}

/** Setup button: show GitHub's latest plug readings and ask it for a fresh read. */
function tapoTest() {
  tapoForgetOld_();
  if (!ghConfigured_()) return 'GitHub is not set up in Settings, so the plugs cannot be read.';
  var copy = null; try { copy = ghReadJson_(TAPO_COPY); } catch (e) { /* none yet */ }
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), asked = false, code = String(prop_('TAPO_CODE', '') || '').replace(/\D/g, '');
  if (code) props.deleteProperty('TAPO_CODE');   // passed to GitHub once, then forgotten (the job deletes it from the file too)
  if (code || !copy || now - copy.made > 5 * 60e3) { try { ghWriteJson_(TAPO_ASK, code ? { asked: now, code: code } : { asked: now, fresh: true }, 'Plugs request', true); asked = true; } catch (e2) { /* shown below */ } }
  var msg = tapoSummary_(copy, now);
  if (copy && copy.needCode && !code) msg += '\nTP-Link has emailed a verification code to the Tapo account\'s email. Type it into Settings, "Tapo verification code", save, then press Read the Tapo plugs again.';
  return msg + (asked ? '\nAsked GitHub to read the plugs now' + (code ? ' with your code' : '') + '. It takes about 2 minutes: press again then.' : '');
}

/** Every reading: about every 20 minutes, save any newer GitHub copy to the Plugs tab. Never throws. */
function tapoCaptureSafe_() {
  try {
    tapoForgetOld_();
    var p = PropertiesService.getScriptProperties(), now = new Date().getTime();
    var waiting = now - Number(p.getProperty('PLUG_ASK_AT') || 0) < 25 * 60e3;   // the app asked GitHub for a read (or a switch): look every reading
    if (!ghConfigured_() || (!waiting && now - Number(p.getProperty('TAPO_CHECK_AT') || 0) < 15 * 60e3)) return;
    p.setProperty('TAPO_CHECK_AT', String(now));
    var lastMade = Number(p.getProperty('TAPO_LAST_MADE') || 0), copy = ghReadJson_(TAPO_COPY), rows = tapoRows_(copy, lastMade);
    if (copy && copy.made > lastMade) { try { plugIngest_(copy, lastMade); } catch (ei) { log_('WARN', 'Plug history: ' + String(ei.message).slice(0, 120)); } }
    if (copy && copy.made) p.setProperty('TAPO_LAST_MADE', String(copy.made));
    if (copy && copy.made) { var stx = { made: copy.made, plugs: {}, control: (copy.control || []).slice(-12) }; (copy.plugs || []).forEach(function (q) { if (q.ok) stx.plugs[q.name] = { on: q.on === undefined ? null : q.on, w: q.w }; }); p.setProperty('TAPO_STATE', JSON.stringify(stx)); }
    if (!rows.length) { p.setProperty('TAPO_CAPTURE_LAST', JSON.stringify({ t: now, made: copy && copy.made, rows: 0 })); return; }
    var sh = sheet_('Plugs'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'plug', 'power_w', 'today_kwh', 'month_kwh']);
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
    PropertiesService.getScriptProperties().setProperty('TAPO_CAPTURE_LAST', JSON.stringify({ t: now, made: copy && copy.made, rows: rows.length }));
  } catch (e) {
    try { var P2 = PropertiesService.getScriptProperties(); P2.setProperty('TAPO_CAPTURE_LAST', JSON.stringify({ t: new Date().getTime(), err: String(e && e.message || e).slice(0, 200) }));
      if (new Date().getTime() - Number(P2.getProperty('TAPO_WARN_AT') || 0) > 3600e3) { P2.setProperty('TAPO_WARN_AT', String(new Date().getTime())); log_('WARN', 'Tapo copy: ' + String(e && e.message || e).slice(0, 140)); } } catch (e2) { /* nothing more to do */ }
  }
}

/**
 * For the app, when someone opens it: plug readings as fresh as GitHub can make them. Reads only; switches nothing.
 * If GitHub's copy is newer than ours (checked when ours is over 3 minutes old), take it in now. If ours is still over 20 minutes old, ask GitHub for a fresh read
 * (at most once every 20 minutes, and only when someone is looking, so the GitHub job's minutes are not used up).
 * Returns { readAt, took, asked }.
 */
function tapoFresh(key) {
  requireView_(key);
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), out = { readAt: Number(p.getProperty('TAPO_LAST_MADE') || 0), took: false, asked: false };
  if (!ghConfigured_() || now - out.readAt < 3 * 60e3) return out;   // a newer copy is taken in whenever there is one; a fresh read is asked for only past 20 minutes
  var copy = null; try { copy = ghReadJson_(TAPO_COPY); } catch (e) { copy = null; }
  if (copy && copy.made > out.readAt) {
    p.deleteProperty('TAPO_CHECK_AT'); tapoCaptureSafe_();
    out.readAt = Number(p.getProperty('TAPO_LAST_MADE') || 0); out.took = out.readAt >= copy.made;
    if (out.took) { try { apiWarm_('getAppliances', [key, 8]); } catch (e1) { /* the next request rebuilds it */ } }
  }
  if (now - out.readAt > 20 * 60e3 && now - Number(p.getProperty('TAPO_FRESH_ASK') || 0) > 20 * 60e3) {
    p.setProperty('TAPO_FRESH_ASK', String(now));
    try { ghWriteJson_(TAPO_ASK, { asked: now, fresh: true }, 'Plugs request', true); out.asked = true; } catch (e2) { /* tried; the hourly read still comes */ }
  }
  return out;
}
