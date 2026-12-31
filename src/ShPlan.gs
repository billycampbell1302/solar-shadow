/**
 * ShPlan.gs - the summerhouse heating plan, and (only when SH_CONTROL is "on") the app setting the heater's target temperature to follow it.
 *
 * This is the ONE place the app changes anything. It can only set the target temperature (temp_set) of the ONE configured heater,
 * between 5 and 25 C, and switch that heater between Comfort and Anti-frost, through the lock in Summerhouse.gs.
 * When the heater lists an Anti-frost mode, the "off" parts of the plan use it (it heats only if the room falls to about 7 C) instead of
 * holding the heater's lowest setting (12 C) on battery power. Nothing else in the house, the inverter, the car or the charger is ever switched.
 *
 * The plan (from the heat model fitted to the summerhouse readings, 30 Nov 2026):
 *   working days (Mon-Fri, not bank holidays or days listed in SH_DAYS_OFF):
 *     00:30-05:30  soak: 24 C (the heater simply runs the whole cheap window), or 22 C when the forecast night low is 8 C or more
 *     05:30-07:00  10 C (coast; nobody is in and power is full price)
 *     07:00-12:00  19 C (SH_MORNING_C)
 *     12:00-17:00  16 C (SH_AFTERNOON_C): stored heat, sun and people keep it near 18-19 C
 *     17:00-24:00  10 C frost protection
 *   other days: 10 C all day.
 * The app checks the heater at every reading (10 minutes) and sets it back to the plan's temperature if it differs.
 * Tomorrow's plan is fixed at 6pm the evening before (from the forecast then) and shown in the app.
 */
var SH_BLOCKS = [
  { from: 0, to: 0.5, kind: 'off', name: 'Before the cheap rate' },
  { from: 0.5, to: 5.5, kind: 'soak', name: 'Night soak on the cheap rate' },
  { from: 5.5, to: 7, kind: 'off', name: 'Coasting (nobody in, power at full price)' },
  { from: 7, to: 12, kind: 'morning', name: 'Morning' },
  { from: 12, to: 17, kind: 'afternoon', name: 'Afternoon (heater only tops up)' },
  { from: 17, to: 24, kind: 'off', name: 'Frost protection' }
];
/**
 * Pure: the same day on another tariff's cheap hours (24 Dec 2026, Deals.gs). The soak keeps to 5 hours at most and ends when the cheap hours do, so the least heat is
 * lost before 07:00. win: [from, to] hours of the longest cheapest stretch. Hours that don't end between 04:00 and 07:00, or under 3 of them, leave Go's 00:30 to 05:30.
 */
function shBlocksFor_(win) {
  if (!win || !(win[1] >= 4 && win[1] <= 7)) return SH_BLOCKS;
  var from = Math.max(win[0] > win[1] ? 0 : win[0], win[1] - 5), to = win[1]; if (to - from < 3 || (from === 0.5 && to === 5.5)) return SH_BLOCKS;
  return SH_BLOCKS.map(function (b, i) { return i === 0 ? Object.assign({}, b, { to: from }) : i === 1 ? Object.assign({}, b, { from: from, to: to }) : i === 2 ? Object.assign({}, b, { from: to }) : b; }).filter(function (b) { return b.to > b.from; });
}
// England and Wales bank holidays (gov.uk). Extra days off go in the SH_DAYS_OFF setting.
var SH_BANK_HOLIDAYS = ['2026-12-25', '2026-12-28', '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28'];
var SH_FROST_C = 7, SH_OFF_C = 10, SH_SOAK_COLD_C = 24, SH_SOAK_MILD_C = 22, SH_MILD_LOW_C = 8, SH_MIN_C = 5, SH_MAX_C = 25;
// What the heat model expects per working day, by the day's mean outside temperature (C): heater kWh overnight and in the day with this plan,
// and in the day when heating in the morning only (how it was run before). Averages of the two model fits (with and without heat from people).
var SH_EST = { t: [2, 6, 10], night: [9.3, 9.15, 8.15], day: [3.2, 1.1, 0.3], before: [8.9, 6.85, 4.8] };

function shNum_(name, dflt) { var v = Number(prop_(name, '')); return v >= SH_MIN_C && v <= SH_MAX_C ? v : dflt; }

/** Pure: is this date (yyyy-MM-dd, local) a working day? weekday = 1 Mon .. 7 Sun. */
function shWorkday_(dateStr, weekday, extraOff, cal) {
  var C = cal || [];
  for (var i = 0; i < C.length; i++) if (C[i].kind === 'in' && dateStr >= C[i].from && dateStr <= C[i].to) return true;    // a booked day in beats everything
  for (i = 0; i < C.length; i++) if (C[i].kind === 'off' && dateStr >= C[i].from && dateStr <= C[i].to) return false;
  if (weekday > 5) return false;
  if (SH_BANK_HOLIDAYS.indexOf(dateStr) >= 0) return false;
  var off = false;
  String(extraOff || '').split(/,/).forEach(function (part) {
    var m = part.trim().match(/^(\d{4}-\d{2}-\d{2})(?:\s*(?:\.\.|to)\s*(\d{4}-\d{2}-\d{2}))?$/); if (!m) return;
    if (m[2] ? dateStr >= m[1] && dateStr <= m[2] : dateStr === m[1]) off = true;   // a single date, or a range like 2026-12-21..2027-01-01
  });
  return !off;
}

/** Pure: linear between the model points, flat beyond them. */
function shInterp_(xs, ys, x) {
  if (x === null || x === undefined || isNaN(x)) x = xs[1];
  if (x <= xs[0]) return ys[0];
  for (var i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys[ys.length - 1];
}

/**
 * Pure: one day's plan. low = forecast lowest outside temperature 00:30-05:30 (or null), mean = mean outside temperature 00:00-17:00 (or null).
 * usableKwh = battery energy between full and the reserve. Prices in pence.
 */
function shPlanBuild_(dateStr, workday, low, mean, opts) {
  var o = opts || {}, morning = o.morningC || 19, afternoon = o.afternoonC || 16, nightP = o.nightP || 9.4, dayP = o.dayP || 34.7, usable = o.usableKwh || 12.8;
  var soak = low !== null && low !== undefined && low >= SH_MILD_LOW_C ? SH_SOAK_MILD_C : SH_SOAK_COLD_C;
  var U = workday && o.until > 17 ? Math.min(24, o.until) : null;   // a booked day in that stays warm past 17:00: the afternoon runs on to then
  var base = !workday ? [{ from: 0, to: 24, kind: 'off', name: 'Day off: frost protection only' }] : !U ? shBlocksFor_(o.win) : shBlocksFor_(o.win).map(function (b) {
    if (b.kind === 'afternoon') return Object.assign({}, b, { to: U, name: 'Afternoon (booked to ' + shHm_(U) + ')' });
    if (b.from === 17) return U >= 24 ? null : Object.assign({}, b, { from: U });
    return b;
  }).filter(Boolean);
  var blocks = base.map(function (b) {
    var c = b.kind === 'soak' ? soak : b.kind === 'morning' ? morning : b.kind === 'afternoon' ? afternoon : SH_OFF_C, why = '';
    if (b.kind === 'soak') why = low === null || low === undefined ? 'No forecast yet, so the colder-night setting' : 'Forecast low ' + Math.round(low * 10) / 10 + '°C' + (soak === SH_SOAK_MILD_C ? ': a mild night, so a little lower' : ': the heater runs the whole cheap window');
    return { from: b.from, to: b.to, kind: b.kind, name: b.name, c: c, why: why };
  });
  var est = null;
  if (workday) {
    var t = mean === null || mean === undefined ? (low === null || low === undefined ? null : low + 2) : mean;
    var es = o.estScale || { night: 1, day: 1, n: 0 }, n = shInterp_(SH_EST.t, SH_EST.night, t) * es.night, d = shInterp_(SH_EST.t, SH_EST.day, t) * es.day, b0 = shInterp_(SH_EST.t, SH_EST.before, t);
    if (soak === SH_SOAK_MILD_C) n = Math.max(0, n - 0.8);
    est = { meanC: t === null ? null : Math.round(t * 10) / 10, nightKwh: Math.round(n * 10) / 10, dayKwh: Math.round(d * 10) / 10,
      costP: Math.round(n * nightP + d * dayP), battPct: Math.round(d / usable * 100),
      learnedDays: es.n, beforeDayKwh: Math.round(b0 * 10) / 10, beforeCostP: Math.round(b0 * dayP), beforeBattPct: Math.round(b0 / usable * 100), usableKwh: Math.round(usable * 10) / 10 };
  }
  return { date: dateStr, workday: workday, booked: o.booked || null, until: U, low: low === null || low === undefined ? null : Math.round(low * 10) / 10, blocks: blocks, est: est };
}

function shHm_(h) { var m = Math.round(h * 60); return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2); }

/** The forecast night low (00:30-05:30) and the mean 00:00-17:00 for a local date, from the weather copy we hold. */
function shForecastFor_(dateStr) {
  var c = weatherCache_(), start = dayStartMs_(dateStr), lo = null, sum = 0, n = 0;
  if (!c || !c.temps) return { low: null, mean: null };
  for (var h = 0; h < 17; h++) {
    var v = c.temps[start + h * 3600e3]; if (v === undefined || v === null) continue;
    v = Number(v); sum += v; n++;
    if (h >= 0 && h <= 6 && (lo === null || v < lo)) lo = v;
  }
  return { low: lo, mean: n >= 6 ? sum / n : null };
}

/**
 * Pure: how the heater plug's measured kWh compare with the model's estimate, on working days the plan ran (from SH_LEARN_FROM).
 * days = [{date, workday, meanC, night, day}] (night = 00:30-05:30 kWh, day = the rest). Returns {night, day, n}: scales for SH_EST,
 * trusted more with each day (full after 5), within 0.4-1.6.
 */
var SH_LEARN_FROM = '2026-12-01';
function shEstScaleFrom_(days) {
  var en = 0, an = 0, ed = 0, ad = 0, n = 0;
  (days || []).forEach(function (d) {
    if (!d.workday || d.date < SH_LEARN_FROM || d.meanC === null || d.meanC === undefined || !(d.night >= 0) || !(d.day >= 0)) return;
    en += shInterp_(SH_EST.t, SH_EST.night, d.meanC); an += d.night; ed += shInterp_(SH_EST.t, SH_EST.day, d.meanC); ad += d.day; n++;
  });
  if (!n) return { night: 1, day: 1, n: 0 };
  var lam = Math.min(1, n / 3), f = function (a, e) { return e > 0.2 ? 1 + lam * (blendClamp_(a / e, 0.2, 1.6) - 1) : 1; };   // 3 Dec: the model was 2-3 times too high (night 9 kWh planned, 2.6-6.2 measured), so it now learns in 3 days and can go down to a fifth
  return { night: Math.round(f(an, en) * 100) / 100, day: Math.round(f(ad, ed) * 100) / 100, n: n };
}

/**
 * Pure: one day of the heater from its plug. hk = 24 hourly kWh (the plug's own meter), pw = 288 five-minute watts (null where not read).
 * Hours with all twelve 5-minute readings are split at 00:30 / 05:30 by when the power was drawn, and count as heating where it drew over onW;
 * other hours split hours 0 and 5 by the readings they do have (half each when none), and heating time from the energy (1.85 kW heater).
 * Returns { kwh, nightKwh, dayKwh, heatH, exact }.
 */
function shHeaterDay_(hk, pw, onW) {
  var on = onW || 200, night = 0, day = 0, heatH = 0, exact = true;
  for (var h = 0; h < 24; h++) {
    var e = Number(hk && hk[h]) || 0, ws = plugHourSlots_(pw, h);
    var full = !!ws && ws.length === 12 && ws.every(function (v) { return v !== null && v !== undefined && !isNaN(Number(v)); });
    if (full) {
      var tot = ws.reduce(function (a, b) { return a + Number(b); }, 0);
      for (var j = 0; j < 12; j++) { var m = h * 60 + j * 5, part = e * (tot > 0 ? Number(ws[j]) / tot : 1 / 12); if (m >= 30 && m < 330) night += part; else day += part; if (Number(ws[j]) > on) heatH += 5 / 60; }
    } else {
      if (e > 0.01) exact = false;
      var nf = h >= 1 && h <= 4 ? 1 : 0;
      if (h === 0 || h === 5) { var sp = plugHalfSplit_(e, ws); nf = e > 0 ? (h === 0 ? sp[1] : sp[0]) / e : 0.5; }   // 00:30 and 05:30 fall mid-hour: split by when it drew power where it was read
      night += e * nf; day += e * (1 - nf); heatH += e / heaterRatedKw_();
    }
  }
  return { kwh: night + day, nightKwh: night, dayKwh: day, heatH: heatH, exact: exact };
}

/** Pure: a day's heater kWh split at the cheap window from its 24 hourly kWh (no 5-minute readings). */
function shSplitHours_(hk) { var d = shHeaterDay_(hk, null); return { night: d.nightKwh, day: d.dayKwh }; }

/** The heater's measured days from its plug (hourly kWh and 5-minute power), from a date to another: { 'YYYY-MM-DD': {kwh, nightKwh, dayKwh, unsplitKwh, heatH, exact, p, cheapKwh, flat} }.
 *  nightKwh is the overnight warm-up (00:30 to 05:30, what the heating plan learns from). p is what it cost, at the price in force each half hour on whatever tariff that was, and the only
 *  place the heater is priced: Summerhouse, the plugs' list and Money all show it (31 Dec 2026: there were three sums, two of them tied to Go's hours). */
function shPlugExactDays_(from, to) {
  var H = plugHoursRange_(from, to), Pw = plugPowerRange_(from, to), out = {}, rc = {}, rateAt = function (ms) { var k = Math.floor(ms / 1800e3); if (!(k in rc)) rc[k] = importRate_(new Date(k * 1800e3)); return rc[k]; };
  Object.keys(H).forEach(function (ds) {
    var name = Object.keys(H[ds]).filter(function (n) { return PLUG_HEATER.test(n); })[0]; if (!name) return;
    var pw = Pw[ds] ? Pw[ds][name] || null : null, d = shHeaterDay_(H[ds][name], pw), flat = flatDay_(ds), v = plugValue_(H[ds][name], dayStartMs_(ds), rateAt, tariffAt_(ds).night, pw);
    out[ds] = { kwh: d.kwh, nightKwh: d.nightKwh, dayKwh: d.dayKwh, unsplitKwh: 0, heatH: d.heatH, exact: d.exact, n: 24, p: v.valueP, cheapKwh: flat ? 0 : v.cheapKwh, flat: flat };
  });
  return out;
}

/** Pure: the heater's kWh in each 5 minutes of a day (288), from its 24 hourly kWh, shared out by the 5-minute power where the hour was read
 *  in full (as shHeaterDay_ does), else evenly across the hour. The day adds up to the plug's own total. */
function shHeater5_(hk, pw) {
  var out = [];
  for (var h = 0; h < 24; h++) {
    var e = Number(hk && hk[h]) || 0, ws = plugHourSlots_(pw, h);
    var full = !!ws && ws.length === 12 && ws.every(function (v) { return v !== null && v !== undefined && !isNaN(Number(v)); }), tot = full ? ws.reduce(function (a, b) { return a + Number(b); }, 0) : 0;
    for (var j = 0; j < 12; j++) out.push(full && tot > 0 ? e * Number(ws[j]) / tot : e / 12);
  }
  return out;
}

/** Pure: when the heater ran: [{from, to} (minutes into the day), kwh, nightKwh]. From the 5-minute power where it was read (on above onW), else
 *  from the hours that used energy. Gaps of up to 15 minutes (the thermostat cycling) are joined. */
function shHeaterRuns_(five, pw, onW) {
  var on = onW || 200, runs = [], cur = null, i;
  for (i = 0; i < 288; i++) {
    var v = pw && pw[i + 1] !== null && pw[i + 1] !== undefined && !isNaN(Number(pw[i + 1])) ? Number(pw[i + 1]) : null;   // Tapo index i+1 covers minutes 5i to 5i+5
    var hot = v !== null ? v > on : five[i] > 0.004;
    if (!hot) continue;
    var m = i * 5;
    if (cur && m - cur.to <= 15) cur.to = m + 5; else { cur = { from: m, to: m + 5, kwh: 0, nightKwh: 0 }; runs.push(cur); }
  }
  runs.forEach(function (r) { for (var k = r.from / 5; k < r.to / 5; k++) { r.kwh += five[k] || 0; if (k * 5 >= 30 && k * 5 < 330) r.nightKwh += five[k] || 0; } });
  return runs.filter(function (r) { return r.kwh >= 0.05; });
}

/**
 * Pure: a day's heater use against the battery (15 Dec 2026, Billy). five: 288 heater kWh; socPct: the battery % at each half-hour boundary (up to 49,
 * nulls allowed); floorPct: the battery's floor. cheap(minute): is it the cheap rate then? Heat at the cheap rate is bought from the grid. Other heat comes from the battery
 * while it stays above the floor, else from the grid; where the battery level is not known it is counted as unknown.
 */
function shHeaterBattery_(five, socPct, floorPct, usableKwh, cheap) {
  cheap = cheap || function (m) { return m >= 30 && m < 330; };
  var o = { nightKwh: 0, battKwh: 0, gridDayKwh: 0, unknownKwh: 0 };
  for (var i = 0; i < 288; i++) {
    var e = five[i] || 0; if (!e) continue; var m = i * 5;
    if (cheap(m)) { o.nightKwh += e; continue; }
    var k = Math.floor(i / 6), a = socPct ? socPct[k] : null, b = socPct ? socPct[k + 1] : null;
    if (a === null || a === undefined || b === null || b === undefined || isNaN(Number(a)) || isNaN(Number(b))) o.unknownKwh += e;
    else if (Math.min(Number(a), Number(b)) > floorPct + 1) o.battKwh += e; else o.gridDayKwh += e;
  }
  o.kwh = o.nightKwh + o.battKwh + o.gridDayKwh + o.unknownKwh;
  o.battPct = usableKwh ? o.battKwh / usableKwh * 100 : null;
  return o;
}

/** The heater against the battery for each day from a date to another: [{date, kwh, nightKwh, battKwh, gridDayKwh, unknownKwh, battPct, runs}]. packs: { date: day pack }
 *  (the battery path is pack.paths.actual). Heater energy from the same plug readings as shPlugExactDays_. */
function shHeaterBatteryDays_(from, to, packs) {
  var H = plugHoursRange_(from, to), Pw = plugPowerRange_(from, to), usable = shPlanOpts_().usableKwh || 12.8, floor = Math.round(((plannerOverrides_().reserveFrac) || CONFIG.planner.reserveFrac || 0.11) * 100), out = [];
  Object.keys(H).sort().forEach(function (ds) {
    var name = Object.keys(H[ds]).filter(function (n) { return PLUG_HEATER.test(n); })[0]; if (!name) return;
    var pw = Pw[ds] ? Pw[ds][name] || null : null, five = shHeater5_(H[ds][name], pw), pk = packs && packs[ds], soc = pk && pk.paths && pk.paths.actual ? pk.paths.actual : null;
    var t0 = dayStartMs_(ds), fl = flatDay_(ds), ck = carCheapFn_(), b = shHeaterBattery_(five, soc, floor, usable, function (m) { return !fl && ck(t0 + m * 60e3); }); b.flat = fl; b.date = ds; b.runs = shHeaterRuns_(five, pw); b.usableKwh = usable;
    out.push(b);
  });
  return out;
}

/** The learned scales, worked out at most every 6 hours from the PlugHours and Summerhouse sheets. Never throws. */
function shEstScale_() {
  var p = PropertiesService.getScriptProperties(), c = parseJson_(p.getProperty('SH_EST_SCALE'), null), now = new Date().getTime();
  if (c && now - c.at < 6 * 3600e3) return c;
  var out = { night: 1, day: 1, n: 0, at: now };
  try {
    var today = localDate_(now), from = localDate_(now - 21 * 86400e3), H = plugHoursRange_(from, localDate_(now - 86400e3)), temps = {}, EX = {}; try { EX = shPlugExactDays_(from, localDate_(now - 86400e3)); } catch (ex) { EX = {}; }
    tailRows_('Summerhouse', 5, 4000).forEach(function (r) { var t = r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime(), ds = localDate_(t), hr = Number(Utilities.formatDate(new Date(t), CONFIG.tz, 'H')); if (hr < 17 && r[4] !== '' && r[4] !== null) { var q = temps[ds] = temps[ds] || [0, 0]; q[0] += Number(r[4]); q[1]++; } });
    var days = [];
    Object.keys(H).forEach(function (ds) {
      if (ds >= today) return; var name = Object.keys(H[ds]).filter(function (n) { return PLUG_HEATER.test(n); })[0]; if (!name) return;
      var sp = shSplitHours_(H[ds][name]); if (EX[ds]) sp = { night: EX[ds].nightKwh, day: EX[ds].dayKwh }; var wd = Number(Utilities.formatDate(new Date(dayStartMs_(ds) + 12 * 3600e3), CONFIG.tz, 'u')), t = temps[ds];
      days.push({ date: ds, workday: shWorkdayAt_(ds, wd), meanC: t && t[1] >= 10 ? t[0] / t[1] : null, night: sp.night, day: sp.day });
    });
    var f = shEstScaleFrom_(days); out.night = f.night; out.day = f.day; out.n = f.n;
  } catch (e) { /* keep the model's own figures */ }
  p.setProperty('SH_EST_SCALE', JSON.stringify(out));
  return out;
}

function shPlanOpts_(dateStr) {
  var p = {}; try { p = plannerOverrides_(); } catch (e) { p = {}; }
  var cap = p.capKwh || CONFIG.planner.capKwh, res = CONFIG.planner.reserveFrac || 0.11;
  var tf = tariffAt_(dateStr || localDate_(new Date().getTime()));   // the deal in force that day
  var es = { night: 1, day: 1, n: 0 }; try { es = shEstScale_(); } catch (e) { /* model figures */ }
  return { morningC: shNum_('SH_MORNING_C', 19), afternoonC: shNum_('SH_AFTERNOON_C', 16), nightP: tf.night, dayP: tf.day, usableKwh: cap * (1 - res), estScale: es, win: tf.fromDeal && tf.day - tf.night > 1 ? [tf.nightFrom, tf.nightTo] : null };
}

/** The plan for a date: kept once fixed (from 6pm the evening before), so the page shows what will really be done. */
function shPlanFor_(dateStr, nowMs) {
  var props = PropertiesService.getScriptProperties(), key = 'SH_PLAN_' + dateStr, saved = parseJson_(props.getProperty(key), null);
  if (saved && saved.blocks) { saved.fixed = true; return shPlanClamp_(saved, shHeaterRange_(), shHeaterModes_()); }
  var start = dayStartMs_(dateStr), wd = Number(Utilities.formatDate(new Date(start + 12 * 3600e3), CONFIG.tz, 'u'));
  var o = shPlanOpts_(dateStr), bk = shCalFor_(dateStr); o.until = bk.until; o.booked = bk.kind;
  var f = shForecastFor_(dateStr), plan = shPlanBuild_(dateStr, shWorkdayAt_(dateStr, wd), f.low, f.mean, o);
  plan.made = nowMs;
  if (nowMs >= start - 6 * 3600e3) { props.setProperty(key, JSON.stringify(plan)); plan.fixed = true; } else plan.fixed = false;
  return shPlanClamp_(plan, shHeaterRange_(), shHeaterModes_());
}

/**
 * Pure: the heater's own target range from its Smart Life specification: {min, max, step} in C, or null if it does not say.
 * Tuya gives temp_set values as {min, max, scale, step}; scale 1 means tenths of a degree.
 */
function shHeaterRangeFrom_(spec) {
  var f = ((spec && spec.functions) || []).filter(function (x) { return x && x.code === 'temp_set'; })[0];
  var v = f ? (typeof f.values === 'string' ? parseJson_(f.values, null) : f.values) : null;
  if (!v || !(Number(v.max) > Number(v.min))) return null;
  var d = Math.pow(10, Number(v.scale) || 0), mn = Number(v.min) / d, mx = Number(v.max) / d, st = (Number(v.step) || 1) / d;
  if (mx > 60) { mn /= 10; mx /= 10; st /= 10; }
  return { min: mn, max: mx, step: st };
}

/**
 * Pure: the heater's Comfort and Anti-frost modes from its Smart Life specification: {code, comfort, frost}, or null if it lists no such pair.
 * Tuya gives an Enum function such as mode with values {"range":["comfort","eco","anti_frost"]}.
 */
function shHeaterModesFrom_(spec) {
  var out = null;
  ((spec && spec.functions) || []).forEach(function (f) {
    if (out || !f || /^(switch|switch_1|child_lock|temp_unit_convert)$/.test(f.code)) return;
    var v = typeof f.values === 'string' ? parseJson_(f.values, null) : f.values, r = (v && v.range) || [];
    var fr = r.filter(function (x) { return /anti.?frost|frost/i.test(String(x)); })[0], co = r.filter(function (x) { return /comfort|manual|hot/i.test(String(x)) && !/eco|frost/i.test(String(x)); })[0];
    if (fr !== undefined && co !== undefined) out = { code: f.code, comfort: co, frost: fr };
  });
  return out;
}

/** The heater's Comfort/Anti-frost pair as last read, or null. */
function shHeaterModes_() { return parseJson_(PropertiesService.getScriptProperties().getProperty('SH_HEATER_MODES'), null); }

/** The heater's range as last read (kept for a week), else the lowest it has accepted after refusing a lower one, else null. */
function shHeaterRange_() {
  var p = PropertiesService.getScriptProperties(), r = parseJson_(p.getProperty('SH_HEATER_RANGE'), null);
  if (r && r.min >= 0) return r;
  var m = Number(p.getProperty('SH_HEATER_MIN_TRY') || 0);
  return m > 0 ? { min: m, max: SH_MAX_C, step: 1, learned: true } : null;
}

/** Reads the heater's specification (read-only) at most once a week and keeps its target range. Never throws. */
function shHeaterRangeRefresh_(nowMs) {
  var p = PropertiesService.getScriptProperties(), r = parseJson_(p.getProperty('SH_HEATER_RANGE'), null);
  if (r && nowMs - (r.at || 0) < 7 * 86400e3 && p.getProperty('SH_HEATER_SPEC') !== null) return r;
  try {
    var spec = tuyaGet_('/v1.1/m/life/' + prop_('TUYA_DEVICE_ID') + '/specifications', null), x = shHeaterRangeFrom_(spec), md = shHeaterModesFrom_(spec);
    // what the heater says it can be told (names and allowed values only), shared so its mode names can be checked
    p.setProperty('SH_HEATER_SPEC', JSON.stringify(((spec && spec.functions) || []).map(function (f) { return [f.code, f.type, String(f.values || '').slice(0, 160)]; }).slice(0, 20)));
    p.setProperty('SH_HEATER_MODES', JSON.stringify(md));   // "null" when the heater lists no Anti-frost mode: the plan then holds the lowest setting
    if (x) { x.at = nowMs; p.setProperty('SH_HEATER_RANGE', JSON.stringify(x)); p.deleteProperty('SH_HEATER_MIN_TRY'); return x; }
  } catch (e) { /* keep what we had */ }
  return shHeaterRange_();
}

/** Pure: a plan temperature moved inside the heater's own range (and always inside 5-25 C). */
function shClampC_(c, range) {
  var v = Math.max(SH_MIN_C, Math.min(SH_MAX_C, c));
  if (range) { v = Math.max(range.min, Math.min(range.max, v)); if (range.step > 0) v = Math.ceil(v / range.step - 1e-9) * range.step; }
  return Math.round(Math.max(SH_MIN_C, Math.min(SH_MAX_C, v)) * 10) / 10;
}

/**
 * Pure: the plan with each block's temperature inside the heater's range; a raised block keeps what the plan wanted in `asked`.
 * With the heater's Anti-frost mode known (modes), the "off" blocks use it instead: frost = true, c = 7 (where Anti-frost starts heating).
 */
function shPlanClamp_(plan, range, modes) {
  if (!plan || !plan.blocks) return plan;
  plan.blocks.forEach(function (b) {
    if (modes && b.kind === 'off') {
      if (!b.frost) { b.asked = b.asked !== undefined ? b.asked : b.c; b.c = SH_FROST_C; b.frost = true; b.why = 'Anti-frost: the heater only comes on if the room falls to about ' + SH_FROST_C + '°C'; }
      return;
    }
    if (!range) return;
    var want = b.asked !== undefined ? b.asked : b.c, c = shClampC_(want, range);
    if (c !== want) { b.asked = want; b.c = c; if (!/lowest setting/.test(b.why || '')) b.why = (b.why ? b.why + '. ' : '') + 'The heater\'s lowest setting is ' + c + '°C'; }
  });
  if (range) plan.heaterMin = range.min;
  if (modes) plan.frostMode = true;
  return plan;
}

/** Pure: which block of a plan covers local hour h (0-24). */
function shBlockAt_(plan, h) { for (var i = 0; i < plan.blocks.length; i++) if (h >= plan.blocks[i].from && h < plan.blocks[i].to) return i; return plan.blocks.length - 1; }

function shControlOn_() { return String(prop_('SH_CONTROL', 'off')).toLowerCase() === 'on'; }

/** The heater's target as it reports it, in C, and the factor its numbers use (1, or 10 when it reports 205 for 20.5 C). */
function shHeaterTarget_() {
  var cur = null, mode = null, sw = null, swCode = null, frost = false, want = prop_('TUYA_SWITCH_CODE') || '';
  var md = shHeaterModes_();
  (tuyaDetail_().status || []).forEach(function (x) {
    if (x.code === 'temp_set') cur = Number(x.value); if (md ? x.code === md.code : /^(mode|work_mode|preset)$/.test(x.code)) mode = x.value;
    if (typeof x.value === 'boolean' && (want ? x.code === want : /^(switch|switch_1|power_switch)$/.test(x.code)) && swCode === null) { sw = x.value; swCode = x.code; }
    if (x.code !== 'temp_set' && (/anti.?frost|frost/i.test(String(x.value)) || (/frost/i.test(x.code) && x.value === true))) frost = true;
  });
  if (cur === null || isNaN(cur)) throw new Error('The heater does not report a target temperature');
  var f = Math.abs(cur) > 60 ? 10 : 1;
  return { c: cur / f, factor: f, mode: mode, sw: sw, swCode: swCode, frost: frost };
}

/**
 * Pure: the heater's own on/off switch. If it is off while the plan wants heat (night soak, morning, afternoon), switch it back on: the heater can
 * drop off Wi-Fi and come back switched off (3 Dec 2026, 02:40). Never switches it off, and leaves it alone in the off and frost parts of the day.
 * If it goes off again within an hour of being seen back on, someone or something wants it off: leave it for the rest of the day. At most 3 a day.
 * rec = { d: date, n: switch-ons today, at: last switch-on ms, seenOn: seen on since then, gaveUp }. Returns { act: 'on'|'none'|'gaveup', rec, first }.
 */
function shSwitchDecide_(b, swOn, rec, nowMs, ds) {
  var r = rec && rec.d === ds ? Object.assign({}, rec) : { d: ds, n: 0, at: 0, seenOn: false, gaveUp: false };
  if (swOn !== false) { if (swOn === true && r.at) r.seenOn = true; return { act: 'none', rec: r }; }
  if (!b || b.kind === 'off' || b.frost) return { act: 'none', rec: r };
  if (r.gaveUp) return { act: 'gaveup', rec: r, first: false };
  if (r.n >= 3 || (r.at && r.seenOn && nowMs - r.at < 60 * 60e3)) { r.gaveUp = true; return { act: 'gaveup', rec: r, first: true }; }
  r.n++; r.at = nowMs; r.seenOn = false;
  return { act: 'on', rec: r };
}

/** The plan's temperature for right now (C), or null when the plan is not running. */
function shPlanTargetNow_(nowMs) {
  if (!shControlOn_()) return null;
  var now = nowMs || new Date().getTime(), ds = localDate_(now);
  var h = Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'H')) + Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'm')) / 60;
  var plan = shPlanFor_(ds, now), b = plan.blocks[shBlockAt_(plan, h)]; if (b.frost) return null;
  var e = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_EMPTY'), null);   // decided by the control tick
  return e && e.empty && e.key === ds + '|' + b.kind && now - e.at < 20 * 60e3 ? Math.min(b.c, shNum_('SH_EMPTY_C', 15)) : b.c;
}

/**
 * Every reading (10 minutes), when the plan is running: check the heater is at the plan's temperature for this part of the day and, if not,
 * set it. (The wake-up nudge before each reading already sends the plan's temperature; this checks it took.) A change made by hand in
 * Smart Life is put back at the next reading: change the plan's temperatures in Settings instead. After 3 failed tries in a row it waits
 * 30 minutes before trying again. Never throws.
 */
function shControlTick_() {
  if (!shControlOn_() || !summerhouseConfigured_()) return;
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), ds = localDate_(now);
  var h = Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'H')) + Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'm')) / 60;
  shHeaterRangeRefresh_(now);
  var plan = shPlanFor_(ds, now), bi = shBlockAt_(plan, h), b = plan.blocks[bi], key = ds + '|' + bi;
  var em = shEmptyNow_(plan, b, now), emC = shNum_('SH_EMPTY_C', 15);
  props.setProperty('SH_EMPTY', JSON.stringify({ empty: em.empty, why: em.why, key: ds + '|' + b.kind, at: now }));
  if (em.empty && b.c > emC) { b = Object.assign({}, b, { c: emC, name: b.name + ' (nobody in)' }); key += '|empty'; }
  var st = parseJson_(props.getProperty('SH_CTRL'), {});
  if (st.key !== key) st = { key: key, tries: 0, want: b.c, block: b.name };
  if (st.state === 'failed' && now - (st.at || 0) < 30 * 60e3) return;
  try {
    var cur = shHeaterTarget_(), md = shHeaterModes_(); st.mode = cur.mode; st.seen = cur.c;
    var cmd = '/v1.1/m/thing/' + prop_('TUYA_DEVICE_ID') + '/commands';
    if (cur.swCode) {
      var swd = shSwitchDecide_(b, cur.sw, parseJson_(props.getProperty('SH_SWITCH'), null), now, ds);
      props.setProperty('SH_SWITCH', JSON.stringify(swd.rec));
      if (swd.act === 'on') {
        tuyaCall_(cmd, null, tuyaFresh_(), { commands: [{ code: cur.swCode, value: true }] });
        shLog_([new Date(now), ds, b.name, b.c, cur.c, 'switched the heater on (its own switch was off)']);
        log_('WARN', 'Summerhouse: the heater\'s own switch was off during "' + b.name + '", so the app switched it on');
        st.note = 'switched the heater on (its own switch was off)'; st.at = now; st.state = 'sent'; props.setProperty('SH_CTRL', JSON.stringify(st)); return;
      }
      // the mode is not in the heater's standard list, so read its full settings: if it is in Anti-frost, switch it to Comfort (the only mode the app may set)
      var msn = null; if (swd.act === 'none' && cur.sw === true && b.kind !== 'off' && !b.frost && !md) { msn = shModeRead_(now); if (msn && msn.frost) cur.frost = true; }
      if (msn && msn.frost) {   // first choice: Billy's Smart Life "Heater Comfort" scene (Smart Life refuses the Gear setting itself, code 2008)
        try {
          var scn = shComfortByScene_(now);
          shLog_([new Date(now), ds, b.name, b.c, cur.c, 'ran the Smart Life scene "' + scn.name + '" to switch the heater to Comfort (it was in ' + msn.cur + ')']);
          log_('INFO', 'Summerhouse: the heater was in ' + msn.cur + '; ran the scene "' + scn.name + '" to switch it to Comfort');
          props.deleteProperty('SH_SHADOW');
          st.note = 'ran the Comfort scene'; st.at = now; st.state = 'sent'; props.setProperty('SH_CTRL', JSON.stringify(st)); return;
        } catch (esc) { st.sceneWhy = String(esc.message).slice(0, 120); }
      }
      if (msn && msn.frost && msn.comfort && String(props.getProperty('SH_MODE_WRITE') || '') !== 'no') {
        try {
          tuyaCall_(cmd, null, tuyaFresh_(), { commands: [{ code: msn.code, value: msn.comfort }] });
          shLog_([new Date(now), ds, b.name, b.c, cur.c, 'switched the heater to ' + msn.comfort + ' (it was in ' + msn.cur + ')']);
          log_('INFO', 'Summerhouse: the heater was in ' + msn.cur + '; switched it to ' + msn.comfort);
          props.deleteProperty('SH_SHADOW');   // read it again next time, to see that it took
          st.note = 'switched the heater to ' + msn.comfort; st.at = now; st.state = 'sent'; props.setProperty('SH_CTRL', JSON.stringify(st)); return;
        } catch (emw) {
          props.setProperty('SH_MODE_WRITE', 'no');   // Smart Life will not let this sign-in set the mode: fall back to an email
          shLog_([new Date(now), ds, b.name, b.c, cur.c, 'Smart Life would not let the app set the mode (' + String(emw.message).slice(0, 80) + ')']);
          log_('WARN', 'Summerhouse: Smart Life refused the mode change (' + String(emw.message).slice(0, 100) + '); the app will email instead');
        }
      }
      if (swd.act === 'none' && cur.sw === true && cur.frost && b.kind !== 'off' && !b.frost && !md) {
        // Back on, but in Anti-frost (the heater comes back that way after it has been off). Smart Life does not let the app choose the mode for this
        // heater, so: re-send the temperature once (a change can take it out of Anti-frost), and if that does not work, email once a day.
        var fz = parseJson_(props.getProperty('SH_FROST_SEEN'), {});
        if (fz.d !== ds) fz = { d: ds, nudged: false, told: false };
        if (!fz.nudged && !(msn && msn.comfort)) {
          var hr0 = shHeaterRange_(), alt = Math.min(hr0 && hr0.max ? hr0.max : SH_MAX_C, b.c + 1);
          tuyaCall_(cmd, null, tuyaFresh_(), { commands: [{ code: 'temp_set', value: Math.round(alt * cur.factor) }] });
          fz.nudged = true; fz.at = now; props.setProperty('SH_FROST_SEEN', JSON.stringify(fz));
          shLog_([new Date(now), ds, b.name, b.c, cur.c, 'the heater is in Anti-frost: nudged the temperature to try to wake Comfort']);
          st.note = 'the heater is in Anti-frost; nudged it'; st.at = now; st.state = 'sent'; props.setProperty('SH_CTRL', JSON.stringify(st)); return;
        }
        if (!fz.told && now - (fz.at || 0) > 15 * 60e3) {
          fz.told = true; props.setProperty('SH_FROST_SEEN', JSON.stringify(fz));
          log_('WARN', 'Summerhouse: the heater is on but in Anti-frost, so it will not heat to ' + b.c + '°C. Switch it to Comfort in Smart Life.');
          try { alert_('Summerhouse heater is in Anti-frost', 'The summerhouse heater is switched on but in Anti-frost mode, so it will not heat to ' + b.c + '°C for "' + b.name + '". Smart Life does not let the app change the mode on this heater: please switch it to Comfort in the Smart Life app.'); } catch (ea) { /* email is optional */ }
          shLog_([new Date(now), ds, b.name, b.c, cur.c, 'still in Anti-frost: asked for it to be switched to Comfort by hand']);
        }
      }
      if (swd.act === 'gaveup' && swd.first) {
        shLog_([new Date(now), ds, b.name, b.c, cur.c, 'the heater keeps being switched off; left off for the rest of today']);
        log_('WARN', 'Summerhouse: the heater was switched off again soon after the app switched it on; left off for the rest of today');
      }
    }
    if (b.frost && md) {
      // Anti-frost block: only the mode matters (the heater's own frost threshold does the rest)
      if (cur.mode === md.frost) {
        if (st.state !== 'holding') shLog_([new Date(now), ds, b.name, 'Anti-frost', cur.c, 'in Anti-frost']);
        st.state = 'holding'; st.tries = 0; st.at = now; st.note = 'in Anti-frost (checked ' + Utilities.formatDate(new Date(now), CONFIG.tz, 'HH:mm') + ')';
      } else if (st.tries >= 3) {
        st.state = 'failed'; st.at = now; st.tries = 0; st.note = 'the heater stayed in ' + cur.mode + ' after 3 tries; trying again in 30 minutes';
        shLog_([new Date(now), ds, b.name, 'Anti-frost', cur.c, 'FAILED: ' + st.note]); log_('WARN', 'Summerhouse plan: ' + st.note);
      } else {
        tuyaCall_(cmd, null, tuyaFresh_(), { commands: [{ code: md.code, value: md.frost }] });
        st.tries++; st.state = 'sent'; st.at = now; st.note = 'switched to Anti-frost (it was ' + cur.mode + ')';
        shLog_([new Date(now), ds, b.name, 'Anti-frost', cur.c, 'switched to Anti-frost']);
      }
      props.setProperty('SH_CTRL', JSON.stringify(st)); return;
    }
    if (md && cur.mode !== null && cur.mode !== md.comfort) {
      // leaving Anti-frost (or anything else): back to Comfort first; the temperature is checked on the next reading
      tuyaCall_(cmd, null, tuyaFresh_(), { commands: [{ code: md.code, value: md.comfort }] });
      st.tries = (st.tries || 0) + 1; st.state = 'sent'; st.at = now; st.note = 'switched to Comfort (it was ' + cur.mode + ')';
      shLog_([new Date(now), ds, b.name, b.c, cur.c, 'switched to Comfort']);
      props.setProperty('SH_CTRL', JSON.stringify(st)); return;
    }
    if (Math.abs(cur.c - b.c) < 0.25) {
      if (st.state !== 'holding') shLog_([new Date(now), ds, b.name, b.c, cur.c, 'at plan temperature']);
      st.state = 'holding'; st.tries = 0; st.at = now; st.note = 'holding ' + b.c + '°C (checked ' + Utilities.formatDate(new Date(now), CONFIG.tz, 'HH:mm') + ')';
    } else if (st.tries >= 3) {
      st.state = 'failed'; st.at = now; st.note = 'the heater stayed at ' + cur.c + '°C after 3 tries; trying again in 30 minutes';
      shLog_([new Date(now), ds, b.name, b.c, cur.c, 'FAILED: ' + st.note]);
      log_('WARN', 'Summerhouse plan: could not set ' + b.c + '°C for "' + b.name + '": ' + st.note);
      st.tries = 0;
    } else {
      tuyaCall_('/v1.1/m/thing/' + prop_('TUYA_DEVICE_ID') + '/commands', null, tuyaFresh_(), { commands: [{ code: 'temp_set', value: Math.round(b.c * cur.factor) }] });
      st.tries++; st.state = 'sent'; st.at = now; st.note = 'set to ' + b.c + '°C (it was ' + cur.c + '°C)';
      shLog_([new Date(now), ds, b.name, b.c, cur.c, 'set']);
    }
  } catch (e) {
    if (/offline|2001/i.test(String(e.message))) { try { shHeaterPlugCheck_(b, now, ds); } catch (ehp) { /* optional */ } }   // Smart Life reports an unplugged heater as code 2001
    // Smart Life code 2008: the heater does not accept that value. Without a stated range, try one degree higher next time (never above 16 C).
    if (/2008/.test(String(e.message)) && !parseJson_(props.getProperty('SH_HEATER_RANGE'), null) && b.c < 16) {
      props.setProperty('SH_HEATER_MIN_TRY', String(Math.min(16, Math.floor(b.c) + 1)));
      shLog_([new Date(now), ds, b.name, b.c, '', 'the heater refused ' + b.c + '°C; trying ' + Math.min(16, Math.floor(b.c) + 1) + '°C']);
      st = { key: 'retry', tries: 0, at: now, state: 'retry', note: 'the heater refused ' + b.c + '°C, so trying a degree higher' };
      props.setProperty('SH_CTRL', JSON.stringify(st)); return;
    }
    st.tries = (st.tries || 0) + 1; st.at = now; st.note = String(e.message).slice(0, 140);
    if (st.tries >= 3) { st.state = 'failed'; st.tries = 0; log_('WARN', 'Summerhouse plan: ' + st.note); shLog_([new Date(now), ds, b.name, b.c, '', 'FAILED: ' + st.note]); }
    else st.state = 'retry';
  }
  props.setProperty('SH_CTRL', JSON.stringify(st));
  if (Math.random() < 0.05 && props.getKeys) props.getKeys().forEach(function (k) { if (/^SH_PLAN_\d{4}-\d{2}-\d{2}$/.test(k) && k.slice(8) < localDate_(now - 3 * 86400e3)) props.deleteProperty(k); });
}

/** For the page: today's and tomorrow's plans, the block now, and what the app last did. */
function shPlanView_(nowMs) {
  var today = localDate_(nowMs), tomorrow = localDate_(dayStartMs_(today) + 36 * 3600e3);
  var h = Number(Utilities.formatDate(new Date(nowMs), CONFIG.tz, 'H')) + Number(Utilities.formatDate(new Date(nowMs), CONFIG.tz, 'm')) / 60;
  var p0 = shPlanFor_(today, nowMs), p1 = shPlanFor_(tomorrow, nowMs);
  var em = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_EMPTY'), null);
  return { control: shControlOn_(), today: p0, tomorrow: p1, nowBlock: shBlockAt_(p0, h), last: parseJson_(PropertiesService.getScriptProperties().getProperty('SH_CTRL'), null),
    empty: em && em.empty && nowMs - em.at < 25 * 60e3 ? { why: em.why, c: shNum_('SH_EMPTY_C', 15) } : null, calendar: shCal_().filter(function (x) { return x.to >= today; }), emptyC: shNum_('SH_EMPTY_C', 15),
    fixAt: '18:00', morningC: shNum_('SH_MORNING_C', 19), afternoonC: shNum_('SH_AFTERNOON_C', 16) };
}

/**
 * Pure: what the heater really did each day, from the summerhouse readings (one every 10 minutes): rows of {t, temp, heat}.
 * Energy = heater power x time it was heating. Overnight (00:30-05:30) is grid power at the night rate and leaves the house battery alone;
 * the rest comes out of the battery, worth the day rate. Returns the last `days` local days, newest first.
 */
/**
 * Pure: the summerhouse heater's measured energy per day from the Tapo plug rows ([time, plug, power_w, today_kwh, month_kwh]).
 * today_kwh counts from local midnight, so each rise between readings is energy used in that gap. A gap up to 3 h is split between the cheap
 * night window (00:30-05:30) and the rest of the day by how much of it falls in each; a longer gap's energy is left "unsplit" for the caller.
 * Returns { 'YYYY-MM-DD': { kwh, nightKwh, dayKwh, unsplitKwh, n } }.
 */
function shPlugDays_(prows, opts) {
  var o = opts || {}, re = o.match || /summer.*heat|heat.*summer/i, tz = o.tz || CONFIG.tz, by = {};
  (prows || []).forEach(function (r) {
    if (!r || !re.test(String(r[1] || ''))) return;
    var t = typeof r[0] === 'number' ? r[0] : new Date(r[0]).getTime(), k = Number(r[3]);
    if (!(t > 0) || r[3] === '' || r[3] === null || isNaN(k)) return;
    var ds = Utilities.formatDate(new Date(t), tz, 'yyyy-MM-dd'); (by[ds] = by[ds] || []).push({ t: t, k: k });
  });
  var out = {};
  Object.keys(by).forEach(function (ds) {
    var L = by[ds].sort(function (a, b) { return a.t - b.t; }), start = dayStartMs_(ds), prev = { t: start, k: 0 }, d = { kwh: 0, nightKwh: 0, dayKwh: 0, unsplitKwh: 0, n: L.length };
    var n0 = start + 0.5 * 3600e3, n1 = start + 5.5 * 3600e3;
    L.forEach(function (c) {
      var e = c.k - prev.k; if (e < 0) e = c.k;   // plug restarted: today's count began again
      if (e > 0) {
        var gap = c.t - prev.t;
        if (gap > 3 * 3600e3 || gap <= 0) d.unsplitKwh += e;
        else { var ov = Math.max(0, Math.min(c.t, n1) - Math.max(prev.t, n0)) / gap; d.nightKwh += e * ov; d.dayKwh += e * (1 - ov); }
      }
      prev = c;
    });
    d.kwh = L[L.length - 1].k;
    out[ds] = d;
  });
  return out;
}

function shActualDays_(rows, nowMs, days, opts) {
  var o = opts || {}, kw = o.kw || heaterRatedKw_(), nightP = o.nightP || 9.4, dayP = o.dayP || 34.7, usable = o.usableKwh || 12.8, tz = o.tz || CONFIG.tz, out = {}, order = [];
  var first = dayStartMs_(localDate_(nowMs - (days - 1) * 86400e3));
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i]; if (r.t < first) continue;
    var nx = rows[i + 1], dtH = nx ? Math.min((nx.t - r.t) / 3600e3, 1 / 3) : Math.min((nowMs - r.t) / 3600e3, 1 / 6);
    if (!(dtH > 0)) continue;
    var ds = localDate_(r.t), d = out[ds];
    if (!d) { d = out[ds] = { date: ds, nightKwh: 0, dayKwh: 0, heatH: 0, known: 0, n: 0, t8: null, d8: 99, sumW: 0, nW: 0 }; order.push(ds); }
    var h = Number(Utilities.formatDate(new Date(r.t), tz, 'H')) + Number(Utilities.formatDate(new Date(r.t), tz, 'm')) / 60;
    d.n++;
    if (r.heat !== null && r.heat !== undefined) d.known++;
    if (r.heat) { var e = kw * dtH; if (h >= 0.5 && h < 5.5) d.nightKwh += e; else d.dayKwh += e; d.heatH += dtH; }
    if (r.temp !== null && Math.abs(h - 8) < d.d8) { d.d8 = Math.abs(h - 8); d.t8 = d.d8 < 0.34 ? r.temp : d.t8; }
    if (r.temp !== null && h >= 8 && h < 17) { d.sumW += r.temp; d.nW++; }
  }
  var P = o.plug || {};
  Object.keys(P).forEach(function (ds) { if (!out[ds] && ds >= localDate_(first) && ds <= localDate_(nowMs)) { out[ds] = { date: ds, nightKwh: 0, dayKwh: 0, heatH: 0, known: 0, n: 0, t8: null, d8: 99, sumW: 0, nW: 0 }; order.push(ds); } });
  order.sort();
  return order.reverse().map(function (ds) {
    var d = out[ds], wd = Number(Utilities.formatDate(new Date(dayStartMs_(ds) + 12 * 3600e3), tz, 'u')), pg = P[ds], estKwh = d.nightKwh + d.dayKwh, measured = false;
    if (pg && pg.kwh >= 0) {   // the Tapo plug's own meter replaces the estimate; the split of any long gap follows the estimate's split
      var nShare = estKwh > 0 ? d.nightKwh / estKwh : 0;
      d.nightKwh = pg.nightKwh + pg.unsplitKwh * nShare; d.dayKwh = pg.dayKwh + pg.unsplitKwh * (1 - nShare);
      var sc = d.nightKwh + d.dayKwh > 0 ? pg.kwh / (d.nightKwh + d.dayKwh) : 1; d.nightKwh *= sc; d.dayKwh *= sc;
      if (pg.heatH !== undefined && pg.heatH !== null) d.heatH = pg.heatH;
      measured = true;
    }
    return { date: ds, measured: measured, estKwh: Math.round(estKwh * 10) / 10, today: ds === localDate_(nowMs), workday: shWorkday_(ds, wd, o.daysOff || ''), nightKwh: Math.round(d.nightKwh * 10) / 10, dayKwh: Math.round(d.dayKwh * 10) / 10,
      costP: measured && pg.p !== undefined ? pg.p : Math.round(d.nightKwh * nightP + d.dayKwh * dayP), flat: !!(pg && pg.flat), fullKwh: measured && pg.p !== undefined && !pg.flat ? Math.round(Math.max(0, pg.kwh - pg.cheapKwh) * 10) / 10 : null, battPct: Math.round(d.dayKwh / usable * 100), heatH: Math.round(d.heatH * 10) / 10,
      t8: d.t8, avgWork: d.nW ? Math.round(d.sumW / d.nW * 10) / 10 : null, coverage: Math.round(Math.min(1, d.n / 144) * 100), known: d.n ? Math.round(d.known / d.n * 100) : 0 };
  }).slice(0, days);
}

/** One line in the ShControl tab (its header is written first if the tab is new). */
function shLog_(row) { var sh = sheet_('ShControl'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'date', 'block', 'wanted_c', 'heater_was_c', 'result']); sh.appendRow(row); }


/**
 * The summerhouse calendar (Summerhouse page): [{id, from, to, kind: 'off'|'in', until}] with local dates. 'off' = a day off (no heating,
 * desk plugs kept off); 'in' = treated as a working day even on a weekend or bank holiday, optionally warm until a later hour. A day in
 * beats a day off. Temperatures always come from the plan's own logic. The old "Extra days off" setting is moved in once.
 */
function shCal_() {
  var p = PropertiesService.getScriptProperties(), a = parseJson_(p.getProperty('SH_CAL'), null);
  if (!Array.isArray(a)) {
    a = [];
    String(prop_('SH_DAYS_OFF', '') || '').split(',').forEach(function (part, i) { var m = part.trim().match(/^(\d{4}-\d{2}-\d{2})(?:\s*(?:\.\.|to)\s*(\d{4}-\d{2}-\d{2}))?$/); if (m) a.push({ id: 'm' + i, from: m[1], to: m[2] || m[1], kind: 'off' }); });
    parseJson_(p.getProperty('SH_WARM_DAYS'), []).forEach(function (w, i) { if (w && w.date) a.push({ id: 'w' + i, from: w.date, to: w.date, kind: 'in', until: w.to > 17 ? w.to : null }); });
    p.setProperty('SH_CAL', JSON.stringify(a)); p.deleteProperty('SH_DAYS_OFF'); p.deleteProperty('SH_WARM_DAYS');
  }
  return a;
}
function shWorkdayAt_(dateStr, weekday) { return shWorkday_(dateStr, weekday, prop_('SH_DAYS_OFF', ''), shCal_()); }
/** What the calendar says about one date: { kind: 'in'|'off'|null, until }. */
function shCalFor_(dateStr) {
  var C = shCal_(), inn = C.filter(function (x) { return x.kind === 'in' && dateStr >= x.from && dateStr <= x.to; });
  if (inn.length) return { kind: 'in', until: inn.reduce(function (m, x) { return Math.max(m, x.until || 0); }, 0) || null };
  return { kind: C.some(function (x) { return x.kind === 'off' && dateStr >= x.from && dateStr <= x.to; }) ? 'off' : null, until: null };
}
/** Pure: check and tidy one entry. Throws a plain message when something is wrong. */
function shCalClean_(from, to, kind, until, todayStr) {
  from = String(from || '').trim(); to = String(to || '').trim() || from;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error('Pick a date');
  if (to < from) throw new Error('The end date is before the start date');
  if (to < todayStr) throw new Error('Those dates have passed');
  if (kind !== 'off' && kind !== 'in') throw new Error('Choose day off or day in');
  var u = Number(until); u = kind === 'in' && u > 17 && u <= 24 ? Math.round(u * 2) / 2 : null;
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 366) throw new Error('Pick a range of a year or less');
  return { from: from, to: to, kind: kind, until: u };
}
function shCalDrop_(from, to) {   // fixed plans for today and tomorrow are made again from the new calendar
  var p = PropertiesService.getScriptProperties(); p.getKeys().forEach(function (k) { if (/^SH_PLAN_\d{4}-\d{2}-\d{2}$/.test(k) && k.slice(8) >= from && k.slice(8) <= to) p.deleteProperty(k); });
}
function shCalAdd(key, from, to, kind, until) {
  requireView_(key); requireOwner_();
  var now = new Date().getTime(), e = shCalClean_(from, to, kind, until, localDate_(now)), list = shCal_().filter(function (x) { return x.to >= localDate_(now); });
  e.id = String(now); list.push(e); list.sort(function (a, b) { return a.from < b.from ? -1 : a.from > b.from ? 1 : 0; });
  PropertiesService.getScriptProperties().setProperty('SH_CAL', JSON.stringify(list.slice(0, 60))); shCalDrop_(e.from, e.to);
  return { calendar: list };
}
function shCalRemove(key, id) {
  requireView_(key); requireOwner_();
  var gone = null, list = shCal_().filter(function (x) { if (String(x.id) === String(id)) { gone = x; return false; } return true; });
  PropertiesService.getScriptProperties().setProperty('SH_CAL', JSON.stringify(list)); if (gone) shCalDrop_(gone.from, gone.to);
  return { calendar: list };
}

/**
 * Nobody in on a working day: when the desk plugs have been at standby for SH_EMPTY_MIN minutes and the door has not opened in that time
 * (from 09:30, so there is time to arrive), the heater holds SH_EMPTY_C instead of the plan's morning or afternoon temperature, until the
 * plugs are in use or the door opens. Never on a booked warm spell (the desk plugs say nothing about a dinner), never at night.
 * Returns { empty, why } and asks GitHub for fresh plug readings when they are old. Pure part: shEmptyDecide_.
 */
var SH_EMPTY_MIN = 90, SH_EMPTY_FROM_H = 9.5;
function shEmptyDecide_(b, workday, h, idle, freshMs, presenceAgoMs, src) {
  if (!workday || !b || (b.kind !== 'morning' && b.kind !== 'afternoon') || h < SH_EMPTY_FROM_H) return { empty: false, why: '' };
  if (presenceAgoMs !== null && presenceAgoMs < SH_EMPTY_MIN * 60e3) return { empty: false, why: (/^motion/i.test(src || '') ? 'movement seen ' : 'the door opened ') + Math.round(presenceAgoMs / 60e3) + ' min ago' };
  if (freshMs === null || freshMs > 25 * 60e3) return { empty: false, why: 'plug readings are old' };
  if (!idle || !idle.idle) return { empty: false, why: idle ? 'desk in use (' + idle.maxW + ' W)' : '' };
  return { empty: true, why: 'nobody in: desk plugs at standby (' + idle.maxW + ' W at most) and no door or movement for ' + SH_EMPTY_MIN + ' minutes' };
}
function shEmptyNow_(plan, b, nowMs) {
  try {
    var cfg = plugCtlCfg_(); if (!cfg.names.length) return { empty: false, why: '' };
    var h = hourOf_(new Date(nowMs)); if (!plan.workday || !b || (b.kind !== 'morning' && b.kind !== 'afternoon') || h < SH_EMPTY_FROM_H) return { empty: false, why: '' };
    var p = PropertiesService.getScriptProperties(), st = parseJson_(p.getProperty('TAPO_STATE'), { made: 0 }), pres = Number(p.getProperty('PRESENCE_AT') || 0);
    var idle = st.made ? plugIdle_(plugPowerSince_(st.made - (SH_EMPTY_MIN + 10) * 60e3), cfg.names, st.made, cfg.idleW, SH_EMPTY_MIN) : null;
    var r = shEmptyDecide_(b, plan.workday, h, idle, st.made ? nowMs - st.made : null, pres ? nowMs - pres : null, p.getProperty('PRESENCE_SRC'));
    // old readings while the desk looked idle: ask for fresh ones (at most every 20 minutes)
    if (!r.empty && /old/.test(r.why) && nowMs - Number(p.getProperty('PLUG_ASK_AT') || 0) > 20 * 60e3) { try { plugAsk_(null, 'Summerhouse: anyone in?'); } catch (ea) { /* next time */ } }
    return r;
  } catch (e) { return { empty: false, why: '' }; }
}


/** The heater is offline in Smart Life during a heating part of the day: if its Tapo plug is off, switch the plug on (same rules as the heater's own
 *  switch: never off, at most 3 a day, and left alone for the day if it is switched off again within the hour). */
function shHeaterPlugCheck_(b, now, ds) {
  if (!b || b.kind === 'off' || b.frost || !ghConfigured_()) return;
  var p = PropertiesService.getScriptProperties(), name = heaterPlugName_(); if (!name) return;
  var st = parseJson_(p.getProperty('TAPO_STATE'), { made: 0, plugs: {} }), q = st.plugs[name] || {};
  if (now - (st.made || 0) > 30 * 60e3) { if (now - Number(p.getProperty('PLUG_ASK_AT') || 0) > 10 * 60e3) plugAsk_(null, 'Heater offline: is its plug on?'); return; }
  var dec = shSwitchDecide_(b, q.on === false ? false : q.on === true ? true : null, parseJson_(p.getProperty('SH_PLUG_SW'), null), now, ds);
  p.setProperty('SH_PLUG_SW', JSON.stringify(dec.rec));
  if (dec.act === 'on') {
    heaterPlugAskOn_(name, 'heater plug was off during "' + b.name + '"');
    shLog_([new Date(now), ds, b.name, b.c, '', 'the heater\'s plug was off: asked for it to be switched on']);
    log_('WARN', 'Summerhouse: the heater\'s Tapo plug was off during "' + b.name + '", so the app switched it on');
  } else if (dec.act === 'gaveup' && dec.first) {
    shLog_([new Date(now), ds, b.name, b.c, '', 'the heater\'s plug keeps being switched off; left off for the rest of today']);
  }
}


/** One-off live test (3 Dec 2026, Billy asked): within an hour of going live, run the unplugged-heater path as if the plan wanted heat now. Checks that
 *  Smart Life reports the unplugged heater (code 2001), then asks the plug job to switch the heater plug ON (same lock: on only, this plug only).
 *  The heater then holds the evening's 12 C. Logged as "Heater plug live test". */
function heaterPlugLiveTest_() {
  var p = PropertiesService.getScriptProperties(), st = parseJson_(p.getProperty('HEATER_PLUG_TEST2'), null), now = new Date().getTime();
  if (!st) { st = { from: now, state: 'pending' }; p.setProperty('HEATER_PLUG_TEST2', JSON.stringify(st)); }
  if (st.state !== 'pending') return;
  if (now - st.from > 60 * 60e3) { st.state = 'expired'; p.setProperty('HEATER_PLUG_TEST2', JSON.stringify(st)); log_('WARN', 'Heater plug live test: gave up after an hour (' + (st.note || 'no fresh plug reading') + ')'); return; }
  if (st.seen2001 === undefined) {
    try { shHeaterTarget_(); st.seen2001 = false; st.note = 'Smart Life still answers for the heater, so it is not seen as unplugged'; }
    catch (e) { st.seen2001 = /offline|2001/i.test(String(e.message)); st.note = 'Smart Life said: ' + String(e.message).slice(0, 80); }
    p.setProperty('HEATER_PLUG_TEST2', JSON.stringify(st));
  }
  var name = heaterPlugName_(), tp = parseJson_(p.getProperty('TAPO_STATE'), { made: 0, plugs: {} }), q = name ? tp.plugs[name] || {} : {};
  if (!name) { st.state = 'done'; st.note = 'no heater plug found'; p.setProperty('HEATER_PLUG_TEST2', JSON.stringify(st)); log_('WARN', 'Heater plug live test: no heater plug found'); return; }
  if (now - (tp.made || 0) > 30 * 60e3) { if (now - Number(p.getProperty('PLUG_ASK_AT') || 0) > 8 * 60e3) plugAsk_(null, 'Heater plug live test: reading the plugs'); return; }
  if (q.on === true) { st.state = 'done'; st.note = (st.note || '') + '; the heater plug is already on'; p.setProperty('HEATER_PLUG_TEST2', JSON.stringify(st)); log_('INFO', 'Heater plug live test: the plug is already on (' + st.note + ')'); return; }
  heaterPlugAskOn_(name, 'live test (Billy asked)');
  st.state = 'done'; st.asked = now; p.setProperty('HEATER_PLUG_TEST2', JSON.stringify(st));
  log_('INFO', 'Heater plug live test: asked for the heater plug on. Smart Life saw it unplugged: ' + (st.seen2001 ? 'yes' : 'no') + ' (' + st.note + ')');
}


/** One-off (3 Dec 2026, Billy asked: the night heat must run tonight). Before 00:30, do what the night soak needs, one step per reading, so any
 *  refusal shows up while Billy can still fix it by hand: switch the heater on (its own switch, ON only), then if it is in Frost set Gear to
 *  Comfort (the only mode the app may set). The normal plan keeps the 12 C until 00:30 and then 22 C. Each step is written to
 *  live/heater-check.json on GitHub so it can be seen at once. Stops when done, or at 01:00. */
function heaterPrepTonight_() {
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), st = parseJson_(p.getProperty('HEATER_PREP_2'), null);
  if (!st) st = { from: now, state: 'pending', steps: [] };
  var say = function (msg, state) {
    st.steps.push([Utilities.formatDate(new Date(now), CONFIG.tz, 'HH:mm'), msg]); if (state) st.state = state;
    p.setProperty('HEATER_PREP_2', JSON.stringify(st)); log_(state === 'failed' ? 'WARN' : 'INFO', 'Heater check for tonight: ' + msg);
    try { if (ghConfigured_()) ghWriteJson_('live/heater-check.json', st, 'Heater check: ' + msg.slice(0, 80), true); } catch (eg) { /* the log has it */ }
  };
  if (now > new Date('2026-12-04T01:00:00Z').getTime()) { say('stopped at 01:00 (' + ((st.steps.slice(-1)[0] || [])[1] || 'nothing done') + ')', 'expired'); return; }
  if (st.wait && now - st.wait < 8 * 60e3) return;   // give the heater a few minutes to take each change
  var cur; try { cur = shHeaterTarget_(); } catch (e) { say('Smart Life did not answer for the heater: ' + String(e.message).slice(0, 80)); st.wait = now; p.setProperty('HEATER_PREP_2', JSON.stringify(st)); return; }
  var cmd = '/v1.1/m/thing/' + prop_('TUYA_DEVICE_ID') + '/commands';
  if (cur.sw === false) {
    if ((st.swTries || 0) >= 2) { say('the heater is still switched off after 2 tries: please switch it on in Smart Life', 'failed'); return; }
    try { tuyaCall_(cmd, null, tuyaFresh_(), { commands: [{ code: cur.swCode, value: true }] }); st.swTries = (st.swTries || 0) + 1; st.wait = now; say('switched the heater on (it was off)'); }
    catch (e1) { say('Smart Life refused switching the heater on (' + String(e1.message).slice(0, 80) + '): please switch it on in Smart Life', 'failed'); }
    return;
  }
  var m = shModeRead_(now, true);
  if (!m) { say('could not read the heater\'s mode; will try again'); st.wait = now; p.setProperty('HEATER_PREP_2', JSON.stringify(st)); return; }
  if (m.frost) {
    if ((st.modeTries || 0) >= 3) { say('the heater is on but still in ' + m.cur + ' after 3 tries: please set it to Comfort in Smart Life', 'failed'); return; }
    var sc = null; try { sc = shComfortScene_(now); } catch (es) { sc = { ok: false, why: String(es.message).slice(0, 80) }; }
    if (!sc.ok) { if (!st.noScene) { st.noScene = true; say('waiting for the Smart Life scene: ' + sc.why); } st.wait = now; p.setProperty('HEATER_PREP_2', JSON.stringify(st)); return; }
    try { shComfortByScene_(now); st.modeTries = (st.modeTries || 0) + 1; st.wait = now; p.deleteProperty('SH_SHADOW'); say('ran the scene "' + sc.name + '" to set Comfort (it was in ' + m.cur + ')'); }
    catch (e2) { say('Smart Life refused running the scene "' + sc.name + '" (' + String(e2.message).slice(0, 80) + '): please set it to Comfort in Smart Life', 'failed'); }
    return;
  }
  say('ready for tonight: the heater is on, in ' + (m.cur || 'Comfort') + ', set to ' + cur.c + ' C (22 C from 00:30)', 'done');
}
