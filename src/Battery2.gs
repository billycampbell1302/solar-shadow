/**
 * Would a second battery pay? (23 Dec 2026, Bob asked Generate & Store; Billy asked for it in the app.)
 *
 * Quote (James Breakell, Generate & Store, 21 Dec 2026): a second 16 kWh battery with the parallel box, fitted, £2,525.50, no VAT if installed
 * before the end of March 2027 (5% after). The inverter stays the same 8 kW, so charging and discharging stay at 7.5 kW; the cheap window
 * (00:30-05:30) can put about 37 kWh in, enough to fill both.
 *
 * Each finished day is replayed twice with Helm's own planner, on what really happened that day (sun, house use, the car, prices as they were
 * known): once with today's battery and once with two. Both runs use the same simple battery (energy straight from the planner's capacity, the
 * learned efficiency, the same floor), so the difference is only the second battery. Costs are cash plus wear (3p/kWh), and energy left at the end
 * of the day is valued at what it would cost to put back, so a run that keeps more in reserve is not marked down.
 *
 * Server only (each day takes a minute or two): battery2Tick every 15 minutes fills one missing day out of the last 60.
 */
var BATT2 = { priceP: 252550, priceLabel: '£2,525.50 fitted (no VAT before the end of March 2027)', lifeYears: 10, days: 60 };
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
  if (!days.length) return 'up to date';
  var d = days[0], r = null;
  try { r = battery2Day_(d); } catch (e) { log_('WARN', 'Second battery ' + d + ': ' + String(e.message).slice(0, 120)); }
  var rd = function (v, k) { return Math.round(v * Math.pow(10, k)) / Math.pow(10, k); };
  sh.appendRow(r ? [d, rd(r.oneP, 1), rd(r.twoP, 1), rd(r.savedP, 1), rd(r.oneDis, 2), rd(r.twoDis, 2), new Date().toISOString()] : [d, '', '', '', '', '', new Date().toISOString()]);
  return d + (r ? ': ' + rd(r.savedP, 1) + 'p' : ': no readings');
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
  var sh = sheet_('Battery2'), rows = [];
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().forEach(function (r) {
    if (r[3] === '' || r[3] === null) return;
    rows.push({ date: r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10), oneP: Number(r[1]), twoP: Number(r[2]), savedP: Number(r[3]), oneDis: Number(r[4]), twoDis: Number(r[5]) });
  });
  var s = battery2Summary_(rows, BATT2.priceP, BATT2.lifeYears);
  s.priceP = BATT2.priceP; s.priceLabel = BATT2.priceLabel; s.lifeYears = BATT2.lifeYears;
  return s;
}
