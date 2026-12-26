/**
 * Plugs.gs - what Dad's Tapo plugs tell us, put to work. READ-ONLY: nothing here can switch a plug.
 *
 * The GitHub job (plugs/read.mjs) saves each plug's energy hour by hour and its power every 5 minutes in live/plugs.json. tapoCaptureSafe_
 * hands each new copy to plugIngest_, which keeps them in two tabs: PlugHours (date, plug, 24 hourly Wh) and PlugPower (date, plug,
 * 288 five-minute W). From those:
 *   - appliance costs: each plug's kWh priced at the import rate in force when it ran, and its share of the house's use;
 *   - dishwasher runs: when it ran, what it cost, and what it would have cost at the best time; and the best time to run it next;
 *   - the planner's house-load model: the summerhouse heater's measured power is taken out of the past house load (Forecast.gs);
 *   - the day charts: what used the power, hour by hour.
 */
var PLUG_HEATER = /summer.*heat|heat.*summer/i, PLUG_DISH = /dish/i;
var PLUG_ORDER = ['Summerhouse Heater', 'Dish Washer', 'Kettle', 'Airfryer'];

/** Pure: a day's 24 hourly Wh from the plug, or null when the plug wasn't reporting that day (every hour exactly 0 or missing). */
function plugDayOk_(wh) { return Array.isArray(wh) && wh.length === 24 && wh.some(function (v) { return v !== null && v !== undefined && Number(v) > 0; }); }

/** Store a new GitHub copy's history in PlugHours and PlugPower (one row per date and plug, replaced when newer). */
function plugIngest_(copy, sinceMs) {
  if (!copy) return 0;
  // 11 Dec 2026: GitHub's copy carries weeks of days and every one was re-written at every copy (40 to 165 s a reading, most of Google's daily
  // allowance). Days before the last copy's day, less a day's margin, are already saved; and each sheet's keys are read once, not per row.
  var n = 0, lo = sinceMs ? localDate_(sinceMs - 86400e3) : '', idx = {};
  function upsert(name, head, key, row) {
    var I = idx[name];
    if (!I) {
      var sh0 = sheet_(name); if (sh0.getLastRow() === 0) sh0.appendRow(head);
      var last = sh0.getLastRow(), base = Math.max(2, last - 400), map = {};
      if (last >= 2) sh0.getRange(base, 1, last - base + 1, 2).getValues().forEach(function (k, i) { var d = k[0] instanceof Date ? localDate_(k[0].getTime()) : String(k[0]).replace(/^'/, ''); map[d + '|' + k[1]] = base + i; });
      I = idx[name] = { sh: sh0, map: map };
    }
    var at = I.map[key[0] + '|' + key[1]];
    if (at) I.sh.getRange(at, 1, 1, row.length).setValues([row]); else { I.sh.appendRow(row); I.map[key[0] + '|' + key[1]] = I.sh.getLastRow(); }
    n++;
  }
  Object.keys(copy.hours || {}).forEach(function (plug) {
    var H = copy.hours[plug] || {};
    Object.keys(H).forEach(function (ds) { if (/^\d{4}-\d{2}-\d{2}$/.test(ds) && ds >= lo && plugDayOk_(H[ds])) upsert('PlugHours', ['date', 'plug', 'wh_json', 'kwh'], [ds, plug], ["'" + ds, plug, JSON.stringify(H[ds]), Math.round(H[ds].reduce(function (a, b) { return a + (Number(b) || 0); }, 0)) / 1000]); });
  });
  Object.keys(copy.power || {}).forEach(function (plug) {
    var P = copy.power[plug] || {}, byDay = {};
    Object.keys(P).forEach(function (t) { var ms = Number(t), ds = localDate_(ms); if (ds >= lo) (byDay[ds] = byDay[ds] || {})[t] = P[t]; });
    Object.keys(byDay).forEach(function (ds) {
      var start = dayStartMs_(ds), old = plugPowerRow_(ds, plug) || [], w = []; for (var i = 0; i < 288; i++) w.push(old[i] === undefined ? null : old[i]);
      Object.keys(byDay[ds]).forEach(function (t) { var i = Math.round((Number(t) - start) / 300000); if (i >= 0 && i < 288) w[i] = Number(byDay[ds][t]); });
      upsert('PlugPower', ['date', 'plug', 'w_json'], [ds, plug], ["'" + ds, plug, JSON.stringify(w)]);
    });
  });
  return n;
}

function plugPowerRow_(ds, plug) {
  var sh = sheet_('PlugPower'), last = sh.getLastRow(); if (last < 2) return null;
  var v = sh.getRange(Math.max(2, last - 200), 1, Math.min(201, last - 1), 3).getValues(), out = null;
  v.forEach(function (r) { var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, ''); if (d === ds && String(r[1]) === plug) out = parseJson_(r[2], null); });
  return out;
}

/** { date: { plug: [24 kWh] } } for dates from..to (inclusive), from PlugHours. */
function plugHoursRange_(from, to) {
  var sh = sheet_('PlugHours'), last = sh.getLastRow(), out = {}; if (last < 2) return out;
  sh.getRange(Math.max(2, last - 600), 1, Math.min(601, last - 1), 3).getValues().forEach(function (r) {
    var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, ''); if (d < from || d > to) return;
    var wh = parseJson_(r[2], null); if (!plugDayOk_(wh)) return;
    (out[d] = out[d] || {})[String(r[1])] = wh.map(function (v) { return v === null || v === undefined ? null : Math.round(Number(v)) / 1000; });
  });
  return out;
}

/** { plug: [288 W] } for one date, from PlugPower. */
/** Five-minute watts per plug for a range of dates: { 'YYYY-MM-DD': { plug: [288] } }. One read of the sheet. */
function plugPowerRange_(from, to) {
  var sh = sheet_('PlugPower'), last = sh.getLastRow(), out = {}; if (last < 2) return out;
  sh.getRange(Math.max(2, last - 300), 1, Math.min(301, last - 1), 3).getValues().forEach(function (r) {
    var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, ''); if (d < from || d > to) return;
    var w = parseJson_(r[2], null); if (w) (out[d] = out[d] || {})[String(r[1])] = w;
  });
  return out;
}

function plugPowerDay_(ds) {
  var sh = sheet_('PlugPower'), last = sh.getLastRow(), out = {}; if (last < 2) return out;
  sh.getRange(Math.max(2, last - 200), 1, Math.min(201, last - 1), 3).getValues().forEach(function (r) { var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, ''); if (d === ds) out[String(r[1])] = parseJson_(r[2], null); });
  return out;
}

/** Pure: an hour's kWh split between its two half hours by when the plug drew power (12 five-minute watts, null where not read).
 *  Each half's readings are scaled up for any missing ones; with no readings in a half, or no power at all, it is split evenly. */
/** The twelve 5-minute readings that make up hour h of a 288-reading day, in order 00-05 ... 55-60. Tapo stamps each 5-minute reading with
 *  the time it ENDS (checked 4 Dec 2026: the heater switched on at 00:30 shows from the 00:35 reading and off at 05:30 from the 05:35 one), so
 *  stored index i covers the 5 minutes before it: hour h is indices h*12+1 .. h*12+12 (the last one of the day belongs to the next date). */
function plugHourSlots_(pw, h) { return pw ? pw.slice(h * 12 + 1, h * 12 + 13) : null; }
function plugHalfSplit_(e, ws) {
  if (!ws || !ws.length) return [e / 2, e / 2];
  var w = [0, 0], n = [0, 0];
  for (var j = 0; j < 12; j++) { var v = ws[j]; if (v === null || v === undefined || isNaN(Number(v))) continue; var q = j < 6 ? 0 : 1; w[q] += Math.max(0, Number(v)); n[q]++; }
  if (!n[0] || !n[1]) return [e / 2, e / 2];
  var a = w[0] * 6 / n[0], b = w[1] * 6 / n[1];
  return a + b > 0 ? [e * a / (a + b), e * b / (a + b)] : [e / 2, e / 2];
}

/** Pure: one plug-day priced at the import rate in force each half hour. Each hour's kWh is split between its half hours by the plug's 5-minute
 *  power where it was read (pw = 288 watts), else evenly. rateAt(ms) -> p/kWh. */
function plugValue_(hours, startMs, rateAt, nightP, pw) {
  var v = 0, cheap = 0, kwh = 0;
  (hours || []).forEach(function (e, h) { if (!(e > 0)) return; kwh += e; var sp = plugHalfSplit_(e, plugHourSlots_(pw, h));
    for (var q = 0; q < 2; q++) { var r = rateAt(startMs + (h * 2 + q) * 1800e3); v += sp[q] * r; if (r <= nightP + 0.01) cheap += sp[q]; } });
  return { kwh: Math.round(kwh * 100) / 100, valueP: Math.round(v * 10) / 10, cheapKwh: Math.round(cheap * 100) / 100 };
}

/** Pure: dishwasher runs from 5-minute power (W) where there is some, else from hourly kWh. Returns [{ startMs, endMs, kwh }]. */
function plugRuns_(power288, hours24, startMs, minW, minKwh) {
  var runs = [], cur = null, i;
  if (power288 && power288.some(function (w) { return w !== null && w > (minW || 50); })) {
    for (i = 0; i < 288; i++) {
      var w = power288[i], on = w !== null && w > (minW || 50);
      if (on) { if (!cur || i - cur.lastI > 6) { if (cur) runs.push(cur); cur = { startMs: startMs + i * 300000, endMs: startMs + (i + 1) * 300000, wh: 0, lastI: i }; } cur.endMs = startMs + (i + 1) * 300000; cur.wh += w / 12; cur.lastI = i; }
    }
    if (cur) runs.push(cur);
    runs = runs.filter(function (r) { return r.wh >= 50; }).map(function (r) { return { startMs: r.startMs, endMs: r.endMs, kwh: Math.round(r.wh) / 1000, from: '5min' }; });
    // the 5-minute record may only cover part of the day: add hourly runs outside it
    var covered = power288.map(function (w) { return w !== null; });
    var hr = plugRuns_(null, hours24, startMs, minW, minKwh).filter(function (r) { var i0 = Math.floor((r.startMs - startMs) / 300000); return !covered[i0]; });
    return runs.concat(hr).sort(function (a, b) { return a.startMs - b.startMs; });
  }
  for (i = 0; i < 24; i++) {
    var e = hours24 && hours24[i], on2 = e !== null && e !== undefined && e > (minKwh || 0.05);
    if (on2) { if (!cur) cur = { startMs: startMs + i * 3600e3, endMs: startMs + (i + 1) * 3600e3, kwh: 0 }; cur.endMs = startMs + (i + 1) * 3600e3; cur.kwh += e; }
    else if (cur) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  return runs.map(function (r) { return { startMs: r.startMs, endMs: r.endMs, kwh: Math.round(r.kwh * 100) / 100, from: 'hour' }; });
}

/**
 * Pure: the cheapest time to run a load of kwh over durH hours, from the latest plan's slots [{t, g (grid kW, + = buying), soc, imp, exp}].
 * An extra kWh costs: the export price when the plan is selling (spare solar or battery); the import price when the plan is buying; and while
 * the battery is covering the house, the price of the next grid buying the plan expects before the next cheap window (the battery runs out
 * sooner), else the night price it was charged at.
 */
function plugBestTime_(slots, kwh, durH, nightP, fromMs) {
  var n = Math.max(1, Math.round(durH * 2)), best = null, costs = [];
  for (var i = 0; i < slots.length; i++) {
    var s = slots[i], c;
    if (s.g < -0.05) c = s.exp;
    else if (s.g > 0.05 || s.imp <= nightP + 0.01) c = s.imp;
    else { c = nightP; for (var j = i + 1; j < slots.length && slots[j].imp > nightP + 0.01; j++) if (slots[j].g > 0.05) { c = slots[j].imp; break; } c += 0.2; }   // a touch dearer than the same price direct: battery round-trip losses, and a plainer answer on a tie
    costs.push(c);
  }
  for (var k = 0; k + n <= slots.length; k++) {
    if (slots[k].t < (fromMs || 0)) continue;
    var tot = 0; for (var q = 0; q < n; q++) tot += costs[k + q]; var avg = tot / n;
    if (!best || avg < best.pAvg - 0.01) best = { startMs: slots[k].t, endMs: slots[k + n - 1].t + 1800e3, pAvg: avg, pPerKwh: Math.round(avg * 10) / 10, why: slots[k].g < -0.05 ? 'solar' : slots[k].imp <= nightP + 0.01 ? 'night' : 'battery' };
  }
  if (best) best.costP = Math.round(best.pPerKwh * kwh * 10) / 10;
  return best;
}

function planSlotsLatest_() {
  var sh = sheet_('PlanLatest'), last = sh.getLastRow(); if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 9).getValues().filter(function (r) { return r[0] !== ''; }).map(function (r) { return { t: new Date(r[0]).getTime(), g: Number(r[3]) || 0, soc: Number(r[4]) || 0, imp: Number(r[7]), exp: Number(r[8]) }; });
}

/** Rates and house use for a day, for pricing the plugs. */
function plugHouseHours_(ds) {
  try { var p = dayGetCore_(ds); if (!p || p.error || !p.loadKw) return null; var h = []; for (var i = 0; i < 24; i++) { var a = p.loadKw[i * 2], b = p.loadKw[i * 2 + 1]; h.push(a === null || a === undefined || b === null || b === undefined ? null : Math.round((a + b) / 2 * 1000) / 1000); } return h; } catch (e) { return null; }
}

/** For the Overview: each plug's use and value for the last few days, the house's use beside it, and the dishwasher's runs and advice. */
function getAppliances(key, days) {
  requireView_(key);
  var now = new Date().getTime(), today = localDate_(now), nd = Math.max(1, Math.min(14, Number(days) || 8)), from = localDate_(now - (nd - 1) * 86400e3);
  // 13 Dec 2026: this took 60-105 s. The house's use came from a whole day picture per day (plugHouseHours_, 8 day pictures) and every price
  // lookup formatted dates afresh. Now the house's day totals come from the Daily sheet (today's from the latest reading) and prices are remembered.
  var rc = {}, H = plugHoursRange_(from, today), night = tariffAt_(today).night, rateAt = function (ms) { var k = Math.floor(ms / 1800e3); if (!(k in rc)) rc[k] = importRate_(new Date(k * 1800e3)); return rc[k]; }, PW = {};
  var houseDay = {}; try { var dsh = sheet_('Daily'), dl = dsh.getLastRow(), li = DAILY_HEAD.indexOf('load_kwh'); if (dl >= 2) dsh.getRange(Math.max(2, dl - 20), 1, Math.min(21, dl - 1), li + 1).getValues().forEach(function (r) { var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); if (r[li] !== '' && isFinite(Number(r[li]))) houseDay[d] = Number(r[li]); }); } catch (eh) { houseDay = {}; }
  try { var lr = parseJson_(PropertiesService.getScriptProperties().getProperty('LAST_READING'), null); if (lr && lr.m && isFinite(Number(lr.m.loadTodayKwh)) && lr.m.loadTodayKwh !== null) houseDay[today] = Number(lr.m.loadTodayKwh); } catch (el) { /* optional */ }
  try { PW = plugPowerRange_(from, today); } catch (ep) { PW = {}; }
  var out = { now: now, today: today, nightP: night, dayP: tariffAt_(today).day, readAt: Number(PropertiesService.getScriptProperties().getProperty('TAPO_LAST_MADE') || 0) || null, days: [], dish: { runs: [] } };
  Object.keys(H).sort().reverse().forEach(function (ds) {
    var start = dayStartMs_(ds), hk = houseDay[ds] !== undefined ? houseDay[ds] : null, plugs = [];
    Object.keys(H[ds]).forEach(function (name) { var v = plugValue_(H[ds][name], start, rateAt, night, (PW[ds] || {})[name] || null); v.name = name; v.hours = H[ds][name]; plugs.push(v); });
    plugs.sort(function (a, b) { var ia = PLUG_ORDER.indexOf(a.name), ib = PLUG_ORDER.indexOf(b.name); return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib); });
    out.days.push({ date: ds, houseKwh: hk === null ? null : Math.round(hk * 10) / 10, plugs: plugs });
    var dn = Object.keys(H[ds]).filter(function (n) { return PLUG_DISH.test(n); })[0];
    if (dn) {
      var pw = (PW[ds] || {})[dn];
      plugRuns_(pw, H[ds][dn], start, 50, 0.05).forEach(function (r) {
        var v = 0, frac = 0; for (var t = r.startMs; t < r.endMs; t += 1800e3) { v += rateAt(t); frac++; }
        var avg = frac ? v / frac : night; r.costP = Math.round(r.kwh * avg * 10) / 10; r.atNightP = Math.round(r.kwh * night * 10) / 10; r.date = ds; out.dish.runs.push(r);
      });
    }
  });
  var runs = out.dish.runs, avgKwh = runs.length ? runs.reduce(function (a, r) { return a + r.kwh; }, 0) / runs.length : 0.7;
  out.dish.avgKwh = Math.round(avgKwh * 100) / 100;
  out.dish.avgH = runs.length ? Math.max(1, Math.round(runs.reduce(function (a, r) { return a + (r.endMs - r.startMs); }, 0) / runs.length / 1800e3) / 2) : 2;
  var slots = []; try { slots = planSlotsLatest_(); } catch (es) { slots = []; }
  try { out.dish.best = plugBestTime_(slots, avgKwh, out.dish.avgH, night, now); } catch (e) { out.dish.best = null; }
  try { var wa = washerForApp_(from, rateAt, night, now); if (wa) { try { wa.best = plugBestTime_(slots, wa.avgKwh, wa.avgH, night, now); } catch (ew) { wa.best = null; } out.washer = wa; } } catch (ew2) { /* the washer card stays hidden */ }
  return out;
}

/** The summerhouse heater's measured power by 5-minute step (kW), for taking it out of the past house load. { ms: kW }. */
function heaterPowerMap_(fromMs) {
  var out = {}, sh = sheet_('PlugPower'), last = sh.getLastRow(); if (last < 2) return out;
  sh.getRange(Math.max(2, last - 320), 1, Math.min(321, last - 1), 3).getValues().forEach(function (r) {
    if (!PLUG_HEATER.test(String(r[1]))) return; var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]), st = dayStartMs_(d); if (st + 86400e3 < fromMs) return;
    (parseJson_(r[2], []) || []).forEach(function (w, i) { if (w !== null && w !== undefined) out[st + i * 300000] = Number(w) / 1000; });
  });
  return out;
}

/*
 * Summerhouse desk and TV plugs: switched by the app (1 Dec 2026, at Billy's request), only the plugs named in PLUG_CONTROL, never a heater,
 * dishwasher, fridge or freezer. Switching goes through the GitHub job (Google cannot reach TP-Link), so it takes 1-2 minutes.
 * Presence comes from the plugs' own power: outside working hours (and all weekend), once all the named plugs together have drawn under
 * PLUG_IDLE_W for 20 minutes, they are switched off. On working mornings they are switched on at PLUG_ON_AT; earlier, the plug's button.
 */
var PLUG_NEVER = /heat|dish|fridge|freez|boiler|pump|alarm|medical/i;

function plugCtlCfg_() {
  var names = String(prop_('PLUG_CONTROL', '') || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x && !PLUG_NEVER.test(x); }).slice(0, 4);
  function hm(v, d) { var m = String(v || '').match(/^(\d{2}):(\d{2})$/); return m ? Number(m[1]) + Number(m[2]) / 60 : d; }
  return { names: names, auto: String(prop_('PLUG_AUTO', 'false')) === 'true', onAt: hm(prop_('PLUG_ON_AT'), 8), offFrom: hm(prop_('PLUG_OFF_FROM'), 17), idleW: plugIdleCfg_(prop_('PLUG_IDLE_W', '')) };
}

/** Pure: the standby limit. "25" = all the plugs together under 25 W; "Dad Summerhouse Plugs=20, Billy Summerhouse Plugs=60" = each plug under its own limit
 *  (a plug not named gets 25). Returns a number, or { name: W, _: 25 }. */
function plugIdleCfg_(v) {
  v = String(v || '').trim(); if (/^\d{1,3}$/.test(v) && Number(v) > 0) return Number(v);
  var o = { _: 25 }, any = false; v.split(',').forEach(function (part) { var m = part.match(/^\s*(.+?)\s*[=:]\s*(\d{1,3})\s*$/); if (m) { o[m[1]] = Number(m[2]); any = true; } });
  return any ? o : 25;
}
/** Pure: is this plug (or are these plugs together) under the limit? */
function plugUnder_(idleW, name, w) { return typeof idleW === 'object' ? w < (idleW[name] !== undefined ? idleW[name] : idleW._) : w < idleW; }

/** Pure: is nobody there? pw = { plug: { ms: W } } five-minute power; true when every 5-minute step in the PLUG_IDLE_MIN (30) minutes up to endMs, added up over
 *  the plugs, is under idleW (at least 5 steps known). A plug that reports nothing (-1) adds nothing. */
var PLUG_IDLE_MIN = 30;
function plugIdle_(pw, names, endMs, idleW, minutes) {
  var steps = 0, max = 0, M = minutes || PLUG_IDLE_MIN, per = typeof idleW === 'object', allUnder = true;
  for (var t = Math.floor(endMs / 300000) * 300000; t > endMs - M * 60e3; t -= 300000) {
    var sum = 0, any = false; names.forEach(function (n) { var v = pw[n] && pw[n][t]; if (v !== undefined && v !== null) { sum += Math.max(0, Number(v)); any = true; if (per && !plugUnder_(idleW, n, Number(v))) allUnder = false; } });
    if (!any) continue; steps++; if (sum > max) max = sum;
  }
  return { idle: steps >= Math.max(3, M / 5 - 1) && (per ? allUnder : max < idleW), steps: steps, maxW: Math.round(max) };
}

/** Five-minute power per plug name since a time, from the PlugPower sheet: { plug: { ms: W } }. */
function plugPowerSince_(fromMs) {
  var out = {}, R = plugPowerRange_(localDate_(fromMs), localDate_(new Date().getTime()));
  Object.keys(R).forEach(function (ds) { var st = dayStartMs_(ds); Object.keys(R[ds]).forEach(function (n) { (R[ds][n] || []).forEach(function (w, i) { if (w !== null && w !== undefined && st + i * 300000 >= fromMs) (out[n] = out[n] || {})[st + i * 300000] = Number(w); }); }); });
  return out;
}

/** Ask the GitHub job to read the plugs now, and optionally switch some. control = [{name, on, why}]. */
function plugAsk_(control, why) {
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), cfg = plugCtlCfg_(), body = { asked: now, fresh: true };
  if (control && control.length) { body.control = control.filter(function (c) { return cfg.names.indexOf(c.name) >= 0 && !PLUG_NEVER.test(c.name); }); body.allow = cfg.names; if (!body.control.length) throw new Error('That plug is not on the list the app may switch'); }
  ghWriteJson_(TAPO_ASK, body, why || 'Plugs request', true);
  p.setProperty('PLUG_ASK_AT', String(now));
  if (body.control) p.setProperty('PLUG_LAST_CTL', JSON.stringify({ at: now, list: body.control }));
}

/** Every reading: the automatic rules. Never throws. */
function plugCtlTick_() {
  plugGwCheck_(null);   // a gateway switch that was never confirmed falls back here too, if the gateway has gone quiet
  try {
    var cfg = plugCtlCfg_(); if (!cfg.names.length || !cfg.auto || !ghConfigured_()) return;
    var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), ds = localDate_(now);
    var h = Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'H')) + Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'm')) / 60;
    var wd = shWorkdayAt_(ds, Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'u'))), bkd = shCalFor_(ds), offAt = Math.max(cfg.offFrom, bkd.until || 0);
    var st = parseJson_(p.getProperty('TAPO_STATE'), { made: 0, plugs: {} }), last = parseJson_(p.getProperty('PLUG_LAST_CTL'), { at: 0 }), askAt = Number(p.getProperty('PLUG_ASK_AT') || 0);
    var fast = parseJson_(p.getProperty('PLUG_FAST'), null), stateOf = function (n) { return fast && fast.at > st.made ? fast.on : st.plugs[n] ? st.plugs[n].on : null; };
    // working mornings: on at PLUG_ON_AT (once a day)
    if (wd && h >= cfg.onAt && h < cfg.onAt + 0.75 && p.getProperty('PLUG_ON_DONE') !== ds) {
      var off = cfg.names.filter(function (n) { return stateOf(n) !== true; });
      p.setProperty('PLUG_ON_DONE', ds);
      if (off.length) plugSwitchAll_(true, 'working morning');
      return;
    }
    // working hours too: the computers are left on over lunch, so both at standby means nobody is there (2 Dec 2026, Billy)
    var onNow = cfg.names.filter(function (n) { return stateOf(n) !== false; }); if (!onNow.length) return;
    if (now - last.at < 15 * 60e3) return;                                       // a switch is on its way
    if (now - Number(p.getProperty('PRESENCE_AT') || 0) < 20 * 60e3) return;     // the door opened in the last 20 minutes: someone is there
    if (now - st.made > 12 * 60e3) { if (now - askAt > 10 * 60e3) plugAsk_(null, 'Plugs: anyone there?'); return; }
    var idl = plugIdle_(plugPowerSince_(st.made - (PLUG_IDLE_MIN + 10) * 60e3), cfg.names, st.made, cfg.idleW);
    if (idl.idle) plugSwitchAll_(false, 'nobody there (' + idl.maxW + ' W at most for ' + PLUG_IDLE_MIN + ' min)');
    else if (now - askAt > 10 * 60e3) plugAsk_(null, 'Plugs: anyone there?');   // in use: keep watching
  } catch (e) { try { log_('WARN', 'Plug switching: ' + String(e.message).slice(0, 140)); } catch (e2) { /* nothing more */ } }
}

function plugLog_(t, names, on, why) {
  var sh = sheet_('PlugControl'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'plugs', 'on', 'why', 'by']);
  sh.appendRow([new Date(t), names.join(', '), on ? 'on' : 'off', why, 'app']);
}

/** The phone site's On / Off buttons (owner only). */
function plugSwitch(key, name, on) {
  requireView_(key); requireOwner_();
  var cfg = plugCtlCfg_(), want = on === true || on === 'true', names = name === '*' ? cfg.names : [String(name)];
  names.forEach(function (n) { if (cfg.names.indexOf(n) < 0) throw new Error(n + ' is not on the list the app may switch (Settings)'); });
  if (plugGwSend_(names, want, 'button in the app', name === '*' ? 'all' : 'one')) { plugLog_(new Date().getTime(), names, want, 'button in the app (gateway)'); return { asked: true, names: names, on: want, how: 'gateway' }; }
  plugAsk_(names.map(function (n) { return { name: n, on: want, why: 'button in the app' }; }), 'Plugs ' + (want ? 'on' : 'off') + ' (button)');
  plugLog_(new Date().getTime(), names, want, 'button in the app');
  return { asked: true, names: names, on: want };
}

/**
 * Pure: what switching the desk plugs off automatically has saved. log = [[ms, 'Plug A, Plug B', 'on'|'off', why]] (oldest first); only the automatic
 * "nobody there" switch-offs count. pw = { plug: { ms: W } } five-minute power. For each plug: its standby is the average of its readings in the 30 minutes
 * before the switch-off (2 W or more), and each 5 minutes after it counts as saved while the plug reads under 2 W (off), until it reads more (switched on
 * again, by the door, the 08:00 rule or a button), the next "on" in the log, or now. Priced at the import rate in force then (rateAt(ms) p/kWh).
 * Returns { today, week, all: { kwh, p }, since, standbyW: { plug: W } }.
 */
function plugStandbySaved_(log, pw, names, nowMs, todayStartMs, rateAt) {
  var out = { today: { kwh: 0, p: 0 }, week: { kwh: 0, p: 0 }, all: { kwh: 0, p: 0 }, since: null, standbyW: {} }, wk = nowMs - 7 * 86400e3, STEP = 300000;
  (log || []).forEach(function (r, i) {
    if (r[2] !== 'off' || !/^nobody there/i.test(String(r[3] || ''))) return;
    var t = Number(r[0]), end = nowMs;
    for (var j = i + 1; j < log.length; j++) if (log[j][2] === 'on') { end = Number(log[j][0]); break; }
    String(r[1] || '').split(',').map(function (x) { return x.trim(); }).filter(function (n) { return names.indexOf(n) >= 0; }).forEach(function (n) {
      var P = pw[n] || {}, sum = 0, cnt = 0, s;
      for (s = Math.floor(t / STEP) * STEP; s > t - 30 * 60e3; s -= STEP) { var v = P[s]; if (v !== undefined && v !== null && Number(v) >= 2) { sum += Number(v); cnt++; } }
      if (!cnt) return;
      var w = sum / cnt; out.standbyW[n] = Math.round(w);
      for (s = Math.floor(t / STEP) * STEP + STEP; s <= end; s += STEP) {
        var v2 = P[s]; if (v2 !== undefined && v2 !== null && Number(v2) >= 2) break;   // on again
        var k = w / 1000 / 12, pp = k * (Number(rateAt(s - STEP / 2)) || 0);
        out.all.kwh += k; out.all.p += pp; if (s >= wk) { out.week.kwh += k; out.week.p += pp; } if (s >= todayStartMs) { out.today.kwh += k; out.today.p += pp; }
        if (out.since === null || t < out.since) out.since = t;
      }
    });
  });
  ['today', 'week', 'all'].forEach(function (k) { out[k].kwh = Math.round(out[k].kwh * 100) / 100; out[k].p = Math.round(out[k].p * 10) / 10; });
  return out;
}

/** For the Summerhouse page: the switched plugs now, the rules, and what was done lately. */
function plugCtlView_() {
  var cfg = plugCtlCfg_(); if (!cfg.names.length) return null;
  var p = PropertiesService.getScriptProperties(), st = parseJson_(p.getProperty('TAPO_STATE'), { made: 0, plugs: {}, control: [] }), now = new Date().getTime();
  var idl = null; try { idl = plugIdle_(plugPowerSince_(st.made - (PLUG_IDLE_MIN + 10) * 60e3), cfg.names, st.made, cfg.idleW); } catch (e) { idl = null; }
  var log = []; try { log = tailRows_('PlugControl', 5, 12).map(function (r) { return [r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime(), r[1], r[2], r[3]]; }); } catch (e2) { log = []; }
  var saved = null;
  try {
    var allLog = tailRows_('PlugControl', 5, 600).map(function (r) { return [r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime(), r[1], r[2], r[3]]; }).filter(function (r) { return isFinite(r[0]); }).sort(function (a, b) { return a[0] - b[0]; });
    var firstOff = allLog.filter(function (r) { return r[2] === 'off' && /^nobody there/i.test(String(r[3] || '')); })[0];
    if (firstOff) saved = plugStandbySaved_(allLog, plugPowerSince_(Math.max(firstOff[0], now - 45 * 86400e3) - 40 * 60e3), cfg.names, now, dayStartMs_(localDate_(now)), function (ms) { return importRate_(new Date(ms)); });
  } catch (esv) { saved = null; }
  return { names: cfg.names, auto: cfg.auto, onAt: cfg.onAt, offFrom: cfg.offFrom, idleW: cfg.idleW, readAt: st.made, saved: saved, plugs: cfg.names.map(function (n) { var q = st.plugs[n] || {}; return { name: n, on: q.on === undefined ? null : q.on, w: q.w === undefined ? null : q.w }; }),
    idle: idl, log: log, results: (st.control || []).slice(-6), owner: isOwner_(), pending: now - Number(p.getProperty('PLUG_ASK_AT') || 0) < 4 * 60e3,
    fast: { on: /^https:/.test(prop_('ALEXA_ON_URL', '')), off: /^https:/.test(prop_('ALEXA_OFF_URL', '')), last: parseJson_(p.getProperty('PLUG_FAST'), null) },
    presence: { at: Number(p.getProperty('PRESENCE_AT') || 0) || null, src: p.getProperty('PRESENCE_SRC') || null, motionAt: Number(p.getProperty('MOTION_AT') || 0) || null } };
}

/*
 * Instant switching and presence through Alexa (Virtual Smart Home skills), 1 Dec 2026:
 *   app -> Alexa: opening ALEXA_ON_URL / ALEXA_OFF_URL (URL Routine Trigger) starts the Alexa routine that turns the desk and TV plugs on / off.
 *   Alexa -> app: a routine on the summerhouse Ring door sensor turns on a URL Switch whose link is this app's ?presence=door&k=<key>.
 *   A Ring motion sensor can do the same with ?presence=motion: it counts as someone in (switches the plugs on outside shut-downs and keeps the
 *   heater out of its nobody-in setback) but never starts the "anyone still in?" check, because movement means someone is there, not leaving.
 * The app keeps the rules; Alexa only carries the messages. Without the links, switching falls back to the GitHub job (1-2 minutes).
 */
function presenceKey_() {
  var p = PropertiesService.getScriptProperties(), k = p.getProperty('PRESENCE_KEY');
  if (!k) { k = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8); p.setProperty('PRESENCE_KEY', k); }
  return k;
}

/** Settings button (owner): the link to give URL Switch. */
function plugPresenceLink() {
  requireOwner_();
  var u = ScriptApp.getService().getUrl(), k = presenceKey_();
  return 'In URL Switch, make a switch called Summerhouse arrived and paste these in. Keep them private.\nON URL:\n' + u + '?presence=door&k=' + k + '\nOFF URL:\n' + u + '?presence=reset&k=' + k +
    '\n\nFor the motion sensor (when you add it), make a second switch called Summerhouse movement:\nON URL:\n' + u + '?presence=motion&k=' + k + '\nOFF URL:\n' + u + '?presence=reset&k=' + k;
}

/*
 * Switching through campbell-gateway on Dad's Wi-Fi (23 Dec 2026, Billy: "with the Alexa as a back up if [the gateway] doesn't work").
 * Tried first only when it can work: on Dad's server (the gateway's live posts go only there), the gateway posting live readings in the last
 * 30 s, and every plug to switch read by the gateway without a problem in the last 5 minutes. The request rides on the server's reply to the
 * gateway's next live post (every 10 s): GW_PLUG_SW {id, on, ips, names, kind, why}. The gateway switches each plug, checks it changed and
 * reports back. Anything not confirmed within PLUG_GW_WAIT_MS falls back: all plugs -> Alexa (else GitHub); one plug -> the GitHub job, as before.
 * The gateway itself refuses any plug whose own name says heater, dishwasher, fridge, freezer, boiler, pump, alarm or medical.
 */
var PLUG_GW_WAIT_MS = 45e3;
/** Pure: can the gateway switch these plugs now? Returns the addresses in order, or null. */
function plugGwIps_(names, ipNames, localPlugs, lastLiveMs, nowMs) {
  if (!names.length || !(nowMs - lastLiveMs <= 30e3) || !localPlugs || !localPlugs.plugs || !(nowMs - msOf_(localPlugs.time) <= 5 * 60e3)) return null;
  var byName = {}; Object.keys(ipNames).forEach(function (ip) { byName[ipNames[ip]] = ip; });
  var ok = {}; localPlugs.plugs.forEach(function (x) { if (!x.e && x.on !== null) ok[x.ip] = 1; });
  var ips = names.map(function (n) { return byName[n] && ok[byName[n]] && !PLUG_NEVER.test(n) ? byName[n] : null; });
  return ips.every(function (x) { return x; }) ? ips : null;
}
/** Ask the gateway to switch these plugs. False when it can't be tried (the caller then uses the old way). */
function plugGwSend_(names, on, why, kind) {
  try {
    if (!onServer_() || prop_('PLUG_NO_GATEWAY') === 'true') return false;
    var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), lr = parseJson_(p.getProperty('LOCAL_READING'), null);
    var ips = plugGwIps_(names, localPlugIps_(), parseJson_(p.getProperty('LOCAL_PLUGS'), null), lr ? msOf_(lr.time) : 0, now);
    if (!ips) return false;
    p.setProperty('GW_PLUG_SW', JSON.stringify({ id: now, on: !!on, ips: ips, names: names, kind: kind, why: String(why || '').slice(0, 80) }));
    return true;
  } catch (e) { return false; }
}
/** Pure: the request the gateway's reply carries, "<id> <1|0> <address>...", while one is waiting and fresh. Else null. */
function plugGwCmd_(sw, nowMs) { return sw && !sw.done && nowMs - sw.id < PLUG_GW_WAIT_MS ? sw.id + ' ' + (sw.on ? 1 : 0) + ' ' + sw.ips.join(' ') : null; }
/** Pure: the gateway's report "<id> <address>=<result> ..." -> {id, res: {address: result}}, or null. */
function plugGwParse_(ps) {
  var m = String(ps || '').match(/^(\d{10,16})((?: \d{1,3}(?:\.\d{1,3}){3}=[A-Za-z0-9:._-]{0,40})+)$/); if (!m) return null;
  var res = {}; m[2].trim().split(' ').forEach(function (kv) { var i = kv.indexOf('='); res[kv.slice(0, i)] = kv.slice(i + 1).replace(/_/g, ' '); });
  return { id: Number(m[1]), res: res };
}
/** Pure: what to do with a waiting request. 'wait', 'done' (all confirmed), or {fallback: [names not confirmed], why}. */
function plugGwDecide_(sw, nowMs) {
  if (!sw || sw.done) return 'idle';
  if (sw.res) {
    var bad = sw.names.filter(function (n, i) { return sw.res[sw.ips[i]] !== 'ok'; });
    return bad.length ? { fallback: bad, why: sw.ips.filter(function (ip, i) { return sw.res[ip] !== 'ok'; }).map(function (ip) { return ip + ': ' + (sw.res[ip] || 'no answer'); }).join('; ') } : 'done';
  }
  return nowMs - sw.id >= PLUG_GW_WAIT_MS ? { fallback: sw.names, why: 'no answer from the gateway in ' + Math.round(PLUG_GW_WAIT_MS / 1000) + ' s' } : 'wait';
}
/** From the gateway's live post (ps: its report) and the plug tick: confirm, or fall back. Never throws. */
function plugGwCheck_(ps) {
  try {
    var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), sw = parseJson_(p.getProperty('GW_PLUG_SW'), null); if (!sw || sw.done) return;
    var rep = plugGwParse_(ps); if (rep && rep.id === sw.id) sw.res = rep.res;
    var d = plugGwDecide_(sw, now); if (d === 'wait' || d === 'idle') { if (rep && rep.id === sw.id) p.setProperty('GW_PLUG_SW', JSON.stringify(sw)); return; }
    sw.done = now; p.setProperty('GW_PLUG_SW', JSON.stringify(sw));   // marked first, so a fallback never runs twice
    if (d === 'done') {
      if (sw.kind === 'all') p.setProperty('PLUG_FAST', JSON.stringify({ at: now, on: sw.on }));
      log_('INFO', 'Plugs ' + (sw.on ? 'on' : 'off') + ' through the gateway: ' + sw.names.join(', ') + ' (' + Math.round((now - sw.id) / 1000) + ' s)');
      return;
    }
    log_('WARN', 'Gateway didn\'t switch ' + d.fallback.join(', ') + ' ' + (sw.on ? 'on' : 'off') + ' (' + d.why + '): using ' + (sw.kind === 'all' ? 'Alexa' : 'GitHub') + ' instead');
    if (sw.kind === 'all') plugSwitchAll_(sw.on, sw.why + ' (after the gateway)', true);
    else { plugAsk_(d.fallback.map(function (n) { return { name: n, on: sw.on, why: sw.why }; }), 'Plugs ' + (sw.on ? 'on' : 'off') + ' (after the gateway)'); plugLog_(now, d.fallback, sw.on, sw.why + ' (GitHub, after the gateway)'); }
  } catch (e) { try { log_('WARN', 'Gateway plug check: ' + String(e.message).slice(0, 140)); } catch (e2) { /* nothing more */ } }
}

/** Switch all the named plugs on or off: through the gateway when it can (seconds, confirmed), else through Alexa when its link is set
 *  (seconds), else the GitHub job. noGw: skip the gateway (the fallback after it). Returns how. */
function plugSwitchAll_(on, why, noGw) {
  var cfg = plugCtlCfg_(), url = prop_(on ? 'ALEXA_ON_URL' : 'ALEXA_OFF_URL', ''), p = PropertiesService.getScriptProperties(), now = new Date().getTime(), how = 'github';
  if (!cfg.names.length) throw new Error('No plugs are named in Settings');
  if (!noGw && plugGwSend_(cfg.names, on, why, 'all')) {
    p.setProperty('PLUG_LAST_CTL', JSON.stringify({ at: now, list: cfg.names.map(function (n) { return { name: n, on: on }; }), how: 'gateway' }));
    plugLog_(now, cfg.names, on, why + ' (gateway)');
    return 'gateway';
  }
  if (/^https:\/\//.test(url)) {
    try { var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true }); if (r.getResponseCode() < 300) how = 'alexa'; } catch (e) { how = 'github'; }
  }
  if (how === 'alexa') p.setProperty('PLUG_FAST', JSON.stringify({ at: now, on: on }));
  else plugAsk_(cfg.names.map(function (n) { return { name: n, on: on, why: why }; }), 'Plugs ' + (on ? 'on' : 'off'));
  p.setProperty('PLUG_LAST_CTL', JSON.stringify({ at: now, list: cfg.names.map(function (n) { return { name: n, on: on }; }), how: how }));
  plugLog_(now, cfg.names, on, why + (how === 'alexa' ? ' (Alexa)' : ' (GitHub)'));
  return how;
}

/** The phone site's "Both on / Both off" buttons (owner only). */
function plugSwitchAll(key, on) { requireView_(key); requireOwner_(); var w = on === true || on === 'true'; return { how: plugSwitchAll_(w, 'button in the app'), on: w }; }

/** Alexa says someone came into the summerhouse (door opened). Records it, and switches the plugs on if they are off. Answers plain text. */
function plugDoorLater_(min) {
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'plugDoorCheck') ScriptApp.deleteTrigger(tr); });
  ScriptApp.newTrigger('plugDoorCheck').timeBased().after(min * 60e3).create();
}
/** Pure: after the door opened with the desk in use (outside working hours): off when every plug reads standby now, or the last 10 minutes were all standby;
 *  check again while it is still in use, for up to 40 minutes. */
function plugDoorDecide_(doorAt, made, nowW, idle10, idleW, names, nowMs) {
  if (!made || made < doorAt + 30e3) return nowMs - doorAt < 40 * 60e3 ? 'wait' : 'stop';          // no reading since the door yet
  var allNow = names.every(function (n) { var w = nowW[n]; return w === null || w === undefined || plugUnder_(idleW, n, Number(w)); });
  if (allNow || (idle10 && idle10.idle)) return 'off';
  return nowMs - doorAt < 40 * 60e3 ? 'again' : 'stop';
}
/** Run a few minutes after the door opens (see presenceHook_): takes in the fresh plug readings and switches off if they have gone to standby. */
function plugDoorCheck() {
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'plugDoorCheck') ScriptApp.deleteTrigger(tr); });
  try {
    var p = PropertiesService.getScriptProperties(), d = parseJson_(p.getProperty('PLUG_DOOR'), null), now = new Date().getTime(); if (!d) return;
    var cfg = plugCtlCfg_(); if (!cfg.names.length || !cfg.auto) { p.deleteProperty('PLUG_DOOR'); return; }
    tapoCaptureSafe_();
    var st = parseJson_(p.getProperty('TAPO_STATE'), { made: 0, plugs: {} }), nowW = {}; cfg.names.forEach(function (n) { nowW[n] = st.plugs[n] ? st.plugs[n].w : null; });
    var idle10 = st.made ? plugIdle_(plugPowerSince_(st.made - 20 * 60e3), cfg.names, st.made, cfg.idleW, 10) : null;
    var r = plugDoorDecide_(d.at, st.made, nowW, idle10, cfg.idleW, cfg.names, now);
    if (r === 'off') { p.deleteProperty('PLUG_DOOR'); plugSwitchAll_(false, 'left: standby after the door opened'); return; }
    if (r === 'stop' || (d.checks || 0) >= 8) { p.deleteProperty('PLUG_DOOR'); return; }
    d.checks = (d.checks || 0) + 1; p.setProperty('PLUG_DOOR', JSON.stringify(d));
    if (r === 'again' && now - Number(p.getProperty('PLUG_ASK_AT') || 0) > 4 * 60e3) plugAsk_(null, 'Door: anyone still in?');
    plugDoorLater_(r === 'wait' ? 2 : 5);
  } catch (e) { try { log_('WARN', 'Door check: ' + String(e.message).slice(0, 120)); } catch (e2) { /* nothing more */ } }
}

/** Pure: the weekend shut-down, Friday 18:00 to Monday 06:00 (local). Nothing switches the plugs on then, not even the door; the buttons still work. dow 1 = Monday ... 7 = Sunday.
 *  plugShutNow_ adds bank holidays and calendar days off (all day). A booked day in lifts it. */
function plugWeekendShut_(dow, h) { return (dow === 5 && h >= 18) || dow === 6 || dow === 7 || (dow === 1 && h < 6); }
function plugShutNow_(ms) {
  var d = new Date(ms), dow = Number(Utilities.formatDate(d, CONFIG.tz, 'u')), ds = localDate_(ms);
  try { if (shCalFor_(ds).kind === 'in') return false; } catch (e0) { /* no calendar */ }   // a booked day in lifts the shut-down
  if (plugWeekendShut_(dow, hourOf_(d))) return true;
  try { return !shWorkdayAt_(ds, dow); } catch (e) { return false; }   // bank holidays and days off: shut all day, like a weekend
}

function presenceHook_(q) {
  var out = 'ok';
  try {
    if (String(q.k || '') !== presenceKey_()) return ContentService.createTextOutput('no');
    if (/^(reset|off)$/i.test(String(q.presence || ''))) return ContentService.createTextOutput('ok');   // URL Switch's "off" link: nothing to do
    var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), src = String(q.presence || 'door').replace(/[^a-z0-9 _-]/gi, '').slice(0, 20) || 'door';
    p.setProperty('PRESENCE_AT', String(now)); p.setProperty('PRESENCE_SRC', src);
    var motion = /^motion/i.test(src); if (motion) p.setProperty('MOTION_AT', String(now));
    var cfg = plugCtlCfg_(); if (!cfg.names.length || !cfg.auto) return ContentService.createTextOutput('noted');
    var shut = plugShutNow_(now);
    var st = parseJson_(p.getProperty('TAPO_STATE'), { made: 0, plugs: {} }), fast = parseJson_(p.getProperty('PLUG_FAST'), null);
    var believedOn = fast && fast.at > st.made ? fast.on === true : cfg.names.every(function (n) { return st.plugs[n] && st.plugs[n].on === true; });
    var lastOn = fast && fast.on ? fast.at : 0;
    if (!believedOn && shut) out = 'day off or weekend: not switched on';
    else if (!believedOn && now - lastOn > 2 * 60e3) { plugSwitchAll_(true, 'someone came in (' + src + ')'); out = 'switched on'; }
    else if (believedOn && !motion) {   // movement means someone is in, not leaving: no "anyone still in?" watch for it
      // the desk was in use when the door opened: someone may be leaving, so look again in a few minutes (plugDoorCheck)
      var ds = localDate_(now), wd = shWorkdayAt_(ds, Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'u'))), h = hourOf_(new Date(now)), offAt = Math.max(cfg.offFrom, shCalFor_(ds).until || 0);
      var inUse = cfg.names.some(function (n) { var q = st.plugs[n]; return q && q.w !== null && q.w !== undefined && !plugUnder_(cfg.idleW, n, Number(q.w)); });
      if (inUse && st.made && now - st.made < 40 * 60e3) { p.setProperty('PLUG_DOOR', JSON.stringify({ at: now, checks: 0 })); plugAsk_(null, 'Door: anyone still in?'); plugDoorLater_(3); out = 'watching'; }
    }
  } catch (e) { out = 'error'; try { log_('WARN', 'Presence: ' + String(e.message).slice(0, 120)); } catch (e2) { /* nothing more */ } }
  return ContentService.createTextOutput(out);
}


/**
 * The summerhouse heater's own Tapo plug: switched ON (never off) when the heating plan wants heat and the heater has gone offline because its plug
 * is off (3 Dec 2026, at Billy's request). The GitHub job allows this one plug, on only, and only when the request names it as heaterOn.
 */
function heaterPlugName_() {
  var st = parseJson_(PropertiesService.getScriptProperties().getProperty('TAPO_STATE'), { plugs: {} });
  return Object.keys(st.plugs || {}).filter(function (n) { return PLUG_HEATER.test(n); })[0] || null;
}
function heaterPlugAskOn_(name, why) {
  var now = new Date().getTime();
  ghWriteJson_(TAPO_ASK, { asked: now, fresh: true, control: [{ name: name, on: true, why: why }], allow: [], heaterOn: name }, 'Heater plug on (' + why + ')', true);
  PropertiesService.getScriptProperties().setProperty('PLUG_ASK_AT', String(now));
  plugLog_(now, [name], true, why);
}
