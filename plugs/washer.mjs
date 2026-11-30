// Reads Dad's Candy washing machine status from Candy's Simply-Fi cloud (the simply-Fi app's own service), READ-ONLY.
// Writes live/washer.json = { made, status, washer: { name, state, phase, remainingMin, tempC, spin, program, wifi, cycles }, hist: [[t, state, phase, remMin]] }.
// Login: the simply-Fi app's email + password from the repo's Actions secrets CANDY_EMAIL / CANDY_PASSWORD (Salesforce web login, as the app
// does). Protocol from the MIT project github.com/zonya/candy-simplyfi (Home Assistant). Only GETs of the appliance list and one appliance's
// status are allowed below; nothing that starts, stops or changes the machine can be sent.
import fs from 'node:fs';

const OUT = 'live/washer.json';
const EMAIL = process.env.CANDY_EMAIL, PASSWORD = process.env.CANDY_PASSWORD;
const AUTH = 'https://account.candy-home.com/CandyApp', ROOT = 'https://account.candy-home.com', API = 'https://simply-fi.herokuapp.com';
const CLIENT_ID = '3MVG9QDx8IX8nP5T2Ha8ofvlmjKuido4mcuSVCv4GwStG0Lf84ccYQylvDYy9d_ZLtnyAPzJt4khJoNYn_QVB';
const REDIRECT = 'candy://mobilesdk/detect/oauth/done';
const LOGIN_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const APP_UA = 'SalesforceMobileSDK/10.2.0 android mobile/13 (Pixel) simply-Fi/3.7.1(211) Native';
const APP_HEADERS = { 'Salesforce-Auth': '1', 'Device-Language': 'en', 'Device-Model': 'Pixel', 'Device-Os': 'Android 13', 'App-Version-Name': '3.7.1', 'App-Version-Code': '211', 'Player-Id': '00000000-0000-0000-0000-000000000000' };
export const MACHINE_STATE = { 1: 'Idle', 2: 'Running', 3: 'Paused', 4: 'Choosing a delayed start', 5: 'Delayed start set', 6: 'Error', 7: 'Finished', 8: 'Finished' };
export const PHASE = { 0: 'Stopped', 1: 'Pre-wash', 2: 'Wash', 3: 'Rinse', 4: 'Last rinse', 5: 'End', 6: 'Drying', 7: 'Error', 8: 'Steam', 9: 'Spin (Good Night)', 10: 'Spin' };

// The lock: login pages on Candy's account host, and GETs of the appliance list / one appliance on the Simply-Fi host. Nothing else.
export function apiPathOk(p) { return /^\/api\/v1\/appliances(\.json\?with_hidden_programs=1|\/[A-Za-z0-9_-]+\.json\?with_programs=0)$/.test(p); }
const hostOk = u => /^https:\/\/(account\.candy-home\.com|simply-fi\.herokuapp\.com)\//.test(u);

class Jar { constructor() { this.c = {}; } take(res) { (res.headers.getSetCookie ? res.headers.getSetCookie() : []).forEach(h => { const [kv] = h.split(';'); const i = kv.indexOf('='); if (i > 0) this.c[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); }); } header() { return Object.entries(this.c).map(([k, v]) => k + '=' + v).join('; '); } }
async function web(jar, url, opts = {}) {
  if (!hostOk(url)) throw new Error('lock: not Candy\'s login host');
  let u = url, method = opts.method || 'GET', body = opts.body;
  for (let i = 0; i < 10; i++) {
    const res = await fetch(u, { method, body, redirect: 'manual', headers: { 'User-Agent': LOGIN_UA, 'Accept-Language': 'en-us', Cookie: jar.header(), ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) } });
    jar.take(res);
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      if (loc.startsWith('candy://')) return { url: loc, text: '', loc };
      u = new URL(loc, u).toString(); if (!hostOk(u)) throw new Error('lock: redirect off Candy\'s login host'); method = 'GET'; body = undefined; continue;
    }
    return { url: u, text: await res.text(), status: res.status };
  }
  throw new Error('too many redirects');
}
const refreshIn = s => { const m = String(s || '').match(/candy:\/\/[^\s"'<>]*refresh_token=([^&\s"'<>]+)/); return m ? decodeURIComponent(m[1]) : null; };
const jsRedirect = s => { for (const re of [/window\.location\.replace\(['"]([^'"]+)['"]/, /window\.location\.href\s*=\s*['"]([^'"]+)['"]/]) { const m = String(s).match(re); if (m) return m[1].replace(/&amp;/g, '&'); } return null; };

async function login() {
  const jar = new Jar();
  const authorize = `${AUTH}/services/oauth2/authorize/expid_mobileCandy?display=touch&response_type=hybrid_token&client_id=${CLIENT_ID}&scope=api%20id%20openid%20refresh_token%20web&redirect_uri=${REDIRECT}&device_id=solarshadow`;
  const r0 = await fetch(authorize, { redirect: 'manual', headers: { 'User-Agent': LOGIN_UA } }); jar.take(r0);
  const source = new URL(r0.headers.get('location') || 'https://x/', AUTH).searchParams.get('source');
  if (!source) throw new Error('Candy login did not start (no source token)');
  const startURL = `/CandyApp/setup/secur/RemoteAccessAuthorizationPage.apexp?source=${source}&display=touch`;
  const page = await web(jar, `${AUTH}/login?display=touch&ec=302&startURL=` + encodeURIComponent(startURL));
  const form = {};
  for (const m of page.text.matchAll(/<input\b([^>]*)>/g)) { const n = m[1].match(/name="([^"]*)"/), v = m[1].match(/value="([^"]*)"/); if (n) form[n[1]] = v ? v[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"') : ''; }
  Object.assign(form, { un: EMAIL, username: EMAIL, pw: PASSWORD, startURL, hasRememberUn: 'true', rememberUn: 'on' });
  form.lt = form.lt || 'standard'; form.display = form.display || 'touch';
  let r = await web(jar, `${AUTH}/login`, { method: 'POST', body: new URLSearchParams(form).toString() });
  let tok = refreshIn(r.loc) || refreshIn(r.text) || refreshIn(r.url);
  for (let i = 0; !tok && i < 8; i++) {
    let nxt = jsRedirect(r.text);
    if (!nxt) throw new Error(/check your username|oauth_error/i.test(r.text) ? 'Candy says the email or password is wrong' : 'Candy login did not reach the token step');
    if (nxt.startsWith('candy://')) { tok = refreshIn(nxt); break; }
    if (nxt.startsWith('/')) nxt = ROOT + nxt;
    r = await web(jar, nxt); tok = refreshIn(r.loc) || refreshIn(r.text) || refreshIn(r.url);
  }
  if (!tok) throw new Error('Candy login gave no token');
  const tr = await fetch(`${AUTH}/services/oauth2/token`, { method: 'POST', headers: { 'User-Agent': APP_UA, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: 'CookieConsentPolicy=0:1; LSKey-c$CookieConsentPolicy=0:1' }, body: new URLSearchParams({ grant_type: 'hybrid_refresh', client_id: CLIENT_ID, refresh_token: tok, format: 'json' }).toString() });
  const tj = await tr.json().catch(() => ({}));
  const bearer = tj.id_token || tj.access_token; if (!bearer) throw new Error('Candy token exchange failed (' + tr.status + ')');
  return bearer;
}

async function get(bearer, path) {
  if (!apiPathOk(path)) throw new Error('lock: ' + path + ' is not a read');
  const res = await fetch(API + path, { headers: { ...APP_HEADERS, 'User-Agent': APP_UA, Authorization: 'Bearer ' + bearer } });
  if (res.status !== 200) throw new Error('Simply-Fi HTTP ' + res.status);
  return res.json();
}

export function summarise(a) {
  const p = (a && (a.current_status_parameters || a.currentStatusParameters)) || {}, n = k => (p[k] === undefined || p[k] === '' || isNaN(Number(p[k])) ? null : Number(p[k]));
  let stats = a && (a.statistics || a.stats); if (typeof stats === 'string') { try { stats = JSON.parse(stats); } catch (e) { stats = null; } }
  const c = (stats && stats.statusCounters) || {}, cyc = Object.keys(c).filter(k => /^Temp/.test(k)).reduce((s, k) => s + (Number(c[k]) || 0), 0);
  return { name: a && (a.name || a.appliance_type || a.model) || 'Washer', model: a && (a.model || a.appliance_model || '') || '', state: MACHINE_STATE[n('MachMd')] || (n('MachMd') === null ? null : 'Code ' + n('MachMd')),
    phase: PHASE[n('PrPh')] || null, remainingMin: n('RemTime'), tempC: n('Temp'), spin: n('SpinSp') === null ? null : n('SpinSp') * (n('SpinSp') < 100 ? 100 : 1), program: n('Pr') ?? n('PrNm'),
    fillPct: n('FillR'), wifi: p.WiFiStatus === undefined ? null : p.WiFiStatus === '1', cycles: cyc || null, statsUpdated: (stats && stats.lastUpdate) || null, updated: a && (a.updated_at || a.last_update || null), keys: Object.keys(p).slice(0, 40) };
}

async function main() {
  let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { /* first run */ }
  const save = (status, w) => {
    const now = Date.now(), hist = (old.hist || []).filter(h => now - h[0] < 72 * 3600e3);
    if (w) hist.push([now, w.state, w.phase, w.remainingMin]);
    fs.mkdirSync('live', { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ made: now, status, washer: w || old.washer || null, hist }));
    console.log(status);
  };
  if (!EMAIL || !PASSWORD) return save('Not set up: add CANDY_EMAIL and CANDY_PASSWORD (the simply-Fi app login) as Actions secrets in the GitHub repo.');
  try {
    const bearer = await login();
    let list = await get(bearer, '/api/v1/appliances.json?with_hidden_programs=1');
    list = (Array.isArray(list) ? list : (list.appliances || [])).map(x => x.appliance || x);
    console.log('Appliances: ' + list.length + ' (' + list.map(a => (a.appliance_type || a.type || '?') + ' ' + (a.model || '')).join(', ') + ')');
    const a = list.find(x => /wash/i.test(String(x.appliance_type || x.type || x.name || ''))) || list[0];
    if (!a) return save('Signed in, but no appliance on this simply-Fi account.');
    const id = String(a.id || a.appliance_id || '').replace(/[^A-Za-z0-9_-]/g, '');
    let full = await get(bearer, `/api/v1/appliances/${id}.json?with_programs=0`); full = full.appliance || full;
    const w = summarise(full);
    save(`Read the washer: ${w.state || 'state unknown'}${w.phase ? ', ' + w.phase : ''}${w.remainingMin ? ', ' + w.remainingMin + ' min left' : ''}.`, w);
  } catch (e) { save('Failed: ' + String(e.message).slice(0, 200)); }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) main();
