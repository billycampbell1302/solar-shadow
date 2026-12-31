/**
 * Safety.gs - Helm's safety layer, running now in read-only mode so it is proven long before Helm may control anything.
 *
 * Every plan (each half hour) the commands Helm WOULD send are checked against every limit (helmCheckCommands_), and the live system is
 * checked against the conditions that will hand control back to Solis AI (helmWatchdog_). Nothing is sent to the inverter: in read-only
 * mode each problem is recorded ("would refuse", "would hand back"), shown on the Helm page, and emailed once a day if any were found.
 * When control is built, the same two functions gate every command: a refused command is never sent, a tripped watchdog hands back.
 */

var HELM_SAFE = {
  socMinPct: 11,            // never plan or allow the battery below this (Solis reserve, reserveFrac)
  socMaxPct: 100,
  exportMaxKw: 6,           // DNO G99 export limit
  maxWindowsEach: 6,        // Solis time-of-use: 6 charge and 6 discharge slots
  maxChangesPerDay: 12,     // the inverter's settings may change at most this often in a day (no flip-flopping)
  staleReadingMin: 30,      // readings older than this: hand back
  failsInRow: 3,            // SolisCloud failures in a row: hand back
  importOverMin: 15,        // over the import limit for this long: hand back
  socBelowMarginPct: 3,     // the battery this far below the reserve: hand back
  minWorthP: 5              // 20 Dec 2026: the inverter is only rewritten when the new plan is worth at least this much (pence, next 24 hours) over keeping what is on it
};

/**
 * Pure (20 Dec 2026): what rewriting the inverter would save, in pence over the plan's next 24 hours: the slots now on the inverter against the new
 * ones, both played out on the same forecast from the same battery level (charge slot: charge at its power; sell slot: sell at its power; hold: the grid
 * carries the house; no slot: plain self-use), with the energy left at the end valued the same way for both. Positive = the new slots are cheaper.
 */
function helmChangeWorthP_(sent, wins, rows, soc0, p) {
  function onInv(t) { for (var i = 0; i < (sent || []).length; i++) { var w = sent[i], d = ((t - w.from) % 86400e3 + 86400e3) % 86400e3; if (d < w.to - w.from) return w; } return null; }
  function inNew(t) { for (var i = 0; i < wins.length; i++) if (wins[i].from <= t && t < wins[i].to) return wins[i]; return null; }
  function run(at) {
    var soc = soc0, cost = 0;
    rows.forEach(function (s) {
      var w = at(s.t), net = (s.load || 0) - (s.pv || 0), b;
      if (!w) b = -net; else if (w.kind === 'charge') b = w.kw; else if (w.kind === 'hold') b = Math.max(0, -net); else b = -w.kw;
      var r = applySlot(soc, b, s, p); soc = r.soc; cost += slotCostP_(s, r.g, p);
    });
    return cost - endValueP(soc, p);
  }
  return run(onInv) - run(inNew);
}

/**
 * Pure (27 Dec 2026): the most the house is likely to use in each half hour of the day (kW), from its last days' half-hour averages [[48 x kW]]: the second
 * highest seen in that half hour or the ones either side, so one freak evening doesn't count. Null under 7 days. The safety check used to take 0.4 kW all day,
 * which is about the least the house ever uses: with the summerhouse heater on overnight it is 2 to 3 kW.
 */
function houseHigh_(days) {
  var D = (days || []).filter(function (d) { return d && d.length === 48; }); if (D.length < 7) return null;
  var out = [];
  for (var k = 0; k < 48; k++) {
    var top = D.map(function (d) { var m = 0; [k + 47, k, k + 1].forEach(function (i) { var v = Number(d[i % 48]); if (isFinite(v) && v > m) m = v; }); return m; }).sort(function (a, b) { return b - a; });
    out.push(Math.round(Math.max(0.4, top[1]) * 100) / 100);
  }
  return out;
}
/** The same from the saved day pictures of the last 28 days, worked out once a day. */
function helmHouseHigh_(nowMs) {
  var P = PropertiesService.getScriptProperties(), ds = localDate_(nowMs), c = parseJson_(P.getProperty('HOUSE_HIGH'), null); if (c && c.date === ds) return c.v;
  var days = []; lastRows_('DayPacks', 3, 0).slice(-35).forEach(function (r) { var q = parseJson_(r[2], null); if (q && q.fullDay && q.loadKw && q.date >= localDate_(nowMs - 29 * 86400e3)) days.push(q.loadKw); });
  var v = houseHigh_(days); P.setProperty('HOUSE_HIGH', JSON.stringify({ date: ds, v: v })); return v;
}

/**
 * Pure (27 Dec 2026): what the car charger may be drawing, for the main fuse. The whole 7.4 kW in every cheap half hour, whether or not a charge is expected, and
 * for the next hour while it is charging now. The battery used to be allowed full power on trust that the zappi would turn itself down; its own grid limit has
 * never been confirmed, so it isn't counted on. cheap(ms); charging: it is charging now. seen: the inverter's meter already sees the charger (then it is in the house's use).
 */
var CAR_FUSE_KW = 7.4;
function carFuseFn_(cheap, charging, nowMs, seen) { return function (ms) { return seen ? 0 : (cheap && cheap(ms)) || (charging && ms < nowMs + 3600e3) ? CAR_FUSE_KW : 0; }; }

/** Every limit Helm's commands are held to, in one place: the safety check and the Helm page both use it. rows: the plan [{t, load}]. */
function helmLimits_(po, nowMs, rows, socNowKwh) {
  var L = { chargeA: po.batteryChargeA || null, dischargeA: po.batteryDischargeA || null, exportMaxKw: Math.min(HELM_SAFE.exportMaxKw, po.exportLimitKw || 6), importMaxKw: po.importMaxKw || 0, supplyMaxKw: po.supplyMaxKw || 0,
    socMinPct: Math.round((po.reserveFrac || CONFIG.planner.reserveFrac) * 100), socMaxPct: HELM_SAFE.socMaxPct, maxWindowsEach: HELM_SAFE.maxWindowsEach, houseKw: 0.4, nowMs: nowMs, lowPower: helmLowPower_(), etaCharge: plannerParams_(po).etaCharge };
  var high = null, at = {}; try { high = helmHouseHigh_(nowMs); } catch (eh) { high = null; }
  (rows || []).forEach(function (r) { at[r.t] = Number(r.load) || 0; });
  L.houseAt = function (ms) { var h = hourOf_(new Date(ms)); return Math.max(high ? high[Math.min(47, Math.floor(h * 2 + 1e-6))] : 3, at[ms] || 0); };   // 3 kW until there are 7 days to go on
  try {
    if (String(prop_('ZAPPI_KEY', '') || '').trim()) { var z = parseJson_(PropertiesService.getScriptProperties().getProperty('ZAPPI_STATUS'), null); L.carKwAt = carFuseFn_(carCheapFn_(), !!(z && nowMs - z.t < 40 * 60e3 && Number(z.chargeW) > 300), nowMs, String(prop_('ZAPPI_SEEN', '')) === 'true'); }
  } catch (ec) { L.carKwAt = function () { return CAR_FUSE_KW; }; }   // not known: count it
  if (socNowKwh !== undefined && socNowKwh !== null && isFinite(socNowKwh)) L.socNowKwh = socNowKwh;
  return L;
}
/** Pure: the busiest moment of a charge window: { inv: battery + house, tot: with the car, house, car } in kW. battKw: the battery's power (0 gives the rest of the load). */
function helmPeak_(w, L, battKw) {
  var o = { inv: 0, tot: 0, house: 0, car: 0 };
  for (var t = w.from; t < w.to; t += 1800e3) {
    var h = L.houseAt ? L.houseAt(t) : L.houseKw || 0, c = L.carKwAt ? L.carKwAt(t) || 0 : 0;
    o.inv = Math.max(o.inv, battKw + h); if (battKw + h + c > o.tot) { o.tot = battKw + h + c; o.house = h; o.car = c; }
  }
  return o;
}

/**
 * Pure: check the would-send windows [{kind: charge|hold|export, from, to, kw, amps, socToPct}] against the limits.
 * L: { chargeA, dischargeA, exportMaxKw, importMaxKw (the inverter: house + battery), supplyMaxKw (main fuse, car included), socMinPct, socMaxPct, maxWindowsEach, houseKw (the least the house uses, for sales), houseAt(ms) (the most it is likely to use, for charging), carKwAt(ms) }.
 * Returns [{ level: 'refuse'|'warn', window (index or null), what }]. 'refuse' = this command would never be sent.
 */
function helmCheckCommands_(wins, L) {
  var out = [], nC = 0, nD = 0, last = null;
  (wins || []).forEach(function (w, i) {
    var label = (w.kind === 'export' ? 'Sell' : w.kind === 'hold' ? 'Hold' : 'Charge') + ' ' + helmSafeHm_(w.from) + '–' + helmSafeHm_(w.to);
    if (!(w.to > w.from)) out.push({ level: 'refuse', window: i, what: label + ': ends before it starts' });
    if (last !== null && w.from < last) out.push({ level: 'refuse', window: i, what: label + ': overlaps the slot before it' });
    last = w.to;
    if (w.kind === 'export') nD++; else nC++;
    if (w.kind === 'charge' && L.chargeA && w.amps > L.chargeA + 0.5) out.push({ level: 'refuse', window: i, what: label + ': ' + w.amps + ' A is over the inverter\'s charge limit of ' + Math.round(L.chargeA) + ' A' });
    if (w.kind === 'export' && L.dischargeA && w.amps > L.dischargeA + 0.5) out.push({ level: 'refuse', window: i, what: label + ': ' + w.amps + ' A is over the inverter\'s discharge limit of ' + Math.round(L.dischargeA) + ' A' });
    if (w.kind === 'export' && w.kw - (L.houseKw || 0) > L.exportMaxKw + 0.05) out.push({ level: 'warn', window: i, what: label + ': about ' + (Math.round((w.kw - (L.houseKw || 0)) * 10) / 10) + ' kW to the grid, over the ' + L.exportMaxKw + ' kW export limit (the inverter would cap it)' });
    if (w.kind === 'charge') {   // 20 Dec 2026 (Billy): the inverter's 60 A is the house + battery only; the car counts only against the 80 A main fuse
      var pk = helmPeak_(w, L, w.kw), inv = pk.inv, tot = pk.tot, car = pk.car;
      if (L.importMaxKw && inv > L.importMaxKw + 0.05) out.push({ level: 'refuse', window: i, what: label + ': battery ' + w.kw + ' kW + house = ' + (Math.round(inv * 10) / 10) + ' kW, over the inverter\'s ' + Math.round(L.importMaxKw / 0.23) + ' A import limit' });
      if (L.supplyMaxKw && tot > L.supplyMaxKw + 0.05) out.push({ level: 'refuse', window: i, what: label + ': battery ' + w.kw + ' kW + house + car ' + (Math.round(car * 10) / 10) + ' kW = ' + (Math.round(tot * 10) / 10) + ' kW, over the ' + Math.round(L.supplyMaxKw / 0.23) + ' A main fuse' });
    }
    if (w.socToPct !== null && w.socToPct !== undefined && (w.socToPct < L.socMinPct - 0.5 || w.socToPct > L.socMaxPct + 0.5)) out.push({ level: 'refuse', window: i, what: label + ': battery would end at ' + w.socToPct + '%, outside ' + L.socMinPct + '–' + L.socMaxPct + '%' });
  });
  if (nC > L.maxWindowsEach) out.push({ level: 'refuse', window: null, what: nC + ' charge or hold slots: the inverter takes ' + L.maxWindowsEach });
  if (nD > L.maxWindowsEach) out.push({ level: 'refuse', window: null, what: nD + ' sell slots: the inverter takes ' + L.maxWindowsEach });
  return out;
}
function helmSafeHm_(ms) { var d = new Date(ms); return typeof Utilities !== 'undefined' ? Utilities.formatDate(d, CONFIG.tz, 'HH:mm') : ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); }

/**
 * Pure: the conditions that would hand control back to Solis AI right now.
 * S: { readingAgeMin, fails, socPct, socMinPct, importKw (whole supply, car included), supplyMaxKw (main fuse), invImportKw (the inverter's side: house + battery), importMaxKw (the inverter's limit), importOverMin, planSign, battKw, mismatchCount }.
 * Returns [{ what, level: 'handback'|'watch' }].
 */
function helmWatchdog_(S, K) {
  K = K || HELM_SAFE; var out = [];
  if (S.readingAgeMin === null || S.readingAgeMin > K.staleReadingMin) out.push({ level: 'handback', what: S.readingAgeMin === null ? 'no reading from the inverter' : 'no reading for ' + Math.round(S.readingAgeMin) + ' minutes' });
  if (S.fails >= K.failsInRow) out.push({ level: 'handback', what: 'SolisCloud failed ' + S.fails + ' times in a row' });
  if (S.socPct !== null && S.socPct < S.socMinPct - K.socBelowMarginPct) out.push({ level: 'handback', what: 'battery at ' + S.socPct + '%, below the ' + S.socMinPct + '% reserve' });
  // 20 Dec 2026 (Billy): the inverter's own limit (60 A) is on the inverter's side only (house + battery); the whole supply, car included, is on the 80 A main fuse
  var lvl = (S.importOverMin || 0) >= K.importOverMin ? 'handback' : 'watch', mins = S.importOverMin ? ' for ' + Math.round(S.importOverMin) + ' min' : '';
  if (S.importMaxKw && S.invImportKw !== null && S.invImportKw !== undefined && S.invImportKw > S.importMaxKw) out.push({ level: lvl, what: 'the inverter drawing ' + (Math.round(S.invImportKw * 10) / 10) + ' kW from the grid, over its ' + Math.round(S.importMaxKw / 0.23) + ' A limit' + mins });
  if (S.supplyMaxKw && S.importKw !== null && S.importKw !== undefined && S.importKw > S.supplyMaxKw) out.push({ level: lvl, what: 'the house drawing ' + (Math.round(S.importKw * 10) / 10) + ' kW from the grid with the car, over the ' + Math.round(S.supplyMaxKw / 0.23) + ' A main fuse' + mins });
  if (S.mismatchCount >= 2) out.push({ level: 'handback', what: 'the battery has done the opposite of the plan for ' + S.mismatchCount + ' readings in a row' });
  return out;
}

/**
 * Pure: should the inverter be rewritten now? sent = the windows on it (null = nothing yet), wins = the new plan's windows. Each half hour from now is
 * compared (charge / hold / sell / normal, and the power within 10% or 5 A); the first that differs is the point of difference. It is sent only when that
 * point starts before the next plan (within the next half hour), so anything later keeps adapting. Returns { send, diffAt }.
 */
function helmSendDecide_(sent, wins, nowMs) {
  if (!sent) return { send: true, diffAt: nowMs };
  var S = 1800e3, t0 = Math.floor(nowMs / S) * S;
  function at(list, t) { for (var i = 0; i < list.length; i++) if (list[i].from <= t && t < list[i].to) return list[i]; return null; }
  // what the inverter will do at t: its slots are clock times that repeat every day, so a slot sent for 01:00-03:00 yesterday runs again today
  function onInv(t) { for (var i = 0; i < sent.length; i++) { var w = sent[i], d = ((t - w.from) % 86400e3 + 86400e3) % 86400e3; if (d < w.to - w.from) return w; } return null; }
  for (var t = t0; t < t0 + 48 * S; t += S) {   // 48 half hours = the next 24 hours: all the inverter can hold
    var a = onInv(t), b = at(wins, t);
    var same = (!a && !b) || (a && b && a.kind === b.kind && Math.abs((a.amps || 0) - (b.amps || 0)) <= Math.max(5, 0.1 * Math.max(a.amps || 0, b.amps || 0)));
    if (!same) return { send: t < t0 + 2 * S, diffAt: t };
  }
  return { send: false, diffAt: null };
}

/**
 * Pure: the last gate before anything is written. Any 'refuse' finding stops the send, and so does reaching the day's change limit (maxChangesPerDay
 * writes already made today). The one thing it never stops is a hand-back to plain self-use (dec.handBack, 24 Dec 2026, Billy): safety always goes
 * through, whatever has been refused and however many changes there have been. Adds an 'info' (refused) or 'refuse' (limit) finding saying why. Returns the decision, possibly with send turned off.
 */
function helmSendGate_(dec, issues, changesToday, K) {
  if (dec && dec.handBack) return { send: true, handBack: true, diffAt: dec.diffAt };
  if (!dec || !dec.send) return dec;
  if (issues.some(function (x) { return x.level === 'refuse'; })) { issues.push({ level: 'info', window: null, what: 'not sent: a command above would be refused, so the inverter keeps what it has' }); return { send: false, diffAt: dec.diffAt, blocked: 'refused' }; }
  if (changesToday >= K.maxChangesPerDay) { issues.push({ level: 'refuse', window: null, what: 'not sent: the inverter has already been rewritten ' + changesToday + ' times today (limit ' + K.maxChangesPerDay + ')' }); return { send: false, diffAt: dec.diffAt, blocked: 'limit' }; }
  return dec;
}

/** 24 Dec 2026, Billy: Helm normally makes 2 or 3 changes a day, so reaching the limit means something is wrong. One message a day. Never throws. */
function helmLimitAlert_(p, ds, n) {
  if (p.getProperty('HELM_LIMIT_SAID') === ds) return false;
  p.setProperty('HELM_LIMIT_SAID', ds);
  try { alert_('Helm reached its limit of ' + n + ' changes today', 'It normally makes 2 or 3, so something may be wrong with its readings or its plan.' + (String(prop_('HELM_CONTROL', 'off')) === 'on' ? ' It will make no more changes today, except to hand the battery back.' : ' This is only a dry run: Helm controls nothing, so the battery is not affected.')); } catch (e) { /* mail is optional */ }
  return true;
}

/**
 * Pure: one step of the plan-versus-battery check. prev = { n, at } (n in a row), onInv = the slots on the inverter (daily-repeating clock times),
 * m = the reading { battKw: + charging, - discharging }. A mismatch is charging over 0.5 kW inside a sell slot, or discharging over 0.5 kW inside a charge
 * slot (a hold slot: discharging over 0.5 kW). Anything else, or no slot, resets the count. Returns { n, at, what }.
 */
function helmMismatchStep_(prev, onInv, m, nowMs) {
  var w = null; (onInv || []).forEach(function (x) { var d = ((nowMs - x.from) % 86400e3 + 86400e3) % 86400e3; if (d < x.to - x.from) w = x; });
  var b = m && m.battKw !== null && m.battKw !== undefined ? Number(m.battKw) : null, bad = false;
  if (w && b !== null) bad = (w.kind === 'export' && b > 0.5) || ((w.kind === 'charge' || w.kind === 'hold') && b < -0.5);
  return { n: bad ? ((prev && prev.n) || 0) + 1 : 0, at: nowMs, what: bad ? (w.kind === 'export' ? 'charging in a sell slot' : 'discharging in a ' + w.kind + ' slot') : null };
}

/**
 * Every reading, whether or not it worked (the plan and its checks only run after a good reading): the hand-back conditions that do not need a fresh
 * reading, from the failure counter and the age of the last good reading. Recorded in HELM_WATCH and the HelmSafety tab, and emailed once a day.
 * With control on, a hand-back here is what returns the battery to Solis AI. Never throws.
 */
function helmWatchTick_(nowMs) {
  try {
    var p = PropertiesService.getScriptProperties(), lv = helmLiveState_(p, nowMs), fails = lv.fails, age = lv.age;
    var wd = helmWatchdog_({ readingAgeMin: age, fails: fails, socPct: null, socMinPct: 0, importKw: null, importMaxKw: 0, mismatchCount: 0 });
    var prev = parseJson_(p.getProperty('HELM_WATCH'), null);
    p.setProperty('HELM_WATCH', JSON.stringify({ at: nowMs, fails: fails, ageMin: age === null ? null : Math.round(age), handback: wd.map(function (x) { return x.what; }) }));
    if (!wd.length) return wd;
    var newly = !prev || !(prev.handback || []).length;
    if (newly) {
      var sh = sheet_('HelmSafety'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'refused', 'warnings', 'watchdog']);
      sh.appendRow([new Date(nowMs), '', '', wd.map(function (x) { return x.level + ': ' + x.what; }).join(' | ')]);
      var ds = localDate_(nowMs), day = parseJson_(p.getProperty('HELM_SAFETY_DAY'), { date: '', n: 0, mailed: false });
      if (day.date !== ds) day = { date: ds, n: 0, mailed: false }; day.n++;
      if (!day.mailed) { day.mailed = true; try { alert_('Helm safety check (read-only)', 'Helm controls nothing yet, but its watchdog would hand the battery back to Solis AI now:\n\n' + wd.map(function (x) { return '- ' + x.what; }).join('\n')); } catch (em) { /* mail is optional */ } }
      p.setProperty('HELM_SAFETY_DAY', JSON.stringify(day));
    }
    return wd;
  } catch (e) { return []; }
}

/** 20 Dec 2026: the live-reading age and SolisCloud failure count the hand-back rules use. With the gateway reading the inverter directly, its reading
 *  counts too, and SolisCloud failing while the gateway is fresh (under 5 minutes) is not a reason to hand back. */
function helmLiveState_(p, nowMs) {
  var last = parseJson_(p.getProperty('LAST_READING'), null), fails = Number(p.getProperty('FAILS') || 0), age = helmReadingAgeMin_(last, nowMs);
  var lr = parseJson_(p.getProperty('LOCAL_READING'), null), gw = lr && lr.time ? (nowMs - msOf_(lr.time)) / 60e3 : null;
  if (gw !== null && gw >= 0) { age = age === null ? gw : Math.min(age, gw); if (gw < 5) fails = 0; }
  return { age: age, fails: fails, gatewayAgeMin: gw };
}
/** Pure: minutes since the inverter's last reading: its own data time when SolisCloud gives one (so old data handed back as new still counts as old), else when it was fetched. */
function helmReadingAgeMin_(last, nowMs) {
  if (!last) return null;
  var t = last.m && last.m.dataMs ? Math.min(Number(last.m.dataMs), msOf_(last.time)) : msOf_(last.time);
  return (nowMs - t) / 60e3;
}

/** Called after every plan (half hourly): check the would-send commands and the live system, keep a record, and email once a day if anything was found. Never throws. */
function helmSafetyRun_(nowMs, m, plan) {
  try {
    var p = PropertiesService.getScriptProperties(), po = plannerOverrides_(), cap = po.capKwh || CONFIG.planner.capKwh;
    var rows = plan.map(function (r) { return { t: r.t, a: r.a, b: r.b, g: r.g, soc: r.soc, load: r.load, pv: r.pv, imp: r.imp, exp: r.exp }; });
    helmHoldRule_(rows, plannerParams_(po));
    var socK; try { socK = battKwhAtPct_(plannerParams_(po), m.socPct); } catch (esn) { /* no low-power sizing without the battery level */ }
    var L = helmLimits_(po, nowMs, rows, socK);
    var cmds = helmCommands_(rows, cap, L), wins = cmds.send;   // what would really be sent: sell slots inside the export limit, at most 6 of each kind
    var issues = helmCheckCommands_(wins, L);
    if (cmds.dropped.length) issues.push({ level: 'info', window: null, what: cmds.dropped.length + ' small slot' + (cmds.dropped.length === 1 ? '' : 's') + ' left out to fit the inverter\'s 6 of each' });
    // Send only at the point of difference: the plan is redone every half hour and may change freely, but the inverter is only rewritten when the first
    // half hour where the new plan differs from what is on it starts before the next plan (so later parts keep adapting until they are about to run).
    var sentRec = parseJson_(p.getProperty('HELM_SENT'), null), dec = helmSendDecide_(sentRec ? sentRec.windows : null, wins, nowMs), ds = localDate_(nowMs);
    var axNow = axleActiveAt_(nowMs);   // Axle runs the battery during its events: Helm sends nothing then and picks up afterwards
    if (axNow) { dec = { send: false, diffAt: dec.diffAt || null }; issues.push({ level: 'info', window: null, what: 'Axle grid event until ' + helmSafeHm_(axNow.end) + ': Helm stands aside while Axle runs the battery' }); }
    var ch = parseJson_(p.getProperty('HELM_CHANGES'), { date: ds, n: 0 }); if (ch.date !== ds) ch = { date: ds, n: 0 };
    // 20 Dec 2026: only rewrite when it is worth it (Helm used to reach the day's limit of 12 changes with small changes, 15 and 17 Dec)
    if (dec.send && sentRec && sentRec.windows) {
      try {
        var pp = plannerParams_(po), worth = helmChangeWorthP_(sentRec.windows, wins, rows.slice(0, 48), battKwhAtPct_(pp, m.socPct), pp);
        if (worth < HELM_SAFE.minWorthP) { dec = { send: false, diffAt: dec.diffAt }; issues.push({ level: 'info', window: null, what: 'kept the slots on the inverter: the new plan would save only ' + (Math.round(worth * 10) / 10) + 'p over the next 24 hours' }); }
      } catch (ew) { /* without the estimate, the change goes ahead as before */ }
    }
    dec = helmSendGate_(dec, issues, ch.n, HELM_SAFE);   // a refused command, or the day's change limit, stops the send: the inverter keeps what it has
    if (dec.blocked === 'limit') helmLimitAlert_(p, ds, HELM_SAFE.maxChangesPerDay);
    if (dec.send) { ch.n++; p.setProperty('HELM_SENT', JSON.stringify({ at: nowMs, windows: wins.map(function (w) { return { kind: w.kind, from: w.from, to: w.to, kw: w.kw, amps: w.amps, socToPct: w.socToPct }; }) })); }
    ch.pendingFrom = dec.send ? null : dec.diffAt; ch.lastSend = dec.send ? nowMs : (ch.lastSend || null);
    p.setProperty('HELM_CHANGES', JSON.stringify(ch));
    p.setProperty('CTL_NET', JSON.stringify({ at: nowMs, net: rows.length ? Math.round(((rows[0].load || 0) - (rows[0].pv || 0)) * 100) / 100 : 0, pv: rows.length ? Math.round((rows[0].pv || 0) * 100) / 100 : 0, lo: L.socMinPct }));   // for Home (Why.gs): what the house is expected to take now
    schedReview_(nowMs, rows, wins, L, plannerParams_(po), socK !== undefined ? socK : battKwhAtPct_(plannerParams_(po), m.socPct));   // 31 Dec 2026: is the schedule on the inverter still the best one? (Control.gs)
    // the live system
    var lv = helmLiveState_(p, nowMs), fails = lv.fails, age = lv.age;
    var zs = null; try { zs = parseJson_(p.getProperty('ZAPPI_STATUS'), null); } catch (ez) { zs = null; }
    var imp = zs && zs.gridW !== null && nowMs - zs.t < 40 * 60e3 ? zs.gridW / 1000 : (m && m.gridKw !== null ? m.gridKw : null);   // the zappi's clamp sees the whole supply
    var ov = parseJson_(p.getProperty('HELM_IMPORT_OVER'), null);
    var invImp = m && m.gridKw !== null && m.gridKw !== undefined ? Math.max(0, Number(m.gridKw)) : null;   // the inverter's own meter: house + battery, not the car
    if ((L.importMaxKw && invImp !== null && invImp > L.importMaxKw) || (L.supplyMaxKw && imp !== null && imp > L.supplyMaxKw)) { if (!ov) ov = { since: nowMs }; } else ov = null;
    p.setProperty('HELM_IMPORT_OVER', JSON.stringify(ov));
    // the battery against what is on the inverter: did it charge in a sell slot, or sell in a charge slot? Counted in a row (HELM_MISMATCH). While Solis AI runs
    // the battery (control off) it is expected to differ, so it is recorded as 'watch' and never as a hand-back.
    var onInv = (parseJson_(p.getProperty('HELM_SENT'), null) || {}).windows || [], mm = helmMismatchStep_(parseJson_(p.getProperty('HELM_MISMATCH'), null), onInv, m, nowMs);
    p.setProperty('HELM_MISMATCH', JSON.stringify(mm));
    var wd = helmWatchdog_({ readingAgeMin: age, fails: fails, socPct: m ? m.socPct : null, socMinPct: L.socMinPct, importKw: imp, supplyMaxKw: L.supplyMaxKw, invImportKw: invImp, importMaxKw: L.importMaxKw, importOverMin: ov ? (nowMs - ov.since) / 60e3 : 0, mismatchCount: mm.n });
    // While Solis AI runs the battery (control off), what the battery does is Solis AI's doing, not Helm's: a battery against the plan, or the supply
    // over the import limit (10 Dec 2026: Solis AI charged the battery at full rate while the car charged, 14 kW, 61-63 A, for two hours) is recorded
    // as 'watch', never as a hand-back. With control on, Helm keeps battery + car + house under the limit, and these hand back.
    if (String(prop_('HELM_CONTROL', 'off')) !== 'on') wd.forEach(function (x) { if (x.level === 'handback' && /opposite of the plan|over the .* A limit|over its .* A limit|main fuse/.test(x.what)) { x.level = 'watch'; if (/A limit|main fuse/.test(x.what)) x.what += ' (Solis AI is running the battery)'; } });
    var rec = { at: nowMs, windows: wins.length, refuse: issues.filter(function (x) { return x.level === 'refuse'; }), warn: issues.filter(function (x) { return x.level === 'warn'; }), watchdog: wd, changesToday: ch.n, limits: { chargeA: L.chargeA, dischargeA: L.dischargeA, exportMaxKw: L.exportMaxKw, importMaxA: po.importMaxA || null, socMinPct: L.socMinPct } };
    p.setProperty('HELM_SAFETY', JSON.stringify(rec));
    // a running record: one row per plan that had anything to say
    if (rec.refuse.length || rec.warn.length || wd.length) {
      var sh = sheet_('HelmSafety'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'refused', 'warnings', 'watchdog']);
      sh.appendRow([new Date(nowMs), rec.refuse.map(function (x) { return x.what; }).join(' | '), rec.warn.map(function (x) { return x.what; }).join(' | '), wd.map(function (x) { return x.level + ': ' + x.what; }).join(' | ')]);
      var day = parseJson_(p.getProperty('HELM_SAFETY_DAY'), { date: '', n: 0, mailed: false });
      if (day.date !== ds) day = { date: ds, n: 0, mailed: false }; day.n++;
      var others = rec.refuse.filter(function (x) { return !/already been rewritten/.test(x.what); });   // the limit has its own message
      if (!day.mailed && (others.length || wd.some(function (x) { return x.level === 'handback'; }))) { day.mailed = true; try { alert_('Helm safety check (read-only)', 'Helm controls nothing yet, but its safety check found this:\n\n' + rec.refuse.concat(wd).map(function (x) { return '- ' + x.what; }).join('\n') + '\n\nSee the Helm page.'); } catch (em) { /* no email set */ } }
      p.setProperty('HELM_SAFETY_DAY', JSON.stringify(day));
    }
  } catch (e) { try { log_('WARN', 'Helm safety check: ' + String(e.message).slice(0, 140)); } catch (e2) { /* nothing more */ } }
}

/** For the Helm page: the latest check and the last 7 days' record. */
function helmSafetyView_(nowMs) {
  var p = PropertiesService.getScriptProperties(), rec = parseJson_(p.getProperty('HELM_SAFETY'), null), days = {}, from = nowMs - 7 * 86400e3;
  var off = String(prop_('HELM_CONTROL', 'off')) !== 'on';   // only real hand-backs count: with Solis AI running the battery, its own doings are 'watch' (11 Dec 2026)
  try { var sh = sheet_('HelmSafety'), n = sh.getLastRow(); if (n > 1) sh.getRange(Math.max(2, n - 400), 1, Math.min(401, n - 1), 4).getValues().forEach(function (r) { var t = msOf_(r[0]); if (t < from) return; var d = localDate_(t); days[d] = days[d] || { refused: 0, warn: 0, watchdog: 0 }; if (r[1]) days[d].refused++; if (r[2]) days[d].warn++; if (String(r[3]).split(' | ').some(function (x) { return /^handback:/.test(x) && !(off && /opposite of the plan|over the .* A limit/.test(x)); })) days[d].watchdog++; }); } catch (e) { days = {}; }
  return { latest: rec, days: days, control: String(prop_('HELM_CONTROL', 'off')) };
}


/**
 * Heartbeat for the outside watchdog (9 Dec 2026, automation audit phase 1). Every 30 minutes the reading job writes live/heartbeat.json to GitHub:
 * when it ran, the build, the last good inverter reading and how old it is, failures in a row, and whether an alert email is set (yes/no, never the
 * address). GitHub's watchdog workflow checks it every 30 minutes and raises an issue (a phone notification) when it is over 50 minutes old, which is
 * the one failure the app cannot report itself: Google no longer running it.
 */
function heartbeatIfDue_() {
  if (typeof ghConfigured_ !== 'function' || !ghConfigured_()) return 'no GitHub';
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime();
  if (now - Number(p.getProperty('HEARTBEAT_AT') || 0) < 29 * 60e3) return 'not due';
  var last = parseJson_(p.getProperty('LAST_READING'), null), age = helmReadingAgeMin_(last, now), sh = parseJson_(p.getProperty('SH_CTRL'), null);
  var hb = { t: now, at: new Date(now).toISOString(), build: typeof BUILD_NO !== 'undefined' ? BUILD_NO : null, fails: Number(p.getProperty('FAILS') || 0),
    lastReading: last ? last.time : null, readingAgeMin: age === null ? null : Math.round(age), alertEmailSet: !!prop_('ALERT_EMAIL'),
    heater: sh ? { block: sh.block || null, want: sh.want === undefined ? null : sh.want, state: sh.state || null } : null,
    // 18 Dec 2026: the gateway's newest reading, so the watchdog can say when it has gone quiet; and which machine wrote this
    gatewayRecordsAgeMin: (function () { var t = p.getProperty('GW_KEY_HASH') ? Number(p.getProperty('LOCAL_LAST_T') || 0) : 0; return t ? Math.round((now - t) / 60000) : null; })(),
    gatewayAgeMin: (function () { if (!p.getProperty('GW_KEY_HASH')) return null; var lr = parseJson_(p.getProperty('LOCAL_READING'), null); return lr && lr.time ? Math.round((now - msOf_(lr.time)) / 60000) : null; })(),
    loggerDownNowMin: (function () { try { var ns = localNetSummary_(now); return ns ? ns.loggerDownNowMin : null; } catch (e) { return null; } })(),
    from: typeof onServer_ === 'function' && onServer_() ? 'server' : 'apps-script' };
  ghWriteJson_('live/heartbeat.json', hb, 'Heartbeat', true);
  p.setProperty('HEARTBEAT_AT', String(now));   // only after it landed: a failed write is tried again on the next reading
  return 'sent';
}
