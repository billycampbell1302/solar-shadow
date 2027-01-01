/*
 * Christmas is its own period (26 Dec 2026, Billy): 21 December to 3 January, every year.
 *
 *  - Ordinary days learn from ordinary days only: house use (Forecast.gs loadModel_), its evening correction, the car's usual nights (Zappi.gs), the
 *    yearly house figures (TariffYear.gs, Projection.gs, Battery2.gs), "more than usual" (DataCheck.gs), and the engine's nightly contest (Solar-Model house.py).
 *  - The house's use on each Christmas day is kept for good in the ChristmasDays tab, with what an ordinary day used just before.
 *  - The next Christmas is predicted from the days just before it and those same dates in the years kept, half and half with one year, more with each year.
 *  - Solar and battery learning is left alone: the sun and the battery don't know it's Christmas. Money and history keep every day.
 */
/*
 * Days Helm takes nothing from (1 Jan 2027, Billy: "ensure that helm doesn't learn from today being it has imported and exported for essentially no reason"). The battery was charged
 * and sold by hand to move the export meter for a photo. Left out of: house use and its evening correction, next Christmas, the battery as it behaves (Battery.gs, GAUGE_DAYS, the loss
 * fit), Helm's score and accuracy, the Helm 2.0 race, the weekly tuning and the trials. Kept: money, bills, battery wear and history (they happened), and the solar (the sun was real).
 * The house-use engine has the same list (Solar-Model solarmodel/house.py SKIP).
 */
var LEARN_SKIP = { '2027-01-01': 'the battery was charged and sold by hand to move the export meter' };
/** Pure: is this a day (yyyy-MM-dd) Helm takes nothing from? */
function skipDay_(ds) { return Object.prototype.hasOwnProperty.call(LEARN_SKIP, String(ds).replace(/^'/, '').slice(0, 10)); }

var XMAS = { from: '12-21', to: '01-03' };
/** Pure: is this date (yyyy-MM-dd) in the Christmas period? */
function xmasDay_(ds) { var m = String(ds).slice(5, 10); return m >= XMAS.from || m <= XMAS.to; }
/** Pure: may day ds be learned from for a day like forDs? */
function learnDay_(ds, forDs) { return !skipDay_(ds) && (!xmasDay_(ds) || xmasDay_(forDs)); }
/** Pure: whole Christmas days strictly between two dates (yyyy-MM-dd, a before b). */
function xmasBetween_(a, b) {
  var n = 0, t = Date.parse(a + 'T12:00Z') + 864e5, e = Date.parse(b + 'T12:00Z'); if (e - t > 400 * 864e5) t = e - 400 * 864e5;
  for (; t < e; t += 864e5) if (xmasDay_(new Date(t).toISOString().slice(0, 10))) n++; return n;
}

/** Pure: past Christmases by month and day. rows: [{date, kw: [48], ref}] (ref: an ordinary day's average kW just before that Christmas). */
function xmasPast_(rows, beforeDs) {
  var out = {}; (rows || []).forEach(function (r) {
    if (!r || !r.kw || r.kw.length !== 48 || !(r.ref > 0) || !xmasDay_(r.date) || Date.parse(beforeDs) - Date.parse(r.date) < 300 * 864e5) return;   // an earlier year's
    var k = r.date.slice(5, 10); (out[k] = out[k] || []).push(r);
  });
  return out;
}
/** Pure: the prediction for one half hour of a Christmas day: base (from recent days, kW) blended with the same date in earlier years, at today's level (refNow). */
function xmasBlend_(base, past, ds, slot, refNow) {
  var L = past && past[String(ds).slice(5, 10)]; if (!L || !L.length || !(refNow > 0)) return base;
  var t = 0; L.forEach(function (r) {
    var a = 0, n = 0; for (var j = slot - 1; j <= slot + 1; j++) { var v = r.kw[j]; if (v !== null && v !== undefined && isFinite(v)) { a += Number(v); n++; } }   // one day's half hours are jumpy: averaged with their neighbours
    t += (n ? a / n : r.ref) * Math.max(0.6, Math.min(1.6, refNow / r.ref));
  });
  return base + (t / L.length - base) * L.length / (L.length + 1);
}

function xmasRows_() {
  return lastRows_('ChristmasDays', 4, 0).map(function (r) { return { date: r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, '').slice(0, 10), kw: parseJson_(r[1], null), ref: Number(r[2]), kwh: Number(r[3]) }; }).filter(function (r) { return /^\d{4}-/.test(r.date) && r.kw; });
}
/** The daily job: keep each finished Christmas day (house use less the summerhouse heater, by half hour), while its readings are held. */
function xmasSave_(nowMs) {
  var today = localDate_(nowMs), have = {}, need = [], k; xmasRows_().forEach(function (r) { have[r.date] = 1; });
  for (k = 1; k <= 20; k++) { var d = localDate_(dayStartMs_(today) - k * 864e5 + 12 * 3600e3); if (xmasDay_(d) && !skipDay_(d) && !have[d]) need.push(d); }
  if (!need.length) return 'nothing to keep';
  need.sort(); var y = Number(need[0].slice(0, 4)) - (need[0].slice(5, 7) === '01' ? 1 : 0), first = dayStartMs_(y + '-' + XMAS.from), from = first - 28 * 864e5;
  var on = false; try { on = shControlOn_(); } catch (e) { on = false; } var hAt = on ? heaterKwAtFn_(from) : null, by = {};
  lastRows_('Readings', 6, from).forEach(function (r) {
    if (r[4] === '' || isNaN(Number(r[4]))) return; var t = msOf_(r[0]), ds = localDate_(t), s = Math.floor(hourOf_(new Date(t)) * 2) % 48, o = by[ds] = by[ds] || { a: [], n: [] };
    if (hAt && hAt.known && !hAt.known(t) && !xmasDay_(ds)) return;
    o.a[s] = (o.a[s] || 0) + Math.max(0, Number(r[4]) - (hAt ? hAt(t) : 0)); o.n[s] = (o.n[s] || 0) + 1;
  });
  var day = function (ds) { var o = by[ds]; if (!o) return null; var kw = [], n = 0, sum = 0; for (var i = 0; i < 48; i++) { var v = o.n[i] ? o.a[i] / o.n[i] : null; kw.push(v === null ? null : Math.round(v * 1000) / 1000); if (v !== null) { n++; sum += v; } } return n >= 44 ? { kw: kw, mean: sum / n } : null; };
  var ref = 0, rn = 0; Object.keys(by).forEach(function (ds) { if (xmasDay_(ds)) return; var o = day(ds); if (o) { ref += o.mean; rn++; } }); if (rn < 7) return 'too few ordinary days before it';
  var sh = sheet_('ChristmasDays'), kept = 0; if (sh.getLastRow() < 1) sh.appendRow(['date', 'house_kw_by_half_hour', 'ordinary_day_kw', 'kwh']);
  need.forEach(function (ds) { var o = day(ds); if (!o) return; sh.appendRow(["'" + ds, JSON.stringify(o.kw), Math.round(ref / rn * 1000) / 1000, Math.round(o.mean * 240) / 10]); kept++; });
  if (kept) log_('INFO', 'Christmas: ' + kept + ' day' + (kept === 1 ? '' : 's') + ' kept for next year.');
  return 'kept ' + kept;
}
