/**
 * Gas.gs - the Gas tab of the Tariffs section. Reads Dad's smart gas meter through the Octopus key, then prices that real use on every gas deal
 * open to him (prices come from live/gas.json, saved by the same GitHub job as the electricity prices). Read-only.
 *
 * Gas use is very seasonal, so a few weeks of winter readings are scaled to a year with a UK monthly shape before pricing. Each month is priced at
 * the rate in force in the middle of it, so a price step that a supplier has already published is counted. Gas price changes that nobody has
 * published yet are NOT forecast (the electricity outlook is not applied to gas).
 */

var GAS_GH_FILE = 'live/gas.json';
var GAS_SHAPE = [14.5, 13, 11.5, 7.5, 4.5, 3, 2.5, 2.5, 3.5, 7, 11.5, 14];   // share of a year's gas by month, Jan to Dec (any scale; it is normalised)
var GAS_M3_TO_KWH = 11.22;                                                       // m3 x 1.02264 (volume correction) x 39.5 MJ/m3 / 3.6

/** The gas meter on Dad's account and the deal he is on now: { mprn, serial, code } (cached 12 hours). */
function gasMeter_(now) {
  var props = PropertiesService.getScriptProperties(), c = parseJson_(props.getProperty('GAS_METER'), null);
  if (c && now - c.at < 12 * 3600e3) return c;
  var key = prop_('OCTOPUS_API_KEY'); if (!key) throw new Error('Needs the Octopus API key in Settings.');
  var acct = tariffAccountNumber_(key);
  var r = UrlFetchApp.fetch(TARIFF_API + '/accounts/' + encodeURIComponent(acct) + '/', { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') } });
  if (r.getResponseCode() !== 200) throw new Error('Octopus account HTTP ' + r.getResponseCode());
  var pts = []; (parseJson_(r.getContentText(), {}).properties || []).forEach(function (p) { (p.gas_meter_points || []).forEach(function (m) { pts.push(m); }); });
  if (!pts.length) throw new Error('No gas meter on the Octopus account.');
  var mp = pts.filter(function (m) { return String(m.mprn) === String(prop_('OCTOPUS_GAS_MPRN') || ''); })[0] || pts[0];
  var meter = (mp.meters || [])[0] || {}, serial = prop_('OCTOPUS_GAS_SERIAL') || meter.serial_number;
  var ag = (mp.agreements || []).filter(function (a) { return new Date(a.valid_from).getTime() <= now && (!a.valid_to || new Date(a.valid_to).getTime() > now); }).pop();
  var out = { at: now, mprn: String(mp.mprn), serial: serial, code: ag ? ag.tariff_code : '', end: ag && ag.valid_to ? new Date(ag.valid_to).getTime() : 0 };
  props.setProperty('GAS_METER', JSON.stringify(out));
  return out;
}

/** Half-hourly gas readings between two times: [{ t, v }] in the meter's own units. */
function gasRange_(mprn, serial, fromMs, toMs) {
  var key = prop_('OCTOPUS_API_KEY');
  var url = TARIFF_API + '/gas-meter-points/' + mprn + '/meters/' + serial + '/consumption/?page_size=2000&order_by=period&period_from=' + new Date(fromMs).toISOString() + '&period_to=' + new Date(toMs).toISOString(), out = [], pages = 0;
  while (url && pages < 5) {
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') } });
    if (res.getResponseCode() !== 200) throw new Error('Octopus gas consumption HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 120));
    var j = JSON.parse(res.getContentText());
    (j.results || []).forEach(function (r) { out.push({ t: new Date(r.interval_start).getTime(), v: Number(r.consumption) }); });
    url = j.next || null; pages++;
  }
  return out;
}

/** Pure: half-hour readings -> { 'YYYY-MM-DD': raw units used } for days with nearly all their half hours. */
function gasDaySums_(rows) {
  var by = {}; rows.forEach(function (r) { if (isNaN(r.v)) return; var d = localDate_(r.t), o = by[d] || (by[d] = { v: 0, n: 0 }); o.v += r.v; o.n++; });
  var out = {}; Object.keys(by).forEach(function (d) { if (by[d].n >= 46) out[d] = by[d].v; }); return out;
}

function gasShareOfDay_(dateStr) {
  var tot = 0; GAS_SHAPE.forEach(function (x) { tot += x; });
  var y = Number(dateStr.slice(0, 4)), m = Number(dateStr.slice(5, 7)) - 1, dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return GAS_SHAPE[m] / tot / dim;
}

/** Pure: price at a moment from rate rows [[from, to|null, p]] (the last one that has started). */
function gasRateAt_(rows, t) {
  var v = null, f = null; (rows || []).forEach(function (r) { if (r[0] <= t && (r[1] === null || r[1] === undefined || t < r[1]) && (f === null || r[0] > f || (r[0] === f && r[2] < v))) { v = r[2]; f = r[0]; } });   // two prices from the same day: the lower is Direct Debit
  if (v === null && rows && rows.length) v = rows[rows.length - 1][2];
  return v;
}

/** Pure: cost in pence of the next 12 months of gas (kWh for each calendar month, Jan to Dec) from `now`, standing charge included. */
function gasYearCost_(monthKwh, rows, standingP, now) {
  var tot = 0, sum = 0; GAS_SHAPE.forEach(function (x) { sum += x; });
  var d0 = new Date(now), y = d0.getUTCFullYear(), m0 = d0.getUTCMonth(), cost = 0, i;
  for (i = 0; i < 12; i++) {
    var m = (m0 + i) % 12, yy = y + Math.floor((m0 + i) / 12), dim = new Date(Date.UTC(yy, m + 1, 0)).getUTCDate(), mid = Date.UTC(yy, m, 15);
    var kwh = monthKwh[m], rate = gasRateAt_(rows, Math.max(mid, now));
    cost += kwh * rate + standingP * dim;
  }
  return cost;
}


// Typical average outside temperature by calendar month for Essex, Jan to Dec (°C): used to say how much heating a normal year needs
var GAS_NORMAL_TEMP = [4.5, 4.7, 6.8, 9.2, 12.6, 15.6, 17.9, 17.6, 14.9, 11.2, 7.5, 5.1];


/** Monthly gas totals for the last 13 months straight from the meter's history (the API adds them up for us): [{ ym: 'YYYY-MM', raw, days }] for months that are complete. */
function gasMonthly_(mprn, serial, now) {
  var props = PropertiesService.getScriptProperties(), c = parseJson_(props.getProperty('GAS_MONTHLY'), null);
  if (c && now - c.at < 24 * 3600e3) return c.m;
  var key = prop_('OCTOPUS_API_KEY');
  var url = TARIFF_API + '/gas-meter-points/' + mprn + '/meters/' + serial + '/consumption/?group_by=month&page_size=100&period_from=' + new Date(now - 400 * 86400e3).toISOString() + '&period_to=' + new Date(now).toISOString();
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') } });
  if (res.getResponseCode() !== 200) throw new Error('Octopus gas monthly HTTP ' + res.getResponseCode());
  var out = []; (JSON.parse(res.getContentText()).results || []).forEach(function (r) {
    var s = new Date(r.interval_start).getTime(), e = new Date(r.interval_end).getTime(), days = (e - s) / 86400e3;
    if (e <= now && days >= 27 && !isNaN(Number(r.consumption))) out.push({ ym: localDate_(s + 86400e3).slice(0, 7), raw: Number(r.consumption), days: Math.round(days) });
  });
  props.setProperty('GAS_MONTHLY', JSON.stringify({ at: now, m: out }));
  return out;
}

/** Pure: how much heating a day with this average outside temperature needs (heating degree days, 15.5 C base, softened because a day's average hides its cold hours). */
function gasHdd_(tempC) { var x = 15.5 - tempC; return (x + Math.sqrt(x * x + 6.25)) / 2; }

/**
 * Pure: gas use against the weather. Each day's use = a steady part (hot water, cooking) + heating x how cold the day was. Fitted by least squares on the days
 * we have readings AND temperatures for, then applied to a normal Essex year month by month, so a cold winter month uses far more than a summer one.
 * Returns null when there are too few days or the temperature barely varied (the monthly shape is used instead).
 */
function gasWeatherModel_(kwhByDay, tempByDay) {
  var xs = [], ys = [];
  Object.keys(kwhByDay).forEach(function (d) { var t = tempByDay && tempByDay[d]; if (t !== undefined && t !== null && !isNaN(t)) { xs.push(gasHdd_(t)); ys.push(kwhByDay[d]); } });
  var n = xs.length; if (n < 7) return null;
  var mx = 0, my = 0; xs.forEach(function (x) { mx += x / n; }); ys.forEach(function (y) { my += y / n; });
  var sxx = 0, sxy = 0; for (var i = 0; i < n; i++) { sxx += (xs[i] - mx) * (xs[i] - mx); sxy += (xs[i] - mx) * (ys[i] - my); }
  if (sxx < n * 0.8) return null;   // the days were all about the same temperature: nothing to learn the weather link from
  var b = Math.max(0, sxy / sxx), a = my - b * mx;
  if (a < 2) { a = 2; b = Math.max(0, my > a ? (my - a) / mx : 0); }   // hot water and cooking never fall to nothing
  var yr = new Date().getUTCFullYear(), month = [], tot = 0, ss = 0, st = 0;
  for (var m = 0; m < 12; m++) { var dim = new Date(Date.UTC(yr, m + 1, 0)).getUTCDate(); month.push(dim * (a + b * gasHdd_(GAS_NORMAL_TEMP[m]))); tot += month[m]; }
  for (i = 0; i < n; i++) { var p = a + b * xs[i]; ss += (ys[i] - p) * (ys[i] - p); st += (ys[i] - my) * (ys[i] - my); }
  return { baseKwhDay: Math.round(a * 10) / 10, perHdd: Math.round(b * 100) / 100, r2: st > 0 ? Math.round((1 - ss / st) * 100) / 100 : 0, days: n, monthKwh: month, annualKwh: Math.round(tot) };
}

/** Daily average outside temperatures for the last 45 days (Open-Meteo, no key), cached 12 hours: { 'YYYY-MM-DD': C }. */
function gasTemps_(now) {
  var props = PropertiesService.getScriptProperties(), c = parseJson_(props.getProperty('GAS_TEMPS'), null);
  if (c && now - c.at < 12 * 3600e3) return c.t;
  var res = UrlFetchApp.fetch('https://api.open-meteo.com/v1/forecast?latitude=' + CONFIG.lat + '&longitude=' + CONFIG.lon + '&daily=temperature_2m_mean&past_days=45&forecast_days=1&timezone=Europe%2FLondon', { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Weather HTTP ' + res.getResponseCode());
  var j = JSON.parse(res.getContentText()), d = (j.daily || {}), t = {};
  (d.time || []).forEach(function (day, i) { if (d.temperature_2m_mean && d.temperature_2m_mean[i] !== null) t[day] = d.temperature_2m_mean[i]; });
  props.setProperty('GAS_TEMPS', JSON.stringify({ at: now, t: t }));
  return t;
}

/** Pure: a year of gas where the first deal's rates apply until switchMs and the second deal's after (used for "wait until the fixed deal ends, then switch"). */
function gasYearCostWait_(monthKwh, rowsA, stA, rowsB, stB, now, switchMs) {
  var sum = 0; GAS_SHAPE.forEach(function (x) { sum += x; });
  var d0 = new Date(now), y = d0.getUTCFullYear(), m0 = d0.getUTCMonth(), cost = 0, i;
  for (i = 0; i < 12; i++) {
    var m = (m0 + i) % 12, yy = y + Math.floor((m0 + i) / 12), dim = new Date(Date.UTC(yy, m + 1, 0)).getUTCDate(), mid = Math.max(Date.UTC(yy, m, 15), now), a = mid < switchMs;
    cost += monthKwh[m] * gasRateAt_(a ? rowsA : rowsB, mid) + (a ? stA : stB) * dim;
  }
  return cost;
}

/** Pure: every deal priced on this house's gas use. */
function gasCompute_(daily, sources, cur, unit, now, temps, monthly) {
  var days = Object.keys(daily).sort(), kwh = 0, share = 0, rawTot = 0;
  days.forEach(function (d) { rawTot += daily[d]; });
  var perRaw = days.length ? rawTot / days.length : 0;
  if (!unit && monthly && monthly.length) { var mx = 0; monthly.forEach(function (x) { mx = Math.max(mx, x.raw / (x.days || 30)); }); if (mx) perRaw = mx; }
  if (!unit) unit = perRaw && perRaw < 4 ? 'm3' : 'kwh';   // 1 to 3 m3 is a normal winter day; 10 to 60 is kWh
  var f = unit === 'm3' ? GAS_M3_TO_KWH : 1;
  days.forEach(function (d) { kwh += daily[d] * f; share += gasShareOfDay_(d); });
  var kwhByDay = {}; days.forEach(function (d) { kwhByDay[d] = daily[d] * f; });
  var wm = gasWeatherModel_(kwhByDay, temps), sumShape = 0; GAS_SHAPE.forEach(function (x) { sumShape += x; });
  var annual = share > 0 ? kwh / share : 0;
  var monthKwh = wm ? wm.monthKwh : GAS_SHAPE.map(function (x) { return annual * x / sumShape; });   // weather-based when the weather link can be learned, else the typical monthly shape
  if (wm) annual = wm.annualKwh;
  // real monthly totals from the meter's own history beat any estimate: complete months are used as they were, and months with no history are the estimate scaled to match
  var realN = 0, basis = wm ? 'weather' : 'shape';
  if (monthly && monthly.length) {
    var real = {}, ratioSum = 0, ratioN = 0, byM = {};
    monthly.forEach(function (x) { var mi = Number(x.ym.slice(5, 7)) - 1; real[mi] = x.raw * f; byM[mi] = x.days; });
    Object.keys(real).forEach(function (mi) { if (monthKwh[mi] > 0) { ratioSum += real[mi] / monthKwh[mi]; ratioN++; } });
    var k = ratioN ? Math.min(3, Math.max(0.4, ratioSum / ratioN)) : 1;
    monthKwh = monthKwh.map(function (v, mi) { if (real[mi] !== undefined) { realN++; var yy = new Date(now).getUTCFullYear(), dim = new Date(Date.UTC(yy, mi + 1, 0)).getUTCDate(); return real[mi] / (byM[mi] || dim) * dim; } return v * k; });
    var tot = 0; monthKwh.forEach(function (v) { tot += v; }); annual = tot; basis = realN >= 10 ? 'history' : 'history+estimate';
  }
  var label = { octopus: 'Octopus', edf: 'EDF', eonnext: 'E.ON Next' }, deals = [], keep = {};
  Object.keys(sources || {}).forEach(function (sid) {
    (sources[sid] || []).forEach(function (g) {
      keep[g.code] = g; var nm = String(g.name || g.full || g.product), avg = gasRateAt_(g.rows, now), blocked = tariffBlockedBy_({ is_restricted: g.restricted, description: g.desc }, nm, avg, false) || (/\b(drive|pumped|optimise|ev)\b/i.test(nm) ? 'only comes with an electricity deal for an electric car, heat pump or battery' : '');
      deals.push({ sid: sid, supplier: label[sid] || sid, name: sid === 'octopus' ? nm : label[sid] + ' ' + nm, code: g.code, product: g.product, variable: !!g.variable || /\btrack/i.test(nm), tracker: !!g.tracker, term: g.term || 0, exitFeeP: g.exitP || 0,
        unitP: Math.round(avg * 100) / 100, standingP: Math.round(g.standing * 100) / 100, costP: Math.round(gasYearCost_(monthKwh, g.rows, g.standing, now)), blocked: blocked });
    });
  });
  var curDeal = null, curRows = null, curStand = 0;
  if (cur && cur.code) {
    curDeal = deals.filter(function (d) { return d.code === cur.code; })[0];
    if (curDeal) { curRows = keep[cur.code].rows; curStand = keep[cur.code].standing; }
    else if (cur.rows) { curRows = cur.rows; curStand = cur.standing; curDeal = { name: cur.name || cur.code, code: cur.code, unitP: gasRateAt_(cur.rows, now), standingP: cur.standing, costP: Math.round(gasYearCost_(monthKwh, cur.rows, cur.standing, now)), term: 0, variable: !!cur.variable, exitFeeP: cur.exitP || 0 }; }
  }
  // a fixed deal that has not ended yet charges its exit fee to leave early: it is added to every other deal's cost (waiting until it ends avoids it)
  var endMs = cur && cur.end ? cur.end : 0, exitNow = curDeal && endMs > now && !curDeal.variable && curDeal.exitFeeP > 0 ? curDeal.exitFeeP : 0;
  deals.forEach(function (d) {
    var own = curDeal && d.code === curDeal.code;
    d.feeP = own ? 0 : exitNow;
    d.diffP = curDeal ? d.costP + d.feeP - curDeal.costP : null;
    d.waitDiffP = null;
    if (curDeal && curRows && endMs > now && !own && keep[d.code]) d.waitDiffP = Math.round(gasYearCostWait_(monthKwh, curRows, curStand, keep[d.code].rows, keep[d.code].standing, now, endMs) - curDeal.costP);
  });
  deals.sort(function (a, b) { return a.costP - b.costP; });
  return { usage: { days: days.length, from: days[0] || '', to: days[days.length - 1] || '', kwh: Math.round(kwh), perDay: days.length ? Math.round(kwh / days.length * 10) / 10 : 0, annualKwh: Math.round(annual), unit: unit, basis: basis, realMonths: realN, weather: wm ? { baseKwhDay: wm.baseKwhDay, perHdd: wm.perHdd, r2: wm.r2, days: wm.days } : null, monthKwh: monthKwh.map(function (x) { return Math.round(x); }) }, current: curDeal ? Object.assign({}, curDeal, { endMs: endMs, exitNowP: exitNow }) : null, deals: deals };
}

/** The Gas tab: real use priced on every gas deal. Cached 30 minutes; the owner can force a fresh read. */
function getGasTariffs(key, force) {
  requireView_(key);
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), c = parseJson_(props.getProperty('GAS_RESULT'), null);
  if (c && !force && now - c.at < 30 * 60e3) return c.r;
  var r;
  try {
    var m = gasMeter_(now), dc = parseJson_(props.getProperty('GAS_DAILY'), null);
    if (!dc || force || now - dc.at > 3 * 3600e3) {
      dc = { at: now, days: gasDaySums_(gasRange_(m.mprn, m.serial, now - 40 * 86400e3, now)) };
      props.setProperty('GAS_DAILY', JSON.stringify(dc));
    }
    var file = null, note = '';
    try { file = JSON.parse(ghReadText_(GAS_GH_FILE)); } catch (e) { note = 'No gas prices from GitHub yet (the price job saves them every two hours).'; }
    var cur = { code: m.code, end: m.end || 0 };
    if (m.code && !(file && Object.keys(file.sources || {}).some(function (s) { return (file.sources[s] || []).some(function (g) { return g.code === m.code; }); }))) {
      try {   // his own deal may be closed to new customers, so it is not in the open list: ask Octopus for just that one
        var pm = /^G-1R-(.+)-([A-P])$/.exec(m.code);
        if (pm) {
          var base = TARIFF_API + '/products/' + pm[1] + '/', rs = tariffFetchMany_([base, base + 'gas-tariffs/' + m.code + '/standard-unit-rates/?page_size=100', base + 'gas-tariffs/' + m.code + '/standing-charges/?page_size=5']);
          var p0 = rs[0] || {}, rr = ddRates_(rs[1] && rs[1].results), st = (rs[2] && rs[2].results) || [];
          cur.name = p0.display_name || pm[1]; cur.standing = st.length ? Number(st[0].value_inc_vat) : 0;
          cur.variable = !!p0.is_variable; var ge = (p0.single_register_gas_tariffs || {})['_' + pm[2]], gp = ge && (ge.direct_debit_monthly || ge[Object.keys(ge)[0]]); cur.exitP = gp ? Number(gp.exit_fees_inc_vat) || 0 : 0;
          cur.rows = rr.map(function (x) { return [new Date(x.valid_from).getTime(), x.valid_to ? new Date(x.valid_to).getTime() : null, Number(x.value_inc_vat)]; }).sort(function (a, b) { return a[0] - b[0]; });
        }
      } catch (e2) { note += ' Could not read his current gas deal: ' + String(e2.message).slice(0, 100); }
    }
    var temps = null; try { temps = gasTemps_(now); } catch (et) { note += ' No weather data (' + String(et.message).slice(0, 60) + '), so the typical monthly shape was used.'; }
    var monthly = null; try { monthly = gasMonthly_(m.mprn, m.serial, now); } catch (em) { note += ' No monthly history (' + String(em.message).slice(0, 60) + ').'; }
    r = gasCompute_(dc.days, file ? file.sources : {}, cur, prop_('GAS_UNIT') || '', now, temps, monthly);
    r.made = now; r.pricesMade = file ? file.made : 0; r.note = note; r.meter = String(m.serial || '').slice(-4);
    if (!r.usage.days) r.note = (r.note + ' No complete days of gas readings yet.').trim();
  } catch (e) { r = { error: String(e.message).slice(0, 200), made: now, deals: [], usage: { days: 0 } }; }
  if (!r.error) props.setProperty('GAS_RESULT', JSON.stringify({ at: now, r: r }));
  return r;
}
