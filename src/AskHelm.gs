/**
 * AskHelm.gs - "Ask Helm": questions about the app's own data, answered by Claude through the Anthropic API.
 *
 * ADVICE ONLY. It reads a compact snapshot of what the app already knows (recent days' scores, Helm's live plan, the forecasts, the
 * battery, the heater plan, the car, recent warnings) and sends it with the question. It cannot change anything: no setting, no
 * device, no inverter command. Owner only (it costs money per question), at most ASK_DAILY_MAX questions a day (default 30).
 * Settings: ANTHROPIC_API_KEY (secret, from console.anthropic.com; billed separately from a Claude subscription), ASK_MODEL
 * (default claude-sonnet-5-5).
 */
var ASK_MODEL_DEFAULT = 'claude-sonnet-5-5';
var ASK_SYSTEM = [
  'You are Helm\'s assistant inside a home-energy app for a house in Tiptree, Essex (UK). Answer the owner\'s question from the JSON',
  'snapshot of the app\'s own data that follows. Facts about the system: Solis S6 8 kW hybrid inverter with a 16 kWh battery (about',
  '16.2 kWh across the gauge, 14.4 kWh usable above the 11% reserve) run by Solis AI; Helm is the app\'s own planner, which only plans alongside and does not control the battery. It',
  'does switch the summerhouse heater. Octopus Go import (cheap 00:30-05:30) and Agile Outgoing export, 6 kW export limit; East and',
  'West roofs, 10.78 kWp; a zappi car charger outside the inverter\'s meter. Rules: use only the snapshot and these facts; if the',
  'snapshot does not hold the answer, say so plainly and say what data would answer it. Never invent numbers. You cannot change',
  'anything in the house or the app, so do not offer to. Plain English, British units and pence/pounds, short: a phone screen or two.',
  'Lead with the answer.'
].join(' ');

/** Pure: the last n rows of a sheet's values (first row = header) as objects, values trimmed to short strings. */
function askRows_(values, n) {
  if (!values || values.length < 2) return [];
  var head = values[0], rows = values.slice(Math.max(1, values.length - n));
  return rows.map(function (r) { var o = {}; head.forEach(function (h, i) { var v = r[i]; if (v instanceof Date) v = v.toISOString(); if (v !== '' && v !== null && v !== undefined) o[h] = typeof v === 'string' ? v.slice(0, 200) : v; }); return o; });
}

/** Pure: the request body for the Anthropic Messages API. */
function askBody_(model, question, snapshot) {
  return { model: model, max_tokens: 900, system: ASK_SYSTEM,
    messages: [{ role: 'user', content: 'Snapshot of the app\'s data (JSON):\n' + snapshot + '\n\nQuestion: ' + String(question).slice(0, 1000) }] };
}

/** Pure: the request body for Google's Gemini API (generateContent). */
function askGeminiBody_(question, snapshot) {
  return { system_instruction: { parts: [{ text: ASK_SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text: 'Snapshot of the app\'s data (JSON):\n' + snapshot + '\n\nQuestion: ' + String(question).slice(0, 1000) }] }],
    generationConfig: { maxOutputTokens: 1200, temperature: 0.3 } };
}

/** Pure: the answer text from a Gemini reply. */
function askGeminiText_(j) {
  var c = j && j.candidates && j.candidates[0], parts = (c && c.content && c.content.parts) || [];
  return parts.filter(function (x) { return typeof x.text === 'string' && !x.thought; }).map(function (x) { return x.text; }).join('\n').trim();
}

/**
 * Which AI answers Ask Helm: ASK_PROVIDER (gemini or anthropic) if that key is saved, otherwise whichever key is saved,
 * Gemini first (free tier). Null when no key is saved, and then the app hides Ask Helm.
 */
function askProvider_(get) {
  get = get || function (k) { return prop_(k); };
  var g = !!get('GEMINI_API_KEY'), a = !!get('ANTHROPIC_API_KEY'), want = String(get('ASK_PROVIDER') || '').toLowerCase();
  if (want === 'anthropic' && a) return 'anthropic';
  if (want === 'gemini' && g) return 'gemini';
  return g ? 'gemini' : a ? 'anthropic' : null;
}
var ASK_GEMINI_MODEL_DEFAULT = 'gemini-flash-latest';

/** Pure: the answer text from an Anthropic Messages API reply. */
function askText_(j) {
  return ((j && j.content) || []).filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join('\n').trim();
}

function askSheetTail_(name, n) {
  try { var sh = sheet_(name), last = sh.getLastRow(), cols = sh.getLastColumn(); if (last < 2) return [];
    var head = sh.getRange(1, 1, 1, cols).getValues(), body = sh.getRange(Math.max(2, last - n + 1), 1, Math.min(n, last - 1), cols).getValues();
    return askRows_(head.concat(body), n); } catch (e) { return [{ error: String(e.message).slice(0, 100) }]; }
}

/** What the app knows now, compact (about 20-40 thousand characters at most). */
function askSnapshot_(nowMs) {
  var s = { now: new Date(nowMs).toISOString(), timezone: 'Europe/London' }, props = PropertiesService.getScriptProperties();
  var safe = function (k, f) { try { s[k] = f(); } catch (e) { s[k] = { error: String(e.message).slice(0, 120) }; } };
  safe('recent_days_scores', function () { return askSheetTail_('Daily', 14); });
  safe('latest_readings', function () { return askSheetTail_('Readings', 6); });
  safe('helm_live_plan', function () { return askSheetTail_('Plans', 48); });
  safe('summerhouse_heater_plan', function () { return shPlanView_(nowMs); });
  safe('car_plan', function () { return carPlan_(nowMs); });
  safe('solar_engine_feed', function () { var f = smFeed_(); if (!f) return null; var d = {}; Object.keys(f.days || {}).forEach(function (k) { var v = f.days[k]; d[k] = { east_kwh: v.east ? Math.round(v.east.reduce(function (a, b) { return a + (b || 0); }, 0) * 5) / 10 : null, west_kwh: v.west ? Math.round(v.west.reduce(function (a, b) { return a + (b || 0); }, 0) * 5) / 10 : null }; }); return { made: f.made, days: d }; });
  safe('house_use_engine_feed', function () { var f = smHouseFeed_(); if (!f) return null; var d = {}; Object.keys(f.days || {}).forEach(function (k) { d[k] = Math.round(f.days[k].reduce(function (a, b) { return a + b; }, 0) * 5) / 10; }); return { made: f.made, method: f.method, kwh_by_day: d }; });
  safe('engine_health', function () { return parseJson_(props.getProperty('SM_HEALTH'), null); });
  safe('recent_warnings', function () { return askSheetTail_('Log', 60).filter(function (r) { return /WARN|ERROR/.test(String(r.level || r[1] || JSON.stringify(r))); }).slice(-15); });
  var text = JSON.stringify(s);
  return text.length > 60000 ? text.slice(0, 60000) + '…(cut)' : text;
}

/** Owner only: ask a question about the app's data. Returns { answer, model, usedToday }. */
function askHelm(key, question) {
  requireOwner_();
  var q = String(question || '').trim(); if (!q) throw new Error('Type a question');
  var provider = askProvider_(); if (!provider) throw new Error('Ask Helm needs an AI key: Settings, Ask Helm');
  var props = PropertiesService.getScriptProperties(), nowMs = new Date().getTime(), today = localDate_(nowMs);
  var use = parseJson_(props.getProperty('ASK_USE'), { date: today, n: 0 }); if (use.date !== today) use = { date: today, n: 0 };
  var max = Number(prop_('ASK_DAILY_MAX', '30')) || 30; if (use.n >= max) throw new Error('Ask Helm has reached today\'s limit of ' + max + ' questions');
  var model, res, snap = askSnapshot_(nowMs);
  if (provider === 'gemini') {
    model = prop_('GEMINI_MODEL', ASK_GEMINI_MODEL_DEFAULT) || ASK_GEMINI_MODEL_DEFAULT;
    res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', { method: 'post', muteHttpExceptions: true, contentType: 'application/json',
      headers: { 'x-goog-api-key': prop_('GEMINI_API_KEY') }, payload: JSON.stringify(askGeminiBody_(q, snap)) });
  } else {
    model = prop_('ASK_MODEL', ASK_MODEL_DEFAULT) || ASK_MODEL_DEFAULT;
    res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', { method: 'post', muteHttpExceptions: true, contentType: 'application/json',
      headers: { 'x-api-key': prop_('ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01' }, payload: JSON.stringify(askBody_(model, q, snap)) });
  }
  use.n++; props.setProperty('ASK_USE', JSON.stringify(use));
  var code = res.getResponseCode(), j = parseJson_(res.getContentText(), {});
  if (code === 429) throw new Error('The ' + (provider === 'gemini' ? 'free Gemini' : 'Anthropic') + ' limit has been reached for now. Try again in a minute' + (provider === 'gemini' ? ' (or tomorrow if the daily free allowance is used up)' : '') + '.');
  if (code !== 200) throw new Error('Ask Helm could not get an answer (HTTP ' + code + (j && j.error && j.error.message ? ': ' + String(j.error.message).slice(0, 120) : '') + ')');
  var text = provider === 'gemini' ? askGeminiText_(j) : askText_(j);
  return { answer: text || '(no answer)', model: model, provider: provider, usedToday: use.n, max: max };
}
