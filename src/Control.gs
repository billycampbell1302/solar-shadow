/**
 * Control.gs - the inverter's schedule (31 Dec 2026, Billy: "I don't like the short commands we are sending, can we not do it as the schedule as planned
 * originally and just notify if down and we can adjust manually"; then "Helm is constantly reviewing the schedule to see if changing it makes the plan better and
 * then resends the schedule if it does and leaves it if it doesn't"). It replaced the orders repeated every minute. Design: project doc claude/helm-schedule.md.
 *
 * Every 5 minutes, with each plan (schedReview_, from helmSafetyRun_):
 *   1. schedWant_ turns Helm's plan into charging slots: cheap hours only, up to 3, never a sale.
 *   2. schedWorthP_ plays the next 24 hours twice on the same forecast, with the slots now on the inverter and with the new ones.
 *   3. schedDecide_ changes it only if the new ones are at least HELM_SAFE.minWorthP better after battery wear, never during the cheap hours or a slot, never near an
 *      Axle event, and at most SCHED_MAX_DAY times a day. Otherwise the inverter keeps what it has.
 * While Billy hasn't switched it on, the same review runs for practice: nothing leaves this app. The switch is kept on campbell-gateway, which checks every slot
 * again with its own limits, writes only what differs, and reads it back twice (src/gateway/campbell-solar). What is on the inverter is always taken from the
 * inverter's own settings, read every 10 minutes, so a change made by hand or by Solis is seen and never assumed away.
 */
var SCHED_MAX_DAY = 4, SCHED_CHEAP = 0.75, SCHED_HEAD = ['time', 'was', 'now', 'worth_p', 'how'];

/** Pure: a moment as a minute of the day on the inverter's clock. offS: how far its clock is ahead of UTC, in seconds. up: rounded up (a start) or down (an end), so a slot never runs outside the cheap hours. */
function schedMin_(ms, offS, up) { var m = (((ms / 1000 + offS) % 86400) + 86400) % 86400 / 60; return (up ? Math.ceil(m - 1e-6) : Math.floor(m + 1e-6)) % 1440; }
function schedLen_(s) { return (s.e - s.s + 1440) % 1440; }
/** Pure: the slot running at a moment, or null. */
function schedAt_(slots, ms, offS) { var m = (((ms / 1000 + offS) % 86400) + 86400) % 86400 / 60; for (var i = 0; i < slots.length; i++) if ((m - slots[i].s + 1440) % 1440 < schedLen_(slots[i])) return slots[i]; return null; }

/**
 * Pure: the charging slots Helm's plan wants, as the inverter takes them: [{ s, e: minutes on its clock, a: amps, soc: charge up to %, from, to, kw }].
 * wins: helmCommands_().send. rows: the plan's half hours [{t, imp, soc}]. o: { offS, V, kwhAt(%), socKwh, eta, lowPower, roomKw(from, to): the most the supply has room for }.
 * Charge and hold windows that follow on from each other in the cheap hours are one slot: the inverter charges to the level and then lets the grid run the house.
 * A hold by itself is a slot at 1 A. Anything at a price over SCHED_CHEAP of the day's dearest is left out, so on a one-price tariff there are none.
 */
function schedWant_(wins, rows, o) {
  var H = 1800e3, top = 0, imp = {}; rows.slice(0, 48).forEach(function (r) { imp[r.t] = r.imp; if (r.imp > top) top = r.imp; });
  var cheap = function (w) { for (var t = w.from; t < w.to; t += H) if (!(imp[Math.floor(t / H) * H] <= top * SCHED_CHEAP)) return false; return true; }, out = [];
  (wins || []).filter(function (w) { return (w.kind === 'charge' || w.kind === 'hold') && w.to > w.from && cheap(w); }).sort(function (a, b) { return a.from - b.from; }).forEach(function (w) {
    var p = out[out.length - 1]; if (p && w.from - p.to <= H && cheap({ from: p.to, to: w.from })) { p.to = w.to; p.parts.push(w); } else out.push({ from: w.from, to: w.to, parts: [w] });
  });
  out = out.map(function (g) {
    var ch = g.parts.filter(function (w) { return w.kind === 'charge'; }), soc = 100, kw = 0;
    if (ch.length) {
      soc = Math.max(15, Math.min(100, Math.round(ch[ch.length - 1].socToPct || 100))); if (soc >= 95) soc = 100;
      kw = Math.max.apply(null, ch.map(function (w) { return w.kw; }));
      var hrs = (g.to - g.from) / 3600e3 - 0.5, at = null; rows.forEach(function (r) { if (r.t < g.from) at = r.soc; }); if (at === null) at = o.socKwh;
      if (o.lowPower && o.kwhAt && at !== null && at !== undefined && hrs >= 1) kw = Math.min(kw, Math.max(1.5, Math.max(0, o.kwhAt(soc) - at) / (o.eta || 0.92) / hrs * 1.2));   // only as fast as it needs to be, with a fifth to spare
      if (o.roomKw) kw = Math.min(kw, o.roomKw(g.from, g.to));
    }
    var a = ch.length ? Math.max(1, Math.min(146, Math.round(kw * 1000 / o.V))) : 1;
    return { s: schedMin_(g.from, o.offS, true), e: schedMin_(g.to, o.offS, false), a: a, soc: soc, from: g.from, to: g.to, kw: Math.round(a * o.V / 100) / 10 };
  }).filter(function (x) { return schedLen_(x) >= 20 && schedLen_(x) <= 600; });
  while (out.length > 3) out.splice(out.indexOf(out.slice().sort(function (a, b) { return a.kw * schedLen_(a) - b.kw * schedLen_(b); })[0]), 1);
  return out;
}
/** Pure: are two schedules the same for all that matters? Times within 3 minutes, current within 10% or 5 A, level within 2%. */
function schedSame_(a, b) {
  if (!a || !b || a.length !== b.length) return false; var near = function (x, y) { var d = Math.abs(x - y) % 1440; return Math.min(d, 1440 - d) <= 3; }, by = function (x, y) { return x.s - y.s; };
  var A = a.slice().sort(by), B = b.slice().sort(by);
  return A.every(function (x, i) { var y = B[i]; return near(x.s, y.s) && near(x.e, y.e) && Math.abs(x.a - y.a) <= Math.max(5, 0.1 * Math.max(x.a, y.a)) && Math.abs(x.soc - y.soc) <= 2; });
}
/**
 * Pure: what the next 24 hours cost with a schedule on the inverter, in pence, battery wear in, less what the charge left over is worth. In a slot the battery charges at its
 * current up to its level and is then kept; at any other time it runs the house and takes spare sun.
 */
function schedCostP_(slots, rows, soc0, p, offS, V) {
  var soc = soc0, cost = 0, R = rows.slice(0, 48);
  R.forEach(function (r) {
    var x = schedAt_(slots, r.t + 900e3, offS), net = (r.load || 0) - (r.pv || 0), b = -net;
    if (x) { var room = Math.max(0, battKwhAtPct_(p, x.soc) - soc) / (p.etaCharge * p.dt); b = Math.max(Math.min(x.a * V / 1000, room), Math.max(0, -net)); }
    var y = applySlot(soc, b, r, p); soc = y.soc; cost += y.costP;
  });
  return cost - soc * leftoverP_(R, p);
}
/** Pure: what changing the schedule would save over the next 24 hours, in pence. */
function schedWorthP_(cur, want, rows, soc0, p, offS, V) { return schedCostP_(cur, rows, soc0, p, offS, V) - schedCostP_(want, rows, soc0, p, offS, V); }
/**
 * Pure: change it or leave it? o: { cur (null = not known), want, worthP, busy: a slot or the cheap hours are on or start within 10 minutes, axle, changes: today, refused: a limit it breaks, waiting: one was sent and
 * hasn't been read back yet }. Returns { send, why }.
 */
function schedDecide_(o) {
  var no = function (why) { return { send: false, why: why }; }, w = Math.round((o.worthP || 0) * 10) / 10;
  if (!o.cur) return no('waiting to read what is on the inverter');
  if (schedSame_(o.cur, o.want)) return no('what is on the inverter is still the best plan');
  if (w < HELM_SAFE.minWorthP) return no('a change would ' + (w > 0.05 ? 'save only ' + w + 'p' : 'save nothing') + ', so it is left alone');
  if (o.refused) return no('a better plan is worth ' + w + 'p, but it breaks a limit: ' + o.refused);
  if (o.axle) return no('waiting for the Axle event to finish');
  if (o.busy) return no('not changed while the cheap hours are on or about to start');
  if (o.waiting) return no('waiting to see the last change on the inverter');
  if (o.changes >= SCHED_MAX_DAY) return no('already changed ' + o.changes + ' times today');
  return { send: true, why: 'saves about ' + w + 'p over the next 24 hours' };
}
/** Pure: the schedule as the gateway takes it: "<time in ms> none", or the time and for each slot: %, 0.1 A, start h, m, end h, m. */
function schedWire_(slots, ms) { return Math.round(ms) + ' ' + (slots.length ? slots.map(function (x) { return [x.soc, x.a * 10, Math.floor(x.s / 60), x.s % 60, Math.floor(x.e / 60), x.e % 60].join(' '); }).join(' ') : 'none'); }
/** A schedule in plain words, in home time. */
function schedSay_(slots, offS, nowMs) {
  if (!slots) return 'not read yet'; if (!slots.length) return 'no charging from the grid';
  var hm = function (m) { var now = nowMs / 1000, d = ((m * 60 - (now + offS)) % 86400 + 86400) % 86400, ms = (now + d) * 1000, h = Math.round(ms / 1800e3) * 1800e3; return Utilities.formatDate(new Date(Math.abs(ms - h) <= 180e3 ? h : ms), CONFIG.tz, 'HH:mm'); };
  return slots.slice().sort(function (a, b) { return a.s - b.s; }).map(function (x) { return x.a <= 1 ? 'keep the battery ' + hm(x.s) + ' to ' + hm(x.e) : 'charge ' + hm(x.s) + ' to ' + hm(x.e) + ', up to ' + x.soc + '%, at ' + (Math.round(x.a * (typeof BATTERY_V !== 'undefined' ? BATTERY_V : 51.2) / 100) / 10) + ' kW'; }).join('; ');
}
/** What the inverter says it has, from its settings (read every 10 minutes): { slots: null if not known, sells, offS, at, mode }. */
function schedOnInverter_(props, nowMs) {
  var st = parseJson_(props.getProperty('LOCAL_SETTINGS'), null), s = st && st.s ? st.s : null, at = st ? msOf_(st.time) : 0, ok = !!s && nowMs - at < 45 * 60e3;
  var home = (Number(Utilities.formatDate(new Date(nowMs), CONFIG.tz, 'H')) * 60 + Number(Utilities.formatDate(new Date(nowMs), CONFIG.tz, 'm')) - Math.floor(nowMs / 60e3) % 1440) * 60;
  if (home > 43200) home -= 86400; if (home < -43200) home += 86400;
  return { slots: ok && s.sched ? s.sched.charge : null, sells: s && s.sched ? s.sched.sells : 0, offS: ok && s.clockOffS !== null && s.clockOffS !== undefined ? s.clockOffS : home, at: at, bits: s ? s.modeBits : null };
}
function helmOn_(props) { return ((parseJson_(props.getProperty('CTL_GW'), null) || {}).state) === 'on'; }

/** With every plan: review the schedule, and change it only when that is worth it. issues: what helmCheckCommands_ found. Never throws. */
function schedReview_(nowMs, rows, wins, L, p, socKwh) {
  try {
    var props = PropertiesService.getScriptProperties(), on = helmOn_(props), inv = schedOnInverter_(props, nowMs), V = typeof BATTERY_V !== 'undefined' ? BATTERY_V : 51.2, ds = localDate_(nowMs), S = parseJson_(props.getProperty('SCHED'), null) || {};
    var want = schedWant_(wins, rows, { offS: inv.offS, V: V, kwhAt: function (q) { return battKwhAtPct_(p, q); }, socKwh: socKwh, eta: p.etaCharge, lowPower: L.lowPower, roomKw: function (from, to) {
      var k = helmPeak_({ from: from, to: to }, L, 0); return Math.max(0.5, Math.min(7.5, L.importMaxKw ? L.importMaxKw - k.inv : 7.5, L.supplyMaxKw ? L.supplyMaxKw - k.tot : 7.5)); } });
    var cur = on ? inv.slots : (S.practice || []), ch = S.changes && S.changes.date === ds ? S.changes : { date: ds, n: 0 }, top = 0; rows.slice(0, 48).forEach(function (r) { if (r.imp > top) top = r.imp; });
    var cheapSoon = rows.slice(0, 2).some(function (r) { return r.t < nowMs + 600e3 && r.imp <= top * SCHED_CHEAP; }), busy = cheapSoon || !!(cur && (schedAt_(cur, nowMs, inv.offS) || schedAt_(cur, nowMs + 600e3, inv.offS)));
    var bad = helmCheckCommands_(want.map(function (x) { return { kind: x.a <= 1 ? 'hold' : 'charge', from: x.from, to: x.to, kw: x.kw, amps: x.a, socToPct: x.soc }; }), L).filter(function (x) { return x.level === 'refuse'; })[0];
    var worth = cur ? schedWorthP_(cur, want, rows, socKwh, p, inv.offS, V) : null, ax = !!(axleActiveAt_(nowMs) || axleActiveAt_(nowMs + 600e3));
    var d = schedDecide_({ cur: cur, want: want, worthP: worth, busy: busy, axle: ax, changes: ch.n, refused: bad ? bad.what : null, waiting: on && S.sentAt && inv.at < S.sentAt && nowMs - S.sentAt < 30 * 60e3 });
    if (on) schedWatch_(props, S, inv, cur, rows, nowMs, socKwh, p);
    if (d.send) {
      ch.n++; var was = schedSay_(cur, inv.offS, nowMs), now = schedSay_(want, inv.offS, nowMs), sh = sheet_('Schedule'); if (sh.getLastRow() < 1) sh.appendRow(SCHED_HEAD);
      sh.appendRow([new Date(nowMs), was, now, Math.round(worth * 10) / 10, on ? 'sent' : 'practice']);
      if (on) { S.sentAt = nowMs; S.sent = want; S.odd = null; props.setProperty('SCHED_OUT', JSON.stringify({ at: nowMs, slots: want })); log_('INFO', 'Inverter schedule: ' + was + ' -> ' + now + ' (' + d.why + ')'); } else S.practice = want;
    }
    S.at = nowMs; S.want = want; S.why = on ? d.why : d.why.replace('what is on the inverter', 'its last choice'); S.worthP = worth === null ? null : Math.round(worth * 10) / 10; S.changes = ch; S.lastAt = d.send ? nowMs : S.lastAt || null; if (on) S.practice = null;
    props.setProperty('SCHED', JSON.stringify(S));
  } catch (e) { try { log_('WARN', 'Schedule review: ' + String(e.message).slice(0, 140)); } catch (e2) { /* nothing more */ } }
}
/** While Helm sets the schedule: say so once if something else has changed it, or if a night's charge didn't reach its level. */
function schedWatch_(props, S, inv, cur, rows, nowMs, socKwh, p) {
  if (!cur) return;
  if (S.sent && inv.at > (S.sentAt || 0) + 180e3 && !schedSame_(cur, S.sent)) {
    alert_('The inverter\'s schedule was changed by something else', 'It now says: ' + schedSay_(cur, inv.offS, nowMs) + '. Helm had set: ' + schedSay_(S.sent, inv.offS, nowMs) + '. If that wasn\'t you, look at the Solis app: it should be on Manual Schedule with no time slots. Helm will change it back only if that is worth it.'); S.sent = cur;
  }
  cur.forEach(function (x) {
    if (x.a <= 1) return; var end = schedMin_(nowMs, inv.offS, false), since = (end - x.e + 1440) % 1440, day = localDate_(nowMs) + ' ' + x.e, pct = battPctAtKwh_(p, socKwh);
    if (since < 12 && S.night !== day && (S.sentAt || 0) < nowMs - schedLen_(x) * 60e3) { S.night = day; if (pct < x.soc - 10) alert_('The battery didn\'t fill in the cheap hours', 'It is at ' + Math.round(pct) + '% and should be near ' + x.soc + '%. The inverter\'s schedule: ' + schedSay_(cur, inv.offS, nowMs) + '. Look at the Solis app for a fault or another mode.'); }
  });
}
/** Pure: the gateway's one-line report -> { state: on|off|test, note }. "open" and "locked" come from its script before 31 Dec 2026. */
function ctlReport_(cs) {
  var s = String(cs || '').replace(/[^A-Za-z0-9 .,:%-]/g, '').slice(0, 150), m = /^(on|off|test) ?(.*)$/.exec(s), old = m ? null : /^(open|locked) [a-z]+ \d+ ?(.*)$/.exec(s);
  return m ? { state: m[1], note: m[2] } : old ? { state: old[1] === 'open' ? 'test' : 'off', note: old[2] } : null;
}
/** With every live reading (Local.gs): takes the gateway's report, and returns a new schedule to hand it, or null. */
function ctlTick_(props, nowMs, b) {
  var gw = parseJson_(props.getProperty('CTL_GW'), null), rep = ctlReport_(b && b.cs), out = parseJson_(props.getProperty('SCHED_OUT'), null);
  if (rep) { if (!gw || gw.note !== rep.note) ctlNote_(props, rep, nowMs, gw); props.setProperty('CTL_GW', JSON.stringify({ at: nowMs, state: rep.state, note: rep.note })); }
  if (b && b.cv && props.getProperty('CTL_CV') !== String(Number(b.cv))) {
    if (Number(b.cv) >= 2 && !(Number(props.getProperty('CTL_CV') || 0) >= 2)) { props.setProperty('CTL_NOTES', '[]'); ['CTL_TESTED', 'CTL_STATE', 'HELM_CONTROL'].forEach(function (k) { props.deleteProperty(k); }); }   // what was kept for the old repeated orders
    props.setProperty('CTL_CV', String(Number(b.cv)));
  }
  return rep && rep.state === 'on' && out && nowMs - out.at < 60e3 ? schedWire_(out.slots, out.at) : null;
}
/** Something new from the gateway: logged, a problem also alerts Billy, and a finished test is remembered. */
function ctlNote_(props, rep, nowMs, was) {
  if (!rep.note) return; var bad = /^PROBLEM|^Schedule not changed/.test(rep.note);
  log_(bad ? 'WARN' : 'INFO', 'Inverter schedule: ' + rep.note);
  props.setProperty('CTL_NOTES', JSON.stringify((parseJson_(props.getProperty('CTL_NOTES'), []) || []).concat([[nowMs, rep.note]]).slice(-14)));
  if (/^SCHEDULE TEST PASSED/.test(rep.note)) props.setProperty('SCHED_TESTED', String(nowMs));
  if (bad) { if (was && was.state === 'test') props.deleteProperty('SCHED_TESTED'); try { alert_('The inverter\'s schedule', rep.note + '. ' + (rep.state === 'on' ? 'The inverter carries on with what it has: ' + schedOnSay_(props, nowMs) + '. You can change that in the Solis app.' : 'Helm is not setting the schedule.')); } catch (e) { /* logged already */ } }
}
/** What the inverter will do by itself, for the alerts when Dad's side is down. '' while Helm isn't setting the schedule. */
function schedOnSay_(props, nowMs) { var v = parseJson_(props.getProperty('LOCAL_SETTINGS'), null), c = v && v.s && v.s.sched ? v.s.sched.charge : null; return schedSay_(c, schedOnInverter_(props, nowMs).offS, nowMs); }
function schedDownSay_(props, nowMs) { return helmOn_(props) ? ' The inverter carries on with its schedule: ' + schedOnSay_(props, nowMs) + '. If you want something else, set it in the Solis app.' : ''; }

var CTL_ASKS_ = { stest: 'Test the schedule', on: 'Let Helm set the schedule', leave: 'Stop Helm changing it', clear: 'Clear the schedule', selfuse: 'Set to self-use', back: 'Put the mode back' };
/** Pure: why a request can't be made now, or ''. o: {what, state: on|off|test, cv: which requests the gateway knows, ageS: seconds since its last reading, soc, axle: event on or within the hour, steered, mode: {selfUse, gridCharge}, tested} */
function ctlAskNo_(o) {
  if (!CTL_ASKS_[o.what]) return 'Not something it can be asked';
  if (o.ageS === null || o.ageS > 60) return 'The gateway isn\'t answering at the moment';
  if (!(o.cv >= 2)) return 'The gateway hasn\'t got this update yet. It looks at 01:05, 07:05, 13:05 and 19:05';
  if (o.what === 'clear') return '';
  if (o.state === 'test') return 'The test is running';
  if (o.what === 'leave') return o.state === 'on' ? '' : 'Helm isn\'t changing it';
  if (o.state === 'on') return 'Helm is setting the schedule';
  if (o.what === 'on' && !o.tested) return 'The schedule test has to pass first';
  if (o.what === 'stest' && o.axle) return 'There is an Axle event on, or within the hour';
  if (o.what === 'stest' && (o.soc === null || o.soc < 20 || o.soc > 95)) return 'The test needs the battery between 20% and 95%';
  return '';
}
function ctlFacts_(now) {
  var p = PropertiesService.getScriptProperties(), lr = parseJson_(p.getProperty('LOCAL_READING'), null), gw = parseJson_(p.getProperty('CTL_GW'), null), ax = false;
  try { ax = axleEventsFull_().some(function (e) { return !e.optedOut && e.end > now && e.start < now + 3600e3; }); } catch (e) { ax = false; }
  return { state: gw ? gw.state : 'off', cv: Number(p.getProperty('CTL_CV') || 0), ageS: lr ? (now - msOf_(lr.time)) / 1000 : null, soc: lr && lr.m ? lr.m.socPct : null, axle: ax, tested: Number(p.getProperty('SCHED_TESTED') || 0) };
}
/** Billy only: ask the gateway for one of the six. It goes with the reply to its next live reading (every 10 seconds) and lapses after a minute. */
function ctlAsk(what) {
  requireOwner_(); if (!onServer_()) throw new Error('Only from Dad\'s server'); what = String(what);
  var now = new Date().getTime(), no = ctlAskNo_(Object.assign(ctlFacts_(now), { what: what })); if (no) throw new Error(no);
  var p = PropertiesService.getScriptProperties(); p.setProperty('CTL_ASK', JSON.stringify({ at: now, what: what })); if (what === 'stest') p.setProperty('CTL_NOTES', '[]');
  log_('INFO', 'Inverter schedule: Billy asked for "' + CTL_ASKS_[what] + '"'); return getControl('');
}
/** Pure: the request as the gateway takes it, "<time in ms> <word>", while it is under a minute old. */
function ctlAskWire_(ask, now) { return ask && CTL_ASKS_[ask.what] && now - ask.at < 60e3 ? Math.round(ask.at) + ' ' + ask.what : null; }
/** For the Helm page: what the inverter is set to, what Helm would set and why, what can be asked for now, and what has happened. */
function getControl(key) {
  if (key !== '') requireView_(key);
  var now = new Date().getTime(), p = PropertiesService.getScriptProperties(), f = ctlFacts_(now), inv = schedOnInverter_(p, now), b = inv.bits, ask = parseJson_(p.getProperty('CTL_ASK'), null), lr = parseJson_(p.getProperty('LOCAL_READING'), null), S = parseJson_(p.getProperty('SCHED'), null) || {}, st = parseJson_(p.getProperty('LOCAL_SETTINGS'), null), notes = parseJson_(p.getProperty('CTL_NOTES'), []) || [];
  var no = {}; Object.keys(CTL_ASKS_).forEach(function (k) { no[k] = ctlAskNo_(Object.assign({}, f, { what: k })); });
  var log = []; try { log = lastRows_('Schedule', 5, now - 7 * 86400e3).filter(function (r) { return r[0] && r[0] !== 'time'; }).slice(-6).reverse().map(function (r) { return { at: msOf_(r[0]), now: String(r[2]), worthP: Number(r[3]), sent: r[4] === 'sent' }; }); } catch (e) { log = []; }
  return { owner: isOwner_(), state: f.state, tested: f.tested || null, no: no, soc: f.soc, battKw: lr && lr.m ? lr.m.battKw : null,
    mode: b ? { selfUse: b.selfUse && !b.timed && !b.feedInFirst && !b.offGrid, words: (b.offGrid ? 'off-grid' : b.feedInFirst ? 'selling first' : b.selfUse ? 'self-use' : 'no mode') + (b.timed ? ' with the older timed slots' : ''), gridCharge: b.gridCharge, at: inv.at } : null,
    steered: st && st.raw ? Number(st.raw[43132] || 0) !== 0 || Number(st.raw[43135] || 0) !== 0 : null,   // Solis AI's (or Axle's) remote command is on the inverter
    onInv: inv.slots ? schedSay_(inv.slots, inv.offS, now) : null, sells: inv.sells, want: S.want ? schedSay_(S.want, inv.offS, now) : null, why: S.why || null, reviewed: S.at || null, log: log,
    waiting: !!ask && now - ask.at < 60e3 && !notes.some(function (x) { return x[0] > ask.at; }), notes: notes };
}
