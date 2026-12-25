/**
 * SolarModel.gs - the link to the separate solar forecast engine (Solar-Model repo). Optional: does nothing without SOLAR_MODEL_TOKEN.
 * 1. Starts the engine's runs, because GitHub's own timer skipped most of them: a forecast run every 30 minutes from 05:00 to
 *    21:59 UTC, and the nightly learning run once between 02:15 and 05:00 UTC. Each start is one GitHub API call.
 * 2. Each morning from 07:50 UK time, emails the engine's daily summary (forecast/daily_email.txt on its data branch; first line
 *    is the subject).
 * Never touches the inverter. Token: fine-grained, Solar-Model only, Actions read and write, Contents read-only.
 */
var SM_REPO_DEFAULT = 'billycampbell1302/Solar-Model';

function smFetch_(method, path, payload, raw) {
  var opt = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + prop_('SOLAR_MODEL_TOKEN'),
    Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } };
  if (payload) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
  return UrlFetchApp.fetch('https://api.github.com/repos/' + prop_('SOLAR_MODEL_REPO', SM_REPO_DEFAULT) + path, opt);
}

/** Pure: which engine run to start now, if any. st = { lastSlot, nightlyDay } (UTC day). */
function smDue_(ms, st) {
  var d = new Date(ms), h = d.getUTCHours(), m = d.getUTCMinutes(), day = d.toISOString().slice(0, 10);
  if (st.nightlyDay !== day && (h > 2 || (h === 2 && m >= 15)) && h < 5) return { mode: 'nightly', day: day };
  var slot = Math.floor(ms / 1800e3);
  if (h >= 5 && h <= 21 && st.lastSlot !== slot) return { mode: 'forecast', slot: slot };
  return null;
}

/** Pure: is the morning email due? Local time 07:50 or later, not yet sent today. */
function smEmailDue_(ms, sentDay) {
  var hm = Utilities.formatDate(new Date(ms), 'Europe/London', 'HH:mm'), day = Utilities.formatDate(new Date(ms), 'Europe/London', 'yyyy-MM-dd');
  return hm >= '07:50' && sentDay !== day ? day : null;
}

/** Pure: the half-hourly rows grouped by calendar year (UTC) for archive/meter_history_<year>.json. rows [{t, kwh}] -> { year: [[t/1000, kwh]] }. */
function smMeterByYear_(rows) {
  var out = {}; (rows || []).forEach(function (r) { if (r.kwh === null || r.kwh === undefined || !(Number(r.kwh) >= 0)) return; var y = new Date(r.t).getUTCFullYear(); (out[y] = out[y] || []).push([Math.round(r.t / 1000), Math.round(r.kwh * 1000) / 1000]); });
  Object.keys(out).forEach(function (y) { out[y].sort(function (a, b) { return a[0] - b[0]; }); });
  return out;
}

/**
 * Once: Dad's smart-meter import, half-hourly, from as far back as Octopus holds it up to the day the solar went in (29 Oct 2026).
 * Before the panels and battery, everything imported was the house's own use, so this is the house-use engine's long history
 * (seasons, cold spells, Christmas). Written to archive/meter_history_<year>.json. Read-only; retried at most every 6 hours until done.
 */
var SM_METER_END = '2026-10-29T00:00:00Z';
function smMeterHistoryIfDue_(nowMs) {
  if (!ghConfigured_() || !prop_('OCTOPUS_API_KEY') || !prop_('OCTOPUS_MPAN') || !prop_('OCTOPUS_METER_SERIAL')) return;
  var props = PropertiesService.getScriptProperties(), st = parseJson_(props.getProperty('SM_METER_HIST'), {});
  if (st.v !== 2) st = { v: 2 };   // 25 Dec 2026: fetched again, the first copy had half hours missing (octopusRange_)
  if (st.done || (st.tried && nowMs - st.tried < 6 * 3600e3)) return;
  st.tried = nowMs; props.setProperty('SM_METER_HIST', JSON.stringify(st));
  var end = Date.parse(SM_METER_END), rows = [], chunk = 240 * 86400e3;
  for (var k = 0; k < 7; k++) {                                   // up to about 4.6 years back; stops at the first empty stretch
    var to = end - k * chunk, from = to - chunk, part = octopusRange_(from, to);
    if (!part.length) break;
    rows = rows.concat(part);
  }
  var by = smMeterByYear_(rows), years = Object.keys(by);
  years.forEach(function (y) { ghWriteJson_('archive/meter_history_' + y + '.json', { source: 'Octopus smart meter, import kWh per half hour (time = start, Unix seconds); before the solar went in, so it is the house use', made: nowMs, rows: by[y] }, 'Meter history ' + y, true); });
  st.done = true; st.rows = rows.length; st.years = years; props.setProperty('SM_METER_HIST', JSON.stringify(st));
  log_('INFO', 'Smart-meter history saved for the house-use engine: ' + rows.length + ' half hours' + (years.length ? ' (' + years.join(', ') + ')' : ' (Octopus had none before 29 Oct 2026)') + '.');
}

/** Pure: GitHub's token-expiry header ("2027-03-01 00:00:00 UTC" or "... +0000") -> ms, or null. */
function smTokenExpiry_(h) {
  if (!h) return null;
  var t = Date.parse(String(h).trim().replace(' UTC', 'Z').replace(' +0000', 'Z').replace(' ', 'T'));
  return isNaN(t) ? null : t;
}

/**
 * Pure: what needs attention in the engine link. runs: GitHub Actions runs [{status, conclusion, created_at}] newest first;
 * exp: { engine, archive } token expiry (ms or null); feeds: { solar, house } made (ISO or null). Returns [{key, what}].
 */
function smHealthIssues_(nowMs, runs, exp, feeds) {
  var out = [], d = new Date(nowMs), h = d.getUTCHours(), dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  var done = (runs || []).filter(function (r) { return r.status === 'completed'; });
  var ok = done.filter(function (r) { return r.conclusion === 'success'; }).map(function (r) { return Date.parse(r.created_at); });
  var lastOk = ok.length ? Math.max.apply(null, ok) : 0;
  var recentFail = done.filter(function (r) { return r.conclusion !== 'success' && nowMs - Date.parse(r.created_at) < 6 * 3600e3; }).length;
  if (h >= 6 && h <= 22 && nowMs - lastOk > 2 * 3600e3) out.push({ key: 'runs', what: 'The solar engine has not finished a run successfully for ' + Math.round((nowMs - lastOk) / 3600e3) + ' hours.' });
  else if (recentFail >= 3) out.push({ key: 'fails', what: recentFail + ' engine runs failed in the last 6 hours.' });
  if (h >= 6 && !ok.some(function (t) { return t >= dayStart + 2.25 * 3600e3 && t < dayStart + 5 * 3600e3; })) out.push({ key: 'nightly', what: 'The engine\'s nightly learning run did not succeed last night.' });
  ['engine', 'archive'].forEach(function (k) {
    var t = exp && exp[k]; if (!t) return;
    var days = Math.floor((t - nowMs) / 86400e3);
    if (days < 14) out.push({ key: 'token_' + k, what: 'The GitHub token for the ' + (k === 'engine' ? 'solar engine (SOLAR_MODEL_TOKEN)' : 'app archive (GITHUB_TOKEN)') + (days < 0 ? ' has expired.' : ' expires in ' + days + ' day' + (days === 1 ? '' : 's') + '.') });
  });
  if (feeds && feeds.solar && nowMs - Date.parse(feeds.solar) > 3 * 3600e3 && h >= 6 && h <= 22) out.push({ key: 'feed', what: 'The solar engine\'s forecast is over 3 hours old, so Helm is using its fallback forecast.' });
  if (feeds && feeds.house && nowMs - Date.parse(feeds.house) > 36 * 3600e3) out.push({ key: 'house', what: 'The house-use engine\'s forecast is over 36 hours old.' });
  return out;
}

/** Pure: only the engine's own runs. One-off test jobs in the same repo aren't the engine (23 Dec 2026: three failed tests were reported as "3 engine runs failed"). */
function smEngineRuns_(runs) { return (runs || []).filter(function (x) { return !x.path || /ingest\.yml/.test(x.path); }); }

/** Hourly: checks the engine link and logs anything wrong once a day per problem; the morning email lists them at the top. */
function smHealthIfDue_(nowMs) {
  var props = PropertiesService.getScriptProperties();
  if (nowMs - Number(props.getProperty('SM_HEALTH_AT') || 0) < 3600e3) return;
  props.setProperty('SM_HEALTH_AT', String(nowMs));
  var runs = [], exp = {}, feeds = {};
  var r = smFetch_('get', '/actions/runs?per_page=100', null, false);   // 21 Dec 2026: was 30, and by evening the half-hourly runs had pushed last night's learning run off the list (a false warning)
  if (r.getResponseCode() === 200) runs = smEngineRuns_(JSON.parse(r.getContentText()).workflow_runs);
  var hd = r.getHeaders(), key = Object.keys(hd).filter(function (k) { return k.toLowerCase() === 'github-authentication-token-expiration'; })[0];
  exp.engine = key ? smTokenExpiry_(hd[key]) : null;
  try {
    if (ghConfigured_()) {
      var g = UrlFetchApp.fetch('https://api.github.com/repos/' + prop_('GITHUB_REPO'), { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + prop_('GITHUB_TOKEN'), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
      var gh = g.getHeaders(), gk = Object.keys(gh).filter(function (k) { return k.toLowerCase() === 'github-authentication-token-expiration'; })[0];
      exp.archive = gk ? smTokenExpiry_(gh[gk]) : null;
    }
  } catch (eg) { /* archive token checked next hour */ }
  try { var f = smFeed_(); feeds.solar = f && f.made; } catch (ef) { /* missing feed shows as stale runs */ }
  try { var hf = smHouseFeed_(); feeds.house = hf && hf.made; } catch (eh) { /* as above */ }
  var issues = smHealthIssues_(nowMs, runs, exp, feeds), today = new Date(nowMs).toISOString().slice(0, 10);
  var logged = parseJson_(props.getProperty('SM_HEALTH_LOGGED'), {});
  issues.forEach(function (x) { if (logged[x.key] !== today) { log_('WARN', 'Engine check: ' + x.what); logged[x.key] = today; } });
  props.setProperty('SM_HEALTH_LOGGED', JSON.stringify(logged));
  props.setProperty('SM_HEALTH', JSON.stringify({ at: nowMs, issues: issues, tokenExpiry: exp }));
}

function solarModelIfDue_(now) {
  try { smMeterHistoryIfDue_(now.getTime()); } catch (emh) { log_('WARN', 'meter history: ' + String(emh.message).slice(0, 160)); }
  if (!prop_('SOLAR_MODEL_TOKEN')) return;
  var props = PropertiesService.getScriptProperties(), ms = now.getTime();
  try { smHealthIfDue_(ms); } catch (ehc) { log_('WARN', 'engine check: ' + String(ehc.message).slice(0, 160)); }
  var st = parseJson_(props.getProperty('SM_STATE'), {}), job = smDue_(ms, st);
  if (job) {
    if (job.mode === 'forecast') { st.lastSlot = job.slot; props.setProperty('SM_STATE', JSON.stringify(st)); }   // one try per half-hour
    var res = smFetch_('post', '/actions/workflows/ingest.yml/dispatches', { ref: 'main', inputs: { mode: job.mode } });
    if (res.getResponseCode() !== 204) throw new Error('could not start the ' + job.mode + ' run: HTTP ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 100));
    if (job.mode === 'nightly') { st.nightlyDay = job.day; props.setProperty('SM_STATE', JSON.stringify(st)); }
  }
  var day = smEmailDue_(ms, props.getProperty('SM_EMAIL_DAY'));
  if (day) {
    var r = smFetch_('get', '/contents/forecast/daily_email.txt?ref=data', null, true);
    if (r.getResponseCode() !== 200) throw new Error('daily email: could not read the summary (HTTP ' + r.getResponseCode() + ')');
    var text = r.getContentText(), cut = text.indexOf('\n'), subject = cut > 0 ? text.slice(0, cut) : 'Solar forecast', body = cut > 0 ? text.slice(cut + 1) : text;
    var to = prop_('DIGEST_EMAIL') || prop_('ALERT_EMAIL') || Session.getEffectiveUser().getEmail();
    body += '\nFull forecast, half-hour by half-hour: Solar-Model repo on GitHub, data branch, forecast/latest.md\n';
    var hz = parseJson_(props.getProperty('SM_HEALTH'), {}), iss = (hz.issues || []);
    if (iss.length) { var cut2 = body.indexOf('\n\n'); body = (cut2 > 0 ? body.slice(0, cut2) : body) + '\n\nNEEDS ATTENTION\n' + iss.map(function (x) { return '- ' + x.what; }).join('\n') + (cut2 > 0 ? body.slice(cut2) : ''); }
    MailApp.sendEmail(smEmailMessage_(to, subject, body, smCharts_()));
    props.setProperty('SM_EMAIL_DAY', day);
  }
}


/** The engine's two charts (today, yesterday) as image blobs; any that cannot be read are left out. */
function smCharts_() {
  var out = {};
  ['today', 'yesterday'].forEach(function (k) {
    try {
      var r = smFetch_('get', '/contents/forecast/' + k + '.png?ref=data', null, true);
      if (r.getResponseCode() === 200) out[k] = r.getBlob().setName(k + '.png').setContentType('image/png');
    } catch (e) { /* the email still goes without that chart */ }
  });
  return out;
}

/** Pure: the email, with the charts shown in the message (HTML) and the plain text kept for mail apps that want it. */
function smEmailMessage_(to, subject, body, charts) {
  var esc = function (t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var parts = body.split('\n\n'), first = parts.shift(), html = '<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.45;color:#191919">';
  html += '<p style="white-space:pre-wrap">' + esc(first) + '</p>';
  if (charts.today) html += '<img src="cid:today" alt="Today: forecast, likely range and actual so far" style="width:100%;max-width:700px">';
  parts.forEach(function (p, i) {
    html += '<p style="white-space:pre-wrap">' + esc(p) + '</p>';
    if (i === 0 && charts.yesterday) html += '<img src="cid:yesterday" alt="Yesterday: forecast against actual" style="width:100%;max-width:700px">';
  });
  html += '</div>';
  var msg = { to: to, subject: subject, body: body, htmlBody: html };
  if (charts.today || charts.yesterday) msg.inlineImages = charts;
  return msg;
}


/** The engine's app feed (forecast/app_feed.json on its data branch), kept for 15 minutes. null if not set up or not readable. */
/** The house-use engine's published forecast (forecast/house_feed.json on the data branch): { made, method, days: { 'yyyy-MM-dd': [48 kW] } }.
 *  The house's own use, without the car and without the summerhouse heater (Helm adds its own heating plan). Cached 30 minutes. */
function smHouseFeed_() {
  if (!prop_('SOLAR_MODEL_TOKEN')) return null;
  var cache = CacheService.getScriptCache(), hit = cache.get('SM_HOUSE');
  if (hit) return JSON.parse(hit);
  var r = smFetch_('get', '/contents/forecast/house_feed.json?ref=data', null, true);
  if (r.getResponseCode() !== 200) return null;
  var text = r.getContentText();
  try { if (text.length < 95000) cache.put('SM_HOUSE', text, 1800); } catch (e) { /* read again next time */ }
  return JSON.parse(text);
}

/** Pure: the engine's house use (kW) for the half hour starting at ms; null if the feed is missing, older than maxAgeMs, or lacks that half hour. */
function smHouseAt_(feed, ms, nowMs, maxAgeMs) {
  if (!feed || !feed.days || !feed.made || nowMs - Date.parse(feed.made) > maxAgeMs) return null;
  var ds = localDate_(ms), arr = feed.days[ds]; if (!arr) return null;
  var v = arr[Math.round((ms - dayStartMs_(ds)) / SLOT_MS)];
  return v === null || v === undefined || isNaN(Number(v)) ? null : Number(v);
}

/** The engine's daily ranges kept by date: { date: { lo, hi } }. Read once per run. */
var PV_RANGES_MEM_ = undefined;
function pvRangesMap_() {
  if (PV_RANGES_MEM_ !== undefined) return PV_RANGES_MEM_;
  PV_RANGES_MEM_ = parseJson_(PropertiesService.getScriptProperties().getProperty('PV_RANGES'), null); return PV_RANGES_MEM_;
}
/** Pure: merge a feed's ranges into the store. A date is only taken while it is still to come (so a replay sees what was known before the day
 *  began) and anything over 40 days old is dropped. Returns the new store, or null if nothing changed. */
function pvRangesMerge_(store, ranges, todayStr) {
  var out = {}, changed = false, k, cut = null;
  for (k in (store || {})) out[k] = store[k];
  for (k in (ranges || {})) { var r = ranges[k]; if (k > todayStr && r && isFinite(r.lo) && isFinite(r.hi) && (!out[k] || out[k].lo !== r.lo || out[k].hi !== r.hi)) { out[k] = { lo: Number(r.lo), hi: Number(r.hi) }; changed = true; } }
  var keys = Object.keys(out).sort(); if (keys.length > 40) { keys.slice(0, keys.length - 40).forEach(function (x) { delete out[x]; }); changed = true; }
  return changed ? out : null;
}
/** Each plan run: keep the engine's latest ranges (one cached read of the feed). */
function pvRangesUpdate_(nowMs) {
  var f = null; try { f = smFeed_(); } catch (e) { f = null; } if (!f || !f.ranges) return;
  try { confUpdate_(f, nowMs); } catch (ecf) { /* optional: Confidence.gs */ }
  var P = PropertiesService.getScriptProperties(), m = pvRangesMerge_(parseJson_(P.getProperty('PV_RANGES'), {}), f.ranges, localDate_(nowMs));
  if (m) { P.setProperty('PV_RANGES', JSON.stringify(m)); PV_RANGES_MEM_ = m; }
}

function smFeed_() {
  if (!prop_('SOLAR_MODEL_TOKEN')) return null;
  var cache = CacheService.getScriptCache(), hit = cache.get('SM_FEED');
  if (hit) return JSON.parse(hit);
  var r = smFetch_('get', '/contents/forecast/app_feed.json?ref=data', null, true);
  if (r.getResponseCode() !== 200) return null;
  var text = r.getContentText();
  try { if (text.length < 95000) cache.put('SM_FEED', text, 900); } catch (e) { /* too big to cache: read again next time */ }
  return JSON.parse(text);
}

/** The engine's lines for the local day starting at startMs: { east:[48], west:[48], src }. */
function smEngineDay_(startMs) {
  var f = smFeed_(); if (!f || !f.days) return null;
  return f.days[Utilities.formatDate(new Date(startMs), CONFIG.tz, 'yyyy-MM-dd')] || null;
}

/** Pure: how old the engine's feed may be and still be planned on. The engine publishes every 30 minutes from 05:00 to 21:59 UTC and then not until
 *  its nightly run (about 02:30), so overnight its last evening forecast is still the newest there is: 3 hours by day, 6 hours from 21:00 to 05:00 UTC.
 *  Before 16 Dec 2026 the 3-hour limit made the plans at about 01:00-02:30, inside the cheap window, fall back to the older blend (audit). */
function smEngineMaxAgeMs_(nowMs) { var h = new Date(nowMs).getUTCHours(); return (h >= 21 || h < 5) ? 6 * 3600e3 : 3 * 3600e3; }

/** Pure: the engine's half-hour totals (East + West) as { slotStartMs: kW } for slots from fromMs, or null if the feed is older than maxAgeMs. */
function smEnginePlanPv_(feed, fromMs, nSlots, maxAgeMs, nowMs) {
  if (!feed || !feed.days || !feed.made) return null;
  if (nowMs - new Date(feed.made).getTime() > maxAgeMs) return null;
  var out = {}, n = 0;
  Object.keys(feed.days).forEach(function (d) {
    var day = feed.days[d], st = dayStartMs_(d);
    for (var i = 0; i < 48; i++) {
      var s = st + i * 1800e3, e = (day.east || [])[i], w = (day.west || [])[i];
      if (s < fromMs || s >= fromMs + nSlots * 1800e3 || e === null || e === undefined || w === null || w === undefined) continue;
      out[s] = Math.max(0, e + w); n++;
    }
  });
  return n ? out : null;
}
