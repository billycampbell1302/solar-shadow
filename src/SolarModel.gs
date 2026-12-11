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

function solarModelIfDue_(now) {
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
