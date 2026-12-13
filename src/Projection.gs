/**
 * Projection.gs: what each deal would cost over the NEXT 12, 18, 24 or 36 months (or its own fixed term), import minus export.
 *
 * It is adaptive. Every complete day of readings is stored once in the UsageDaily sheet (solar made, house use, grid import,
 * export). Each calendar month is then estimated as a blend of
 *   - what the house really did in that month (more recorded days = more weight), and
 *   - a UK seasonal shape for solar and house use, scaled to this house from whatever days exist so far.
 * So in the first weeks it is mostly the seasonal shape, and it hardens into real data month by month.
 *
 * Prices: fixed deals stay flat for their term, then follow the variable path. Variable, tracker and half-hourly deals follow the
 * PriceOutlook sheet (price level against today's rates, by month). Low and high scenarios widen the further ahead it looks.
 * Export: per day, solar left after the house, capped at CONFIG.planner.exportDailyKwh when one is set (0 = no daily limit; the agreed limit is 6 kW of power), over dull / normal / bright days.
 *
 * Simplifications, all shown on the page: the time-of-day shape of the house's purchases is held at what the recent days showed;
 * a day is balanced as solar - house use (the battery moves energy within the day); the car is only included if the recorded days
 * include it or CONFIG.projection.extraKwhPerDay says so.
 */

var PROJ_MAX_MONTHS = 36;
var PROJ_BASE_HORIZONS = [12, 18, 24, 36];
var PROJ_PV_FACTOR = [0.8, 1.5, 2.5, 3.5, 4.1, 4.4, 4.3, 3.7, 2.8, 1.7, 0.9, 0.6];          // kWh per kWp per day, Jan to Dec, southern England
var PROJ_LOAD_FACTOR = [1.25, 1.15, 1.05, 0.95, 0.85, 0.8, 0.8, 0.8, 0.88, 1.0, 1.15, 1.25];   // house use against the yearly average
var PROJ_WEATHER = [{ w: 0.3, k: 0.57 }, { w: 0.4, k: 1.03 }, { w: 0.3, k: 1.39 }];            // dull, normal, bright days (mean 1.0)

function projKwp_() { var t = 0; (CONFIG.arrays || []).forEach(function (a) { t += a.kwp; }); return t || 10.78; }

function projCfg_() {
  var c = CONFIG.projection || {};
  return { priorDays: c.priorDays || 7, spreadPerMonth: c.spreadPctPerMonth === undefined ? 1 : c.spreadPctPerMonth, spreadMax: c.maxSpreadPct || 15, extra: c.extraKwhPerDay || 0 };
}

/** Store every complete day once (newest first, a few dozen per run) and return all stored days. */
function projDaily_(now) {
  var sh = sheet_('UsageDaily'), last = sh.getLastRow(), have = {}, rows = [], first = dayStartMs_(CONFIG.tariffs[0].from);
  if (last >= 2) sh.getRange(2, 1, last - 1, 6).getValues().forEach(function (r) {
    var ms = Number(r[0]); if (!ms || have[ms]) return; have[ms] = 1;   // a day stored twice (two runs at once) counts once rows.push({ ms: ms, imp: Number(r[1]), exp: Number(r[2]), pv: Number(r[3]), load: Number(r[4]) });
  });
  var d = localDate_(now), tries = 0, t0 = new Date().getTime(), add = [];
  while (tries < 40 && new Date().getTime() - t0 < 100e3) {
    d = localDate_(dayStartMs_(d) - 12 * 3600e3);
    var st = dayStartMs_(d); if (st < first) break;
    if (have[st]) continue;
    tries++;
    var act = dayInputs_(st, nextDayStartMs_(st)).act;
    if (!(act.coverage >= CONFIG.shadow.minReadingCoverage)) continue;
    var imp = 0, exp = 0, pv = 0, ld = 0;
    act.slots.forEach(function (s) { if (!s.ok) return; imp += s.importKwh; exp += s.exportKwh; pv += s.pv * 0.5; ld += s.load * 0.5; });
    var f = 1 / act.coverage, row = { ms: st, imp: imp * f, exp: exp * f, pv: pv * f, load: ld * f };
    rows.push(row); add.push([st, round_(row.imp, 2), round_(row.exp, 2), round_(row.pv, 2), round_(row.load, 2), round_(act.coverage, 2)]);
  }
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 6).setValues(add);
  rows.sort(function (a, b) { return a.ms - b.ms; });
  return rows;
}

/** The model: for each of the next months, expected solar, house use, grid import and export per day. */
function projModel_(daily, now) {
  var cfg = projCfg_(), cap = CONFIG.planner.exportDailyKwh > 0 ? CONFIG.planner.exportDailyKwh : 1e9, k = cfg.priorDays;
  var n = [], sPv = [], sLd = [], sImp = [], m, i;
  for (m = 0; m < 12; m++) { n[m] = 0; sPv[m] = 0; sLd[m] = 0; sImp[m] = 0; }
  var totPv = 0, totLd = 0, facPv = 0, facLd = 0, obsImp = 0, modImp = 0;
  daily.forEach(function (r) {
    m = new Date(r.ms + 12 * 3600e3).getUTCMonth(); n[m]++; sPv[m] += r.pv; sLd[m] += r.load; sImp[m] += r.imp;
    totPv += r.pv; totLd += r.load; facPv += PROJ_PV_FACTOR[m] * projKwp_(); facLd += PROJ_LOAD_FACTOR[m]; obsImp += r.imp; modImp += Math.max(0, r.load - r.pv);
  });
  var scalePv = facPv > 0 ? totPv / facPv : 1, scaleLd = facLd > 0 ? totLd / facLd : CONFIG.houseKwhPerDay;
  var calib = modImp > 1 ? Math.max(0.5, Math.min(2, obsImp / modImp)) : 1;   // real import against the simple daily balance
  var y = new Date(now).getUTCFullYear(), mo = new Date(now).getUTCMonth(), months = [];
  for (i = 0; i < PROJ_MAX_MONTHS; i++) {
    var dt = new Date(Date.UTC(y, mo + 1 + i, 1)); m = dt.getUTCMonth();
    var days = new Date(Date.UTC(dt.getUTCFullYear(), m + 1, 0)).getUTCDate();
    var pvPrior = scalePv * PROJ_PV_FACTOR[m] * projKwp_(), ldPrior = scaleLd * PROJ_LOAD_FACTOR[m];
    var pv = (sPv[m] + k * pvPrior) / (n[m] + k), ld = (sLd[m] + k * ldPrior) / (n[m] + k) + cfg.extra, imp = 0, exp = 0, sur = 0;
    var P0 = plannerOverrides_(), battUse = (P0.capKwh || 14.4) * (1 - (P0.reserveFrac || 0.11)), arbOn = !(CONFIG.projection && CONFIG.projection.arbitrage === false), arb = 0, shift = 0;
    PROJ_WEATHER.forEach(function (w) {
      var p = pv * w.k, spare = Math.max(0, p - ld), solEx = Math.min(cap, spare);
      imp += w.w * Math.max(0, ld - p); exp += w.w * solEx; sur += w.w * spare;
      if (!arbOn) return;
      // Day by day, in the order the day really goes: solar covers the house first, then fills the battery, and only then is spare. The battery's
      // evening share of the house comes out of it before anything is sold, so the room left to sell from is what the house does not take.
      var toHouse = Math.min(battUse, ld * 0.5), room = Math.max(0, battUse - toHouse);
      var sh = Math.min(solEx, room, Math.max(0, spare));      // spare solar held back and sold at the evening peak instead of midday
      var ar = Math.max(0, Math.min(cap - solEx, room - sh));  // grid energy bought cheap overnight to fill what solar will not (no more than a sunny day leaves room for)
      if (spare > 0.5 * battUse) ar = Math.max(0, ar - Math.max(0, spare - solEx));   // a bright day refills the battery by itself: no point also buying overnight
      shift += w.w * sh; arb += w.w * ar;
    });
    months.push({ ym: dt.getUTCFullYear() + '-' + (m < 9 ? '0' : '') + (m + 1), days: days, pv: pv, load: ld, impDay: imp * calib, expDay: exp, arbDay: arb, shiftDay: shift, surDay: sur, nObs: n[m] });
  }
  var real = 0; for (m = 0; m < 12; m++) if (n[m] >= 15) real++;
  return { months: months, daysObserved: daily.length, monthsReal: real, calib: calib, cap: cap < 1e8 ? cap : 0, extra: cfg.extra };
}

/** Sheets turns a typed "2027-01" into a real date, so accept either a date or text and give back "2027-01". */
function projYm_(v) {
  if (v instanceof Date || (v && typeof v.getFullYear === 'function')) return v.getFullYear() + '-' + (v.getMonth() < 9 ? '0' : '') + (v.getMonth() + 1);
  var s = String(v).trim(), m = s.match(/^(\d{4})-(\d{2})/);
  return m ? m[1] + '-' + m[2] : s.slice(0, 7);
}


/**
 * Newest price cap information. Reads Cornwall Insight's cap page (the cap Ofgem has set for the next quarter, and their forecast for the one after)
 * and turns each bill into a % against today's cap. Rows written here are marked "Auto"; rows you type yourself are left alone.
 * Nothing is changed if the page cannot be read or the numbers look wrong.
 */
function outlookRefresh_(now) {
  var props = PropertiesService.getScriptProperties(), last = parseJson_(props.getProperty('OUTLOOK_AUTO'), null);
  if (last && last.at && now - last.at < 6 * 3600e3) return last;
  var url = (CONFIG.projection && CONFIG.projection.outlookUrl) || '', base = (CONFIG.projection && CONFIG.projection.capBaselineBill) || 0;
  if (!url || !base) return last;
  var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
  if (r.getResponseCode() !== 200) throw new Error('Cap forecast page HTTP ' + r.getResponseCode());
  var res = outlookParse_(r.getContentText(), base, now);
  if (!res.rows.length) throw new Error('Cap forecast page had no figures I could read');
  var sh = sheet_('PriceOutlook'), keep = [];
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(function (x) { var ym = projYm_(x[0]), note = String(x[2] || ''); if (/^\d{4}-\d{2}$/.test(ym) && !/^Auto/.test(note) && !/^Bill-level forecast|^Held flat/.test(note)) keep.push([ym, x[1], note]); });
  var rows = keep.filter(function (k) { return !res.rows.some(function (a) { return a[0] === k[0]; }); }).concat(res.rows);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).clearContent();
  try { sh.getRange(2, 1, rows.length, 1).setNumberFormat('@'); } catch (e1) { /* month column as text */ }
  sh.getRange(2, 1, rows.length, 3).setValues(rows);
  var st = { at: now, src: url, updated: res.updated, rows: res.rows.map(function (x) { return { ym: x[0], pct: x[1], note: x[2] }; }) };
  props.setProperty('OUTLOOK_AUTO', JSON.stringify(st));
  return st;
}

/** Pulls the cap Ofgem has set and the forecast for the following quarter out of the page text. Exported separately so it can be tested. */
function outlookParse_(html, baseBill, now) {
  var txt = String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&pound;/g, '\u00a3').replace(/&#163;/g, '\u00a3').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  var money = function (s) { var v = Number(String(s).replace(/,/g, '')); return v > 1000 && v < 4000 ? v : null; };
  var pct = function (bill) { var v = Math.round((bill / baseBill - 1) * 1000) / 10; return v > -25 && v < 80 ? v : null; };
  var rows = [], d = new Date(now), yr = d.getUTCFullYear(), upd = (txt.match(/Last updated:?\s*(\d{1,2}\/\d{1,2}\/\d{4})/i) || [])[1] || '';
  var set = txt.match(/Q1 \(January\s*[-\u2013]\s*March\)[^\u00a3]{0,80}set by Ofgem at \u00a3\s?([\d,]+(?:\.\d+)?)/i);
  if (set && money(set[1]) && pct(money(set[1])) !== null) rows.push([(yr + 1) + '-01', pct(money(set[1])), 'Auto: Ofgem has set the cap at \u00a3' + set[1] + ' a year (typical bill) for Jan to Mar (Cornwall Insight page' + (upd ? ', ' + upd : '') + ')']);
  var q2 = txt.match(/(?:April|Q2)[^\u00a3]{0,260}\u00a3\s?([\d,]+(?:\.\d+)?)/i);
  if (q2 && money(q2[1]) && pct(money(q2[1])) !== null) rows.push([(yr + 1) + '-04', pct(money(q2[1])), 'Auto: Cornwall Insight forecast \u00a3' + q2[1] + ' a year (typical bill) for Apr to Jun' + (upd ? ' (' + upd + ')' : '')]);
  return { rows: rows, updated: upd };
}

/**
 * A rise already published by the supplier is "priced in": the rates in Octopus's own list change on a known date. For such a deal the known step
 * replaces the forecast up to that date, and only forecast changes AFTER it are applied on top. Otherwise the forecast is used as it is.
 */
function projKnownPath_(path, model, known) {
  if (!known || !known.length) return path;
  var firstK = known[0].ym, lastK = known[known.length - 1].ym, lastIx = -1, i, cum = 1, out = [];
  model.months.forEach(function (m, j) { if (m.ym <= lastK) lastIx = j; });
  if (lastIx < 0) lastIx = 0;
  var ref = path[lastIx];
  for (i = 0; i < model.months.length; i++) {
    var ym = model.months[i].ym; cum = 1; known.forEach(function (k) { if (k.ym <= ym) cum *= k.ratio; });
    if (ym < firstK) { out.push(path[i]); continue; }
    var f = i <= lastIx ? 1 : null;   // up to the last known step: exactly the published prices
    if (f === 1) out.push({ base: cum, lo: cum * (path[i].lo / path[i].base), hi: cum * (path[i].hi / path[i].base) });
    else out.push({ base: cum * path[i].base / ref.base, lo: cum * path[i].lo / ref.base, hi: cum * path[i].hi / ref.base });
  }
  return out;
}

/** Price level against today's rates, per month: base, low and high (widening with distance). */
function projPath_(model, levelOver) {
  var sh = sheet_('PriceOutlook');
  try { sh.getRange(2, 1, 60, 1).setNumberFormat('@'); } catch (eF) { /* plain text month column, so 2027-01 stays text */ }
  if (sh.getLastRow() < 2) sh.getRange(2, 1, 2, 3).setValues([
    ['2027-01', 26, 'Bill-level forecast (Cornwall Insight, 18 Nov 2026: 26% rise to £2,166 a year). The electricity-only change is not published, so check it. Edit freely.'],
    ['2027-04', 26, 'Held flat: forecasts disagree about April (small fall to about +2.5%). Edit when Ofgem announces it in February.']]);
  var pts = []; sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), 2).getValues().forEach(function (r) { var ym = projYm_(r[0]), v = Number(r[1]); if (/^\d{4}-\d{2}$/.test(ym) && r[1] !== '' && !isNaN(v)) pts.push({ ym: ym, v: v }); });
  if (levelOver !== undefined && levelOver !== null) pts = [{ ym: '2027-01', v: levelOver }];   // what-if: one step up in January 2027, then flat
  pts.sort(function (a, b) { return a.ym < b.ym ? -1 : 1; });
  var cfg = projCfg_();
  return model.months.map(function (mm, i) {
    var lvl = 0; pts.forEach(function (p) { if (p.ym <= mm.ym) lvl = p.v; });
    var s = Math.min(cfg.spreadMax, cfg.spreadPerMonth * (i + 1)) / 100, base = 1 + lvl / 100;
    return { base: base, lo: base * (1 - s), hi: base * (1 + s) };
  });
}

/** A deal is only held flat for its term if it really is fixed: a variable deal (like Octopus Go) can have a "term" in the feed but its prices still move, so it follows the same price outlook as the current deal. */
function projTerm_(row) { return row && row.variable ? 0 : (row && row.term) || 0; }
function projFixed_(term, kind) { return term > 0 && !/tracker|agile|half-hourly/i.test(String(kind || '')); }

/**
 * Cumulative import cost (or export earning) in pence at each horizon, for base / low / high price paths.
 * unitP is p per kWh averaged over the recent usage shape (for import) or the average export rate; standP is p per day.
 */
function projCum_(model, path, perDay, unitP, standP, term, kind, horizons, carKwh, carP) {
  var fixed = projFixed_(term, kind), out = {}, tot = { base: 0, lo: 0, hi: 0 }, h = {}, i, w;
  horizons.forEach(function (x) { h[x] = 1; });
  for (i = 0; i < PROJ_MAX_MONTHS; i++) {
    var mm = model.months[i], flat = fixed && i < term;
    ['base', 'lo', 'hi'].forEach(function (w) { var ix = flat ? 1 : path[i][w]; tot[w] += mm.days * (mm[perDay] * unitP + standP + (carKwh || 0) * (carP || 0)) * ix; });
    if (h[i + 1]) out[i + 1] = { base: tot.base, lo: tot.lo, hi: tot.hi };
  }
  return out;
}

/** Electric car energy drawn from the grid per day (kWh): every car that has started, miles a week / miles per kWh / 0.9 charging efficiency. */
function projCarKwhPerDay_(now) {
  var kwh = 0; try { carsList_(localDate_(now)).forEach(function (c) { if (c.started) kwh += c.week / 7 / c.mpk / 0.9; }); } catch (e) {}
  return Math.round(kwh * 10) / 10;
}

/** kWh a day each possible car would draw (Billy's, then Dad's), whether or not it has started, and how many have started. */
function projCarOptions_(now) {
  var per = [], started = 0, list = [];
  try { list = carsList_(localDate_(now)); } catch (e) {}
  var billy = list.filter(function (c) { return c.id === 'billy'; })[0], dad = list.filter(function (c) { return c.id === 'dad'; })[0];
  per.push(billy ? billy.week / 7 / billy.mpk / 0.9 : 154 / 7 / 3.8 / 0.9);
  per.push(dad ? dad.week / 7 / dad.mpk / 0.9 : 154 / 7 / 3.5 / 0.9);
  list.forEach(function (c) { if (c.started) started++; });
  var opts = [0, per[0], per[0] + per[1]].map(function (v) { return Math.round(v * 10) / 10; });
  return { opts: opts, started: Math.min(2, started) };
}

/** p/kWh the current deal charges in its cheapest window: its night rate if it has one, else its day rate. */
function projCurCheapP_(now) {
  var cur = tariffAt_(localDate_(now));
  return cur ? (cur.night !== null && cur.night !== undefined ? cur.night : cur.day) : 0;
}

/** Adds .proj to every import deal and the current deal, and returns the horizons, the model summary and the export names used. */
function projApply_(now, out, exps, curUnit, curStandPerDay, curExAvgP, nDays, kwhTotal, levelOver, carsN) {
  var pre = PROJ_PRE_ && PROJ_PRE_.now === now ? PROJ_PRE_ : null;
  var model = pre ? pre.model : projModel_(projDaily_(now), now), path = projPath_(model, levelOver), useKnown = levelOver === undefined || levelOver === null, rowPath = function (kn) { return useKnown ? projKnownPath_(path, model, kn) : path; }, i, carCfg = projCarOptions_(now), carKwh = carsN === undefined || carsN === null ? projCarKwhPerDay_(now) : carCfg.opts[carsN];
  PROJ_PRE_ = { now: now, model: model };
  var hs = {}; PROJ_BASE_HORIZONS.forEach(function (x) { hs[x] = 1; });
  out.forEach(function (r) { var tm = projTerm_(r); if (projFixed_(tm, r.kind) && tm >= 3 && tm <= PROJ_MAX_MONTHS) hs[Math.round(tm)] = 1; });
  exps.forEach(function (e) { var tm = projTerm_(e); if (projFixed_(tm, e.kind) && tm >= 3 && tm <= PROJ_MAX_MONTHS) hs[Math.round(tm)] = 1; });
  var horizons = Object.keys(hs).map(Number).sort(function (a, b) { return a - b; });
  var kwh = Math.max(kwhTotal, 0.001), names = [];
  var exCum = exps.map(function (e) {
    var c = projCum_(model, path, 'expDay', e.avgP || 0, 0, projTerm_(e), e.kind, horizons);
    return c;
  });
  // Battery arbitrage: charge cheaply overnight, sell at the peak. Per kWh sold: the peak export price less the overnight import price grossed up for the
  // round trip, less wear. Fixed prices stay flat for their term; everything else follows the price path. Never negative.
  var P1 = CONFIG.planner, ETA2 = plannerParams_(plannerOverrides_()).etaCharge, WEAR = P1.wearPencePerKwh || 3, arbMemo = {};
  function arbCum(row, e, key) {
    if (arbMemo[key]) return arbMemo[key];
    var rpath = rowPath(row.known), out = {}, tot = 0, hzs = {}, ti = projTerm_(row), te = projTerm_(e), peak = e.peakP !== null && e.peakP !== undefined ? e.peakP : (e.avgP || 0), cheap = row.cheapP !== null && row.cheapP !== undefined ? row.cheapP : (row.unitP || 0);
    horizons.forEach(function (x) { hzs[x] = 1; });
    for (var m2 = 0; m2 < PROJ_MAX_MONTHS; m2++) {
      var mm = model.months[m2], ixI = projFixed_(ti, row.kind) && m2 < ti ? 1 : (rpath || path)[m2].base, ixE = projFixed_(te, e.kind) && m2 < te ? 1 : path[m2].base;
      tot += mm.days * (mm.arbDay * Math.max(0, peak * ixE - (cheap * ixI / ETA2 + WEAR)) + mm.shiftDay * Math.max(0, peak * ixE * ETA2 - (e.avgP || 0) * ixE - WEAR));
      if (hzs[m2 + 1]) out[m2 + 1] = tot;
    }
    arbMemo[key] = out; return out;
  }
  function best(row, hz) {
    var sid = row.sid || 'other', bi = -1, bv = -1e18;
    exps.forEach(function (e, j) {
      if (e.blocked) return; if (!(e.sid === sid || e.sid === 'any')) return; if (e.flux !== /flux/i.test(row.name)) return;
      var v = exCum[j][hz].base + arbCum(row, e, (row.code || row.name) + '|' + j)[hz]; if (v > bv) { bv = v; bi = j; }
    });
    return bi;
  }
  function one(row, impCum, standNote, fixedExIdx) {
    var res = {};
    horizons.forEach(function (hz) {
      var j = fixedExIdx !== undefined ? fixedExIdx : best(row, hz), ic = impCum[hz], ec = j >= 0 ? exCum[j][hz] : { base: 0, lo: 0, hi: 0 };
      var ab = j >= 0 ? arbCum(row, exps[j], (row.code || row.name) + '|' + j)[hz] : 0; ec = { base: ec.base + ab, lo: ec.lo + ab, hi: ec.hi + ab };
      if (j >= 0 && names.indexOf(exps[j].name) < 0) names.push(exps[j].name);
      res[hz] = [Math.round(ic.base), Math.round(ec.base), Math.round(ic.base) - Math.round(ec.base), Math.round(ic.lo - ec.hi), Math.round(ic.hi - ec.lo), j >= 0 ? names.indexOf(exps[j].name) : -1, Math.round(ab)];
    });
    return res;
  }
  out.forEach(function (r) {
    var unit = (r.costP - r.standingP * nDays) / kwh;
    r.proj = one(r, projCum_(model, rowPath(r.known), 'impDay', unit, r.standingP, projTerm_(r), r.kind, horizons, carKwh, r.cheapP !== null && r.cheapP !== undefined ? r.cheapP : unit));
  });
  var curImp = projCum_(model, rowPath(PROJ_CUR_KNOWN_), 'impDay', curUnit, curStandPerDay, 0, 'variable', horizons, carKwh, projCurCheapP_(now) || curUnit), curRes = {};
  horizons.forEach(function (hz) {
    var ag = exps.filter(function (e) { return e.sid === 'octopus' && /agile outgoing/i.test(e.name) && !e.blocked; })[0], agJ = ag ? exps.indexOf(ag) : -1;
    // If the deal being exported on is in the priced list, use that deal's own figures, so the same deal never prices differently here and in the list.
    var ic = curImp[hz], ec = agJ >= 0 ? exCum[agJ][hz] : projCum_(model, path, 'expDay', curExAvgP, 0, 0, 'variable', [hz])[hz], curRow = { cheapP: projCurCheapP_(now) || curUnit, kind: 'variable', term: 0, name: 'current', code: 'current', known: PROJ_CUR_KNOWN_ };
    var ab = arbCum(curRow, { peakP: ag && ag.peakP !== null && ag.peakP !== undefined ? ag.peakP : curExAvgP, avgP: ag ? ag.avgP : curExAvgP, kind: 'variable', term: 0 }, 'current')[hz]; ec = { base: ec.base + ab, lo: ec.lo + ab, hi: ec.hi + ab };
    curRes[hz] = [Math.round(ic.base), Math.round(ec.base), Math.round(ic.base) - Math.round(ec.base), Math.round(ic.lo - ec.hi), Math.round(ic.hi - ec.lo), -1, Math.round(ab)];
  });
  // Export deals on their own, judged with the current import deal's cheap rate for the battery: [earns incl. battery selling, of which battery selling], pence.
  var xRow = { cheapP: projCurCheapP_(now) || curUnit, kind: 'variable', term: 0, name: 'current', code: 'current', known: PROJ_CUR_KNOWN_ };
  exps.forEach(function (e, j) {
    var o = {}, ab = arbCum(xRow, e, 'x|' + j);
    horizons.forEach(function (hz) { o[hz] = [Math.round(exCum[j][hz].base + ab[hz]), Math.round(ab[hz])]; });
    e.proj = o;
  });
  return { horizons: horizons, exNames: names, curProj: curRes, model: { car: carKwh, carOpts: carCfg.opts, carsDefault: carCfg.started, daysObserved: model.daysObserved, monthsReal: model.monthsReal, calib: round_(model.calib, 2), cap: model.cap, extra: model.extra, first: model.months[0].ym,
    months: model.months.slice(0, 12).map(function (m) { return [m.ym, round_(m.impDay, 1), round_(m.expDay, 1), round_(m.pv, 1), round_(m.load, 1), m.nObs, round_(m.arbDay, 1)]; }),
    path: path.slice(0, 12).map(function (p) { return round_(p.base, 3); }) } };
}


/** What-if price rises: the same projection with one rise in January 2027 (then flat), kept as [import, export, net] per horizon so the page can switch without another scan. */
var PROJ_WHATIF = [0, 10, 26, 40];
var PROJ_CUR_KNOWN_ = [];
var PROJ_PRE_ = null;
function projApplyAll_(now, out, exps, curUnit, curStandPerDay, curExAvgP, nDays, kwhTotal) {
  var curScen = {}, curScenC = {}, k;
  out.forEach(function (r) { r.scen = {}; r.scenC = {}; }); exps.forEach(function (e) { e.scen = {}; });
  var levels = PROJ_WHATIF.map(function (L) { return { key: String(L), L: L }; }).concat([{ key: 'base', L: undefined }]);
  [0, 1, 2].forEach(function (N) {
    curScenC[N] = {};
    levels.forEach(function (lv) {
      var r0 = projApply_(now, out, exps, curUnit, curStandPerDay, curExAvgP, nDays, kwhTotal, lv.L, N);
      out.forEach(function (r) { var o = {}; Object.keys(r.proj).forEach(function (h) { o[h] = r.proj[h].slice(0, 3); }); (r.scenC[N] = r.scenC[N] || {})[lv.key] = o; });
      var c = {}; Object.keys(r0.curProj).forEach(function (h) { c[h] = r0.curProj[h].slice(0, 3); }); curScenC[N][lv.key] = c;
      if (N === 0) exps.forEach(function (e) { var o = {}; Object.keys(e.proj).forEach(function (h) { o[h] = e.proj[h][0]; }); e.scen[lv.key] = o; });
    });
  });
  // The default view: the cars that have really started, at the forecast price level. This leaves .proj and the export figures set for that view.
  var base = projApply_(now, out, exps, curUnit, curStandPerDay, curExAvgP, nDays, kwhTotal);
  var dn = base.model.carsDefault;
  out.forEach(function (r) { PROJ_WHATIF.forEach(function (L) { r.scen[L] = r.scenC[dn][String(L)]; }); });
  PROJ_WHATIF.forEach(function (L) { curScen[L] = curScenC[dn][String(L)]; });
  try { base.battery = projBatterySizes_(PROJ_PRE_ ? PROJ_PRE_.model : null, curUnit, projCurCheapP_(now) || curUnit, curExAvgP, exps); } catch (eb) { base.battery = null; }
  PROJ_PRE_ = null;
  base.curScen = curScen; base.whatIf = PROJ_WHATIF; base.curScenC = curScenC;
  return base;
}


/**
 * Rough what-if: the same battery at other sizes, at today's prices held flat. Two things a battery earns here: (1) solar stored at midday and used in the evening instead of
 * buying at the day rate (worth the day rate x round trip less what the solar would have sold for), (2) the existing overnight-buy / peak-sell and held-back-solar sales used by the
 * main projection. It uses the same typical month profiles and the same dull / normal / bright day mix, so it is an estimate of the direction and size, not a quote.
 */
function projBatterySizes_(model, dayP, cheapP, avgExP, exps) {
  if (!model) return null;
  var P0 = plannerOverrides_(), reserve = P0.reserveFrac || 0.11, cur = P0.capKwh || 14.4, ETA = plannerParams_(P0).etaCharge, WEAR = CONFIG.planner.wearPencePerKwh || 3;
  var cap = CONFIG.planner.exportDailyKwh > 0 ? CONFIG.planner.exportDailyKwh : 1e9;
  var ag = (exps || []).filter(function (e) { return e.sid === 'octopus' && /agile outgoing/i.test(e.name) && !e.blocked; })[0];
  var peak = ag && ag.peakP !== null && ag.peakP !== undefined ? ag.peakP : avgExP, avgEx = ag ? ag.avgP : avgExP;
  var sizes = [0, 7.2, 10.8, cur, 21.6, 28.8].filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
  var rows = sizes.map(function (sz) {
    var U = sz * (1 - reserve), tot = 0, selfK = 0, arbK = 0, shiftK = 0;
    model.months.slice(0, 12).forEach(function (m) {
      var self = 0, arb = 0, shift = 0;
      PROJ_WEATHER.forEach(function (w) {
        var p = m.pv * w.k, ld = m.load, spare = Math.max(0, p - ld), solEx = Math.min(cap, spare);
        var toHouse = Math.min(U, ld * 0.5), stored = Math.min(toHouse, spare);
        self += w.w * stored;
        var room = Math.max(0, U - toHouse), sh = Math.min(solEx, room, Math.max(0, spare - stored)), ar = Math.max(0, Math.min(cap - solEx, room - sh));
        if (spare > 0.5 * U) ar = Math.max(0, ar - Math.max(0, spare - solEx));
        shift += w.w * sh; arb += w.w * ar;
      });
      tot += m.days * (self * Math.max(0, dayP * ETA - avgEx) + arb * Math.max(0, peak - (cheapP / ETA + WEAR)) + shift * Math.max(0, peak * ETA - avgEx - WEAR));
      selfK += m.days * self; arbK += m.days * arb; shiftK += m.days * shift;
    });
    return { kwh: sz, usable: round_(U, 1), yearP: Math.round(tot), selfKwh: Math.round(selfK), arbKwh: Math.round(arbK), shiftKwh: Math.round(shiftK), current: sz === cur };
  });
  return { rows: rows, dayP: round_(dayP, 1), cheapP: round_(cheapP, 1), peakP: round_(peak, 1), avgExP: round_(avgEx, 1) };
}
