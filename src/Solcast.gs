/**
 * Solcast.gs - an extra solar forecast, saved as it arrives, and a daily scorecard: Solcast vs our Open-Meteo forecast.
 * READ-ONLY and free: needs a Solcast "hobbyist" account with one rooftop site per roof array (east, west).
 * Script Properties: SOLCAST_API_KEY and SOLCAST_SITE_IDS (comma separated, e.g. "abcd-1234,efgh-5678"). Without them this does nothing.
 * Hobbyist accounts allow only a few calls a day (believed 10; unconfirmed), so we cap at CONFIG.solcast.maxCallsPerDay (default 8).
 *
 * No hindsight: each fetch is stored with the moment it was made, and the scorecard only uses forecasts made before the time
 * being predicted (day-ahead = last forecast made before midnight; "3 h ahead" = last made 3 h before each half hour).
 * Fairness note: our Open-Meteo forecast already includes our learned correction for Dad's panels; Solcast is used as it arrives.
 */
var SOLCAST_HEAD = ['slot_start_ms', 'made', 'pv_kw_json', 'pv10_kw_json', 'roofs_json'];
var COMPARE_HEAD = ['date', 'actual_kwh', 'om_dayahead_kwh', 'sc_dayahead_kwh', 'om_dayahead_mae_kw', 'sc_dayahead_mae_kw', 'om_3h_mae_kw', 'sc_3h_mae_kw', 'slots'];

function solcastConfigured_() { return !!(prop_('SOLCAST_API_KEY') && prop_('SOLCAST_SITE_IDS')); }

function solcastFetch() { return jobRun_('solcastFetch', solcastFetchBody_); }
function solcastFetchBody_() {
  if (!solcastConfigured_()) return 'Solcast not set up';
  var ids = String(prop_('SOLCAST_SITE_IDS')).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  var key = 'SOLCAST_CALLS_' + localDate_(new Date().getTime()), props = PropertiesService.getScriptProperties(), used = Number(props.getProperty(key) || 0);
  var cap = (CONFIG.solcast && CONFIG.solcast.maxCallsPerDay) || 8;
  if (used + ids.length > cap) return 'daily call cap reached (' + used + ' of ' + cap + ')';
  var kw = {}, kw10 = {}, got = 0, per = [];   // per: each site's own figures (east then west), kept for the separate solar model
  ids.forEach(function (id, si) {
    var mine = { kw: {}, kw10: {}, kw90: {} }; per.push(mine);
    props.setProperty(key, String(Number(props.getProperty(key) || 0) + 1));
    var res = UrlFetchApp.fetch('https://api.solcast.com.au/rooftop_sites/' + encodeURIComponent(id) + '/forecasts?format=json&hours=48', { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + prop_('SOLCAST_API_KEY') } });
    if (res.getResponseCode() !== 200) throw new Error('Solcast HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 120));
    (JSON.parse(res.getContentText()).forecasts || []).forEach(function (f) {
      var end = Date.parse(String(f.period_end).replace(/(\.\d{3})\d*Z$/, '$1Z')), s = end - SLOT_MS;
      if (isNaN(end) || f.period !== 'PT30M' && f.period !== undefined) return;
      kw[s] = (kw[s] || 0) + Number(f.pv_estimate); kw10[s] = (kw10[s] || 0) + Number(f.pv_estimate10 === undefined ? f.pv_estimate : f.pv_estimate10);
      mine.kw[s] = Number(f.pv_estimate); mine.kw10[s] = Number(f.pv_estimate10 === undefined ? f.pv_estimate : f.pv_estimate10); mine.kw90[s] = Number(f.pv_estimate90 === undefined ? f.pv_estimate : f.pv_estimate90);
    });
    got++;
  });
  var now = new Date(), start = slotStart_(now) + SLOT_MS, a = [], b = [];   // the first half hour not yet over
  for (var i = 0; i < 96; i++) { var t = start + i * SLOT_MS; if (kw[t] === undefined) break; a.push(Math.round(kw[t] * 1000) / 1000); b.push(Math.round(kw10[t] * 1000) / 1000); }
  if (!a.length) throw new Error('Solcast returned no usable half hours');
  var roofs = per.map(function (m) { var o = { p50: [], p10: [], p90: [] }; for (var j = 0; j < a.length; j++) { var tj = start + j * SLOT_MS; o.p50.push(m.kw[tj] === undefined ? null : Math.round(m.kw[tj] * 1000) / 1000); o.p10.push(m.kw10[tj] === undefined ? null : Math.round(m.kw10[tj] * 1000) / 1000); o.p90.push(m.kw90[tj] === undefined ? null : Math.round(m.kw90[tj] * 1000) / 1000); } return o; });
  var roofNames = ids.length === 2 ? ['east', 'west'] : ids.map(function (x, k) { return 'site' + (k + 1); }), roofObj = {}; roofs.forEach(function (o, k) { roofObj[roofNames[k]] = o; });
  sheet_('SolcastSnaps').appendRow([start, now, JSON.stringify(a), JSON.stringify(b), JSON.stringify(roofObj)]);
  return 'saved ' + a.length + ' half hours from ' + got + ' sites';
}

function solcastSnapObjs_(sinceMs) {
  var out = [];
  lastRows_('SolcastSnaps', 4, sinceMs).forEach(function (r) {
    try { out.push({ t: Number(r[0]), made: new Date(r[1]).getTime(), pv: JSON.parse(r[2]) }); } catch (e) { /* skip */ }
  });
  return out.sort(function (a, b) { return a.made - b.made; });
}

/** Latest forecast value for slotMs from a snapshot made no later than madeBy. null if none. Pure. */
function fcValueAt_(snaps, slotMs, madeBy) {
  var best = null;
  for (var i = 0; i < snaps.length; i++) { var s = snaps[i]; if (s.made <= madeBy && s.t <= slotMs && slotMs < s.t + s.pv.length * SLOT_MS) best = s; }
  return best ? best.pv[Math.round((slotMs - best.t) / SLOT_MS)] : null;
}

/**
 * Pure scorecard for one day. actualKw[k] is the real solar power in half hour k. Only half hours where BOTH forecasts exist are used,
 * so neither side is scored on an easier set. Returns null when too little overlaps.
 */
function compareForecasts_(actualKw, omSnaps, scSnaps, startMs) {
  function run(lead) {
    var n = 0, act = 0, om = 0, sc = 0, omErr = 0, scErr = 0;
    for (var k = 0; k < actualKw.length; k++) {
      var t = startMs + k * SLOT_MS, madeBy = lead === 'day' ? startMs : t - 3 * 3600e3;
      var o = fcValueAt_(omSnaps, t, madeBy), s = fcValueAt_(scSnaps, t, madeBy);
      if (o === null || s === null) continue;
      if (actualKw[k] < 0.05 && o < 0.05 && s < 0.05) continue;   // night
      n++; act += actualKw[k] * 0.5; om += o * 0.5; sc += s * 0.5; omErr += Math.abs(o - actualKw[k]); scErr += Math.abs(s - actualKw[k]);
    }
    return n >= 8 ? { n: n, act: act, om: om, sc: sc, omMae: omErr / n, scMae: scErr / n } : null;
  }
  var d = run('day'), h = run('3h');
  if (!d) return null;
  return { slots: d.n, actualKwh: d.act, omKwh: d.om, scKwh: d.sc, omMaeDay: d.omMae, scMaeDay: d.scMae, omMae3h: h ? h.omMae : null, scMae3h: h ? h.scMae : null };
}

function compareDay_(dateStr) {
  var start = dayStartMs_(dateStr), end = nextDayStartMs_(start), inp = dayInputs_(start, end);
  var sc = solcastSnapObjs_(start - 4 * 24 * 3600e3);
  if (!sc.length) return null;
  var om = snapshotObjs_(start - 3 * 3600e3 - 3600e3).filter(function (x) { return x.t < end; });   // pv here is our forecast without the later caution factor
  var c = compareForecasts_(inp.act.slots.map(function (s) { return s.pv; }), om, sc, start);
  if (!c) return null;
  var r = function (v) { return v === null ? '' : Math.round(v * 1000) / 1000; };
  var row = [dateStr, r(c.actualKwh), r(c.omKwh), r(c.scKwh), r(c.omMaeDay), r(c.scMaeDay), r(c.omMae3h), r(c.scMae3h), c.slots];
  var sh = sheet_('ForecastCompare'), last = sh.getLastRow(), at = -1;
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (x, i) { if (String(x[0]).slice(0, 10) === dateStr || (x[0] instanceof Date && localDate_(x[0].getTime()) === dateStr)) at = i + 2; });
  if (at > 0) sh.getRange(at, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  return row;
}
