/**
 * Would a second battery pay? (23 Dec 2026, Bob asked Generate & Store; Billy asked for it in the app.)
 *
 * Quote (James Breakell, Generate & Store, 21 Dec 2026): a second 16 kWh battery with the parallel box, fitted, £2,525.50, no VAT if installed
 * before the end of March 2027 (5% after). The inverter stays the same 8 kW, so charging and discharging stay at 7.5 kW; the cheap window
 * (00:30-05:30) can put about 37 kWh in, enough to fill both.
 *
 * Each finished day is replayed twice with Helm's own planner, on what really happened that day (sun, house use, the car, prices as they were
 * known): once with today's battery and once with two. Both runs use the same simple battery (energy straight from the planner's capacity, the
 * learned efficiency, the same floor), so the difference is only the second battery. Energy left at the end of the day is valued at what it would
 * cost to put back, so a run that keeps more in reserve is not marked down. The planner counts 3p/kWh of wear when it decides, but every figure shown
 * is money only; the extra kWh through the batteries are shown apart (Billy: wear is never part of the money).
 *
 * Server only (each day takes a minute or two): battery2Tick every 15 minutes fills one missing day out of the last 60.
 *
 * The year ahead (battery2Year_, 23 Dec 2026, Billy: "take into account the time of year"): the real days so far are all winter, so each of the next
 * 12 months is also played out on typical days. Each month's solar and house use per day come from the tariff projection's month model
 * (projModel_: this house's own days blended with a UK seasonal shape, the one source for those figures), on dull, normal and bright days
 * (PROJ_WEATHER). The time-of-day shapes come from the last 14 real days: house use, the export prices (Agile Outgoing), and the cars, taken as
 * charging every night at the size of an average charging night so far (Billy: both cars will charge most days). Solar follows the sun's day
 * length in that month. Helm's planner plays each typical day with one battery and with two, knowing the day (the same for both), with the car
 * charger, the 80 A main fuse, the inverter's 60 A and the 6 kW export limit all as in the live plan.
 *
 * Corrected 23 Dec 2026, after the first version said "not at this price" (about £224 a year):
 *  - the month model had ignored every recorded day (Projection.gs), and used a southern-England solar shape;
 *  - the inverter's 6 selling slots a day were counted over the three days each typical day is played for, so with two batteries most sales were refused;
 *  - December's export prices were used all year. Each month now uses what Agile Outgoing really paid that month (AgileMonths), last year and the year
 *    before, for a range.
 * Checked against a separate half-hour-by-half-hour run of two real years (satellite sunshine on Dad's roofs, real prices): £376 a year at December
 * 2025 to November 2026 prices and £265 at the year before's; this gives £330 and £202, a little low because average days hide price spikes.
 */
var BATT2 = { priceP: 252550, priceLabel: '£2,525.50 fitted (no VAT before the end of March 2027)', lifeYears: 10, days: 60, v: 3 };   // v: raise it when the year-ahead sum changes, so a saved one is worked out again
var BATT2_HEAD = ['date', 'one_p', 'two_p', 'saved_p', 'one_dis_kwh', 'two_dis_kwh', 'made'];

/** One day's pair of replays. Returns null when the day has no usable readings. */
function battery2Day_(dateStr) {
  var start = dayStartMs_(dateStr), inp = dayInputs_(start, nextDayStartMs_(start)), slots = inp.act.slots;
  if (!slots.length || inp.act.socPct[0] === null) return null;
  var fc = makeForecastAt_(inp.snaps, slots, inp.ctx);
  var one = Object.assign({}, plannerOverrides_(), { gaugeCurve: null, batteryModel: null, windows: INVERTER_WINDOWS });
  var p1 = plannerParams_(one), cap = p1.capKwh, two = Object.assign({}, one, { capKwh: cap * 2 });
  var sb = p1.standbyKw || 0, sim = sb ? slots.map(function (x) { return Object.assign({}, x, { load: x.load + sb }); }) : slots;
  var frac = inp.act.socPct[0] / 100;
  var minImp = sim.reduce(function (m, s) { return Math.min(m, s.imp); }, 1e9);
  var run = function (over, c) {
    var s0 = frac * c, r = replayMPC(sim, s0, over, fc.at), prev = s0, dis = 0;
    r.rows.forEach(function (x) { if (x.soc < prev) dis += prev - x.soc; prev = x.soc; });
    return { costP: r.costP - (r.socEnd - s0) * minImp / (p1.etaCharge * p1.etaDischarge), dis: dis };
  };
  var a = run(one, cap), b = run(two, cap * 2);
  return { date: dateStr, oneP: a.costP, twoP: b.costP, savedP: a.costP - b.costP, oneDis: a.dis, twoDis: b.dis };
}

/** Server: fill the newest missing finished day (one per call). */
function battery2Tick() {
  if (!onServer_()) return 'server only';
  var sh = sheet_('Battery2');
  if (sh.getLastRow() < 1) sh.appendRow(BATT2_HEAD);
  var have = {}; if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = true; });
  var dsh = sheet_('Daily'), dl = dsh.getLastRow(); if (dl < 2) return 'no days';
  var today = localDate_(new Date().getTime());
  var days = dsh.getRange(2, 1, dl - 1, 1).getValues().map(function (r) { return r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); })
    .filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d) && d < today && !have[d]; }).sort().reverse().slice(0, BATT2.days);
  var lim = new Date(today + 'T00:00:00Z').getTime() - BATT2.days * 864e5;
  days = days.filter(function (d) { return Date.parse(d + 'T00:00:00Z') >= lim; });
  // what export really paid each month of the last two years, a few months a run until all are held
  try { var am = agileMonthsFill_(new Date().getTime(), 4); if (am) return 'export prices: ' + am + ' month' + (am === 1 ? '' : 's') + ' added'; } catch (eam) { log_('WARN', 'Export prices by month: ' + String(eam.message).slice(0, 120)); }
  var yr = parseJson_(PropertiesService.getScriptProperties().getProperty('BATT2_YEAR'), null);
  if (!yr || yr.v !== BATT2.v || localDate_(Date.parse(yr.made)) !== today) {
    try { var y = battery2Year_(new Date().getTime()); if (y) { PropertiesService.getScriptProperties().setProperty('BATT2_YEAR', JSON.stringify(y)); return 'year: ' + Math.round(y.yearP) + 'p'; } }
    catch (ey) { log_('WARN', 'Second battery, year ahead: ' + String(ey.message).slice(0, 120)); PropertiesService.getScriptProperties().setProperty('BATT2_YEAR', JSON.stringify({ v: BATT2.v, made: new Date().toISOString(), error: String(ey.message).slice(0, 120) })); }
  }
  // the same year at the year before's export prices, once a week: the low end of the range
  var lo = parseJson_(PropertiesService.getScriptProperties().getProperty('BATT2_YEAR_LOW'), null);
  if ((!lo || lo.v !== BATT2.v || new Date().getTime() - Date.parse(lo.made) > 7 * 86400e3) && agileMonths_(1).every(Boolean)) {
    try { var y1 = battery2Year_(new Date().getTime(), 1); if (y1) { PropertiesService.getScriptProperties().setProperty('BATT2_YEAR_LOW', JSON.stringify(y1)); return 'year before: ' + Math.round(y1.yearP) + 'p'; } }
    catch (ey1) { log_('WARN', 'Second battery, year before: ' + String(ey1.message).slice(0, 120)); PropertiesService.getScriptProperties().setProperty('BATT2_YEAR_LOW', JSON.stringify({ v: BATT2.v, made: new Date().toISOString(), error: String(ey1.message).slice(0, 120) })); }
  }
  if (!days.length) return 'up to date';
  var d = days[0], r = null;
  try { r = battery2Day_(d); } catch (e) { log_('WARN', 'Second battery ' + d + ': ' + String(e.message).slice(0, 120)); }
  var rd = function (v, k) { return Math.round(v * Math.pow(10, k)) / Math.pow(10, k); };
  sh.appendRow(r ? [d, rd(r.oneP, 1), rd(r.twoP, 1), rd(r.savedP, 1), rd(r.oneDis, 2), rd(r.twoDis, 2), new Date().toISOString()] : [d, '', '', '', '', '', new Date().toISOString()]);
  return d + (r ? ': ' + rd(r.savedP, 1) + 'p' : ': no readings');
}

/** Pure: hours of daylight in the middle of month m (0-11) at latitude lat, and the solar-noon hour (UTC). */
function battery2Daylight_(m, lat) {
  var doy = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349][m], dec = 23.44 * Math.sin(2 * Math.PI * (284 + doy) / 365) * Math.PI / 180, phi = lat * Math.PI / 180;
  var c = -Math.tan(phi) * Math.tan(dec); c = Math.max(-1, Math.min(1, c));
  return { hours: 2 * Math.acos(c) * 12 / Math.PI, noonUtc: 12 - 0.74 / 15 };   // Tiptree, 0.74 E
}

/** Pure: 48 half-hour solar kW for a day of `kwh` (a sine over the daylight hours, in UTC slots). */
function battery2SolarShape_(kwh, m, lat) {
  var D = battery2Daylight_(m, lat), rise = D.noonUtc - D.hours / 2, set = D.noonUtc + D.hours / 2, w = [], tot = 0;
  for (var i = 0; i < 48; i++) {
    var a = Math.max(rise, i / 2), b = Math.min(set, i / 2 + 0.5), v = 0;
    if (b > a) v = (Math.cos(Math.PI * (a - rise) / D.hours) - Math.cos(Math.PI * (b - rise) / D.hours)) * D.hours / Math.PI;   // integral of sin over the slot
    w.push(v); tot += v;
  }
  return w.map(function (v) { return tot > 0 ? v / tot * kwh / 0.5 : 0; });   // kW
}

/** Pure: the same in clock time: from April to October the clocks are an hour on, so the sun's half hours move two slots later against the prices. */
function battery2SolarLocal_(kwh, m, lat) {
  var s = battery2SolarShape_(kwh, m, lat); if (m < 3 || m > 9) return s;
  return [0, 0].concat(s.slice(0, 46));
}

/** Pure: shapes from real slot days [[48 slots]]: house use per kWh of the day, export price, import price, and the cars on a charging night (kW). */
function battery2Shapes_(days) {
  var L = [], E = [], I = [], C = [], n = 0, nc = 0, i;
  for (i = 0; i < 48; i++) { L.push(0); E.push(0); I.push(0); C.push(0); }
  days.forEach(function (d) {
    var tot = d.reduce(function (a, s) { return a + s.load * 0.5; }, 0), car = d.reduce(function (a, s) { return a + (s.car || 0) * 0.5; }, 0);
    if (tot < 1) return; n++;
    d.forEach(function (s, k) { L[k] += s.load * 0.5 / tot; E[k] += s.exp; I[k] += s.imp; });
    if (car > 2) { nc++; d.forEach(function (s, k) { C[k] += s.car || 0; }); }
  });
  if (!n) return null;
  return { load: L.map(function (v) { return v / n; }), exp: E.map(function (v) { return v / n; }), imp: I.map(function (v) { return v / n; }),
    car: C.map(function (v) { return nc ? v / nc : 0; }), carKwh: nc ? C.reduce(function (a, v) { return a + v * 0.5; }, 0) / nc : 0, days: n, carNights: nc };
}

/** One typical day played with Helm's planner knowing the day, for capacity cap: {cashP: money that day with the energy left valued, disKwh: energy out of
 *  the battery}. The day is played three times over and the middle one is read, so the start level does not matter; the inverter's slots are per day. */
function battery2TypicalDay_(day, over, cap, eta2, minImp) {
  if (over.windows) over = Object.assign({}, over, { windows: { charge: over.windows.charge * 3, discharge: over.windows.discharge * 3 } });
  var slots = [], k; for (var r = 0; r < 3; r++) for (k = 0; k < 48; k++) slots.push(Object.assign({}, day[k], { t: day[k].t + r * 864e5 }));
  var p = plannerParams_(over), s0 = cap * (p.reserveFrac || 0.11);
  var res = replayMPC(slots, s0, over, function (j) { return slots.slice(j, j + 96); });
  var cash = 0, dis = 0, a = res.rows[47].soc, b = res.rows[95].soc, prev = a;
  for (k = 48; k < 96; k++) { var out = Math.max(0, prev - res.rows[k].soc); dis += out; cash += res.rows[k].costP - out * p.wearPencePerKwh; prev = res.rows[k].soc; }
  return { cashP: cash - (b - a) * minImp / eta2, disKwh: dis };
}

/** The next 12 months, one battery against two, on typical days. yearsBack: 0 = each month's newest real export prices, 1 = the year before's. */
function battery2Year_(nowMs, yearsBack) {
  var days = [];
  for (var k = 1; k <= 28 && days.length < 14; k++) {
    var d = localDate_(nowMs - k * 864e5), st = dayStartMs_(d); if (xmasDay_(d)) continue;   // ordinary days (Christmas.gs)
    try { var inp = dayInputs_(st, nextDayStartMs_(st)); if (inp.act.slots.length >= 46) days.push(inp.act.slots.slice(0, 48)); } catch (e) { /* skip that day */ }
  }
  var sh = battery2Shapes_(days); if (!sh) return null;
  var model = projModel_(projDaily_(nowMs), nowMs);
  var one = Object.assign({}, plannerOverrides_(), { gaugeCurve: null, batteryModel: null, windows: INVERTER_WINDOWS }); delete one.robust;
  var p1 = plannerParams_(one), cap = p1.capKwh, two = Object.assign({}, one, { capKwh: cap * 2 }), eta2 = p1.etaCharge * p1.etaDischarge;
  var minImp = Math.min.apply(null, sh.imp), lat = CONFIG.lat || 51.80, out = [], yearP = 0, one1 = 0, two1 = 0, EX = agileMonths_(yearsBack || 0), real = 0;
  var car = sh.car.map(function (v, i) { return sh.imp[i] <= minImp * 1.02 ? v : 0; });   // the cars charge in the cheap window; a car still on at 05:30 one night is not a reason to buy a battery
  model.months.slice(0, 12).forEach(function (mm) {
    var m = Number(mm.ym.slice(5, 7)) - 1, t0 = Date.UTC(Number(mm.ym.slice(0, 4)), m, 15), saved = 0, d1 = 0, d2 = 0, ex = EX[m] || sh.exp; if (EX[m]) real++;
    PROJ_WEATHER.forEach(function (w) {
      var pv = battery2SolarLocal_(mm.pv * w.k, m, lat);
      var day = []; for (var i = 0; i < 48; i++) day.push({ t: t0 + i * 1800e3, load: sh.load[i] * mm.load / 0.5, pv: pv[i], imp: sh.imp[i], exp: ex[i], car: car[i] });
      var a = battery2TypicalDay_(day, one, cap, eta2, minImp), b = battery2TypicalDay_(day, two, cap * 2, eta2, minImp);
      saved += w.w * (a.cashP - b.cashP); d1 += w.w * a.disKwh; d2 += w.w * b.disKwh;
    });
    yearP += saved * mm.days; one1 += d1 * mm.days; two1 += d2 * mm.days;
    out.push({ ym: mm.ym, days: mm.days, pvKwh: Math.round(mm.pv * 10) / 10, loadKwh: Math.round(mm.load * 10) / 10, savedP: Math.round(saved * 10) / 10 });
  });
  return { v: BATT2.v, made: new Date(nowMs).toISOString(), months: out, yearP: Math.round(yearP), oneKwh: Math.round(one1), twoKwh: Math.round(two1), realMonths: real, days: model.daysObserved, loadShape: model.loadShape, carKwhNight: Math.round(sh.carKwh * 10) / 10, carNights: sh.carNights, shapeDays: sh.days };
}

/** Pure: the verdict from the replayed days [{date, savedP, oneDis, twoDis}]. */
function battery2Summary_(rows, priceP, lifeYears) {
  var ok = rows.filter(function (r) { return isFinite(r.savedP); }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  if (!ok.length) return { n: 0 };
  var tot = ok.reduce(function (a, r) { return a + r.savedP; }, 0), avg = tot / ok.length, year = avg * 365, payback = year > 0 ? priceP / year : null;
  var sorted = ok.map(function (r) { return r.savedP; }).sort(function (a, b) { return a - b; }), med = sorted[Math.floor(sorted.length / 2)];
  var extraDis = ok.reduce(function (a, r) { return a + (r.twoDis - r.oneDis); }, 0) / ok.length;
  var months = {}; ok.forEach(function (r) { months[r.date.slice(0, 7)] = true; });
  var verdict = payback === null ? 'no' : payback <= lifeYears * 0.6 ? 'yes' : payback <= lifeYears ? 'maybe' : 'no';
  return { n: ok.length, from: ok[0].date, to: ok[ok.length - 1].date, avgP: avg, medianP: med, yearP: year, paybackYears: payback, extraDisKwh: extraDis,
    months: Object.keys(months).length, verdict: verdict, days: ok.slice(-31) };
}

/** For the app (anyone with the link): the second-battery verdict. */
function getBattery2(key) {
  requireView_(key);
  var sh = sheet_('Battery2'), rows = [], wear = 3; try { wear = plannerParams_(plannerOverrides_()).wearPencePerKwh || 3; } catch (ew) { wear = 3; }
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().forEach(function (r) {
    if (r[3] === '' || r[3] === null) return;
    rows.push({ date: r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10), oneP: Number(r[1]), twoP: Number(r[2]), savedP: Number(r[3]) + (Number(r[5]) - Number(r[4])) * wear, oneDis: Number(r[4]), twoDis: Number(r[5]) });   // the sheet's saving is after wear; shown as money only
  });
  var s = battery2Summary_(rows, BATT2.priceP, BATT2.lifeYears);
  var yr = parseJson_(PropertiesService.getScriptProperties().getProperty('BATT2_YEAR'), null);
  if (yr && yr.months && yr.v === BATT2.v) { s.year = yr; s.paybackYears = yr.yearP > 0 ? BATT2.priceP / yr.yearP : null; s.verdict = s.paybackYears === null ? 'no' : s.paybackYears <= BATT2.lifeYears * 0.6 ? 'yes' : s.paybackYears <= BATT2.lifeYears ? 'maybe' : 'no'; }
  var lo = parseJson_(PropertiesService.getScriptProperties().getProperty('BATT2_YEAR_LOW'), null);
  if (s.year && lo && lo.months && lo.v === BATT2.v) { s.low = { yearP: lo.yearP, paybackYears: lo.yearP > 0 ? BATT2.priceP / lo.yearP : null }; }
  s.priceP = BATT2.priceP; s.priceLabel = BATT2.priceLabel; s.lifeYears = BATT2.lifeYears;
  return s;
}
