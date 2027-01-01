/**
 * Deals.gs - Dad's electricity deals from the day he switches (24 Dec 2026, Billy: "Helm should adapt to any tariff... we are going to be switching
 * multiple times over the next 10 years"). Read only: it stores what Billy says Dad has signed up to; it never switches anything.
 *
 * Until now the import price could only be one cheap window and one day rate, and the export price could only be Agile Outgoing. Here a deal is 48 prices, one
 * for each half hour of the day, so any number of rates and any windows work. Import and export are kept apart, each with its own start day, because
 * they rarely change on the same day: export often starts weeks later, and earns nothing until it does.
 *
 * DEAL_SWITCHES (a property): {imp: [...], exp: [...]}, oldest first.
 *   imp: {from, name, sid, code, p48, standing, term, variable, exitFeeP, then}
 *        then (30 Dec 2026, Billy: "it won't switch straight away, it's got a variable period then it switches"): the deal he signed for, while he waits on this one.
 *        EDF starts everyone on Standard Variable, one price all day, until it can read the meter. Nobody knows the day in advance, so nothing cheap is assumed until
 *        Billy says it has started (Settings, Dad's tariffs: dealPick). The comparison judges the deal he signed for, not the wait.
 *   exp: {from, name, sid, kind: 'slots' | 'agile' | 'none', p48, pays: 'all' | 'solar', term}   pays: may battery power bought from the grid be sold?
 * Everything asks the same few functions: importRate_, tariffAt_, standingAt_ (Config.gs), priceMap_, typicalExport_ (Octopus.gs), plannerOverrides_.
 * Before the first switch they all behave as they always have.
 */
var DEALS_CACHE_ = null;
function deals_() {
  var now = new Date().getTime(); if (DEALS_CACHE_ && now - DEALS_CACHE_.at < 60000) return DEALS_CACHE_.v;
  var v = null; try { v = parseJson_(prop_('DEAL_SWITCHES', ''), null); } catch (e) { v = null; }
  v = dealsClean_(v); DEALS_CACHE_ = { at: now, v: v }; return v;
}
function deal48_(a) { return !!a && a.length === 48 && a.every(function (x) { return typeof x === 'number' && isFinite(x); }); }
/** Pure: only entries that can be used, oldest first. */
function dealsClean_(v) {
  var day = /^\d{4}-\d{2}-\d{2}$/, by = function (a, b) { return a.from < b.from ? -1 : 1; };
  return { imp: ((v && v.imp) || []).filter(function (e) { return e && day.test(e.from) && deal48_(e.p48); }).sort(by),
           exp: ((v && v.exp) || []).filter(function (e) { return e && day.test(e.from) && (e.kind === 'agile' || e.kind === 'none' || (e.kind === 'slots' && deal48_(e.p48))); }).sort(by) };
}
/** Pure: the entry in force on a day, or null before the first. */
function dealOn_(list, dateStr) { var o = null; (list || []).forEach(function (e) { if (e.from <= dateStr) o = e; }); return o; }

/** Pure: prices with VAT put back where they were saved without it (off household electricity until vatFrom; nothing changes for one saved after that day). */
function dealVat_(e, dateStr, vatFrom) { return vatFrom && dateStr >= vatFrom && (e.saved || e.from) < vatFrom ? 1.05 : 1; }

/** Pure: an import deal in the shape the rest of the app knows: {from, name, night (its lowest price), day (its highest), nightFrom, nightTo (its longest cheapest stretch), p48}. */
function dealTariff_(e, dateStr, vatFrom) {
  var k = dealVat_(e, dateStr, vatFrom), p = e.p48.map(function (v) { return Math.round(v * k * 1000) / 1000; }), lo = Math.min.apply(null, p), hi = Math.max.apply(null, p), best = null, i, n;
  var ch = function (j) { return p[(j + 48) % 48] < lo + 0.05; };
  if (hi - lo >= 0.05) for (i = 0; i < 48; i++) if (ch(i) && !ch(i - 1)) { n = 0; while (n < 48 && ch(i + n)) n++; if (!best || n > best.n) best = { i: i, n: n }; }
  return { from: e.from, name: e.name, code: e.code || '', sid: e.sid || '', night: lo, day: hi, nightFrom: best ? best.i / 2 : 0, nightTo: best ? ((best.i + best.n) % 48) / 2 : 0, p48: p, term: e.term || 0, variable: !!e.variable, fromDeal: true, waitingFor: e.then ? e.then.name : '' };
}
/** Pure: the deal itself, for judging it over a year: the one he is waiting for, if he is waiting. */
function dealMain_(e) { return e && e.then ? Object.assign({}, e.then, { from: e.from }) : e; }
/** Pure: when a fixed deal ends (ms), 0 for one that doesn't. Counted from its first day, not from a later price change. */
function dealEndMs_(e) { if (!e || !e.term || e.variable) return 0; var d = String(e.first || e.from).split('-').map(Number); return Date.UTC(d[0], d[1] - 1 + e.term, d[2]); }
/** Pure: the number of different prices in a day. */
function dealBands_(p48) { var s = {}; (p48 || []).forEach(function (v) { s[Math.round(v * 20)] = 1; }); return Object.keys(s).length; }

/** The import deal Dad has switched to, on a day, as a tariff (null: none yet, the Octopus account and Config stand). */
function dealImport_(dateStr) { var e = dealOn_(deals_().imp, dateStr); return e ? dealTariff_(e, dateStr, CONFIG.vatBackFrom) : null; }
function dealStanding_(dateStr) { var e = dealOn_(deals_().imp, dateStr); return e && typeof e.standing === 'number' ? Math.round(e.standing * dealVat_(e, dateStr, CONFIG.vatBackFrom) * 1000) / 1000 : null; }
/** The export deal in force on a day, or null for Agile Outgoing as before. */
function dealExport_(dateStr) { var e = dealOn_(deals_().exp, dateStr); return e && e.kind !== 'agile' ? e : null; }
/** Pure: what an export deal pays in a half hour (0 to 47). */
function dealExP_(e, slot) { return e.kind === 'none' ? 0 : e.p48[((slot % 48) + 48) % 48]; }
/** May battery power be sold? The export deal's own rule from the day it starts, else the setting. */
function dealBrownOk_(dateStr, was) { var e = dealOn_(deals_().exp, dateStr); return e ? e.kind !== 'none' && (e.pays || 'solar') === 'all' : was; }

/** Puts a switched export deal's prices into the price map (one entry a half hour, from its first day to three days ahead). Days on it are marked in m._deal so typicalExport_ leaves them out. */
function dealPrices_(m, now) {
  var L = deals_().exp, mark = {}; if (!L.length) return m;
  var end = now + 3 * 86400e3, d = L[0].from, guard = 0;
  while (guard++ < 4200) {
    var a = dayStartMs_(d); if (a > end) break; var z = nextDayStartMs_(a), e = dealExport_(d), odd = z - a !== 86400e3;
    if (e) for (var t = a, i = 0; t < z; t += 1800e3, i++) { m[t] = dealExP_(e, odd ? Math.round(hourOf_(new Date(t)) * 2) : i); mark[t] = 1; }
    d = localDate_(z + 3600e3);
  }
  Object.defineProperty(m, '_deal', { value: mark, enumerable: false, configurable: true }); return m;
}

/**
 * Pure: does this export deal pay for battery power that was bought from the grid (24 Dec 2026, Billy: "review if arbitrage is allowed for each supplier")? The one source:
 * the comparison, the Tariffs page and the switch form all ask here. Read from the suppliers' own terms that day; Ofgem lets a supplier refuse.
 * k: 'yes' it is paid (counted in the figures), 'no' don't count on it, 'ask' they don't say. Only 'yes' is ever counted. check: true when it is counted but the supplier hasn't confirmed it. url: where the rule is.
 */
function exportRule_(sid, name) {
  var n = String(name || '');
  if (/fuse/i.test(n)) return { k: 'yes', check: true, s: 'battery power counted, to confirm', why: 'Fuse\'s guides describe charging from the grid overnight and selling at peak, but its export page and terms don\'t say it pays for that.', url: 'https://www.fuseenergy.com/blog/seg-licensee' };   // Billy, 24 Dec 2026: "take that as a yes for now, we will confirm before switching"
  if (/^edf\b/i.test(n) || sid === 'edf') return { k: 'no', s: 'solar only', why: 'EDF takes homes with a battery, but its terms let it decide how much of the export to pay for when a battery is involved, and hold back or reclaim money. Count on solar only unless EDF agrees in writing.', url: 'https://www.edfenergy.com/sites/default/files/2025-10/R1458%20AW1%20V6.pdf' };
  if (/^e\.?on\b|^next\b/i.test(n) || sid === 'eonnext') return { k: 'no', s: 'solar only', why: 'E.ON says power taken from the grid and stored just to sell may be restricted, and its 13p export deal can\'t be joined to a tariff with cheap hours.', url: 'https://www.eonnext.com/electricity-and-gas/smart-export-guarantee' };
  if (sid === 'octopus' && /smart export guarantee|\bseg\b/i.test(n)) return { k: 'no', s: 'solar only', why: 'This is Octopus\'s basic scheme for solar. Its terms say it doesn\'t have to pay for battery power.', url: 'https://octopus.energy/policies/export-tariffs-terms-conditions/' };
  if (sid === 'octopus') return { k: 'yes', s: 'battery power paid too', why: 'Octopus pays for it, and tells battery owners to store when prices are low and sell when they are high. But its terms say it doesn\'t have to pay for battery power, so it could stop.', url: 'https://octopus.energy/policies/export-tariffs-terms-conditions/' };
  return { k: 'ask', s: 'solar only until they say', why: 'Not known. Ask before counting on it.', url: '' };
}

/** Pure: the wait before a deal starts: EDF's Go Electric for someone joining from another supplier begins on its Standard Variable. std: that tariff's {name, code, p48, standing}. */
function dealWithWait_(e, was, std) {
  if (!std || !/^edf\b.*(go ?electric|freephase)/i.test(e.name) || (was && was.sid === 'edf')) return e;
  var t = Object.assign({}, e); delete t.from;
  return { from: e.from, saved: e.saved, name: std.name, sid: 'edf', code: std.code, p48: std.p48, standing: std.standing, term: 0, variable: true, exitFeeP: 0, then: t };
}
/** EDF's Standard Variable for Dad's area: from the comparison, else CONFIG.edfStandard (read from EDF's price list on 30 Dec 2026). */
function edfStandard_(S, day) {
  var r = ((S && S.deals && S.deals.imp) || []).filter(function (x) { return x.sid === 'edf' && /standard variable$/i.test(x.name) && dealBands_(x.p48) === 1; })[0], c = CONFIG.edfStandard;
  return r ? { name: r.name, code: r.code, p48: day ? dealOnDay_(r, day) : r.p48, standing: r.standing } : { name: 'EDF Standard Variable', code: c.code, p48: tyFlat_(c.p), standing: c.standing };
}
/** Pure: the list with the awaited deal starting on a day. Null when nothing is being waited for. */
function dealStarts_(list, from, today) {
  var w = (list || []).filter(function (e) { return e.then; }).pop(); if (!w) return null;
  if (from < w.from) throw new Error('That is before EDF took over');
  var rest = list.filter(function (e) { return e.from !== from; }).map(function (e) { var o = Object.assign({}, e); delete o.then; return o; });
  return dealPut_(rest, Object.assign({}, w.then, { from: from, first: from, saved: w.then.saved || today }));
}
/** Once a day: a week on the waiting tariff is longer than EDF says it takes, so Billy is told once. */
function dealWaitCheck_(now) {
  var e = dealOn_(deals_().imp, localDate_(now)); if (!e || !e.then) return null;
  var days = Math.round((now - dayStartMs_(e.from)) / 86400e3), p = PropertiesService.getScriptProperties();
  if (days >= 7 && p.getProperty('DEAL_WAIT_SAID') !== e.from) { p.setProperty('DEAL_WAIT_SAID', e.from); alert_('Still on the full price after a week', e.then.name + ' hasn\'t been marked as started. EDF says to get in touch if it isn\'t on within 7 days. If it has started, pick it in Settings, under Dad\'s tariffs.'); }
  return days;
}

/** Pure: a listed deal's prices on a day: today's, or those of the latest change already published for on or before it (Tariffs.gs, tariffNext_). */
function dealOnDay_(r, day) { var p = r.p48 || r.slotI; (r.next || []).forEach(function (x) { if (x.from <= day && deal48_(x.p48)) p = x.p48; }); return p; }
/** Pure: the list with every variable deal that starts later put at the price for its first day. Null when nothing needs changing. */
function dealsAhead_(list, rows, today) {
  var hit = false, out = (list || []).map(function (e) {
    if (e.from <= today || !e.variable || !e.code) return e; var r = (rows || []).filter(function (x) { return x.code === e.code; })[0], p = r ? dealOnDay_(r, e.from) : null;
    if (!deal48_(p) || !p.some(function (v, i) { return Math.abs(v - e.p48[i]) > 0.05; })) return e;
    hit = true; return Object.assign({}, e, { p48: p.map(function (v) { return Math.round(v * 1000) / 1000; }), saved: today });
  });
  return hit ? out : null;
}
/** Pure: add or replace one deal in the list. Same start day: replaced. */
function dealPut_(list, e) { return (list || []).filter(function (x) { return x.from !== e.from; }).concat([e]).sort(function (a, b) { return a.from < b.from ? -1 : 1; }); }

/** Pure: today's listed price against the one saved, for the deal in force (a variable deal moving, or VAT). Returns the new entry, or null. A changed price starts on the day it is seen. */
function dealMoved_(e, listed, today, vatFrom) {
  if (!e || !listed || !e.code || listed.code !== e.code || !deal48_(listed.slotI) || e.from >= today) return null;
  var k = dealVat_(e, today, vatFrom), far = listed.slotI.some(function (v, i) { return Math.abs(v - e.p48[i] * k) > 0.05; }), st = typeof listed.standingP === 'number' && Math.abs(listed.standingP - e.standing * k) > 0.11 && (far || !e.letter);   // letter: the standing charge is from the supplier's own letter to Dad, so a list alone can't change it, only a new price
  if (!far && !st) return null;
  return Object.assign({}, e, { letter: st ? undefined : e.letter, from: today, saved: today, first: e.first || e.from, p48: listed.slotI.map(function (v) { return Math.round(v * 1000) / 1000; }), standing: st ? listed.standingP : Math.round(e.standing * k * 1000) / 1000 });
}
function dealsSave_(v) { PropertiesService.getScriptProperties().setProperty('DEAL_SWITCHES', JSON.stringify(v)); DEALS_CACHE_ = null; }
/** After each price scan: a deal Dad is on whose listed price has moved gets a new entry from today, and Billy is told. Fixed deals only move for VAT, which is already allowed for. */
function dealsFollow_(rows, now) {
  try {
    var v = deals_(), today = localDate_(now), ah = dealsAhead_(v.imp, rows, today); if (ah) { dealsSave_({ imp: ah, exp: v.exp }); v = deals_(); log_('INFO', 'A deal that starts later now has the price for its first day.'); }
    var e = dealOn_(v.imp, today); if (!e || (e.term && !e.variable)) return;
    var n = dealMoved_(e, (rows || []).filter(function (r) { return r.code && r.code === e.code; })[0], today, CONFIG.vatBackFrom); if (!n) return;
    dealsSave_({ imp: dealPut_(v.imp, n), exp: v.exp }); var a = dealTariff_(e, today, CONFIG.vatBackFrom), b = dealTariff_(n, today, CONFIG.vatBackFrom);
    alert_('Electricity prices have changed', n.name + ': cheapest rate ' + a.night + 'p to ' + b.night + 'p, dearest ' + a.day + 'p to ' + b.day + 'p, standing charge ' + n.standing + 'p a day. Helm is using the new prices.');
  } catch (e2) { log_('WARN', 'Deal prices: ' + String(e2.message).slice(0, 140)); }
}

/**
 * Billy says Dad has switched (or will). o: {imp: {name, from}, exp: {name, from, battery: 'yes'|'no'}}; either may be left out. The prices come from the last
 * comparison, never from the phone. A date up to 60 days back or 120 ahead.
 */
function dealSwitch(o) {
  requireOwner_();
  var S = tariffRead_(), v = deals_(), now = new Date().getTime(), today = localDate_(now), out = { imp: v.imp.slice(), exp: v.exp.slice() };
  if (!S || !S.deals) throw new Error('The comparison hasn\'t run with these prices yet. Try again in an hour.');
  var when = function (d) { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d)) || isNaN(Date.parse(d))) throw new Error('Pick the day it starts'); if (d < localDate_(now - 60 * 86400e3) || d > localDate_(now + 120 * 86400e3)) throw new Error('That day is too far away'); return String(d); };
  if (o && o.imp) {
    var r = S.deals.imp.filter(function (x) { return x.name === o.imp.name; })[0]; if (!r || !deal48_(r.p48)) throw new Error('That deal\'s prices aren\'t in the comparison');
    var from0 = when(o.imp.from); out.imp = dealPut_(out.imp, dealWithWait_({ from: from0, saved: today, name: r.name, sid: r.sid, code: r.code, p48: dealOnDay_(r, from0), standing: r.standing, term: r.term, variable: r.variable, exitFeeP: r.exitFeeP }, dealOn_(out.imp, localDate_(dayStartMs_(from0) - 3600e3)), edfStandard_(S, from0)));
  }
  if (o && o.exp) {
    var none = o.exp.name === 'none', x = none ? { name: 'No export deal', sid: '', kind: 'none' } : S.deals.exp.filter(function (q) { return q.name === o.exp.name; })[0]; if (!x) throw new Error('That export deal\'s prices aren\'t in the comparison');
    out.exp = dealPut_(out.exp, { from: when(o.exp.from), saved: today, name: x.name, sid: x.sid, kind: x.kind, p48: x.p48 || null, pays: o.exp.battery === 'yes' ? 'all' : 'solar', term: x.term || 0 });
  }
  dealsSave_(dealsClean_(out)); PropertiesService.getScriptProperties().deleteProperty('TARIFF_SIG');   // the comparison runs again, now against the new deal
  log_('INFO', 'Deal change saved: ' + JSON.stringify(o).slice(0, 200)); return dealsView_(now);
}
/**
 * 31 Dec 2026 (Billy: "can we just have a drop down in the settings for export and import tariff so Helm knows exactly what tariff we are on"): what can be picked in
 * Settings, the one in force first. EDF's one price and the cheap deal it leads to are both listed while he waits, so moving from one to the other is a pick like any other.
 */
function dealChoices_(v, S, today, nowT, std) {
  var on = dealOn_(v.imp, today), w = v.imp.filter(function (e) { return e.then; }).pop(), seen = {}, out = { imp: [], exp: [] };
  var add = function (t, x) { if (!t || seen[t.name]) return; seen[t.name] = 1; var many = dealBands_(t.p48) > 2; out.imp.push(Object.assign({ name: t.name, lo: t.night, hi: t.day, from: t.nightFrom, to: t.nightTo, many: many }, x)); };
  var T = function (e) { return dealTariff_(Object.assign({ from: today }, e), today, CONFIG.vatBackFrom); };
  add(on ? T(on) : nowT, { now: true }); v.imp.forEach(function (e) { if (e !== on) add(T(e), { mine: true }); }); if (w) add(T(w.then), { mine: true });
  if ((on && on.sid === 'edf') || (w && w.sid === 'edf')) add(T(Object.assign({ sid: 'edf' }, std)), { mine: true });
  ((S && S.deals && S.deals.imp) || []).filter(function (r) { return deal48_(r.p48); }).sort(function (a, b) { return a.name < b.name ? -1 : 1; }).forEach(function (r) { add(T(r), {}); });
  var ex = dealOn_(v.exp, today), es = {}, addE = function (o) { if (es[o.name]) return; es[o.name] = 1; out.exp.push(o); }, flat = function (p) { return deal48_(p) && dealBands_(p) === 1 ? p[0] : null; };
  addE(ex ? { name: ex.kind === 'none' ? 'none' : ex.name, p: flat(ex.p48), now: true, pays: ex.pays || '' } : { name: 'Agile Outgoing', now: true, pays: 'all' });
  addE({ name: 'none' }); ((S && S.deals && S.deals.exp) || []).forEach(function (q) { if (!ex && /agile outgoing/i.test(q.name)) return; var R = exportRule_(q.sid, q.name); addE({ name: q.name, p: flat(q.p48), pays: R.k === 'yes' && !R.check ? 'all' : '', ask: R.k !== 'yes' || !!R.check }); });
  return out;
}
/** For Settings: the choices, and what has been entered. */
function getDeals() { requireOwner_(); var now = new Date().getTime(), today = localDate_(now), S = tariffRead_(); return Object.assign(dealsView_(now), { choices: dealChoices_(deals_(), S, today, tariffAt_(today), edfStandard_(S)), today: today }); }
/**
 * Billy picks the tariff Dad is on, from a day. which: 'imp' or 'exp'. Anything entered for a day after that and up to today is taken out, so the pick stands; one for a later
 * day stays. The deal he signed for keeps the price he signed at. o: { which, name, from, battery: 'yes'|'no' (export) }.
 */
function dealPick(o) {
  requireOwner_(); o = o || {}; var now = new Date().getTime(), today = localDate_(now), v = deals_(), k = o.which, name = String(o.name || ''), from = String(o.from || today); if (k !== 'imp' && k !== 'exp') throw new Error('Which one?');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || isNaN(Date.parse(from))) throw new Error('Pick the day it starts'); if (from < localDate_(now - 60 * 86400e3) || from > localDate_(now + 120 * 86400e3)) throw new Error('That day is too far away');
  var w = v.imp.filter(function (e) { return e.then; }).pop(), old = v[k].filter(function (e) { return e.name === name; }).pop(), sign = v.imp.filter(function (e) { return e.sid === 'edf' && !/standard variable/i.test(e.name); }).pop(), L = null;
  if (k === 'imp') {
    if (w && w.then.name === name) L = dealStarts_(v.imp, from, today);                                                // the deal he was waiting for has started
    else if (/^edf standard variable$/i.test(name)) {                                                                  // back to, or on to, EDF's one price: still waiting for the deal he signed for, if there is one
      var s = Object.assign({ sid: 'edf', term: 0, variable: true, exitFeeP: 0 }, edfStandard_(tariffRead_(), from)), t = w ? w.then : sign ? Object.assign({}, sign) : null; if (t) delete t.from;
      L = dealPut_(v.imp.map(function (e) { var c = Object.assign({}, e); delete c.then; return c; }), Object.assign({}, s, { name: 'EDF Standard Variable', from: from, first: from, saved: today }, t ? { then: t } : {}));
    } else if (old) L = dealPut_(v.imp, Object.assign({}, old, { from: from, first: from }));
  }
  if (L) dealsSave_(dealsClean_({ imp: L, exp: v.exp }));
  else { var q = {}; q[k] = { name: name, from: from, battery: o.battery }; dealSwitch(q); }
  DEALS_CACHE_ = null; v = deals_(); v[k] = v[k].filter(function (e) { return e.from <= from || e.from > today; }); dealsSave_(dealsClean_(v)); PropertiesService.getScriptProperties().deleteProperty('TARIFF_SIG');
  log_('INFO', 'Tariff picked in Settings: ' + (k === 'imp' ? 'buying on ' : 'selling to ') + name + ' from ' + from); return getDeals();
}
/** Take back a deal entered by mistake. which: 'imp' or 'exp'. */
function dealUndo(which, from) {
  requireOwner_(); var v = deals_(), out = { imp: v.imp.slice(), exp: v.exp.slice() }; if (which !== 'imp' && which !== 'exp') throw new Error('Which deal?');
  out[which] = out[which].filter(function (e) { return e.from !== from; }); dealsSave_(out); PropertiesService.getScriptProperties().deleteProperty('TARIFF_SIG'); return dealsView_(new Date().getTime());
}
/** What the app shows: every deal entered, and the one in force now. */
function dealsView_(now) {
  var v = deals_(), today = localDate_(now), f = function (list) { var on = dealOn_(list, today); return list.map(function (e) { return { from: e.from, name: e.name, kind: e.kind || '', pays: e.pays || '', now: e === on, later: e.from > today }; }); }, w = v.imp.filter(function (e) { return e.then; }).pop(), wait = null;
  if (w) { var a = dealTariff_(w, today, CONFIG.vatBackFrom), b = dealTariff_(w.then, today, CONFIG.vatBackFrom); wait = { from: w.from, begun: w.from <= today, name: b.name, p: a.day, standing: w.standing, lowP: b.night, highP: b.day, winFrom: b.nightFrom, winTo: b.nightTo }; }
  return { imp: f(v.imp), exp: f(v.exp), wait: wait };
}
if (typeof module !== 'undefined') module.exports = { dealsClean_: dealsClean_, dealOn_: dealOn_, dealVat_: dealVat_, dealTariff_: dealTariff_, dealBands_: dealBands_, dealExP_: dealExP_, dealPut_: dealPut_, dealMoved_: dealMoved_, dealWithWait_: dealWithWait_, dealStarts_: dealStarts_, dealMain_: dealMain_ };
