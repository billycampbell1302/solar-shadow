/**
 * Why.gs - "What the battery is doing, and why" on Home (30 Dec 2026, Billy, after a look at Tesla's System Status and Sigenergy's AI Insight).
 * Two sides are kept apart: what it IS doing is seen on the inverter (with who is steering, from its own settings: whyWho_);
 * what Helm WOULD do, and the next change, come from Helm's own slots, with the reason read from the prices it planned on. Nothing is guessed.
 */
/** Pure: Helm's slot (or none = run the house) for a moment. */
function whySlot_(wins, ms) { var w = null; (wins || []).forEach(function (x) { if (x.from <= ms && x.to > ms) w = x; }); return w; }
/** Pure: a slot in plain words. kind: charge, hold, export or self. */
function whySay_(kind, sun) { return kind === 'charge' ? 'fill it from the grid' : kind === 'hold' ? 'hold it, with the grid running the house' : kind === 'export' ? 'sell from it to the grid' : sun ? 'fill it from spare sun' : 'run the house from it'; }
/**
 * Pure: why Helm would do that. rows: its plan [{t, load, pv, imp, exp}] from now on; from, to: the slot; hm: ms -> clock time; eff: in and out of the battery together.
 */
function whyReason_(kind, from, to, rows, wins, hm, eff) {
  var p1 = function (v) { return (Math.round(v * 10) / 10) + 'p'; }, H = 1800e3, inS = rows.filter(function (r) { return r.t + H > from && r.t < to; }), aft = rows.filter(function (r) { return r.t >= to; });
  if (!inS.length) return null;
  var avg = function (k) { return inS.reduce(function (a, r) { return a + (r[k] || 0); }, 0) / inS.length; }, lo = 1e9, hi = -1e9; rows.forEach(function (r) { lo = Math.min(lo, r.imp); hi = Math.max(hi, r.imp); });
  var flat = hi - lo < 1, imp = avg('imp'), dear = aft.filter(function (r) { return r.imp > imp + 1; })[0];
  if (kind === 'charge') return flat ? null : 'power is ' + p1(imp) + (imp <= lo + 0.5 ? ', the cheapest coming up' : '') + (dear ? '. It\'s ' + p1(dear.imp) + ' from ' + hm(dear.t) : (function () { var x = aft.reduce(function (b, r) { return !b || r.exp > b.exp ? r : b; }, null); return x && x.exp * (eff || 0.85) > imp ? ', and it sells for ' + p1(x.exp) + ' at ' + hm(x.t) : ''; })());
  if (kind === 'hold') {
    if (!flat && imp <= lo + 0.5) return 'power is only ' + p1(imp) + (dear ? ', so the battery is kept for the ' + p1(dear.imp) + ' hours from ' + hm(dear.t) : '');
    var ex = (wins || []).filter(function (w) { return w.kind === 'export' && w.from >= to; })[0], er = ex ? rows.filter(function (r) { return r.t >= ex.from && r.t < ex.to; }) : [];
    return er.length ? 'it earns more sold at ' + hm(ex.from) + ', for up to ' + p1(Math.max.apply(null, er.map(function (r) { return r.exp || 0; }))) : 'it\'s worth more later on';
  }
  if (kind === 'export') { var e = Math.max.apply(null, inS.map(function (r) { return r.exp || 0; })), back = lo / (eff || 0.85); return 'selling pays up to ' + p1(e) + (back < e - 0.5 && !flat ? ', and putting it back costs about ' + p1(back) : ''); }
  if (avg('pv') > avg('load') + 0.1) return 'it saves buying at ' + p1(hi) + ' later';
  return flat ? 'power is ' + p1(imp) + ' all day, so there\'s nothing to gain by waiting' : 'it saves buying at ' + p1(imp);
}
/**
 * Pure: the lines for Home. o: { now, m: the live reading, floorPct, rows, wins (null = no fresh plan), hm, eff }.
 * Returns { doing, state, helm: { same, say, why } | null, next: { at, say, why } | null }, or null without a reading.
 */
function whyBattery_(o) {
  var m = o.m || {}, st = invState_(m.pvKw, m.loadKw, m.gridKw, m.battKw, m.socPct, o.floorPct); if (!st) return null;
  if (st === 'idle' && Math.abs(m.battKw) > 0.05) st = m.battKw > 0 ? 'solar_charge' : 'battery_house';   // a trickle: the same words as the sentence above it on Home
  var SAY = { grid_charge: 'filling from the grid', solar_charge: 'filling from the sun', battery_house: 'running the house', sell: 'selling to the grid', hold: 'holding, and the grid is running the house', empty: 'at its lowest, so the grid is running the house', idle: 'resting' };
  var out = { state: st, doing: 'The battery is ' + SAY[st], axle: !!o.axle, helm: null, next: null }; if (o.axle || !o.wins || !o.rows || !o.rows.length) return out;
  var w = whySlot_(o.wins, o.now), k = w ? w.kind : 'self', sun = (m.pvKw || 0) > (m.loadKw || 0) + 0.05, low = m.socPct !== null && m.socPct !== undefined && m.socPct <= (o.floorPct || 12) + 1.5;
  var ahead = o.wins.filter(function (x) { return x.from > o.now; }).sort(function (a, b) { return a.from - b.from; }), to = w ? w.to : ahead.length ? ahead[0].from : o.rows[o.rows.length - 1].t + 1800e3;
  // what Helm's slot would look like on the inverter, to say "the same" only when it is
  var as = k === 'charge' ? ['grid_charge'] : k === 'export' ? ['sell'] : k === 'hold' ? (sun ? ['solar_charge'] : ['hold', 'empty']) : low && !sun ? ['empty', 'idle'] : ['solar_charge', 'battery_house', 'idle'];   // self-use: whichever way the sun and the house push it
  if (k === 'charge' && m.socPct >= 99) as = as.concat(['hold', 'idle']);   // full: nothing more goes in
  var same = as.indexOf(st) >= 0, empty = k === 'self' && low && !sun;
  out.helm = { same: same, say: empty ? 'leave it: there\'s nothing left in it' : whySay_(k, k === 'self' && sun), why: empty ? null : whyReason_(k, Math.max(o.now, w ? w.from : 0), to, o.rows, o.wins, o.hm, o.eff) };
  var at = to, nw = whySlot_(o.wins, at + 1000), nk = nw ? nw.kind : 'self';
  if (w || ahead.length) {
    var a2 = o.wins.filter(function (x) { return x.from > at; }).sort(function (a, b) { return a.from - b.from; })[0], nt = nw ? nw.to : a2 ? a2.from : at + 6 * 1800e3, r = o.rows.filter(function (x) { return x.t >= at; })[0];
    if (r && nk !== k) out.next = { at: at, say: whySay_(nk, nk === 'self' && (r.pv || 0) > (r.load || 0) + 0.2), why: whyReason_(nk, at, nt, o.rows, o.wins, o.hm, o.eff) };
  }
  return out;
}
/** Pure: who is steering, from the inverter's settings (read every 10 minutes) and the gateway: a sentence, or '' if not known. */
function whyWho_(raw, on) {
  if (raw && (Number(raw[43132] || 0) !== 0 || Number(raw[43135] || 0) !== 0)) return 'Solis AI is in charge.';
  return on ? 'The inverter is following the schedule Helm set.' : raw ? 'The inverter is on its own: sun to the house and battery first, then the battery, then the grid.' : '';
}
/** For Home and each live update: from the newest reading, Helm's slots and its latest plan. Null rather than an error. */
function whyNow_(nowMs, live) {
  try {
    if (!live || live.battKw === null || live.battKw === undefined || nowMs - live.time > 15 * 60e3) return null;
    var p = PropertiesService.getScriptProperties(), sent = parseJson_(p.getProperty('HELM_SENT'), null), net = parseJson_(p.getProperty('CTL_NET'), null), ps = sheet_('PlanLatest'), n = Math.min(Math.max(ps.getLastRow() - 1, 0), 48), rows = [];
    if (n > 0) rows = ps.getRange(2, 1, n, 9).getValues().map(function (r) { return { t: msOf_(r[0]), load: Number(r[5]) || 0, pv: Number(r[6]) || 0, imp: Number(r[7]) || 0, exp: Number(r[8]) || 0 }; }).filter(function (r) { return r.t + 1800e3 > nowMs; });
    var fresh = net && nowMs - net.at < 40 * 60e3 && sent && sent.windows, pp = CONFIG.planner;
    var ls = parseJson_(p.getProperty('LOCAL_SETTINGS'), null), res = whyBattery_({ axle: axleActiveAt_(nowMs), now: nowMs, m: live, floorPct: net && net.lo ? net.lo : 12, rows: rows, wins: fresh ? sent.windows : null, hm: function (ms) { return Utilities.formatDate(new Date(ms), CONFIG.tz, 'HH:mm'); }, eff: (pp.etaCharge || 0.92) * (pp.etaDischarge || 0.92) });
    if (res) res.who = whyWho_(ls && nowMs - msOf_(ls.time) < 45 * 60e3 ? ls.raw : null, helmOn_(p)); return res;
  } catch (e) { return null; }
}
