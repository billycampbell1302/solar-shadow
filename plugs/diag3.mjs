// One-off, READ-ONLY: GETs the Tapo app's other thing endpoints for the heater plug and logs the answers (ids masked). No writes.
import { request, tapoLogin, TERM, TAPO_APP, THING_VER, plugName, hostOk } from './read.mjs';
const mask = s => String(s).replace(/[A-Fa-f0-9]{24,}/g, '<id>').replace(/"(token|email|mac|ssid|ip|ownerUsername|ownerAccountId|nickname|latitude|longitude)":"?[^",}]*"?/g, '"$1":"…"');
const H = tok => ({ Authorization: 'ut|' + tok, 'app-cid': `app:${TAPO_APP}:${TERM}`, 'x-app-name': TAPO_APP, 'x-app-version': THING_VER, 'x-term-id': TERM, 'x-ospf': 'Android 15', 'x-net-type': 'wifi', 'x-strict': '0', 'x-locale': 'en_US', 'x-app-brand': 'TPLINK', Accept: 'application/json' });
const t = await tapoLogin('', null); if (!t.token) { console.log('sign-in: ' + JSON.stringify(t)); process.exit(0); }
const base = 'https://euw1-app-server.iot.i.tplinkcloud.com';
const th = (await request('GET', base + '/v1/things?page=0', null, H(t.token))).json.data;
const d = th.find(x => /heater/i.test(Buffer.from(x.nickname || '', 'base64').toString()) || /heater/i.test(x.nickname || '')) || th.find(x => x.category === 'plug');
const id = encodeURIComponent(d.thingName), host = String(d.appServerUrlV2 || base).replace(/\/$/, '');
console.log('plug model ' + d.model + ' category ' + d.category);
const now = Math.floor(Date.now() / 1000), day = now - 86400;
const paths = ['rt-info', 'fullView', 'connect-info', 'support-function', 'components', 'support-info', 'sync/status',
  'history-data/runtime', 'history-data/energy', 'history-data/power', 'history-data/energy_usage', 'history-data/electricity',
  `history-data/energy?startTime=${day}&endTime=${now}`, `history-data/power?startTime=${day}&endTime=${now}`, `history-data/energy?interval=hour&startTime=${day}&endTime=${now}`];
for (const p of paths) {
  if (!/^[a-z0-9/_\-?=&]+$/i.test(p)) continue;
  try { const r = await request('GET', `${host}/v1/things/${id}/${p}`, null, H(t.token)); console.log(`${p}: HTTP ${r.code} ${mask(r.json ? JSON.stringify(r.json) : r.text).slice(0, 700)}`); }
  catch (e) { console.log(`${p}: ${e.message}`); }
}
try { const r = await request('GET', `${host}/v1/things/shadows/specific-properties?thingNames=${id}`, null, H(t.token)); console.log(`specific-properties: HTTP ${r.code} ${mask(JSON.stringify(r.json || r.text)).slice(0, 500)}`); } catch (e) { console.log('specific-properties: ' + e.message); }
