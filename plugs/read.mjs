// Reads Dad's Tapo plugs (power now, energy today) from GitHub's side, because Google's servers refuse TP-Link's private certificates.
// Writes live/plugs.json = { made, status, via, plugs: [{ name, model, w, todayKwh, monthKwh }], hist: [[time, name, w, todayKwh], ...] (72 h) }.
// Credentials come from the repo's Actions secrets TAPO_EMAIL and TAPO_PASSWORD; nothing about the account is written to the file.
//
// READ-ONLY by construction: sign-in, the device list, the IoT-server look-up, GETs (thing list, a plug's usage, its reported state and
// model), POSTs to a plug's usage carrying only get_energy_usage / get_current_power / get_energy_data / get_power_data (a time window only), and only the read requests get_energy_usage / get_current_power / get_device_usage / get_device_info or a model service named
// get/query/read...energy|power with no inputs. Nothing that switches a plug (set_*, on/off services) passes the lock, with ONE exception added 1 Dec 2026
// at Billy's request: on/off for the plugs the app names in its request (its Settings list), never a plug whose name looks like a heater, dishwasher,
// fridge or freezer, by the Tapo app's own call (PATCH /v1/things/{id}/shadows with {version, state:{desired:{on}}}), one plug at a time. Certificates ARE checked: public roots plus TP-Link's own CA chain
// (tplink-ca-chain.pem from the GPL-3 project github.com/vicmiletsky/Tapo; tplink-cloud-server-ca.pem from the MIT project
// github.com/yude/tplink-tapo-power-grafana-cloud, whose per-device server and headers are followed here). Protocol from github.com/piekstra/tplink-cloud-api (GPL-3).
// Unofficial: if TP-Link changes it, the status says why and the app keeps going without plug readings.
import fs from 'node:fs';
import https from 'node:https';
import tls from 'node:tls';
import crypto from 'node:crypto';

const OUT = 'live/plugs.json';
const EMAIL = process.env.TAPO_EMAIL, PASSWORD = process.env.TAPO_PASSWORD;
const CA = [...tls.rootCertificates, fs.readFileSync(new URL('./tplink-ca-chain.pem', import.meta.url), 'utf8'), fs.readFileSync(new URL('./tplink-cloud-server-ca.pem', import.meta.url), 'utf8')];
const TERM = crypto.createHash('sha256').update('solar-shadow-plugs:' + (EMAIL || '')).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*/, '$1-$2-$3-$4-$5');
const V1 = 'https://wap.tplinkcloud.com';
const TAPO = { app: 'TP-Link_Tapo_Android', ak: '4d11b6b9d5ea4d19a829adbb9714b057', sk: '6ed7d97f3e73467f8a5bab90b577ba4c' };
const KASA = { host: 'https://n-wap.tplinkcloud.com', app: 'Kasa_Android_Mix', ak: 'e37525375f8845999bcc56d5e6faa76d', sk: '314bc6700b3140ca80bc655e527cb062' };
const TAPO_APP = 'TP-Link_Tapo_Android', THING_VER = '3.13.818', VER = '3.4.451', NBU_SERVICE = 'nbu.iot-app-server.app-v2', NBU_DEFAULT = 'https://euw1-app-server.iot.i.tplinknbu.com';
const V2_PATHS = ['/api/v2/account/getAccountStatusAndUrl', '/api/v2/account/login', '/api/v2/account/getEmailVC4TerminalMFA', '/api/v2/account/checkMFACodeAndLogin', '/api/v2/common/getDeviceListByPage', '/api/v2/common/getAppServiceUrl'];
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

async function v2(base, path, bodyObj, token, keys = KASA) {
  if (!V2_PATHS.includes(path)) throw new Error('lock: ' + path + ' is not allowed');
  const body = JSON.stringify(bodyObj), md5 = crypto.createHash('md5').update(body).digest('base64'), nonce = crypto.randomUUID();
  const sig = crypto.createHmac('sha1', keys.sk).update(`${md5}\n9999999999\n${nonce}\n${path}`).digest('hex');
  const q = new URLSearchParams({ appName: keys.app, appVer: VER, netType: 'wifi', termID: TERM, ospf: 'Android 14', brand: 'TPLINK', locale: 'en_US', model: 'Pixel', termName: 'Pixel', termMeta: 'Pixel', ...(token ? { token } : {}) });
  const r = await request('POST', base.replace(/\/$/, '') + path + '?' + q, body, { 'Content-MD5': md5, 'X-Authorization': `Timestamp=9999999999, Nonce=${nonce}, AccessKey=${keys.ak}, Signature=${sig}` });
  if (!r.json) throw new Error('TP-Link HTTP ' + r.code + ' on ' + path.split('/').pop());
  return r.json;
}

const READ_METHODS = ['get_energy_usage', 'get_current_power', 'get_device_usage', 'get_device_info', 'get_energy_data', 'get_power_data'];
// The history reads may carry only a time window and an interval (numbers). Nothing else passes.
export function readParamsOk(p) { return p === undefined || p === null || (typeof p === 'object' && !Array.isArray(p) && Object.keys(p).every(k => ['start_timestamp', 'end_timestamp', 'interval'].includes(k) && Number.isFinite(p[k]))); }
export function serviceOk(id) { const l = String(id || '').toLowerCase(); return /^(get|query|read)/.test(l) && /(energy|power|usage|electric)/.test(l) && !/(set|switch|toggle|reboot|reset|upgrade|update|delete|bind|on_off|onoff)/.test(l); }
// Plug switching: only through switchPlug(), which grants exactly one PATCH for one named, allowed plug, carrying only on/off.
export const NEVER_SWITCH = /heat|dish|fridge|freez|boiler|pump|alarm|medical/i;
let GRANT = null;
export function switchAllowed(name, allow, on, heaterOn) {
  if (typeof name !== 'string') return false;
  // the one exception (3 Dec 2026, Billy): the summerhouse heater's own plug may be switched ON - never off - when the app names it as heaterOn
  if (on === true && typeof heaterOn === 'string' && name === heaterOn && /heat/i.test(name)) return true;
  return Array.isArray(allow) && allow.includes(name) && !NEVER_SWITCH.test(name);
}
export function shadowBodyOk(b) { return !!b && Object.keys(b).length === 2 && Number.isFinite(b.version) && b.state && Object.keys(b.state).length === 1 && b.state.desired && Object.keys(b.state.desired).length === 1 && typeof b.state.desired.on === 'boolean'; }
export function nbuOk(method, path, body) {
  if (method === 'PATCH') { const m = path.match(/^\/v1\/things\/([A-Za-z0-9_%-]+)\/shadows$/); return !!m && !!GRANT && decodeURIComponent(m[1]) === GRANT.id && shadowBodyOk(body) && body.state.desired.on === GRANT.on; }
  if (method === 'GET') return /^\/v1\/things(\?page=0|\/[A-Za-z0-9_%-]+\/usage|\/shadows\?thingNames=[A-Za-z0-9_%-]+|\/models\/[A-Za-z0-9_%.:-]+)$/.test(path);
  if (method === 'POST' && /^\/v1\/things\/[A-Za-z0-9_%-]+\/usage$/.test(path)) return !!body && READ_METHODS.includes(body.method) && Object.keys(body).every(k => k === 'method' || k === 'params') && readParamsOk(body.params);
  if (method !== 'POST' || !/^\/v1\/things\/[A-Za-z0-9_%-]+\/services-sync$/.test(path) || !body) return false;
  if (body.serviceId === 'passthrough') {
    let rd = body.inputParams && body.inputParams.requestData; if (!rd) return false;
    const reqs = rd.method === 'multipleRequest' ? (rd.params && rd.params.requests) || [] : [rd];
    return reqs.length > 0 && reqs.every(r => r && READ_METHODS.includes(r.method));
  }
  return serviceOk(body.serviceId) && JSON.stringify(body.inputParams || {}) === '{}';
}

async function nbuReq(nbu, method, path, token, bodyObj) {
  if (!nbuOk(method, path, bodyObj)) throw new Error('lock: ' + method + ' ' + path.replace(/[A-Za-z0-9]{20,}/g, '<id>') + ' is not allowed');
  const r = await request(method, nbu.replace(/\/$/, '') + path, bodyObj ? JSON.stringify(bodyObj) : null, { Authorization: 'ut|' + token, 'app-cid': `app:${TAPO_APP}:${TERM}`, 'x-app-name': TAPO_APP, 'x-app-version': THING_VER, 'x-term-id': TERM, 'x-ospf': 'Android 15', 'x-net-type': 'wifi', 'x-strict': '0', 'x-locale': 'en_US', 'x-app-brand': 'TPLINK', Accept: 'application/json', 'User-Agent': `${TAPO_APP}/${THING_VER}(Pixel/;Android 15)` });
  if (r.code === 401 || r.code === 403) { const e = new Error('IoT server refused the token (HTTP ' + r.code + ')'); e.auth = true; throw e; }
  if (r.code !== 200) { const e = new Error('IoT server HTTP ' + r.code + (r.code === 408 || r.code === 504 ? ' (plug did not answer in time)' : ' ' + r.text.replace(/\[[^|\]]*\|?[^\]]*\]/g, '').slice(0, 120))); e.code = r.code; throw e; }
  return Array.isArray(r.json) ? { data: r.json } : (r.json || {});
}
const enc = encodeURIComponent;
// The Tapo app's own call (found in the app, 30 Nov 2026): POST .../usage with {"method":"get_energy_usage"}. The plain GET times out.
async function usage(nbu, id, token) {
  const e = await nbuReq(nbu, 'POST', `/v1/things/${enc(id)}/usage`, token, { method: 'get_energy_usage' });
  try { const c = await nbuReq(nbu, 'POST', `/v1/things/${enc(id)}/usage`, token, { method: 'get_current_power' }); const w = c?.current_power ?? c?.result?.current_power; if (w !== undefined && e.energy_usage && e.energy_usage.current_power === undefined) e.energy_usage.current_power = Number(w) * 1000; } catch (err) { /* energy alone is fine */ }
  return e;
}

// Other read-only ways to the same figures, tried when the usage call times out (as the Tapo app and github.com/vicmiletsky/Tapo do).
async function otherWays(nbu, d, token, info) {
  const id = d.deviceId, tried = [];
  const tryOne = async (label, fn) => { try { const a = await fn(); const r = reading(a); tried.push(label + (r ? ': ok' : ': answered, no figures (' + Object.keys(a || {}).slice(0, 8).join(',') + ')')); return r ? { r, label } : null; } catch (e) { tried.push(label + ': ' + String(e.message).slice(0, 60)); return null; } };
  let hit = await tryOne('passthrough', () => nbuReq(nbu, 'POST', `/v1/things/${enc(id)}/services-sync`, token, { serviceId: 'passthrough', inputParams: { requestData: { method: 'get_energy_usage' } } }).then(a => a.outputParams?.responseData?.result ?? a.outputParams ?? a));
  if (hit) return { ...hit, tried };
  hit = await tryOne('passthrough (wrapped)', () => nbuReq(nbu, 'POST', `/v1/things/${enc(id)}/services-sync`, token, { serviceId: 'passthrough', inputParams: { requestData: { method: 'multipleRequest', params: { requests: [{ method: 'get_energy_usage' }] } } } }).then(a => a.outputParams ?? a));
  if (hit) return { ...hit, tried };
  for (const sv of (info.services || []).filter(serviceOk).slice(0, 4)) {
    hit = await tryOne('service ' + sv, () => nbuReq(nbu, 'POST', `/v1/things/${enc(id)}/services-sync`, token, { serviceId: sv, inputParams: {} }).then(a => a.outputParams ?? a));
    if (hit) return { ...hit, tried };
  }
  return { r: null, tried };
}

// What the IoT server says about each plug (online, model, services), for the log only.
async function survey(nbu, list, token) {
  const out = {};
  let things = []; try { const t = await nbuReq(nbu, 'GET', '/v1/things?page=0', token); things = t.data || t.things || t.list || []; } catch (e) { console.log('things list: ' + e.message); }
  for (const d of list) {
    const th = things.find(t => t.thingName === d.deviceId || t.deviceId === d.deviceId) || {}, info = { services: [] };
    const modelId = th.thingModelId || th.modelId || th.model;
    console.log(`${plugName(d)}: thing fields ${Object.keys(th).join(',')}; status ${th.status ?? th.online ?? th.isOnline ?? '?'}; model ${modelId ?? '?'}`);
    try { const sh = await nbuReq(nbu, 'GET', `/v1/things/shadows?thingNames=${enc(d.deviceId)}`, token); const rep = (sh.shadows || [])[0]?.state?.reported || {}; console.log(`  shadow reported: ${Object.keys(rep).slice(0, 30).join(',')}`); info.reported = rep; } catch (e) { console.log('  shadow: ' + e.message); }
    if (modelId) { try { const m = await nbuReq(nbu, 'GET', `/v1/things/models/${enc(modelId)}`, token); const sv = m.services || m.data?.services || []; info.services = (Array.isArray(sv) ? sv.map(x => x.identifier || x.id || x.name) : Object.keys(sv)).filter(Boolean); console.log(`  services: ${info.services.join(',')}`); } catch (e) { console.log('  model: ' + e.message); } }
    out[d.deviceId] = info;
  }
  return out;
}

const plugName = d => { const a = d.alias || d.deviceName || ''; try { const s = Buffer.from(a, 'base64').toString('utf8'); return /^[\x20-\x7E -￿]+$/.test(s) && Buffer.from(s, 'utf8').toString('base64') === a ? s.trim() : a.trim(); } catch (e) { return a.trim(); } };


// The plug counts time in UK wall-clock seconds; these turn real time into that and back (the same in winter, an hour apart in summer).
function ukOffsetMin(ms) { const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)), g = t => Number(p.find(x => x.type === t).value); return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - Math.floor(ms / 60000) * 60000) / 60000); }
const toWall = ms => Math.floor((ms + ukOffsetMin(ms) * 60000) / 1000);
const fromWall = sec => { const g = sec * 1000; return g - ukOffsetMin(g - ukOffsetMin(g) * 60000) * 60000; };
export function ukDate(ms) { return new Date(ms + ukOffsetMin(ms) * 60000).toISOString().slice(0, 10); }

// Each plug's energy hour by hour (Wh) for yesterday and today (and, once, any of the 14 days before not saved yet), and its power every 5 minutes for the last 3 hours. Reads only.
// Days already saved for each plug (from the last copy), so earlier days are fetched once and then kept.
let HAVE = {};
const BACKFILL_DAYS = 14;

async function history(host, id, token, nowMs, name) {
  const out = { hours: {}, power: {} }, today = ukDate(nowMs), y = new Date(Date.parse(today + 'T00:00:00Z') - 86400e3).toISOString().slice(0, 10);
  // Earlier days not saved yet (up to 14 back): one hour-by-hour read per day, once. Days before a plug existed come back as zeros and are kept as such.
  const have = HAVE[name] || {};
  for (let k = BACKFILL_DAYS; k >= 2; k--) {
    const ds = new Date(Date.parse(today + 'T00:00:00Z') - k * 86400e3).toISOString().slice(0, 10);
    if (have[ds] && have[ds].some(v => v !== null)) continue;
    try {
      const s1 = Date.parse(ds + 'T00:00:00Z') / 1000, e1 = await nbuReq(host, 'POST', `/v1/things/${enc(id)}/usage`, token, { method: 'get_energy_data', params: { start_timestamp: s1, end_timestamp: s1 + 86400, interval: 60 } });
      const ed1 = e1.energy_data || {}, st1 = Number(ed1.start_timestamp || s1);
      (ed1.data || []).forEach((wh, i) => { const wall = st1 + i * 3600, d1 = new Date(wall * 1000).toISOString().slice(0, 10); if (d1 !== ds) return; (out.hours[ds] = out.hours[ds] || Array(24).fill(null))[new Date(wall * 1000).getUTCHours()] = Number(wh); });
    } catch (err) { console.log(`energy history ${ds}: ${err.message}`); break; }
  }
  try {
    const s0 = Date.parse(y + 'T00:00:00Z') / 1000, e = await nbuReq(host, 'POST', `/v1/things/${enc(id)}/usage`, token, { method: 'get_energy_data', params: { start_timestamp: s0, end_timestamp: s0 + 2 * 86400, interval: 60 } });
    const ed = e.energy_data || {}, data = ed.data || [], st = Number(ed.start_timestamp || s0);
    data.forEach((wh, i) => { const wall = st + i * 3600, ds = new Date(wall * 1000).toISOString().slice(0, 10), h = new Date(wall * 1000).getUTCHours(); if (ds > today) return; (out.hours[ds] = out.hours[ds] || Array(24).fill(null))[h] = Number(wh); });
  } catch (err) { console.log('energy history: ' + err.message); }
  try {
    const e2 = toWall(nowMs), s2 = e2 - 3 * 3600, p = await nbuReq(host, 'POST', `/v1/things/${enc(id)}/usage`, token, { method: 'get_power_data', params: { start_timestamp: s2, end_timestamp: e2, interval: 5 } });
    const pd = p.power_data || {}, st2 = Number(pd.start_timestamp || s2), iv = Number(pd.interval || 5) * 60;
    (pd.data || []).forEach((w, i) => { const t = fromWall(st2 + i * iv); if (t <= nowMs) out.power[String(Math.round(t / 300000) * 300000)] = Number(w); });
  } catch (err) { console.log('power history: ' + err.message); }
  return out;
}

// The plug's reported on/off from its thing shadow (a read). null when it does not say.
async function shadowOf(host, id, token) {
  const sh = await nbuReq(host, 'GET', `/v1/things/shadows?thingNames=${enc(id)}`, token), x = (sh.shadows || [])[0] || {};
  return { version: Number(x.version), on: typeof x.state?.reported?.on === 'boolean' ? x.state.reported.on : null, keys: Object.keys(x).filter(k => k !== 'state').join(' ') + ' | state: ' + Object.keys(x.state || {}).join(' ') };
}
// Switch one allowed plug on or off, as the Tapo app does, then read back what it reports.
async function switchPlug(host, d, name, on, token, allow, heaterOn) {
  if (!switchAllowed(name, allow, on, heaterOn)) throw new Error('not on the list of plugs the app may switch');
  const s0 = await shadowOf(host, d.deviceId, token); if (!Number.isFinite(s0.version)) throw new Error('no shadow version to update');
  console.log(`${name}: shadow version ${s0.version}, reported on ${s0.on}${s0.keys ? ', fields ' + s0.keys : ''}`);
  if (s0.on === on) return { ok: true, on, note: 'already ' + (on ? 'on' : 'off') };
  GRANT = { id: d.deviceId, on };
  try {
    const send = v => nbuReq(host, 'PATCH', `/v1/things/${enc(d.deviceId)}/shadows`, token, { version: v, state: { desired: { on } } });
    try { await send(s0.version + 1); }   // TP-Link takes the next version number (sending the current one is refused with code 11000)
    catch (e) {   // TP-Link's own answer when the shadow has moved on (code 11000): send the same command once more at the version it names
      const cur = Number((String(e.message).match(/"code":11000[^}]*"curVersion":(\d+)/) || [])[1]);
      if (!Number.isFinite(cur) || cur === s0.version) throw e;
      const v = cur + 1;   // the shadow moved on between the read and the write: the next one after where it is now
      console.log(`${name}: TP-Link refused shadow version ${s0.version + 1} (it is at ${cur}), sending the same command once more at ${v}`);
      await send(v);
    }
  } finally { GRANT = null; }
  let s1 = null; for (let i = 0; i < 4; i++) { await new Promise(r => setTimeout(r, 1500)); s1 = await shadowOf(host, d.deviceId, token); if (s1.on === on) break; }
  return { ok: s1 && s1.on === on, on: s1 ? s1.on : null, note: s1 && s1.on === on ? 'done' : 'sent, plug has not confirmed yet' };
}
let CONTROL = { list: [], allow: [] }, CONTROL_LOG = [];

async function readAll(token, list, nbu) {
  const plugs = []; let authFail = false, fails = [], infos = null, hosts = {};
  try { const t = await nbuReq(nbu, 'GET', '/v1/things?page=0', token); (t.data || t.things || t.list || []).forEach(th => { if (hostOk(th.appServerUrlV2)) hosts[th.thingName] = th.appServerUrlV2.replace(/\/$/, ''); }); } catch (e) { console.log('things list: ' + e.message); }
  for (const d of list) {
    const base = { name: plugName(d), model: d.deviceModel || '' }, host = hosts[d.deviceId] || nbu;
    if (host !== nbu) console.log(`${base.name}: device server ${host.replace(/^https:\/\//, '')}`);
    const ctl = CONTROL.list.find(c => c.name === base.name);
    if (ctl && !CONTROL.done?.[base.name]) { (CONTROL.done = CONTROL.done || {})[base.name] = 1; try { const sw = await switchPlug(host, d, base.name, ctl.on, token, CONTROL.allow, CONTROL.heaterOn); CONTROL_LOG.push([Date.now(), base.name, ctl.on, sw.ok, sw.note, ctl.why || '']); console.log(`${base.name}: switch ${ctl.on ? 'on' : 'off'}: ${sw.note}`); } catch (e) { CONTROL_LOG.push([Date.now(), base.name, ctl.on, false, String(e.message).slice(0, 120), ctl.why || '']); console.log(`${base.name}: switch failed: ${e.message}`); if (e.auth) { authFail = true; } } }
    try { const sh = await shadowOf(host, d.deviceId, token); base.on = sh.on; } catch (e) { base.on = null; }
    try { const r = reading(await usage(host, d.deviceId, token)); if (!r) throw new Error('usage answered with no figures'); const hz = await history(host, d.deviceId, token, Date.now(), base.name); const lastW = Object.keys(hz.power).sort().map(k => hz.power[k]).pop(); plugs.push({ ...base, ...r, w: r.w !== null ? r.w : (lastW === undefined ? null : lastW), ok: true, via: 'usage', hz }); continue; }
    catch (e) {
      if (e.auth) { authFail = true; fails.push(base.name + ': ' + e.message); plugs.push({ ...base, w: null, todayKwh: null, monthKwh: null, ok: false, error: e.message }); continue; }
      if (!infos) infos = await survey(nbu, list, token);
      const o = await otherWays(host, d, token, infos[d.deviceId] || {});
      console.log(`${base.name}: usage ${e.message}; ${o.tried.join('; ')}`);
      if (o.r) plugs.push({ ...base, ...o.r, ok: true, via: o.label });
      else { const m = 'usage: ' + String(e.message).slice(0, 60) + '; ' + o.tried.join('; '); fails.push(base.name + ': ' + m); plugs.push({ ...base, w: null, todayKwh: null, monthKwh: null, ok: false, error: m.slice(0, 300) }); }
    }
  }
  return { plugs, authFail, fails };
}

// Tapo-app sign-in (as the Tapo app and github.com/yude/tplink-tapo-power-grafana-cloud do), starting on the public host.
// Returns { token } or { needCode: true } (TP-Link has emailed a code; the app passes it back in live/plugs-request.json).
async function tapoLogin(code, mfa) {
  let host = V1;
  const st = await v2(V1, '/api/v2/account/getAccountStatusAndUrl', { appType: TAPO.app, cloudUserName: EMAIL }, null, TAPO);
  if (st.error_code === 0 && hostOk(st.result?.appServerUrl)) host = st.result.appServerUrl;
  const base = { appType: TAPO.app, cloudPassword: PASSWORD, cloudUserName: EMAIL, terminalUUID: TERM };
  if (code) {
    let r = await v2(host, '/api/v2/account/checkMFACodeAndLogin', { ...base, code, ...(mfa?.pid ? { mfaProcessId: mfa.pid, mfaType: 1, terminalBindEnabled: true, supportBindAccount: false } : {}) }, null, TAPO);
    if (!(r.error_code === 0 && r.result?.token) && mfa?.pid) r = await v2(host, '/api/v2/account/checkMFACodeAndLogin', { ...base, code }, null, TAPO);
    if (r.error_code === 0 && r.result?.token) return { token: r.result.token };
    return { error: `TP-Link did not accept the verification code (${r.error_code}). Press Read the Tapo plugs again for a new code.` };
  }
  const l = await v2(host, '/api/v2/account/login', { ...base, appVersion: VER, platform: 'Android', refreshTokenNeeded: true, supportBindAccount: false, terminalName: 'solar-shadow', terminalMeta: 'github' }, null, TAPO);
  if (l.error_code === 0 && l.result?.token) return { token: l.result.token };
  const pid = l.result?.mfaProcessId || l.result?.MFAProcessId;
  if (l.error_code === -20677 || l.result?.errorCode === -20677 || pid) {
    try { await v2(host, '/api/v2/account/getEmailVC4TerminalMFA', { ...base, locale: 'en_GB' }, null, TAPO); } catch (e) { /* the login may have sent it */ }
    return { needCode: true, pid: pid || null };
  }
  return { error: `Tapo sign-in refused (${l.error_code})` };
}

async function main() {
  let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { /* first run */ }
  HAVE = old.hours || {};
  const save = (status, via, plugs) => {
    const now = Date.now(), hist = (old.hist || []).filter(h => now - h[0] < 72 * 3600e3);
    (plugs || []).filter(p => p.ok).forEach(p => hist.push([now, p.name, p.w, p.todayKwh]));
    // hour-by-hour energy (21 days) and 5-minute power (72 hours) per plug, merged with what was saved before
    const hours = old.hours || {}, power = old.power || {}, keepD = ukDate(now - 21 * 86400e3);
    (plugs || []).filter(p => p.ok && p.hz).forEach(p => {
      const H = hours[p.name] = hours[p.name] || {}; Object.keys(p.hz.hours).forEach(ds => { H[ds] = p.hz.hours[ds]; }); Object.keys(H).forEach(ds => { if (ds < keepD) delete H[ds]; });
      const P = power[p.name] = power[p.name] || {}; Object.assign(P, p.hz.power); Object.keys(P).forEach(t => { if (now - Number(t) > 72 * 3600e3) delete P[t]; });
      delete p.hz;
    });
    fs.mkdirSync('live', { recursive: true });
    const control = (old.control || []).concat(CONTROL_LOG).slice(-60);
    fs.writeFileSync(OUT, JSON.stringify({ made: now, status, via: via || null, plugs: plugs || old.plugs || [], hist, hours, power, control, needCode: /(emailed a|emailed) verification code/.test(status) || undefined, mfa: /(emailed a|emailed) verification code/.test(status) ? old.mfa : undefined }));
    console.log(status);
  };
  if (!EMAIL || !PASSWORD) return save('Not set up: add TAPO_EMAIL and TAPO_PASSWORD as Actions secrets in the GitHub repo.');
  const notes = [];
  let ask = {}; try { ask = JSON.parse(fs.readFileSync('live/plugs-request.json', 'utf8')); } catch (e) { /* none */ }
  const code = ask.code && Date.now() - (ask.asked || 0) < 20 * 60e3 ? String(ask.code).replace(/\D/g, '') : '';
  if (ask.code) { delete ask.code; fs.writeFileSync('live/plugs-request.json', JSON.stringify(ask)); }   // used once, never kept
  // 0. Tapo-app sign-in: the IoT server may relay plug readings only for this kind of session.
  let tapoTok = null;
  const fresh = ask.fresh && Date.now() - (ask.asked || 0) < 20 * 60e3;
  if (Array.isArray(ask.control) && ask.control.length && Date.now() - (ask.asked || 0) < 20 * 60e3) {
    CONTROL = { list: ask.control.filter(c => c && typeof c.name === 'string' && typeof c.on === 'boolean').slice(0, 6), allow: Array.isArray(ask.allow) ? ask.allow.filter(n => typeof n === 'string') : [], heaterOn: typeof ask.heaterOn === 'string' ? ask.heaterOn : null };
  }
  if (ask.control) { delete ask.control; fs.writeFileSync('live/plugs-request.json', JSON.stringify(ask)); }   // carried out once, never repeated
  // While no plug answers, try only every 6 hours (or when asked from the app), so TP-Link doesn't see a sign-in every hour for nothing.
  if (!code && !fresh && !CONTROL.list.length && !(old.plugs || []).some(p => p.ok) && old.made && Date.now() - old.made < 24 * 3600e3) { console.log("Plugs: last try found no readings; next try after 24 hours."); return; }
  if (!code && !fresh && old.mfa && Date.now() - old.mfa.at < 24 * 3600e3) notes.push('Tapo sign-in: waiting for the emailed verification code.');   // no new email every hour
  else try {
    const t = await tapoLogin(code, old.mfa);
    if (t.token) tapoTok = t.token;
    else if (t.needCode) { old.mfa = { pid: t.pid, at: Date.now() }; notes.push('Tapo sign-in: TP-Link has emailed a verification code.'); }
    else notes.push(t.error);
  } catch (e) { notes.push('Tapo sign-in: ' + e.message); }
  // 1. Original service (public certificate): sign-in and device list.
  const lj = await v1({ method: 'login', params: { appType: 'Tapo_Android', cloudUserName: EMAIL, cloudPassword: PASSWORD, terminalUUID: TERM } });
  if (lj.error_code !== 0 || !lj.result?.token) return save(`TP-Link refused the sign-in (${lj.error_code}${lj.msg ? ': ' + String(lj.msg).slice(0, 60) : ''}).`);
  const dj = await v1({ method: 'getDeviceList', params: { token: lj.result.token } });
  const list = (dj.result?.deviceList || []).filter(d => /PLUG/i.test(String(d.deviceType || 'PLUG')));
  if (!list.length) return save(`No plugs listed (${dj.error_code}).`);
  const nbu = regionUrl(list.map(d => d.deviceRegion).find(Boolean)) || NBU_DEFAULT;
  let res;
  if (tapoTok) {
    res = await readAll(tapoTok, list, nbu);
    if (res.plugs.some(p => p.ok)) return save(`Read ${res.plugs.filter(p => p.ok).length} of ${list.length} plugs.` + (res.fails.length ? ' ' + res.fails.join('; ') : ''), 'Tapo sign-in', res.plugs);
    notes.push('Tapo sign-in: ' + (res.fails.join('; ') || 'no readings'));
  }
  res = await readAll(lj.result.token, list, nbu);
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

export { request, v1, v2, tapoLogin, TAPO, V1, TERM, TAPO_APP, THING_VER, READ_METHODS, plugName };
