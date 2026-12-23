/**
 * Brain.gs - the "Our software" page: what the app is doing right now, why, what it has learned, what information is reaching it, and what has changed.
 * Read-only. It only reads sheets and saved values, and sends nothing anywhere. Everything is plain text and numbers for the page to show.
 */
var BRAIN_SAYS = { GRID_CHARGE: 'charge the battery from the grid', SOLAR_CHARGE: 'charge the battery from the sun', DISCHARGE: 'run the house from the battery', EXPORT: 'sell to the grid', HOLD: 'leave the battery alone' };
var BRAIN_SHORT = { GRID_CHARGE: 'Charge (grid)', SOLAR_CHARGE: 'Charge (sun)', DISCHARGE: 'Use battery', EXPORT: 'Sell', HOLD: 'Hold' };
var BRAIN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function brainClock_(ms) { return Utilities.formatDate(new Date(ms), CONFIG.tz, 'EEE HH:mm'); }
function brainAgo_(ms, now) { var m = Math.round((now - ms) / 60000); return m < 1 ? 'just now' : m < 90 ? m + ' min ago' : m < 2880 ? Math.round(m / 6) / 10 + ' hours ago' : Math.round(m / 1440) + ' days ago'; }
function brainP_(v) { return Math.round(v * 10) / 10 + 'p'; }

/** Pure: groups consecutive half hours with the same action into blocks. */
function brainBlocks_(plan) {
  var out = [];
  plan.forEach(function (r) {
    var b = out.length ? out[out.length - 1] : null;
    if (b && b.a === r.a) { b.to = r.t + SLOT_MS; b.n++; b.bs += r.b; b.imp += r.imp; }
    else out.push({ from: r.t, to: r.t + SLOT_MS, a: r.a, n: 1, bs: r.b, imp: r.imp });
  });
  return out.map(function (b) { return { from: b.from, to: b.to, a: b.a, battKw: Math.round(b.bs / b.n * 100) / 100, impP: Math.round(b.imp / b.n * 10) / 10 }; });
}

/** Pure: one plain sentence for why the plan does what it does in the current half hour. */
function brainWhy_(plan) {
  if (!plan.length) return 'There is no plan yet.';
  var r = plan[0], imps = plan.map(function (x) { return x.imp; }), cheaper = imps.filter(function (v) { return v < r.imp - 0.01; }).length, share = Math.round(cheaper / imps.length * 100);
  var lo = plan.reduce(function (a, x) { return x.imp < a.imp ? x : a; }, plan[0]), hi = plan.reduce(function (a, x) { return x.imp > a.imp ? x : a; }, plan[0]);
  var prices = 'Price now ' + brainP_(r.imp) + '; cheapest coming up ' + brainP_(lo.imp) + ' at ' + brainClock_(lo.t) + '; dearest ' + brainP_(hi.imp) + ' at ' + brainClock_(hi.t) + '.';
  if (r.a === 'GRID_CHARGE') return 'It would buy from the grid now: only ' + share + '% of the next 24 hours is cheaper than now, and stored cheap energy replaces dearer buying later. ' + prices;
  if (r.a === 'SOLAR_CHARGE') return 'It would let the sun fill the battery: the roof is expected to make about ' + Math.round(r.pv * 100) / 100 + ' kW against a house need of ' + Math.round(r.load * 100) / 100 + ' kW. ' + prices;
  if (r.a === 'DISCHARGE') return 'It would run the house from the battery: ' + share + '% of the next 24 hours is cheaper than now, so using stored energy avoids buying at ' + brainP_(r.imp) + '. ' + prices;
  if (r.a === 'EXPORT') return 'It would sell to the grid: the export price (' + brainP_(r.exp) + ') beats keeping the energy for later. ' + prices;
  return 'It would leave the battery alone: nothing it can see beats the current plan at these prices. ' + prices;
}

function brainNow_(status, last, plan, now) {
  var it = [], p0 = plan[0];
  it.push({ state: last && (now - msOf_(last.time)) < 40 * 60e3 ? 'ok' : 'warn', head: 'Latest inverter reading', text: last ? brainAgo_(msOf_(last.time), now) + '. Battery ' + last.m.socPct + '%, solar ' + last.m.pvKw + ' kW, house ' + last.m.loadKw + ' kW, grid ' + last.m.gridKw + ' kW.' : 'None yet.' });
  if (!plan.length) { it.push({ state: 'wait', head: 'Plan', text: 'No plan yet. It is made once every half hour after a reading.' }); return { title: 'What it is doing now', items: it }; }
  it.push({ state: 'info', head: 'If it were in charge right now', text: 'It would ' + (BRAIN_SAYS[p0.a] || p0.a) + ' (plan made ' + (status.time ? brainAgo_(msOf_(status.time), now) : '?') + '). It is not in charge: the inverter keeps following Solis AI.' });
  it.push({ state: 'info', head: 'Why', text: brainWhy_(plan) });
  var sol = 0, load = 0, imp = 0, exp = 0, mn = 1e9, mx = -1e9;
  plan.forEach(function (r) { sol += r.pv * 0.5; load += r.load * 0.5; if (r.g > 0) imp += r.g * 0.5; else exp -= r.g * 0.5; mn = Math.min(mn, r.soc); mx = Math.max(mx, r.soc); });
  it.push({ state: 'info', head: 'Next ' + Math.round(plan.length / 2) + ' hours it expects', text: 'Solar ' + (Math.round(sol * 10) / 10) + ' kWh (after the learned correction x' + (Math.round(Number(status.pvCal || 1) * 1000) / 1000) + ' and caution x' + status.hedge + '), house use ' + (Math.round(load * 10) / 10) + ' kWh, buying ' + (Math.round(imp * 10) / 10) + ' kWh from the grid, selling ' + (Math.round(exp * 10) / 10) + ' kWh. Battery between ' + Math.round(mn * 10) / 10 + ' and ' + Math.round(mx * 10) / 10 + ' kWh.' });
  it.push({ state: 'info', head: 'Cost of the whole plan', text: 'About ' + (Math.round(Number(status.costP || 0)) / 100).toFixed(2) + ' GBP over the planning window (about 2 days), including wear on the battery.' });
  return { title: 'What it is doing now', items: it, table: { cols: ['From', 'Until', 'Plan', 'kW', 'p/kWh'], rows: brainBlocks_(plan).slice(0, 14).map(function (b) { return [brainClock_(b.from), brainClock_(b.to), BRAIN_SHORT[b.a] || b.a, b.battKw, b.impP]; }) } };
}

function brainHeaterText_() {
  var h = CONFIG.heater; if (!h || !h.schedule || !h.schedule.length) return 'none';
  return h.kw + ' kW ' + h.schedule.map(function (s) { return s.days.map(function (d) { return BRAIN_DAYS[d % 7]; }).join('/') + ' ' + s.from + ':00-' + s.to + ':00'; }).join(', ');
}

function brainLearned_(status, now, plan) {
  var it = [], RC = learnedRoofCal_();
  function roofTxt(n) { var r = RC[n]; return n.charAt(0).toUpperCase() + n.slice(1) + ' roof ' + (r.days >= 3 ? 'x' + (Math.round(r.cal * 1000) / 1000) + ' (hour by hour, from ' + r.days + ' days of its own readings)' : r.days >= 2 ? 'x' + (Math.round(r.cal * 1000) / 1000) + ' overall (from ' + r.days + ' days)' : 'not learned yet, using the physics as built'); }
  it.push({ state: RC.east.days >= 2 && RC.west.days >= 2 ? 'ok' : 'wait', head: 'Solar forecast correction, per roof', text: roofTxt('east') + '; ' + roofTxt('west') + '. Each roof learns only from its own panel string; the whole-system forecast is the two added up, with no correction of its own. Newer days count more (half life 7 days). Updates with every reading.' });
  var tl = sheet_('Tuning'), tn = tl.getLastRow(), lastT = tn > 1 ? tl.getRange(tn, 1, 1, 5).getValues()[0] : null;
  it.push({ state: lastT ? 'ok' : 'wait', head: 'Solar caution (how much of the forecast sun it trusts)', text: 'Now ' + (status.hedge === undefined ? learnedHedge_() : status.hedge) + '. ' + (lastT ? 'Last weekly check ' + brainAgo_(msOf_(lastT[0]), now) + ': ' + (Number(lastT[2]) === Number(lastT[3]) ? 'kept it' : 'moved it ' + lastT[2] + ' to ' + lastT[3]) + ' (' + String(lastT[4]).slice(-110) + ').' : 'It re-tests itself once a week on the last 14 finished days and needs 7 usable days first.') });
  var days = {}, rd = lastRows_('Readings', 6, now - 28 * 86400e3); rd.forEach(function (r) { days[localDate_(new Date(r[0]).getTime())] = 1; });
  var nd = Object.keys(days).length, learnedKwh = 0, priorKwh = 0;
  plan.forEach(function (r) { learnedKwh += r.load * 0.5; priorKwh += fallbackLoad_(new Date(r.t)) * 0.5; });
  it.push({ state: nd >= 7 ? 'ok' : 'wait', head: 'House use pattern', text: nd + ' days of readings so far (it uses up to 28, recent days counting more, each weekday and half hour separately). ' + (plan.length ? 'For the next ' + Math.round(plan.length / 2) + ' hours it now expects ' + Math.round(learnedKwh * 10) / 10 + ' kWh; the built-in starting guess would have said ' + Math.round(priorKwh * 10) / 10 + ' kWh.' : '') + ' Updates with every reading.' });
  it.push({ state: 'warn', head: 'Weather and the planner', text: 'The solar plan uses the forecast sun and cloud (corrected by what it learned). It does NOT yet use outside temperature or wind to predict house use, so a very cold or windy day will not change its guess. The house pattern above learns from what really happened instead.' });
  it.push({ state: 'warn', head: 'Summerhouse heater in the plan', text: 'The planner still uses a fixed guess for the heater: ' + brainHeaterText_() + '. The summerhouse monitor is learning the real behaviour but is not feeding the planner yet.' });
  if (summerhouseConfigured_()) {
    var rows = summerhouseRows_(now), fit = thermalFit_(rows);
    var used = [fit.usesWind ? 'wind' : null, fit.usesDirection ? 'wind direction' : null, fit.usesRain ? 'rain' : null, fit.usesSun ? 'sunshine' : null].filter(function (x) { return x; });
    it.push({ state: fit.ready ? 'ok' : 'wait', head: 'Summerhouse: how it heats and cools', text: rows.length + ' readings. ' + (fit.ready ? 'Model ready' + (fit.tauH ? ': the room loses heat with a time constant of about ' + Math.round(fit.tauH * 10) / 10 + ' hours' : '') + '. Weather it has found to matter: ' + (used.length ? used.join(', ') : 'none yet (it only adds a factor when the data clearly supports it)') + '.' : 'Still learning: it has ' + fit.nOff + ' cooling and ' + fit.nOn + ' heating spells and needs about 24 and 12. It refits from all the data each time the page is opened, and adds wind, direction, rain and sun only when the data supports them.') });
  } else it.push({ state: 'na', head: 'Summerhouse: how it heats and cools', text: 'Not set up yet (Setup, Summerhouse heater).' });
  return { title: 'What it has learned, and is it adapting', items: it };
}

function brainSources_(props, now) {
  var it = [], last = parseJson_(props.getProperty('LAST_READING'), null), fails = Number(props.getProperty('FAILS') || 0);
  it.push({ state: last && now - msOf_(last.time) < 40 * 60e3 && !fails ? 'ok' : 'warn', head: 'Solis inverter', text: (last ? 'Last reading ' + brainAgo_(msOf_(last.time), now) : 'No reading yet') + (fails ? '; ' + fails + ' failed in a row' : '') + '.' });
  var pm = priceMap_(), ks = Object.keys(pm).map(Number), maxP = ks.length ? Math.max.apply(null, ks) : 0, ahead = (maxP + SLOT_MS - now) / 3600e3;
  it.push({ state: ahead >= 6 ? 'ok' : 'warn', head: 'Octopus prices', text: ks.length ? 'Prices known until ' + brainClock_(maxP + SLOT_MS) + ' (' + Math.max(0, Math.round(ahead)) + ' hours ahead). Tomorrow\'s arrive about 4pm.' : 'None held yet.' });
  var om = parseJson_(props.getProperty('OM_CACHE'), null), failAt = Number(props.getProperty('OM_FAIL_AT') || 0);
  it.push({ state: om && now - om.time < OM_FRESH_MS ? 'ok' : failAt ? 'warn' : 'wait', head: 'Open-Meteo (weather and sun forecast)', text: om ? 'Forecast fetched ' + brainAgo_(om.time, now) + '.' : 'No copy held.' + (failAt ? ' It refused us ' + brainAgo_(failAt, now) + ' (a shared-address limit); we pause 30 minutes between tries and use backups meanwhile.' : '') });
  var wx = parseJson_(props.getProperty('WX_CACHE'), null);
  it.push({ state: wx ? 'ok' : 'na', head: 'MET Norway (backup weather)', text: wx ? 'Used when Open-Meteo is unavailable: copy from ' + brainAgo_(wx.time, now) + ' (temperature, wind, cloud, humidity, rain; no sunshine).' : 'Not needed so far.' });
  if (solcastConfigured_()) { var sn = solcastSnapObjs_(now - 36 * 3600e3), ls = sn.length ? sn[sn.length - 1].made : 0; it.push({ state: ls && now - ls < 14 * 3600e3 ? 'ok' : 'warn', head: 'Solcast (second solar forecast)', text: ls ? 'Latest forecast ' + brainAgo_(ls, now) + '.' : 'None in the last 36 hours.' }); }
  var od = lastRows_('OctopusDays', OCT_HEAD.length, 0); if (prop_('OCTOPUS_API_KEY')) it.push({ state: od.length ? 'ok' : 'wait', head: 'Octopus smart meter days', text: od.length ? od.length + ' finished days held, newest ' + String(od[od.length - 1][0] instanceof Date ? localDate_(od[od.length - 1][0].getTime()) : od[od.length - 1][0]).slice(0, 10) + '.' : 'None loaded yet (Setup, Load meter data from Octopus).' });
  try { var bs = brightStatus_(now); if (bs) it.push(bs); } catch (ebs) { /* optional */ }
  if (summerhouseConfigured_()) { var sr = summerhouseRows_(now), sl = sr.length ? sr[sr.length - 1] : null; it.push({ state: sl && now - sl.t < 40 * 60e3 ? 'ok' : 'warn', head: 'Smart Life heater', text: sl ? 'Last sample ' + brainAgo_(sl.t, now) + ': ' + sl.temp + '°C (the heater only refreshes its temperature now and then, so a flat line can mean it has not updated).' : 'No samples yet.' }); }
  return { title: 'Where its information comes from', items: it };
}

function brainWeather_(now) {
  if (!summerhouseConfigured_()) return null;
  var rows = summerhouseRows_(now).filter(function (r) { return r.t >= now - 48 * 3600e3; }), n = rows.length, wxc = weatherCache_();
  var F = [['Outside temperature', 'out'], ['Wind speed', 'wind'], ['Wind direction', 'dir'], ['Sunshine', 'sun'], ['Cloud', 'cloud'], ['Rain', 'rain'], ['Humidity', 'hum']];
  return { title: 'Weather it has kept (last 48 hours of heater samples)', intro: n ? 'Each heater sample is stored with the weather at that moment, so the model can learn from it. Missing values are left blank, never guessed.' : 'No samples in the last 48 hours.', items: [],
    table: { cols: ['Weather', 'Have', 'Share', 'Latest'], rows: n ? F.map(function (f) { var have = rows.filter(function (r) { return r[f[1]] !== null; }), lastV = have.length ? have[have.length - 1][f[1]] : null; return [f[0], have.length + ' of ' + n, Math.round(have.length / n * 100) + '%', lastV === null ? '-' : Math.round(lastV * 10) / 10]; }) : [] }, source: wxc ? (wxc.src || 'Open-Meteo') : 'none yet' };
}

function brainChanges_() {
  var it = [], tl = sheet_('Tuning'), tn = tl.getLastRow();
  if (tn > 1) tl.getRange(Math.max(2, tn - 3), 1, Math.min(4, tn - 1), 5).getValues().reverse().forEach(function (r) { it.push({ state: 'info', head: Utilities.formatDate(new Date(r[0]), CONFIG.tz, 'd MMM') + ': ' + r[1], text: (Number(r[2]) === Number(r[3]) ? 'kept at ' + r[2] : 'changed ' + r[2] + ' to ' + r[3]) + '. ' + String(r[4]).slice(-160) }); });
  var lg = sheet_('Log'), ln = lg.getLastRow(), seen = 0;
  if (ln > 1) lg.getRange(Math.max(2, ln - 80), 1, Math.min(81, ln - 1), 3).getValues().reverse().forEach(function (r) {
    if (seen >= 8 || (r[1] !== 'WARN' && r[1] !== 'ERROR')) return; seen++;
    var msg = String(r[2]); ['SOLIS_KEY_SECRET', 'SOLIS_KEY_ID', 'OCTOPUS_API_KEY', 'SOLCAST_API_KEY', 'GITHUB_TOKEN', 'TUYA_USER_CODE'].forEach(function (k) { var sv = prop_(k); if (sv && sv.length > 3) msg = msg.split(sv).join('[hidden]'); });
    it.push({ state: r[1] === 'ERROR' ? 'crit' : 'warn', head: Utilities.formatDate(new Date(r[0]), CONFIG.tz, 'EEE HH:mm') + ' ' + r[1].toLowerCase(), text: msg.slice(0, 220) });
  });
  if (!it.length) it.push({ state: 'ok', head: 'Nothing to report', text: 'No self-tuning changes and no recent warnings.' });
  return { title: 'Recent changes and warnings', items: it };
}

/** Everything the "Our software" page shows. */
function getBrain(key) {
  requireView_(key);
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  var status = parseJson_(props.getProperty('STATUS'), {}), last = parseJson_(props.getProperty('LAST_READING'), null);
  var ps = sheet_('PlanLatest'), n = Math.min(Math.max(ps.getLastRow() - 1, 0), 48), plan = [];
  if (n > 0) plan = ps.getRange(2, 1, n, 9).getValues().map(function (r) { return { t: msOf_(r[0]), a: r[1], b: Number(r[2]), g: Number(r[3]), soc: Number(r[4]), load: Number(r[5]), pv: Number(r[6]), imp: Number(r[7]), exp: Number(r[8]) }; });
  var secs = [brainNow_(status, last, plan, now), brainLearned_(status, now, plan), brainSources_(props, now), brainWeather_(now), brainChanges_()].filter(function (x) { return x; });
  return { generated: now, tz: CONFIG.tz, sections: secs };
}
