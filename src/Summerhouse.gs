/**
 * Summerhouse.gs - READ-ONLY monitor for Dad's summerhouse heater (Smart Life, signed in with the account's User Code).
 * Every inverter read (10 min) it also notes the room temperature and whether the heater is heating, plus the outside temperature,
 * then learns two things from the history: how fast the room cools for a given inside/outside gap, and how fast the heater warms it.
 * It switches nothing itself. The ONE exception is ShPlan.gs: when SH_CONTROL is on, it sets this heater's target temperature (5-25 C) to follow the heating plan.
 * Otherwise only GET requests are made (home list, device list, the ONE configured heater), apart from the "ask the heater to report" nudge (automatic before each reading unless TUYA_AUTO_REFRESH is off, or by the Setup button), which can only re-send the heater's own current target unchanged.
 * Needs Setup: the Smart Life User Code, a one-off QR sign-in (two buttons) and the heater's device ID.
 */
var SH_RELIABLE_FROM = Date.UTC(2026, 10, 25, 19, 0); // earlier rows without a power reading treated 'on' as 'heating'
var SH_HEAD = ['time', 'temp_c', 'heating', 'power_w', 'outside_c', 'switch_on', 'wind_ms', 'sun_wm2', 'cloud_pct', 'wind_dir', 'rain_mm', 'humidity_pct'];
var TUYA_PATHS = [/^\/v1\.0\/m\/life\/users\/homes$/, /^\/v1\.0\/m\/life\/ha\/home\/devices$/, /^\/v1\.0\/m\/life\/ha\/devices\/detail$/, /^\/v1\.1\/m\/life\/[A-Za-z0-9]+\/specifications$/, /^\/v1\.1\/m\/thing\/[A-Za-z0-9]+\/commands$/, /^\/v1\.0\/m\/token\/[A-Za-z0-9]+$/, /^\/v1\.0\/m\/life\/ha\/[A-Za-z0-9]+\/shadow\/properties$/, /^\/v1\.0\/m\/scene\/ha\/home\/scenes$/, /^\/v1\.0\/m\/scene\/ha\/trigger$/];

function summerhouseConfigured_() { return !!(prop_('TUYA_USER_CODE') && prop_('TUYA_DEVICE_ID') && PropertiesService.getScriptProperties().getProperty('TUYA_SESSION')); }

/** One heater reading from the Smart Life cloud. */
function heaterNow_() { return summerhouseMap_(tuyaStatus_(), summerhouseOverrides_()); }

// ---- AES-128-GCM in plain JavaScript (Apps Script has none). Checked against Python's cryptography library in the tests. ----
var AES_SBOX_ = null;
function aesInit_() {
  if (AES_SBOX_) return;
  var sb = [], p = 1, q = 1, i;
  function rot(x, n) { return ((x << n) | (x >> (8 - n))) & 255; }
  do {
    p = (p ^ ((p << 1) & 255) ^ (p & 128 ? 27 : 0)) & 255;
    q ^= (q << 1) & 255; q ^= (q << 2) & 255; q ^= (q << 4) & 255; if (q & 128) q ^= 9;
    sb[p] = (q ^ rot(q, 1) ^ rot(q, 2) ^ rot(q, 3) ^ rot(q, 4) ^ 99) & 255;
  } while (p !== 1);
  sb[0] = 99; AES_SBOX_ = sb;
}
function aesKeys_(key) {
  aesInit_();
  var w = [], i, t, rc = 1;
  for (i = 0; i < 16; i++) w[i] = key[i];
  for (i = 16; i < 176; i += 4) {
    t = [w[i - 4], w[i - 3], w[i - 2], w[i - 1]];
    if (i % 16 === 0) { t = [AES_SBOX_[t[1]] ^ rc, AES_SBOX_[t[2]], AES_SBOX_[t[3]], AES_SBOX_[t[0]]]; rc = ((rc << 1) ^ (rc & 128 ? 27 : 0)) & 255; }
    for (var j = 0; j < 4; j++) w[i + j] = w[i - 16 + j] ^ t[j];
  }
  return w;
}
function aesBlock_(w, inp) {
  var s = inp.slice(), r, i, t;
  function xt(x) { return ((x << 1) ^ (x & 128 ? 27 : 0)) & 255; }
  for (i = 0; i < 16; i++) s[i] ^= w[i];
  for (r = 1; r <= 10; r++) {
    for (i = 0; i < 16; i++) s[i] = AES_SBOX_[s[i]];
    t = s.slice(); // shift rows (column-major state)
    for (i = 0; i < 16; i++) s[i] = t[(i + 4 * (i % 4)) % 16];
    if (r < 10) {
      for (var c = 0; c < 16; c += 4) {
        var a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3], x = a0 ^ a1 ^ a2 ^ a3;
        s[c] = a0 ^ x ^ xt(a0 ^ a1); s[c + 1] = a1 ^ x ^ xt(a1 ^ a2); s[c + 2] = a2 ^ x ^ xt(a2 ^ a3); s[c + 3] = a3 ^ x ^ xt(a3 ^ a0);
      }
    }
    for (i = 0; i < 16; i++) s[i] ^= w[16 * r + i];
  }
  return s;
}
function gcmMul_(x, h) {
  var z = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], v = h.slice(), i, j, lsb;
  for (i = 0; i < 128; i++) {
    if (x[i >> 3] & (128 >> (i & 7))) for (j = 0; j < 16; j++) z[j] ^= v[j];
    lsb = v[15] & 1;
    for (j = 15; j > 0; j--) v[j] = ((v[j] >> 1) | ((v[j - 1] & 1) << 7)) & 255;
    v[0] >>= 1; if (lsb) v[0] ^= 225;
  }
  return z;
}
function gcmTag_(w, h, nonce, ct) {
  var y = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], i, j, blk;
  for (i = 0; i < ct.length; i += 16) { blk = y.slice(); for (j = 0; j < 16 && i + j < ct.length; j++) blk[j] ^= ct[i + j]; y = gcmMul_(blk, h); }
  var bits = ct.length * 8;
  blk = y.slice(); blk[12] ^= (bits >>> 24) & 255; blk[13] ^= (bits >>> 16) & 255; blk[14] ^= (bits >>> 8) & 255; blk[15] ^= bits & 255; y = gcmMul_(blk, h);
  var ek = aesBlock_(w, nonce.concat([0, 0, 0, 1])), tag = [];
  for (i = 0; i < 16; i++) tag[i] = y[i] ^ ek[i];
  return tag;
}
function gcmCtr_(w, nonce, data) {
  var out = [], ctr = 2, i, j, ks;
  for (i = 0; i < data.length; i += 16) {
    ks = aesBlock_(w, nonce.concat([(ctr >>> 24) & 255, (ctr >>> 16) & 255, (ctr >>> 8) & 255, ctr & 255])); ctr++;
    for (j = 0; j < 16 && i + j < data.length; j++) out.push(data[i + j] ^ ks[j]);
  }
  return out;
}
/** key, nonce (12) and data are arrays of byte numbers. Returns ciphertext + 16-byte tag. */
function aesGcmEncrypt_(key, nonce, data) {
  var w = aesKeys_(key), h = aesBlock_(w, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ct = gcmCtr_(w, nonce, data);
  return ct.concat(gcmTag_(w, h, nonce, ct));
}
function aesGcmDecrypt_(key, nonce, data) {
  if (data.length < 16) throw new Error('Smart Life reply was too short to decrypt');
  var w = aesKeys_(key), h = aesBlock_(w, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ct = data.slice(0, data.length - 16), tag = data.slice(data.length - 16), t2 = gcmTag_(w, h, nonce, ct), bad = 0;
  for (var i = 0; i < 16; i++) bad |= tag[i] ^ t2[i];
  if (bad) throw new Error('Smart Life reply could not be decrypted (login out of date? sign in again in Settings)');
  return gcmCtr_(w, nonce, ct);
}
function bytesOf_(str) { return Utilities.newBlob(str).getBytes().map(function (b) { return b & 255; }); }
function bytesToStr_(arr) { return Utilities.newBlob(arr.map(function (b) { return b > 127 ? b - 256 : b; })).getDataAsString('UTF-8'); }
function b64Bytes_(str) { return Utilities.base64Decode(str).map(function (b) { return b & 255; }); }
function b64Of_(arr) { return Utilities.base64Encode(arr.map(function (b) { return b > 127 ? b - 256 : b; })); }
function hexLower_(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += ((bytes[i] & 255) + 256).toString(16).slice(1); return s; }

/** Pure: the per-request key and signature Smart Life's app protocol uses (same as the tuya_sharing library). */
function tuyaSecret_(rid, refreshToken) {
  var hashKey = hexLower_(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, rid + refreshToken));
  return { hashKey: hashKey, secret: hexLower_(Utilities.computeHmacSha256Signature(hashKey, rid)).slice(0, 16) };
}
function tuyaSign_(hashKey, headers, queryEnc, bodyEnc) {
  var order = ['X-appKey', 'X-requestId', 'X-sid', 'X-time', 'X-token'], parts = [];
  order.forEach(function (k) { var v = headers[k] || ''; if (v !== '') parts.push(k + '=' + v); });
  return hexLower_(Utilities.computeHmacSha256Signature(parts.join('||') + (queryEnc || '') + (bodyEnc || ''), hashKey));
}
function tuyaEncrypt_(text, secret, nonceStr) {
  var nonce = nonceStr || (function () { var a = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678', n = ''; for (var i = 0; i < 12; i++) n += a.charAt(Math.floor(Math.random() * a.length)); return n; })();
  return b64Of_(bytesOf_(nonce).concat(aesGcmEncrypt_(bytesOf_(secret), bytesOf_(nonce), bytesOf_(text))));
}
function tuyaDecrypt_(b64, secret) { var raw = b64Bytes_(b64); return bytesToStr_(aesGcmDecrypt_(bytesOf_(secret), raw.slice(0, 12), raw.slice(12))); }

var TUYA_LOGIN_HOST = 'https://apigw.iotbing.com', TUYA_CLIENT_ID = 'HA_3y9q4ak7g4ephrvke';

/** Plain (unencrypted) sign-in calls. Only these two ever use anything but GET, and neither touches a device. */
function tuyaLoginFetch_(method, path) {
  var res = UrlFetchApp.fetch(TUYA_LOGIN_HOST + path, { method: method, muteHttpExceptions: true });
  var j; try { j = JSON.parse(res.getContentText()); } catch (e) { throw new Error('Smart Life HTTP ' + res.getResponseCode() + ' (not understood)'); }
  return j;
}
/** Step 1 of signing in: ask Smart Life for a QR code to scan with the app. The page draws it. */
function tuyaLoginStart() {
  var code = prop_('TUYA_USER_CODE');
  if (!code) throw new Error('Save your Smart Life User Code first (Smart Life app: Me, Settings, Account and Security, User Code)');
  var j = tuyaLoginFetch_('post', '/v1.0/m/life/home-assistant/qrcode/tokens?clientid=' + TUYA_CLIENT_ID + '&usercode=' + encodeURIComponent(code) + '&schema=haauthorize');
  if (!j.success || !j.result || !j.result.qrcode) throw new Error('Smart Life refused that User Code: ' + (j.msg || 'no reason given'));
  PropertiesService.getScriptProperties().setProperty('TUYA_PENDING', JSON.stringify({ token: j.result.qrcode, code: code, at: new Date().getTime() }));
  return 'Scan this QR code in the Smart Life app (Me, then the scan icon at the top right) and approve it. Then press "Finish Smart Life sign-in".\ntuyaSmart--qrLogin?token=' + j.result.qrcode;
}
/** Step 2: after the scan, collect the login and keep it. */
function tuyaLoginFinish() {
  var props = PropertiesService.getScriptProperties(), p = parseJson_(props.getProperty('TUYA_PENDING'), null);
  if (!p) throw new Error('Press "Start Smart Life sign-in" first');
  if (p.code !== prop_('TUYA_USER_CODE')) throw new Error('The User Code changed. Press "Start Smart Life sign-in" again');
  var j = tuyaLoginFetch_('get', '/v1.0/m/life/home-assistant/qrcode/tokens/' + encodeURIComponent(p.token) + '?clientid=' + TUYA_CLIENT_ID + '&usercode=' + encodeURIComponent(p.code));
  if (!j.success || !j.result) return 'Not scanned yet (' + (j.msg || 'waiting') + '). Scan the QR code in the Smart Life app, approve, then press this again. If it has been a few minutes, press "Start Smart Life sign-in" for a new one.';
  var r = j.result;
  if (!r.refresh_token || !r.endpoint) throw new Error('Smart Life gave an unexpected reply');
  props.setProperty('TUYA_SESSION', JSON.stringify({ code: p.code, endpoint: String(r.endpoint).replace(/\/+$/, ''), access: r.access_token, refresh: r.refresh_token, exp: Number(j.t || new Date().getTime()) + Number(r.expire_time || 0) * 1000 }));
  props.deleteProperty('TUYA_PENDING');
  return 'Signed in to Smart Life. Now press "Show my Smart Life devices", copy the heater\'s ID into Setup, then "Test Smart Life heater".';
}

function tuyaSession_() {
  var s = parseJson_(PropertiesService.getScriptProperties().getProperty('TUYA_SESSION'), null);
  if (!s || !s.refresh || !s.endpoint || s.code !== prop_('TUYA_USER_CODE')) throw new Error('Not signed in to Smart Life. In Setup: save the User Code, press "Start Smart Life sign-in", scan the QR code, then press "Finish Smart Life sign-in".');
  return s;
}

/** One signed, encrypted GET. Only the lock-listed paths are ever sent, and device details only for the configured heater. */
function tuyaCall_(path, params, sess, body) {
  if (!TUYA_PATHS.some(function (re) { return re.test(path); })) throw new Error('READ-ONLY lock: ' + path + ' is not allowed');
  if (/\/commands$/.test(path)) {
    var cm = path.match(/^\/v1\.1\/m\/thing\/([A-Za-z0-9]+)\/commands$/), cs = body && body.commands;
    var v0 = cs && cs[0] && typeof cs[0].value === 'number' ? (Math.abs(cs[0].value) > 60 ? cs[0].value / 10 : cs[0].value) : NaN;
    var md = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_HEATER_MODES'), null);
    var modeOk = !!(md && cs && cs.length === 1 && cs[0].code === md.code && !/^(switch|switch_1|child_lock)$/.test(md.code) && md.code !== 'temp_set' &&
      (cs[0].value === md.comfort || cs[0].value === md.frost) && /comfort|anti|frost|manual|hot/i.test(String(cs[0].value)));
    var ms0 = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_MODE_SEEN'), null);   // the mode as found in the heater's full settings: Comfort only
    var comfortOk = !!(ms0 && ms0.code && ms0.comfort !== undefined && ms0.comfort !== null && cs && cs.length === 1 && cs[0].code === ms0.code && cs[0].value === ms0.comfort &&
      !/^(switch|switch_1|child_lock|temp_set)$/.test(ms0.code) && /comfort|manual|hot/i.test(String(ms0.comfort)) && !/eco|frost/i.test(String(ms0.comfort)));
    var swOk = !!(cs && cs.length === 1 && cs[0].value === true && (cs[0].code === (prop_('TUYA_SWITCH_CODE') || '') || /^(switch|switch_1|power_switch)$/.test(cs[0].code)));   // switching ON only, never off
    if (!cm || cm[1] !== prop_('TUYA_DEVICE_ID') || !cs || cs.length !== 1 || params || !(modeOk || comfortOk || swOk || (cs[0].code === 'temp_set' && v0 >= 5 && v0 <= 25))) throw new Error('READ-ONLY lock: the only changes allowed are the summerhouse heater\'s target temperature (5 to 25°C) and switching it between Comfort and Anti-frost');
  } else if (/\/scene\/ha\/trigger$/.test(path)) {
    // run one Smart Life Tap-to-Run scene: only the one Billy made to put the heater in Comfort, checked by shComfortScene_ (heater only, nothing switched off)
    var sc0 = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_SCENE'), null);
    if (!sc0 || !sc0.ok || !body || Object.keys(body).length !== 2 || String(body.sceneId) !== String(sc0.sceneId) || String(body.homeId) !== String(sc0.homeId) || params) throw new Error('READ-ONLY lock: the only scene the app may run is the checked heater Comfort scene');
  } else if (body) throw new Error('READ-ONLY lock: this path takes no body');
  if (/\/devices\/detail$/.test(path) && (!params || params.devIds !== prop_('TUYA_DEVICE_ID'))) throw new Error('READ-ONLY lock: only the configured heater may be read');
  var shm = path.match(/^\/v1\.0\/m\/life\/ha\/([A-Za-z0-9]+)\/shadow\/properties$/);
  if (shm && (shm[1] !== prop_('TUYA_DEVICE_ID') || body)) throw new Error('READ-ONLY lock: only the configured heater\'s settings may be read');
  var sm = path.match(/^\/v1\.1\/m\/life\/([A-Za-z0-9]+)\/specifications$/);
  if (sm && sm[1] !== prop_('TUYA_DEVICE_ID')) throw new Error('READ-ONLY lock: only the configured heater may be read');
  var s = sess || tuyaSession_();
  var rid = Utilities.getUuid(), ks = tuyaSecret_(rid, s.refresh), headers = { 'X-appKey': TUYA_CLIENT_ID, 'X-requestId': rid, 'X-time': String(new Date().getTime()) };
  if (s.access) headers['X-token'] = s.access;
  var enc = '', url = s.endpoint + path;
  if (params && Object.keys(params).length) { enc = tuyaEncrypt_(JSON.stringify(params), ks.secret); url += '?encdata=' + encodeURIComponent(enc); }
  var benc = '', opts = { method: 'get', muteHttpExceptions: true, headers: headers };
  if (body) { benc = tuyaEncrypt_(JSON.stringify(body), ks.secret); opts.method = 'post'; opts.contentType = 'application/json'; opts.payload = JSON.stringify({ encdata: benc }); }
  headers['X-sign'] = tuyaSign_(ks.hashKey, headers, enc, benc);
  var res = UrlFetchApp.fetch(url, opts);
  var j; try { j = JSON.parse(res.getContentText()); } catch (e) { throw new Error('Smart Life HTTP ' + res.getResponseCode() + ' (not understood)'); }
  if (j.success !== true) throw new Error('Smart Life said: ' + (j.msg || 'error') + ' (code ' + j.code + ')' + (/1010|1011|2017|token/i.test(j.code + ' ' + j.msg) ? '. The login has expired: sign in again in Settings (Start, then Finish Smart Life sign-in).' : ''));
  if (!j.result) return { result: j.result, t: j.t };
  var txt = tuyaDecrypt_(j.result, ks.secret);
  try { return { result: JSON.parse(txt), t: j.t }; } catch (e) { return { result: txt, t: j.t }; }
}

/** Gets a fresh access token when the current one is nearly out of date. The refresh token changes each time, so it is saved straight away. */
function tuyaFresh_() {
  var s = tuyaSession_();
  if (s.exp - 120000 > new Date().getTime()) return s;
  var r = tuyaCall_('/v1.0/m/token/' + s.refresh, null, s);
  if (!r || !r.result || !r.result.accessToken) throw new Error('Smart Life would not renew the login. Sign in again in Settings (Start, then Finish Smart Life sign-in).');
  var n = { code: s.code, endpoint: s.endpoint, access: r.result.accessToken, refresh: r.result.refreshToken, exp: Number(r.t) + Number(r.result.expireTime) * 1000 };
  PropertiesService.getScriptProperties().setProperty('TUYA_SESSION', JSON.stringify(n));
  return n;
}
function tuyaGet_(path, params) { return tuyaCall_(path, params, tuyaFresh_()).result; }


function tuyaDetail_() {
  var r = tuyaGet_('/v1.0/m/life/ha/devices/detail', { devIds: prop_('TUYA_DEVICE_ID') }), d = (r || [])[0];
  if (!d) throw new Error('Smart Life does not show a device with that ID on this account. Use "Show my Smart Life devices" and copy the ID again.');
  if (d.online === false) throw new Error('The heater is offline in Smart Life');
  return d;
}
function tuyaStatus_() { return tuyaDetail_().status || []; }

/**
 * Asks the heater to report by re-sending its own current target temperature, unchanged (a no-op for the heater).
 * The lock allows exactly one command: temp_set, to the configured heater, and the value is read from the heater a moment before.
 */
function summerhouseRefresh() {
  if (!summerhouseConfigured_()) throw new Error('Sign in to Smart Life and save the heater device ID in Settings first');
  var before = summerhouseMap_(tuyaDetail_().status || [], summerhouseOverrides_());
  var cur = summerhouseResend_();
  Utilities.sleep(6000);
  var after = summerhouseMap_(tuyaDetail_().status || [], summerhouseOverrides_());
  return 'Re-sent the heater\'s current target (' + cur + '°C, unchanged). Room temperature reading before: ' + (before.temp === null ? '?' : before.temp) + '°C, after: ' + (after.temp === null ? '?' : after.temp) + '°C.' + (before.temp !== null && after.temp !== null && before.temp === after.temp ? ' It did not change, which can simply mean the room has not moved a degree.' : '');
}

/** Re-sends the heater's OWN current target temperature, unchanged (read just before, so it can never alter the setting). Returns the value. */
function summerhouseResend_() {
  var cur = null;
  (tuyaDetail_().status || []).forEach(function (x) { if (x.code === 'temp_set') cur = Number(x.value); });
  if (cur === null || isNaN(cur)) throw new Error('The heater does not report a target temperature, so there is nothing safe to re-send');
  // When the heating plan is running, the wake-up carries the plan's temperature for now (ShPlan.gs); otherwise the heater's own target, unchanged.
  var want = null; try { want = shPlanTargetNow_(); } catch (e) { want = null; }   // null in an Anti-frost block: re-send its own value, unchanged
  var v = want === null ? cur : Math.round(want * (Math.abs(cur) > 60 ? 10 : 1));
  tuyaCall_('/v1.1/m/thing/' + prop_('TUYA_DEVICE_ID') + '/commands', null, tuyaFresh_(), { commands: [{ code: 'temp_set', value: v }] });
  return v;
}

/**
 * Automatic version, run just before each saved reading: the heater only refreshes its room temperature in the cloud when it is
 * "woken", and re-sending its own target does that. On unless TUYA_AUTO_REFRESH is "off". After a failure it waits 30 minutes
 * before trying again so a problem can never turn into a stream of requests. Never throws. Returns true if it sent something.
 */
function summerhouseAutoNudge_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  if (String(prop_('TUYA_AUTO_REFRESH') || '').toLowerCase() === 'off') return false;
  if (now - Number(props.getProperty('TUYA_NUDGE_FAIL_AT') || 0) < 30 * 60e3) return false;
  try { var v = summerhouseResend_(); props.setProperty('TUYA_NUDGE_AT', String(now)); props.deleteProperty('TUYA_NUDGE_FAIL_AT'); return v !== null; }
  catch (e) { props.setProperty('TUYA_NUDGE_FAIL_AT', String(now)); log_('WARN', 'Heater refresh: ' + e.message + ' (will try again in 30 minutes)'); return false; }
}

/** Read-only: what the heater says it can report and be told to do. Nothing is sent to it. */
function summerhouseCapabilities() {
  if (!summerhouseConfigured_()) throw new Error('Sign in to Smart Life and save the heater device ID in Settings first');
  var d = tuyaDetail_(), sp = tuyaGet_('/v1.1/m/life/' + prop_('TUYA_DEVICE_ID') + '/specifications', null) || {};
  function line(x) { return x.code + ' (' + x.type + (x.values ? ' ' + String(x.values).slice(0, 90) : '') + ')'; }
  return 'Heater: ' + (d.name || '?') + ', ' + (d.product_name || d.category || '?') + '. Online.\n' +
    'It reports: ' + ((sp.status || []).map(line).join('; ') || 'nothing listed') + '.\n' +
    'It can be told: ' + ((sp.functions || []).map(line).join('; ') || 'nothing listed') + '.\n' +
    'Values now: ' + (d.status || []).map(function (x) { return x.code + '=' + x.value; }).join(', ') + '.' + shModeLines_();
}

/** For the Settings button: the heater's full settings (shadow properties) and what the app makes of its mode. Reads only. */
function shModeLines_() {
  var out = '\nFull settings: ';
  try {
    var m = shModeRead_(new Date().getTime(), true), sh = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_SHADOW'), {});
    if (sh.error) return out + 'Smart Life would not show them (' + sh.error + ').';
    out += (sh.props || []).map(function (x) { return x[0] + '=' + x[2]; }).join(', ') || 'none listed';
    var rk = Object.keys(sh.ranges || {}); if (rk.length) out += '.\nAllowed values: ' + rk.map(function (k) { return k + ': ' + sh.ranges[k].join('/'); }).join('; ');
    out += '.\nMode: ' + (m ? m.code + ' is ' + m.cur + (m.comfort ? '; Comfort is called "' + m.comfort + '", so the app can switch Anti-frost to it' : '; the app does not know what Comfort is called yet (it learns it the first time it sees the heater in Comfort)') : 'not found among the settings, so the app cannot see or change it') + '.';
    if (String(PropertiesService.getScriptProperties().getProperty('SH_MODE_WRITE') || '') === 'no') out += ' Smart Life has refused a mode change before, so the app emails instead.';
  } catch (e) { out += 'could not read (' + String(e.message).slice(0, 120) + ').'; }
  return out;
}

/** Pure: turn the heater's list of {code, value} into temperature, heating state and power. Codes and scaling can be overridden in Settings. */
function summerhouseMap_(list, overrides) {
  var o = overrides || {}, m = {}, seen = [];
  (list || []).forEach(function (x) { m[x.code] = x.value; seen.push(x.code + '=' + x.value); });
  function pick(code, names) { if (code && m[code] !== undefined) return code; for (var i = 0; i < names.length; i++) if (m[names[i]] !== undefined) return names[i]; return null; }
  var tc = pick(o.tempCode, ['temp_current', 'va_temperature', 'temp_indoor', 'current_temp', 'temperature', 'temp_value']);
  var pc = pick(o.powerCode, ['cur_power', 'power_w', 'power']);
  var sc = pick(o.switchCode, ['switch', 'switch_1', 'power_switch', 'Power']);
  var temp = tc === null ? null : Number(m[tc]);
  if (temp !== null) { if (Number(o.tempDiv) > 0) temp = temp / Number(o.tempDiv); else if (Math.abs(temp) > 60) temp = temp / 10; }
  var power = pc === null ? null : Number(m[pc]) / (Number(o.powerDiv) > 0 ? Number(o.powerDiv) : 1);
  var on = sc === null ? null : (m[sc] === true || m[sc] === 'on' || m[sc] === 1 || m[sc] === 'true');
  // "On" only means powered: the heater is always on. Heating is real draw when reported, else judged from the mode:
  // Comfort heats while the room is below the set temperature, Antifrost only at 7 C or below, Eco is unknown, so null.
  var mc = pick(o.modeCode, ['mode', 'work_mode', 'preset', 'preset_mode', 'eco_mode']), stc = pick(o.setCode, ['temp_set', 'set_temp', 'target_temp', 'temp_target']);
  var mode = mc === null ? null : String(m[mc]).toLowerCase();
  var setT = stc === null ? null : Number(m[stc]); if (setT !== null && !isNaN(setT) && Math.abs(setT) > 60) setT = setT / 10;
  var heating = null;
  if (on === false) heating = false;
  else if (power !== null && !isNaN(power)) heating = power > 50;
  else if (mode !== null && temp !== null && !isNaN(temp)) {
    if (/comfort|manual|hot|heat|on/.test(mode) && !/eco|anti|frost/.test(mode)) heating = setT !== null && !isNaN(setT) ? temp < setT : null;
    else if (/anti|frost/.test(mode)) heating = temp <= 7;
    else heating = null;
  }
  // With only the room temperature, the set temperature (always 20 C here) and the switch, the heater's state cannot be read: it is worked out
  // afterwards from how the room temperature moves compared with what the weather alone would do (see shInferHeat_).
  return { temp: temp === null || isNaN(temp) ? null : temp, powerW: power === null || isNaN(power) ? null : power, on: on, heating: heating === null ? null : !!heating, codes: { temp: tc, power: pc, sw: sc }, seen: seen };
}

function summerhouseOverrides_() {
  return { tempCode: prop_('TUYA_TEMP_CODE'), tempDiv: prop_('TUYA_TEMP_DIVISOR'), powerCode: prop_('TUYA_POWER_CODE'), powerDiv: prop_('TUYA_POWER_DIVISOR'), switchCode: prop_('TUYA_SWITCH_CODE'), modeCode: prop_('TUYA_MODE_CODE'), setCode: prop_('TUYA_SET_CODE') };
}

/**
 * Outside weather at a moment, from the Open-Meteo copy we already hold: temperature (C), wind (m/s), sun on a flat surface (W/m2, mean of that hour)
 * and cloud cover (%). Temperature, wind and cloud are blended between the hour marks; the sun value is Open-Meteo's mean of the hour just gone.
 * Returns null fields for anything we do not hold.
 */
function weatherAt_(ms, cache) {
  var c = cache === undefined ? weatherCache_() : cache;
  var out = { temp: null, wind: null, sun: null, cloud: null, dir: null, rain: null, hum: null };
  if (!c || !c.temps) return out;
  var h = Math.floor(ms / 3600e3) * 3600e3, f = (ms - h) / 3600e3, a = c.temps[h], b = c.temps[h + 3600e3];
  if (a !== undefined) out.temp = b !== undefined ? Number(a) + (Number(b) - Number(a)) * f : Number(a); else if (b !== undefined) out.temp = Number(b);
  var wa = c.wx ? c.wx[h] : null, wb = c.wx ? c.wx[h + 3600e3] : null;
  function has(x, i) { return x && x[i] !== null && x[i] !== undefined; }
  function mix(i) { if (!has(wa, i)) return has(wb, i) ? Number(wb[i]) : null; if (!has(wb, i)) return Number(wa[i]); return Number(wa[i]) + (Number(wb[i]) - Number(wa[i])) * f; }
  out.wind = mix(0); out.cloud = mix(2); out.hum = mix(5);
  out.dir = f < 0.5 ? (has(wa, 3) ? Number(wa[3]) : (has(wb, 3) ? Number(wb[3]) : null)) : (has(wb, 3) ? Number(wb[3]) : (has(wa, 3) ? Number(wa[3]) : null));   // a compass bearing cannot be averaged: take the nearer hour
  out.sun = has(wb, 1) ? Number(wb[1]) : null;      // Open-Meteo gives the mean of the hour just gone
  out.rain = has(wb, 4) ? Number(wb[4]) : null;
  return out;
}
/** The weather copy we hold: Open-Meteo's when we have it, otherwise the MET Norway one below. */
function weatherCache_() {
  var props = PropertiesService.getScriptProperties(), c = parseJson_(props.getProperty('OM_CACHE'), null);
  return c && c.temps ? c : parseJson_(props.getProperty('WX_CACHE'), null);
}

/**
 * Backup weather (free, no key) from MET Norway when Open-Meteo is refusing us: temperature, wind, cloud, humidity and rain for the next 3 days.
 * Kept in its own copy so it never touches the solar forecast. Tried at most every 3 hours (every 30 minutes after a failure).
 */
function metWeather_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), c = parseJson_(props.getProperty('WX_CACHE'), null);
  if (c && now - c.time < 3 * 3600e3) return c;
  var failAt = Number(props.getProperty('WX_FAIL_AT') || 0);
  if (failAt && now - failAt < 30 * 60e3) throw new Error('paused after a refusal, retrying soon');
  var url = 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' + (Math.round(CONFIG.lat * 10000) / 10000) + '&lon=' + (Math.round(CONFIG.lon * 10000) / 10000);
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { 'User-Agent': 'solar-shadow-run/1.0 personal read-only home monitor' } });
  if (res.getResponseCode() !== 200) { props.setProperty('WX_FAIL_AT', String(now)); throw new Error('MET Norway HTTP ' + res.getResponseCode()); }
  var ts = JSON.parse(res.getContentText()).properties.timeseries.slice(0, 74), temps = {}, wx = {};
  ts.forEach(function (e) {
    var t = Date.parse(e.time), d = e.data && e.data.instant && e.data.instant.details; if (!d || t % 3600e3 !== 0 || d.air_temperature === undefined) return;
    temps[t] = d.air_temperature; wx[t] = [d.wind_speed === undefined ? null : d.wind_speed, null, d.cloud_area_fraction === undefined ? null : d.cloud_area_fraction, d.wind_from_direction === undefined ? null : d.wind_from_direction, null, d.relative_humidity === undefined ? null : d.relative_humidity];
  });
  ts.forEach(function (e) {   // rain over the hour that ENDS at a mark = the previous entry's next hour
    var n = e.data && e.data.next_1_hours, t = Date.parse(e.time) + 3600e3;
    if (n && n.details && n.details.precipitation_amount !== undefined && wx[t]) wx[t][4] = n.details.precipitation_amount;
  });
  var out = { time: now, temps: temps, wx: wx, src: 'MET Norway' };
  props.setProperty('WX_CACHE', JSON.stringify(out)); props.deleteProperty('WX_FAIL_AT');
  return out;
}

function outsideTempNow_() { return weatherAt_(new Date().getTime()).temp; }

/** Owner-only helper: lists the devices on the linked Smart Life account (names and IDs) so the heater can be picked. Reads only. */
function tuyaListDevices() {
  tuyaSession_();
  var homes = tuyaGet_('/v1.0/m/life/users/homes') || [], out = [];
  homes.forEach(function (h) { (tuyaGet_('/v1.0/m/life/ha/home/devices', { homeId: String(h.ownerId) }) || []).forEach(function (d) { out.push(d); }); });
  if (!out.length) return 'No devices found on this Smart Life account.';
  return out.length + ' device' + (out.length === 1 ? '' : 's') + ' found. Copy the ID of the heater into "Heater device ID" (the others are never read): ' +
    out.map(function (d) { return (d.name || 'unnamed') + (d.category ? ' [' + d.category + ']' : '') + (d.online === false ? ' (offline)' : '') + ' = ' + d.id; }).join('; ');
}

function summerhouseTest() {
  if (!summerhouseConfigured_()) throw new Error('Sign in to Smart Life and save the heater device ID in Settings first');
  var d = tuyaDetail_(), mp = summerhouseMap_(d.status || [], summerhouseOverrides_()), st = mp.seen;
  return 'The heater reports ' + st.length + ' values. Room temperature: ' + (mp.temp === null ? 'NOT FOUND (set the temperature code in Settings)' : mp.temp.toFixed(1) + '°C') +
    '. Switch: ' + (mp.on === null ? 'not found' : mp.on ? 'on' : 'off') + '. Power: ' + (mp.powerW === null ? 'not reported (heating is worked out afterwards from how the room temperature moves compared with the weather)' : Math.round(mp.powerW) + ' W') +
    '. Everything it sends: ' + mp.seen.join(', ');
}

function summerhouseSample_() {
  if (!summerhouseConfigured_()) return 'not set up';
  // wake the heater so the room temperature is current. The reading nudges it at its start (summerhouseNudgeEarly_), so by now the wait is
  // usually over; only the rest of the 6 seconds is slept (Google counts sleeping as running time).
  var nz = Number(PropertiesService.getScriptProperties().getProperty('SH_NUDGED_AT') || 0), since = new Date().getTime() - nz;
  if (nz && since < 90e3) { if (since < 6000) Utilities.sleep(6000 - since); }
  else if (summerhouseAutoNudge_()) Utilities.sleep(6000);
  PropertiesService.getScriptProperties().setProperty('SH_SAMPLE_AT', String(new Date().getTime()));
  var mp = heaterNow_();
  if (mp.temp === null) throw new Error('No room temperature found in what the heater sends: ' + mp.seen.join(', ').slice(0, 160));
  if (weatherAt_(new Date().getTime()).temp === null) { try { metWeather_(); } catch (e) { log_('WARN', 'Backup weather: ' + e.message); } }
  var wx = weatherAt_(new Date().getTime()), out = wx.temp, sh = sheet_('Summerhouse');
  function r1(v) { return v === null ? '' : Math.round(v * 10) / 10; }
  if (sh.getLastRow() === 0) sh.appendRow(SH_HEAD);
  try { PropertiesService.getScriptProperties().setProperty('SH_SEEN', JSON.stringify({ t: new Date().getTime(), seen: (mp.seen || []).slice(0, 30) })); } catch (es) { /* optional */ }
  try { PropertiesService.getScriptProperties().setProperty('SH_LAST_HEAT', JSON.stringify({ heating: mp.heating === true || mp.powerW > 200 })); } catch (eh) { /* optional */ }
  sh.appendRow([new Date(), Math.round(mp.temp * 10) / 10, mp.heating === null ? '' : (mp.heating ? 1 : 0), mp.powerW === null ? '' : Math.round(mp.powerW), out === null ? '' : Math.round(out * 10) / 10, mp.on === null ? '' : (mp.on ? 1 : 0), r1(wx.wind), wx.sun === null ? '' : Math.round(wx.sun), wx.cloud === null ? '' : Math.round(wx.cloud), wx.dir === null ? '' : Math.round(wx.dir), r1(wx.rain), wx.hum === null ? '' : Math.round(wx.hum)]);
  return 'saved ' + mp.temp.toFixed(1) + '°C';
}

/** Called after every inverter read. Never allowed to break the read. */
/**
 * Is a heater reading due? Every 10 minutes while the plan heats (night soak, morning, afternoon, a day in), while the heater was last seen
 * heating, or within 30 minutes of the plan changing block; otherwise every 20 minutes (evenings, days off, frost protection). Pure part: shSampleDue_.
 */
function shSampleDue_(sinceMin, heatingBlock, lastHeating, nearChange) { return sinceMin >= 19 || (sinceMin >= 9 && (heatingBlock || lastHeating || nearChange)); }
function shSampleDueNow_() {
  try {
    var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), since = (now - Number(p.getProperty('SH_SAMPLE_AT') || 0)) / 60e3;
    if (since >= 19) return true; if (since < 9) return false;
    var d = new Date(now), h = hourOf_(d), plan = shPlanFor_(localDate_(now), now), b = plan.blocks[shBlockAt_(plan, h)];
    var near = plan.blocks.some(function (x) { return Math.abs(x.from - h) < 0.5 || Math.abs(x.to - h) < 0.5; });
    var last = parseJson_(p.getProperty('SH_LAST_HEAT'), null);
    return shSampleDue_(since, b && b.kind !== 'off' && !b.frost, !!(last && last.heating), near);
  } catch (e) { return true; }
}
/** At the start of a reading: if a heater reading is due, wake the heater now so it has answered by the time the reading gets to it. */
function summerhouseNudgeEarly_() {
  if (!summerhouseConfigured_() || !shSampleDueNow_()) return;
  if (summerhouseAutoNudge_()) PropertiesService.getScriptProperties().setProperty('SH_NUDGED_AT', String(new Date().getTime()));
}

function summerhouseSampleSafe_() {
  if (!summerhouseConfigured_()) return;
  if (shSampleDueNow_()) { try { jobRun_('summerhouse', summerhouseSample_); } catch (e) { log_('WARN', 'Summerhouse: ' + e.message); } }
  try { var ls0 = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_SHADOW'), null), n0 = new Date().getTime(); if (!ls0 || n0 - (ls0.t || 0) > 3600e3) shModeRead_(n0, true); } catch (esh) { /* the full settings are optional */ }
  try { shControlTick_(); } catch (e2) { log_('WARN', 'Summerhouse plan: ' + String(e2.message).slice(0, 140)); }
  try { var hpp = parseJson_(PropertiesService.getScriptProperties().getProperty('HEATER_PREP_2'), null); if (!hpp || hpp.state === 'pending') heaterPrepTonight_(); } catch (epp) { /* one-off */ }
}

/** Pure. Least squares through the origin: y ~ sum(coef[i] * X[i]). Returns coefficients (tiny ridge keeps it stable), or null. */
function lsq_(X, y) {
  var p = X[0].length, A = [], b = [], i, j, k;
  for (i = 0; i < p; i++) { A.push([]); for (j = 0; j < p; j++) A[i].push(0); b.push(0); }
  X.forEach(function (row, n) { for (i = 0; i < p; i++) { b[i] += row[i] * y[n]; for (j = 0; j < p; j++) A[i][j] += row[i] * row[j]; } });
  for (i = 0; i < p; i++) A[i][i] += 1e-9 + A[i][i] * 1e-9;
  for (i = 0; i < p; i++) {
    var piv = i; for (k = i + 1; k < p; k++) if (Math.abs(A[k][i]) > Math.abs(A[piv][i])) piv = k;
    if (Math.abs(A[piv][i]) < 1e-12) return null;
    var tr = A[i]; A[i] = A[piv]; A[piv] = tr; var tb = b[i]; b[i] = b[piv]; b[piv] = tb;
    for (k = i + 1; k < p; k++) { var f = A[k][i] / A[i][i]; for (j = i; j < p; j++) A[k][j] -= f * A[i][j]; b[k] -= f * b[i]; }
  }
  var x = []; for (i = p - 1; i >= 0; i--) { var s = b[i]; for (j = i + 1; j < p; j++) s -= A[i][j] * x[j]; x[i] = s / A[i][i]; }
  return x;
}

function windQuad_(deg) { var d = ((Number(deg) % 360) + 360) % 360; return d >= 315 || d < 45 ? 0 : d < 135 ? 1 : d < 225 ? 2 : 3; }   // 0 north, 1 east, 2 south, 3 west (where the wind comes from)

/**
 * Pure. rows: chronological [{t, temp, heat, out, wind, dir, rain, sun}]. Looks at stretches of about 40 minutes where the heater state did not
 * change and the readings were regular, and fits
 *   rate of change = (heater on ? h : 0) - (k + kw*wind + kr*rain) * (inside - outside) + s * sun
 * k = heat loss per degree of gap (per hour), kw = extra loss per m/s of wind (one figure, or one per compass quarter once there is enough
 * data from every direction), kr = extra loss per mm/h of rain, s = degrees per hour per W/m2 of sunshine, h = degrees per hour from the heater.
 * A term that comes out the wrong way round is dropped and the rest refitted.
 */
function thermalFit_(rows) {
  var WIN = 40 * 60e3, MAXGAP = 25 * 60e3, offs = [], ons = [], i, j, k, ok, q;
  function has(v) { return v !== null && v !== undefined; }
  for (i = 0; i < rows.length - 1; i++) {
    if (rows[i].out === null || rows[i].temp === null || rows[i].heat === null) continue;
    ok = true; j = i;
    while (j < rows.length - 1 && rows[j].t - rows[i].t < WIN) {
      j++;
      if (rows[j].t - rows[j - 1].t > MAXGAP || rows[j].heat === null || rows[j].heat !== rows[i].heat || rows[j].out === null) { ok = false; break; }
    }
    if (!ok || rows[j].t - rows[i].t < WIN) continue;
    var n = 0, sg = 0, sgw = 0, ss = 0, sgr = 0, nw = 0, nsun = 0, nr = 0, gq = [0, 0, 0, 0], cq = [0, 0, 0, 0], nd = 0;
    for (k = i; k <= j; k++) {
      var g = rows[k].temp - rows[k].out, r = rows[k]; sg += g; n++;
      if (has(r.wind)) { sgw += g * r.wind; nw++; if (has(r.dir)) { gq[windQuad_(r.dir)] += g * r.wind; cq[windQuad_(r.dir)]++; nd++; } }
      if (has(r.sun)) { ss += r.sun; nsun++; }
      if (has(r.rain)) { sgr += g * r.rain; nr++; }
    }
    var dt = (rows[j].t - rows[i].t) / 3600e3;
    var w = { g: sg / n, gw: nw === n ? sgw / n : null, s: nsun === n ? ss / n : null, gr: nr === n ? sgr / n : null, r: (rows[j].temp - rows[i].temp) / dt,
      gq: nd === n && nw === n ? gq.map(function (v) { return v / n; }) : null, wd: nw === n ? sgw / n : 0 };
    (rows[i].heat ? ons : offs).push(w);
  }
  var offUse = offs.filter(function (w) { return Math.abs(w.g) >= 2; });
  function count(f) { return offUse.filter(f).length; }
  var useWind = count(function (w) { return w.gw !== null; }) >= 40, useSun = count(function (w) { return w.s !== null; }) >= 40;
  var useRain = count(function (w) { return w.gr !== null && w.gr > 0.05; }) >= 12;
  // one wind figure per compass quarter, only once every quarter has windy stretches behind it
  var quadN = [0, 1, 2, 3].map(function (q) { return count(function (w) { return w.gq !== null && w.gq[q] > 1; }); });
  var useQuad = useWind && quadN.every(function (x) { return x >= 15; });
  var cols = ['g']; if (useQuad) cols.push('q0', 'q1', 'q2', 'q3'); else if (useWind) cols.push('gw'); if (useRain) cols.push('gr'); if (useSun) cols.push('s');
  function feat(w, c) { return c === 'g' || c === 'gw' || c === 'gr' ? (w[c]) : c === 's' ? w.s : (w.gq === null ? null : w.gq[Number(c.slice(1))]); }
  function sgn(c) { return c === 's' ? 1 : -1; }
  var coef = null, tries = 0;
  while (tries++ < 8) {
    var pool = offUse.filter(function (w) { return cols.every(function (c) { return feat(w, c) !== null; }); });
    if (pool.length < 8) { coef = null; break; }
    var sol = lsq_(pool.map(function (w) { return cols.map(function (c) { return sgn(c) * feat(w, c); }); }), pool.map(function (w) { return w.r; }));
    if (!sol) { coef = null; break; }
    var bad = -1; cols.forEach(function (c, p) { if (sol[p] < 0 && bad < 0) bad = p; });   // every fitted term must act the physical way round
    if (bad < 0) { coef = {}; cols.forEach(function (c, p) { coef[c] = sol[p]; }); break; }
    if (cols[bad] === 'g') { coef = null; break; }
    cols.splice(bad, 1);
  }
  var kk = coef ? coef.g : null, hh = null, kwq = null, kw = 0, kr = coef && coef.gr !== undefined ? coef.gr : 0, sun = coef && coef.s !== undefined ? coef.s : 0;
  if (coef) {
    if (coef.gw !== undefined) kw = coef.gw;
    if (cols.some(function (c) { return /^q\d$/.test(c); })) kwq = [0, 1, 2, 3].map(function (p) { return coef['q' + p] || 0; });
  }
  if (kk !== null && kk < 0.02) kk = null;   // slower than about 50 hours to lose two thirds of the gap is not a real room, it is noise (e.g. heating hidden in the heater-off stretches)
  if (kk !== null && kk <= 0) kk = null;   // heat loss is fitted from heater-off spells alone, so it shows even before any heating spell is seen
  if (kk !== null && ons.length) {
    var tot = 0, cnt = 0;
    ons.forEach(function (w) {
      var pred = -(kk * w.g) + (w.s !== null ? sun * w.s : 0) - (w.gr !== null ? kr * w.gr : 0);
      if (kwq) { if (w.gq !== null) for (q = 0; q < 4; q++) pred -= kwq[q] * w.gq[q]; } else if (w.gw !== null) pred -= kw * w.gw;
      tot += w.r - pred; cnt++;
    });
    hh = tot / cnt; if (hh <= 0) hh = null;
  }
  return { k: kk, kw: kw, kwq: kwq, kr: kr, s: sun, h: hh, nOff: offUse.length, nOn: ons.length, tauH: kk ? 1 / kk : null,
    usesWind: kw > 0 || (kwq !== null && kwq.some(function (v) { return v > 0; })), usesDirection: kwq !== null, usesRain: kr > 0, usesSun: sun > 0,
    ready: kk !== null && hh !== null && offUse.length >= 24 && ons.length >= 12 };
}

/**
 * Heating state from the temperature trace, for heaters that do not report power or a mode. Heating means the room is warming faster than the
 * weather alone would warm it (or cooling slower than it would cool). Pure: takes the row objects, returns them with .heat filled in for rows without a real power reading.
 * Stage 1 uses a rough cooling guess; once enough cooling and heating spells are labelled, stage 2 repeats with the fitted model of this room.
 */
function shInferHeat_(rows) {
  var WINMIN = 20 * 60e3, WINMAX = 45 * 60e3;
  function rateAt(i) {
    for (var j = i - 1; j >= 0; j--) {
      var d = rows[i].t - rows[j].t; if (d > WINMAX) return null;
      if (d >= WINMIN) return rows[i].temp === null || rows[j].temp === null ? null : (rows[i].temp - rows[j].temp) / (d / 3600e3);
    }
    return null;
  }
  // Billy's rule, lowered 27 Nov: the heater counts as on when the room rose by 1°C or more within half an hour (2°C an hour).
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (r.power !== null) { r.heat = r.power > 50; continue; }
    if (r.on === false) { r.heat = false; continue; }
    var rate = rateAt(i);
    r.heat = rate === null ? null : rate >= 2;
  }
  return rows;
}

/** The saved heater samples of the last 60 days as plain objects. */
function summerhouseRows_(now) {
  return shInferHeat_(lastRows_('Summerhouse', 12, now - 60 * 86400e3).map(function (r) {
    function num(v) { return v === '' || v === null || v === undefined ? null : Number(v); }
    return { t: new Date(r[0]).getTime(), temp: num(r[1]), heat: (r[2] === '' || r[2] === null || (new Date(r[0]).getTime() < SH_RELIABLE_FROM && (r[3] === '' || r[3] === null))) ? null : Number(r[2]) === 1, power: num(r[3]), out: num(r[4]), wind: num(r[6]), sun: num(r[7]), cloud: num(r[8]), dir: num(r[9]), rain: num(r[10]), hum: num(r[11]), on: r[5] === '' || r[5] === null || r[5] === undefined ? null : Number(r[5]) === 1 };
  }));
}

function getSummerhouse(key) {
  requireView_(key);
  if (!summerhouseConfigured_()) return { configured: false };
  // 13 Dec 2026: 8-13 s cold. Each part's time is kept (SH_PROF, in the state copy) so the slow part can be found from real runs; the
  // warming-up fit over 60 days changes slowly and is kept for an hour.
  var prof = {}, tp = new Date().getTime(), lap = function (k) { var t = new Date().getTime(); prof[k] = t - tp; tp = t; };
  var now = new Date().getTime(), rows = summerhouseRows_(now); lap('rows');
  var last = rows.length ? rows[rows.length - 1] : null, fc0 = null, fit = null;
  try { fc0 = CacheService.getScriptCache(); fit = parseJson_(fc0.get('shFit|' + BUILD_NO), null); } catch (ecf) { fc0 = null; }
  if (!fit) { fit = thermalFit_(rows); try { if (fc0) fc0.put('shFit|' + BUILD_NO, JSON.stringify(fit), 3600); } catch (ecp) { /* too big: work it out each time */ } }
  lap('fit');
  var since = now - 48 * 3600e3, pm = {}; try { pm = heaterPowerMap_(since - 3600e3); } catch (epm) { pm = {}; }
  // heating bars from the heater plug's own 5-minute power where it was read (over 0.2 kW = heating), else the estimate from the room temperature
  function plugHeat(t) { var s0 = Math.floor(t / 300000) * 300000, a = pm[s0], b = pm[s0 - 300000]; if (a === undefined && b === undefined) return null; return Math.max(a || 0, b || 0) > 0.2; }
  var series = rows.filter(function (r) { return r.t >= since; }).map(function (r) { var ph = plugHeat(r.t), ht = ph === null ? r.heat : ph; return [r.t, r.temp, r.out, ht ? 1 : 0, r.wind, r.sun, r.dir, r.rain]; });
  var cache = weatherCache_(), fc = [];
  for (var q = 0; q < 24; q++) { var tq = Math.floor(now / 3600e3) * 3600e3 + q * 3600e3, w = weatherAt_(tq, cache); if (w.temp !== null) fc.push([tq, w.temp, w.wind, w.sun, w.dir, w.rain, w.hum]); }
  lap('series');
  var plugCtl = null; try { plugCtl = plugCtlView_(); } catch (epc) { plugCtl = null; }
  lap('plugs');
  var res = { plugCtl: plugCtl, configured: true, heaterKw: heaterRatedKw_(), now: now, tz: CONFIG.tz, samples: rows.length, firstT: rows.length ? rows[0].t : null,
    latest: last ? { t: last.t, ageMin: Math.round((now - last.t) / 60000), temp: last.temp, out: last.out, heating: last.heat, power: last.power } : null,
    series: series, forecast: fc, model: fit, plan: (function () { try { return shPlanView_(now); } catch (e) { return { error: String(e.message).slice(0, 160) }; } })(),
    actual: (lap('plan'), function () { try { var po = shPlanOpts_(); var pg = {}; try { pg = shPlugDays_(tailRows_('Plugs', 5, 2000), {}); } catch (ep) { pg = {}; } try { var ex = shPlugExactDays_(localDate_(now - 9 * 86400e3), localDate_(now)); Object.keys(ex).forEach(function (k) { pg[k] = ex[k]; }); } catch (ex2) { /* the plug's running totals are used instead */ } return shActualDays_(rows, now, 8, { kw: heaterRatedKw_(), nightP: po.nightP, dayP: po.dayP, usableKwh: po.usableKwh, daysOff: prop_('SH_DAYS_OFF', ''), plug: pg }); } catch (e) { return { error: String(e.message).slice(0, 160) }; } })() };
  lap('actual');
  try { PropertiesService.getScriptProperties().setProperty('SH_PROF', JSON.stringify({ t: now, ms: prof, rows: rows.length })); } catch (esp) { /* optional */ }
  return res;
}


/**
 * The heater's full list of settings ("shadow properties"), read through the same Smart Life sign-in. This shows settings the
 * standard list leaves out, such as its mode (Comfort / Eco / Anti-frost). Read-only. Returns [{ code, dp, value }].
 */
function tuyaShadow_() {
  var r = tuyaGet_('/v1.0/m/life/ha/' + prop_('TUYA_DEVICE_ID') + '/shadow/properties', null);
  var list = Array.isArray(r) ? r : (r && (r.properties || r.list)) || [];
  return list.map(function (x) { return { code: String(x.code || x.dp_code || ''), dp: x.dp_id !== undefined ? x.dp_id : x.dpId, value: x.value }; }).filter(function (x) { return x.code; });
}

/** Pure: the mode setting among the heater's settings, with its Comfort value where it can be told. modes = the values it may take (if known).
 *  Returns { code, cur, frost: bool, comfort } or null. */
function shModeFind_(props, known, ranges) {
  var m = null, cands = (props || []).filter(function (x) { return typeof x.value === 'string' && !/^(switch|switch_1|child_lock|temp_set|temp_unit_convert|temp_current|power|tempset|tempcurrent)$/i.test(x.code); });
  // the setting whose value is Comfort / Eco / Anti-frost wins (this heater calls it "Gear"; its "Mode" is day/night/program); a name like mode is the fallback
  cands.forEach(function (x) { if (!m && /frost|freez|comfort|eco/i.test(x.value)) m = { code: x.code, cur: x.value }; });
  if (!m && known && known.code) cands.forEach(function (x) { if (!m && x.code === known.code) m = { code: x.code, cur: x.value }; });
  cands.forEach(function (x) { if (!m && /gear|level|preset|work|mode/i.test(x.code)) m = { code: x.code, cur: x.value }; });
  if (!m) return null;
  var r = (ranges && ranges[m.code]) || [], comfort = r.filter(function (v) { return /comfort|manual|hot/i.test(String(v)) && !/eco|frost/i.test(String(v)); })[0];
  if (comfort === undefined && known && known.code === m.code && known.comfort) comfort = known.comfort;
  if (comfort === undefined && /comfort|manual|hot/i.test(m.cur) && !/eco|frost/i.test(m.cur)) comfort = m.cur;   // seen in Comfort once: that is its name
  m.frost = /frost|freez/i.test(m.cur); m.comfort = comfort === undefined ? null : comfort;
  return m;
}

/** Reads the heater's settings, keeps what its mode is called (SH_MODE_SEEN) and shares them. At most every 15 minutes. Never throws. */
function shModeRead_(nowMs, force) {
  var p = PropertiesService.getScriptProperties(), last = parseJson_(p.getProperty('SH_SHADOW'), null);
  if (!force && last && nowMs - (last.t || 0) < 15 * 60e3) return parseJson_(p.getProperty('SH_MODE_SEEN'), null);
  try {
    var props = tuyaShadow_(), ranges = {};
    try { var spec = tuyaGet_('/v1.1/m/life/' + prop_('TUYA_DEVICE_ID') + '/specifications', null);
      ((spec && spec.status) || []).concat((spec && spec.functions) || []).forEach(function (f) { var v = typeof f.values === 'string' ? parseJson_(f.values, null) : f.values; if (v && v.range) ranges[f.code] = v.range; });
    } catch (es) { /* ranges are optional */ }
    p.setProperty('SH_SHADOW', JSON.stringify({ t: nowMs, props: props.slice(0, 30).map(function (x) { return [x.code, x.dp, typeof x.value === 'string' ? x.value.slice(0, 40) : x.value]; }), ranges: ranges }));
    var m = shModeFind_(props, parseJson_(p.getProperty('SH_MODE_SEEN'), null), ranges);
    if (m) { m.t = nowMs; p.setProperty('SH_MODE_SEEN', JSON.stringify(m)); }
    return m;
  } catch (e) {
    p.setProperty('SH_SHADOW', JSON.stringify({ t: nowMs, error: String(e.message).slice(0, 160) }));
    return null;
  }
}


/** The Smart Life Tap-to-Run scene that puts the summerhouse heater in Comfort (Smart Life will not let this sign-in set the heater's Gear directly,
 *  code 2008, but it does let it run a scene). Found by name ("heater" and "comfort"), and only accepted if every action is on the heater and nothing
 *  is switched off. Saved in SH_SCENE. Looked up again every 6 hours, or every 15 minutes while it is missing. Returns { ok, homeId, sceneId, name, why }. */
function shComfortScene_(nowMs) {
  var p = PropertiesService.getScriptProperties(), last = parseJson_(p.getProperty('SH_SCENE'), null), now = nowMs || new Date().getTime();
  if (last && now - (last.t || 0) < (last.ok ? 6 * 3600e3 : 15 * 60e3)) return last;
  var dev = String(prop_('TUYA_DEVICE_ID') || ''), out = { ok: false, t: now, why: 'no Smart Life Tap-to-Run scene with "heater" and "comfort" in its name' };
  (tuyaGet_('/v1.0/m/life/users/homes') || []).forEach(function (h) {
    if (out.ok) return;
    var hid = String(h.ownerId);
    (tuyaGet_('/v1.0/m/scene/ha/home/scenes', { homeId: hid }) || []).forEach(function (sc) {
      if (out.ok || !/heater/i.test(String(sc.name)) || !/comfort/i.test(String(sc.name))) return;
      var acts = sc.actions || [], bad = '';
      if (!acts.length) bad = 'it has no actions';
      acts.forEach(function (a) {
        if (bad) return;
        if (String(a.entityId || a.entity_id || '') !== dev) bad = 'it changes something other than the summerhouse heater';
        else if (JSON.stringify(a.executorProperty || a.executor_property || {}).indexOf('false') >= 0) bad = 'it switches something off';
        else if (/eco|frost/i.test(JSON.stringify(a.executorProperty || a.executor_property || {}))) bad = 'it sets Eco or Anti-frost';
      });
      out = bad ? { ok: false, t: now, why: 'found "' + sc.name + '" but ' + bad } : { ok: true, t: now, homeId: hid, sceneId: String(sc.scene_id || sc.sceneId || sc.id), name: String(sc.name),
        acts: JSON.stringify(acts.map(function (a) { return a.executorProperty || a.executor_property; })).slice(0, 200) };
    });
  });
  p.setProperty('SH_SCENE', JSON.stringify(out));
  return out;
}
/** Runs the checked Comfort scene. Throws if there is none, or Smart Life refuses. */
function shComfortByScene_(nowMs) {
  var sc = shComfortScene_(nowMs); if (!sc.ok) throw new Error(sc.why);
  tuyaCall_('/v1.0/m/scene/ha/trigger', null, tuyaFresh_(), { homeId: sc.homeId, sceneId: sc.sceneId });
  return sc;
}
