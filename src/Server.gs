/**
 * Server.gs - moving the app to its own Oracle server (from 18 Dec 2026).
 *
 * Step 1, the hunter: free Arm servers in Oracle's London region are often "out of capacity". A small job on cloud-tv (src/server/a1-hunter.sh)
 * asks Oracle for a free 1-core, 6 GB Arm server every minute until one is free, then the new server installs itself.
 * The hunter reports here ({srv: 'hunter', ...}); the newest report is kept and copied to live/hunter.json so progress can be checked.
 * Nothing here can create, change or pay for anything: it only stores the hunter's report.
 */
var HUNTER_SHARE_MS_ = 10 * 60e3;

/** True when this code runs on Dad's Oracle server rather than in Google Apps Script. */
function onServer_() { try { return ScriptApp.getScriptId() === 'campbell-solar'; } catch (e) { return false; } }

function serverPost_(b) {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  if (b.srv === 'join' || b.srv === 'export' || b.srv === 'mail' || b.srv === 'handover' || b.srv === 'handback' || b.srv === 'backup') return serverAuthed_(b, props, now);
  if (b.srv === 'hunter') {
    var st = {
      at: new Date(now).toISOString(), state: String(b.state || '').slice(0, 40), attempts: Number(b.attempts) || 0,
      ad: String(b.ad || '').slice(0, 40), last: String(b.last || '').slice(0, 300), ip: String(b.ip || '').slice(0, 60), host: String(b.host || '').slice(0, 60)
    };
    var prev = parseJson_(props.getProperty('HUNTER_STATUS'), {});
    props.setProperty('HUNTER_STATUS', JSON.stringify(st));
    if (st.state !== prev.state || now - Number(props.getProperty('HUNTER_SHARED') || 0) >= HUNTER_SHARE_MS_) {
      props.setProperty('HUNTER_SHARED', String(now));
      try { ghWriteJson_('live/hunter.json', st, 'Server hunter: ' + st.state, true); } catch (e) { /* tried again next report */ }
      if (st.state === 'caught' && st.state !== prev.state) log_('INFO', 'Oracle server created: ' + (st.ip || 'address to follow'));
    }
    return { ok: true };
  }
  return { ok: false, e: 'Unknown' };
}

/**
 * Step 2, the server itself (campbell-solar, on the home-energy box): it makes its own key and asks to join. Billy presses
 * "Connect the server" in Settings and checks the 6-letter code matches the one on the server's own page. Once connected, the server
 * copies every sheet and setting across (export), and later asks this app to send its emails for it (mail), since Google sends them.
 */
function serverAuthed_(b, props, now) {
  var key = String(b.k || ''); if (!/^[0-9a-f]{48}$/.test(key)) return { ok: false, e: 'Bad key' };
  var hash = localKeyHash_(key), want = props.getProperty('SRV_KEY_HASH');
  if (b.srv === 'join') {
    if (want && hash === want) return { ok: true, approved: true };
    if (!want && now < Number(props.getProperty('SRV_OPEN_UNTIL') || 0)) { props.setProperty('SRV_KEY_HASH', hash); props.deleteProperty('SRV_OPEN_UNTIL'); props.deleteProperty('SRV_PENDING'); log_('INFO', 'Oracle server connected, code ' + localCode_(hash)); return { ok: true, approved: true }; }
    if (want) return { ok: false, e: 'Another server is connected' };
    props.setProperty('SRV_PENDING', JSON.stringify({ h: hash, at: now, host: String(b.host || '').slice(0, 100) }));
    return { ok: false, pending: true, code: localCode_(hash) };
  }
  if (!want || hash !== want) return { ok: false, e: 'Not allowed' };
  if (b.srv === 'export' && b.what === 'state') {
    props.setProperty('SRV_SEEN_AT', String(now)); if (/^https:\/\/[a-z0-9.-]+$/i.test(String(b.url || ''))) props.setProperty('SRV_URL', String(b.url));
    if (props.getProperty('HANDED_OVER')) serverWatchOn_(props, now);
    return { ok: true, handedOver: props.getProperty('HANDED_OVER') || null };
  }
  if (b.srv === 'export') return serverExport_(b);
  if (b.srv === 'mail') return serverMail_(b.msg || {});
  if (b.srv === 'backup') return serverBackupSave_(b);
  if (b.srv === 'handover') return { ok: true, msg: serverHandover_() };
  if (b.srv === 'handback') return { ok: true, msg: serverHandback_() };
  return { ok: false, e: 'Unknown' };
}

/** Copies the app's data to the server: the list of sheets, one block of rows, or all the settings. Read only. */
function serverExport_(b) {
  var ss = SpreadsheetApp.getActive();
  function cell(v) { return v instanceof Date ? (isNaN(v.getTime()) ? '' : { $d: v.getTime() }) : v; }
  if (b.what === 'list') {
    return { ok: true, sheets: ss.getSheets().filter(function (sh) { return sh.getName() !== 'Backups'; }).map(function (sh) {
      var rows = sh.getLastRow(), cols = sh.getLastColumn(), bytes = 0;
      if (rows > 1 && cols > 0) { var s = sh.getRange(Math.max(1, rows - 19), 1, Math.min(20, rows), cols).getValues(); bytes = Math.ceil(JSON.stringify(s).length / s.length); }
      return { name: sh.getName(), rows: rows, cols: cols, bytesPerRow: bytes };
    }) };
  }
  if (b.what === 'sheet') {
    var sh = ss.getSheetByName(String(b.name)); if (!sh) return { ok: false, e: 'No sheet ' + b.name };
    var cols = sh.getLastColumn(), from = Math.max(1, Number(b.from) || 1), n = Math.min(Number(b.n) || 0, sh.getLastRow() - from + 1);
    if (n <= 0 || cols <= 0) return { ok: true, rows: [] };
    return { ok: true, rows: sh.getRange(from, 1, n, cols).getValues().map(function (r) { return r.map(cell); }) };
  }
  if (b.what === 'props') {
    var email = ''; try { email = Session.getEffectiveUser().getEmail(); } catch (e) { }
    return { ok: true, props: PropertiesService.getScriptProperties().getProperties(), ownerEmail: email };
  }
  return { ok: false, e: 'Unknown export' };
}

/**
 * The server's nightly backup (18 Dec 2026): a gzipped copy of its database without keys or passwords, kept here in the 'Backups' sheet of
 * Dad's private spreadsheet (one row per night, the file split into 45,000-character cells). The newest 3 are kept. Never on GitHub.
 */
function serverBackupSave_(b) {
  var data = String(b.b64 || ''), day = String(b.day || '').slice(0, 10);
  if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, e: 'Bad backup' };
  var parts = []; for (var i = 0; i < data.length; i += 45000) parts.push(data.slice(i, i + 45000));
  var sh = sheet_('Backups'); if (sh.getLastRow() === 0) sh.appendRow(['day', 'bytes', 'saved', 'parts', 'data...']);
  var last = sh.getLastRow(), rows = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues() : [];
  for (var r = rows.length - 1; r >= 0; r--) if (String(rows[r][0]).slice(0, 10) === day || (rows[r][0] instanceof Date && localDate_(rows[r][0].getTime()) === day)) sh.deleteRow(r + 2);
  sh.appendRow(["'" + day, Number(b.bytes) || 0, new Date(), parts.length].concat(parts));
  while (sh.getLastRow() > 4) sh.deleteRow(2);   // keep the newest 3
  return { ok: true, parts: parts.length };
}

/** Sends an email for the server (Google sends it, as before the move). */
function serverMail_(m) {
  function blob(o) { return o && o.b64 ? Utilities.newBlob(Utilities.base64Decode(o.b64), o.type || 'application/octet-stream', o.name || 'file') : null; }
  var msg = { to: String(m.to || ''), subject: String(m.subject || ''), body: String(m.body || '') };
  ['cc', 'bcc', 'htmlBody', 'name', 'replyTo', 'noReply'].forEach(function (k) { if (m[k] !== undefined && m[k] !== null) msg[k] = m[k]; });
  if (m.inlineImages) { msg.inlineImages = {}; Object.keys(m.inlineImages).forEach(function (k) { msg.inlineImages[k] = blob(m.inlineImages[k]); }); }
  if (m.attachments) msg.attachments = m.attachments.map(blob).filter(function (x) { return x; });
  if (!msg.to) return { ok: false, e: 'No address' };
  MailApp.sendEmail(msg);
  return { ok: true };
}

/** Setup button: accept the server waiting to join (or the next one in 15 minutes). */
function serverConnect_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), p = parseJson_(props.getProperty('SRV_PENDING'), null);
  if (props.getProperty('SRV_KEY_HASH')) return 'The server is already connected (code ' + localCode_(props.getProperty('SRV_KEY_HASH')) + ').';
  if (p && p.h && now - p.at < 30 * 60e3) {
    props.setProperty('SRV_KEY_HASH', p.h); props.deleteProperty('SRV_PENDING'); props.deleteProperty('SRV_OPEN_UNTIL');
    log_('INFO', 'Oracle server connected, code ' + localCode_(p.h));
    return 'Server connected. Its code is ' + localCode_(p.h) + (p.host ? ': open ' + p.host + ' and check it shows the same code.' : '.') + ' It now copies the app\'s data, which takes a few minutes.';
  }
  props.setProperty('SRV_OPEN_UNTIL', String(now + 15 * 60e3));
  return 'No server is waiting yet. The next one to ask in the next 15 minutes will be connected.';
}

/**
 * Step 3, hand-over: Apps Script stops its own timed jobs and Dad's server takes over (it notices within 5 minutes, copies the latest data
 * and goes live; the phone app switches to it by itself). Apps Script keeps answering, and sends the server's emails.
 * Hand-back is the way back: Apps Script's timed jobs start again and the server goes back to watch-only. What the server recorded
 * while it was in charge is not copied back; missing readings fill themselves from SolisCloud's history as usual.
 */
/** On Dad's server the two buttons ask Apps Script to do it (it owns the Apps Script timed jobs). */
function serverForward_(what) {
  var url = prop_('SRV_APPS_URL'), k = prop_('SRV_SELF_KEY');
  if (!url || !k) return 'This server cannot reach Apps Script.';
  var r = UrlFetchApp.fetch(url, { method: 'post', contentType: 'text/plain', payload: JSON.stringify({ srv: what, k: k }), muteHttpExceptions: true, followRedirects: true });
  var j = parseJson_(r.getContentText(), null);
  return j && j.msg ? j.msg : 'Apps Script did not answer (' + r.getResponseCode() + ').';
}
function serverHandover_() {
  if (onServer_()) return serverForward_('handover');
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SRV_KEY_HASH')) return 'No server is connected yet.';
  if (props.getProperty('HANDED_OVER')) return 'Already handed over (' + props.getProperty('HANDED_OVER') + '). Dad\'s server is in charge.';
  var n = 0; ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); n++; });
  props.setProperty('HANDED_OVER', new Date().toISOString());
  log_('INFO', 'Handed over to Dad\'s server: ' + n + ' Apps Script timed jobs stopped');
  return 'Handed over. Apps Script\'s ' + n + ' timed jobs are stopped. Within 5 minutes Dad\'s server copies the latest data and takes over, and the app switches to it by itself.';
}
function serverHandback_() {
  if (onServer_()) return serverForward_('handback');
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('HANDED_OVER')) return 'Apps Script is already in charge.';
  installTriggers();
  props.deleteProperty('HANDED_OVER');
  log_('INFO', 'Handed back to Apps Script: timed jobs restarted');
  return 'Handed back. Apps Script\'s timed jobs are running again, and within 5 minutes Dad\'s server goes back to watch-only.';
}

/* ---- Watching the server from outside (23 Dec 2026) --------------------------------------------------------------------------------------------
 * Dad's server cannot report its own failure, and GitHub's half-hourly check really ran every 3 to 10 hours (17-23 Dec 2026). So Google, which the
 * server calls every 5 minutes, looks every 10 minutes: no call for 25 minutes, or its web page not answering twice running, and Billy gets an email;
 * another when it is back. The timer sets itself up at the server's first call after a hand-over and is removed by a hand-back. */
function serverWatchOn_(props, now) {
  if (now - Number(props.getProperty('SRV_WATCH_CHECKED') || 0) < 12 * 3600e3) return;
  try {
    if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction && t.getHandlerFunction() === 'serverWatch'; })) { ScriptApp.newTrigger('serverWatch').timeBased().everyMinutes(10).create(); log_('INFO', 'Watching Dad\'s server from Google every 10 minutes'); }
    props.setProperty('SRV_WATCH_CHECKED', String(now));
  } catch (e) { props.setProperty('SRV_WATCH_CHECKED', String(now - 11 * 3600e3)); log_('WARN', 'Server watch not set up: ' + String(e.message).slice(0, 140)); }
}
/** Pure: st = {down, since, strikes}; x = {now, seenMin, webOk: true|false|null}. Returns {st, mail: null | [subject, body]}. */
function serverWatchDecide_(st, x) {
  st = st || {}; var out = { down: !!st.down, since: st.since || null, strikes: x.webOk === false ? (st.strikes || 0) + 1 : 0 }, quiet = x.seenMin >= 25, bad = quiet || out.strikes >= 2, mail = null;
  if (bad && !out.down) {
    out.down = true; out.since = x.now;
    mail = ['Dad\'s server has stopped', (quiet ? 'Dad\'s server last checked in ' + Math.round(x.seenMin) + ' minutes ago' + (x.webOk ? ', though its web page still answers' : '') + '.' : 'Dad\'s server is running its jobs but its web page is not answering.') + '\n\nThe battery, the heater\'s own settings and Solis AI carry on by themselves; only the app stops updating.\nIt often comes back by itself within a few minutes, and another email will say so. If it has not in an hour: restart the server from the Oracle console, or use Settings > Live readings > Hand back to Google.'];
  } else if (!bad && out.down && x.webOk !== false && x.seenMin < 12) {
    mail = ['Dad\'s server is back', 'It is checking in again' + (out.since ? ' after about ' + Math.max(1, Math.round((x.now - out.since) / 60e3)) + ' minutes' : '') + '. Readings missed meanwhile fill in from SolisCloud\'s history.'];
    out.down = false; out.since = null;
  }
  return { st: out, mail: mail };
}
/** Google's timer, every 10 minutes while the server is in charge. Reads one public page; changes nothing on the server or in the house. */
function serverWatch() {
  if (onServer_()) return;
  var props = PropertiesService.getScriptProperties(); if (!props.getProperty('HANDED_OVER')) return;
  var now = new Date().getTime(), seen = Number(props.getProperty('SRV_SEEN_AT') || 0), url = props.getProperty('SRV_URL'), webOk = null; if (!seen) return;
  if (url) { try { var r = UrlFetchApp.fetch(url + '/health', { muteHttpExceptions: true }); webOk = r.getResponseCode() === 200 && !!(parseJson_(r.getContentText(), {}) || {}).ok; } catch (e) { webOk = false; } }
  var d = serverWatchDecide_(parseJson_(props.getProperty('SRV_WATCH'), null), { now: now, seenMin: (now - seen) / 60e3, webOk: webOk });
  props.setProperty('SRV_WATCH', JSON.stringify(d.st));
  if (d.mail) {
    log_('WARN', d.mail[0]);
    var to = prop_('ALERT_EMAIL') || Session.getEffectiveUser().getEmail(); if (to) MailApp.sendEmail(to, '[Solar controller] ' + d.mail[0], d.mail[1]);   // straight from Google: the server cannot help here
  }
}

/** Setup button: how the search for a free Oracle server is going. */
function serverStatus_() {
  var props = PropertiesService.getScriptProperties(), h = props.getProperty('SRV_KEY_HASH'), p = parseJson_(props.getProperty('SRV_PENDING'), null);
  if (h) return 'Server connected (code ' + localCode_(h) + '). ' + (props.getProperty('HANDED_OVER') ? 'Handed over at ' + props.getProperty('HANDED_OVER').slice(0, 16).replace('T', ' ') + ' UTC: Dad\'s server is in charge.' : 'Watch-only: Apps Script is still in charge.');
  if (p && new Date().getTime() - p.at < 30 * 60e3) return 'A server is waiting to be connected (code ' + localCode_(p.h) + (p.host ? ', ' + p.host : '') + '). Press Connect the server.';
  var st = parseJson_(props.getProperty('HUNTER_STATUS'), null);
  if (!st) return 'No server has asked to connect yet.';
  var ago = Math.round((new Date().getTime() - msOf_(st.at)) / 60e3);
  var say = { starting: 'Starting', waiting: 'Waiting for Oracle to have a free Arm server', 'no-permission': 'Waiting for the permission in the Oracle console', caught: 'Server created', stopped: 'Stopped', limit: 'Stopped: Oracle says the free allowance is used up', exists: 'A campbell-solar server already exists' }[st.state] || st.state;
  return say + ' (' + st.attempts + ' tries, last report ' + (ago < 1 ? 'just now' : ago + ' min ago') + ').' + (st.ip ? ' Address: ' + st.ip + '.' : '') + (st.last && st.state !== 'caught' ? ' Oracle last said: ' + st.last : '');
}
