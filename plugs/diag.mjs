// One-off, READ-ONLY diagnosis: tries the other online routes the Tapo app might use for one plug's energy. Prints status codes and the
// shape of answers to the job log (ids masked). Every request here is a GET or a get_* read; nothing can switch a plug.
import crypto from 'node:crypto';
import { request, v1, v2, tapoLogin, TAPO, V1, TERM, TAPO_APP, THING_VER, READ_METHODS, plugName, hostOk } from './read.mjs';
const mask = s => String(s).replace(/[A-Fa-f0-9]{24,}/g, '<id>').replace(/"(token|email|cloudUserName|mac|ssid|ip|ownerUsername|ownerAccountId)":"[^"]*"/g, '"$1":"…"');
const show = (label, r) => console.log(`${label}: HTTP ${r.code} ${mask(r.json ? JSON.stringify(r.json) : r.text).slice(0, 400)}`);
const thingHeaders = tok => ({ Authorization: 'ut|' + tok, 'app-cid': `app:${TAPO_APP}:${TERM}`, 'x-app-name': TAPO_APP, 'x-app-version': THING_VER, 'x-term-id': TERM, 'x-ospf': 'Android 15', 'x-net-type': 'wifi', 'x-strict': '0', 'x-locale': 'en_US', 'x-app-brand': 'TPLINK', Accept: 'application/json' });
const get = async (label, url, tok) => { try { show(label, await request('GET', url, null, thingHeaders(tok))); } catch (e) { console.log(label + ': ' + e.message); } };
async function signedPassthrough(base, tok, deviceId, method) {
  if (!READ_METHODS.includes(method)) throw new Error('lock');
  const body = JSON.stringify({ method: 'passthrough', params: { deviceId, requestData: { method } } }), path = '/';
  const md5 = crypto.createHash('md5').update(body).digest('base64'), nonce = crypto.randomUUID();
  const sig = crypto.createHmac('sha1', TAPO.sk).update(`${md5}\n9999999999\n${nonce}\n${path}`).digest('hex');
  const q = new URLSearchParams({ appName: TAPO.app, appVer: '3.4.451', netType: 'wifi', termID: TERM, ospf: 'Android 14', brand: 'TPLINK', locale: 'en_US', model: 'Pixel', termName: 'Pixel', termMeta: 'Pixel', token: tok });
  return request('POST', base.replace(/\/$/, '') + path + '?' + q, body, { 'Content-MD5': md5, 'X-Authorization': `Timestamp=9999999999, Nonce=${nonce}, AccessKey=${TAPO.ak}, Signature=${sig}` });
}
const t = await tapoLogin('', null); if (!t.token) { console.log('Tapo sign-in: ' + JSON.stringify(t)); process.exit(0); }
const tok = t.token;
const l1 = await v1({ method: 'login', params: { appType: 'Tapo_Android', cloudUserName: process.env.TAPO_EMAIL, cloudPassword: process.env.TAPO_PASSWORD, terminalUUID: TERM } });
const list = (await v1({ method: 'getDeviceList', params: { token: l1.result.token } })).result.deviceList;
const d = list.find(x => /heater/i.test(plugName(x)) && /PLUG/i.test(x.deviceType)) || list[0];
console.log('Plug: ' + plugName(d) + '; V1 list fields: ' + Object.keys(d).join(',') + '; appServerUrl ' + d.appServerUrl + '; status ' + d.status);
const th = (await request('GET', 'https://euw1-app-server.iot.i.tplinkcloud.com/v1/things?page=0', null, thingHeaders(tok))).json;
const thing = (th.data || []).find(x => x.thingName === d.deviceId) || {};
['appServerUrl', 'appServerUrlV2', 'cloudGatewayUrl', 'newCloudGatewayUrl', 'cloudGatewayUrlV2', 'newCloudGatewayUrlV2'].forEach(k => console.log(`  ${k}: ${thing[k] ?? '-'}`));
console.log('  category ' + thing.category + ', model ' + thing.model + ', fwVer ' + thing.fwVer + ', migrateState ' + thing.migrateState + ', role ' + thing.role + ', authType ' + thing.authType);
const id = encodeURIComponent(d.deviceId), app2 = String(thing.appServerUrlV2 || 'https://euw1-app-server.iot.i.tplinkcloud.com').replace(/\/$/, '');
await get('details', `${app2}/v1/things/${id}/details`, tok);
await get('v2 things entry', `${app2}/v2/things?page=0&pageSize=100&includeKasaShareDevices=false&includePcDevice=false&includeMatterDevice=false&includeExternalVendorDeviceInfo=false`, tok).catch(() => {});
for (const k of ['cloudGatewayUrlV2', 'newCloudGatewayUrlV2', 'cloudGatewayUrl', 'newCloudGatewayUrl']) if (hostOk(thing[k])) await get('usage via ' + k, `${String(thing[k]).replace(/\/$/, '')}/v1/things/${id}/usage`, tok);
for (let i = 1; i <= 3; i++) { await get('usage try ' + i, `${app2}/v1/things/${id}/usage`, tok); await new Promise(r => setTimeout(r, 8000)); }
for (const base of [d.appServerUrl, V1].filter(hostOk)) for (const m of ['get_energy_usage', 'get_device_info']) { try { show(`signed passthrough ${m} @ ${base}`, await signedPassthrough(base, tok, d.deviceId, m)); } catch (e) { console.log(`signed passthrough ${m} @ ${base}: ${e.message}`); } }
try { const r = await request('POST', (d.appServerUrl || V1).replace(/\/$/, '') + '/?token=' + encodeURIComponent(l1.result.token), JSON.stringify({ method: 'passthrough', params: { deviceId: d.deviceId, requestData: JSON.stringify({ method: 'get_energy_usage' }) } })); show('V1 passthrough get_energy_usage', r); } catch (e) { console.log('V1 passthrough: ' + e.message); }
