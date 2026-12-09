/**
 * Big loads: spots spells when the whole-house load sat well above its usual level and names the likely appliance from its size, length and time of day.
 * It only reads the 10-minute inverter readings we already hold. These are GUESSES, not measurements: short blips (a kettle) are mostly missed by 10-minute readings.
 */
var BL_MIN_EXCESS_KW = 0.9, BL_BASE_WINDOW_MS = 2 * 3600e3, BL_GAP_MS = 25 * 60e3;

/** Pure. rows: [{t, loadKw}] oldest first. heatSpans: [[startMs, endMs]] when the summerhouse heater was heating. Returns events, newest first. */
function bigLoadEvents_(rows, heatSpans, tz) {
  var out = [], i, j;
  var good = (rows || []).filter(function (r) { return r.loadKw !== null && r.loadKw !== undefined && !isNaN(r.loadKw); });
  function base(k) {   // the quiet level around a reading: lower quartile of the surrounding two hours
    var v = [], t = good[k].t;
    for (var m = 0; m < good.length; m++) if (Math.abs(good[m].t - t) <= BL_BASE_WINDOW_MS) v.push(good[m].loadKw);
    v.sort(function (a, b) { return a - b; });
    return v.length ? v[Math.floor((v.length - 1) * 0.25)] : 0;
  }
  var ex = good.map(function (r, k) { return r.loadKw - base(k); });
  i = 0;
  while (i < good.length) {
    if (ex[i] < BL_MIN_EXCESS_KW) { i++; continue; }
    j = i;
    while (j + 1 < good.length && ex[j + 1] >= BL_MIN_EXCESS_KW && good[j + 1].t - good[j].t <= BL_GAP_MS) j++;
    var sum = 0, n = 0, k;
    for (k = i; k <= j; k++) { sum += ex[k]; n++; }
    var start = good[i].t, end = good[j].t + 10 * 60e3, mins = Math.round((end - start) / 60000), kw = sum / n;
    var h = Number(Utilities.formatDate(new Date(start), tz || 'Europe/London', 'H'));
    var heater = (heatSpans || []).some(function (s) { return s[0] < end && s[1] > start; });
    out.push({ start: start, mins: mins, kw: Math.round(kw * 10) / 10, label: blLabel_(kw, mins, h, heater), readings: n });
    i = j + 1;
  }
  return out.reverse();
}

function blLabel_(kw, mins, hour, heater) {
  if (heater && kw < 3.2) return 'Summerhouse heater (it was heating then)';
  if (kw >= 5) return 'Car charging or another very large load';
  if (mins <= 20) return kw >= 1.8 ? 'Short, hot load: kettle, airfryer, oven, microwave or toaster (a guess)' : 'Short blip: unknown';
  if (kw >= 1.8 && mins >= 60 && mins <= 200) return 'Dishwasher or washing machine, heating its water (a guess)';
  if (kw >= 1.8 && mins > 20 && mins < 60) return 'Oven, airfryer or a washing machine heating up (a guess)';
  if (kw >= 0.9 && mins > 200) return 'Long steady load, maybe the heater, immersion or a dryer (a guess)';
  return 'Unknown appliance';
}

function getBigLoads(key) {
  requireView_(key);
  var now = new Date().getTime(), since = now - 7 * 86400e3;
  var rows = readingObjs_(since).map(function (r) { return { t: r.t, loadKw: r.loadKw }; });
  var spans = [];
  try {
    var sh = summerhouseRows_(now), cur = null;
    sh.forEach(function (r) { if (r.t < since) return; if (r.heat === true) { if (!cur) cur = [r.t - 10 * 60e3, r.t + 10 * 60e3]; else cur[1] = r.t + 10 * 60e3; } else if (cur) { spans.push(cur); cur = null; } });
    if (cur) spans.push(cur);
  } catch (e) { /* heater not set up: fine */ }
  var ev = bigLoadEvents_(rows, spans, CONFIG.timezone || 'Europe/London').slice(0, 60);
  return { from: since, to: now, readings: rows.length, events: ev, note: 'Guesses from 10-minute whole-house readings, not plug measurements. A kettle or toaster is often missed.' };
}
