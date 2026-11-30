// One-off, READ-ONLY: does the cloud answer the Tapo app's hourly history read (get_energy_data) for the heater plug?
import { request, tapoLogin, TERM, TAPO_APP, THING_VER } from './read.mjs';
const H = tok => ({ Authorization: 'ut|' + tok, 'app-cid': `app:${TAPO_APP}:${TERM}`, 'x-app-name': TAPO_APP, 'x-app-version': THING_VER, 'x-term-id': TERM, 'x-ospf': 'Android 15', 'x-net-type': 'wifi', 'x-strict': '0', 'x-locale': 'en_US', 'x-app-brand': 'TPLINK', Accept: 'application/json' });
const t = await tapoLogin('', null); if (!t.token) { console.log('sign-in ' + JSON.stringify(t)); process.exit(0); }
const base = 'https://euw1-app-server.iot.i.tplinkcloud.com';
const th = (await request('GET', base + '/v1/things?page=0', null, H(t.token))).json.data.filter(x => x.category === 'plug');
const d = th.find(x => /heater/i.test(Buffer.from(x.nickname || '', 'base64').toString())) || th[0];
const url = `${base}/v1/things/${encodeURIComponent(d.thingName)}/usage`;
const now = Math.floor(Date.now() / 1000), midnight = Math.floor(new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z').getTime() / 1000);
const tries = [
  { method: 'get_energy_data', params: { start_timestamp: midnight - 86400, end_timestamp: midnight + 86400, interval: 60 } },
  { method: 'get_energy_data', params: { start_timestamp: midnight, end_timestamp: now, interval: 60 } },
  { method: 'get_energy_data_mwh', params: { start_timestamp: midnight - 86400, end_timestamp: midnight + 86400, interval: 60 } },
  { method: 'get_power_data', params: { start_timestamp: now - 3 * 3600, end_timestamp: now, interval: 5 } },
  { method: 'get_energy_usage', params: null }
];
for (const b of tries) {
  const r = await request('POST', url, JSON.stringify(b), H(t.token));
  console.log(b.method + ' ' + JSON.stringify(b.params) + ': HTTP ' + r.code + ' ' + String(r.json ? JSON.stringify(r.json) : r.text).replace(/[A-Fa-f0-9]{24,}/g, '<id>').slice(0, 700));
}
