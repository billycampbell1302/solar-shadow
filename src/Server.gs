/**
 * Server.gs - moving the app to its own Oracle server (from 18 Dec 2026).
 *
 * Step 1, the hunter: free Arm servers in Oracle's London region are often "out of capacity". A small job on cloud-tv (src/server/a1-hunter.sh)
 * asks Oracle for a free 1-core, 6 GB Arm server every minute until one is free, then the new server installs itself.
 * The hunter reports here ({srv: 'hunter', ...}); the newest report is kept and copied to live/hunter.json so progress can be checked.
 * Nothing here can create, change or pay for anything: it only stores the hunter's report.
 */
var HUNTER_SHARE_MS_ = 10 * 60e3;

function serverPost_(b) {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  if (b.srv === 'join' || b.srv === 'export' || b.srv === 'mail') return serverAuthed_(b, props, now);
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
  if (b.srv === 'export') return serverExport_(b);
  if (b.srv === 'mail') return serverMail_(b.msg || {});
  return { ok: false, e: 'Unknown' };
}

/** Copies the app's data to the server: the list of sheets, one block of rows, or all the settings. Read only. */
function serverExport_(b) {
  var ss = SpreadsheetApp.getActive();
  function cell(v) { return v instanceof Date ? (isNaN(v.getTime()) ? '' : { $d: v.getTime() }) : v; }
  if (b.what === 'list') {
    return { ok: true, sheets: ss.getSheets().map(function (sh) {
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

/** Setup button: how the search for a free Oracle server is going. */
function serverStatus_() {
  var props = PropertiesService.getScriptProperties(), h = props.getProperty('SRV_KEY_HASH'), p = parseJson_(props.getProperty('SRV_PENDING'), null);
  if (h) return 'Server connected (code ' + localCode_(h) + '). Its progress is checked from its own reports.';
  if (p && new Date().getTime() - p.at < 30 * 60e3) return 'A server is waiting to be connected (code ' + localCode_(p.h) + (p.host ? ', ' + p.host : '') + '). Press Connect the server.';
  var st = parseJson_(props.getProperty('HUNTER_STATUS'), null);
  if (!st) return 'No server has asked to connect yet.';
  var ago = Math.round((new Date().getTime() - msOf_(st.at)) / 60e3);
  var say = { starting: 'Starting', waiting: 'Waiting for Oracle to have a free Arm server', 'no-permission': 'Waiting for the permission in the Oracle console', caught: 'Server created', stopped: 'Stopped', limit: 'Stopped: Oracle says the free allowance is used up', exists: 'A campbell-solar server already exists' }[st.state] || st.state;
  return say + ' (' + st.attempts + ' tries, last report ' + (ago < 1 ? 'just now' : ago + ' min ago') + ').' + (st.ip ? ' Address: ' + st.ip + '.' : '') + (st.last && st.state !== 'caught' ? ' Oracle last said: ' + st.last : '');
}
