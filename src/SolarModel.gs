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

function solarModelIfDue_(now) {
  try { smMeterHistoryIfDue_(now.getTime()); } catch (emh) { log_('WARN', 'meter history: ' + String(emh.message).slice(0, 160)); }
  if (!prop_('SOLAR_MODEL_TOKEN')) return;
  var props = PropertiesService.getScriptProperties(), ms = now.getTime();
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
