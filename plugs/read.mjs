// Reads Dad's Tapo plugs (power now, energy today) from GitHub's side, because Google's servers refuse TP-Link's private certificates.
// Writes live/plugs.json = { made, status, via, plugs: [{ name, model, w, todayKwh, monthKwh }], hist: [[time, name, w, todayKwh], ...] (72 h) }.
// Credentials come from the repo's Actions secrets TAPO_EMAIL and TAPO_PASSWORD; nothing about the account is written to the file.
//
// READ-ONLY by construction: sign-in, the device list, the IoT-server look-up, and GETs of one plug's usage. Nothing that switches a plug
// (shadows, services, passthrough) is in the allowlists below. Certificates ARE checked: public roots plus TP-Link's own CA chain
// (tplink-ca-chain.pem, from the GPL-3 project github.com/vicmiletsky/Tapo). Protocol from github.com/piekstra/tplink-cloud-api (GPL-3).
// Unofficial: if TP-Link changes it, the status says why and the app keeps going without plug readings.
import fs from 'node:fs';
import https from 'node:https';
import tls from 'node:tls';
import crypto from 'node:crypto';

const OUT = 'live/plugs.json';
const EMAIL = process.env.TAPO_EMAIL, PASSWORD = process.env.TAPO_PASSWORD;
const CA = [...tls.rootCertificates, fs.readFileSync(new URL('./tplink-ca-chain.pem', import.meta.url), 'utf8')];
const TERM = crypto.createHash('sha256').update('solar-shadow-plugs:' + (EMAIL || '')).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*/, '$1-$2-$3-$4-$5');
const V1 = 'https://wap.tplinkcloud.com';
const KASA = { host: 'https://n-wap.tplinkcloud.com', app: 'Kasa_Android_Mix', ak: 'e37525375f8845999bcc56d5e6faa76d', sk: '314bc6700b3140ca80bc655e527cb062' };
const TAPO_APP = 'TP-Link_Tapo_Android', VER = '3.4.451', NBU_SERVICE = 'nbu.iot-app-server.app-v2', NBU_DEFAULT = 'https://euw1-app-server.iot.i.tplinknbu.com';
const V2_PATHS = ['/api/v2/account/getAccountStatusAndUrl', '/api/v2/account/login', '/api/v2/common/getDeviceListByPage', '/api/v2/common/getAppServiceUrl'];
const UA = 'Dalvik/2.1.0 (Linux; U; Android 14; Pixel Build/UP1A)';

export const hostOk = u => /^https:\/\/([a-z0-9-]+\.)*(tplinkcloud\.com|tplinknbu\.com)(\/|\?|$)/i.test(String(u || ''));
export const usagePathOk = p => /^\/v1\/things\/[A-Za-z0-9_%-]+\/usage$/.test(p);
export function regionUrl(region) {
  const p = String(region || '').toLowerCase().split('-');
  if (p.length !== 3 || !/^[a-z]+$/.test(p[0]) || !/^[a-z]+$/.test(p[1]) || !/^\d+$/.test(p[2])) return null;
  return `https://${p[0]}${p[1][0]}${p[2]}-app-server.iot.i.tplinknbu.com`;
}
export function reading(ans) {
  const find = (v, d) => { if (!v || typeof v !== 'object') return null; if ('current_power' in v || 'today_energy' in v) return v; if (d > 2) return null; for (const k in v) { const f = find(v[k], d + 1); if (f) return f; } return null; };
  const u = find(ans, 0); if (!u) return null;
  const n = x => (x === undefined || x === null || isNaN(Number(x))) ? null : Number(x);
  const mw = n(u.current_power);
  return { w: mw === null ? null : Math.round(mw / 100) / 10, todayKwh: n(u.today_energy) === null ? null : n(u.today_energy) / 1000, monthKwh: n(u.month_energy) === null ? null : n(u.month_energy) / 1000 };
}

function request(method, url, body, headers = {}) {
  if (!hostOk(url)) throw new Error('lock: only TP-Link hosts');
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, ca: CA, timeout: 20000, headers: { 'User-Agent': UA, ...headers, ...(body ? { 'Content-Type': 'application/json;charset=UTF-8', 'Content-Length': Buffer.byteLength(body) } : {}) } }, res => {
      let t = ''; res.on('data', c => { t += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* not JSON */ } resolve({ code: res.statusCode, json: j, text: t.slice(0, 200) }); });
    });
    req.on('timeout', () => req.destroy(new Error('timed out'))); req.on('error', reject);
    if (body) req.write(body); req.end();
  });
}

async function v1(bodyObj) {
  if (!['login', 'getDeviceList'].includes(bodyObj.method)) throw new Error('lock: ' + bodyObj.method + ' is not allowed');
  const r = await request('POST', V1, JSON.stringify(bodyObj));
  if (!r.json) throw new Error('TP-Link HTTP ' + r.code);
  return r.json;
}

async function v2(base, path, bodyObj, token) {
  if (!V2_PATHS.includes(path)) throw new Error('lock: ' + path + ' is not allowed');
  const body = JSON.stringify(bodyObj), md5 = crypto.createHash('md5').update(body).digest('base64'), nonce = crypto.randomUUID();
  const sig = crypto.createHmac('sha1', KASA.sk).update(`${md5}\n9999999999\n${nonce}\n${path}`).digest('hex');
  const q = new URLSearchParams({ appName: KASA.app, appVer: VER, netType: 'wifi', termID: TERM, ospf: 'Android 14', brand: 'TPLINK', locale: 'en_US', model: 'Pixel', termName: 'Pixel', termMeta: 'Pixel', ...(token ? { token } : {}) });
  const r = await request('POST', base.replace(/\/$/, '') + path + '?' + q, body, { 'Content-MD5': md5, 'X-Authorization': `Timestamp=9999999999, Nonce=${nonce}, AccessKey=${KASA.ak}, Signature=${sig}` });
  if (!r.json) throw new Error('TP-Link HTTP ' + r.code + ' on ' + path.split('/').pop());
  return r.json;
}

async function usage(nbu, id, token) {
  const path = `/v1/things/${encodeURIComponent(id)}/usage`;
  if (!usagePathOk(path)) throw new Error('lock: not a read');
  const r = await request('GET', nbu.replace(/\/$/, '') + path, null, { Authorization: 'ut|' + token, 'app-cid': `app:${TAPO_APP}:${TERM}` });
  if (r.code === 401 || r.code === 403) { const e = new Error('IoT server refused the token (HTTP ' + r.code + ')'); e.auth = true; throw e; }
  if (r.code !== 200) throw new Error('IoT server HTTP ' + r.code + ' ' + r.text.slice(0, 80));
  return r.json;
}

const plugName = d => { const a = d.alias || d.deviceName || ''; try { const s = Buffer.from(a, 'base64').toString('utf8'); return /^[\x20-\x7E -￿]+$/.test(s) && Buffer.from(s, 'utf8').toString('base64') === a ? s.trim() : a.trim(); } catch (e) { return a.trim(); } };

async function readAll(token, list, nbu) {
  const plugs = []; let authFail = false, fails = [];
  for (const d of list) {
    try { const r = reading(await usage(nbu, d.deviceId, token)); plugs.push({ name: plugName(d), model: d.deviceModel || '', ...(r || { w: null, todayKwh: null, monthKwh: null }), ok: !!r }); }
    catch (e) { if (e.auth) authFail = true; const m = String(e.message).replace(/\[[^\]]*\]?/g, '').slice(0, 90); fails.push(plugName(d) + ': ' + m); plugs.push({ name: plugName(d), model: d.deviceModel || '', w: null, todayKwh: null, monthKwh: null, ok: false, error: m }); }
  }
  return { plugs, authFail, fails };
}

async function main() {
  let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { /* first run */ }
  const save = (status, via, plugs) => {
    const now = Date.now(), hist = (old.hist || []).filter(h => now - h[0] < 72 * 3600e3);
    (plugs || []).filter(p => p.ok).forEach(p => hist.push([now, p.name, p.w, p.todayKwh]));
    fs.mkdirSync('live', { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ made: now, status, via: via || null, plugs: plugs || old.plugs || [], hist }));
    console.log(status);
  };
  if (!EMAIL || !PASSWORD) return save('Not set up: add TAPO_EMAIL and TAPO_PASSWORD as Actions secrets in the GitHub repo.');
  const notes = [];
  // 1. Original service (public certificate): sign-in and device list.
  const lj = await v1({ method: 'login', params: { appType: 'Tapo_Android', cloudUserName: EMAIL, cloudPassword: PASSWORD, terminalUUID: TERM } });
  if (lj.error_code !== 0 || !lj.result?.token) return save(`TP-Link refused the sign-in (${lj.error_code}${lj.msg ? ': ' + String(lj.msg).slice(0, 60) : ''}).`);
  const dj = await v1({ method: 'getDeviceList', params: { token: lj.result.token } });
  const list = (dj.result?.deviceList || []).filter(d => /PLUG/i.test(String(d.deviceType || 'PLUG')));
  if (!list.length) return save(`No plugs listed (${dj.error_code}).`);
  const nbu = regionUrl(list.map(d => d.deviceRegion).find(Boolean)) || NBU_DEFAULT;
  let res = await readAll(lj.result.token, list, nbu);
  if (res.plugs.some(p => p.ok)) return save(`Read ${res.plugs.filter(p => p.ok).length} of ${list.length} plugs.` + (res.fails.length ? ' ' + res.fails.join('; ') : ''), 'original sign-in', res.plugs);
  notes.push('original sign-in: ' + (res.fails.join('; ') || 'no readings'));
  const firstTry = res.plugs;
  // 2. Kasa V2 sign-in (TP-Link CA, checked), then the account's IoT server.
  try {
    let host = KASA.host;
    const st = await v2(KASA.host, '/api/v2/account/getAccountStatusAndUrl', { appType: KASA.app, cloudUserName: EMAIL });
    if (st.error_code === 0 && hostOk(st.result?.appServerUrl)) host = st.result.appServerUrl;
    const k = await v2(host, '/api/v2/account/login', { appType: KASA.app, appVersion: VER, cloudPassword: PASSWORD, cloudUserName: EMAIL, platform: 'Android', refreshTokenNeeded: true, supportBindAccount: false, terminalUUID: TERM, terminalName: 'Pixel', terminalMeta: 'Pixel' });
    if (k.error_code !== 0 || !k.result?.token) {
      const mfa = k.error_code === -20677 || k.result?.errorCode === -20677 || k.result?.MFAProcessId || k.result?.mfaProcessId;
      return save(mfa ? 'TP-Link wants an emailed verification code for the second sign-in route. Tell Claude.' : `Second sign-in refused (${k.error_code}). ${notes.join(' ')}`);
    }
    let nbu2 = nbu;
    try { const sj = await v2(host, '/api/v2/common/getAppServiceUrl', { serviceIds: [NBU_SERVICE] }, k.result.token); const u = sj.result?.serviceUrls?.[NBU_SERVICE]; if (hostOk(u)) nbu2 = u; } catch (e) { /* region guess stands */ }
    res = await readAll(k.result.token, list, nbu2);
    if (res.plugs.some(p => p.ok)) return save(`Read ${res.plugs.filter(p => p.ok).length} of ${list.length} plugs.` + (res.fails.length ? ' ' + res.fails.join('; ') : ''), 'Kasa sign-in', res.plugs);
    notes.push('Kasa sign-in: ' + (res.fails.join('; ') || 'no readings'));
  } catch (e) { notes.push('Kasa sign-in: ' + e.message); }
  save('No plug gave a reading. ' + notes.join(' | '), null, firstTry);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  main().catch(e => { console.error('Plugs: ' + e.message); try { const o = JSON.parse(fs.readFileSync(OUT, 'utf8')); o.status = 'Failed: ' + e.message; o.made = Date.now(); fs.writeFileSync(OUT, JSON.stringify(o)); } catch (e2) { fs.mkdirSync('live', { recursive: true }); fs.writeFileSync(OUT, JSON.stringify({ made: Date.now(), status: 'Failed: ' + e.message, plugs: [], hist: [] })); } });
}
