/**
 * Helm.gs - "Helm", our planner, and how close it is to taking over from Solis AI. Owner only, read-only.
 * One page: the checks it must pass before it may steer the battery, how it is scoring against Solis AI, how good its forecasts are,
 * what it has calibrated, the car, and where its information comes from.
 */

var HELM_GATE_ = { minDays: 21, minSavePct: 5, minWinShare: 0.6, solarErrPct: 30, loadErrPct: 15 };
var SOLIS_AI_LAST = '2026-12-30';   // the last whole day Solis AI ran the battery (Billy switched it off on 31 Dec 2026 at 12:09): only days up to here count as Helm against Solis AI
var HELM_MON_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Pure: "2026-11-30" -> "30 Nov". */
function helmDay_(ds) { var p = String(ds).split('-'); return Number(p[2]) + ' ' + HELM_MON_[Number(p[1]) - 1]; }

/** Pure: Helm against Solis AI from Daily rows [{date, status, solis_cost_p, ours_cost_p, perfect_cost_p, plain_cost_p}] (pence, grid money only). */
function helmScore_(rows, packs, eta) {
  // 20 Dec 2026 (Billy: same actions must show the same price; is the comparison fair?): the costs stay money paid only, but the verdict also allows
  // for the battery each one left at midnight. Each scored day starts from the real battery level, so a plan that ends the day lower got that energy
  // for nothing; it is charged back at that day's cheapest import price over the charging efficiency (the energy it would take to refill).
  var endOf = {}; (packs || []).forEach(function (pk) {
    var pa = pk && pk.paths, last = function (a) { var v = null; (a || []).forEach(function (x) { if (typeof x === 'number') v = x; }); return v; };
    if (!pk || !pk.date || !pa) return;
    var a = last(pa.actual), o = last(pa.ours), imp = (pk.impP || []).filter(function (x) { return typeof x === 'number'; });
    if (a !== null && o !== null && imp.length && pk.capKwh) endOf[pk.date] = (a - o) / 100 * pk.capKwh * Math.min.apply(null, imp) / (eta || 0.89);
  });
  var ok = rows.filter(function (r) { return r.status === 'ok' && isFinite(Number(r.solis_cost_p)) && isFinite(Number(r.ours_cost_p)) && r.ours_cost_p !== '' && r.solis_cost_p !== ''; });
  var s = 0, o = 0, pf = 0, pl = 0, wins = 0, losses = 0, adj = 0, fWins = 0, fLosses = 0;
  ok.forEach(function (r) {
    var a = Number(r.solis_cost_p), b = Number(r.ours_cost_p), e = r.fair ? 0 : endOf[r.date] || 0;   /* the realistic cost (HelmReal.gs) already allows for the battery left */ s += a; o += b; adj += e; pf += Number(r.perfect_cost_p) || 0; pl += Number(r.plain_cost_p) || 0;
    if (b < a - 1) wins++; else if (b > a + 1) losses++;
    if (b + e < a - 1) fWins++; else if (b + e > a + 1) fLosses++;
  });
  return { n: ok.length, solisP: s, oursP: o, perfectP: pf, plainP: pl, wins: wins, losses: losses, ties: ok.length - wins - losses,
    saveP: s - o, savePct: Math.abs(s) > 1 ? (s - o) / Math.abs(s) * 100 : null, rows: ok,
    endAdjP: adj, fairOursP: o + adj, fairSaveP: s - o - adj, fairSavePct: Math.abs(s) > 1 ? (s - o - adj) / Math.abs(s) * 100 : null, fairWins: fWins, fairLosses: fLosses };
}

/** Pure: forecast accuracy from day packs [{date, fullDay, pvKw, pvFcKw, loadKw, loadFcKw}] (kW per half hour). Errors are whole-day, as a share of what happened. */
function helmAccuracy_(packs) {
  var days = [];
  packs.forEach(function (p) {
    if (!p || !p.fullDay) return;
    var a = 0, f = 0, la = 0, lf = 0, n = 0, ln = 0;
    for (var i = 0; i < 48; i++) {
      var m = p.pvKw && p.pvKw[i], g = p.pvFcKw && p.pvFcKw[i];
      if (m !== null && m !== undefined && g !== null && g !== undefined) { a += m * 0.5; f += g * 0.5; n++; }
      var lm = p.loadKw && p.loadKw[i], lg = p.loadFcKw && p.loadFcKw[i];
      if (lm !== null && lm !== undefined && lg !== null && lg !== undefined) { la += lm * 0.5; lf += lg * 0.5; ln++; }
    }
    if (n < 36 && ln < 36) return;
    days.push({ date: p.date, pvA: n >= 36 ? a : null, pvF: n >= 36 ? f : null, pvErr: n >= 36 && a >= 1 ? Math.abs(f - a) / a * 100 : null,
      ldA: ln >= 36 ? la : null, ldF: ln >= 36 ? lf : null, ldErr: ln >= 36 && la >= 1 ? Math.abs(lf - la) / la * 100 : null });
  });
  var pe = days.map(function (d) { return d.pvErr; }).filter(function (x) { return x !== null; }), le = days.map(function (d) { return d.ldErr; }).filter(function (x) { return x !== null; });
  return { days: days, pvMedErr: pe.length ? median_(pe) : null, pvN: pe.length, ldMedErr: le.length ? median_(le) : null, ldN: le.length };
}

/** Pure: the checks Helm must pass before it may steer the battery. eta: the learned losses {eta, capKwh, days} or null. Each {state: ok|wait|warn|crit, head, text}. */
function helmGates_(sc, acc, eta, car, G) {
  G = G || HELM_GATE_;
  var g = [], f1 = function (x) { return Math.round(x * 10) / 10; }, gbp = function (p) { return (p < 0 ? '-£' : '£') + (Math.abs(p) / 100).toFixed(2); };
  var winShare = sc.n ? sc.wins / sc.n : 0;
  var fWin = sc.n ? (sc.fairWins !== undefined ? sc.fairWins : sc.wins) / sc.n : 0, fPct = sc.fairSavePct !== undefined ? sc.fairSavePct : sc.savePct, fSave = sc.fairSaveP !== undefined ? sc.fairSaveP : sc.saveP;
  g.push({ key: 'beats', state: sc.n < G.minDays ? 'wait' : (fPct !== null && fPct >= G.minSavePct && fWin >= G.minWinShare ? 'ok' : 'warn'), head: 'Beats Solis AI',
    text: sc.n ? 'Over ' + sc.n + (sc.minute ? ' days checked minute by minute' : ' scored days') + ', money paid: Helm ' + gbp(sc.oursP) + ' against Solis AI\'s ' + gbp(sc.solisP) + '. ' + (sc.minute ? 'Each day is re-run minute by minute with the real house use, solar, battery and small grid draws; under 10p counts as the same (' + sc.ties + ' days)' : 'Allowing for the battery each left at midnight (refilled at the night rate')
      + (sc.minute ? '' : (sc.endAdjP ? ', ' + (sc.endAdjP >= 0 ? '+' : '-') + gbp(Math.abs(sc.endAdjP)).replace('-', '') + ' for Helm' : '') + ')') + ': Helm ' + (fSave >= 0 ? gbp(fSave) + ' cheaper' : gbp(-fSave) + ' dearer') + (fPct !== null ? ' (' + f1(Math.abs(fPct)) + '%)' : '')
      + ', cheaper on ' + (sc.fairWins !== undefined ? sc.fairWins : sc.wins) + ' days and dearer on ' + (sc.fairLosses !== undefined ? sc.fairLosses : sc.losses) + '. Needs ' + G.minDays + ' days, at least ' + G.minSavePct + '% cheaper overall and cheaper on ' + Math.round(G.minWinShare * 100) + '% of days.' : 'No scored days yet.' });
  g.push({ key: 'solar', state: acc.pvN < 7 ? 'wait' : acc.pvMedErr <= G.solarErrPct ? 'ok' : 'warn', head: 'Solar forecast accurate enough',
    text: acc.pvN ? 'Typical day is ' + Math.round(acc.pvMedErr) + '% out (middle of ' + acc.pvN + ' days, days under 1 kWh left out). Needs ' + G.solarErrPct + '% or better over at least 7 days.' : 'Not enough finished days with a forecast yet.' });
  g.push({ key: 'load', state: acc.ldN < 7 ? 'wait' : acc.ldMedErr <= G.loadErrPct ? 'ok' : 'warn', head: 'House use forecast accurate enough',
    text: acc.ldN ? 'Typical day is ' + Math.round(acc.ldMedErr) + '% out (middle of ' + acc.ldN + ' days). Needs ' + G.loadErrPct + '% or better over at least 7 days.' : 'Not enough finished days yet.' });
  g.push({ key: 'battery', state: !eta ? 'wait' : eta.days >= 7 ? 'ok' : 'wait', head: 'Battery model calibrated',
    text: eta ? 'Learned from ' + eta.days + ' finished days: ' + Math.round(eta.eta * 100) + '% each way, ' + (Math.round(eta.capKwh * 10) / 10) + ' kWh usable. Needs 7 days.' : 'Needs 5 clean finished days to learn the losses, then 7 to pass.' });
  g.push({ key: 'car', state: car.ok ? 'ok' : car.na ? 'warn' : 'wait', head: 'Knows about the car', text: car.text });
  if (car && car.safety) g.push(car.safety);
  var tested = 0; try { tested = Number(PropertiesService.getScriptProperties().getProperty('SCHED_TESTED') || 0); } catch (eca) { tested = 0; }
  g.push({ key: 'control', state: tested ? 'ok' : 'warn', head: 'Can set the inverter\'s schedule', text: tested ? 'Passed in the schedule test: the battery charged in the slot it was given, and stopped at the end.' : 'Built and switched off. On 31 December the inverter did as the gateway told it, but its time slots haven\'t been tested yet: see Inverter schedule on this page.' });
  g.push({ key: 'fallback', state: tested ? 'ok' : 'warn', head: 'Carries on if anything goes wrong', text: 'The schedule is kept in the inverter, so the battery still fills in the cheap hours if the gateway, the server or the broadband is down. You are told when that happens and can change it in the Solis app. Only charging is ever scheduled, so an old schedule can never sell the battery.' });
  return g;
}

/** Car status for the page and the car check. */
function helmCar_(props, now) {
  var seen = String(prop_('ZAPPI_SEEN', '')) === 'true', key = !!String(prop_('ZAPPI_KEY', '') || '').trim(), cp = parseJson_(props.getProperty('CAR_PLAN'), null), fix = props.getProperty(HELMFIX_KEY), fixS = fix && fix !== 'done' ? parseJson_(fix, null) : null;
  if (!key) return { ok: false, na: true, text: 'The zappi is not set up, so the car cannot be seen.', items: [] };
  var items = [];
  items.push({ state: seen ? 'ok' : 'warn', head: 'Inverter\'s view of the car', text: seen ? 'Settings say the inverter now sees the zappi, so nothing is corrected.' : 'The zappi is outside the inverter\'s grid sensor, so the inverter counts whatever goes into the car as export. Helm takes the car\'s charging (from myenergi, hour by hour) out of export, and plans as if selling into the car earns only the import price. Turn "Inverter sees the zappi" on in Settings once the installer moves the sensor.' });
  if (cp && !cp.none) items.push({ state: 'ok', head: 'Tonight', text: 'Expecting ' + cp.kwh + ' kWh into the car (' + cp.basis + '; a usual charging night is ' + cp.usualKwh + ' kWh' + (cp.needKwh !== null && cp.needKwh !== undefined ? '; sized from the car\'s battery through Tessie' : '') + '). Helm will not sell while the car charges, and fills the battery around it. Planned ' + brainAgo_(cp.t, now) + '.' });
  else items.push({ state: 'wait', head: 'Tonight', text: 'Not enough zappi history to learn the usual night yet.' });
  items.push({ state: fix === 'done' ? 'ok' : 'wait', head: 'Past days replayed', text: fix === 'done' ? 'Every day back to late October has been replayed with the car taken out of export.' : fixS ? 'Replaying past days with the car taken out of export: ' + (fixS.total - fixS.left.length) + ' of ' + fixS.total + ' done (overnight, one per reading).' : 'The replay of past days starts tonight at 22:00.' });
  return { ok: !seen && !!(cp && !cp.none), na: false, text: seen ? 'The inverter sees the zappi, so no correction is needed.' : (cp && !cp.none ? 'Takes the car out of export and never plans to sell into it. Tonight: ' + cp.kwh + ' kWh expected (' + cp.basis + ').' : 'Correction on; still learning the car\'s usual night.'), items: items };
}

function getHelm(key) {
  requireView_(key);   // shared with Dad's link too (3 Dec 2026, Billy's request): read-only, it changes nothing
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), gbp = function (p) { return p === null || p === undefined || isNaN(p) ? '' : (p < 0 ? '-£' : '£') + (Math.abs(p) / 100).toFixed(2); };
  // Daily rows (last 28)
  var rows = [], sh = sheet_('Daily'), last = sh.getLastRow();
  if (last > 1) sh.getRange(Math.max(2, last - 119), 1, Math.min(120, last - 1), DAILY_HEAD.length).getValues().forEach(function (r) { var o = {}; DAILY_HEAD.forEach(function (h, i) { o[h] = r[i]; }); o.date = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); rows.push(o); });
  var seen = {}; rows = rows.reverse().filter(function (r) { if (seen[r.date]) return false; seen[r.date] = 1; return true; }).reverse();
  var aiFrom = localDate_(Math.min(now, msOf_(SOLIS_AI_LAST + 'T12:00:00Z') + 86400e3) - 28 * 86400e3), aiRows = helmRealApply_(rows.filter(function (r) { return r.date >= aiFrom && r.date <= SOLIS_AI_LAST; }));   // Solis AI's last four weeks
  rows = rows.filter(function (r) { return r.date >= localDate_(now - 28 * 86400e3); });
  rows = helmRealApply_(rows);   // 21 Dec 2026: what Helm would really have cost (HelmReal.gs)
  // day packs (last 28 days; 21 Dec 2026: read from the last 150 rows, as packs are rewritten out of date order and 41 rows missed most of them)
  var packs = [], dp = sheet_('DayPacks'), dl = dp.getLastRow(), ps = {};
  if (dl >= 2) dp.getRange(Math.max(2, dl - 150), 1, Math.min(151, dl - 1), 3).getValues().forEach(function (r) { var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).replace(/^'/, '').slice(0, 10), p = parseJson_(r[2], null); if (p && ds >= localDate_(now - 28 * 86400e3)) { p.date = ds; ps[ds] = p; } });
  Object.keys(ps).sort().forEach(function (k) { packs.push(ps[k]); });
  var lf0 = null; try { lf0 = lossFit_(); } catch (el) { lf0 = null; }
  var sc = helmScore_(aiRows, packs, (function () { try { return plannerParams_(plannerOverrides_()).etaCharge; } catch (e) { return null; } })()), acc = helmAccuracy_(packs), eta = lf0, car = helmCar_(props, now);
  var sv = null; try { sv = helmSafetyView_(now); } catch (esv) { sv = null; }
  if (sv) {
    var dk = Object.keys(sv.days), nRef = dk.reduce(function (t, d) { return t + sv.days[d].refused; }, 0), nWd = dk.reduce(function (t, d) { return t + sv.days[d].watchdog; }, 0), fresh = sv.latest && now - sv.latest.at < 90 * 60e3;
    car.safety = { key: 'safety', state: !fresh ? 'wait' : nRef || nWd ? 'warn' : 'ok', head: 'Safety checks pass', text: !sv.latest ? 'The read-only safety check starts with the next plan.' : (nRef || nWd ? 'In the last 7 days: ' + nRef + ' plan' + (nRef === 1 ? '' : 's') + ' had a command that would be refused and ' + nWd + ' would have handed back to Solis AI (see Safety below).' : 'Every plan in the last 7 days passed: no command would have been refused and nothing would have handed back.') + ' Needs 14 clean days before control.' };
  }
  // control is judged only on days re-run minute by minute; older days are a rougher estimate
  var scMin = helmScore_(aiRows.filter(function (r) { return r.fair === 'min'; }), packs, null); scMin.minute = true;
  var gates = helmGates_(scMin, acc, eta, car), passed = gates.filter(function (x) { return x.state === 'ok'; }).length;
  var sections = [];
  // scoreboard
  var room = sc.solisP - sc.perfectP, got = room > 1 ? Math.round(sc.saveP / room * 100) : null;
  sections.push({ title: 'Day by day against Solis AI', intro: 'Grid money only (no standing charge). Helm\'s cost is what it would really have been: each day re-run with the real house use, solar, battery and the small amounts always drawn from the grid, so the same actions cost the same. Differences under 10p (25p before 12 December, when there were no minute readings) are too small to be sure of and count as the same. Hindsight is what a perfect run would have cost, knowing the whole day in advance: no plan can beat it. Saved is Helm against Solis AI. Predbat (when shown) is the open-source planner run on the same days with the same forecasts, as a second opinion. ' +
      (sc.n ? 'Over ' + sc.n + ' days: Solis AI ' + gbp(sc.solisP) + ', Helm ' + gbp(sc.oursP) + ', hindsight ' + gbp(sc.perfectP) + '. ' + (got !== null ? (got >= 0 ? 'Of the ' + gbp(room) + ' that could have been saved on Solis AI, Helm saved ' + got + '%.' : 'Hindsight could have saved ' + gbp(room) + ' on Solis AI; Helm cost ' + gbp(-sc.saveP) + ' more instead.') : '') : '') +
      ' Helm is only allowed plans the inverter can carry out (up to 6 charge and 6 export windows a day; holding the battery uses a charge window). Since 2 December every run is priced with the car in view: power sent into the car earns the import price, not the export price.',
    table: (function () {
      var PB = {}; try { lastRows_('Predbat', PREDBAT_HEAD.length, 0).forEach(function (q) { var dq = q[0] instanceof Date ? localDate_(q[0].getTime()) : String(q[0]).slice(0, 10); if (q[1] !== '' && !isNaN(Number(q[1]))) PB[dq] = Number(q[1]); }); } catch (epb) { PB = {}; }
      var rs = sc.rows.slice(-14).reverse(), anyPb = rs.some(function (r) { return PB[r.date] !== undefined; });
      return { cols: ['Day', 'Solis', 'Helm'].concat(anyPb ? ['Predbat'] : []).concat(['Hindsight', 'Saved']), rows: rs.map(function (r) { var so = Number(r.solis_cost_p), ou = Number(r.ours_cost_p), pf = Number(r.perfect_cost_p), d = so - ou;
        return [helmDay_(r.date), gbp(so), gbp(ou)].concat(anyPb ? [PB[r.date] !== undefined ? gbp(PB[r.date]) : ''] : []).concat([gbp(pf), (d >= 0 ? gbp(d) : '-' + gbp(-d))]); }) };
    })() });
  try { var h2v = h2View_(rows); if (h2v) sections.push(h2v); } catch (eh2) { /* optional */ }   // 27 Dec 2026: the challenger (Helm2.gs)
  // forecasts
  sections.push({ title: 'Forecasts against what happened', intro: 'Forecast → actual, whole-day totals, for the forecast the planner was using each half hour (made a few hours ahead). Solar: ' + (acc.pvN ? 'typically ' + Math.round(acc.pvMedErr) + '% out' : 'not enough days') + '. House use: ' + (acc.ldN ? 'typically ' + Math.round(acc.ldMedErr) + '% out' : 'not enough days') + '.',
    table: { cols: ['Day', 'Solar kWh', 'Out', 'Use kWh', 'Out'], rows: acc.days.slice(-14).reverse().map(function (d) { var k = function (f, a) { return f === null ? '' : (Math.round(f * 10) / 10) + '→' + (Math.round(a * 10) / 10); }, e = function (v) { return v === null ? '' : Math.round(v) + '%'; }; return [helmDay_(d.date), k(d.pvF, d.pvA), e(d.pvErr), k(d.ldF, d.ldA), e(d.ldErr)]; }) } });
  // calibrations
  var cal = [];
  try { var RC = learnedRoofCal_(); ['east', 'west'].forEach(function (n) { var r = RC[n]; cal.push({ state: r.days >= 3 ? 'ok' : 'wait', head: n.charAt(0).toUpperCase() + n.slice(1) + ' roof correction', text: r.days ? 'x' + (Math.round(r.cal * 100) / 100) + ' from ' + r.days + ' days of its own string readings.' : 'Waiting for readings.' }); }); } catch (e1) { /* optional */ }
  try { var bl = sheet_('BlendForecasts'), bn = bl.getLastRow(), w = bn >= 2 ? parseJson_(bl.getRange(bn, 7).getValue(), null) : null; if (w) cal.push({ state: 'ok', head: 'Forecast blend', text: 'Open-Meteo weight ' + Math.round((w.om || 0) * 100) + '%' + (w.sc ? ', Solcast ' + Math.round(w.sc * 100) + '%' : '') + (w.ens ? ', ensemble ' + Math.round(w.ens * 100) + '%' : '') + '; Open-Meteo scaled x' + (Math.round((w.calOm || 1) * 100) / 100) + ' from how it has done.' }); } catch (e2) { /* optional */ }
  try { cal.push({ state: 'ok', head: 'Solar caution', text: 'Plans on ' + Math.round(learnedHedge_() * 100) + '% of the forecast sun (checked weekly against real days).' }); } catch (e3) { /* optional */ }
  try { var poB = plannerOverrides_(), bmB = poB.batteryModel; if (bmB) { var ppB = plannerParams_(poB), kB = function (v) { return (Math.round(v * 10) / 10).toFixed(1); };
    cal.push({ state: 'ok', head: 'Battery learned from minute readings', text: 'From ' + bmB.n + ' days (' + Object.keys(bmB.sources || {}).map(function (s) { return bmB.sources[s] + ' ' + (s === 'gateway' ? 'from the gateway' : 'from SolisCloud'); }).join(', ') + '): ' + kB(ppB.capKwh - battKwhAtPct_(ppB, bmB.floorPct || 12)) + ' kWh in the battery from 100% down to its ' + (bmB.floorPct || 12) + '% floor, of which ' + kB(battKwhAtPct_(ppB, 21) - battKwhAtPct_(ppB, bmB.floorPct || 12)) + ' kWh is below 21% (the bottom of the gauge holds two to three times more per 1% than the middle). Plans at ' + Math.round(ppB.etaDischarge * 100) + '% out and ' + Math.round(ppB.etaCharge * 100) + '% in' + (poB.batteryCal && poB.batteryCal.alongCurve ? ' (from ' + poB.batteryCal.n + ' scored days)' : '') + ', plus ' + Math.round((ppB.standbyKw || 0) * 1000) + ' W for the inverter itself.' }); } } catch (ebm) { /* optional */ }
  try { var bc = plannerOverrides_().batteryCal; if (!(plannerOverrides_().batteryModel)) cal.push({ state: bc && bc.etaD ? 'ok' : 'wait', head: 'Battery matched to its gauge', text: bc && bc.etaD ? 'From ' + bc.n + ' days of the real battery gauge: ' + (Math.round(bc.kwhPerPctD * 1000) / 1000) + ' kWh to the house per 1% when draining, ' + (Math.round(bc.kwhPerPctC * 1000) / 1000) + ' kWh in per 1% when charging (' + Math.round(bc.etaD * 100) + '% and ' + Math.round(bc.etaC * 100) + '% at ' + plannerOverrides_().capKwh + ' kWh), floor ' + (bc.floorPct || 11) + '%. Each scored day also uses its own fit.' : 'Learning from the battery gauge: needs 5 scored days' + (bc && bc.floorPct ? ' (floor ' + bc.floorPct + '% already learned)' : '') + '.' }); } catch (ebc) { /* optional */ }
  try { var lf = lossFit_(); cal.push({ state: lf ? 'ok' : 'wait', head: 'Battery and inverter losses', text: lf ? 'Each way ' + Math.round(lf.eta * 100) + '%, usable ' + (Math.round(lf.capKwh * 10) / 10) + ' kWh, standby ' + Math.round(lf.standbyKw * 1000) + ' W, from ' + lf.days + ' days.' : 'Needs 5 clean days.' }); } catch (e4) { /* optional */ }
  try { var po = plannerOverrides_(); cal.push({ state: po.batteryChargeA ? 'ok' : 'wait', head: 'Battery charge and discharge limits', text: po.batteryChargeA ? 'The highest Solis AI has set: charge ' + Math.round(po.batteryChargeA) + ' A (about ' + (Math.round(po.maxChargeKw * 10) / 10) + ' kW), discharge ' + Math.round(po.batteryDischargeA || 0) + ' A (about ' + (Math.round(po.maxDischargeKw * 10) / 10) + ' kW), battery-side amps at ' + BATTERY_V + ' V. Solis AI turns these down and up all day, so Helm uses the highest it has set: the battery\'s real limit.' : 'Not read from the inverter yet; using ' + po.maxChargeKw + ' kW.' });
    cal.push({ state: po.importMaxA ? 'ok' : 'warn', head: 'Grid import limit', text: po.importMaxA ? 'The inverter: ' + po.importMaxA + ' A (about ' + (Math.round(po.importMaxKw * 10) / 10) + ' kW) for the house plus battery charging. The main fuse: ' + (po.supplyMaxA || 80) + ' A (about ' + (Math.round((po.supplyMaxKw || 18.4) * 10) / 10) + ' kW) for everything, the car included.' : 'Not set. Enter the inverter\'s import limit in Settings (Plan assumptions, "Grid import limit").' }); } catch (epo) { /* optional */ }
  try { var es = shEstScale_(); cal.push({ state: es.n >= 2 ? 'ok' : 'wait', head: 'Summerhouse heater estimate', text: es.n ? 'Night x' + (Math.round(es.night * 100) / 100) + ', day x' + (Math.round(es.day * 100) / 100) + ' from ' + es.n + ' measured days.' : 'Learning from 1 December.' }); } catch (e5) { /* optional */ }
  var nd = {}; try { lastRows_('Readings', 2, now - 28 * 86400e3).forEach(function (r) { nd[localDate_(new Date(r[0]).getTime())] = 1; }); } catch (e6) { /* optional */ }
  try { var lbv = parseJson_(props.getProperty('LOAD_BIAS'), null); if (lbv) cal.push({ state: lbv.days >= 2 ? 'ok' : 'wait', head: 'Evening house-use correction', text: 'x' + lbv.r + (lbv.days ? ' (last ' + lbv.days + ' evenings: ' + lbv.actual + ' kWh used, ' + lbv.forecast + ' kWh forecast)' : '') + '. Updated each morning, damped so it settles.' }); } catch (elbv) { /* optional */ }
  try { var xr = xmasRows_(), xy = {}; xr.forEach(function (r) { var y = Number(r.date.slice(0, 4)) - (r.date.slice(5, 7) === '01' ? 1 : 0); xy[y] = (xy[y] || 0) + 1; }); var xk = Object.keys(xy).sort();
    if (xk.length) cal.push({ state: 'ok', head: 'Christmas', text: '21 December to 3 January is kept apart: ordinary days don\'t learn from it. Kept to predict the next one: ' + xk.map(function (y) { return xy[y] + ' of 14 days from ' + y; }).join(', ') + '.' }); } catch (exm) { /* optional */ }
  cal.push({ state: Object.keys(nd).length >= 14 ? 'ok' : 'wait', head: 'House use pattern', text: Object.keys(nd).length + ' days of readings (uses up to 28, recent days counting more, by weekday and half hour).' });
  try { var hf = smHouseFeed_(), HM = { helm: 'Helm\'s own', boost: 'machine learning', nearest: 'the most similar past days', mixed: 'an average of three methods', recent7: 'the last 7 days', recent14: 'the last 14 days', median14: 'the middle of the last 14 days', daytype: 'weekdays and weekends apart', helm_season: 'Helm\'s own with last year\'s season' }, hs = String(prop_('LOAD_SOURCE', 'auto')).toLowerCase();
    if (hf && hf.method) cal.push({ state: 'ok', head: 'House-use method: ' + (hs === 'helm' ? HM.helm : HM[hf.method] || hf.method), text: 'Eight other methods, machine learning included, are tested against Helm\'s own every night on the last 28 days. ' + (hf.method === 'helm' ? 'None has clearly beaten it yet.' : 'This one is winning.') + (hs === 'auto' ? ' Helm switches to a winner by itself.' : '') }); } catch (ehm) { /* optional */ }
  try {
    var gs0 = sheet_('HelmGaps'), gl = gs0.getLastRow(), grows = [];
    if (gl > 1) gs0.getRange(2, 1, gl - 1, HELMGAP_HEAD.length).getValues().forEach(function (r) { var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10); if (ds >= localDate_(now - 45 * 86400e3)) grows.push({ date: ds, helm: Number(r[1]), solarKnown: Number(r[2]), useKnown: Number(r[3]), bothKnown: Number(r[4]), perfect: Number(r[5]) }); });
    var gsp = helmGapSplit_(grows);
    if (!gsp.n) sections.push({ title: 'Where Helm loses money against hindsight', intro: 'Fills in from tonight. Each finished day is replayed three more times, giving Helm the real sun, the real house use, or both, to show which forecast costs it most. Last night\'s day was scored before this was added; the overnight replay (from 22:00) does the past days, one per reading.', items: [] });
    if (gsp.n) {
      var pc = function (v) { return gsp.gap > 1 ? ' (' + Math.round(v / gsp.gap * 100) + '%)' : ''; };
      sections.push({ title: 'Where Helm loses money against hindsight', intro: 'Over ' + gsp.n + ' days Helm cost ' + gbp(gsp.helm) + ' and hindsight ' + gbp(gsp.perfect) + ', a gap of ' + gbp(gsp.gap) + '. Each line is what Helm would have saved if it had known that one thing in advance, everything else the same. The biggest line is what to improve first.',
        items: [
          { state: gsp.solar > gsp.gap * 0.3 ? 'warn' : 'ok', head: 'Solar forecast: ' + gbp(gsp.solar) + pc(gsp.solar), text: 'Helm given the real sun instead of the forecast.' },
          { state: gsp.use > gsp.gap * 0.3 ? 'warn' : 'ok', head: 'House use forecast: ' + gbp(gsp.use) + pc(gsp.use), text: 'Helm given the real house use (heater, cooking, evenings) instead of its forecast.' },
          { state: gsp.planning > gsp.gap * 0.3 ? 'warn' : 'ok', head: 'Planning itself: ' + gbp(gsp.planning) + pc(gsp.planning), text: 'Left over even when Helm knows both: the inverter\'s window limit, how it values battery wear and what is left at midnight, and the caution it plans with.' },
          { state: 'na', head: 'Both together: ' + gbp(gsp.other), text: 'The part that only shows when both forecasts are wrong at once (or overlap between the lines above).' }
        ] });
    }
  } catch (eg2) { /* optional */ }
  var todayPlan = null, evening = null;
  try {
    var pl = sheet_('PlanLatest'), pn = Math.min(Math.max(pl.getLastRow() - 1, 0), 48), prows = [];
    if (pn > 0) prows = pl.getRange(2, 1, pn, 9).getValues().map(function (r) { return { t: msOf_(r[0]), a: String(r[1]), b: Number(r[2]), g: Number(r[3]) || 0, soc: Number(r[4]), load: Number(r[5]), pv: Number(r[6]), imp: Number(r[7]), exp: Number(r[8]) }; }).filter(function (r) { return r.t + 1800e3 > now; });
    helmHoldRule_(prows, plannerParams_(plannerOverrides_()));   // as in the replay: a hold on the cheap rate, or by day when a later export pays for it
    var po1 = plannerOverrides_(), capK = (po1.capKwh || CONFIG.planner.capKwh), cmd1 = helmCommands_(prows, capK, helmLimits_(po1, now, prows, prows.length ? prows[0].soc - prows[0].b * 0.5 : undefined)), wins = cmd1.send;
    var sentR = parseJson_(props.getProperty('HELM_SENT'), null), chR = parseJson_(props.getProperty('HELM_CHANGES'), {});
    if (sentR && sentR.windows) wins = sentR.windows.filter(function (w) { return w.to > now; });   // what would be on the inverter: only rewritten at the point of difference
    var dEnd = dayStartMs_(localDate_(now)) + 86400e3;
    todayPlan = { date: localDate_(now), capKwh: capK, madeAt: prows.length ? prows[0].t : null,
      slots: prows.filter(function (r) { return r.t < dEnd; }).map(function (r) { return { t: r.t, a: r.a, pct: capK ? Math.round(battPctAtKwh_(plannerParams_(po1), r.soc) * 10) / 10 : null, load: Math.round(r.load * 100) / 100, g: Math.round(r.g * 100) / 100, imp: r.imp, exp: r.exp }; }),
      windows: wins.filter(function (w) { return w.from < dEnd; }).map(function (w) { return { kind: w.kind, from: w.from, to: w.to, kw: w.kw, socToPct: w.socToPct }; }) };
    try { var st0 = parseJson_(props.getProperty('STATUS'), null); evening = helmEveningFrom_(prows, st0 && st0.socKwh !== undefined ? Number(st0.socKwh) : null, plannerParams_(po1)); if (evening) evening.statusAt = st0 && st0.time ? new Date(st0.time).getTime() : null; } catch (eev) { evening = null; }
    var hm = function (ms) { return Utilities.formatDate(new Date(ms), CONFIG.tz, 'HH:mm'); };
    sections.push({ title: 'What Helm would send to the inverter now (dry run)', intro: 'The time slots that would be on the inverter now. Helm replans ' + (onServer_() ? 'every 5 minutes from the gateway\'s live reading' : 'every half hour') + ', but only rewrites the inverter at the point where the new plan differs, and only when that point is about to start, so later slots keep adapting until then.' + (sentR && sentR.at ? ' Last rewritten at ' + hm(sentR.at) + (chR.n !== undefined ? ' (' + chR.n + ' time' + (chR.n === 1 ? '' : 's') + ' today)' : '') + '.' : '') + (chR.pendingFrom ? ' The latest plan changes things from ' + hm(chR.pendingFrom) + ': that will be sent then if it still stands.' : '') + ' Nothing is sent: this is to check the plans make sense before Helm is ever allowed to control anything.' + (prows.length ? '' : ' No plan saved yet.'),
      items: wins.length ? wins.map(function (w) { return { state: 'na', head: (w.kind === 'charge' ? 'Charge from the grid ' : w.kind === 'hold' ? 'Hold the battery ' : 'Sell to the grid ') + hm(w.from) + '–' + hm(w.to), text: w.kind === 'hold' ? 'A charge slot at 1 A, so the battery neither charges nor runs the house; the grid carries the house at this price.' : (w.kind === 'charge' ? 'Charge slot at ' + w.amps + ' A (about ' + w.kw + ' kW)' : 'Discharge slot at ' + w.amps + ' A (about ' + w.kw + ' kW)') + (w.socToPct !== null ? ', battery at about ' + w.socToPct + '% by the end.' : '.') }; }) : [{ state: 'ok', head: 'No slots needed', text: 'Helm would leave the inverter on plain self-use for the next 24 hours.' }] });
  } catch (ew) { /* optional */ }
  try { var hv = helmVsInverter_(lastRows_('HelmVsInverter', 9, dayStartMs_(localDate_(now))), parseJson_(props.getProperty('HELM_REPLAN'), null)); if (hv) sections.push(hv); } catch (ehv) { /* optional */ }
  if (sv) {
    var L0 = sv.latest, it = [];
    it.push({ state: 'ok', head: 'Control: ' + (sv.control === 'on' ? 'on' : 'off'), text: sv.control === 'on' ? 'Helm is steering the battery.' : 'Solis AI is in charge. Helm sends nothing to the inverter; the checks below run on what it would send.' });
    if (L0) {
      var lim = L0.limits || {};
      it.push({ state: 'na', head: 'Limits checked', text: 'Battery charge ' + (lim.chargeA ? Math.round(lim.chargeA) + ' A' : 'not read yet') + ', discharge ' + (lim.dischargeA ? Math.round(lim.dischargeA) + ' A' : 'not read yet') + ' (from the inverter), export ' + lim.exportMaxKw + ' kW (DNO), grid import ' + (lim.importMaxA ? lim.importMaxA + ' A' : 'not set') + ', battery kept above ' + lim.socMinPct + '%, at most ' + HELM_SAFE.maxWindowsEach + ' charge and ' + HELM_SAFE.maxWindowsEach + ' sell slots, settings changed at most ' + HELM_SAFE.maxChangesPerDay + ' times a day. Hand back to Solis AI if readings stop for ' + HELM_SAFE.staleReadingMin + ' minutes, SolisCloud fails ' + HELM_SAFE.failsInRow + ' times, the battery falls ' + HELM_SAFE.socBelowMarginPct + ' points below the reserve, or the import limit is passed for ' + HELM_SAFE.importOverMin + ' minutes.' });
      it.push({ state: L0.refuse.length ? 'crit' : 'ok', head: 'Latest plan (' + Utilities.formatDate(new Date(L0.at), CONFIG.tz, 'HH:mm') + '): ' + (L0.refuse.length ? L0.refuse.length + ' command' + (L0.refuse.length === 1 ? '' : 's') + ' would be refused' : 'every command passes'), text: L0.refuse.concat(L0.warn).map(function (x) { return x.what; }).join('. ') || (L0.windows + ' slot' + (L0.windows === 1 ? '' : 's') + ' checked; the slots changed ' + L0.changesToday + ' time' + (L0.changesToday === 1 ? '' : 's') + ' today.') });
      it.push({ state: L0.watchdog.some(function (x) { return x.level === 'handback'; }) ? 'crit' : L0.watchdog.length ? 'warn' : 'ok', head: 'Live system: ' + (L0.watchdog.length ? L0.watchdog.map(function (x) { return x.what; }).join('; ') : 'nothing that would hand back'), text: 'Checked against the latest reading at every plan.' });
    }
    var dl = Object.keys(sv.days).sort().reverse();
    sections.push({ title: 'Safety (read-only)', intro: 'Every half hour the commands Helm would send are checked against every limit, and the live system against the conditions that would hand control back to Solis AI. When control is built the same checks will stop a bad command and hand back on their own. Anything found is emailed once a day.', items: it,
      table: dl.length ? { cols: ['Day', 'Refused', 'Warnings', 'Would hand back'], rows: dl.map(function (d) { var x = sv.days[d]; return [helmDay_(d), x.refused, x.warn, x.watchdog]; }) } : null });
  }
  // the summerhouse heater against the battery, last 7 days (15 Dec 2026, Billy)
  var heat = null;
  try {
    heat = shHeaterBatteryDays_(localDate_(now - 7 * 86400e3), localDate_(now), ps);
    if (evening) evening.heater = heat.filter(function (d) { return d.date === localDate_(now); })[0] || null;
    var hmm = function (m) { return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2); }, k1 = function (v) { return (Math.round(v * 10) / 10).toFixed(1); };
    if (heat.length) sections.push({ title: 'The summerhouse heater and the battery', intro: 'When the heater ran and where its power came from. In the cheap hours it is bought from the grid. At other times it comes from the battery while the battery is above its floor, otherwise from the grid at the day rate. "Of the battery" is the battery\'s share against its usable ' + k1(heat[0].usableKwh) + ' kWh.',
      table: { cols: ['Day', 'Ran', 'Night kWh', 'From battery', 'Of the battery', 'Day-rate grid'], rows: heat.slice().reverse().map(function (d) {
        return [helmDay_(d.date), d.runs.length ? d.runs.map(function (r) { return hmm(r.from) + '–' + hmm(r.to); }).join(', ') : 'off', k1(d.nightKwh), k1(d.battKwh) + (d.unknownKwh > 0.05 ? ' (+' + k1(d.unknownKwh) + ' not yet known)' : ''), Math.round(d.battPct) + '%', k1(d.gridDayKwh)]; }) } });
  } catch (eh) { /* optional */ }
  sections.push({ title: 'What it has calibrated', items: cal });
  sections.push({ title: 'The car', items: car.items });
  try { sections.push(brainSources_(props, now)); } catch (e7) { /* optional */ }
  // what Dad really paid Octopus those days (smart meter, standing charge in, export off), and his share after Billy's car: the Money page's own figures
  var bills = {}; try { (dashHist_(now).log || []).forEach(function (l) { if (l.actual_bill_p !== null && l.dad_p !== undefined) {
    // 21 Dec 2026 (Billy): until Octopus publishes a day, its bill is estimated from the inverter's own import/export plus the grid power that went
    // into the car (the inverter does not see the zappi), and is replaced by the meter's figure when it arrives
    var meter = l.src === 'meter', net = l.actual_bill_p - (l.export_p || 0) + (!meter && l.car && l.car.gridP ? l.car.gridP : 0);
    bills[l.date] = { octP: Math.round(net * 10) / 10, houseP: l.dad_p, src: l.src, est: !meter }; } }); } catch (ebl) { bills = {}; }
  // 21 Dec 2026 (Billy): battery wear as its own column, never added into the money. From the same minute-by-minute run as Helm's cost (HelmReal),
  // so a day Helm would have run like Solis AI shows the same wear too; '–' on days without minute records.
  var wpk = 3; try { wpk = plannerParams_(plannerOverrides_()).wearPencePerKwh || 3; } catch (ewp) { wpk = 3; }
  var hrm = {}; try { hrm = helmRealMap_(); } catch (ehr) { hrm = {}; }
  var dayList = sc.rows.slice(-14).reverse().map(function (r) { return { date: r.date, label: helmDay_(r.date), solisP: Number(r.solis_cost_p), oursP: Number(r.ours_cost_p), perfectP: Number(r.perfect_cost_p), saveP: helmSaveP_(r), fair: r.fair || null, octP: bills[r.date] ? bills[r.date].octP : null, octEst: bills[r.date] ? bills[r.date].est : null, houseP: bills[r.date] ? bills[r.date].houseP : null,
    wearSaveP: hrm[r.date] && hrm[r.date].method === 'min' && hrm[r.date].wear !== null ? Math.round(-hrm[r.date].wear * wpk * 10) / 10 : null }; });
  if (todayPlan && todayPlan.slots.length) dayList.unshift({ date: todayPlan.date, label: 'Today', today: true });
  return { solisAiLast: SOLIS_AI_LAST, askReady: !!askProvider_(), generated: now, name: 'Helm', passed: passed, total: gates.length, gates: gates, sections: sections, days: dayList, todayPlan: todayPlan, evening: evening,
    conf: (function () { try { return confView_(now); } catch (e) { return null; } })(),   // 25 Dec 2026: Confidence.gs
    checks: (function () { try { return dataView_(now); } catch (e) { return null; } })(),   // 24 Dec 2026: DataCheck.gs
    headline: passed === gates.length ? 'Ready to take over' : 'Not ready to take over yet', sub: passed + ' of ' + gates.length + ' checks passed. Helm plans every half hour in the background and controls nothing.' };
}


/** Where Helm lost money that day, saved by scoreDay_: one row per day in HelmGaps (pence, grid money only). */
var HELMGAP_HEAD = ['date', 'helm_p', 'solar_known_p', 'use_known_p', 'both_known_p', 'perfect_p', 'solis_p'];
function helmGapSave_(dateStr, res) {
  var sh = sheet_('HelmGaps'); if (sh.getLastRow() === 0) sh.appendRow(HELMGAP_HEAD);
  var g = res.gaps, row = [dateStr, round_(g.helm, 1), round_(g.solarKnown, 1), round_(g.useKnown, 1), round_(g.bothKnown, 1), round_(res.costP.perfect, 1), round_(res.costP.solis, 1)];
  var last = sh.getLastRow(), at = -1;
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, i) { if (String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10) === dateStr) at = i + 2; });
  sh.getRange(1, 1, 1, 1).setNumberFormat('@');
  if (at > 0) sh.getRange(at, 1, 1, row.length).setValues([row]); else { sh.appendRow(row); sh.getRange(sh.getLastRow(), 1).setNumberFormat('@').setValue(dateStr); }
}

/** Pure: the gap to hindsight split by cause, over days [{helm, solarKnown, useKnown, bothKnown, perfect}]. Each part is what fixing that one thing saves. */
function helmGapSplit_(rows) {
  var t = { n: 0, helm: 0, perfect: 0, solar: 0, use: 0, planning: 0 };
  rows.forEach(function (r) {
    if (![r.helm, r.solarKnown, r.useKnown, r.bothKnown, r.perfect].every(function (v) { return isFinite(v); })) return;
    t.n++; t.helm += r.helm; t.perfect += r.perfect; t.solar += r.helm - r.solarKnown; t.use += r.helm - r.useKnown; t.planning += r.bothKnown - r.perfect;
  });
  t.gap = t.helm - t.perfect; t.other = t.gap - t.solar - t.use - t.planning;
  return t;
}


/**
 * Pure: Helm's live plan turned into the inverter's language (dry run, nothing is sent). rows: [{t, a (GRID_CHARGE|EXPORT|HOLD|...), b (kW, + charging), soc (kWh)}]
 * for the coming half hours. Consecutive charge or hold half hours become one charge window (a hold is a charge window at almost no current: the battery does
 * not discharge inside it), export half hours one discharge window. Current at the battery's nominal 51.2 V. Up to `max` of each kind, earliest first.
 */
/**
 * Pure: what Helm would actually send, from its plan's windows. The inverter takes at most L.maxWindowsEach charge (or hold) and sell slots, and its
 * own export limit caps a sell slot anyway: so a sell slot asks for no more than the export limit plus the house, and when there are too many slots of
 * one kind the smallest (least energy) are left out. Returns { send: [windows], dropped: [windows] }.
 */
/**
 * Pure: the evening selling check (15 Dec 2026, Billy). From Helm's latest plan rows [{t, a, b, g, soc, load, pv, imp, exp}] and the battery now (kWh): what the
 * house will need from the battery until the next cheap window, what is spare above that and the floor, and where Helm would sell it (dearest first:
 * the plan picks the slots). p: planner parameters. Null without a plan or a battery reading.
 */
function helmEveningFrom_(rows, socKwh, p) {
  if (!rows || !rows.length || socKwh === null || socKwh === undefined || isNaN(socKwh)) return null;
  var end = nextCheapStart_(rows), net = 0, sells = [], soldKwh = 0, incomeP = 0, prices = [], i;
  for (i = 0; i < end && i < rows.length; i++) {
    var r = rows[i]; net += (r.load - r.pv) * p.dt; prices.push({ t: r.t, exp: r.exp });
    if (r.b < -0.05 && r.g < -0.05) {
      var k = -r.g * p.dt, last = sells[sells.length - 1]; soldKwh += k; incomeP += k * r.exp;
      if (last && last.to === r.t) { last.to = r.t + 1800e3; last.kwh += k; last.p += k * r.exp; } else sells.push({ from: r.t, to: r.t + 1800e3, kwh: k, p: k * r.exp });
    }
  }
  var need = Math.max(0, net), floor = p.reserveKwh, spare = socKwh - floor - need / p.etaDischarge;
  prices.sort(function (a, b) { return b.exp - a.exp; });
  sells.forEach(function (x) { x.kwh = Math.round(x.kwh * 10) / 10; x.avgP = x.kwh > 0 ? Math.round(x.p / x.kwh * 10) / 10 : null; x.p = Math.round(x.p); });
  return { at: rows[0].t, cheapAt: end < rows.length ? rows[end].t : null, socKwh: Math.round(socKwh * 10) / 10, socPct: Math.round(battPctAtKwh_(p, socKwh)), needKwh: Math.round(need * 10) / 10,
    floorKwh: Math.round(floor * 10) / 10, spareKwh: Math.round(spare * 10) / 10, reserveKwh: p.sellReserveKwh || 0, sells: sells, soldKwh: Math.round(soldKwh * 10) / 10, incomeP: Math.round(incomeP),
    best: prices.slice(0, 3).map(function (x) { return { t: x.t, exp: Math.round(x.exp * 10) / 10 }; }) };
}

function helmCommands_(rows, capKwh, L) {
  var V = typeof BATTERY_V !== 'undefined' ? BATTERY_V : 51.2, max = (L && L.maxWindowsEach) || 6;
  // The inverter's time-of-use slots are clock times that repeat every day, so only the next 24 hours of the 48-hour plan can be put on it: anything later
  // would land on today's clock times. Windows are clipped at 24 hours from the current half hour (later ones go on as the plan rolls forward).
  var t0 = L && L.nowMs ? Math.floor(L.nowMs / 1800e3) * 1800e3 : null;
  var rr = t0 === null ? rows : rows.filter(function (r) { return r.t >= t0 && r.t < t0 + 86400e3; });
  var wins = helmWindows_(rr, capKwh, 999);
  if (!(L && L.raw)) wins = helmSmooth_(wins, rr, L || {}, capKwh);   // 23 Dec 2026 (Billy: smoother, fewer changes)
  wins.forEach(function (w) {
    if (w.kind === 'export' && L && L.exportMaxKw) { var lim = L.exportMaxKw + (L.houseKw || 0); if (w.kw > lim + 0.05) { w.kw = Math.round(lim * 10) / 10; w.amps = Math.round(w.kw * 1000 / V); w.capped = true; } }
    // 11 Dec 2026: a charge slot while the car charges asks only for what fits under the import limit with the house and the car (it used to be refused
    // by the safety check, 31 times 4-9 Dec: one slot spanning car and no-car hours took the full rate from the plan's busiest half hour)
    if (w.kind === 'charge' && L && (L.importMaxKw || L.supplyMaxKw)) {   // 20 Dec 2026: the inverter's limit counts the house only; the car counts against the main fuse. 27 Dec 2026: always, and with the most the house is likely to use (helmPeak_)
      var rest = helmPeak_(w, L, 0), room = Math.min(L.importMaxKw ? L.importMaxKw - rest.inv : 1e9, L.supplyMaxKw ? L.supplyMaxKw - rest.tot : 1e9);
      if (w.kw > room + 0.05) { w.kw = Math.max(0.5, Math.floor(room * 10) / 10); w.amps = Math.round(w.kw * 1000 / V); w.capped = true; }
    }
  });
  [true, false].forEach(function (isExp) {
    var mine = wins.filter(function (w) { return (w.kind === 'export') === isExp; });
    if (mine.length > max) mine.slice().sort(function (a, b) { return a.kw * (a.to - a.from) - b.kw * (b.to - b.from) || a.from - b.from; }).slice(0, mine.length - max).forEach(function (w) { w.drop = true; });
  });
  return { send: wins.filter(function (w) { return !w.drop; }), dropped: wins.filter(function (w) { return w.drop; }) };
}

/**
 * Pure (23 Dec 2026, Billy: "as efficient as possible, and smooth: the plan has too much going on"). The plan's windows as Helm would really set them:
 *  1. The cheap night: every charge and hold window inside the cheap rate becomes one charge window from its start to its last charge, when the plan
 *     fills the battery (95% or more). Same price for every kWh, so charging early and then sitting full costs the same, with one command instead of
 *     charge, hold, charge.
 *  2. A small charge window outside the cheap rate (under 0.5 kW) is left to self-use: that is solar the battery takes anyway.
 *  3. Two windows of the same kind with one half hour between them become one (one command instead of three).
 *  4. A sale is made in the best-priced half hours of its stretch at a set power, and the rest of the stretch becomes self-use. Fewer commands, a better price, and the house is never cut short:
 *     inside a sell window the battery gives only the set power, so a kettle or oven would be bought at the day rate.
 * rows: the plan [{t, a, b, g, load, pv, imp, exp, soc}]; L: {exportMaxKw}. Windows keep {kind, from, to, kw, amps, socToPct}.
 */
/** HELM_LOW_POWER (default on, 23 Dec 2026): the cheap-night charge only as fast as it needs to be (rule 1b in helmSmooth_). */
function helmLowPower_() { return String(prop_('HELM_LOW_POWER', 'on')).toLowerCase() !== 'off'; }

function helmSmooth_(wins, rows, L, capKwh) {
  if (!wins || !wins.length || !rows || !rows.length) return wins || [];
  var V = typeof BATTERY_V !== 'undefined' ? BATTERY_V : 51.2, H = 1800e3, at = {}, minImp = 1e9;
  rows.forEach(function (r, i) { at[r.t] = Object.assign({}, r, { socStart: i ? rows[i - 1].soc : (L.socNowKwh !== undefined ? L.socNowKwh : NaN) }); if (r.imp < minImp) minImp = r.imp; });
  var cheap = function (t) { var r = at[t]; return !!r && r.imp <= minImp * 1.02 + 0.01; };
  var allCheap = function (w) { for (var t = w.from; t < w.to; t += H) if (!cheap(t)) return false; return true; };
  var mk = function (kind, from, to, kw, socToPct) { kw = Math.round(kw * 10) / 10; return { kind: kind, from: from, to: to, kw: kw, amps: kind === 'hold' ? 1 : Math.round(kw * 1000 / V), socToPct: socToPct }; };
  var out = wins.map(function (w) { return Object.assign({}, w); }).sort(function (a, b) { return a.from - b.from; });
  // 1. the cheap night
  var res = [], i = 0;
  while (i < out.length) {
    var w = out[i];
    if ((w.kind === 'charge' || w.kind === 'hold') && allCheap(w)) {
      var j = i, run = [w];
      while (j + 1 < out.length && (out[j + 1].kind === 'charge' || out[j + 1].kind === 'hold') && out[j + 1].from === out[j].to && allCheap(out[j + 1])) { j++; run.push(out[j]); }
      var ch = run.filter(function (x) { return x.kind === 'charge'; }), lastC = ch[ch.length - 1];
      if (ch.length && run.length > 1 && lastC.socToPct !== null && lastC.socToPct >= 95) {
        var kwMax = Math.max.apply(null, ch.map(function (x) { return x.kw; })), from = run[0].from, to = run[run.length - 1].to;
        // 1b (23 Dec 2026, from Predbat's low-power charging): charge only as fast as needed to be full 30 minutes before the cheap rate ends, with a
        // fifth to spare. Same price per kWh; it leaves the main fuse clear for the cars overnight and is gentler on the battery.
        if (L.lowPower && capKwh && at[from] && isFinite(at[from].socStart)) {
          var needKwh = Math.max(0, (lastC.socToPct / 100) * capKwh - at[from].socStart), hrs = (to - from) / 3600e3 - 0.5, eta = L.etaCharge || 0.92;
          if (hrs >= 1) kwMax = Math.min(kwMax, Math.max(1.5, needKwh / eta / hrs * 1.2));
        }
        res.push(mk('charge', from, to, kwMax, lastC.socToPct));
        i = j + 1; continue;
      }
    }
    res.push(w); i++;
  }
  // 2. small charge windows outside the cheap rate
  res = res.filter(function (w) { return !(w.kind === 'charge' && w.kw < 0.5 && !allCheap(w)); });
  // 4. every sale -> the battery's share of it sold in the best-priced half hours of that stretch, at the most the export limit leaves beside the solar
  // (24 Dec 2026, from a year of real days: a window holds one power, and it was given the most the plan wanted anywhere in it. On summer evenings that sold
  // hard at 15p as well as at 23p. It used to be done for sales under 2 kW only.)
  var exMax = Math.max(0.5, L.exportMaxKw || 6), out4 = [];
  res.forEach(function (w) {
    if (w.kind !== 'export') { out4.push(w); return; }
    var sl = []; for (var t = w.from; t < w.to; t += H) if (at[t]) sl.push(at[t]);
    var house = function (r) { return Math.max(0, (r.load || 0) - (r.pv || 0)); }, room = function (r) { return Math.max(0, exMax - Math.max(0, (r.pv || 0) - (r.load || 0))); };
    var X = sl.reduce(function (a, r) { return a + Math.max(0, Math.min(-(r.g || 0), -(r.b || 0))) * 0.5; }, 0), best = null;
    if (!sl.length || X < 0.3) return;   // almost nothing sold: self-use does the same
    for (var k = 0; k < sl.length; k++) {
      var left = X, got = 0, q = k, kw = 0;
      for (; q < sl.length && left > 1e-6; q++) { var e = Math.min(left, room(sl[q]) * 0.5); left -= e; got += e * sl[q].exp; kw += e / 0.5 + house(sl[q]); }
      if (left > 0.05 * X && best) break;   // not enough of the stretch left to sell it all
      if (!best || got > best.got + 1e-9) best = { from: k, n: Math.max(1, q - k), got: got, kw: kw };
    }
    out4.push(mk('export', sl[best.from].t, sl[best.from].t + best.n * H, Math.min(w.kw >= 2 ? Math.max(w.kw, exMax) : 99, best.kw / best.n), w.socToPct));
  });
  res = out4;
  // 3. bridge one half hour between windows of the same kind
  var out3 = [];
  res.forEach(function (w) {
    var p = out3[out3.length - 1];
    if (p && p.kind === w.kind && w.from - p.to === H && w.kind !== 'hold') { p.to = w.to; p.kw = Math.max(p.kw, w.kw); p.amps = Math.round(p.kw * 1000 / V); p.socToPct = w.socToPct; return; }
    out3.push(w);
  });
  return out3;
}

function helmWindows_(rows, capKwh, max) {
  var out = [], cur = null, V = typeof BATTERY_V !== 'undefined' ? BATTERY_V : 51.2;
  rows.forEach(function (r) {
    var kind = r.a === 'GRID_CHARGE' ? 'charge' : r.a === 'EXPORT' ? 'export' : r.a === 'HOLD' ? 'hold' : null;
    if (kind && cur && cur.kind === kind && cur.to === r.t) { cur.to = r.t + 1800e3; cur.kw = Math.max(cur.kw, Math.abs(r.b)); cur.socTo = r.soc; return; }
    if (cur) out.push(cur);
    cur = kind ? { kind: kind, from: r.t, to: r.t + 1800e3, kw: Math.abs(r.b), socTo: r.soc } : null;
  });
  if (cur) out.push(cur);
  var n = { charge: 0, export: 0 };
  return out.filter(function (w) { var k = w.kind === 'export' ? 'export' : 'charge'; n[k]++; return n[k] <= (max || 6); }).map(function (w) {
    return { kind: w.kind, from: w.from, to: w.to, kw: Math.round(w.kw * 10) / 10, amps: w.kind === 'hold' ? 1 : Math.round(w.kw * 1000 / V), socToPct: capKwh ? Math.round(w.socTo / capKwh * 100) : null };
  });
}

/** Pure: today's 5-minute re-plans (HelmVsInverter rows, oldest first) -> a Helm page section: how often Helm's battery choice for now matched
 *  what the battery actually did under Solis AI, and the latest differences. Battery: charging above 0.2 kW, giving below -0.2 kW, else idle. */
function helmVsInverter_(rows, last) {
  if (!rows || !rows.length) return null;
  var dir = function (v) { v = Number(v); return !isFinite(v) ? null : v > 0.2 ? 'charging' : v < -0.2 ? 'giving' : 'idle'; };
  var n = 0, same = 0, diffs = [];
  rows.forEach(function (r) { var h = dir(r[3]), a = dir(r[7]); if (!h || !a) return; n++; if (h === a) same++; else diffs.push({ t: new Date(r[0]).getTime(), h: h, a: a, soc: r[1] }); });
  if (!n) return null;
  var hm = function (ms) { return Utilities.formatDate(new Date(ms), CONFIG.tz, 'HH:mm'); }, pct = Math.round(same / n * 100);
  // the differences as stretches (one line per run of the same difference), newest first
  var runs = []; diffs.forEach(function (d) { var L = runs[runs.length - 1]; if (L && L.h === d.h && L.a === d.a && d.t - L.to <= 6 * 60e3) L.to = d.t; else runs.push({ from: d.t, to: d.t, h: d.h, a: d.a, soc: d.soc }); });
  return { title: 'Helm against Solis AI today (every 5 minutes)', intro: 'Each re-plan compares what Helm would do with the battery now against what it actually did under Solis AI. ' + n + ' check' + (n === 1 ? '' : 's') + ' today: the same ' + pct + '% of the time.' + (last && last.at ? ' Last re-plan ' + hm(last.at) + '.' : '') + ' Nothing is sent to the inverter.',
    items: runs.slice(-6).reverse().map(function (x) { return { state: 'na', head: hm(x.from) + (x.to > x.from ? '–' + hm(x.to) : ''), text: 'Helm: battery ' + x.h + '. Solis AI: battery ' + x.a + ' (battery at ' + x.soc + '%).' }; }).concat(runs.length ? [] : [{ state: 'ok', head: 'No differences yet', text: 'Helm and Solis AI have done the same with the battery all day.' }]) };
}

