// One-off, READ-ONLY: the Tapo app's V2 usage call — POST /v1/things/{id}/usage with {"method":"get_energy_usage"} (a read).
import { request, tapoLogin, TERM, TAPO_APP, THING_VER } from './read.mjs';
const H = tok => ({ Authorization: 'ut|' + tok, 'app-cid': `app:${TAPO_APP}:${TERM}`, 'x-app-name': TAPO_APP, 'x-app-version': THING_VER, 'x-term-id': TERM, 'x-ospf': 'Android 15', 'x-net-type': 'wifi', 'x-strict': '0', 'x-locale': 'en_US', 'x-app-brand': 'TPLINK', Accept: 'application/json' });
const t = await tapoLogin('', null); if (!t.token) { console.log('sign-in: ' + JSON.stringify(t)); process.exit(0); }
const base = 'https://euw1-app-server.iot.i.tplinkcloud.com';
const th = (await request('GET', base + '/v1/things?page=0', null, H(t.token))).json.data.filter(x => x.category === 'plug');
for (const d of th) {
  const name = (() => { try { return Buffer.from(d.nickname, 'base64').toString(); } catch (e) { return '?'; } })();
  for (const body of [{ method: 'get_energy_usage' }, { method: 'get_energy_usage', params: null }, { method: 'get_current_power' }]) {
    const r = await request('POST', `${String(d.appServerUrlV2 || base).replace(/\/$/, '')}/v1/things/${encodeURIComponent(d.thingName)}/usage`, JSON.stringify(body), H(t.token));
    console.log(`${name} ${JSON.stringify(body)}: HTTP ${r.code} ${String(r.json ? JSON.stringify(r.json) : r.text).replace(/[A-Fa-f0-9]{24,}/g, '<id>').slice(0, 600)}`);
    if (r.code === 200) break;
  }
}
