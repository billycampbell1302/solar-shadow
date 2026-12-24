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
  'You are Helm\'s assistant inside a home-energy app for Billy\'s dad\'s house in Tiptree, Essex (UK). Answer the question from the JSON',
  'snapshot that follows: it holds the same figures the app\'s own screens show (Money/Results day by day, Helm page, Inverter against Helm,',
  'appliances and plugs, the car, the live reading, today\'s plans, forecasts, health and warnings). Work things out from it: add up,',
  'compare days, explain why a day cost more, read the plans. Facts about the system:',
  '- Solis S6-EH1P8K-L-PLUS 8 kW hybrid inverter, 16 kWh battery (IntelliHome, about 14.4 kWh usable above the 11-12% floor), run by Solis AI.',
  '  Its own limit is 60 A (house plus battery, about 13.8 kW); the house main fuse is 80 A. Logger S2-WL-ST; a small OpenWrt box (the',
  '  Campbell gateway) reads the inverter every minute over the house network (port 502), read only.',
  '- Helm is the app\'s own battery planner. It only plans alongside Solis AI (a dry run) and controls nothing; "With Helm" figures are what',
  '  the bill would have been had Helm been in charge, re-run minute by minute from the real readings. Battery wear is valued at about 3p per',
  '  kWh taken out of the battery and is always shown apart from money, never added to it.',
  '- Tariffs: his import deal (a cheap overnight rate and a dearer day rate; the exact rates and hours are in the snapshot where given. It was Octopus Go, 00:30 to 05:30, until any switch) and',
  '  Agile Outgoing export (price changes every half hour), 6 kW export limit. East and West roofs, 10.78 kWp (little solar in winter).',
  '- A zappi charger for Billy\'s Tesla is on Dad\'s meter but outside the inverter\'s sensor, so the inverter does not see the car; the app',
  '  splits the bill into the house share and the car. Octopus meter figures arrive a day or two late; until then the bill is an estimate.',
  '- The app switches only the summerhouse heater (and two summerhouse socket plugs); Tapo plugs measure the heater, the dishwasher and others.',
  'Rules: use the snapshot and these facts; if the snapshot does not hold the answer, say plainly what is missing. Never invent numbers.',
  'Dates are local (Europe/London); pence are p, pounds £. You cannot change anything, so do not offer to. Plain English, short (a phone',
  'screen or two), lead with the answer.'
].join('\n');

/** Pure: the last n rows of a sheet's values (first row = header) as objects, values trimmed to short strings. */
function askRows_(values, n) {
  if (!values || values.length < 2) return [];
  var head = values[0], rows = values.slice(Math.max(1, values.length - n));
  return rows.map(function (r) { var o = {}; head.forEach(function (h, i) { var v = r[i]; if (v instanceof Date) v = v.toISOString(); if (v !== '' && v !== null && v !== undefined) o[h] = typeof v === 'string' ? v.slice(0, 200) : v; }); return o; });
}

/** Pure: the request body for the Anthropic Messages API. */
function askBody_(model, question, snapshot) {
  return { model: model, max_tokens: 1500, system: ASK_SYSTEM,
    messages: [{ role: 'user', content: 'Snapshot of the app\'s data (JSON):\n' + snapshot + '\n\nQuestion: ' + String(question).slice(0, 1000) }] };
}

/** Pure: the request body for Google's Gemini API (generateContent). */
function askGeminiBody_(question, snapshot) {
  return { system_instruction: { parts: [{ text: ASK_SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text: 'Snapshot of the app\'s data (JSON):\n' + snapshot + '\n\nQuestion: ' + String(question).slice(0, 1000) }] }],
    generationConfig: { maxOutputTokens: 6000, temperature: 0.3 } };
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

/** Pure: o without the named keys (big chart data the answer does not need). */
function askDrop_(o, keys) { if (!o || typeof o !== 'object') return o; var r = {}; Object.keys(o).forEach(function (k) { if (keys.indexOf(k) < 0) r[k] = o[k]; }); return r; }

/**
 * What the app knows now, from the same functions the screens use (21 Dec 2026: one source; before this Ask Helm saw only a few raw sheet
 * rows, so it could not answer most questions). About 100-150 thousand characters.
 */
function askSnapshot_(nowMs, key) {
  var s = { now: new Date(nowMs).toISOString(), timezone: 'Europe/London' }, props = PropertiesService.getScriptProperties();
  var safe = function (k, f) { try { s[k] = f(); } catch (e) { s[k] = { error: String(e.message).slice(0, 120) }; } };
  var today = localDate_(nowMs), yday = localDate_(nowMs - 86400e3);
  safe('live_now', function () { return getLive(key); });
  safe('money_and_days', function () { var d = getDashboard(key, true);
    return { tariff: d.tariff, rateNowP: d.rateNowP, expNowP: d.expNowP, today: d.today, planNow: d.planNow, sell: d.sell, carToday: d.carToday, quality: d.quality,
      forecast: d.forecast, results_day_by_day: (d.log || []).slice(-21), scored_days_grid_money_only: (dashHist_(nowMs).daily || []).slice(-14) }; });
  safe('helm_page', function () { return askDrop_(getHelm(key), ['askReady']); });
  safe('inverter_against_helm_today', function () { return askDrop_(getInverterDay(key, today), ['cells']); });
  safe('inverter_against_helm_yesterday', function () { return askDrop_(getInverterDay(key, yday), ['cells']); });
  safe('appliances_and_plugs', function () { return getAppliances(key, 14); });
  safe('car', function () { return getCars(key); });
  safe('summerhouse_heater_plan', function () { return shPlanView_(nowMs); });
  safe('house_use_forecast', function () { var f = smHouseFeed_(); if (!f) return null; var d = {}; Object.keys(f.days || {}).forEach(function (k) { d[k] = Math.round(f.days[k].reduce(function (a, b) { return a + b; }, 0) * 5) / 10; }); return { made: f.made, method: f.method, kwh_by_day: d }; });
  safe('health', function () { return getHealth(key); });
  safe('recent_warnings', function () { return askSheetTail_('Log', 80).filter(function (r) { return /WARN|ERROR/.test(String(r.level || r[1] || JSON.stringify(r))); }).slice(-15); });
  var text = JSON.stringify(s);
  return text.length > 200000 ? text.slice(0, 200000) + '…(cut)' : text;
}

/** Owner only: ask a question about the app's data. Returns { answer, model, usedToday }. */
function askHelm(key, question) {
  requireOwner_();
  var q = String(question || '').trim(); if (!q) throw new Error('Type a question');
  var provider = askProvider_(); if (!provider) throw new Error('Ask Helm needs an AI key: Settings, Ask Helm');
  var props = PropertiesService.getScriptProperties(), nowMs = new Date().getTime(), today = localDate_(nowMs);
  var use = parseJson_(props.getProperty('ASK_USE'), { date: today, n: 0 }); if (use.date !== today) use = { date: today, n: 0 };
  var max = Number(prop_('ASK_DAILY_MAX', '30')) || 30; if (use.n >= max) throw new Error('Ask Helm has reached today\'s limit of ' + max + ' questions');
  var model, res, snap = askSnapshot_(nowMs, key);
  var gem = function (m) { try { return UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent', { method: 'post', muteHttpExceptions: true, contentType: 'application/json',
    headers: { 'x-goog-api-key': prop_('GEMINI_API_KEY') }, payload: JSON.stringify(askGeminiBody_(q, snap)) }); } catch (e) { return null; } };
  if (provider === 'gemini') {
    model = prop_('GEMINI_MODEL', ASK_GEMINI_MODEL_DEFAULT) || ASK_GEMINI_MODEL_DEFAULT;
    res = gem(model);
    // 21 Dec 2026: a chosen Gemini model that is busy (503), failing (500) or too slow falls back once to the standard one
    if ((!res || res.getResponseCode() >= 500) && model !== ASK_GEMINI_MODEL_DEFAULT) { model = ASK_GEMINI_MODEL_DEFAULT; res = gem(model); }
    if (!res) throw new Error('Ask Helm: the free Gemini service did not answer in time. Try again in a minute.');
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
