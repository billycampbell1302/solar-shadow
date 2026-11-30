// One-off, READ-ONLY: opens the cloud-gateway WebSocket the Tapo app uses, SENDS NOTHING, and logs what the server says for 8 s.
import WebSocket from 'ws';
import fs from 'node:fs';
import tls from 'node:tls';
import { tapoLogin, TERM, TAPO_APP, THING_VER } from './read.mjs';
const CA = [...tls.rootCertificates, fs.readFileSync(new URL('./tplink-ca-chain.pem', import.meta.url), 'utf8'), fs.readFileSync(new URL('./tplink-cloud-server-ca.pem', import.meta.url), 'utf8')];
const mask = s => String(s).replace(/[A-Fa-f0-9]{24,}/g, '<id>').slice(0, 400);
const t = await tapoLogin('', null); if (!t.token) { console.log('sign-in: ' + JSON.stringify(t)); process.exit(0); }
for (const url of ['wss://euw1-app-cloudgateway.iot.i.tplinkcloud.com', 'wss://euw1-app-cloudgateway.iot.i.tplinkcloud.com/v1/ws', 'wss://euw1-app-cloudgateway.iot.i.tplinknbu.com']) {
  await new Promise(done => {
    const ws = new WebSocket(url, { ca: CA, headers: { Authorization: 'ut|' + t.token, 'app-cid': `app:${TAPO_APP}:${TERM}`, 'x-app-name': TAPO_APP, 'x-app-version': THING_VER, 'x-term-id': TERM } });
    const end = setTimeout(() => { console.log(url + ': open, nothing said in 8 s'); ws.terminate(); done(); }, 8000);
    ws.on('unexpected-response', (req, res) => { let b = ''; res.on('data', c => b += c); res.on('end', () => { console.log(`${url}: HTTP ${res.statusCode} ${JSON.stringify(res.headers).slice(0, 200)} ${mask(b)}`); clearTimeout(end); done(); }); });
    ws.on('open', () => console.log(url + ': opened'));
    ws.on('message', m => console.log(url + ': message ' + mask(m.toString())));
    ws.on('close', (c, r) => { console.log(`${url}: closed ${c} ${mask(r)}`); clearTimeout(end); done(); });
    ws.on('error', e => { console.log(url + ': ' + e.message); clearTimeout(end); done(); });
  });
}
