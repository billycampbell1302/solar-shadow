/**
 * Control.gs - Helm's orders to the inverter, SWITCHED OFF (27 Dec 2026, Billy: "Yes" to building the sender, kept off until a supervised test).
 * It replaced the rehearsal of SolisCloud settings (3 Dec): Dad's inverter takes orders from a local box (Solis Remote Dispatch, read 27 Dec), which
 * needs no permission from Solis, follows within seconds and lapses by itself. Design and sources: project doc claude/helm-control-design.md.
 *
 * What happens every 10 seconds, with each live reading from campbell-gateway:
 *   1. ctlOrder_ turns Helm's slot for now into one order: stop (run the house), hold, save (run the house but don't discharge), charge, sell or cover.
 *   2. When it changes it is written to the CtlOrders tab: practice, to be checked against what Helm meant.
 *   3. It goes to the gateway ONLY if two locks are both open: HELM_CONTROL is 'on' here (no screen or button sets it), and the lock on the gateway
 *      itself, which can only be opened on Dad's home network, for 24 hours at most, and which the gateway reports with its reading.
 * Apart from Helm's orders, Billy can ask for four fixed things from the app (31 Dec 2026, "it should be done all by the app so we can test it works"): the test,
 * stop, plain self-use, and back to the mode before (ctlAsk). Only the word is sent; what each does is fixed on the gateway. Solis AI has to be off: it steers
 * from Solis's cloud, and there is no published way to switch it off from outside.
 * The gateway then checks everything again with its own limits, reads the order back, watches that the battery does as asked, and lets go and locks
 * itself on any problem (src/gateway/campbell-solar, "Orders to the inverter").
 */
var CTL_HEAD = ['time', 'order', 'watts', 'floor_pct', 'ceiling_pct', 'why', 'sent'], CTL_PLAN_MS = 40 * 60e3, CTL_MAX_ROWS = 3000;

/**
 * Pure: one order for this moment. o: { win: Helm's slot for now or null, netKw: house use less solar expected now, pvKw, lo: battery floor %,
 * axle: true near an Axle event, stale: why there is nothing to go on, or null }. Selling is given at the meter: what the battery was to give, less what
 * the house is expected to take, so extra house use comes from the battery and is never bought at the day rate because of the sale.
 */
function ctlOrder_(o) {
  var lo = Math.max(11, Math.min(50, Math.round(o.lo || 12))), out = function (kind, w, why, l, h) { return { kind: kind, w: w, lo: l || lo, hi: h || 100, why: why }; }, r100 = function (kw) { return Math.max(0, Math.floor(kw * 10 + 1e-6) * 100); };
  if (o.stale) return out('stop', 0, o.stale);
  if (o.axle) return out('stop', 0, 'Axle runs the battery');
  var w = o.win; if (!w) return out('stop', 0, 'run the house');
  if (w.kind === 'hold') return (o.pvKw || 0) > 0.05 ? out('save', 0, 'keep the battery, store spare sun') : out('hold', 0, 'keep the battery');
  if (w.kind === 'charge') {
    var c = r100(Math.min(w.kw || 0, 7.5)); if (!c) return out('hold', 0, 'charge slot with no power');
    return out('charge', c, 'charge slot', lo, Math.max(lo + 1, Math.min(100, Math.round(w.socToPct === null || w.socToPct === undefined ? 100 : w.socToPct))));
  }
  if (w.kind === 'export') {
    var s = r100(Math.min((w.kw || 0) - (o.netKw || 0), HELM_SAFE.exportMaxKw)); if (!s) return out('stop', 0, 'the house takes it all');
    return out('sell', s, 'sell slot', Math.max(lo, Math.min(99, Math.round(w.socToPct || lo))), 100);
  }
  return out('stop', 0, 'a slot of an unknown kind');
}
/** Pure: the order as the gateway takes it: "<time in ms> <kind> <watts> <floor> <ceiling>". */
function ctlWire_(x, nowMs) { return [Math.round(nowMs), x.kind, x.w, x.lo, x.hi].join(' '); }
/** Pure: the gateway's one-line report -> { state: open|locked, kind, w, note }. */
function ctlReport_(cs) {
  var s = String(cs || '').replace(/[^A-Za-z0-9 .,:%-]/g, '').slice(0, 140), m = /^(open|locked) ([a-z]+) (\d+) ?(.*)$/.exec(s);
  return m ? { state: m[1], kind: m[2], w: Number(m[3]), note: m[4] } : null;
}
/** Pure: is an order really to be sent? Both locks open and the gateway's report fresh. */
function ctlSends_(control, gw, nowMs) { return control === 'on' && !!gw && gw.state === 'open' && nowMs - gw.at < 60e3; }

/** With every live reading (Local.gs): takes the gateway's report, works out the order for now, notes a change, and returns what to send (null = nothing). */
function ctlTick_(props, nowMs, b) {
  var gw = parseJson_(props.getProperty('CTL_GW'), null), rep = ctlReport_(b && b.cs);
  if (rep) {
    if (!gw || gw.note !== rep.note) ctlNote_(props, rep, nowMs);
    gw = { at: nowMs, state: rep.state, kind: rep.kind, w: rep.w, note: rep.note }; props.setProperty('CTL_GW', JSON.stringify(gw));
  } else if (gw && (gw.state !== 'locked' || gw.kind !== 'none')) { gw = { at: nowMs, state: 'locked', kind: 'none', w: 0, note: gw.note }; props.setProperty('CTL_GW', JSON.stringify(gw)); }
  if (b && b.cv && props.getProperty('CTL_CV') !== String(Number(b.cv))) props.setProperty('CTL_CV', String(Number(b.cv)));
  var st = parseJson_(props.getProperty('CTL_STATE'), null);
  if (!st) { ['CTL_ACCESS', 'CTL_LAST', 'CTL_DAY', 'CTL_ON_INV'].forEach(function (k) { props.deleteProperty(k); }); st = {}; }   // the old rehearsal's notes
  if (!(nowMs - (st.axAt || 0) < 60e3)) { st.ax = !!(axleActiveAt_(nowMs) || axleActiveAt_(nowMs + 180e3) || axleActiveAt_(nowMs - 120e3)); st.axAt = nowMs; }   // from 3 minutes before an event to 2 after it
  var sent = parseJson_(props.getProperty('HELM_SENT'), null), net = parseJson_(props.getProperty('CTL_NET'), null), win = null;
  ((sent && sent.windows) || []).forEach(function (w) { if (w.from <= nowMs && w.to > nowMs) win = w; });
  var x = ctlOrder_({ win: win, netKw: net ? net.net : null, pvKw: net ? net.pv : null, lo: net ? net.lo : null, axle: st.ax, stale: !net || nowMs - net.at > CTL_PLAN_MS ? 'no plan in the last 40 minutes' : null });
  var send = ctlSends_(String(prop_('HELM_CONTROL', 'off')), gw, nowMs), key = [x.kind, x.w, x.lo, x.hi, send ? 1 : 0].join(' ');
  if (st.key !== key) {
    var sh = sheet_('CtlOrders'); if (sh.getLastRow() < 1) sh.appendRow(CTL_HEAD); if (sh.getLastRow() > CTL_MAX_ROWS) sh.deleteRows(2, 500);
    sh.appendRow([new Date(nowMs), x.kind, x.w, x.lo, x.hi, x.why, send ? 'sent' : 'practice']); st.key = key;
  }
  st.order = x; st.at = nowMs; props.setProperty('CTL_STATE', JSON.stringify(st));
  return send ? ctlWire_(x, nowMs) : null;
}
var CTL_ASKS_ = { test: 'Run the test', off: 'Stop', selfuse: 'Set to self-use', back: 'Put the mode back' };
/** Pure: why a request can't be made now, or ''. o: {what, on: Helm's control switched on, cv: the gateway knows these requests, ageS: seconds since its last reading, soc, axle: event on or within the hour, busy: a test or order is on} */
function ctlAskNo_(o) {
  if (!CTL_ASKS_[o.what]) return 'Not something it can be asked';
  if (o.ageS === null || o.ageS > 60) return 'The gateway isn\'t answering at the moment';
  if (o.what === 'off') return '';
  if (!o.cv) return 'The gateway hasn\'t got this update yet. It looks at 01:05, 07:05, 13:05 and 19:05';
  if (o.on) return 'Helm is in charge';
  if (o.busy) return 'A test or an order is already on';
  if (o.what === 'test' && o.axle) return 'There is an Axle event on, or within the hour';
  if (o.what === 'test' && (o.soc === null || o.soc < 20 || o.soc > 95)) return 'The test needs the battery between 20% and 95%';
  return '';
}
function ctlFacts_(what, now) {
  var p = PropertiesService.getScriptProperties(), lr = parseJson_(p.getProperty('LOCAL_READING'), null), gw = parseJson_(p.getProperty('CTL_GW'), null), ax = false;
  try { ax = axleEventsFull_().some(function (e) { return !e.optedOut && e.end > now && e.start < now + 3600e3; }); } catch (e) { ax = false; }
  return { what: what, on: String(prop_('HELM_CONTROL', 'off')) === 'on', cv: Number(p.getProperty('CTL_CV') || 0) >= 1, ageS: lr ? (now - msOf_(lr.time)) / 1000 : null, soc: lr && lr.m ? lr.m.socPct : null, axle: ax,
    busy: !!gw && now - gw.at < 60e3 && (gw.state === 'open' || gw.kind !== 'none') };
}
/** Billy only: ask the gateway for one of the four. It goes with the reply to its next live reading (every 10 seconds) and lapses after a minute. */
function ctlAsk(what) {
  requireOwner_(); if (!onServer_()) throw new Error('Only from Dad\'s server');
  var now = new Date().getTime(), no = ctlAskNo_(ctlFacts_(String(what), now)); if (no) throw new Error(no);
  var p = PropertiesService.getScriptProperties(); p.setProperty('CTL_ASK', JSON.stringify({ at: now, what: String(what) })); if (what === 'test') p.setProperty('CTL_NOTES', '[]');
  log_('INFO', 'Inverter control: Billy asked for "' + CTL_ASKS_[what] + '"'); return getControl('');
}
/** Pure: the request as the gateway takes it, "<time in ms> <word>", while it is under a minute old. */
function ctlAskWire_(ask, now) { return ask && CTL_ASKS_[ask.what] && now - ask.at < 60e3 ? Math.round(ask.at) + ' ' + ask.what : null; }
/** For the control panel on the Helm page: what the inverter is set to, what can be asked for now, and what has happened. */
function getControl(key) {
  if (key !== '') requireView_(key);
  var now = new Date().getTime(), p = PropertiesService.getScriptProperties(), st = parseJson_(p.getProperty('LOCAL_SETTINGS'), null), s = st && st.s ? st.s : null, b = s && s.modeBits, gw = parseJson_(p.getProperty('CTL_GW'), null), ask = parseJson_(p.getProperty('CTL_ASK'), null), f = ctlFacts_('test', now), lr = parseJson_(p.getProperty('LOCAL_READING'), null);
  var no = {}; Object.keys(CTL_ASKS_).forEach(function (k) { no[k] = ctlAskNo_(Object.assign({}, f, { what: k })); });
  return { owner: isOwner_(), mode: b ? { selfUse: b.selfUse && !b.timed && !b.feedInFirst && !b.offGrid, words: (b.offGrid ? 'off-grid' : b.feedInFirst ? 'selling first' : b.selfUse ? 'self-use' : 'no mode') + (b.timed ? ' with timed slots' : ''), gridCharge: b.gridCharge, at: msOf_(st.time) } : null,
    steered: st && st.raw ? Number(st.raw[43132] || 0) !== 0 || Number(st.raw[43135] || 0) !== 0 : null,   // Solis AI's (or Axle's) remote command is on the inverter
    busy: f.busy, soc: f.soc, battKw: lr && lr.m ? lr.m.battKw : null, gridKw: lr && lr.m ? lr.m.gridKw : null, order: f.busy && gw.kind !== 'none' ? ctlSay_(gw.kind, gw.w) : null, no: no, tested: Number(p.getProperty('CTL_TESTED') || 0) || null,
    waiting: !!ask && now - ask.at < 60e3 && !(parseJson_(p.getProperty('CTL_NOTES'), []) || []).some(function (x) { return x[0] > ask.at; }), notes: parseJson_(p.getProperty('CTL_NOTES'), []) || [] };
}
/** Something new from the gateway: logged, a problem also alerts Billy, and a finished test is remembered. */
function ctlNote_(props, rep, nowMs) {
  if (!rep.note) return; var bad = /^PROBLEM|Could not confirm/.test(rep.note);
  log_(bad ? 'WARN' : 'INFO', 'Inverter control: ' + rep.note);
  props.setProperty('CTL_NOTES', JSON.stringify((parseJson_(props.getProperty('CTL_NOTES'), []) || []).concat([[nowMs, rep.note]]).slice(-14)));
  if (/^TEST PASSED/.test(rep.note)) props.setProperty('CTL_TESTED', String(nowMs));
  if (bad) { props.deleteProperty('CTL_TESTED'); try { alert_('Inverter control stopped itself', rep.note + '. The inverter runs the house as normal. It has locked itself.'); } catch (e) { /* logged already */ } }
}

/** Pure: an order in plain words. */
function ctlSay_(kind, w) {
  var kw = (Math.round(w / 100) / 10) + ' kW';
  return kind === 'charge' ? 'Charge at ' + kw : kind === 'sell' ? 'Send out ' + kw + ' at the meter' : kind === 'hold' ? 'Hold the battery' : kind === 'save' ? 'Don\'t discharge, store spare sun' : kind === 'cover' ? 'Run the house, sell the sun' : 'Run the house';
}
/** The Helm page's section. */
function controlView_(nowMs) {
  var p = PropertiesService.getScriptProperties(), gw = parseJson_(p.getProperty('CTL_GW'), null), st = parseJson_(p.getProperty('CTL_STATE'), null), on = String(prop_('HELM_CONTROL', 'off')) === 'on', tested = Number(p.getProperty('CTL_TESTED') || 0);
  var hm = function (ms) { return Utilities.formatDate(new Date(ms), CONFIG.tz, 'HH:mm'); }, open = !!gw && gw.state === 'open' && nowMs - gw.at < 180e3, items = [];
  items.push({ state: open ? 'warn' : 'ok', head: open ? 'The gateway\'s lock is open' : 'Locked: nothing is sent', text: open ? (on ? 'Helm is steering the battery.' : 'The app is still switched off, so only the supervised test can run.') + (gw.kind !== 'none' ? ' On the inverter now: ' + ctlSay_(gw.kind, gw.w).toLowerCase() + '.' : '') : 'Two locks: one in the app and one on the gateway. For Helm\'s orders the second can only be opened at Dad\'s house and closes by itself.' });
  items.push({ state: tested ? 'ok' : 'wait', head: tested ? 'Supervised test passed' : 'Supervised test: not done yet', text: (tested ? Utilities.formatDate(new Date(tested), CONFIG.tz, 'd MMM HH:mm') + '.' : 'Hold, small charge, let the order lapse, small sale. It proves the inverter follows orders and lets go by itself.') + (gw && gw.note ? ' Last message: ' + gw.note + '.' : '') });
  if (st && st.order) items.push({ state: 'na', head: 'Order for now: ' + ctlSay_(st.order.kind, st.order.w).toLowerCase(), text: 'Why: ' + st.order.why + '.' });
  var rows = lastRows_('CtlOrders', 7, dayStartMs_(localDate_(nowMs))).filter(function (r) { return r[0] && r[0] !== 'time'; });
  if (rows.length) items.push({ state: rows.length > 40 ? 'warn' : 'ok', head: 'Today: ' + rows.length + ' order' + (rows.length === 1 ? '' : 's'), text: rows.slice(-8).map(function (r) { return hm(msOf_(r[0])) + ' ' + ctlSay_(String(r[1]), Number(r[2])).toLowerCase(); }).join('; ') + '.' });
  return { title: 'Orders to the inverter (' + (on && open ? 'live' : 'practice') + ')', intro: 'What Helm would tell the inverter, worked out every 10 seconds from its slots.' + (on && open ? '' : ' Practice only: Solis AI is still running the battery.'), items: items };
}
