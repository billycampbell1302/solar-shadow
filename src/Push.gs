/**
 * Phone notifications (18 Dec 2026). Dad's Oracle server sends them as Web Push to the phone site installed on the Home Screen; nothing
 * else to install. Apps Script can't send them (no ServerPush there), so this only works while the app runs on the server.
 * They only tell: nothing here changes anything at the house.
 *
 * Who gets what (a phone signed up on Billy's link is 'billy', on Dad's view link 'dad'):
 *  - Billy only: every alert the app already emails (alert_); the gateway or the inverter's logger stopping (after 15 minutes) and coming back.
 *  - Dad only: Billy marking the car charging as paid.
 *  - Both: the battery down at its reserve while power is at the day rate (once a day); the car finishing charging (zappi charging → complete);
 *    the washing machine finishing; the dishwasher finishing (from its plug, read at home); an Axle grid event being announced.
 * Phones that turn them on are kept in the PushSubs sheet: [time, endpoint, p256dh, auth, device, role].
 */
var PUSH_HOSTS_ = /(^|\.)push\.apple\.com$|^fcm\.googleapis\.com$|push\.services\.mozilla\.com$|notify\.windows\.com$/;
/** Every kind of notification, with who has it on until they change it (18 Dec 2026, Billy: a list that can be turned on and off per phone). */
var NOTIFY_TYPES_ = [
  { tag: 'paid', label: 'Billy pays for the car charging', billy: false, dad: true },
  { tag: 'battery', label: 'Battery empty while power is dear', billy: true, dad: true },
  { tag: 'car', label: 'Car finished charging', billy: true, dad: true },
  { tag: 'washer', label: 'Washing machine finished', billy: true, dad: true },
  { tag: 'dish', label: 'Dishwasher finished', billy: true, dad: true },
  { tag: 'axle', label: 'Axle grid event announced', billy: true, dad: true },
  { tag: 'gateway', label: 'Gateway gone quiet, or back', billy: true, dad: false },
  { tag: 'logger', label: 'Inverter logger not answering, or back', billy: true, dad: false },
  { tag: 'fault', label: 'Inverter or battery fault, or weak panels', billy: true, dad: true },
  { tag: 'month', label: 'Last month in one line, on the 1st', billy: false, dad: true },
  { tag: 'tariff', label: 'Dad\'s electricity price changes, or a better deal', billy: true, dad: false },
  { tag: 'alert', label: 'The app\'s email alerts', billy: true, dad: false }
];
/** Pure: is this kind on for this phone? Its own choice if it made one, else the default for Billy's or Dad's link. Tests always arrive. */
function notifyWants_(sub, tag) {
  if (tag === 'test' || tag === 'hello') return true;
  var pr = sub.prefs || {}; if (pr[tag] === true || pr[tag] === false) return pr[tag];
  var t = NOTIFY_TYPES_.filter(function (x) { return x.tag === tag; })[0];
  return t ? !!t[sub.role === 'dad' ? 'dad' : 'billy'] : sub.role !== 'dad';
}

/** For Settings: can this app send notifications, and the key the phone needs to sign up. */
function pushPublicKey(key, endpoint) {
  requireView_(key);
  if (typeof ServerPush === 'undefined') return { ok: false, e: 'Notifications come from Dad\'s server, and this copy of the app is running on Google.' };
  var role = isOwner_() ? 'billy' : 'dad', mine = endpoint ? pushSubs_().filter(function (x) { return x.endpoint === String(endpoint); })[0] : null;
  var me = mine || { role: role, prefs: {} };
  return { ok: true, key: ServerPush.publicKey(), phones: pushSubs_().length, role: role, signedUp: !!mine,
    types: NOTIFY_TYPES_.map(function (t) { return { tag: t.tag, label: t.label, on: notifyWants_(me, t.tag) }; }) };
}

/** This phone's choice of what to hear about: {tag: true/false}. Only the phone's own sign-up can be changed (it knows its endpoint). */
function pushPrefs(key, endpoint, prefs) {
  requireView_(key);
  var ep = String(endpoint || ''), sh = sheet_('PushSubs'), last = sh.getLastRow(); if (!ep || last < 2) throw new Error('Turn notifications on for this phone first');
  var v = sh.getRange(2, 2, last - 1, 1).getValues(), row = 0;
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === ep) row = i + 2;
  if (!row) throw new Error('Turn notifications on for this phone first');
  var cur = parseJson_(sh.getRange(row, 7).getValue(), {}) || {};
  NOTIFY_TYPES_.forEach(function (t) { if (prefs && (prefs[t.tag] === true || prefs[t.tag] === false)) cur[t.tag] = prefs[t.tag]; });
  sh.getRange(row, 7).setValue(JSON.stringify(cur));
  return pushPublicKey(key, ep);
}

/** The phone's sign-up (from the browser's PushManager). who: a short name for the phone, e.g. "Billy's iPhone". */
function pushSubscribe(key, sub, who, old) {
  requireView_(key);
  if (typeof ServerPush === 'undefined') throw new Error('Notifications come from Dad\'s server');
  sub = sub || {}; var ep = String(sub.endpoint || ''), k = sub.keys || {}, host = '';
  try { host = ep.match(/^https:\/\/([^\/:]+)/)[1]; } catch (e) { host = ''; }
  if (!PUSH_HOSTS_.test(host) || !/^[A-Za-z0-9_-]{40,120}$/.test(String(k.p256dh || '')) || !/^[A-Za-z0-9_-]{10,40}$/.test(String(k.auth || ''))) throw new Error('That phone\'s sign-up was not recognised');
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  var oldPrefs = (pushSubs_().filter(function (x) { return x.endpoint === ep; })[0] || {}).prefs || {};
  try {
    if (old && String(old) !== ep) pushDrop_(String(old));   // this phone's earlier sign-up: left in, it would get everything twice
    pushDrop_(ep);
    var sh = sheet_('PushSubs'); if (sh.getLastRow() < 1) sh.appendRow(['time', 'endpoint', 'p256dh', 'auth', 'device', 'role', 'prefs']);
    sh.appendRow([new Date(), ep, String(k.p256dh), String(k.auth), String(who || 'A phone').slice(0, 40), isOwner_() ? 'billy' : 'dad', JSON.stringify(oldPrefs)]);
  } finally { lock.releaseLock(); }
  if (pushAgain_('hello', ep.slice(-60), new Date().getTime()) !== null) return { ok: true, sent: true, phones: pushSubs_().length };   // pressed twice
  var r = pushOne_({ endpoint: ep, keys: { p256dh: String(k.p256dh), auth: String(k.auth) } }, { title: 'Notifications on', body: isOwner_() ? 'This phone will now get Solar Shadow\'s alerts.' : 'This phone will now hear when Billy pays for the car, the battery runs out, and the car, washer or dishwasher finish.', tag: 'hello' });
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
  var n = notify_('Test from Solar Shadow', 'Notifications are working.', 'test', isOwner_() ? 'billy' : 'dad');   // a test reaches this side's phones
  return { ok: n > 0, sent: n, phones: pushSubs_().length };
}

/** Billy marked car charging as paid: tell Dad's phones. Called only by zappiMarkPaid, once the payment is saved. days: the dates, so the same payment is one message. */
function carPaidNotify_(pence, kwh, days) {
  var p = Math.round(Number(pence) || 0), n = days.length; if (!(p > 0) || !n) return 0;
  return notify_('Billy has paid for the car', 'Billy paid £' + (p / 100).toFixed(2) + ' for ' + (Number(kwh) || 0).toFixed(1) + ' kWh of car charging (' + n + ' day' + (n === 1 ? '' : 's') + ').', 'paid', null, 'paid ' + days.join(',') + ' ' + p);
}
/**
 * 31 Dec 2026 (Billy: never two notifications when it's pressed twice). Every notification passes here first. The same message (id, else its kind and
 * words) within 10 minutes is not sent again; a test can be sent again after 20 seconds. It is noted before sending, so a second press while the first
 * is still on its way is caught too. Returns null when it is new, else how many phones the first one reached.
 */
function pushAgain_(tag, id, nowMs) {
  var p = PropertiesService.getScriptProperties(), L = parseJson_(p.getProperty('PUSH_RECENT'), {}) || {}, keep = {}, k = String(tag) + '|' + id;
  Object.keys(L).forEach(function (x) { if (nowMs - L[x][0] < 600e3) keep[x] = L[x]; });
  if (keep[k] && nowMs - keep[k][0] < (tag === 'test' || tag === 'hello' ? 20e3 : 600e3)) return keep[k][1];
  keep[k] = [nowMs, 0]; p.setProperty('PUSH_RECENT', JSON.stringify(keep)); return null;
}
function pushSent_(tag, id, n) { var p = PropertiesService.getScriptProperties(), L = parseJson_(p.getProperty('PUSH_RECENT'), {}) || {}, k = String(tag) + '|' + id; if (L[k]) { L[k][1] = n; p.setProperty('PUSH_RECENT', JSON.stringify(L)); } }

function pushSubs_() {
  var sh = sheet_('PushSubs'), last = sh.getLastRow(); if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 7).getValues().filter(function (r) { return r[1]; }).map(function (r) { return { endpoint: String(r[1]), keys: { p256dh: String(r[2]), auth: String(r[3]) }, who: String(r[4]), role: String(r[5] || 'billy'), prefs: parseJson_(String(r[6] || ''), {}) || {} }; });
}
function pushDrop_(endpoint) {
  if (!endpoint) return;
  var sh = sheet_('PushSubs'), last = sh.getLastRow(); if (last < 2) return;
  var v = sh.getRange(2, 2, last - 1, 1).getValues();
  for (var i = v.length - 1; i >= 0; i--) if (String(v[i][0]) === endpoint) sh.deleteRow(i + 2);
}
function pushOne_(sub, msg) { try { return ServerPush.send(sub, msg); } catch (e) { return { ok: false, error: String(e.message || e) }; } }

/** Send to the phones that have this kind on (notifyWants_; 'to' narrows a test to Billy's or Dad's phones); phones that have gone (404/410)
 *  are dropped. Returns how many it reached. Never throws. */
function notify_(title, body, tag, to, once) {
  if (typeof ServerPush === 'undefined') return 0;
  var n = 0, id = once || [to || '', title, body].join('|').slice(0, 400);
  try {
    var was = pushAgain_(tag || 'alert', id, new Date().getTime()); if (was !== null) return was;
    pushSubs_().filter(function (s) { return notifyWants_(s, tag || 'alert') && (!to || to === 'all' || s.role === to); }).forEach(function (s) {
      var r = pushOne_(s, { title: String(title).slice(0, 80), body: String(body || '').slice(0, 300), tag: tag || 'solar', at: new Date().getTime() });
      if (r && r.ok) n++; else if (r && r.gone) pushDrop_(s.endpoint);
    });
    pushSent_(tag || 'alert', id, n);
  } catch (e) { try { log_('WARN', 'Notification: ' + String(e.message).slice(0, 120)); } catch (e2) { /* nothing more */ } }
  return n;
}

/**
 * Pure: what to notify about now. st = the last state; x = what is seen now {gwAgeMin, loggerDownMin, socPct, reservePct, rateP, date, hhmm,
 * nowMs, carState, carT, washer: {running}, dishW, axle: [{start, when, kind}]}. Returns {state, msgs: [{title, body, tag, to}]}.
 */
function notifyDecide_(st, x) {
  st = st || {}; var out = { gwDown: !!st.gwDown, gwSince: st.gwSince || null, backAt: st.backAt || null, logDown: !!st.logDown, lowDay: st.lowDay || '', car: st.car || '', wash: st.wash || '', dish: st.dish || null, axle: st.axle || null, rec: st.rec || null, fault: st.fault || null, panel: st.panel || {}, month: st.month || '' }, msgs = [];
  // 24 Dec 2026: the inverter's own fault code. Told when it is still there on the next check, 5 minutes on, so a blip that clears itself says nothing.
  if (x.fault !== undefined && x.gwAgeMin !== null && x.gwAgeMin !== undefined && x.gwAgeMin < 5) {
    var fo = out.fault;
    if (x.fault && (!fo || fo.code !== x.fault.code)) out.fault = { code: x.fault.code, text: x.fault.text, told: !!(fo && fo.told && fo.code === x.fault.code) };
    else if (x.fault && !fo.told) { fo.told = true; msgs.push({ title: 'Inverter fault: ' + x.fault.text, body: 'The inverter at Dad\'s is showing code ' + x.fault.code + '. If it doesn\'t clear by itself, call the installer.', tag: 'fault', to: 'all' }); }
    else if (!x.fault && fo) { if (fo.told) msgs.push({ title: 'Inverter fault cleared', body: fo.text + ' (code ' + fo.code + ') has gone.', tag: 'fault', to: 'all' }); out.fault = null; }
  }
  // each roof against satellite sunshine over 7 days: told once when low, and once when it is right again
  Object.keys((x.panels && x.panels.roofs) || {}).forEach(function (n) {
    var r = x.panels.roofs[n]; if (!r) return;
    if (r.low && !out.panel[n]) { out.panel = Object.assign({}, out.panel); out.panel[n] = 1; msgs.push(r.stopped ? { title: 'The ' + n + ' panels have almost stopped', body: 'Over the last two days they made about ' + Math.round(r.pct) + '% of what they usually make in the same sunshine. Check the inverter, and call the installer if it doesn\'t come back.', tag: 'fault', to: 'all' }
      : { title: 'The ' + n + ' panels are making less than they should', body: 'Over the last week they made about ' + Math.round(r.pct) + '% of what they usually make in the same sunshine. It could be a fault, dirt or new shade.', tag: 'fault', to: 'all' }); }
    else if (!r.low && r.pct >= 92 && out.panel[n]) { out.panel = Object.assign({}, out.panel); delete out.panel[n]; msgs.push({ title: 'The ' + n + ' panels are back to normal', body: 'This week they made about ' + Math.round(r.pct) + '% of what they usually make in the same sunshine.', tag: 'fault', to: 'all' }); }
  });
  if (x.monthText && out.month !== x.monthYm) { out.month = x.monthYm; msgs.push({ title: 'Last month at Dad\'s', body: x.monthText, tag: 'month', to: 'all' }); }
  if (x.gwAgeMin !== null && x.gwAgeMin !== undefined) {
    if (x.gwAgeMin >= 15 && !out.gwDown) { out.gwDown = true; out.gwSince = x.nowMs ? x.nowMs - x.gwAgeMin * 60e3 : null; msgs.push({ title: 'Gateway has gone quiet', body: 'No readings from the gateway at Dad\'s for ' + Math.round(x.gwAgeMin) + ' minutes. The broadband or the gateway\'s power may be off.' + (x.schedSay || ''), tag: 'gateway', to: 'billy' }); }
    // back once the minutes it queued while quiet have arrived too (recAgeMin), so the message can say why it went quiet (23 Dec 2026)
    else if (x.gwAgeMin < 3 && out.gwDown) {
      out.backAt = out.backAt || x.nowMs || 0;
      if (x.recAgeMin === null || x.recAgeMin === undefined || x.recAgeMin < 4 || !x.nowMs || x.nowMs - out.backAt >= 10 * 60e3) {
      var why = x.gapCause ? x.gapCause(out.gwSince, x.nowMs) : '';
      out.gwDown = false; out.gwSince = null; out.backAt = null;
      msgs.push({ title: 'Gateway is back', body: 'Live readings from Dad\'s are coming in again.' + (why ? ' While it was quiet: ' + why : ''), tag: 'gateway', to: 'billy' });
      }
    }
  }
  // 23 Dec 2026: the live readings can carry on while the full minute records have stopped (that evening at 21:22), and nothing noticed. Told when the
  // newest record hasn't moved on for 30 minutes, so a queue still catching up after an outage never counts.
  if (x.recAgeMin !== null && x.recAgeMin !== undefined && x.nowMs && x.gwAgeMin !== null && x.gwAgeMin !== undefined && x.gwAgeMin < 3) {
    var rt = Math.round((x.nowMs - x.recAgeMin * 60e3) / 60e3);
    if (!out.rec || out.rec.t !== rt) out.rec = { t: rt, at: x.nowMs, told: !!(out.rec && out.rec.told) };
    if (x.nowMs - out.rec.at >= 30 * 60e3 && !out.rec.told) { out.rec.told = true; msgs.push({ title: 'Gateway records have stopped', body: 'Live readings are fine, but the gateway\'s full minute records stopped' + (x.recHm ? ' at ' + x.recHm : '') + '. The plug readings and the inverter\'s settings aren\'t updating either. If this lasts more than an hour, turn the gateway off and on.', tag: 'gateway', to: 'billy' }); }
    else if (out.rec.told && x.recAgeMin < 5) { out.rec.told = false; msgs.push({ title: 'Gateway records are back', body: 'The gateway\'s full minute records are coming in again.', tag: 'gateway', to: 'billy' }); }
  } else if (out.rec) out.rec.at = x.nowMs || out.rec.at;   // the gateway itself is quiet: that has its own message
  if (!out.gwDown && x.loggerDownMin !== null && x.loggerDownMin !== undefined) {
    if (x.loggerDownMin >= 15 && !out.logDown) { out.logDown = true; msgs.push({ title: 'Inverter logger not answering', body: 'The inverter\'s Wi-Fi logger hasn\'t answered for ' + Math.round(x.loggerDownMin) + ' minutes. SolisCloud will be missing readings too.' + (x.schedSay || ''), tag: 'logger', to: 'billy' }); }
    else if (x.loggerDownMin === 0 && out.logDown) { out.logDown = false; msgs.push({ title: 'Inverter logger is back', body: 'The logger is answering again.', tag: 'logger', to: 'billy' }); }
  }
  if (x.socPct !== null && x.socPct !== undefined && x.reservePct !== null && x.reservePct !== undefined && x.rateP !== null && x.rateP !== undefined
      && x.socPct <= x.reservePct + 2 && x.rateP >= 15 && out.lowDay !== x.date && x.hhmm >= '07:00' && x.hhmm < '23:00') {
    out.lowDay = x.date; msgs.push({ title: 'Battery empty', body: 'The battery is down to ' + Math.round(x.socPct) + '% at ' + x.hhmm + ': the house is now buying from the grid at ' + (Math.round(x.rateP * 10) / 10) + 'p.', tag: 'battery', to: 'all' });
  }
  if (x.washer) {   // the washing machine: running, then not
    if (out.wash === 'run' && !x.washer.running) msgs.push({ title: 'Washing machine finished', body: 'The wash finished at about ' + x.hhmm + '.', tag: 'washer', to: 'all' });
    out.wash = x.washer.running ? 'run' : 'idle';
  }
  if (x.dishW !== null && x.dishW !== undefined) {   // the dishwasher's plug: a run is over 50 W for 20 minutes or more, finished when under 5 W for 10 minutes
    var dw = out.dish || {}, t = x.nowMs;
    if (x.dishW > 50) { if (!dw.on) dw.on = t; dw.low = null; }
    else if (dw.on) { if (x.dishW < 5) { if (!dw.low) dw.low = t; if (t - dw.low >= 10 * 60e3) { if (dw.low - dw.on >= 20 * 60e3) msgs.push({ title: 'Dishwasher finished', body: 'The dishwasher finished at about ' + x.hhmm + '.', tag: 'dish', to: 'all' }); dw = {}; } } else dw.low = null; }
    out.dish = dw;
  }
  (x.axle || []).forEach(function (e) {   // an Axle grid event, the first time it is seen
    var id = String(e.start); out.axle = out.axle || [];
    if (out.axle.indexOf(id) >= 0) return;
    out.axle.push(id); out.axle = out.axle.slice(-10);
    msgs.push({ title: 'Axle grid event announced', body: e.when + ': Axle will run Dad\'s battery' + (e.kind === 'export' ? ' to sell to the grid (paid extra).' : '.'), tag: 'axle', to: 'all' });
  });
  if (x.carState) {
    var was = String(out.car || '').split('|')[0];
    if (x.carState === 'complete' && (was === 'charging' || was === 'boosting')) msgs.push({ title: 'Car finished charging', body: 'The zappi says the car is fully charged (' + x.hhmm + ').', tag: 'car', to: 'all' });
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
  x.nowMs = now; try { x.schedSay = schedDownSay_(p, now); } catch (esd) { x.schedSay = ''; }
  var lt = Number(p.getProperty('LOCAL_LAST_T') || 0); x.recAgeMin = lt ? (now - lt) / 60e3 : null; x.recHm = lt ? Utilities.formatDate(new Date(lt), CONFIG.tz, 'HH:mm') : null;
  x.gapCause = function (from, to) { if (!from) return ''; var rows = []; try { rows = lastRows_('GatewayNet', 4, from).filter(function (r) { var t = new Date(r[0]).getTime(); return t >= from && t <= to; }); } catch (e) { rows = []; } return gwGapCause_(rows, (to - from) / 60e3); };
  x.fault = lr && lr.extra ? invFault_(lr.extra.status) : undefined;
  try { x.panels = panelHealth_(now); } catch (eph) { x.panels = null; }
  if (/-0[1-4]$/.test(x.date) && x.hhmm >= '10:00') {   // the 1st, or up to the 4th: the last days wait for Octopus
    try { var pm = localDate_(dayStartMs_(x.date.slice(0, 8) + '01') - 3600e3).slice(0, 7), mm = parseJson_(p.getProperty('MONEY_MONTHS'), {}) || {}; x.monthYm = pm; x.monthText = monthText_(Object.keys(mm).map(function (k) { return mm[k]; }), pm); } catch (emt) { x.monthText = null; }
  }
  try { var wl = washerLatest_(); if (wl && now - wl.t < 40 * 60e3) x.washer = { running: !!wl.w.running }; } catch (ew) { /* no washer */ }
  try { var hp = localPlugsFresh_(now), dp = hp ? hp.plugs.filter(function (q) { return /dish/i.test(q.name); })[0] : null; if (dp && dp.w !== null) x.dishW = dp.on === false ? 0 : dp.w; } catch (ed) { /* no plug reads */ }
  try { x.axle = axleEventsFull_().filter(function (e) { return !e.optedOut && e.end > now; }).map(function (e) { return { start: e.start, kind: e.kind, when: Utilities.formatDate(new Date(e.start), CONFIG.tz, 'EEE d MMM HH:mm') + '–' + Utilities.formatDate(new Date(e.end), CONFIG.tz, 'HH:mm') }; }); } catch (ea) { x.axle = []; }
  var d = notifyDecide_(parseJson_(p.getProperty('NOTIFY_STATE'), null), x);
  p.setProperty('NOTIFY_STATE', JSON.stringify(d.state));
  d.msgs.forEach(function (m) { notify_(m.title, m.body, m.tag); });   // who hears it: each phone's own choice (notifyWants_)
}
