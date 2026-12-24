/**
 * TariffYear.gs - every deal over a full year (24 Dec 2026, Billy: "we need it to be over a full year"). Read only: public prices and our own sheets.
 *
 * Why: the scan prices each deal on the last 14 days. In December Dad sells almost nothing, so a deal that means losing a good export price looked better
 * than it is, and an export deal's December average was used for the summer too.
 *
 * How: each of the next 12 months is played on a dull, a normal and a bright day (the month model in Projection.gs: this roof's own solar, this house's
 * use), half hour by half hour, with the battery bought into and sold from at the best times for that deal's own prices. Agile Outgoing is taken at what
 * each month really paid. The car is charged in the deal's cheapest hours. Battery wear (3p/kWh) decides whether a
 * trade is worth it but is never in the money. Two figures (24 Dec 2026, Billy: "does it take into account the price cap rise and fall predictions"):
 * netP: variable deals' unit prices follow the price-cap forecast month by month (PriceOutlook, or the supplier's own published change), fixed deals stay put
 * for their term. nowP: today's prices all year. Every deal gets the same treatment, the one Dad is on too, so the difference is the deal.
 * How well the battery is run matters as much as the deal, and so does the Agile year (24 Dec 2026 audit). So each deal is played up to four ways: selling battery
 * power at the best times and never selling it, at the last year's Agile prices and the year before's. The figure shown is their average, with the lowest and
 * highest. Export deals from other suppliers pay for solar only (the Smart Export Guarantee), so battery power bought from the grid is never sold on them.
 * Deals whose import price moves every half hour or day (Agile, trackers) have no year figure: two weeks of prices can't show their year.
 */
var TY_STEP = 0.5;   // battery steps, kWh

/** Pure: the best running of one day that repeats (the battery ends where it started). D: {load, pv} kW x48; I, E: p/kWh x48; B: {cap (usable kWh), kw, ac, exKw, ec, ed, wear, solarOnly (true: only spare solar is paid for, never battery power)}.
 *  Returns {impP, expP, impKwh, expKwh}: money and energy for the day. */
function tyDay_(D, I, E, B) {
  var M = Math.max(1, Math.round(B.cap / TY_STEP)), S = B.cap / M, n = 3 * 48, lim = B.exKw * 0.5, paid = function (i, y) { var e = Math.min(-y, lim); return B.solarOnly ? Math.min(e, Math.max(0, (D.pv[i] - D.load[i]) * 0.5)) : e; }, VS = [], V = [], j, r, slots = [];
  // what each half hour allows: fixed steps in or out, plus exactly covering the house (or storing exactly the spare solar), as the inverter does by itself
  for (r = 0; r < 48; r++) {
    var net = (D.load[r] - D.pv[r]) * 0.5, out = Math.min(B.kw, Math.max(0, B.ac - D.pv[r])) * 0.5 / B.ed, inn = B.kw * 0.5 * B.ec, a = [], k;
    for (k = -Math.floor(out / S + 1e-9); k <= Math.floor(inn / S + 1e-9); k++) a.push(k * S);
    a.push(net > 0 ? -Math.min(net / B.ed, out) : Math.min(-net * B.ec, inn));
    slots.push(a.map(function (d) { var y = net + (d > 0 ? d / B.ec : d * B.ed); return { d: d, c: (y > 0 ? y * I[r] : -paid(r, y) * E[r]) - (d < 0 ? d * B.wear : 0), y: y }; }));
  }
  var at = function (v, x) { var q = x / S, f = Math.floor(q + 1e-9); if (f >= M) return v[M]; if (f < 0) return v[0]; var g = q - f; return g < 1e-9 ? v[f] : v[f] * (1 - g) + v[f + 1] * g; };
  // an action that would overfill or overdraw is cut short at the full or empty mark
  var pick = function (sl, i, x, v) {
    var b = 1e18, bs = null;
    for (var q = 0; q < sl.length; q++) {
      var o = sl[q], d = o.d, c = o.c, y = o.y;
      if (x + d < -1e-9 || x + d > B.cap + 1e-9) { if (q !== sl.length - 1) continue; d = d < 0 ? -x : B.cap - x; y = (D.load[i] - D.pv[i]) * 0.5 + (d > 0 ? d / B.ec : d * B.ed); c = (y > 0 ? y * I[i] : -paid(i, y) * E[i]) - (d < 0 ? d * B.wear : 0); }
      var z = c + at(v, x + d); if (z < b - 1e-9) { b = z; bs = { d: d, y: y }; }
    }
    return bs ? { v: b, d: bs.d, y: bs.y } : { v: 1e18, d: 0, y: 0 };
  };
  for (j = 0; j <= M; j++) V[j] = 0;
  for (r = n - 1; r >= 0; r--) { if (r < 96) VS[r] = V; var W = []; for (j = 0; j <= M; j++) W[j] = pick(slots[r % 48], r % 48, j * S, V).v; V = W; }
  // the first day only settles the starting level; the second is counted
  var x = 0, x1 = 0, o = { impP: 0, expP: 0, impKwh: 0, expKwh: 0 };
  for (r = 0; r < 96; r++) {
    if (r === 48) x1 = x; var t = pick(slots[r % 48], r % 48, x, VS[r]); x = Math.max(0, Math.min(B.cap, x + t.d)); if (r < 48) continue;
    if (t.y > 0) { o.impP += t.y * I[r % 48]; o.impKwh += t.y; } else { var e = paid(r % 48, t.y); o.expP += e * E[r % 48]; o.expKwh += e; }
  }
  if (Math.abs(x - x1) > 1e-6) o.impP -= (x - x1) / B.ec * Math.min.apply(null, I);   // anything left over is worth what it cost to put in
  return o;
}

/** Pure: one price all day. */
function tyFlat_(v) { var a = []; for (var i = 0; i < 48; i++) a.push(v); return a; }

/** Pure: the average of the 8 cheapest half hours, where the car charges. */
function tyCheap_(I) { var a = I.slice().sort(function (x, y) { return x - y; }).slice(0, 8), t = 0; a.forEach(function (v) { t += v; }); return t / 8; }

/** Pure: one import deal with one export deal over 12 months. months: [{ym, days, pv, load}] (kWh a day), shape: 48 shares of a day's house use; I: 48 prices, stand p/day; X: a function of the month (0-11) giving 48 prices. */
function tyPair_(months, shape, lat, B, carKwh, I0, stand, X, idx) {   // idx: 12 factors on the unit prices, or nothing for today's
  var t = { impP: 0, expP: 0, impKwh: 0, expKwh: 0, standP: 0, carP: 0 };
  months.slice(0, 12).forEach(function (mm, q0) {
    var f0 = idx ? idx[q0] : 1, I = I0.map(function (v) { return v * f0; }), cheap = tyCheap_(I), m = Number(mm.ym.slice(5, 7)) - 1, E = X(m), load = shape.map(function (v) { return v * mm.load / 0.5; });
    PROJ_WEATHER.forEach(function (w) { var d = tyDay_({ load: load, pv: battery2SolarLocal_(mm.pv * w.k, m, lat) }, I, E, B), q = w.w * mm.days; ['impP', 'expP', 'impKwh', 'expKwh'].forEach(function (f) { t[f] += d[f] * q; }); });
    t.standP += stand * mm.days; t.carP += carKwh * cheap * mm.days;
  });
  t.netP = t.impP + t.standP + t.carP - t.expP; return t;
}

/** The house's half-hour shape from the last 14 finished day pictures (the car is not in it), or an even day. */
function tyShape_() {
  var S = [], n = 0, i; for (i = 0; i < 48; i++) S[i] = 0;
  try {
    var sh = sheet_('DayPacks'), last = sh.getLastRow(), from = Math.max(2, last - 24);
    if (last >= 2) sh.getRange(from, 1, last - from + 1, 3).getValues().reverse().forEach(function (r) {
      if (n >= 14) return; var p = parseJson_(r[2], null), L = p && p.fullDay && p.loadKw; if (!L || L.length !== 48) return;
      var tot = 0, ok = true; L.forEach(function (v) { if (typeof v !== 'number') ok = false; else tot += v; }); if (!ok || tot < 4) return; n++; L.forEach(function (v, k) { S[k] += v / tot; });
    });
  } catch (e) { n = 0; }
  return { days: n, s: S.map(function (v) { return n ? v / n : 1 / 48; }) };
}

/** Pure: may this import deal go with this export deal? */
function tyGoes_(row, e) {
  if (e.blocked || !(e.sid === (row.sid || 'other') || e.sid === 'any')) return false;
  if (!!e.flux !== /flux/i.test(row.name)) return false;
  if (/export exclusive/i.test(e.name) && row.slotI && Math.max.apply(null, row.slotI) - Math.min.apply(null, row.slotI) > 0.5) return false;   // E.ON: not with a time-of-use import deal
  return true;
}

/** Pure: the price path with electricity's own cap in it. The outlook is a gas-and-electricity bill; where Ofgem has set the cap, electricity's unit rate against
 *  today's is used, and the outlook only moves it from there. caps: [{from, unitP}] oldest first. */
function tyCapPath_(path, months, caps, today) {
  var at = function (d) { var h = null; (caps || []).forEach(function (c) { if (c.from <= d) h = c; }); return h; }, t = at(today), last = (caps || [])[(caps || []).length - 1], ref = null;
  if (!t || !(t.unitP > 0)) return path;
  return path.map(function (p, i) {
    var d = months[i].ym + '-01', q = new Date(Date.parse(last.from + 'T12:00:00Z')); q.setUTCMonth(q.getUTCMonth() + 3);
    if (ref === null || d < q.toISOString().slice(0, 10)) ref = p.base;   // still inside the last cap period Ofgem has set
    var f = at(d).unitP / t.unitP * (p.base / ref); return { base: f, lo: f * p.lo / p.base, hi: f * p.hi / p.base };
  });
}

/** Adds yr {netP, expP, exName} (pence over 12 months) to every import row that has a daily price pattern, and returns the current deal's own year. */
function tariffYearApply_(now, out, exps, curI, curStand) {
  var model = projModel_(projDaily_(now), now), P = plannerParams_(plannerOverrides_()), lat = CONFIG.lat || 51.80, car = projCarKwhPerDay_(now), H = tyShape_(), AG = agileMonths_(0), AG1 = agileMonths_(1); if (AG1.some(function (x) { return !x; })) AG1 = null;
  if (AG.some(function (x) { return !x; })) return { error: 'Agile\'s monthly prices are still being collected' };
  var B = { cap: P.capKwh - P.reserveKwh, kw: Math.min(P.maxChargeKw, P.maxDischargeKw), ac: 8, exKw: CONFIG.planner.exportLimitKw || 6, ec: P.etaCharge, ed: P.etaDischarge, wear: P.wearPencePerKwh || 3 };
  var flat = function (e) { return !e.slotP || Math.max.apply(null, e.slotP) - Math.min.apply(null, e.slotP) < 0.1; }, full = function (a) { return a && a.length === 48 && a.every(function (v) { return typeof v === 'number' && isFinite(v); }); };
  var isAgile = function (e) { return e && e.sid === 'octopus' && /agile outgoing/i.test(e.name); }, flatDay = function (v) { return tyFlat_(v || 0); };
  // the ways an export deal is played: [48 prices for a month, solar only]
  var ways = function (e) {
    if (!e) return [[function () { return flatDay(0); }, true]];
    if (isAgile(e)) return [[AG, false], [AG, true]].concat(AG1 ? [[AG1, false], [AG1, true]] : []).map(function (w) { return [function (m) { return w[0][m]; }, w[1]]; });
    var a = full(e.slotP) ? e.slotP : flatDay(e.avgP), f = function () { return a; };
    return e.sid === 'octopus' ? [[f, false], [f, true]] : [[f, true]];   // Octopus pays for whatever leaves the house; the others only have to pay for solar
  };
  var t0 = new Date().getTime(), memo = {}, run = function (I, st, e, idx) {
    var k = I.join() + '|' + (e ? e.name + e.code : '') + '|' + (idx ? idx.join() : '');
    if (!memo[k]) { var R = ways(e).map(function (w) { return tyPair_(model.months, H.s, lat, Object.assign({}, B, { solarOnly: w[1] }), car, I, 0, w[0], idx); }), av = function (f) { return R.reduce(function (t, x) { return t + x[f]; }, 0) / R.length; }, N = R.map(function (x) { return x.netP; });
      memo[k] = { netP: av('netP'), expP: av('expP'), impKwh: av('impKwh'), expKwh: av('expKwh'), loP: Math.min.apply(null, N), hiP: Math.max.apply(null, N) }; }
    var m = memo[k], s = st * 365; return Object.assign({}, m, { netP: m.netP + s, loP: m.loP + s, hiP: m.hiP + s });
  };
  // each month's unit price against today's: the forecast for a variable deal, the supplier's own published steps where there are any, 1 while a fix lasts
  var path = tyCapPath_(projPath_(model), model.months, CONFIG.priceCap, localDate_(now)), index = function (row) { var p = projKnownPath_(path, model, row.known || []), term = projTerm_(row), fx = projFixed_(term, row.kind), o = []; for (var i = 0; i < 12; i++) o.push(fx && i < term ? 1 : Math.round(p[i].base * 1000) / 1000); return o.every(function (v) { return v === 1; }) ? null : o; };
  out.forEach(function (r) {
    if (new Date().getTime() - t0 > 150e3) throw new Error('ran out of time');   // Google stops a job at 6 minutes
    if (r.blocked || !full(r.slotI) || /tracker|agile|half-hourly/i.test(String(r.kind))) return;
    var ok = exps.filter(function (e) { return tyGoes_(r, e); }), fl = [true, false].map(function (oc) { return ok.filter(function (e) { return flat(e) && (e.sid === 'octopus') === oc; }).sort(function (a, b) { return (b.avgP || 0) - (a.avgP || 0) || (a.sid === 'any' ? 1 : 0) - (b.sid === 'any' ? 1 : 0); })[0]; }).filter(Boolean), best = null, idx = index(r);   // of the one-rate export deals only the best paid can win, Octopus's and the rest apart (they pay for different things)
    ok.filter(function (e) { return !flat(e); }).concat(fl).forEach(function (e) { var y = run(r.slotI, r.standingP, e, idx); if (!best || y.netP < best.netP) best = Object.assign(y, { exName: e.name, ex: e }); });
    if (!best) best = Object.assign(run(r.slotI, r.standingP, null, idx), { exName: '', ex: null });
    r.yr = { nowP: Math.round(idx ? run(r.slotI, r.standingP, best.ex).netP : best.netP), netP: Math.round(best.netP), loP: Math.round(best.loP), hiP: Math.round(best.hiP), expP: Math.round(best.expP), exName: best.exName, exSid: best.ex ? best.ex.sid : '' };
    if (/^octopus go .*fix/i.test(r.name) && ok.some(isAgile)) r.yr.agP = Math.round(run(r.slotI, r.standingP, ok.filter(isAgile)[0], idx).netP);   // like for like with Dad's deal: only the import price differs
  });
  var ag = exps.filter(function (e) { return e.sid === 'octopus' && /agile outgoing/i.test(e.name); })[0] || { sid: 'octopus', name: 'Agile Outgoing', code: '' }, ci = index({ known: PROJ_CUR_KNOWN_, variable: true, term: 0, kind: '' }), c = run(curI, curStand, ag, ci);
  return { nowP: Math.round(run(curI, curStand, ag).netP), idx: ci, ownSteps: !!(PROJ_CUR_KNOWN_ && PROJ_CUR_KNOWN_.length), netP: Math.round(c.netP), loP: Math.round(c.loP), hiP: Math.round(c.hiP), years: AG1 ? 2 : 1, axle: !!prop_('AXLE_TOKEN'), expP: Math.round(c.expP), impKwh: Math.round(c.impKwh), expKwh: Math.round(c.expKwh), carKwh: car, shapeDays: H.days, solarDays: model.daysObserved };
}
if (typeof module !== 'undefined') module.exports = { tyDay_: tyDay_, tyCheap_: tyCheap_, tyGoes_: tyGoes_ };
