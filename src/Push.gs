/**
 * Phone notifications (18 Dec 2026). Dad's Oracle server sends them as Web Push to the phone site installed on the Home Screen; nothing
 * else to install. Apps Script can't send them (no ServerPush there), so this only works while the app runs on the server.
 * They only tell: nothing here changes anything at the house.
 *
 * What is sent:
 *  - every alert the app already emails (alert_), as a notification too;
 *  - the gateway or the inverter's logger stopping (after 15 minutes) and coming back;
 *  - the battery down at its reserve while power is at the day rate (once a day);
 *  - the car finishing charging (the zappi goes from charging to complete).
 * Phones that turn them on are kept in the PushSubs sheet: [time, endpoint, p256dh, auth, who].
 */
var PUSH_HOSTS_ = /(^|\.)push\.apple\.com$|^fcm\.googleapis\.com$|push\.services\.mozilla\.com$|notify\.windows\.com$/;

/** For Settings: can this app send notifications, and the key the phone needs to sign up. */
function pushPublicKey(key) {
  requireView_(key);
  if (typeof ServerPush === 'undefined') return { ok: false, e: 'Notifications come from Dad\'s server, and this copy of the app is running on Google.' };
  return { ok: true, key: ServerPush.publicKey(), phones: pushSubs_().length };
}

/** The phone's sign-up (from the browser's PushManager). who: a short name for the phone, e.g. "Billy's iPhone". */
function pushSubscribe(key, sub, who) {
  requireView_(key);
  if (typeof ServerPush === 'undefined') throw new Error('Notifications come from Dad\'s server');
  sub = sub || {}; var ep = String(sub.endpoint || ''), k = sub.keys || {}, host = '';
  try { host = ep.match(/^https:\/\/([^\/:]+)/)[1]; } catch (e) { host = ''; }
  if (!PUSH_HOSTS_.test(host) || !/^[A-Za-z0-9_-]{40,120}$/.test(String(k.p256dh || '')) || !/^[A-Za-z0-9_-]{10,40}$/.test(String(k.auth || ''))) throw new Error('That phone\'s sign-up was not recognised');
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    pushDrop_(ep);
    var sh = sheet_('PushSubs'); if (sh.getLastRow() < 1) sh.appendRow(['time', 'endpoint', 'p256dh', 'auth', 'who']);
    sh.appendRow([new Date(), ep, String(k.p256dh), String(k.auth), String(who || 'A phone').slice(0, 40)]);
  } finally { lock.releaseLock(); }
  var r = pushOne_({ endpoint: ep, keys: { p256dh: String(k.p256dh), auth: String(k.auth) } }, { title: 'Notifications on', body: 'This phone will now get Solar Shadow\'s alerts.', tag: 'hello' });
  return { ok: true, sent: !!(r && r.ok), phones: pushSubs_().length };
}

/** Turn them off for one phone. */
function pushUnsubscribe(key, endpoint) {
  requireView_(key);
  pushDrop_(String(endpoint || ''));
  return { ok: true, phones: pushSubs_().length };
}

/** A test to every phone signed up. */
function pushTest(key) {
  requireView_(key);
  if (typeof ServerPush === 'undefined') throw new Error('Notifications come from Dad\'s server');
  var n = notify_('Test from Solar Shadow', 'Notifications are working.', 'test');
  return { ok: n > 0, sent: n, phones: pushSubs_().length };
}

function pushSubs_() {
  var sh = sheet_('PushSubs'), last = sh.getLastRow(); if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 5).getValues().filter(function (r) { return r[1]; }).map(function (r) { return { endpoint: String(r[1]), keys: { p256dh: String(r[2]), auth: String(r[3]) }, who: String(r[4]) }; });
}
function pushDrop_(endpoint) {
  if (!endpoint) return;
  var sh = sheet_('PushSubs'), last = sh.getLastRow(); if (last < 2) return;
  var v = sh.getRange(2, 2, last - 1, 1).getValues();
  for (var i = v.length - 1; i >= 0; i--) if (String(v[i][0]) === endpoint) sh.deleteRow(i + 2);
}
function pushOne_(sub, msg) { try { return ServerPush.send(sub, msg); } catch (e) { return { ok: false, error: String(e.message || e) }; } }

/** Send to every phone signed up; phones that have gone (404/410) are dropped. Returns how many it reached. Never throws. */
function notify_(title, body, tag) {
  if (typeof ServerPush === 'undefined') return 0;
  var n = 0;
  try {
    pushSubs_().forEach(function (s) {
      var r = pushOne_(s, { title: String(title).slice(0, 80), body: String(body || '').slice(0, 300), tag: tag || 'solar', at: new Date().getTime() });
      if (r && r.ok) n++; else if (r && r.gone) pushDrop_(s.endpoint);
    });
  } catch (e) { try { log_('WARN', 'Notification: ' + String(e.message).slice(0, 120)); } catch (e2) { /* nothing more */ } }
  return n;
}

/**
 * Pure: what to notify about now. st = the last state {gwDown, logDown, lowDay, car}; x = what is seen now {gwAgeMin, loggerDownMin, socPct,
 * reservePct, rateP, date, hhmm, carState, carT}. Returns {state, msgs: [{title, body, tag}]}.
 */
function notifyDecide_(st, x) {
  st = st || {}; var out = { gwDown: !!st.gwDown, logDown: !!st.logDown, lowDay: st.lowDay || '', car: st.car || '' }, msgs = [];
  if (x.gwAgeMin !== null && x.gwAgeMin !== undefined) {
    if (x.gwAgeMin >= 15 && !out.gwDown) { out.gwDown = true; msgs.push({ title: 'Gateway has gone quiet', body: 'No readings from the gateway at Dad\'s for ' + Math.round(x.gwAgeMin) + ' minutes. The broadband or the gateway\'s power may be off.', tag: 'gateway' }); }
    else if (x.gwAgeMin < 3 && out.gwDown) { out.gwDown = false; msgs.push({ title: 'Gateway is back', body: 'Live readings from Dad\'s are coming in again.', tag: 'gateway' }); }
  }
  if (!out.gwDown && x.loggerDownMin !== null && x.loggerDownMin !== undefined) {
    if (x.loggerDownMin >= 15 && !out.logDown) { out.logDown = true; msgs.push({ title: 'Inverter logger not answering', body: 'The inverter\'s Wi-Fi logger hasn\'t answered for ' + Math.round(x.loggerDownMin) + ' minutes. SolisCloud will be missing readings too.', tag: 'logger' }); }
    else if (x.loggerDownMin === 0 && out.logDown) { out.logDown = false; msgs.push({ title: 'Inverter logger is back', body: 'The logger is answering again.', tag: 'logger' }); }
  }
  if (x.socPct !== null && x.socPct !== undefined && x.reservePct !== null && x.reservePct !== undefined && x.rateP !== null && x.rateP !== undefined
      && x.socPct <= x.reservePct + 2 && x.rateP >= 15 && out.lowDay !== x.date && x.hhmm >= '07:00' && x.hhmm < '23:00') {
    out.lowDay = x.date; msgs.push({ title: 'Battery empty', body: 'The battery is down to ' + Math.round(x.socPct) + '% at ' + x.hhmm + ': the house is now buying from the grid at ' + (Math.round(x.rateP * 10) / 10) + 'p.', tag: 'battery' });
  }
  if (x.carState) {
    var was = String(out.car || '').split('|')[0];
    if (x.carState === 'complete' && (was === 'charging' || was === 'boosting')) msgs.push({ title: 'Car finished charging', body: 'The zappi says the car is fully charged (' + x.hhmm + ').', tag: 'car' });
    out.car = x.carState + '|' + (x.carT || '');
  }
  return { state: out, msgs: msgs };
}

/** Every 5 minutes on the server: check and send. */
function notifyTick() {
  if (typeof ServerPush === 'undefined' || !pushSubs_().length) return;
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime();
  var lr = parseJson_(p.getProperty('LOCAL_READING'), null), gwAge = p.getProperty('GW_KEY_HASH') && lr && lr.time ? (now - msOf_(lr.time)) / 60e3 : null;
  var net = null; try { net = localNetSummary_(now); } catch (en) { net = null; }
  var set = parseJson_(p.getProperty('LOCAL_SETTINGS'), null), zs = parseJson_(p.getProperty('ZAPPI_STATUS'), null), rate = null;
  try { rate = importRate_(new Date(now)); } catch (er) { rate = null; }
  var x = { gwAgeMin: gwAge, loggerDownMin: net ? net.loggerDownNowMin : null, socPct: lr && lr.m && gwAge !== null && gwAge < 15 ? lr.m.socPct : null,
    reservePct: set && set.s && set.s.reserveSoc !== null && set.s.reserveSoc !== undefined ? Number(set.s.reserveSoc) : 11, rateP: rate,
    date: localDate_(now), hhmm: Utilities.formatDate(new Date(now), CONFIG.tz, 'HH:mm'), carState: zs && now - zs.t < 60 * 60e3 ? zs.state : null, carT: zs ? zs.t : null };
  var d = notifyDecide_(parseJson_(p.getProperty('NOTIFY_STATE'), null), x);
  p.setProperty('NOTIFY_STATE', JSON.stringify(d.state));
  d.msgs.forEach(function (m) { notify_(m.title, m.body, m.tag); });
}
