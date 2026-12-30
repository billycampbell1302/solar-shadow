/**
 * Annual tariff result contract: carB.kwh is Billy's annual charging estimate; the UI must use it, not Y.cars.bKwh.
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
 * power at the best times and never selling it, at the last year's Agile prices and the year before's. The figure shown is last year's prices with the battery sold as
 * well as it has really been sold (tyShareNow_, from the finished days), or as Helm would sell it month by month (CONFIG.helmYear); the range is the best and worst of the four. Export deals from other suppliers pay for solar only (the Smart Export Guarantee), so battery power bought from the grid is never sold on them.
 * Deals whose import price moves every half hour or day (Agile, trackers) have no year figure: two weeks of prices can't show their year.
 */
// How much of what selling could add Helm gets on an export deal with one price all day, where it may sell battery power: 12 days through the year on EDF's prices, 24 Dec 2026, trimmed as helmYear is.
var TY_FLAT_SHARE = [0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8];
var TY_STEP = 0.5;   // battery steps, kWh

/** Pure: the best running of one day that repeats (the battery ends where it started). D: {load, pv} kW x48; I, E: p/kWh x48; B: {cap (usable kWh), kw, ac, exKw, ec, ed, wear, solarOnly (true: only spare solar is paid for, never battery power)}.
 *  Returns {impP, expP, impKwh, expKwh, soldKwh (of the export, what came from the battery), x48 (kWh exported each half hour)}: money and energy for the day. */
function tyDay_(D, I, E, B) {
  // one export price all day: battery power isn't sold in the hours it was bought in, as in the planner (cheapSellOverP, 24 Dec 2026)
  var loI = Math.min.apply(null, I), one = !B.solarOnly && Math.max.apply(null, E) - Math.min.apply(null, E) < 1 && Math.max.apply(null, I) - loI > 1;
  var M = Math.max(1, Math.round(B.cap / (B.step || TY_STEP))), S = B.cap / M, n = 3 * 48, lim = B.exKw * 0.5, paid = function (i, y) { var e = Math.min(-y, lim); return B.solarOnly || (one && I[i] <= loI + 0.01) ? Math.min(e, Math.max(0, (D.pv[i] - D.load[i]) * 0.5)) : e; }, VS = [], V = [], j, r, slots = [];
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
  var x = 0, x1 = 0, o = { impP: 0, expP: 0, impKwh: 0, expKwh: 0, soldKwh: 0, x48: tyFlat_(0) };
  for (r = 0; r < 96; r++) {
    if (r === 48) x1 = x; var t = pick(slots[r % 48], r % 48, x, VS[r]); x = Math.max(0, Math.min(B.cap, x + t.d)); if (r < 48) continue;
    if (t.y > 0) { o.impP += t.y * I[r % 48]; o.impKwh += t.y; } else { var e = paid(r % 48, t.y); o.expP += e * E[r % 48]; o.expKwh += e; o.x48[r % 48] = e; o.soldKwh += Math.max(0, e - Math.max(0, (D.pv[r % 48] - D.load[r % 48]) * 0.5)); }
  }
  if (Math.abs(x - x1) > 1e-6) o.impP -= (x - x1) / B.ec * Math.min.apply(null, I);   // anything left over is worth what it cost to put in
  return o;
}

/** Pure: one price all day. */
function tyFlat_(v) { var a = []; for (var i = 0; i < 48; i++) a.push(v); return a; }

/** Pure: the average of the 8 cheapest half hours, where the car charges. */
function tyCheap_(I) { var a = I.slice().sort(function (x, y) { return x - y; }).slice(0, 8), t = 0; a.forEach(function (v) { t += v; }); return t / 8; }

/** Pure: one import deal with one export deal over 12 months. months: [{ym, days, pv, load}] (kWh a day), shape: 48 shares of a day's house use; I: 48 prices, stand p/day; X: a function of the month (0-11) giving 48 prices. */
function tyPair_(months, shape, lat, B, carKwh, I0, stand, X, idx, rough) {   // shape: 48 shares, or 12 of them by calendar month; carKwh: kWh a day, or one for each of the 12 months played; rough: normal days only; idx: 12 factors on the unit prices, or nothing for today's
  var t = { impP: 0, expP: 0, impKwh: 0, expKwh: 0, soldKwh: 0, standP: 0, carP: 0, days: 0, m: [], q: [], sum: tyFlat_(0), win: tyFlat_(0) }, nd = [0, 0], by = shape[0] && shape[0].length === 48;
  months.slice(0, 12).forEach(function (mm, q0) {
    var f0 = idx ? idx[q0] : 1, I = I0.map(function (v) { return v * f0; }), cheap = tyCheap_(I), m = Number(mm.ym.slice(5, 7)) - 1, E = X(m), ck = carKwh && carKwh.length ? carKwh[q0] : carKwh, load = (by ? shape[m] : shape).map(function (v) { return v * mm.load / 0.5; });
    var su = m >= 3 && m <= 8, was = t.impP - t.expP, mq = { m: m, days: mm.days, cheap: cheap, su: su, impP: 0, expP: 0, impKwh: 0, expKwh: 0, soldKwh: 0, x: tyFlat_(0) }; nd[su ? 0 : 1] += mm.days; t.q.push(mq); t.days += mm.days;
    (rough ? [{ k: 1, w: 1 }] : PROJ_WEATHER).forEach(function (w) { var d = tyDay_({ load: load, pv: battery2SolarLocal_(mm.pv * w.k, m, lat) }, I, E, B), q = w.w * mm.days; ['impP', 'expP', 'impKwh', 'expKwh', 'soldKwh'].forEach(function (f) { t[f] += d[f] * q; mq[f] += d[f] * q; }); d.x48.forEach(function (v, i) { t[su ? 'sum' : 'win'][i] += v * q; mq.x[i] += v * q; }); });
    t.standP += stand * mm.days; t.carP += ck * cheap * mm.days; t.m.push(t.impP - t.expP - was + (stand + ck * cheap) * mm.days);
  });
  t.sum = t.sum.map(function (v) { return v / (nd[0] || 1); }); t.win = t.win.map(function (v) { return v / (nd[1] || 1); });
  t.netP = t.impP + t.standP + t.carP - t.expP; return t;
}

/**
 * Pure: what each car takes from the charger, kWh a day for each month played (24 Dec 2026, Billy: Dad's car comes in late March or early April).
 * C: CONFIG.carYear; seen: {kwh, days, months: [12 counts of those days]} from the zappi for Billy's car; dad: {on, week (miles)} once his is switched on in Settings.
 * Billy's starts at the miles he gave and moves to what is really charged, with 30 days' weight on what he gave. Cold weather costs range, so both follow the season.
 */
function tyCars_(C, months, seen, dad) {
  var day = function (miles) { return miles / 365 / C.milesPerWallKwh; }, b = day(C.billyMiles), n = seen ? seen.days : 0;
  if (n >= 14 && seen.kwh > 0) { var f = 0; seen.months.forEach(function (c, m) { f += c * C.season[m]; }); b = (b * 30 + seen.kwh / f * n) / (30 + n); }
  var d = day(dad && dad.on && dad.week > 0 ? dad.week * 365 / 7 : C.dadMiles), o = { b: [], d: [], byear: Math.round(b * 365), miles: Math.round(b * 365 * C.milesPerWallKwh / 100) * 100, dadFrom: dad && dad.on ? null : C.dadFrom, dmiles: Math.round(d * 365 * C.milesPerWallKwh / 100) * 100, dadOn: !!((dad && dad.on) || C.dadFrom), days: n };
  months.forEach(function (mm) {
    var m = Number(mm.ym.slice(5, 7)) - 1, first = mm.ym + '-01', share = dad && dad.on ? 1 : !C.dadFrom ? 0 : first >= C.dadFrom ? 1 : mm.ym === C.dadFrom.slice(0, 7) ? (mm.days - Number(C.dadFrom.slice(8, 10)) + 1) / mm.days : 0;
    o.b.push(b * C.season[m]); o.d.push(d * C.season[m] * share);
  });
  return o;
}
/** The two cars from what is logged and set. */
function tyCarsNow_(now, months) {
  var C = CONFIG.carYear, today = localDate_(now), L = carsList_(today), me = L.filter(function (c) { return c.id === 'billy'; })[0], dad = L.filter(function (c) { return c.id === 'dad'; })[0], seen = null;
  try {
    var from = me.milesFrom, lo = localDate_(now - 366 * 86400e3); if (from < lo) from = lo;
    var ok = function (r) { return r.date >= from && r.date < today; }, rows = zappiRealRows_(zappiRowsAll_().filter(ok)); if (dad) rows = zappiRowsByCar_(rows, carLogRows_(), 'billy', true).filter(function (r) { return r.car === 'billy'; });
    seen = { kwh: 0, days: 0, months: tyFlat_(0).slice(0, 12) }; rows.forEach(function (r) { seen.kwh += r.boostKwh + r.divertKwh; });
    for (var d = from; d < today; d = localDate_(dayStartMs_(d) + 36 * 3600e3)) { seen.days++; seen.months[Number(d.slice(5, 7)) - 1]++; }
  } catch (e) { seen = null; }
  return tyCars_(C, months, seen, { on: !!dad, week: dad && dad.week });
}

/** Pure: each calendar month's half-hour shape, between a day with nothing heated and a winter day. */
function tyShapes_(warm, cold, by) { return by.map(function (w) { return cold.map(function (v, i) { return v * w + warm[i] * (1 - w); }); }); }

/** The house's half-hour shape from the last 14 finished day pictures (the car is not in it, and Christmas is left out), or an even day. */
function tyShape_() {
  var S = [], n = 0, i; for (i = 0; i < 48; i++) S[i] = 0;
  try {
    var sh = sheet_('DayPacks'), last = sh.getLastRow(), from = Math.max(2, last - 38);
    if (last >= 2) sh.getRange(from, 1, last - from + 1, 3).getValues().reverse().forEach(function (r) {
      if (n >= 14 || xmasDay_(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0])) return; var p = parseJson_(r[2], null), L = p && p.fullDay && p.loadKw; if (!L || L.length !== 48) return;
      var tot = 0, ok = true; L.forEach(function (v) { if (typeof v !== 'number') ok = false; else tot += v; }); if (!ok || tot < 4) return; n++; L.forEach(function (v, k) { S[k] += v / tot; });
    });
  } catch (e) { n = 0; }
  return { days: n, s: S.map(function (v) { return n ? v / n : 1 / 48; }) };
}

/** Each month's shape: the smart meter's autumn days for the warm end, real days for the winter end (the last 14; once the days are warm, the last winter shape kept). */
function tyShapesNow_() {
  var H = tyShape_(), W = CONFIG.warmShape, m = Number(localDate_(new Date().getTime()).slice(5, 7)) - 1, w = W.coldBy[m], warm = W.s.map(function (v) { return v / 1000; }), P = PropertiesService.getScriptProperties(), cold = null;
  if (H.days >= 7 && w >= 0.9) { cold = H.s; P.setProperty('TY_COLD', JSON.stringify(cold.map(function (v) { return Math.round(v * 1e5) / 1e5; }))); }
  else { cold = parseJson_(P.getProperty('TY_COLD'), null) || H.s; if (H.days >= 7 && w <= 0.1) warm = H.s; }
  return { days: H.days, s: tyShapes_(warm, cold, W.coldBy) };
}

/** Pure: what to add to an export deal's yearly cost when putting deals in order (never to the figure shown): nothing when the supplier's word is known; when it is only taken as a yes
 *  (exportRule_ check), 20 pounds, plus a tenth of what would be lost if the answer were no (against the best deal here that is sure). So a near tie goes to the deal that is sure, or has one to fall back on. */
function tyRisk_(costP, check, sureP) { return check ? 2000 + 0.1 * Math.min(30000, Math.max(0, sureP === null ? 30000 : sureP - costP)) : 0; }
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

/** Pure: how much of what perfect selling would add was really got, 0 (no better than filling up overnight and never selling) to 1, over finished days.
 *  s: by Solis AI, h: by Helm if it had run the battery (24 Dec 2026, Billy: show it as Helm would run it, beside how it is now).
 *  days: [{date, solis, helm, plain, perfect}] pence; skip: {date: 1} for days another firm (Axle) ran the battery. Null under 20 days: too few to say. */
function tyShare_(days, skip) {
  var n = 0, S = 0, H = 0, could = 0;
  days.forEach(function (d) { if ((skip && skip[d.date]) || ![d.solis, d.helm, d.plain, d.perfect].every(function (v) { return typeof v === 'number' && isFinite(v); })) return; n++; S += d.plain - d.solis; H += d.plain - d.helm; could += d.plain - Math.min(d.perfect, d.solis, d.helm, d.plain); });
  var f = function (v) { return n >= 20 && could > 0 ? Math.round(Math.max(0, Math.min(1, v / could)) * 100) / 100 : null; }; return { s: f(S), h: f(H), days: n };
}
/** From the finished days' realistic re-runs (HelmReal.gs: against the real day, so Solis AI is 0). */
function tyShareNow_() {
  var sh = sheet_('DayPacks'), last = sh.getLastRow(), from = Math.max(2, last - 60), D = [], skip = {}, M = helmRealMap_(), lim = localDate_(new Date().getTime() - 91 * 86400e3);
  Object.keys(M).forEach(function (d) { var m = M[d]; if (d >= lim && (m.method === 'min' || m.method === 'half')) D.push({ date: d, solis: 0, helm: m.diff, plain: m.plainDiff, perfect: m.perfDiff }); });
  try { axleEventsFull_().forEach(function (e) { if (!e.optedOut) skip[localDate_(e.start)] = 1; }); } catch (e) { /* no events */ }
  var o = tyShare_(D, skip), L = [];
  if (last >= 2) sh.getRange(from, 1, last - from + 1, 3).getValues().forEach(function (r) { var p = parseJson_(r[2], null), c = p && p.fullDay && p.costP; if (c && typeof c.solis === 'number' && !skip[p.date]) L.push({ date: p.date, ym: String(p.date).slice(5, 7), solis: c.solis }); });
  L.sort(function (a, b) { return a.date < b.date ? -1 : 1; }); o.last = L.slice(-30); return o;   // the sheet isn't kept in date order
}

/** Pure: Helm's 12 monthly shares at a night price, between the two it was run at (CONFIG.helmYear). Null when there are none. */
function tyHelmShare_(H, nightP) {
  if (!H || !H.at || H.at.length < 2) return null; var a = H.at[0], b = H.at[1], w = Math.max(0, Math.min(1, (nightP - a.nightP) / (b.nightP - a.nightP)));
  return a.share.map(function (v, i) { return Math.round((v + (b.share[i] - v) * w) * 1000) / 1000; });
}
/**
 * Pure: two results of tyPair_ mixed month by month (24 Dec 2026, Billy: "we are going to have a lot more solar in summer, so 39% is inaccurate for the year").
 * n: the battery never sold, b: sold at the best times; W: 12 weights of b, January first. A weight can pass 1: on real days the best prices beat a month's average day.
 */
function tyMonths_(n, b, W) {
  if (!b) return n; var o = { standP: n.standP, carP: n.carP, days: n.days, m: [], q: [], impP: 0, expP: 0, impKwh: 0, expKwh: 0, soldKwh: 0, sum: tyFlat_(0), win: tyFlat_(0) }, nd = [0, 0], F = ['impP', 'expP', 'impKwh', 'expKwh', 'soldKwh'];
  n.q.forEach(function (a, i) {
    var c = b.q[i], w = W[a.m], z = { m: a.m, days: a.days, cheap: a.cheap, su: a.su, x: a.x.map(function (v, k) { return Math.max(0, v + (c.x[k] - v) * w); }) }; nd[a.su ? 0 : 1] += a.days;
    F.forEach(function (f) { z[f] = a[f] + (c[f] - a[f]) * w; o[f] += z[f]; }); z.x.forEach(function (v, k) { o[a.su ? 'sum' : 'win'][k] += v; });
    o.q.push(z); o.m.push(n.m[i] + (b.m[i] - n.m[i]) * w);
  });
  ['sum', 'win'].forEach(function (k, j) { o[k] = o[k].map(function (v) { return v / (nd[j] || 1); }); });
  o.netP = o.impP + o.standP + o.carP - o.expP; return o;
}

/** Adds yr to every import row worth a full look, and returns the current deal's own year. All pence and kWh over 12 months:
 *  {netP, loP, hiP, nowP, impP (house and battery), carP, standP, expP, impKwh, expKwh, m: [12 months' net], sell: {b: best times, n: never} (netP at last year's
 *  Agile prices), sum, win: [48 kWh a day exported, April to September and October to March], exName, exSid, opts: [{name, netP}]}.
 *  netP (24 Dec 2026, Billy: "go on the export prices from last year"): last year's Agile prices, with the battery sold as well as it has really been sold (tyShareNow_).
 *  lo and hi: the dearest and cheapest of never selling, selling at the best times, and either Agile year. */
function tariffYearApply_(now, out, exps, curI, curStand, sw) {   // sw: the deal Dad has switched to (Deals.gs), or null
  var model = projModel_(projDaily_(now), now), P = plannerParams_(plannerOverrides_()), lat = CONFIG.lat || 51.80, CY = tyCarsNow_(now, model.months.slice(0, 12)), car = CY.b.map(function (v, i) { return v + CY.d[i]; }), H = tyShapesNow_(), AG = agileMonths_(0), AG1 = agileMonths_(1); if (AG1.some(function (x) { return !x; })) AG1 = null;
  if (AG.some(function (x) { return !x; })) return { error: 'Agile\'s monthly prices are still being collected' };
  var SH = { s: null, h: null, days: 0 }; try { SH = tyShareNow_(); } catch (eS) { /* the middle is used */ }
  // Solis AI: what it has really done, the only figure there is (winter days so far). Helm: its own planner run through a year of real days (CONFIG.helmYear), month by month.
  var share = SH.s === null ? 0.5 : SH.s, HY = CONFIG.helmYear || null, SW = [], seenH = SH.h === null || SH.h === undefined ? 0.5 : SH.h; for (var iw = 0; iw < 12; iw++) SW.push(share);
  var helmBy = function (nightP) { return tyHelmShare_(HY, nightP) || SW.map(function () { return seenH; }); };
  var vat = model.months.slice(0, 12).map(function (m) { return CONFIG.vatBackFrom && m.ym + '-01' >= CONFIG.vatBackFrom && localDate_(now) < CONFIG.vatBackFrom ? 1.05 : 1; });   // back on every deal, fixed ones too: today's prices have none in them
  var vatIx = vat.some(function (v) { return v !== 1; }) ? vat : null;   // today's prices, with the VAT everybody gets back
  var B = { cap: P.capKwh - P.reserveKwh, kw: Math.min(P.maxChargeKw, P.maxDischargeKw), ac: 8, exKw: CONFIG.planner.exportLimitKw || 6, ec: P.etaCharge, ed: P.etaDischarge, wear: P.wearPencePerKwh || 3 };
  var flat = function (e) { return !e.slotP || Math.max.apply(null, e.slotP) - Math.min.apply(null, e.slotP) < 0.1; }, full = function (a) { return a && a.length === 48 && a.every(function (v) { return typeof v === 'number' && isFinite(v); }); };
  var isAgile = function (e) { return e && e.sid === 'octopus' && /agile outgoing/i.test(e.name); }, flatDay = function (v) { return tyFlat_(v || 0); };
  // the export deal Dad has: Agile Outgoing, or the one he has switched to. If its supplier pays for battery power too (Billy says so when he enters it), it is played that way here as well.
  var today = localDate_(now), exE = dealOn_(deals_().exp, today), mine = null;
  if (exE && exE.kind !== 'agile') { mine = exps.filter(function (e) { return e.name === exE.name; })[0]; if (!mine) { mine = { name: exE.name, sid: exE.sid || 'other', blocked: 'only Dad\'s own', slotP: exE.p48 || tyFlat_(0), avgP: exE.p48 ? exE.p48.reduce(function (a, v) { return a + v; }, 0) / 48 : 0 }; } mine.all = exE.kind !== 'none' && exE.pays === 'all'; }
  var pays = function (e) { return !e.sol && (!!e.all || exportRule_(e.sid, e.name).k === 'yes'); };   // sol: solar only, to see what the rest adds. Deals.gs: one source for who pays for battery power
  // the ways an export deal is played: n never sells battery power, b sells it at the best times; n1 and b1 at the year before's Agile prices
  var ways = function (e) {
    if (!e) return { n: [function () { return flatDay(0); }, true] };
    if (isAgile(e)) { var W = { n: [function (m) { return AG[m]; }, true], b: [function (m) { return AG[m]; }, false] }; if (AG1) { W.n1 = [function (m) { return AG1[m]; }, true]; W.b1 = [function (m) { return AG1[m]; }, false]; } return W; }
    var a = full(e.slotP) ? e.slotP : flatDay(e.avgP), f = function () { return a; };
    return pays(e) ? { n: [f, true], b: [f, false] } : { n: [f, true] };   // Octopus pays for whatever leaves the house; the others only have to pay for solar
  };
  var t0 = new Date().getTime(), memo = {}, run = function (I, st, e, idx, rough, free) {   // free: the months the standing charge follows the forecast (not while a price is fixed)
    var k = (rough ? 'r' : '') + I.join() + '|' + (!e ? '' : flat(e) ? pays(e) + ' ' + e.avgP : e.name + e.code) + '|' + (idx ? idx.join() : '');
    if (!memo[k]) {
      if (new Date().getTime() - t0 > 150e3) throw new Error('ran out of time');   // Google stops a job at 6 minutes
      var W = ways(e), R = {}; Object.keys(W).forEach(function (w) { if (rough && /1/.test(w)) return; R[w] = tyPair_(model.months, H.s, lat, Object.assign({}, B, { solarOnly: W[w][1], step: rough ? 1.5 : 0 }), car, I, 0, W[w][0], idx, rough); });
      var N = Object.keys(R).map(function (w) { return R[w].netP; }), g = tyMonths_(R.n, R.b, SW);
      memo[k] = Object.assign({}, g, { loP: Math.min.apply(null, N), hiP: Math.max.apply(null, N), bP: R.b ? R.b.netP : null, nP: R.n.netP, hp: tyMonths_(R.n, R.b, e && flat(e) ? TY_FLAT_SHARE : helmBy(Math.min.apply(null, I) * (idx ? idx.reduce(function (a, v) { return a + v; }, 0) / 12 : 1))) });   // hp: the same, as Helm would have sold it
    }
    var m = memo[k], SF = CONFIG.standForecast, sm = model.months.slice(0, 12).map(function (mm, i) { return (st + (idx && free && free[i] && SF && mm.ym + '-01' >= SF.from ? SF.addP : 0)) * (idx ? vat[i] : 1) * mm.days * 365 / m.days; }), s = sm.reduce(function (a, v) { return a + v; }, 0), mon = function (a) { return a.map(function (v, i) { return v + sm[i]; }); }; return Object.assign({}, m, { hp: Object.assign({}, m.hp, { standP: s, netP: m.hp.netP + s, m: mon(m.hp.m), loP: m.loP + s, hiP: m.hiP + s, bP: m.bP === null ? null : m.bP + s, nP: m.nP + s }), standP: s, netP: m.netP + s, loP: m.loP + s, hiP: m.hiP + s, bP: m.bP === null ? null : m.bP + s, nP: m.nP + s, m: mon(m.m) });
  };
  // each month's unit price against today's: the forecast for a variable deal, the supplier's own published steps where there are any, 1 while a fix lasts
  var path = tyCapPath_(projPath_(model), model.months, CONFIG.priceCap, localDate_(now)), index = function (row) { var p = projKnownPath_(path, model, row.known || []), term = projTerm_(row), fx = projFixed_(term, row.kind), o = []; for (var i = 0; i < 12; i++) o.push(Math.round((fx && i < term ? 1 : p[i].base) * vat[i] * 1000) / 1000); return o.every(function (v) { return v === 1; }) ? null : o; };
  var freeOf = function (row) { var term = projTerm_(row), fx = projFixed_(term, row.kind), o = []; for (var i = 0; i < 12; i++) o.push(!(fx && i < term)); return o; };
  // the car bill, car by car: Billy pays his back
  var carOf = function (y) { var b = 0, d = 0, bk = 0, dk = 0; y.q.forEach(function (z, i) { b += CY.b[i] * z.cheap * z.days; d += CY.d[i] * z.cheap * z.days; bk += CY.b[i] * z.days; dk += CY.d[i] * z.days; }); return { b: Math.round(b), d: Math.round(d), bKwh: Math.round(bk), dKwh: Math.round(dk) }; };
  var R1 = function (a) { return a.map(function (v) { return Math.round(v * 100) / 100; }); }, slim = function (y, nowP, e) {
    var o = { nowP: Math.round(nowP), exName: e ? e.name : '', exSid: e ? e.sid : '', exP: e && !isAgile(e) ? e.avgP : null, sell: { b: y.bP === null ? null : Math.round(y.bP), n: Math.round(y.nP) }, m: y.m.map(Math.round), sum: R1(y.sum), win: R1(y.win), cars: carOf(y) };
    ['netP', 'loP', 'hiP', 'impP', 'carP', 'standP', 'expP', 'impKwh', 'expKwh', 'soldKwh'].forEach(function (f) { o[f] = Math.round(y[f]); }); return o;
  };
  // first a quick look at every deal with every export deal that goes with it, on normal days only; then the full run for the ones that could matter
  var C = out.filter(function (r) { return !r.blocked && full(r.slotI) && !/tracker|agile|half-hourly/i.test(String(r.kind)); }).map(function (r) {
    var ok = exps.filter(function (e) { return tyGoes_(r, e); }), fl = [false, true].map(function (any) { return ok.filter(function (e) { return flat(e) && (e.sid === 'any') === any; }).sort(function (a, b) { return (b.avgP || 0) - (a.avgP || 0); })[0]; }).filter(Boolean), idx = index(r);   // of the one-rate export deals only the best paid can win: the supplier's own, and the one open to anybody (first on a tie: his own supplier's)
    var L = ok.filter(function (e) { return !flat(e); }).concat(fl); if (!L.length) L = [null];
    L = L.map(function (e) { return { e: e, y: run(r.slotI, r.standingP, e, idx, true, freeOf(r)).netP }; }).sort(function (a, b) { return a.y - b.y; });
    return { r: r, idx: idx, L: L, y: L[0].y, ag: ok.filter(isAgile)[0] };
  }).sort(function (a, b) { return a.y - b.y; });
  C.forEach(function (c, i) {
    var r = c.r, fixGo = /^octopus go .*fix/i.test(r.name); if (i >= 12 && !fixGo && !(i < 30 && /intelligent octopus go/i.test(r.name))) return;
    var O = c.L.slice(0, 2); if (c.ag && !O.some(function (o) { return o.e === c.ag; })) O.push({ e: c.ag });
    O = O.map(function (o) { return { e: o.e, y: run(r.slotI, r.standingP, o.e, c.idx, false, freeOf(r)), check: !!(o.e && exportRule_(o.e.sid, o.e.name).check) }; });
    var least = function (f) { var v = O.filter(function (o) { return !o.check; }).map(f); return v.length ? Math.min.apply(null, v) : null; }, cN = function (o) { return o.y.netP; }, cH = function (o) { return o.y.hp.netP; }, sN = least(cN), sH = least(cH);
    O.forEach(function (o) { o.ad = tyRisk_(cN(o), o.check, sN); o.hAd = tyRisk_(cH(o), o.check, sH); }); O.sort(function (a, b) { return cN(a) + a.ad - cN(b) - b.ad; });
    var b = O[0]; r.yr = slim(b.y, c.idx ? run(r.slotI, r.standingP, b.e, vatIx).netP : b.y.netP, b.e);
    var bh = O.slice().sort(function (x, y) { return cH(x) + x.hAd - cH(y) - y.hAd; })[0]; r.yr.h = slim(bh.y.hp, c.idx ? run(r.slotI, r.standingP, bh.e, vatIx).hp.netP : bh.y.hp.netP, bh.e);
    r.yr.opts = O.filter(function (o) { return o.e; }).map(function (o) { return { name: o.e.name, sid: o.e.sid, exP: isAgile(o.e) ? null : o.e.avgP, netP: Math.round(o.y.netP), hP: Math.round(o.y.hp.netP), bP: o.y.bP === null ? null : Math.round(o.y.bP), nP: Math.round(o.y.nP), ad: Math.round(o.ad) || undefined, hAd: Math.round(o.hAd) || undefined }; }); r.yr.ad = Math.round(b.ad);
    // what buying cheap to sell adds with each one-rate export deal: counted already (in) where the supplier pays for it, else what it would add if they agreed. The first few deals only, to save time
    if (i < 6) { r.yr.arb = {}; O.forEach(function (o) { if (!o.e || !flat(o.e)) return; var y1 = o.y.hp, y2 = run(r.slotI, r.standingP, Object.assign({}, o.e, pays(o.e) ? { sol: true } : { all: true }), c.idx, false, freeOf(r)).hp, d = Math.abs(y1.netP - y2.netP), k = Math.abs(y1.soldKwh - y2.soldKwh); r.yr.arb[o.e.name] = { p: Math.round(d), kwh: Math.round(k), wearP: Math.round(k / B.ed * B.wear), 'in': pays(o.e) }; }); }
    r.yr.win0 = tyWindow_(r.slotI); r.yr.idx = c.idx;   // each month's unit price against today's, for a deal that isn't fixed
    if (fixGo && c.ag) r.yr.agP = r.yr.opts.filter(function (o) { return o.name === c.ag.name; })[0].netP;   // like for like with Dad's deal: only the import price differs
  });
  var ag = exps.filter(isAgile)[0] || { sid: 'octopus', name: 'Agile Outgoing', code: '' }, left = sw && sw.term && !sw.variable ? Math.max(0, Math.round((dealEndMs_(dealMain_(dealOn_(deals_().imp, today))) - now) / 2629800e3)) : 0, cr = { known: PROJ_CUR_KNOWN_, variable: !left, term: left, kind: '' }, ci = index(cr), cx = mine || ag, c = run(curI, curStand, cx, ci, false, freeOf(cr)), c1 = run(curI, curStand, cx, vatIx), Y = slim(c, c1.netP, cx); Y.h = slim(c.hp, c1.hp.netP, cx); Y.own = sw ? sw.name : null;
  // the sums against real life: what the last finished days really cost the house (car and standing charge apart) against what this run says for those months, at today's prices
  var chk = null, L30 = SH.last || []; if (L30.length >= 14) { var c0 = run(curI, curStand, cx), mo = {}, q1 = 0, q2 = 0; model.months.slice(0, 12).forEach(function (m, i) { mo[m.ym.slice(5, 7)] = (c0.q[i].impP - c0.q[i].expP) / m.days; }); L30.forEach(function (d) { q1 += d.solis; q2 += mo[d.ym]; }); chk = { days: L30.length, from: L30[0].date, realP: Math.round(q1 / L30.length), modelP: Math.round(q2 / L30.length) }; }
  // Agile's own prices by half hour, the average summer and winter day, to set beside when Dad exports
  var agAvg = function (ms) { var o = tyFlat_(0); ms.forEach(function (m) { AG[m].forEach(function (v, i) { o[i] += v / ms.length; }); }); return R1(o); }, ax = null; try { var A = axleView_(); if (A && A.past.length) ax = { earnedP: A.earnedP, kwh: A.kwh, events: A.past.length, since: A.past[0].start }; } catch (eA) { ax = null; }
  var use = 0, pv = 0, dy = 0; model.months.slice(0, 12).forEach(function (m) { use += m.load * m.days; pv += m.pv * m.days; dy += m.days; });
  return Object.assign(Y, { idx: ci, capPk: ci ? Math.round((Math.max.apply(null, ci.map(function (v, i) { return v / vat[i]; })) - 1) * 1000) / 1000 : 0, ownSteps: !!(PROJ_CUR_KNOWN_ && PROJ_CUR_KNOWN_.length), years: AG1 ? 2 : 1, axle: !!prop_('AXLE_TOKEN'), axleSoFar: ax, cap: tyNextCap_(CONFIG.priceCap, CONFIG.capAnnounce, localDate_(now)), capAfter: (CONFIG.capAnnounce || []).filter(function (a) { return a.from > localDate_(now); })[0] || null, vatFrom: CONFIG.vatBackFrom || null, share: SH.s, helmShare: c.bP === null || c.nP - c.bP < 100 ? SH.h : Math.round((c.nP - c.hp.netP) / (c.nP - c.bP) * 100) / 100, helmBy: HY ? helmBy(Math.min.apply(null, curI) * (ci ? ci.reduce(function (a, v) { return a + v; }, 0) / 12 : 1)) : null, helmSeen: SH.h, shareDays: SH.days, chk: chk, agSum: agAvg([3, 4, 5, 6, 7, 8]), agWin: agAvg([9, 10, 11, 0, 1, 2]), yms: model.months.slice(0, 12).map(function (m) { return m.ym; }),
    useKwh: Math.round(use), pvKwh: Math.round(pv), carKwh: Math.round(car.reduce(function (a, v, i) { return a + v * model.months[i].days; }, 0) / dy * 10) / 10, carB: { kwh: CY.byear, miles: CY.miles, days: CY.days }, carD: CY.dadOn ? { from: CY.dadFrom, miles: CY.dmiles } : null, shapeDays: H.days, solarDays: model.daysObserved, win0: tyWindow_(curI), night: Math.min.apply(null, curI), day: Math.max.apply(null, curI), standP1: curStand, screened: C.length, secs: Math.round((new Date().getTime() - t0) / 1000) });
}

/** Pure: the next price cap change, for the warnings: {from, pct (electricity's unit price against the cap now), set} where Ofgem has set it, else {from, by (when it will
 *  be announced), set: false}. */
function tyNextCap_(caps, announce, today) {
  var cur = null, next = null; (caps || []).forEach(function (c) { if (c.from <= today) cur = c; else if (!next) next = c; });
  if (next && cur) return { from: next.from, pct: Math.round((next.unitP / cur.unitP - 1) * 1000) / 10, set: true };
  var a = (announce || []).filter(function (x) { return x.from > today; })[0]; return a ? { from: a.from, by: a.by, set: false } : null;
}
/** Pure: the cheapest stretch of a 48-price day as [from hour, to hour], or null for one price all day. It may run over midnight. */
function tyWindow_(I) {
  var lo = Math.min.apply(null, I), hi = Math.max.apply(null, I), ch = function (i) { return I[(i + 48) % 48] < lo + 0.05; }; if (hi - lo < 0.5) return null;
  for (var i = 0; i < 48; i++) if (ch(i) && !ch(i - 1)) { var n = 0; while (ch(i + n) && n < 48) n++; return [i / 2, ((i + n) % 48) / 2]; }
  return null;
}

/* ---- What changed (24 Dec 2026, Billy: "updates every time the price changes on each tariff"). Each run's prices are set against the last run's. ---- */
/** Pure: a deal's name without its version or month, so a new version of a deal is a price change and not a new deal. */
function tyKey_(n) { return String(n).toLowerCase().replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d{2,4}\b/g, '').replace(/\bv\d+(\.\d+)*\b/g, '').replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim(); }
/** Pure: the price changes between two runs. seen: {key: {n, a (night), d (day), s (standing), x (export)}}. Returns [{at, n, w: 'night'|'day'|'standing'|'export', o, v}]. */
function tyChanges_(was, seen, now) {
  var out = [];
  Object.keys(seen).forEach(function (k) { var a = was[k], b = seen[k]; if (!a) return; [['a', 'night'], ['d', 'day'], ['s', 'standing'], ['x', 'export']].forEach(function (f) { var o = a[f[0]], v = b[f[0]]; if (typeof o === 'number' && typeof v === 'number' && Math.abs(o - v) >= 0.05) out.push({ at: now, n: b.n, w: f[1], o: o, v: v, own: !!b.own }); }); });
  return out;
}
/** Pure: is any of it worth a message? Dad's own price moving, his supplier publishing a new one, or a different deal coming out clearly best. T: {bestK, best, save (pence a year), step} now and last time. */
function tyNews_(was, T, changes) {
  var own = changes.filter(function (c) { return c.own; }), P = function (v) { return Math.round(v * 100) / 100 + 'p'; }, best = T.save >= 5000 ? 'Best deal now: ' + T.best + ', about £' + Math.round(T.save / 100) + ' a year less.' : 'His deal is still about the best he can get.';
  if (T.step && (!was || was.step !== T.step)) return { title: 'Dad\'s electricity price is changing', body: T.step + ' ' + best };
  if (!was) return null;
  if (own.length) return { title: 'Dad\'s electricity price has changed', body: own.map(function (c) { return c.w + ' ' + P(c.o) + ' to ' + P(c.v); }).join(', ').replace(/^./, function (x) { return x.toUpperCase(); }) + '. ' + best };
  if (T.save >= 5000 && T.bestK !== was.bestK && T.save - (was.bestK && T.wasSave !== undefined ? T.wasSave : 0) >= 3000) return { title: 'A different tariff now looks best for Dad', body: T.best + ', about £' + Math.round(T.save / 100) + ' a year less than now. See Money in the app before switching.' };
  return null;
}
/** After a run: keeps the last 60 price changes (TariffLog, one row), adds them to the result, and tells the phones when it matters. */
function tariffNews_(now, res, exps, curI) {
  var Y = res.year; if (!Y || Y.error) return;
  var seen = {}, sh = sheet_('TariffLog'), st = (sh.getLastRow() >= 2 ? parseJson_(sh.getRange(2, 2).getValue(), null) : null) || { seen: null, log: [], told: null };
  res.tariffs.forEach(function (r) { if (!r.yr) return; seen[tyKey_(r.name)] = { n: r.name, a: r.lowP, d: r.highP, s: r.standingP }; });
  exps.forEach(function (e) { if (!e.blocked && !/agile/i.test(e.name) && typeof e.avgP === 'number') seen['x ' + tyKey_(e.name)] = { n: e.name.replace(/ \(.*\)$/, ''), x: e.avgP }; });
  seen['own'] = { n: res.current.name || 'Dad\'s tariff', a: Math.round(Y.night * 100) / 100, d: Math.round(Y.day * 100) / 100, s: Y.standP1, own: true };
  var ch = st.seen ? tyChanges_(st.seen, seen, now) : [];
  st.log = ch.concat(st.log || []).slice(0, 60); Object.keys(st.seen || {}).forEach(function (k) { if (!seen[k]) seen[k] = st.seen[k]; });   // a deal missing from one run keeps its last price
  var ok = res.tariffs.filter(function (r) { return r.yr && !(Y.axle && /intelligent octopus go/i.test(r.name)) && !(Y.own ? r.name === Y.own : /^octopus go$/i.test(r.name)); }).sort(function (a, b) { return a.yr.netP + (a.yr.ad || 0) - b.yr.netP - (b.yr.ad || 0); }), b = ok[0], old = st.told && b ? ok.filter(function (r) { return tyKey_(r.name) === st.told.bestK; })[0] : null;
  var kn = (res.curKnown || []).filter(function (k) { return k && k.from > now; })[0] || null;
  var T = { bestK: b ? tyKey_(b.name) : '', best: b ? b.name.replace(/\s+v\d+(\.\d+)*$/i, '') : '', save: b ? Y.netP - b.yr.netP : 0, wasSave: old ? Y.netP - old.yr.netP : 0, step: kn ? 'A new price starts on ' + Utilities.formatDate(new Date(kn.from), CONFIG.tz, 'd MMMM') + '.' : '' };
  var m = tyNews_(st.told, T, ch); if (!st.told || m) st.told = { bestK: T.bestK, step: T.step };
  st.since = st.since || now; if (sh.getLastRow() < 1) sh.appendRow(['made', 'json']);
  sh.getRange(2, 1, 1, 2).setValues([[now, JSON.stringify({ seen: seen, log: st.log, told: st.told, since: st.since })]]);
  res.changes = st.log.slice(0, 20); res.watchedSince = st.since;
  // one line for Home, so it doesn't have to load the whole comparison
  PropertiesService.getScriptProperties().setProperty('TARIFF_BRIEF', JSON.stringify({ at: now, best: b ? b.name : '', sup: b ? b.supplier || '' : '', save: Math.round(T.save), cap: Y.cap || null }));
  if (m) notify_(m.title, m.body, 'tariff');
}
if (typeof module !== 'undefined') module.exports = { tyDay_: tyDay_, tyCars_: tyCars_, tyShapes_: tyShapes_, tyCheap_: tyCheap_, tyGoes_: tyGoes_, tyShare_: tyShare_, tyMonths_: tyMonths_, tyHelmShare_: tyHelmShare_, tyWindow_: tyWindow_, tyKey_: tyKey_, tyChanges_: tyChanges_, tyNews_: tyNews_, tyNextCap_: tyNextCap_ };
