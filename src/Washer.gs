/**
 * Washer.gs - Dad's Candy washing machine, read from Candy's simply-Fi cloud (the simply-Fi app's own service). READ-ONLY.
 *
 * Login: the simply-Fi app's email and password from Setup (CANDY_EMAIL, CANDY_PASSWORD), used the way the app does (Salesforce web login
 * on account.candy-home.com) to get a long-lived refresh token, kept privately in CANDY_REFRESH. Each reading swaps it for a short-lived
 * bearer and GETs the machine's status from simply-fi.herokuapp.com. Protocol from the MIT project github.com/zonya/candy-simplyfi.
 * The lock below allows only the login pages and two GETs (the appliance list, one appliance's status): nothing that starts, stops or
 * changes the machine can be sent.
 */
var CANDY_AUTH = 'https://account.candy-home.com/CandyApp', CANDY_ROOT = 'https://account.candy-home.com', CANDY_API = 'https://simply-fi.herokuapp.com';
var CANDY_CLIENT = '3MVG9QDx8IX8nP5T2Ha8ofvlmjKuido4mcuSVCv4GwStG0Lf84ccYQylvDYy9d_ZLtnyAPzJt4khJoNYn_QVB';
var CANDY_REDIRECT = 'candy://mobilesdk/detect/oauth/done';
var CANDY_LOGIN_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
var CANDY_APP_UA = 'SalesforceMobileSDK/10.2.0 android mobile/13 (Pixel) simply-Fi/3.7.1(211) Native';
var CANDY_STATE = { 1: 'Idle', 2: 'Running', 3: 'Paused', 4: 'Choosing a delayed start', 5: 'Delayed start set', 6: 'Error', 7: 'Finished', 8: 'Finished' };
var CANDY_PHASE = { 0: 'Stopped', 1: 'Pre-wash', 2: 'Wash', 3: 'Rinse', 4: 'Last rinse', 5: 'End', 6: 'Drying', 7: 'Error', 8: 'Steam', 9: 'Spin (Good Night)', 10: 'Spin' };

/** Pure: the only API reads allowed. */
function candyPathOk_(p) { return /^\/api\/v1\/appliances(\.json\?with_hidden_programs=1|\/[A-Za-z0-9_-]+\.json\?with_programs=0)$/.test(String(p || '')); }
function candyLoginHostOk_(u) { return /^https:\/\/account\.candy-home\.com\//.test(String(u || '')); }

function candyCookies_(jar, res) {
  var h = res.getAllHeaders(), sc = h['Set-Cookie'] || h['set-cookie'];
  (Array.isArray(sc) ? sc : sc ? [sc] : []).forEach(function (c) { var kv = String(c).split(';')[0], i = kv.indexOf('='); if (i > 0) jar[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); });
}
function candyCookieHeader_(jar) { return Object.keys(jar).map(function (k) { return k + '=' + jar[k]; }).join('; '); }
function candyRefreshIn_(s) { var m = String(s || '').match(/candy:\/\/[^\s"'<>]*refresh_token=([^&\s"'<>]+)/); return m ? decodeURIComponent(m[1]) : null; }
function candyJsRedirect_(s) { var m = String(s || '').match(/window\.location\.replace\(['"]([^'"]+)['"]/) || String(s || '').match(/window\.location\.href\s*=\s*['"]([^'"]+)['"]/); return m ? m[1].replace(/&amp;/g, '&') : null; }

/** One login-site request, following redirects by hand so cookies carry over. Stops at the candy:// callback. */
function candyWeb_(jar, url, post) {
  var u = url, payload = post || null;
  for (var i = 0; i < 10; i++) {
    if (!candyLoginHostOk_(u)) throw new Error('Washer lock: only Candy\'s login site may be called');
    var o = { method: payload ? 'post' : 'get', followRedirects: false, muteHttpExceptions: true, headers: { 'User-Agent': CANDY_LOGIN_UA, 'Accept-Language': 'en-us', Cookie: candyCookieHeader_(jar) } };
    if (payload) { o.payload = payload; o.contentType = 'application/x-www-form-urlencoded'; }
    var res = UrlFetchApp.fetch(u, o), code = res.getResponseCode(), h = res.getAllHeaders(), loc = h.Location || h.location;
    candyCookies_(jar, res);
    if (code >= 300 && code < 400 && loc) {
      if (/^candy:\/\//.test(loc)) return { text: '', loc: loc };
      u = /^https?:\/\//.test(loc) ? loc : (loc.charAt(0) === '/' ? CANDY_ROOT + loc : u.replace(/[^\/]*$/, '') + loc); payload = null; continue;
    }
    return { text: res.getContentText(), loc: null, code: code };
  }
  throw new Error('Candy login went round in circles');
}

/** Signs in with the simply-Fi email and password and keeps the long-lived refresh token. */
function candyLogin_() {
  var email = prop_('CANDY_EMAIL'), pw = prop_('CANDY_PASSWORD');
  if (!email || !pw) throw new Error('Save the simply-Fi app email and password in Setup first');
  var jar = {};
  var authorize = CANDY_AUTH + '/services/oauth2/authorize/expid_mobileCandy?display=touch&response_type=hybrid_token&client_id=' + CANDY_CLIENT +
    '&scope=api%20id%20openid%20refresh_token%20web&redirect_uri=' + CANDY_REDIRECT + '&device_id=solarshadow';
  var r0 = UrlFetchApp.fetch(authorize, { followRedirects: false, muteHttpExceptions: true, headers: { 'User-Agent': CANDY_LOGIN_UA } }); candyCookies_(jar, r0);
  var h0 = r0.getAllHeaders(), loc0 = String(h0.Location || h0.location || ''), sm = loc0.match(/[?&]source=([^&]+)/);
  if (!sm) throw new Error('Candy login did not start (HTTP ' + r0.getResponseCode() + ')');
  var startURL = '/CandyApp/setup/secur/RemoteAccessAuthorizationPage.apexp?source=' + sm[1] + '&display=touch';
  var page = candyWeb_(jar, CANDY_AUTH + '/login?display=touch&ec=302&startURL=' + encodeURIComponent(startURL)), form = {}, re = /<input\b([^>]*)>/g, m;
  while ((m = re.exec(page.text))) { var n = m[1].match(/name="([^"]*)"/), v = m[1].match(/value="([^"]*)"/); if (n) form[n[1]] = v ? v[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"') : ''; }
  form.un = email; form.username = email; form.pw = pw; form.startURL = startURL; form.hasRememberUn = 'true'; form.rememberUn = 'on';
  if (!form.lt) form.lt = 'standard'; if (!form.display) form.display = 'touch';
  var body = Object.keys(form).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(form[k]); }).join('&');
  var r = candyWeb_(jar, CANDY_AUTH + '/login', body), tok = candyRefreshIn_(r.loc) || candyRefreshIn_(r.text);
  for (var i = 0; !tok && i < 8; i++) {
    var nx = candyJsRedirect_(r.text);
    if (!nx) throw new Error(/check your username|oauth_error|password/i.test(r.text) ? 'Candy says the simply-Fi email or password is wrong' : 'Candy login did not reach the token step');
    if (/^candy:\/\//.test(nx)) { tok = candyRefreshIn_(nx); break; }
    if (nx.charAt(0) === '/') nx = CANDY_ROOT + nx;
    r = candyWeb_(jar, nx); tok = candyRefreshIn_(r.loc) || candyRefreshIn_(r.text);
  }
  if (!tok) throw new Error('Candy login gave no token');
  PropertiesService.getScriptProperties().setProperty('CANDY_REFRESH', tok);
  return tok;
}

/** A short-lived bearer, from the kept refresh token (signing in again only if that stops working). Cached for 45 minutes. */
function candyBearer_(fresh) {
  var cache = CacheService.getScriptCache(), b = fresh ? null : cache.get('CANDY_BEARER');
  if (b) return b;
  var props = PropertiesService.getScriptProperties(), rt = props.getProperty('CANDY_REFRESH');
  for (var attempt = 0; attempt < 2; attempt++) {
    if (!rt) rt = candyLogin_();
    var res = UrlFetchApp.fetch(CANDY_AUTH + '/services/oauth2/token', { method: 'post', muteHttpExceptions: true, contentType: 'application/x-www-form-urlencoded',
      headers: { 'User-Agent': CANDY_APP_UA, Cookie: 'CookieConsentPolicy=0:1; LSKey-c$CookieConsentPolicy=0:1' },
      payload: 'grant_type=hybrid_refresh&client_id=' + encodeURIComponent(CANDY_CLIENT) + '&refresh_token=' + encodeURIComponent(rt) + '&format=json' });
    var j = parseJson_(res.getContentText(), {}); b = j.id_token || j.access_token;
    if (b) { cache.put('CANDY_BEARER', b, 45 * 60); return b; }
    props.deleteProperty('CANDY_REFRESH'); rt = null;   // expired or revoked: sign in again once
  }
  throw new Error('Candy would not give a sign-in token');
}

/** One read from the simply-Fi service. GET only, allowed paths only. */
function candyGet_(path) {
  if (!candyPathOk_(path)) throw new Error('Washer lock: ' + path + ' is not a read');
  for (var attempt = 0; attempt < 2; attempt++) {
    var res = UrlFetchApp.fetch(CANDY_API + path, { method: 'get', muteHttpExceptions: true, headers: { 'Salesforce-Auth': '1', 'Device-Language': 'en', 'Device-Model': 'Pixel', 'Device-Os': 'Android 13',
      'App-Version-Name': '3.7.1', 'App-Version-Code': '211', 'Player-Id': '00000000-0000-0000-0000-000000000000', 'User-Agent': CANDY_APP_UA, Authorization: 'Bearer ' + candyBearer_(attempt > 0) } });
    if (res.getResponseCode() === 401 && attempt === 0) continue;
    if (res.getResponseCode() !== 200) throw new Error('simply-Fi HTTP ' + res.getResponseCode());
    return parseJson_(res.getContentText(), null);
  }
  throw new Error('simply-Fi refused the sign-in');
}

/** Pure: the washer's status in plain fields. */
function candySummary_(a) {
  var p = (a && (a.current_status_parameters || a.currentStatusParameters)) || {};
  function n(k) { var v = p[k]; return v === undefined || v === null || v === '' || isNaN(Number(v)) ? null : Number(v); }
  var md = n('MachMd'), ph = n('PrPh'), sp = n('SpinSp');
  return { state: md === null ? null : (CANDY_STATE[md] || 'Code ' + md), running: md === 2 || md === 3, phase: ph === null ? null : (CANDY_PHASE[ph] || null), remainingMin: n('RemTime'),
    tempC: n('Temp'), spin: sp === null ? null : (sp < 100 ? sp * 100 : sp), program: n('Pr') !== null ? n('Pr') : n('PrNm'), wifi: p.WiFiStatus === undefined ? null : String(p.WiFiStatus) === '1',
    delayed: md === 5, updated: (a && (a.updated_at || a.last_update)) || null };
}

/** The washer's id (found once and kept). */
function candyApplianceId_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('CANDY_APPLIANCE');
  if (id) return id;
  var L = candyGet_('/api/v1/appliances.json?with_hidden_programs=1'); L = Array.isArray(L) ? L : ((L && L.appliances) || []);
  L = L.map(function (x) { return x && x.appliance ? x.appliance : x; });
  var a = L.filter(function (x) { return /wash/i.test(String((x && (x.appliance_type || x.type || x.name)) || '')); })[0] || L[0];
  if (!a) throw new Error('Signed in, but there is no appliance on this simply-Fi account');
  id = String(a.id || a.appliance_id || '').replace(/[^A-Za-z0-9_-]/g, '');
  props.setProperty('CANDY_APPLIANCE', id);
  return id;
}

function candyRead_() { var a = candyGet_('/api/v1/appliances/' + candyApplianceId_() + '.json?with_programs=0'); return candySummary_(a && a.appliance ? a.appliance : a); }

/** Without the login: checks Candy's sign-in and the simply-Fi service answer Google's servers, so only the email and password are missing. */
function candyProbe_() {
  var out = [], ok = 0;
  var authorize = CANDY_AUTH + '/services/oauth2/authorize/expid_mobileCandy?display=touch&response_type=hybrid_token&client_id=' + CANDY_CLIENT +
    '&scope=api%20id%20openid%20refresh_token%20web&redirect_uri=' + CANDY_REDIRECT + '&device_id=solarshadow', jar = {}, sm = null;
  try { var r0 = UrlFetchApp.fetch(authorize, { followRedirects: false, muteHttpExceptions: true, headers: { 'User-Agent': CANDY_LOGIN_UA } }); candyCookies_(jar, r0); var h0 = r0.getAllHeaders(); sm = String(h0.Location || h0.location || '').match(/[?&]source=([^&]+)/);
    out.push((sm ? '✓' : '✗') + ' Candy sign-in starts (HTTP ' + r0.getResponseCode() + ')'); if (sm) ok++; } catch (e) { out.push('✗ Candy sign-in: ' + String(e.message).slice(0, 80)); }
  if (sm) { try { var su = '/CandyApp/setup/secur/RemoteAccessAuthorizationPage.apexp?source=' + sm[1] + '&display=touch', pg = candyWeb_(jar, CANDY_AUTH + '/login?display=touch&ec=302&startURL=' + encodeURIComponent(su)), has = /name="un"/.test(pg.text) && /name="pw"/.test(pg.text);
    out.push((has ? '✓' : '✗') + ' Login form found with email and password boxes'); if (has) ok++; } catch (e2) { out.push('✗ Login form: ' + String(e2.message).slice(0, 80)); } }
  try { var r2 = UrlFetchApp.fetch(CANDY_API + '/api/v1/appliances.json?with_hidden_programs=1', { method: 'get', muteHttpExceptions: true, headers: { 'Salesforce-Auth': '1', 'User-Agent': CANDY_APP_UA } }), c2 = r2.getResponseCode();
    out.push((c2 === 401 ? '✓' : '✗') + ' simply-Fi service is up (HTTP ' + c2 + (c2 === 401 ? ', asks for a sign-in as expected' : '') + ')'); if (c2 === 401) ok++; } catch (e3) { out.push('✗ simply-Fi service: ' + String(e3.message).slice(0, 80)); }
  return { ok: ok === 3, text: out.join('\n') };
}

/** Setup button: sign in, find the washer and read it (or, with no login saved yet, check everything else is ready). */
function washerTest() {
  if (!prop_('CANDY_EMAIL') || !prop_('CANDY_PASSWORD')) { var pr = candyProbe_(); return 'No simply-Fi login saved yet, so this checked everything else:\n' + pr.text + '\n' + (pr.ok ? 'Ready: add the simply-Fi email and password in Settings (Washing machine) and press this again.' : 'Something above failed; send a screenshot.'); }
  var props = PropertiesService.getScriptProperties();
  props.deleteProperty('CANDY_APPLIANCE'); CacheService.getScriptCache().remove('CANDY_BEARER');
  var w = candyRead_(), out = ['Signed in to simply-Fi and found the washing machine.'];
  out.push('State: ' + (w.state || 'not reported') + (w.phase ? ', ' + w.phase : '') + (w.remainingMin ? ', ' + w.remainingMin + ' min left' : '') + '.');
  if (w.tempC !== null || w.spin !== null) out.push('Programme: ' + (w.tempC !== null ? w.tempC + '°C' : '') + (w.spin !== null ? ', ' + w.spin + ' rpm' : '') + '.');
  if (w.wifi !== null) out.push('Machine on Wi-Fi: ' + (w.wifi ? 'yes' : 'no') + '.');
  if (w.updated) out.push('Candy last heard from it: ' + w.updated + '.');
  out.push('It is now read with each 10-minute reading. Read only: the app can\'t start or stop it.');
  props.setProperty('CANDY_OK', '1'); props.deleteProperty('CANDY_FAIL_AT');
  washerSave_(w, new Date().getTime(), true);
  return out.join('\n');
}

function washerSave_(w, nowMs, force) {
  var props = PropertiesService.getScriptProperties(), last = parseJson_(props.getProperty('CANDY_LAST'), {}), key = [w.state, w.phase, w.remainingMin].join('|');
  if (!force && !w.running && key === last.k && nowMs - (last.t || 0) < 3600e3) return;   // idle and unchanged: one row an hour is enough
  var sh = sheet_('Washer'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'state', 'phase', 'remaining_min', 'temp_c', 'spin_rpm', 'program', 'wifi']);
  sh.appendRow([new Date(nowMs), w.state || '', w.phase || '', w.remainingMin === null ? '' : w.remainingMin, w.tempC === null ? '' : w.tempC, w.spin === null ? '' : w.spin, w.program === null ? '' : w.program, w.wifi === null ? '' : (w.wifi ? 1 : 0)]);
  props.setProperty('CANDY_LAST', JSON.stringify({ k: key, t: nowMs, w: w }));
}

/** Every reading, once the test has worked. Never throws; backs off 30 minutes after a failure. */
function washerCaptureSafe_() {
  try {
    var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
    if (props.getProperty('CANDY_OK') !== '1' || !prop_('CANDY_EMAIL')) return;
    if (now - Number(props.getProperty('CANDY_FAIL_AT') || 0) < 30 * 60e3) return;
    washerSave_(candyRead_(), now, false);
  } catch (e) { PropertiesService.getScriptProperties().setProperty('CANDY_FAIL_AT', String(new Date().getTime())); log_('WARN', 'Washer: ' + String(e.message).slice(0, 140)); }
}

/** For the app: the latest washer status (from the last saved reading). */
function washerLatest_() { var l = parseJson_(PropertiesService.getScriptProperties().getProperty('CANDY_LAST'), null); return l && l.w ? { t: l.t, w: l.w } : null; }
