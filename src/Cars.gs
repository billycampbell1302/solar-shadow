/**
 * Cars.gs - the electric car advisor. ADVICE ONLY: it never talks to a car or a charger.
 * It keeps a small log of battery % and odometer readings (CarLog sheet, typed in the Cars tab by the owner), works out how far
 * each car goes in a typical day and week, estimates the battery level now, and plans the next 7 nights: which car goes on the
 * charger, to what level, and roughly what it costs, so neither car drops below the "never get low" level. With one charger, only
 * one car can charge a night. It also shows, month by month, how much solar would be spare (above the export limit) for the cars.
 *
 * Settings (Setup tab): CAR_ADVISOR on/off (default on), CAR_DAD on/off (default off until Dad has a car) with CAR_DAD_MODEL,
 * CAR_DAD_KWH, CAR_DAD_MPKWH, CAR_BILLY_MPKWH, CAR_BILLY_WEEK_MILES, CAR_DAD_WEEK_MILES, CAR_MIN_PCT, CAR_TARGET_PCT.
 */
var CAR_CHARGE_EFF = 0.9;

function carOn_(name, dflt) { return String(prop_(name, dflt)).toLowerCase() !== 'off'; }

function carsList_(todayStr) {
  var cars = [];
  (CONFIG.cars || []).forEach(function (c) {
    if (c.owner !== 'Billy') return;
    cars.push({ id: 'billy', owner: 'Billy', model: c.model, kwh: c.batteryKwh, mpk: Number(prop_('CAR_BILLY_MPKWH')) || c.milesPerKwh || 3.8, from: c.from || '2000-01-01', milesFrom: c.milesFrom || c.from || '2000-01-01', week: Number(prop_('CAR_BILLY_WEEK_MILES')) || 154, lfp: /lfp/i.test(c.model) });
  });
  if (String(prop_('CAR_DAD', 'off')).toLowerCase() === 'on') {
    var model = prop_('CAR_DAD_MODEL', 'Dad\'s electric car');
    cars.push({ id: 'dad', owner: 'Dad', model: model, kwh: Number(prop_('CAR_DAD_KWH')) || 60, mpk: Number(prop_('CAR_DAD_MPKWH')) || 3.5, from: '2000-01-01', week: Number(prop_('CAR_DAD_WEEK_MILES')) || 154, lfp: /lfp/i.test(model) });
  }
  cars.forEach(function (c) { c.started = c.from <= todayStr; });
  return cars;
}

function carLogRows_() {
  var sh = sheet_('CarLog'), last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r) {
    var t = Number(r[0]), soc = Number(r[2]), odo = r[3] === '' || r[3] === null ? null : Number(r[3]);
    if (!t || isNaN(soc)) return; out.push({ t: t, car: String(r[1]), soc: soc, odo: odo === null || isNaN(odo) ? null : odo });
  });
  return out.sort(function (a, b) { return a.t - b.t; });
}

/** Owner only: add a battery (and optional odometer) reading for a car. */
function carLogAdd(car, socPct, odometer) {
  requireOwner_();
  var id = String(car || '').toLowerCase(), soc = Number(socPct), odo = odometer === '' || odometer === null || odometer === undefined ? '' : Number(odometer);
  if (id !== 'billy' && id !== 'dad') throw new Error('Pick a car');
  if (isNaN(soc) || soc < 0 || soc > 100) throw new Error('Battery % must be between 0 and 100');
  if (odo !== '' && (isNaN(odo) || odo < 0)) throw new Error('Odometer must be a number of miles');
  sheet_('CarLog').appendRow([new Date().getTime(), id, soc, odo]);
  return getCars('');
}

/** Pure planner: cars with soc/dailyPct/kwh/target, night count, min level. Returns one row per night. */
function carsPlanNights_(cars, nights, dates, minPct, targetPct, nightP, capKwh) {
  var soc = {}, lastFull = {}, rows = [], i;
  cars.forEach(function (c) { soc[c.id] = c.socNow; lastFull[c.id] = c.daysSinceFull === null ? 99 : c.daysSinceFull; });
  for (i = 0; i < nights; i++) {
    var act = cars.filter(function (c) { return dates[i] >= c.from_; }), best = null, bestSlack = 1e9;
    act.forEach(function (c) {
      var slack = (soc[c.id] - minPct) / Math.max(c.dailyPct, 0.1);       // days of driving left above the minimum
      c._slack = slack;
      if (soc[c.id] - c.dailyPct < minPct + c.dailyPct && slack < bestSlack) { best = c; bestSlack = slack; }   // cannot afford to skip a second night
    });
    var row = { date: dates[i], cars: [], note: '' };
    act.forEach(function (c) {
      var from = soc[c.id], to = from, kwh = 0, costP = 0, charge = best && best.id === c.id;
      if (charge) {
        to = c.lfp && lastFull[c.id] >= 6 ? 100 : targetPct; if (to < from) to = from;
        kwh = (to - from) / 100 * c.kwh / CAR_CHARGE_EFF;
        if (capKwh && kwh > capKwh) { kwh = capKwh; to = Math.min(to, from + kwh * CAR_CHARGE_EFF / c.kwh * 100); row.note = (row.note ? row.note + ' ' : '') + 'The charger can only put in about ' + Math.round(capKwh) + ' kWh in the cheap window, so ' + c.owner + '\'s car reaches ' + Math.round(to) + '%, not ' + targetPct + '%.'; }
        costP = kwh * nightP; lastFull[c.id] = to >= 99 ? 0 : lastFull[c.id] + 1;
      } else lastFull[c.id]++;
      var end = Math.max(0, to - c.dailyPct);
      row.cars.push({ id: c.id, owner: c.owner, charge: charge, fromPct: Math.round(from), toPct: Math.round(to), endPct: Math.round(end), kwh: round_(kwh, 1), costP: Math.round(costP), full: charge && to >= 99, low: end < minPct });
      soc[c.id] = end;
    });
    var need = act.filter(function (c) { return soc[c.id] < minPct + c.dailyPct; });
    if (best && need.length > 1) row.note = 'Both cars are getting low: ' + best.owner + '\'s goes on first, the other needs the charger next.';
    rows.push(row);
  }
  return rows;
}

function getCars(key) {
  requireView_(key);
  if (!carOn_('CAR_ADVISOR', 'on')) return { enabled: false, owner: isOwner_() };
  var now = new Date().getTime(), today = localDate_(now), cars = carsList_(today), log = carLogRows_();
  var minPct = Math.max(5, Math.min(60, Number(prop_('CAR_MIN_PCT')) || 20)), targetPct = Math.max(50, Math.min(100, Number(prop_('CAR_TARGET_PCT')) || 90));
  var t = tariffAt_(today);
  var nightP = t.night, out = { enabled: true, owner: isOwner_(), generated: now, minPct: minPct, targetPct: targetPct, nightP: nightP, tariff: t.name, cars: [], plan: [], months: [], log: [], dadOn: !!cars.filter(function (c) { return c.id === 'dad'; }).length };
  cars.forEach(function (c) {
    var mine = log.filter(function (r) { return r.car === c.id; }), recent = mine.filter(function (r) { return r.odo !== null && r.t >= now - 28 * 86400e3; });
    var daily = c.week / 7, src = 'your estimate of ' + c.week + ' miles a week';
    var mfrom = c.milesFrom ? dayStartMs_(c.milesFrom) : 0, mi = carMiles_(mine.filter(function (r) { return r.t >= mfrom; }), now);
    if (mi.perDay !== null) { daily = mi.perDay; src = 'measured from the car\'s odometer over the last ' + (mi.spanDays >= 1.5 ? Math.round(mi.spanDays) + ' days' : 'day'); }
    var dailyKwh = daily / c.mpk, dailyPct = dailyKwh / c.kwh * 100, last = mine.length ? mine[mine.length - 1] : null, socNow = 50, known = false, asOf = null;
    if (last) { var days = (now - last.t) / 86400e3; socNow = Math.max(0, last.soc - days * dailyPct); known = true; asOf = last.t; }
    var lastFull = null; mine.forEach(function (r) { if (r.soc >= 99) lastFull = r.t; });
    c.dailyPct = dailyPct; c.socNow = socNow; c.from_ = c.from; c.daysSinceFull = lastFull ? Math.floor((now - lastFull) / 86400e3) : null;
    out.cars.push({ id: c.id, owner: c.owner, model: c.model, kwh: c.kwh, mpk: c.mpk, from: c.from, started: c.started, lfp: c.lfp, dailyMiles: round_(daily, 1), dailySource: src, weekMiles: round_(daily * 7, 0), weekKwh: round_(dailyKwh * 7 / CAR_CHARGE_EFF, 1), weekCostP: Math.round(dailyKwh * 7 / CAR_CHARGE_EFF * nightP),
      miles: mi, socNow: Math.round(socNow), socKnown: known, asOf: asOf, rangeMiles: Math.round(socNow / 100 * c.kwh * c.mpk), fullRangeMiles: Math.round(c.kwh * c.mpk), daysToMin: round_(Math.max(0, (socNow - minPct) / Math.max(dailyPct, 0.1)), 1), logged: mine.length });
  });
  var dates = []; for (var i = 0; i < 7; i++) dates.push(localDate_(now + i * 86400e3 + 12 * 3600e3));
  var nh = t.nightTo > t.nightFrom ? t.nightTo - t.nightFrom : 24 - t.nightFrom + t.nightTo, chargerKw = Math.max(1, Math.min(22, Number(prop_('CAR_CHARGER_KW')) || 7));
  out.capKwh = round_(chargerKw * nh, 0); out.chargerKw = chargerKw; out.nightHours = nh;
  out.plan = carsPlanNights_(cars.filter(function (c) { return true; }), 7, dates, minPct, targetPct, nightP, chargerKw * nh);
  out.log = log.slice(-12).reverse().map(function (r) { return { t: r.t, car: r.car, soc: r.soc, odo: r.odo }; });
  // spare solar for the cars, by month (from the tariff projection model)
  try {
    // the yearly projection behind this takes 10-20 s and only changes with the day's data: kept for 12 hours (13 Dec 2026)
    var pc = null; try { pc = CacheService.getScriptCache(); } catch (ecs) { pc = null; }
    var pk = 'carProj|' + BUILD_NO + '|' + today, model = pc ? parseJson_(pc.get(pk), null) : null, need = 0; if (model && !(model.months && model.months.length >= 12)) model = null;
    if (!model) { var m0 = projModel_(projDaily_(now), now); model = { cap: m0.cap, months: m0.months.slice(0, 12).map(function (m) { return { ym: m.ym, surDay: m.surDay, expDay: m.expDay }; }) }; if (pc && model.months.length >= 12) try { pc.put(pk, JSON.stringify(model), 43200); } catch (epc) { /* too big: work it out each time */ } } out.cars.forEach(function (c) { if (c.started || true) need += c.dailyMiles / c.mpk; });
    out.needKwhDay = round_(need, 1);
    out.months = model.months.slice(0, 12).map(function (m) { var spare = Math.max(0, m.surDay - m.expDay); return [m.ym, round_(m.surDay, 1), round_(spare, 1), need > 0 ? Math.min(100, Math.round(m.surDay / need * 100)) : 0]; });
    out.exportCap = model.cap;
  } catch (e) { out.monthsError = e.message; }
  try { out.zappi = zappiWeek_(new Date(now)); } catch (ez) { out.zappiError = String(ez.message).slice(0, 80); }
  try { out.zappiStatus = zappiStatusView_(now); } catch (ezs) { out.zappiStatus = null; }
  return out;
}

/**
 * Pure: real miles from the odometer readings Tessie logs (rows of {t, odo} for one car, oldest first).
 * today = since the last reading before local midnight; week = over the last 7 days; perDay = the week's miles per day once the readings
 * span at least 20 hours (until then null, and the plan uses the estimate in Settings). odoNow = the latest odometer.
 */
function carMiles_(rows, nowMs) {
  var r = (rows || []).filter(function (x) { return x.odo !== null && x.odo !== undefined && !isNaN(x.odo); });
  var out = { today: null, week: null, perDay: null, spanDays: 0, odoNow: r.length ? r[r.length - 1].odo : null, since: null };
  if (r.length < 2) return out;
  var last = r[r.length - 1], mid = dayStartMs_(localDate_(nowMs)), wk = nowMs - 7 * 86400e3;
  var before = null; r.forEach(function (x) { if (x.t <= mid) before = x; });
  var base = before || r.filter(function (x) { return x.t >= mid; })[0];
  if (base && last.odo >= base.odo) out.today = Math.round((last.odo - base.odo) * 10) / 10;
  var w0 = null; r.forEach(function (x) { if (!w0 && x.t >= wk) w0 = x; });
  if (w0 && last.t > w0.t && last.odo >= w0.odo) {
    out.week = Math.round((last.odo - w0.odo) * 10) / 10; out.spanDays = Math.round((nowMs - w0.t) / 86400e3 * 10) / 10; out.since = w0.t;
    if (nowMs - w0.t >= 20 * 3600e3) out.perDay = Math.round(out.week / Math.max(1, (nowMs - w0.t) / 86400e3) * 10) / 10;
  }
  return out;
}
