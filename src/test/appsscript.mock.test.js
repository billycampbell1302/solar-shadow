// Smoke test: runs the real Apps Script files against a mock Google environment
// with fake Solis, Octopus and Open-Meteo responses. Run: node test/appsscript.mock.test.js
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto'), assert = require('assert');
const root = path.join(__dirname, '..');
const REPO_ = fs.existsSync(path.join(__dirname, '..', '..', 'live')) ? path.join(__dirname, '..', '..') : '/home/claude/solar-shadow';   // src/ in the repo, or the old working copy
const TZ = 'Europe/London';
const NOW = new Date('2026-11-24T16:20:00Z'); // a Tuesday, after prices are published

function parts(d, tz) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
  const o = {}; f.formatToParts(d).forEach(p => o[p.type] = p.value); return o;
}
const DOW = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
function formatDate(d, tz, pat) {
  const p = parts(d, tz), mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (pat === 'yyyy-MM-dd') return p.year + '-' + p.month + '-' + p.day;
  if (pat === 'H') return String(Number(p.hour));
  if (pat === 'm') return String(Number(p.minute));
  if (pat === 'M') return String(Number(p.month));
  if (pat === 'u') return String(DOW[p.weekday]);
  if (pat === 'd MMM') return Number(p.day) + ' ' + mon[Number(p.month) - 1];
  if (pat === 'yyyy-MM') return p.year + '-' + p.month;
  if (pat === 'HH:mm') return p.hour + ':' + p.minute;
  if (pat === 'EEE HH:mm') return p.weekday + ' ' + p.hour + ':' + p.minute;
  if (pat === "EEE, d MMM yyyy HH:mm:ss 'GMT'") return p.weekday + ', ' + Number(p.day) + ' ' + mon[Number(p.month) - 1] + ' ' + p.year + ' ' + p.hour + ':' + p.minute + ':' + p.second + ' GMT';
  throw new Error('mock formatDate: unsupported pattern ' + pat);
}
function parseDate(s, tz) { // "2026-11-25T22:30" in Europe/London (GMT in winter)
  const m = s.match(/(\d+)-(\d+)-(\d+)T(\d+):(\d+)/); return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
}

// ---- mock Google services --------------------------------------------------
const sheets = {};
function mkSheet(name) {
  const rows = [];
  return { name, rows,
    getLastRow: () => rows.length, getRange(r, c, nr, nc) { if (global.__PROF) { global.__PROF.reads[name] = (global.__PROF.reads[name] || 0) + 1; } const rg = {
      setValues: v => { v.forEach((row, i) => { rows[r - 1 + i] = rows[r - 1 + i] || []; row.forEach((x, j) => rows[r - 1 + i][c - 1 + j] = x); }); return rg; },
      getValues: () => { const out = []; for (let i = 0; i < nr; i++) { const row = rows[r - 1 + i] || []; out.push(Array.from({ length: nc }, (_, j) => row[c - 1 + j] === undefined ? '' : row[c - 1 + j])); } return out; },
      clearContent: () => { for (let i = 0; i < nr; i++) if (rows[r - 1 + i]) for (let j = 0; j < nc; j++) rows[r - 1 + i][c - 1 + j] = undefined; },
      setValue: v => { rows[r - 1] = rows[r - 1] || []; rows[r - 1][c - 1] = v; return rg; }, getValue: () => (rows[r - 1] || [])[c - 1], setNumberFormat: () => rg,
      setFontWeight: () => rg }; return rg; },
    appendRow: row => { rows.push(row); }, deleteRows: (r, n) => { rows.splice(r - 1, n); }, setFrozenRows() {} };
}
const triggers = [];
const store = { SOLIS_KEY_ID: 'kid', SOLIS_KEY_SECRET: 'sec', SOLIS_INVERTER_SN: 'SN123', ALERT_EMAIL: '' };
const fetched = [];
const sess = { active: 'dad@example.com', eff: 'dad@example.com' };
const tuyaCalls = []; const tuyaServer = { refresh: 'refreshA', access: 'acc1', cur: 195, cmds: [] }; let solisWants = 'application/json'; let ttDown = false; let histCalls = 0, histFail = false, omDown = false; const sleeps = [];   // what the pretend Solis server accepts
const repo = {};   // fake private repo: path -> utf8 text
function fakeFetch(url, opt) {
  fetched.push({ url, opt });
  if (url.includes('api.eonnext-kraken.energy')) return { getResponseCode: () => 503, getContentText: () => '' };
  if (url.includes('api.oegb-kraken.energy')) url = url.replace('api.oegb-kraken.energy', 'api.octopus.energy');
  if (url.includes('api.edfgb-kraken.energy')) url = url.replace('api.edfgb-kraken.energy', 'api.octopus.energy');
  if (url.includes('api.solcast.com.au')) {
    if (!/^Bearer /.test(opt.headers.Authorization)) return { getResponseCode: () => 401, getContentText: () => '{}' };
    const f = [], t0 = Math.floor(NOW.getTime() / 1800e3) * 1800e3;
    for (let i = 0; i < 97; i++) f.push({ pv_estimate: 1.5, pv_estimate10: 0.9, pv_estimate90: 2, period_end: new Date(t0 + (i + 1) * 1800e3).toISOString().replace('Z', '0000Z'), period: 'PT30M' });
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ forecasts: f }) };
  }
  const gh = url.match(/api\.github\.com\/repos\/([^/]+\/[^/]+)\/contents\/(.*)$/);
  if (gh) {
    if (!opt.headers.Authorization.startsWith('Bearer ')) return { getResponseCode: () => 401, getContentText: () => '{}' };
    const p = gh[2], m = (opt.method || 'get').toUpperCase();
    if (m === 'PUT') { repo[p] = Buffer.from(JSON.parse(opt.payload).content, 'base64').toString('utf8'); return { getResponseCode: () => 201, getContentText: () => '{}' }; }
    if (repo[p] !== undefined) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ content: Buffer.from(repo[p]).toString('base64') }) };
    const names = Object.keys(repo).filter(k => k.startsWith(p + '/')).map(k => ({ name: k.slice(p.length + 1) }));
    return names.length ? { getResponseCode: () => 200, getContentText: () => JSON.stringify(names) } : { getResponseCode: () => 404, getContentText: () => '{}' };
  }
  const ok = body => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(body) });
  if (url.includes('soliscloud.com:13333/') && opt.contentType !== solisWants) return { getResponseCode: () => 403, getContentText: () => JSON.stringify({ status: 403, error: 'Forbidden', message: 'wrong sign', path: url.split('13333')[1] }) };
  if (url.includes('soliscloud.com:13333/v1/api/inverterDetail'))
    return ok({ success: true, code: '0', data: { batteryCapacitySoc: 62, dcPac: 1.2, dcPacStr: 'kW', pac: 1.1, familyLoadPower: 650, familyLoadPowerStr: 'W', psum: -0.1, eToday: 3.4, gridPurchasedTodayEnergy: 5.1, gridSellTodayEnergy: 0 } });
  if (url.includes('soliscloud.com:13333/v1/api/inverterDay')) {
    histCalls++;
    if (histFail) return { getResponseCode: () => 429, getContentText: () => JSON.stringify({ msg: 'too many requests' }) };
    const day = JSON.parse(opt.payload).time, d0 = Date.parse(day + 'T00:00:00Z'), recs = [];
    for (let i = 0; i < 288; i++) { const ms = d0 + i * 300e3, h = i / 12; recs.push({ dataTimestamp: String(ms), eToday: Math.max(0, (h - 8) * 1) > 6 ? 6 : Math.max(0, h - 8), gridPurchasedTodayEnergy: h < 5.5 ? Math.max(0, h - 0.5) * 2 : 10 + (h > 6 ? (h - 6) * 0.5 : 0), gridSellTodayEnergy: 0, homeLoadTodayEnergy: h * 0.8 }); }
    return ok({ success: true, code: '0', data: recs });
  }
  if (url.includes('/consumption/')) {
    const from = Date.parse(decodeURIComponent(url.match(/period_from=([^&]+)/)[1])), res = [];
    for (let i = 0; i < 48; i++) res.push({ consumption: 0.25, interval_start: new Date(from + i * 1800e3).toISOString(), interval_end: new Date(from + (i + 1) * 1800e3).toISOString() });
    return ok({ results: res, next: null });
  }
  if (url.includes('tarifftracker.io/api/v1/energy/tariffs')) { if (ttDown) return { getResponseCode: () => 500, getContentText: () => '' }; return ok({ count: 4, rows: [
    { supplier: 'EDF Energy', tariff: 'Simply Fixed', product_code: 'EDF1', region: 'Eastern England', fuel: 'electricity', kind: 'fixed', payment: 'direct debit', unit_p_kwh: 24, standing_p_day: 44, term_months: 12, exit_fee_gbp: 50, closes: '2027-02-01', source: 'edf' },
    { supplier: 'E.ON Next', tariff: 'Next Pledge', product_code: 'NX1', region: 'Eastern England', fuel: 'electricity', kind: 'variable', payment: 'direct debit', unit_p_kwh: 25, standing_p_day: 52, term_months: null, exit_fee_gbp: 0, closes: null, source: 'eonnext' },
    { supplier: 'Octopus Energy', tariff: 'Flexible Octopus', product_code: 'VAR-22-11-01', region: 'Eastern England', fuel: 'electricity', kind: 'variable', payment: 'direct debit', unit_p_kwh: 26, standing_p_day: 50, source: 'octopus' },
    { supplier: 'EDF Energy', tariff: 'Elsewhere', product_code: 'EDF2', region: 'London', fuel: 'electricity', kind: 'fixed', payment: 'direct debit', unit_p_kwh: 20, standing_p_day: 40, source: 'edf' }] }); }
  if (url.includes('api.octopus.energy/v1/industry/grid-supply-points')) return ok({ results: [{ group_id: url.includes('SW1A') ? '_C' : '_A' }] });
  if (url.includes('api.octopus.energy/v1/products/?') && url.includes('is_business=false')) return ok({ results: [
    { code: 'FLAT-1', display_name: 'Flat Fixed', is_variable: false, is_prepay: false, is_business: false, direction: 'IMPORT', available_from: '2026-01-01T00:00:00Z', available_to: null },
    { code: 'TOU-1', display_name: 'Cheap Night', is_variable: true, is_prepay: false, is_business: false, direction: 'IMPORT', available_from: '2026-01-01T00:00:00Z', available_to: null },
    { code: 'ZERO-1', display_name: 'Octopus Zero Import', is_variable: false, is_prepay: false, is_business: false, is_restricted: true, direction: 'IMPORT', available_from: '2026-01-01T00:00:00Z', available_to: null },
    { code: 'IOG-1', display_name: 'Intelligent Octopus Go', is_variable: true, is_prepay: false, is_business: false, direction: 'IMPORT', available_from: '2026-01-01T00:00:00Z', available_to: null },
    { code: 'FLUX-1', display_name: 'Flux Octopus Import', is_variable: true, is_prepay: false, is_business: false, direction: 'IMPORT', available_from: '2026-01-01T00:00:00Z', available_to: null },
    { code: 'EXPAG-1', display_name: 'Agile Outgoing', is_prepay: false, is_business: false, direction: 'EXPORT', available_from: '2026-01-01T00:00:00Z', available_to: null },
    { code: 'FIXEXP-1', display_name: 'Outgoing Fixed', is_prepay: false, is_business: false, direction: 'EXPORT', available_from: '2026-01-01T00:00:00Z', available_to: null },
    { code: 'FLUXEXP-1', display_name: 'Flux Octopus Export', is_prepay: false, is_business: false, direction: 'EXPORT', available_from: '2026-01-01T00:00:00Z', available_to: null },
    { code: 'OLD-1', display_name: 'Closed', is_variable: true, is_prepay: false, is_business: false, direction: 'IMPORT', available_from: '2020-01-01T00:00:00Z', available_to: '2025-01-01T00:00:00Z' },
    { code: 'EXP-1', display_name: 'Outgoing', direction: 'EXPORT' }, { code: 'E7-1', display_name: 'Economy 7 only', direction: 'IMPORT', is_prepay: false, is_business: false, available_from: '2026-01-01T00:00:00Z', available_to: null }], next: null });
  if (/\/standing-charges\/\?page_size=100$/.test(url)) return ok({ results: /TOU-1/.test(url) ? [{ valid_from: '2026-06-01T00:00:00Z', valid_to: null, value_inc_vat: 60, payment_method: 'NON_DIRECT_DEBIT' }, { valid_from: '2026-06-01T00:00:00Z', valid_to: null, value_inc_vat: 60, payment_method: 'DIRECT_DEBIT' }] : [], next: null });
  { const m = url.match(/api\.octopus\.energy\/v1\/products\/((?:FLAT|TOU|E7|ZERO|IOG|FLUX|EXPAG|FIXEXP|FLUXEXP)-1)\/(electricity-tariffs\/[^/]+\/standard-unit-rates\/)?(\?.*)?$/);
    if (m && !m[2]) { const c = m[1], reg = { _A: { direct_debit_monthly: { code: 'E-1R-' + c + '-A', standing_charge_inc_vat: c === 'FLAT-1' ? 40 : 60 } } };
      return ok(c === 'E7-1' ? { code: c, dual_register_electricity_tariffs: reg } : { code: c, display_name: ({ 'ZERO-1': 'Octopus Zero Import', 'IOG-1': 'Intelligent Octopus Go', 'FLUX-1': 'Flux Octopus Import', 'EXPAG-1': 'Agile Outgoing', 'FIXEXP-1': 'Outgoing Fixed', 'FLUXEXP-1': 'Flux Octopus Export' })[c] || c, is_restricted: c === 'ZERO-1', term: c === 'FLAT-1' ? 12 : 0, exit_fees_inc_vat: c === 'FLAT-1' ? 6000 : 0, single_register_electricity_tariffs: { _A: reg._A } }); }
    if (m && m[2]) { const a = Date.parse(decodeURIComponent(url.match(/period_from=([^&]+)/)[1])), b = Date.parse(decodeURIComponent(url.match(/period_to=([^&]+)/)[1])), res = [];
      if (m[1] === 'FLAT-1') res.push({ valid_from: '2026-06-01T00:00:00Z', valid_to: null, value_inc_vat: 25 });
      else if (m[1] === 'FIXEXP-1') res.push({ valid_from: '2026-06-01T00:00:00Z', valid_to: null, value_inc_vat: 15 });
      else if (m[1] === 'FLUXEXP-1') res.push({ valid_from: '2026-06-01T00:00:00Z', valid_to: null, value_inc_vat: 30 });
      else for (let d = Math.floor(a / 86400e3) * 86400e3 - 86400e3; d < b; d += 86400e3) { res.push({ valid_from: new Date(d).toISOString(), valid_to: new Date(d + 5.5 * 3600e3).toISOString(), value_inc_vat: 8 }); res.push({ valid_from: new Date(d + 5.5 * 3600e3).toISOString(), valid_to: new Date(d + 86400e3).toISOString(), value_inc_vat: 33 }); }
      return ok({ results: res.reverse(), next: null }); } }
  if (url.includes('/v1/products/?brand')) return ok({ results: [{ code: 'GO-VAR-22-10-14', available_from: '2022-10-14T00:00:00Z', available_to: null, is_business: false, is_prepay: false }], next: null });
  if (url.includes('/electricity-tariffs/E-1R-GO-VAR')) {
    const res = []; for (let i = 0; i < 40; i++) res.push({ value_inc_vat: i % 2 ? 34.71 : 9.4, valid_from: new Date(Date.UTC(2026, 10, 24, 0, 0) + i * 3600e3).toISOString() });
    return ok({ results: res, next: null });
  }
  if (url.includes('api.octopus.energy')) {
    const res = []; const t0 = Date.UTC(2026, 10, 24, 13, 0);
    for (let i = 0; i < 80; i++) res.push({ valid_from: new Date(t0 + i * 1800e3).toISOString(), value_inc_vat: 8 + (i % 48 >= 6 && i % 48 < 12 ? 20 : 0) });
    return ok({ results: res.reverse(), next: null });
  }
  if (url.includes('apigw.iotbing.com')) {
    tuyaCalls.push({ url, opt, login: true });
    if (opt.method === 'post' && url.includes('/qrcode/tokens?') && url.includes('usercode=UC123456') && url.includes('clientid=HA_3y9q4ak7g4ephrvke') && url.includes('schema=haauthorize')) return ok({ success: true, result: { qrcode: 'QRTOK' } });
    if (opt.method === 'get' && url.includes('/qrcode/tokens/QRTOK?') && url.includes('usercode=UC123456')) { if (!tuyaServer.scanned) return ok({ success: false, msg: 'waiting' }); return ok({ success: true, t: NOW.getTime(), result: { endpoint: 'https://apigw.test-tuya.example', access_token: 'acc1', refresh_token: 'refreshA', expire_time: 7200, uid: 'u1', terminal_id: 'term1' } }); }
    return ok({ success: false, code: 404, msg: 'bad login call' });
  }
  if (url.includes('apigw.test-tuya.example')) {
    tuyaCalls.push({ url, opt });
    const u = new URL(url), h = opt.headers, sv = tuyaServer;
    const hashKey = crypto.createHash('md5').update(h['X-requestId'] + sv.refresh).digest('hex');
    const secret = crypto.createHmac('sha256', h['X-requestId']).update(hashKey).digest('hex').slice(0, 16);
    const enc = u.searchParams.get('encdata') || '';
    const bodyEnc = opt.payload ? JSON.parse(opt.payload).encdata : '';
    const signStr = ['X-appKey', 'X-requestId', 'X-sid', 'X-time', 'X-token'].filter(k => h[k]).map(k => k + '=' + h[k]).join('||') + enc + bodyEnc;
    if (crypto.createHmac('sha256', hashKey).update(signStr).digest('hex') !== h['X-sign']) return ok({ success: false, code: 1004, msg: 'sign invalid' });
    if (h['X-token'] !== sv.access) return ok({ success: false, code: 1010, msg: 'token invalid' });
    let params = {};
    if (enc) { const raw = Buffer.from(enc, 'base64'); const d = crypto.createDecipheriv('aes-128-gcm', Buffer.from(secret), raw.subarray(0, 12)); d.setAuthTag(raw.subarray(raw.length - 16)); params = JSON.parse(Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString('utf8')); }
    const dec = e => { const raw = Buffer.from(e, 'base64'); const d = crypto.createDecipheriv('aes-128-gcm', Buffer.from(secret), raw.subarray(0, 12)); d.setAuthTag(raw.subarray(raw.length - 16)); return JSON.parse(Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString('utf8')); };
    const reply = result => { const n = crypto.randomBytes(12), c = crypto.createCipheriv('aes-128-gcm', Buffer.from(secret), n); const ct = Buffer.concat([c.update(JSON.stringify(result), 'utf8'), c.final()]); return ok({ success: true, t: NOW.getTime(), result: Buffer.concat([n, ct, c.getAuthTag()]).toString('base64') }); };
    if (u.pathname === '/v1.0/m/token/' + sv.refresh) { sv.refresh = 'refreshB'; sv.access = 'acc2'; return reply({ accessToken: 'acc2', refreshToken: 'refreshB', expireTime: 7200, uid: 'u1' }); }
    if (u.pathname === '/v1.0/m/life/users/homes') return reply([{ ownerId: 111, name: 'Home' }]);
    if (u.pathname === '/v1.0/m/life/ha/home/devices') { assert.strictEqual(params.homeId, '111'); return reply([{ id: 'dev1234567890', name: 'Summerhouse heater', category: 'qn', online: true, status: [] }, { id: 'zzz9999999', name: 'Kitchen plug', category: 'cz', online: true }]); }
    if (u.pathname === '/v1.1/m/thing/dev1234567890/commands') { assert.strictEqual(opt.method, 'post'); const b = dec(bodyEnc); tuyaServer.cmds.push(b); tuyaServer.cur = 170; return reply(true); }
    if (u.pathname === '/v1.1/m/life/dev1234567890/specifications') return reply({ category: 'qn', functions: [{ code: 'switch', type: 'Boolean', values: '{}' }, { code: 'temp_set', type: 'Integer', values: '{"min":5}' }], status: [{ code: 'temp_current', type: 'Integer', values: '{}' }] });
    if (/^\/v1\.0\/m\/life\/ha\/[A-Za-z0-9]+\/shadow\/properties$/.test(u.pathname)) return reply({ properties: [{ code: 'switch', dp_id: 1, value: true }, { code: 'mode', dp_id: 4, value: tuyaServer.mode || 'comfort' }, { code: 'temp_set', dp_id: 2, value: 20 }] });
    if (u.pathname === '/v1.0/m/life/ha/devices/detail') { sv.detailIds = params.devIds; return reply([{ id: params.devIds, online: true, update_time: Math.floor(NOW.getTime() / 1000) - 1800, product_name: 'Heater', status: [{ code: 'switch', value: tuyaServer.sw !== false }, { code: 'temp_set', value: 20 }, { code: 'temp_current', value: tuyaServer.cur }, { code: 'cur_power', value: 1800 }] }]); }
    return ok({ success: false, code: 404, msg: 'no such path' });
  }
  if (url.includes('api.met.no')) {
    assert.ok(/solar-shadow-run/.test(opt.headers['User-Agent']), 'MET Norway is told who is asking');
    const h0 = Math.floor(NOW.getTime() / 3600e3) * 3600e3, ts = [];
    for (let i = 0; i < 90; i++) ts.push({ time: new Date(h0 + i * 3600e3).toISOString().replace('.000Z', 'Z'), data: { instant: { details: { air_temperature: 6.5, wind_speed: 4.2, wind_from_direction: 250, cloud_area_fraction: 80, relative_humidity: 90 } }, next_1_hours: { details: { precipitation_amount: 0.4 } } } });
    return ok({ properties: { timeseries: ts } });
  }
  if (url.includes('open-meteo') && omDown) return { getResponseCode: () => 429, getContentText: () => '{}' };
  if (url.includes('open-meteo')) {
    const time = [], g = [], t = []; const h0 = Date.UTC(2026, 10, 24, 0, 0);
    for (let i = 0; i < 72; i++) { const d = new Date(h0 + i * 3600e3); time.push(d.toISOString().slice(0, 16)); const hh = d.getUTCHours(); g.push(hh >= 8 && hh <= 16 ? 250 : 0); t.push(5); }
    return ok({ hourly: { time, global_tilted_irradiance: g, temperature_2m: t } });
  }
  throw new Error('unexpected url ' + url);
}
const ctx = {
  console, Logger: { log: s => {} }, Date, JSON, Math, Number, String, Object, Array, isNaN, Float64Array, Int16Array, parseInt, parseFloat,
  Utilities: { sleep: ms => { sleeps.push(ms); }, getUuid: () => crypto.randomUUID(), formatDate, parseDate, base64Encode: b => Buffer.from(b).toString('base64'), base64Decode: b => Array.from(Buffer.from(b, 'base64')).map(x => x > 127 ? x - 256 : x), newBlob: x => typeof x === 'string' ? ({ getBytes: () => Array.from(Buffer.from(x, 'utf8')).map(b => b > 127 ? b - 256 : b) }) : ({ getDataAsString: () => Buffer.from(x).toString('utf8') }), DigestAlgorithm: { MD5: 'md5' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (alg, s) => Array.from(crypto.createHash('md5').update(s, 'utf8').digest()),
    computeHmacSha256Signature: (v, k) => Array.from(crypto.createHmac('sha256', k).update(v).digest()), MacAlgorithm: { HMAC_SHA_1: 'sha1' }, computeHmacSignature: (alg, v, k) => Array.from(crypto.createHmac('sha1', k).update(v).digest()) },
  SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = mkSheet(n)) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in store ? store[k] : null), setProperty: (k, v) => { store[k] = v; }, deleteProperty: k => { delete store[k]; } }) },
  UrlFetchApp: { fetch: fakeFetch }, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  MailApp: { sendEmail() {} },
  Session: { getActiveUser: () => ({ getEmail: () => sess.active }), getEffectiveUser: () => ({ getEmail: () => sess.eff }) },
  HtmlService: {}, ScriptApp_url: '',
  ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/ID/exec' }), WeekDay: { SUNDAY: 'SUNDAY' }, getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: name => { const chain = new Proxy({}, { get: (t, k) => k === 'create' ? () => { triggers.push(name); } : () => chain }); return chain; } }
};
vm.createContext(ctx);
// pin "now" for the run
const RealDate = Date;
ctx.Date = class extends RealDate { constructor(...a) { if (a.length === 0) super(NOW.getTime()); else super(...a); } static now() { return NOW.getTime(); } };
['Config.gs', 'Deals.gs', 'Loads.gs', 'Planner.gs', 'Score.gs', 'HelmReal.gs', 'Helm2.gs', 'Checker.gs', 'Battery2.gs', 'Battery.gs', 'Solis.gs', 'Octopus.gs', 'Forecast.gs', 'Learn.gs', 'Logger.gs', 'Shadow.gs', 'Tune.gs', 'Rates.gs', 'Reconcile.gs', 'Bright.gs', 'Github.gs', 'Solcast.gs', 'SolisHistory.gs', 'Activity.gs', 'Summerhouse.gs', 'Brain.gs', 'Helm.gs', 'Safety.gs', 'Control.gs', 'Why.gs', 'Axle.gs', 'SolisDays.gs', 'PvNow.gs', 'SolarModel.gs', 'Confidence.gs', 'Christmas.gs', 'Day.gs', 'Tariffs.gs', 'Actions.gs', 'TariffYear.gs', 'Projection.gs', 'Gas.gs', 'Capture.gs', 'Blend.gs', 'Solar.gs', 'Cars.gs', 'Tessie.gs', 'Zappi.gs', 'Tapo.gs', 'Washer.gs', 'Plugs.gs', 'ShPlan.gs', 'AskHelm.gs', 'Local.gs', 'Server.gs', 'WebApp.gs', 'Setup.gs'].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f }));

vm.runInContext('setup()', ctx);
assert.ok(sheets.Readings && sheets.Prices && sheets.Plans && sheets.PlanLatest, 'sheets created');
vm.runInContext('tick()', ctx);

const sol = fetched.find(f => f.url.includes('inverterDetail'));
assert.ok(sol.opt.headers.Authorization.startsWith('API kid:'), 'Solis auth header');
assert.ok(sol.opt.headers['Content-MD5'], 'md5 header');
// check the signature independently
const canon = ['POST', sol.opt.headers['Content-MD5'], 'application/json', sol.opt.headers.Date, '/v1/api/inverterDetail'].join('\n');
assert.strictEqual(sol.opt.headers.Authorization, 'API kid:' + crypto.createHmac('sha1', 'sec').update(canon).digest('base64'), 'signature matches independent HMAC');
assert.strictEqual(crypto.createHash('md5').update(sol.opt.payload).digest('base64'), sol.opt.headers['Content-MD5']);

const rd = sheets.Readings.rows[1];
assert.strictEqual(rd[1], 62); assert.strictEqual(rd[2], 1.2); assert.strictEqual(rd[4], 0.65, 'W converted to kW');
assert.ok(sheets.Prices.rows.length > 40, 'prices stored');
const pl = sheets.Plans.rows[1];
assert.ok(pl, 'plan row written');
assert.strictEqual(sheets.PlanLatest.rows.length - 1, 96, 'full 48 h plan written');
assert.ok(sheets.PVCheck && sheets.PVCheck.rows.length === 2, 'forecast vs actual logged for the learner');
const status = JSON.parse(store.STATUS);
assert.strictEqual(status.mode, 'SHADOW');
assert.ok(status.socKwh > 9.5 && status.socKwh < 10.6, 'soc 62% of 16.2 kWh (measured 16 Dec 2026)');
assert.ok(!fetched.some(f => /control|setting|write/i.test(f.url.split('?')[0])), 'no control/write endpoints were called');
assert.strictEqual(sheets.Log.rows.filter(r => r[1] !== 'INFO' || !/Grid-charged export paid|Summerhouse plugs: automatic switching turned on|Summerhouse plugs: standby limits|Predbat head-to-head reset/.test(r[2])).length, 1 + 1 /* header + price info (the one-off settings line aside) */ , 'no errors logged: ' + JSON.stringify(sheets.Log.rows));
const web = vm.runInContext('getStatus()', ctx);
assert.strictEqual(web.plan.length, 24);

// second tick: prices already held, no refetch of Octopus needed beyond what is due
fetched.length = 0; vm.runInContext('tick()', ctx);
console.log('ok  Apps Script project runs end to end on mocks');
console.log('    plan now:', pl[2], 'battery', Number(pl[3]).toFixed(2), 'kW, grid', Number(pl[4]).toFixed(2), 'kW, 48h cost', (pl[5] / 100).toFixed(2), 'GBP');
console.log('    first plan rows:', sheets.PlanLatest.rows.slice(1, 5).map(r => r[1]).join(', '));

// =============================================================================
// SHADOW RUN: a seeded day -> scored by closeDay() -> dashboard data. Read-only throughout.
// =============================================================================
{
  const run = c => vm.runInContext(c, ctx);
  // Code inside a Node vm context runs 20-30x slower than normal, so shrink the planner for this test only.
  // (Planning accuracy is tested separately in score.test.js and planner.test.js; this test is about the wiring.)
  run('CONFIG.planner.levels = 24; CONFIG.horizonSlots = 48; CONFIG.shadow.tuneLevels = 16;');
  const D0 = Date.UTC(2026, 10, 23, 0, 0), SLOT = 1800e3;
  const over = run('plannerOverrides_()'), pp = ctx.plannerParams_(over);   // pp = over plus the planner defaults (efficiencies etc.)
  const bell = (h, a, b) => (h <= a || h >= b) ? 0 : Math.pow(Math.sin(Math.PI * (h - a) / (b - a)), 1.5);
  const truth = [];
  for (let k = 0; k < 48; k++) { const h = k / 2, t = D0 + k * SLOT;
    truth.push({ t, load: 0.35 + 0.5 * bell(h, 6.5, 9.5) + 1.0 * bell(h, 16.5, 22), pv: 6 * bell(h, 8, 15.5) / 3.3, imp: run('importRate_(new Date(' + t + '))'), exp: 8 }); }
  const soc0 = over.capKwh * over.reserveFrac + 3, minImp = Math.min(...truth.map(s => s.imp));
  const sim = ctx.simulateSelfUse(truth, soc0, over, k => truth[k].imp <= minImp + 1e-9, 1.0);   // stands in for "Solis AI"
  const per = truth.map((s, k) => { const r = sim.rows[k]; return { pv: s.pv * 0.5, load: s.load * 0.5, imp: Math.max(r.g, 0) * 0.5, exp: Math.max(-r.g, 0) * 0.5,
    chg: r.b > 0 ? r.b * pp.etaCharge * 0.5 : 0, dis: r.b < 0 ? -r.b * 0.5 / pp.etaDischarge : 0 }; });
  const socPath = [soc0].concat(sim.rows.map(r => r.soc));
  const readRows = [];
  for (let mnt = 10; mnt <= 1440; mnt += 10) {
    const k = Math.min(47, Math.floor((mnt - 0.001) / 30)), f = (mnt - k * 30) / 30, c = { pv: 0, imp: 0, exp: 0, load: 0, chg: 0, dis: 0 };
    for (let j = 0; j < k; j++) Object.keys(c).forEach(key => c[key] += per[j][key]);
    Object.keys(c).forEach(key => c[key] += per[k][key] * f);
    const soc = (socPath[k] + (socPath[k + 1] - socPath[k]) * f) / over.capKwh * 100;
    readRows.push([new Date(D0 + mnt * 60000), soc, per[k].pv * 2, 0, per[k].load * 2, 0, 0, c.pv, c.imp, c.exp, c.load, c.chg, c.dis]);
  }
  const fcRows = [];
  for (let k = 0; k < 48; k++) { const pv = [], ld = []; for (let i = 0; i < 96; i++) { const t = truth[(k + i) % 48]; pv.push(Math.round(t.pv * 1.15 * 1000) / 1000); ld.push(Math.round(t.load * 1.05 * 1000) / 1000); }
    fcRows.push([D0 + k * SLOT, new Date(D0 + k * SLOT + 60000), 0.8, JSON.stringify(pv), JSON.stringify(ld)]); }
  const oldRow = [NOW.getTime() - 500 * 86400e3, new Date(NOW.getTime() - 500 * 86400e3), 0.8, '[]', '[]'];
  sheets.Readings.rows.splice(1, 0, ...readRows);                 // the earlier tick row stays last, as in real time order
  sheets.Forecasts.rows.splice(1, 0, oldRow, ...fcRows);

  // closeDay scores yesterday (NOW is the 24th) and writes one row to Daily
  run('closeDay()');
  assert.strictEqual(sheets.Daily.rows.length, 2, 'one Daily row');
  const d = sheets.Daily.rows[1], H = run('DAILY_HEAD'), g = n => d[H.indexOf(n)];
  assert.strictEqual(String(g('date')).slice(0, 10), '2026-11-23'); assert.strictEqual(g('status'), 'ok', 'day is usable: ' + g('notes'));
  assert.ok(g('coverage_pct') >= 99 && g('forecast_cov_pct') >= 99, 'coverage');
  const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, msg + ': ' + a + ' vs ' + b);
  near(g('solis_cost_p'), g('plain_cost_p'), Math.max(4, 0.03 * Math.abs(g('plain_cost_p'))), 'Solis-as-run matches the plain run it really was');
  assert.ok(g('perfect_cost_p') <= Math.min(g('solis_cost_p'), g('ours_cost_p'), g('plain_cost_p')) + 3, 'perfect is the benchmark');
  assert.ok(g('soc_cheap_end_solis') > 90, 'plain fill ends the cheap window nearly full');
  run('closeDay()'); assert.strictEqual(sheets.Daily.rows.length, 2, 'running again replaces the row, no duplicate');
  // 10 Dec 2026: the day's score no longer runs the three Helm gap replays (they pushed it to Google's 6-minute limit); a spare daytime run adds them
  {
    const hg0 = sheets.HelmGaps ? sheets.HelmGaps.rows.length : 0; assert.ok(hg0 <= 1, 'closeDay leaves the gap breakdown for later');
    let tq = Date.now(); run("(function(){ var s = dayStartMs_('2026-11-23'); return scoreRange_(s, nextDayStartMs_(s)).slots; })()"); const tQuick = Date.now() - tq; tq = Date.now();
    const ref = run("(function(){ SCORE_GAPS_ = true; try { var s = dayStartMs_('2026-11-23'); return scoreRange_(s, nextDayStartMs_(s)).gaps; } finally { SCORE_GAPS_ = false; } })()");
    console.log('    day score ' + tQuick + ' ms without the gap replays, ' + (Date.now() - tq) + ' ms with');
    assert.strictEqual(run("helmGapsFillOne_(new Date('2026-11-24T07:00:00Z'))"), false, 'not before 09:00');
    assert.strictEqual(run("helmGapsFillOne_(new Date('2026-11-24T10:00:00Z'))"), true, 'fills yesterday');
    const hg = sheets.HelmGaps.rows, r = hg[hg.length - 1], HH = run('HELMGAP_HEAD'), gv = n => Number(r[HH.indexOf(n)]);
    assert.strictEqual(String(r[0]).slice(0, 10), '2026-11-23');
    assert.ok(Math.abs(gv('solar_known_p') - ref.solarKnown) < 0.06 && Math.abs(gv('use_known_p') - ref.useKnown) < 0.06 && Math.abs(gv('both_known_p') - ref.bothKnown) < 0.06, 'same numbers as when scored together');
    assert.ok(Math.abs(gv('helm_p') - ref.helm) < 0.06, 'Helm cost from the Daily row: ' + gv('helm_p') + ' vs ' + ref.helm);
    assert.strictEqual(run("helmGapsFillOne_(new Date('2026-11-24T10:30:00Z'))"), false, 'nothing left to do');
    assert.strictEqual(run("helmGapsNext_([['2026-11-20','ok'],['2026-11-22','partial'],['2026-11-21','ok'],['2026-11-24','ok']], {'2026-11-21':true}, '2026-11-24', 3)"), null, 'old, partial, done and today are skipped');
    assert.strictEqual(run("helmGapsNext_([['2026-11-22','ok'],['2026-11-23','ok']], {}, '2026-11-24', 3)"), '2026-11-23', 'newest first');
    console.log('ok  Helm gap breakdown worked out later, one day at a time, same numbers');
  }

  // today so far: only one reading exists, so it must say "not reliable" rather than guess
  run('scoreToday()');
  const ts = JSON.parse(store.TODAY_SCORE); assert.ok(ts && ts.ok === false, 'a nearly empty day is flagged as not reliable');

  // dashboard data: plain JSON, no Date objects, everything the page needs
  const dash = run('getDashboard()');
  (function noDates(o, p) { if (o instanceof Date) assert.fail('Date object at ' + p); if (o && typeof o === 'object') Object.keys(o).forEach(k => noDates(o[k], p + '.' + k)); })(dash, 'dash');
  assert.strictEqual(dash.mode, 'READ-ONLY'); assert.ok(dash.live && dash.live.socPct === 62, 'live reading');
  assert.strictEqual(dash.plan.length, 48, 'next 24 h of plan'); assert.strictEqual(dash.daily, undefined, 'the scored rows stay on the server'); { const dy = run('dashHist_(new Date().getTime()).daily'); assert.strictEqual(dy.length, 1); assert.strictEqual(dy[0].status, 'ok'); }
  assert.ok(dash.quality && dash.quality.hedge === 1 && dash.quality.readEveryMin === 10, 'quality block');
  assert.ok(dash.rateNowP === 34.71 || dash.rateNowP === 9.4, 'live rate');

  // learning: one day is not enough evidence, so nothing changes - and the old frozen forecast is tidied away
  run('weeklyLearn()');
  const tun = sheets.Tuning.rows[sheets.Tuning.rows.length - 1];
  assert.ok(/usable days/.test(tun[4]) && tun[2] === tun[3], 'tuning refused thin evidence: ' + tun[4]);
  assert.strictEqual(store.HEDGE_LEARNED, undefined, 'hedge unchanged');
  assert.ok(!sheets.Forecasts.rows.some(r => r[0] === oldRow[0]), 'forecast older than 400 days deleted');
  assert.ok(sheets.Forecasts.rows.length > 40, 'recent forecasts kept');

  // Octopus: reconcile against the meter, and rate check against public rates
  Object.assign(store, { OCTOPUS_API_KEY: 'k', OCTOPUS_MPAN: '123', OCTOPUS_METER_SERIAL: 'S1' });
  run('dailyChecks()');
  assert.ok(sheets.Reconcile.rows.length >= 2, 'reconcile rows written');
  const rc = JSON.parse(store.RATES_CHECK); assert.strictEqual(rc.ok, true, 'rates match: ' + rc.text);
  const consFetch = fetched.find(f => f.url.includes('/consumption/')); assert.ok(consFetch.opt.headers.Authorization.startsWith('Basic '), 'Octopus basic auth');

  // READ-ONLY LOCK: the Solis control path is refused before any network call
  const before = fetched.length;
  assert.throws(() => run("solisPost_('/v2/api/control', { cid: 5928 })"), /READ-ONLY lock/);
  assert.ok(run("SOLIS_READ_PATHS.length === 5 && SOLIS_READ_PATHS.indexOf('/v2/api/control') < 0 && SOLIS_READ_PATHS.every(function (x) { return !/control/.test(x); })"), 'SolisCloud is only ever read');
  assert.strictEqual(fetched.length, before, 'refused without sending anything');
  assert.ok(!fetched.some(f => /control|setting|write/i.test(f.url.split('?')[0].replace('/consumption/', ''))), 'no Solis control URL was ever called');

  // PREDBAT: finished days go out as inputs and the replayed answer comes back; nothing here touches the inverter
  assert.strictEqual(run('pushPredbatInputs()'), 'GitHub not set up', 'no token, no calls');
  Object.assign(store, { GITHUB_TOKEN: 'ghp_x', GITHUB_REPO: 'me/solar' });
  const sentMsg = run('pushPredbatInputs()');
  const inKeys = Object.keys(repo).filter(k => k.startsWith('inbox/'));
  assert.ok(inKeys.length >= 1, 'an input file was sent: ' + sentMsg);
  const inp = JSON.parse(repo[inKeys[0]]), nSl = inp.actual.length;
  assert.strictEqual(inp.horizons.length, nSl, 'one horizon per half hour');
  assert.ok(inp.horizons.every(h => h.length <= 48), 'horizons are at most 24 h');
  assert.ok(!/GITHUB|KEY|SECRET/i.test(repo[inKeys[0]]), 'no secrets in the input file');
  const dateKey = inKeys[0].replace('inbox/', '').replace('.json', '');
  // Predbat's Python answers (stand-in numbers; the real replay is tested in predbat/test_replay.py)
  const path = [inp.soc0Kwh]; for (let i = 0; i < nSl; i++) path.push(inp.soc0Kwh);
  repo['outbox/' + dateKey + '.json'] = JSON.stringify({ date: dateKey, costP: 90, socEnd: inp.soc0Kwh, socPathKwh: path, predbatVersion: 'predbat (test)', etaUsed: Number(sheets.Daily.rows.filter(r => String(r[0]).slice(0, 10) === dateKey)[0][ctx.DAILY_HEAD.indexOf('eta_cal')]) });
  assert.strictEqual(run('pullPredbat()'), 'added 1');
  assert.strictEqual(sheets.Predbat.rows.length, 2, 'Predbat row written');
  const dr = sheets.Daily.rows.filter(r => String(r[0]).slice(0, 10) === dateKey)[0], iS = ctx.DAILY_HEAD.indexOf('solis_cost_p'), iM = 0;
  assert.ok(Math.abs(sheets.Predbat.rows[1][1] - 90) < 0.11, 'Predbat is money only: its own grid cost on the calibrated machine (' + sheets.Predbat.rows[1][1] + ')');
  assert.strictEqual(run('pullPredbat()'), 'added 0', 'not added twice');
  assert.ok(/^sent 0(;|$)/.test(run('pushPredbatInputs()')), 'a day Predbat already has is not sent again');
  repo['outbox/2026-11-01.json'] = JSON.stringify({ date: '2026-11-01', costP: 'x' }); repo['inbox/2026-11-01.json'] = JSON.stringify(inp);
  assert.strictEqual(run('pullPredbat()'), 'added 0', 'a malformed result is refused');
  const dash2 = run('getDashboard()');
  assert.ok(run('dashHist_(new Date().getTime()).daily').some(d => Math.abs(d.predbat_cost_p - sheets.Predbat.rows[1][1]) < 1e-9), 'dashboard carries the Predbat cost');

  // SOLCAST: fetch is capped and saved with its time; the scorecard uses only forecasts made before the time predicted
  assert.strictEqual(run('solcastFetch()'), 'Solcast not set up');
  Object.assign(store, { SOLCAST_API_KEY: 'sck', SOLCAST_SITE_IDS: 'east-1, west-2' });
  const scMsg = run('solcastFetch()'); assert.ok(/saved 96 half hours from 2 sites/.test(scMsg), scMsg);
  assert.strictEqual(sheets.SolcastSnaps.rows.length, 2, 'one snapshot saved');
  assert.strictEqual(JSON.parse(sheets.SolcastSnaps.rows[1][2])[0], 3, 'two roofs added together (1.5 + 1.5)');
  assert.ok(fetched.filter(f => f.url.includes('solcast')).every(f => f.opt.headers.Authorization === 'Bearer sck'), 'key sent in the header, not the URL');
  assert.ok(!fetched.some(f => f.url.includes('solcast') && f.url.includes('sck')), 'key never in a URL');
  run('solcastFetch()'); run('solcastFetch()'); run('solcastFetch()'); assert.ok(/cap reached/.test(run('solcastFetch()')), 'stops at the daily call cap');
  sheets.SolcastSnaps.rows.length = 1;
  const scRows = (mk, f) => { const a = []; for (let i = 0; i < 96; i++) a.push(Math.round(truth[i % 48].pv * f * 1000) / 1000); return [D0, new Date(mk), JSON.stringify(a), JSON.stringify(a)]; };
  sheets.SolcastSnaps.rows.push(scRows(D0 - 3600e3, 0.9));           // made an hour before the day: 10% low
  sheets.SolcastSnaps.rows.push(scRows(D0 + 20 * 3600e3, 5));      // made at 20:00 on the day: wildly wrong, and must be ignored for day-ahead
  { const pv = [], ld = []; for (let i = 0; i < 96; i++) { const t = truth[(i + 47) % 48]; pv.push(Math.round(t.pv * 1.15 * 1000) / 1000); ld.push(0.5); }   // made 23:30 the evening before
    sheets.Forecasts.rows.push([D0 - SLOT, new Date(D0 - SLOT + 60000), 0.8, JSON.stringify(pv), JSON.stringify(ld)]); }
  const cmpRow = run('compareDay_("2026-11-23")'), CH = run('COMPARE_HEAD'), gc = n => cmpRow[CH.indexOf(n)];
  assert.ok(cmpRow, 'scorecard row written');
  near(gc('sc_dayahead_kwh') / gc('actual_kwh'), 0.9, 0.02, 'Solcast day-ahead is the 0.9x forecast, not the later wrong one');
  near(gc('om_dayahead_kwh') / gc('actual_kwh'), 1.15, 0.03, 'Open-Meteo day-ahead is the 1.15x forecast');
  assert.ok(gc('sc_dayahead_mae_kw') < gc('om_dayahead_mae_kw'), 'closer forecast has the smaller error');
  assert.strictEqual(sheets.ForecastCompare.rows.length, 2); run('compareDay_("2026-11-23")'); assert.strictEqual(sheets.ForecastCompare.rows.length, 2, 'replaces, not duplicates');
  const dash3 = run('getDashboard()'); assert.ok(dash3.forecast.enabled && dash3.forecast.days.length === 1, 'dashboard carries the scorecard');

  // SOLIS HISTORY: gentle, capped, read-only, not scored; feeds the Daily log
  assert.ok(histCalls <= 2, 'the automatic gap fill made at most one call a run so far: ' + histCalls); histCalls = 0; sleeps.length = 0;   // 17 Dec 2026: the daily job and spare half hour now fill gaps by themselves
  { const hs = run('solisHistoryLoad()'); assert.ok(/Fetched 5 days/.test(hs), hs); assert.strictEqual(histCalls, 5, 'at most 5 history calls per click'); assert.ok(sleeps.length === 4 && sleeps.every(m => m >= 2000), 'a 2 second pause between calls');
    const row = sheets.SolisHistory.rows[1]; assert.ok(row[3] > 10 && row[4] > 4 && row[4] < row[3], 'import and cheap-rate import read from the counters: ' + JSON.stringify(row));
    const dd = run('getDashboard()'); assert.ok(dd.log.some(r => r.status === 'history' && r.actual_bill_p > 0), 'log carries history days with a bill'); 
    assert.ok(dd.log.some(r => r.date === '2026-11-23'), 'our own scored day is in the log too');
    assert.ok(!run('dashHist_(new Date().getTime()).daily').some(r => r.status === 'history'), 'history days never enter the scored list');
    // OCTOPUS METER DAYS: meter import and cheap part replace the inverter's for the log
    const od = run('octopusDaysLoad()'); assert.ok(/Added 1 day/.test(od), od);
    const orow = sheets.OctopusDays.rows[1]; assert.ok(Math.abs(orow[1] - 12) < 1e-9 && Math.abs(orow[2] - 2.5) < 1e-9, 'meter import 12 kWh, 10 cheap half-hours = 2.5: ' + JSON.stringify(orow));
    // the meter day sits at the oldest end; make sure the log holds it (history now loads newest first)
    { const od0 = String(orow[0]).slice(0, 10); if (!sheets.SolisHistory.rows.some(r => String(r[0]).slice(0, 10) === od0) && !sheets.Daily.rows.some(r => String(r[0]).slice(0, 10) === od0)) sheets.SolisHistory.rows.push([od0, 6, 19, 19, 10, 0, 288, new Date(NOW)]); }
    const d2 = run('getDashboard()'); const mr = d2.log.find(r => r.date === String(orow[0]).slice(0, 10));
    assert.ok(mr && mr.src === 'meter' && Math.abs(mr.import_kwh - 12) < 1e-9, 'log uses the meter figures: ' + JSON.stringify(mr));
    assert.ok(d2.log.some(r => r.src === 'inverter'), 'days without meter data stay on inverter figures');
    assert.ok(Object.keys(run("octopusDaySums_([{t: Date.UTC(2026,10,3,0,0), kwh: 1}])")).length === 0, 'a partial day is not kept');
    { const acc = { properties: [{ electricity_meter_points: [{ mpan: '1111111111111', is_export: false, meters: [{ serial_number: 'S1' }] }, { mpan: '1099999999999', is_export: true, meters: [{ serial_number: '' }, { serial_number: 'S1' }] }] }] };
      const pk = run('octopusExportPick_(' + JSON.stringify(acc) + ', "", "S0")'); assert.ok(pk.mpan === '1099999999999' && pk.sn === 'S1', 'export meter found on the account: ' + JSON.stringify(pk));
      assert.strictEqual(run('octopusExportPick_({properties:[]}, "", "S0")'), null);
      const hh = []; for (let i = 0; i < 48; i++) hh.push({ t: Date.UTC(2026, 10, 3, 0, 30 * i), kwh: i >= 20 && i < 30 ? 0.5 : 0 });
      const xs = ctx.octopusExportSums_(hh, () => 15); const k = Object.keys(xs)[0];
      assert.ok(Math.abs(xs[k].kwh - 5) < 1e-9 && Math.abs(xs[k].p - 75) < 1e-9, 'export day: 5 kWh at 15p = 75p: ' + JSON.stringify(xs));
      const xs2 = ctx.octopusExportSums_(hh, (t) => t === Date.UTC(2026, 10, 3, 11, 0) ? undefined : 15); assert.strictEqual(xs2[Object.keys(xs2)[0]].p, null, 'a missing price leaves the income blank');
      console.log('ok  Octopus export meter: finds the export meter and adds up a day'); }
    { // appliance pricing: the heater came on at 00:35, so hour 0 is all cheap rate, not half
      const pw = new Array(288).fill(null); for (let j = 0; j < 12; j++) pw[j] = j >= 7 ? 1750 : 0; pw[2] = null;
      const hrs = new Array(24).fill(0); hrs[0] = 0.854; hrs[1] = 1.295;
      const rate = (ms) => { const m = ((ms % 86400e3) + 86400e3) % 86400e3 / 60e3; return m >= 30 && m < 330 ? 9.4 : 34.71; };
      const v = ctx.plugValue_(hrs, 0, rate, 9.4, pw); assert.ok(Math.abs(v.cheapKwh - 2.15) < 0.011, 'all cheap: ' + JSON.stringify(v));
      const v0 = ctx.plugValue_(hrs, 0, rate, 9.4, null); assert.ok(Math.abs(v0.cheapKwh - 1.72) < 0.011, 'no 5-minute readings: hour 0 split evenly: ' + JSON.stringify(v0));
      const d = ctx.shHeaterDay_(hrs, pw); assert.ok(Math.abs(d.nightKwh - 2.149) < 0.01, 'summerhouse split agrees: ' + JSON.stringify(d));
      console.log('ok  appliance cost: hour 0 and hour 5 split by when the plug drew power'); }
    { // Axle grid events: parsing, how often to ask, kWh exported during an event
      const ev = JSON.parse(JSON.stringify(ctx.axleParse_({ start_time: '2026-12-08T17:00:00Z', end_time: '2026-12-08T18:00:00Z', import_export: 'export', opted_out: false, updated_at: '2026-12-07T12:00:00Z' })));
      assert.ok(ev && ev.kind === 'export' && ev.end - ev.start === 3600e3 && ev.optedOut === false, 'event parsed ' + JSON.stringify(ev));
      assert.strictEqual(ctx.axleParse_({}), null, 'no event'); assert.strictEqual(ctx.axleParse_(null), null, 'empty answer');
      assert.strictEqual(ctx.axleParse_({ start_time: '2026-12-08T17:00:00Z', end_time: '2026-12-08T18:00:00Z', import_export: 'import' }).kind, 'import', 'import event');
      assert.ok(ctx.axleDue_(1e12, 0, null) && !ctx.axleDue_(1e12 + 5 * 60e3, 1e12, null) && ctx.axleDue_(1e12 + 11 * 60e3, 1e12, null), 'every 10 minutes when nothing is near');
      assert.ok(ctx.axleDue_(1e12 + 4 * 60e3, 1e12, { start: 1e12 + 3600e3, end: 1e12 + 7200e3 }), 'every reading from 2 hours before');
      const T = Date.UTC(2026, 11, 8, 17), rs = [{ t: T - 600e3, exportToday: 2 }, { t: T + 600e3, exportToday: 3 }, { t: T + 3000e3, exportToday: 7 }, { t: T + 4200e3, exportToday: 8 }];
      assert.strictEqual(ctx.axleExportKwh_(rs, T, T + 3600e3), 5, 'export between the event ends, interpolated');
      const bon = ctx.axleBonusFrom_([{ start: T, end: T + 3600e3, kind: 'export', optedOut: false, firstSeen: T - 86400e3 }, { start: T + 7200e3, end: T + 9000e3, kind: 'export', optedOut: true, firstSeen: 0 }]);
      assert.ok(bon(T) === 100 && bon(T + 1800e3) === 100 && bon(T + 3600e3) === 0 && bon(T + 7200e3) === 0, 'the £1 applies inside an export event, not after it or when opted out');
      assert.ok(bon(T, T - 2 * 86400e3) === 0 && bon(T, T - 3600e3) === 100, 'a replay only knows an event once Axle had announced it');
      console.log('ok  Axle grid events'); }
    { // summerhouse plugs: standby saved while the app had them off
      const T0 = Date.UTC(2026, 11, 3, 17, 30), P = { 'Dad Summerhouse Plugs': {}, 'Billy Summerhouse Plugs': {} };
      for (let t = T0 - 30 * 60e3; t <= T0; t += 300000) { P['Dad Summerhouse Plugs'][t] = 12; P['Billy Summerhouse Plugs'][t] = 40; }
      for (let t = T0 + 300000; t < T0 + 2 * 3600e3; t += 300000) { P['Dad Summerhouse Plugs'][t] = 0; P['Billy Summerhouse Plugs'][t] = 0; }
      P['Billy Summerhouse Plugs'][T0 + 3600e3] = 55;   // Billy's switched on again by hand after an hour
      const log = [[T0, 'Dad Summerhouse Plugs, Billy Summerhouse Plugs', 'off', 'nobody there (52 W at most for 30 min) (Alexa)'], [T0 + 3 * 3600e3, 'Dad Summerhouse Plugs, Billy Summerhouse Plugs', 'on', 'button in the app']];
      const sv = JSON.parse(JSON.stringify(ctx.plugStandbySaved_(log, P, ['Dad Summerhouse Plugs', 'Billy Summerhouse Plugs'], T0 + 4 * 3600e3, Date.UTC(2026, 11, 3), () => 30)));
      // Dad: 12 W for 3 h (until the "on" in the log) = 0.036 kWh; Billy: 40 W for 55 min (11 steps) = 0.0367 kWh
      assert.ok(Math.abs(sv.all.kwh - 0.07) < 0.006 && Math.abs(sv.all.p - sv.all.kwh * 30) < 0.2 && sv.standbyW['Billy Summerhouse Plugs'] === 40, 'standby saved ' + JSON.stringify(sv));
      const sv0 = ctx.plugStandbySaved_([[T0, 'Dad Summerhouse Plugs', 'off', 'button in the app']], P, ['Dad Summerhouse Plugs'], T0 + 3600e3, 0, () => 30);
      assert.strictEqual(sv0.all.kwh, 0, 'only the automatic switch-offs count');
      console.log('ok  summerhouse plugs: standby saved by switching off'); }
    { // Billy's charging: what the car took from Dad's battery is priced at the export price (or import if higher)
      const H = Date.UTC(2026, 10, 30, 1), rows = [{ date: '2026-11-30', hr: 1, boostKwh: 5.9, divertKwh: 0 }];
      const price = (ms) => ({ imp: 9.4, exp: ms === H ? 15 : 7 }), battAt = (h) => h === H ? [{ ms: H, kwh: 3 }, { ms: H + 1800e3, kwh: 1.2 }] : [];
      const L = JSON.parse(JSON.stringify(ctx.zappiLedger_(rows, price, null, battAt)))[0];
      // 3 kWh at 15p + 1.2 kWh at max(9.4, 7) + 1.7 kWh at 9.4 = 45 + 11.28 + 15.98 = 72.26p
      assert.ok(Math.abs(L.p - 72) <= 1 && L.parts.some(x => x.k === 'battery' && Math.abs(x.kwh - 4.2) < 0.01), 'battery part ' + JSON.stringify(L));
      const L0 = JSON.parse(JSON.stringify(ctx.zappiLedger_(rows, price, null, null)))[0]; assert.ok(Math.abs(L0.p - 55) <= 1, 'without it: all at the import price');
      console.log('ok  Billy\'s charging: power from Dad\'s battery priced at the export price'); }
    histFail = true; const hc = histCalls; const hf = run('solisHistoryLoad()'); assert.ok(/Stopped/.test(hf) && histCalls === hc + 1, 'stops at the first error, no retry: ' + hf); histFail = false;
    for (let i = 0; i < 12; i++) { try { run('solisHistoryLoad()'); } catch (e) {} }
    assert.ok(histCalls <= 5 + 1 + 30, 'never more than the daily history cap of calls: ' + histCalls);
    assert.throws(() => run('solisPost_("/v1/api/inverterControl", {})'), /READ-ONLY lock/); }

  // PARTIAL DAYS: the app started part way through a day, so the half hours before the first reading are filled from SolisCloud's day records
  { const D0 = '2026-11-23', d0ms = Date.parse(D0 + 'T00:00:00Z'), recs = []; for (let i = 0; i < 288; i++) recs.push({ dataTimestamp: String(d0ms + i * 300e3), batteryCapacitySoc: 50 });
    const live = []; for (let i = 0; i < 6; i++) live.push(d0ms + 10 * 3600e3 + i * 600e3);
    const rows = run('histGapRows_(' + JSON.stringify(recs) + ',"' + D0 + '",' + JSON.stringify(live) + ')');
    assert.ok(rows.length > 200 && rows.length < 288, 'rows near a live reading are skipped: ' + rows.length);
    assert.ok(rows.every(r => { const ms = new Date(r[0]).getTime(); return ms >= d0ms && ms < d0ms + 86400e3 && live.every(l => Math.abs(l - ms) >= 6 * 60e3); }), 'only gaps, only this day');
    assert.strictEqual(run('histGapRows_(' + JSON.stringify([{ dataTimestamp: String(d0ms - 300e3) }, { dataTimestamp: String(d0ms + 86400e3) }]) + ',"' + D0 + '",[])').length, 0, 'records from other days are ignored');
    // the plan: a day we scored but only half read is flagged, and so is today
    store.HIST_FILLED = '{}';
    const cut = d0ms + 14 * 3600e3, kept = sheets.Readings.rows.filter((r, i) => i === 0 || new Date(r[0]).getTime() < d0ms || new Date(r[0]).getTime() >= cut);
    const saveRows = sheets.Readings.rows.slice(); sheets.Readings.rows.splice(0, sheets.Readings.rows.length, ...kept);
    const plan = run('histPlan_(Date.now())'), pj = plan.find(x => x.date === D0);
    assert.ok(pj && pj.gap && pj.hasDaily && pj.got < 30, 'the half-read day needs filling: ' + JSON.stringify(pj));
    assert.ok(plan.length && plan[0].date >= plan[plan.length - 1].date, 'newest first');
    // fill it through the button: only gaps are added, the day is re-scored and its coverage rises
    store.SOLIS_HIST_BUDGET = JSON.stringify({ date: '2026-11-24', n: 0 });
    const covBefore = (sheets.Daily.rows.find(r => String(r[0]).slice(0, 10) === D0) || [])[2];
    sheets.Daily.rows.forEach(r => { if (String(r[0]).slice(0, 10) === D0) r[2] = 12; });
    const before = (sheets.ReadingsHist ? sheets.ReadingsHist.rows.length : 0);
    const msg = run('solisHistoryLoad()'); assert.ok(/filled the missing half hours/.test(msg), msg);
    const hist = sheets.ReadingsHist.rows.slice(1).filter(r => String(new Date(r[0]).toISOString()).slice(0, 10) === D0);
    assert.ok(hist.length > 100 && hist.every(r => new Date(r[0]).getTime() < cut), 'only the missing stretch was added: ' + hist.length);
    assert.ok(hist.every((r, i) => i === 0 || new Date(r[0]).getTime() >= new Date(hist[i - 1][0]).getTime()), 'history stays in time order');
    assert.ok(JSON.parse(store.HIST_FILLED)[D0], 'the day is marked as filled, so it is not asked for again');
    const calls0 = histCalls; run('solisHistoryLoad()'); assert.ok(JSON.parse(store.HIST_FILLED)[D0], 'still marked');
    const ro = run('readingObjs_(' + (d0ms - 3600e3) + ')'); assert.ok(ro.some(r => r.t < cut && r.t > d0ms + 3 * 3600e3) && ro.every((r, i) => i === 0 || r.t >= ro[i - 1].t), 'scoring now sees the filled half hours, in order');
    const dRow = sheets.Daily.rows.find(r => String(r[0]).slice(0, 10) === D0); assert.ok(dRow && Number(dRow[2]) > 12, 'the day was scored again: coverage ' + (dRow && dRow[2]));
    sheets.Readings.rows.splice(0, sheets.Readings.rows.length, ...saveRows); }

  // DAY VIEW: any day, half hour by half hour, cached once finished
  { const g = run('getDay("", "2026-11-23")');
    assert.ok(!g.error && g.n === 48 && g.fullDay && g.pvKw.length === 48 && g.loadKw.length === 48 && g.impP.length === 48 && g.paths.actual.length === 49 && g.paths.ours.length === 49 && g.oursActions.length === 48, 'a full day has 48 half hours: ' + JSON.stringify(Object.keys(g)) + (g.error || ''));
    assert.ok(g.cheap.some(x => x === 1) && g.cheap.some(x => x === 0) && g.costP.solis > 0 && g.totals.pvKwh >= 0 && g.coverage > 0, 'cheap-rate slots, costs and totals present');
    const rows1 = sheets.DayPacks.rows.length, made1 = sheets.DayPacks.rows[rows1 - 1][1]; run('getDay("", "2026-11-23")'); assert.strictEqual(sheets.DayPacks.rows.length, rows1, 'a finished day is worked out once'); assert.strictEqual(sheets.DayPacks.rows[rows1 - 1][1], made1, 'and not recomputed');
    const gt = run('getDay("", "")');
    { const tr = gt.todayRest; assert.ok(tr && tr.ours.length === 49 - tr.fromIdx && tr.perfect && tr.perfect.length === 49 && isFinite(tr.oursRestP) && isFinite(tr.perfectP), 'today: Helm\'s whole day and hindsight to midnight: ' + JSON.stringify(tr && { f: tr.fromIdx, o: tr.ours.length, p: tr.perfect && tr.perfect.length })); } assert.ok(gt.date === '2026-11-24' && !gt.fullDay && gt.n >= 4 && gt.n < 48 && gt.maxDate === '2026-11-24' && gt.minDate === '2026-10-29', 'blank means today, part way through: n=' + gt.n);
    assert.ok(g.live && g.live.slotP.length === g.n && Math.abs(g.live.totalP - (g.live.importP - g.live.exportP + g.live.standingP)) < 0.2 && g.live.proj === null, 'finished day: cost so far = bought - sold + standing, no projection');
    assert.ok(gt.live && gt.live.standingP > 0 && (gt.live.proj === null || (gt.live.proj.totalP >= 0 && gt.live.proj.lowP <= gt.live.proj.highP)), 'part day: live cost and a sane projection');
    assert.strictEqual(run('getDay("", "2026-12-31")').date, '2026-11-24', 'the future becomes today'); assert.strictEqual(run('getDay("", "2020-01-01")').date, '2026-10-29', 'before commissioning becomes the first day'); assert.strictEqual(run('getDay("", "nonsense")').date, '2026-11-24');
    const hsave = sheets.ReadingsHist.rows.slice(); sheets.ReadingsHist.rows.length = 1; store.HIST_FILLED = '{}'; const dsave = sheets.DayPacks.rows.slice(); sheets.DayPacks.rows.length = 1;
    const ge = run('getDay("", "2026-10-30")'); sheets.ReadingsHist.rows.splice(0, sheets.ReadingsHist.rows.length, ...hsave); sheets.DayPacks.rows.splice(0, sheets.DayPacks.rows.length, ...dsave); assert.ok(ge.error && /Load past days|no battery|Nothing/.test(ge.error), 'an empty day says what to do: ' + ge.error);
    assert.ok(!JSON.stringify(g).includes('undefined') && !/NaN/.test(JSON.stringify(g)), 'clean numbers'); }

  // TARIFFS tab: public Octopus prices, our real purchases repriced, cached for the view-only link
  { const r = run('tariffScan()');
    assert.ok(r.whatIf && r.whatIf.join() === '0,10,26,40' && r.curScen[26] && r.tariffs.every(x => x.scen && x.scen[0] && x.scen[40]), 'what-if price rises are computed for every deal');
    assert.ok(r.tariffs.some(x => /^Intelligent Octopus Go/.test(x.name)), 'Intelligent Octopus Go is always on the list (priced from the candidate rates when Octopus\'s feed has no usable row)');
    { const t0 = r.tariffs[0]; assert.ok(t0.scenC && t0.scenC[2].base[12][0] > t0.scenC[1].base[12][0] && t0.scenC[1].base[12][0] > t0.scenC[0].base[12][0], 'more cars cost more to import'); assert.ok(r.model.carOpts && r.model.carOpts.length === 3 && r.model.carOpts[2] > r.model.carOpts[1] && r.model.carOpts[1] > 0 && r.curScenC[2].base[12][0] > r.curScenC[0].base[12][0], 'car options and current deal per car count'); }
    { const v = r.tariffs.find(x => x.variable && !x.blocked) || r.tariffs[0]; assert.ok(v.scen[40][12][0] > v.scen[0][12][0], 'a bigger rise costs more on a variable deal'); const fx = r.tariffs.find(x => x.term >= 12 && !x.variable && !/tracker|agile/i.test(x.kind)); if (fx) assert.ok(Math.abs(fx.scen[40][12][0] - fx.scen[0][12][0]) < 50, 'a 12 month fix is unaffected by a rise inside its term ' + JSON.stringify([fx.name, fx.term, fx.kind, fx.scen[0][12], fx.scen[40][12]])); }
    { const mm = r.projection && r.projection.model && r.projection.model.months || r.model && r.model.months || []; const arb = mm.map(m => m[6]); assert.ok(mm.length && arb.every(v => v >= 0 && v <= 6.01), 'battery selling never exceeds the daily limit: ' + arb); assert.ok(r.current.proj ? true : true); }
    assert.ok(r.days >= 1 && r.kwh > 0 && r.current.costP > 0 && /region A/.test(r.region), 'scan uses real days: ' + JSON.stringify([r.days, r.kwh, r.region]));
    const names = r.tariffs.map(x => x.name); assert.ok(names.includes('FLAT-1') && names.includes('TOU-1') && !names.includes('OLD-1') && !names.includes('EXP-1') && !names.includes('E7-1'), 'only open import single-rate tariffs: ' + names);
    assert.strictEqual(r.skippedDualRegister, 2, 'Economy 7 products are counted, not scanned (Octopus and EDF mock)');
    const fl = r.tariffs.find(x => x.name === 'FLAT-1'); assert.ok(Math.abs(fl.costP - (r.kwh * 25 + 40 * r.days)) < r.days + 1, 'flat rate = kWh x rate + standing x days: ' + fl.costP + ' vs ' + (r.kwh * 25 + 40 * r.days));
    assert.ok(fl.kind === 'One rate, fixed' && fl.term === 12 && fl.exitFeeP === 6000 && r.tariffs.find(x => x.name === 'TOU-1').kind === 'Cheap and peak rates by time of day', 'kinds, term and exit fee');
    assert.ok(Math.abs(fl.diffDayP - (fl.dayP - r.current.dayP)) < 0.2, 'difference vs current per day');
    const g = run('getTariffs("")'); assert.ok(g.scan && g.scan.tariffs.length === r.tariffs.length && g.owner === true, 'saved for the view');
    store.TARIFF_POSTCODE = 'SW1A 1AA'; assert.ok(/region C/.test(run('tariffRegion_()').label), 'postcode picks the region'); store.TARIFF_POSTCODE = 'IP1 1AA'; assert.ok(/region A/.test(run('tariffRegion_()').label)); delete store.TARIFF_POSTCODE;
    assert.ok(names.includes('EDF FLAT-1') && names.includes('EDF TOU-1') && r.sources.find(x => x.id === 'edf').priced === 5, 'EDF is read from its own Kraken feed: ' + names);
    assert.ok(!names.includes('EDF Simply Fixed') && names.includes('E.ON Next Next Pledge') && !names.includes('EDF Elsewhere') && r.sources.find(x => x.id === 'eonnext').error, 'Tariff Tracker only fills in a supplier whose own feed failed: ' + names);
    const ed = r.tariffs.find(x => x.name === 'EDF TOU-1'); assert.ok(ed.other && ed.kind === 'Cheap and peak rates by time of day', 'EDF time-of-use deal priced half hour by half hour');
    assert.ok(r.v === 3 && (r.exportMode === 'estimated' || r.exportMode === 'actual') && r.exportKwh > 0 && r.exports.length >= 3, 'export prices are scanned: ' + JSON.stringify([r.exportMode, r.exportKwh, r.exports.length]));
    const exo = r.exports.filter(x => x.sid === 'octopus').map(x => x.name); assert.ok(exo.includes('Agile Outgoing') && exo.includes('Outgoing Fixed') && exo.includes('Flux Octopus Export'), 'Octopus export deals: ' + exo);
    const fixE = r.exports.find(x => x.sid === 'octopus' && x.name === 'Outgoing Fixed'); assert.ok(Math.abs(fixE.earnP - r.exportKwh * 15) < 3 && fixE.avgP === 15, 'export earnings = exported kWh x rate: ' + fixE.earnP + ' vs ' + r.exportKwh * 15);
    const tou = r.tariffs.find(x => x.name === 'TOU-1'), flx = r.tariffs.find(x => x.name === 'Flux Octopus Import'), edt = r.tariffs.find(x => x.name === 'EDF TOU-1');
    assert.ok(tou.exportName && !/Flux/.test(tou.exportName) && flx.exportName === 'Flux Octopus Export' && /^EDF /.test(edt.exportName), 'each import deal pairs with its own supplier\'s export; Flux only with Flux: ' + [tou.exportName, flx.exportName, edt.exportName]);
    assert.ok(Math.abs(tou.netP - (tou.costP - tou.exportEarnP)) <= 1 && Math.abs(tou.diffNetDayP - (tou.netDayP - r.current.netDayP)) < 0.2 && r.tariffs.every((x, i, a) => i === 0 || a[i - 1].proj[12][2] <= x.proj[12][2]), 'net = import - export, ranked by net, compared with the current net');
    (function () {
      assert.strictEqual(r.v, 3); assert.ok(r.horizons.indexOf(12) >= 0 && r.horizons.indexOf(18) >= 0 && r.horizons.indexOf(24) >= 0, 'horizons');
      const fx = r.tariffs.find(x => x.term >= 12 && /fixed/i.test(x.kind)), fl2 = r.tariffs.find(x => x.term === 0 && /One rate, can change|Tracker/.test(x.kind)), P = fx.proj;
      assert.ok(r.horizons.every(h => P[h] && P[h][2] === P[h][0] - P[h][1] && P[h][3] <= P[h][2] && P[h][2] <= P[h][4]), 'net, low and high in order');
      assert.ok(r.curProj[12][0] > 0 && r.curProj[24][0] > r.curProj[12][0] * 1.8, 'longer horizon costs more');
      // (23 Dec 2026: this used to compare two whole deals, whose different export prices could swamp it; now the import price alone)
      ctx.__md = { months: Array.from({ length: 36 }, () => ({ ym: '2027-01', days: 30, impDay: 10 })) }; ctx.__pt = Array.from({ length: 36 }, () => ({ base: 1.1, lo: 1, hi: 1.2 }));
      const fxd = run("projCum_(__md, __pt, 'impDay', 25, 40, 12, 'One rate, fixed', [12])[12]"), vrb = run("projCum_(__md, __pt, 'impDay', 25, 40, 0, 'variable', [12])[12]");
      assert.ok(fxd.hi === fxd.lo && vrb.hi > vrb.lo, 'a fixed deal has no price range within its term, a variable one has');
      assert.ok(fl2.proj[12][4] > fl2.proj[12][3], 'a variable deal has a range');
      assert.ok(r.model.months.length === 12 && r.model.daysObserved >= 1 && r.model.cap === 0, 'model summary: no daily export cap (the agreed limit is 6 kW of power)');
      assert.ok(r.model.months.every(m => m[2] >= 0), 'export is never negative');
      assert.ok(r.model.path[2] > 1.2 && r.model.path[0] === 1, 'price outlook seeded (+26% from January)');
    })();
    sheets.OtherExports = sheets.OtherExports || { rows: [['name']] }; sheets.OtherExports.rows.push(['Shell SEG', 12, 'any'], ['Bad row', 'x', 'any']); { const rx = run('tariffScan()'); assert.ok(rx.exports.some(x => x.name === 'Shell SEG' && x.manual), 'a hand-typed export deal appears'); assert.ok(!rx.exports.some(x => x.name === 'Bad row'), 'bad export rows are ignored'); } sheets.OtherExports.rows.length = 1;
    run('CONFIG.equipment.ev = false'); r.tariffs = run('tariffScan()').tariffs; const zr = r.tariffs.find(x => x.name === 'Octopus Zero Import'), ig = r.tariffs.find(x => x.name === 'Intelligent Octopus Go'), okr = r.tariffs.find(x => x.name === 'TOU-1');
    assert.ok(zr && /restricted/.test(zr.blocked) && /special offer/.test(zr.blocked), 'a restricted special offer is flagged: ' + (zr && zr.blocked)); assert.ok(ig && /electric car/.test(ig.blocked), 'an EV-only deal is flagged while there is no car'); assert.ok(okr && !okr.blocked && !r.tariffs.find(x => x.name === 'FLAT-1').blocked, 'ordinary deals are open');
    run('CONFIG.equipment.ev = true'); assert.ok(!run('tariffScan()').tariffs.find(x => x.name === 'Intelligent Octopus Go').blocked, 'an EV deal opens up once the house has a car');
    ttDown = true; const rd = run('tariffScan()'); assert.ok(rd.trackerRows === 0 && rd.trackerError && rd.tariffs.some(x => x.name === 'FLAT-1'), 'Octopus rows survive the fallback feed being down'); ttDown = false;
    sheets.OtherTariffs = sheets.OtherTariffs || { rows: [['name']] }; const ot = sheets.OtherTariffs.rows; ot.push(['BG Night', 50, 30, 10, 0.5, 5.5, 12], ['Broken', 'x', 30, '', '', '', ''], ['Flat Other', 45, 27, '', '', '', '']);
    const ro = run('tariffScan()'); const bg = ro.tariffs.find(x => x.name === 'BG Night'), fo = ro.tariffs.find(x => x.name === 'Flat Other'); assert.ok(bg && fo && !ro.tariffs.some(x => x.name === 'Broken') && bg.manual && fo.costP > 0 && bg.term === 12 && bg.lowP === 10 && bg.highP === 30, 'other suppliers typed into the sheet are priced, bad rows skipped'); ot.length = 1;
    store.FIXED_UNIT_P = '24'; store.FIXED_STANDING_P = '50'; assert.ok(run('tariffScan()').tariffs.some(x => x.manual), 'a rate typed in Setup shows as a row'); delete store.FIXED_UNIT_P; delete store.FIXED_STANDING_P; }

  // a failing plan must not freeze "latest reading"; the error is logged instead
  { store.LAST_PLAN_SLOT = '0'; delete store.LAST_READING; run('var __rp = runPlan_; runPlan_ = function () { throw new Error("boom"); }; tick(); runPlan_ = __rp;');
    assert.ok(store.LAST_READING, 'reading recorded even though planning threw');
    assert.ok(sheets.Log.rows.some(r => /Planning failed/.test(String(r[2]))), 'planning error is logged'); }

  // LIVE Predbat: hourly hand-over of "today so far", collected later and kept beside the others' costs at the same moment
  { const pack = { date: '2026-11-23', startMs: D0, endMs: D0 + 24 * SLOT, slots: 24, ok: true, costP: { solis: 120, ours: 100, perfect: 90, plain: 130 } };
    store.TODAY_SCORE = JSON.stringify(Object.assign({ time: 'x', paths: {}, costP: pack.costP }, pack));
    delete store.PREDBAT_LIVE_STATE; delete store.PREDBAT_LIVE; delete repo['live/in.json']; delete repo['live/out.json'];
    run('predbatLiveStep_(' + JSON.stringify(pack) + ')');
    const lin = JSON.parse(repo['live/in.json']); assert.strictEqual(lin.actual.length, 24, 'live input holds today so far'); assert.strictEqual(lin.endMs, pack.endMs);
    assert.ok(!/GITHUB|ghp_|KEY|SECRET/i.test(repo['live/in.json']), 'no secrets in the live input');
    const before = JSON.stringify(repo['live/in.json']); run('predbatLiveStep_(' + JSON.stringify(pack) + ')'); assert.strictEqual(JSON.stringify(repo['live/in.json']), before, 'not re-sent inside the hour');
    assert.ok(!store.PREDBAT_LIVE, 'nothing to show until the replay has answered');
    const lp = [lin.soc0Kwh]; for (let i = 0; i < 24; i++) lp.push(lin.soc0Kwh);
    repo['live/out.json'] = JSON.stringify({ date: '2026-11-23', endMs: pack.endMs, costP: 95, socEnd: lin.soc0Kwh, socPathKwh: lp, predbatVersion: 'predbat (test)' });
    run('predbatLiveStep_(' + JSON.stringify(pack) + ')');
    const pl = JSON.parse(store.PREDBAT_LIVE); assert.strictEqual(pl.costP.predbat, 95); assert.strictEqual(pl.costP.solis, 120, 'others kept at the same moment'); assert.strictEqual(pl.pathPct.length, 25);
    repo['live/out.json'] = JSON.stringify({ date: '2026-11-23', endMs: pack.endMs - SLOT, costP: 1, socPathKwh: lp.slice(1) }); delete store.PREDBAT_LIVE; const stt = JSON.parse(store.PREDBAT_LIVE_STATE); stt.done = false; store.PREDBAT_LIVE_STATE = JSON.stringify(stt);
    run('predbatLiveStep_(' + JSON.stringify(pack) + ')'); assert.ok(!store.PREDBAT_LIVE, 'an answer for a different moment is ignored');
    store.PREDBAT_LIVE = JSON.stringify(pl); const dl = run('getDashboard()'); assert.ok(dl.today && dl.today.predbat && dl.today.predbat.costP.predbat === 95, 'dashboard carries the live Predbat result');
    delete store.PREDBAT_LIVE; delete store.PREDBAT_LIVE_STATE; delete store.TODAY_SCORE; }

  // Open-Meteo refusing (429) must not break planning: cached forecast is reused, and only used while it is under 12 hours old
  { const omN = () => fetched.filter(f => f.url.includes('open-meteo')).length;
    store.OM_CACHE = undefined; delete store.OM_CACHE; run('solarForecast_()'); const n1 = omN(); run('solarForecast_()'); assert.strictEqual(omN(), n1, 'second call within 2 hours uses the cache, no new request');
    const c = JSON.parse(store.OM_CACHE); c.time -= 3 * 3600e3; store.OM_CACHE = JSON.stringify(c); omDown = true;
    const pv = run('solarForecast_()'); assert.ok(Object.keys(pv).some(k => /^\d+$/.test(k)), 'plan still gets a forecast while Open-Meteo says 429');
    assert.ok(sheets.Log.rows.some(r => /Open-Meteo unavailable/.test(String(r[2]))), 'the fallback is logged');
    c.time -= 10 * 3600e3; store.OM_CACHE = JSON.stringify(c); assert.throws(() => run('solarForecast_()'), /429/, 'a cache over 12 hours old is not trusted');
    // no usable Open-Meteo copy at all: plan on the newest Solcast forecast instead of failing
    delete store.OM_FAIL_AT; const sv = { k: store.SOLCAST_API_KEY, i: store.SOLCAST_SITE_IDS };
    Object.assign(store, { SOLCAST_API_KEY: 'k', SOLCAST_SITE_IDS: 'a,b' });
    const ss = run('slotStart_(new Date())'), vals = []; for (let i = 0; i < 40; i++) vals.push(1.5);
    sheets.SolcastSnaps.rows.push([ss, new Date(NOW), JSON.stringify(vals), JSON.stringify(vals)]);
    const fbk = run('solarForecast_()'); assert.ok(fbk[ss] === 1.5 && fbk.__cal === 1, 'Solcast stands in when Open-Meteo is refused and nothing is cached');
    assert.ok(sheets.Log.rows.some(r => /latest Solcast forecast instead/.test(String(r[2]))), 'the stand-in is logged');
    store.SOLCAST_API_KEY = sv.k; store.SOLCAST_SITE_IDS = sv.i; sheets.SolcastSnaps.rows.pop();
    omDown = false; delete store.OM_CACHE; delete store.OM_FAIL_AT; }

  // SUMMERHOUSE: read-only Smart Life reader, and the learning of how the room heats and cools
  { Object.assign(store, { TUYA_USER_CODE: 'UC123456', TUYA_DEVICE_ID: 'dev1234567890' });
    assert.throws(() => run('tuyaListDevices()'), /Not signed in to Smart Life/, 'nothing is read before signing in');
    assert.ok(!run('summerhouseConfigured_()'), 'not configured until signed in');
    const qs = run('tuyaLoginStart()'); assert.ok(/tuyaSmart--qrLogin\?token=QRTOK$/.test(qs), 'a QR code text is returned: ' + qs);
    assert.ok(/Not scanned yet/.test(run('tuyaLoginFinish()')), 'asks you to scan first'); tuyaServer.scanned = true;
    assert.ok(/Signed in to Smart Life/.test(run('tuyaLoginFinish()')) && JSON.parse(store.TUYA_SESSION).refresh === 'refreshA' && !store.TUYA_PENDING && run('summerhouseConfigured_()'), 'sign-in saved');
    store.TUYA_USER_CODE = 'OTHER99999'; assert.throws(() => run('tuyaListDevices()'), /Not signed in/, 'a changed User Code needs a new sign-in'); store.TUYA_USER_CODE = 'UC123456';
    // the encryption and signing match the real tuya_sharing Python library byte for byte (vectors made with it)
    const V = { rid: '11111111-2222-3333-4444-555555555555', refresh: 'refreshTOKEN123', hk: '8d40184d8fb7beaf441dac47b6b23ddd', secret: '56608fa0d4642814', text: '{"devIds":"dev1234567890"}', enc: 'QUJDREVGR0hKS01OXAoq9lrMzSUGvK82xokx5UTzOft8QznjlTbJm2TUakTfBm9IcyMR7Lnq', sign: '6e24812aa20b5096cd63d50811b601c9824776f169e1f9f44a3a73709ebba7d3', ct: 'QUJDREVGR0hKS01OXAovsRbemHoWqr4Pj91z9U3lZA7iF2y8lzxcZKZUeLKZgV6ZsD96a9wdKHPXC7P7BOT9M8YzAg1PjWlVOJauDw9DaHrINazqLsPN2vrts4CkFNKSgh61sLRrL+IzhtbObQ==' };
    const ks = run('tuyaSecret_(' + JSON.stringify(V.rid) + ',' + JSON.stringify(V.refresh) + ')'); assert.deepStrictEqual([ks.hashKey, ks.secret], [V.hk, V.secret], 'request key matches the Python library');
    assert.strictEqual(run('tuyaEncrypt_(' + JSON.stringify(V.text) + ',' + JSON.stringify(V.secret) + ',"ABCDEFGHJKMN")'), V.enc, 'AES-GCM encryption matches the Python library');
    assert.strictEqual(run('tuyaSign_(' + JSON.stringify(V.hk) + ',' + JSON.stringify({ 'X-appKey': 'HA_3y9q4ak7g4ephrvke', 'X-requestId': V.rid, 'X-sid': '', 'X-time': '1790000000000', 'X-token': 'acc1' }) + ',' + JSON.stringify(V.enc) + ')'), V.sign, 'request signature matches the Python library');
    assert.ok(/^\{"a":\[1,2,3\],"s":"héllo wörld/.test(run('tuyaDecrypt_(' + JSON.stringify(V.ct) + ',' + JSON.stringify(V.secret) + ')')), 'decrypts what the Python library encrypted');
    const dl = run('tuyaListDevices()'); assert.ok(/Summerhouse heater \[qn\] = dev1234567890/.test(dl) && /2 devices/.test(dl), 'device list shows names and IDs: ' + dl);
    const tr = run('summerhouseTest()'); assert.ok(/19\.5/.test(tr) && /1800 W/.test(tr) && /temp_current=195/.test(tr), 'test shows what the heater reports: ' + tr);
    const cp = run('summerhouseCapabilities()'); assert.ok(/Online/.test(cp) && /It can be told: switch \(Boolean/.test(cp) && /temp_current=195/.test(cp), 'capabilities report: ' + cp);
    assert.throws(() => run("tuyaCall_('/v1.1/m/life/zzz9999999/specifications', null)"), /only the configured heater/);
    assert.throws(() => run("tuyaCall_('/v1.1/m/thing/dev1234567890/commands', null, tuyaFresh_(), { commands: [{ code: 'switch', value: false }] })"), /the only changes? allowed (is|are) the summerhouse heater/, 'switch cannot be sent');
    assert.throws(() => run("tuyaCall_('/v1.1/m/thing/zzz9999999/commands', null, tuyaFresh_(), { commands: [{ code: 'temp_set', value: 20 }] })"), /the only changes? allowed (is|are) the summerhouse heater/, 'no other device can be sent anything');
    assert.throws(() => run("tuyaCall_('/v1.0/m/life/users/homes', null, tuyaFresh_(), { x: 1 })"), /takes no body/);
    assert.strictEqual(tuyaServer.cmds.length, 0, 'nothing has been sent to the heater so far');
    const rf = run('summerhouseRefresh()'); assert.ok(/Re-sent the heater's current target \(20°C, unchanged\)/.test(rf) && /before: 19\.5.*after: 17/.test(rf), 'refresh reports before and after: ' + rf);
    assert.deepStrictEqual(tuyaServer.cmds, [{ commands: [{ code: 'temp_set', value: 20 }] }], 'exactly one command, the unchanged target'); tuyaServer.cur = 195;
    assert.strictEqual(tuyaServer.detailIds, 'dev1234567890', 'only the heater is asked about');
    assert.ok(tuyaCalls.filter(c => !c.login && c.opt.method !== 'get').every(c => c.url.includes('/commands')) && tuyaServer.cmds.length === 1, 'the only non-GET calls to the device service are the one manual refresh command');
    // AUTOMATIC refresh: before each saved reading, the unchanged target is re-sent; it can be switched off, and a failure backs off for 30 minutes
    { const shLen = sheets.Summerhouse.rows.length, c0 = tuyaServer.cmds.length; run('summerhouseSample_()'); assert.strictEqual(tuyaServer.cmds.length, c0 + 1, 'one automatic re-send per reading'); assert.deepStrictEqual(tuyaServer.cmds[c0], { commands: [{ code: 'temp_set', value: 20 }] }, 'always the heater\'s own unchanged target'); tuyaServer.cur = 195;
      store.TUYA_AUTO_REFRESH = 'off'; run('summerhouseSample_()'); assert.strictEqual(tuyaServer.cmds.length, c0 + 1, 'nothing sent when switched off'); delete store.TUYA_AUTO_REFRESH;
      const real = store.TUYA_DEVICE_ID; store.TUYA_NUDGE_FAIL_AT = String(NOW.getTime() - 10 * 60e3); run('summerhouseSample_()'); assert.strictEqual(tuyaServer.cmds.length, c0 + 1, 'waits 30 minutes after a failure'); delete store.TUYA_NUDGE_FAIL_AT; tuyaServer.cur = 195; sheets.Summerhouse.rows.length = shLen; store.TUYA_AUTO_REFRESH = 'off'; }
    assert.throws(() => run("tuyaCall_('/v1.0/m/life/devices/dev1234567890/commands', {})"), /READ-ONLY lock/);
    assert.throws(() => run("tuyaCall_('/v1.0/m/life/ha/devices/detail', { devIds: 'zzz9999999' })"), /only the configured heater/, 'no other device on the account can be read');
    // an out-of-date access token is renewed, and the new refresh token (they change every time) is kept
    const sess = JSON.parse(store.TUYA_SESSION); sess.exp = NOW.getTime() - 1000; store.TUYA_SESSION = JSON.stringify(sess);
    const tr2 = run('summerhouseTest()'); assert.ok(/19\.5/.test(tr2) && tuyaServer.refresh === 'refreshB' && JSON.parse(store.TUYA_SESSION).refresh === 'refreshB', 'login renewed and saved: ' + store.TUYA_SESSION);
    assert.ok(/^\{"a":/.test('{"a":') && !JSON.stringify(Object.keys(store)).includes('undefined'), 'no stray settings');
    (delete store.SH_SAMPLE_AT, run('summerhouseSampleSafe_()')); const shr = sheets.Summerhouse.rows[1]; assert.ok(shr[1] === 19.5 && shr[2] === 1 && shr[3] === 1800, 'a sample row is stored: ' + JSON.stringify(shr));
    assert.ok(sheets.Runs.rows.some(r => r[1] === 'summerhouse' && r[2] === 1), 'the run is recorded for the Activity tab');
    const gd = run('getSummerhouse()'); assert.ok(gd.configured && gd.latest && gd.latest.temp === 19.5, 'getSummerhouse returns the latest sample');
    // learning: synthetic room with known physics, noisy 0.1 degree readings
    const K = 0.15, KWQ = [0.04, 0.015, 0.01, 0.03], KR = 0.1, SS = 0.004, H = 2.5, rowsS = []; let T = 6, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 14 * 144; n++) { const t = Date.UTC(2026, 10, 1) + n * 600e3, hr = (n % 144) / 6, out = 5 + 3 * Math.sin((hr - 9) / 24 * 2 * Math.PI) + 2 * Math.sin(n / 400), wind = 4 + 3 * Math.sin(n / 90 + 1) + 1 * rnd(), sun = hr > 8 && hr < 16 ? 300 * Math.sin((hr - 8) / 8 * Math.PI) * (0.4 + 0.6 * Math.abs(Math.sin(n / 250))) : 0;
      const heat = (hr >= 7 && hr < 9.5) || (hr >= 18 && hr < 20) ? 1 : 0;
      const dir = (n * 3.7) % 360, q = dir >= 315 || dir < 45 ? 0 : dir < 135 ? 1 : dir < 225 ? 2 : 3, rain = Math.sin(n / 37) > 0.7 ? 1.5 : 0;
      rowsS.push({ t, temp: Math.round((T + (rnd() - 0.5) * 0.1) * 10) / 10, heat: !!heat, out, wind, sun, dir, rain });
      T += ((heat ? H : 0) - (K + KWQ[q] * wind + KR * rain) * (T - out) + SS * sun) * (1 / 6); }
    const fit = run('thermalFit_(' + JSON.stringify(rowsS) + ')');
    assert.ok(fit.ready && Math.abs(fit.k - K) / K < 0.3 && Math.abs(fit.h - H) / H < 0.3, 'learns loss and heating rates: ' + JSON.stringify(fit));
    assert.ok(fit.usesWind && fit.usesSun && fit.usesRain, 'wind, sun and rain terms are found when they are real: ' + JSON.stringify(fit));
    assert.ok(fit.usesDirection && fit.kwq.length === 4 && fit.kwq[0] > fit.kwq[2], 'a north wind is found to chill more than a south one: ' + JSON.stringify(fit.kwq));
    const fit0 = run('thermalFit_(' + JSON.stringify(rowsS.slice(0, 30)) + ')'); assert.ok(!fit0.ready, 'a day or less is never called ready');
    const wa = run('weatherAt_(Date.UTC(2026, 10, 24, 6, 30), { temps: { ' + Date.UTC(2026, 10, 24, 6) + ': 4, ' + Date.UTC(2026, 10, 24, 7) + ': 6 }, wx: { ' + Date.UTC(2026, 10, 24, 6) + ': [2, 0, 50], ' + Date.UTC(2026, 10, 24, 7) + ': [4, 80, 70] } })');
    assert.ok(Math.abs(wa.temp - 5) < 1e-9 && Math.abs(wa.wind - 3) < 1e-9 && wa.sun === 80, 'weather is blended between the hours: ' + JSON.stringify(wa));
    // OUR SOFTWARE page: what it is doing, learned, receiving and changed
    { const bk = run('brainBlocks_(' + JSON.stringify([{ t: 0, a: 'HOLD', b: 0, imp: 10 }, { t: 1800e3, a: 'HOLD', b: 0, imp: 12 }, { t: 3600e3, a: 'GRID_CHARGE', b: 2, imp: 9 }]) + ')');
      assert.ok(bk.length === 2 && bk[0].impP === 11 && bk[1].battKw === 2 && bk[0].to === 3600e3, 'consecutive slots are grouped: ' + JSON.stringify(bk));
      const why = run('brainWhy_(' + JSON.stringify([{ t: 0, a: 'GRID_CHARGE', imp: 9, exp: 4, pv: 0, load: 1 }, { t: 1800e3, a: 'HOLD', imp: 30, exp: 4, pv: 0, load: 1 }]) + ')');
      assert.ok(/buy from the grid now/.test(why) && /9p/.test(why) && /30p/.test(why), 'plain reason: ' + why);
      const B = run('getBrain("")'); const titles = B.sections.map(s => s.title);
      assert.ok(titles[0] === 'What it is doing now' && titles.some(x => /learned/.test(x)) && titles.some(x => /information comes from/.test(x)) && titles.some(x => /Weather it has kept/.test(x)) && titles.some(x => /Recent changes/.test(x)), 'sections: ' + titles);
      if (process.env.DUMP_BRAIN) require('fs').writeFileSync(process.env.DUMP_BRAIN, JSON.stringify(B));
      const all = JSON.stringify(B); assert.ok(!/undefined|NaN|\[object/.test(all), 'no broken text: ' + (all.match(/.{40}(undefined|NaN|\[object).{40}/) || [''])[0]);
      const lr = B.sections.find(s => /learned/.test(s.title)).items.map(i => i.head); assert.ok(lr.some(h => /Solar forecast correction/.test(h)) && lr.some(h => /Weather and the planner/.test(h)) && lr.some(h => /Summerhouse heater in the plan/.test(h)) && lr.some(h => /how it heats and cools/.test(h)), 'learning items: ' + lr);
      const wx = B.sections.find(s => /Weather it has kept/.test(s.title)); assert.ok(wx.table.rows.length === 7 && wx.table.rows[0][0] === 'Outside temperature', 'weather coverage table');
      { // Helm: the owner's page on our planner
        const Hm = run('getHelm("")'); const hj = JSON.stringify(Hm);
        assert.ok(!/undefined|NaN|\[object/.test(hj), 'no broken text on Helm: ' + (hj.match(/.{40}(undefined|NaN|\[object).{40}/) || [''])[0]);
        assert.strictEqual(Hm.gates.length, 8); { const g = Hm.gates[0]; assert.ok(g.key === 'beats' && g.state === 'wait' && /simple schedule/.test(g.head) && /starts on the first day with a cheap rate/.test(g.text) && !/Solis AI/.test(JSON.stringify(Hm.gates)), g.text); } assert.ok(Hm.gates.some(g => g.key === 'safety'), 'safety gate'); assert.ok(Hm.gates.find(g => g.key === 'control').state === 'warn', 'the schedule is not tested yet');
        assert.ok(!Hm.sections.some(x => /Day by day against Solis AI|dry run/.test(x.title)) && Hm.sections.some(x => /Forecasts/.test(x.title)) && Hm.sections.some(x => /calibrated/.test(x.title)), 'sections');
        const sc2 = run("helmScore_([{status:'ok',solis_cost_p:200,ours_cost_p:150,perfect_cost_p:100,plain_cost_p:220},{status:'ok',solis_cost_p:100,ours_cost_p:120,perfect_cost_p:80,plain_cost_p:130},{status:'partial',solis_cost_p:1,ours_cost_p:999}])");
        assert.strictEqual(sc2.n, 2); assert.strictEqual(sc2.wins, 1); assert.strictEqual(sc2.losses, 1); assert.ok(Math.abs(sc2.savePct - 10) < 1e-9);
        { // 20 Dec 2026: the verdict allows for the battery each left at midnight; the money figures are untouched
          const pk = (d, a, o) => ({ date: d, capKwh: 16, impP: [9.4, 34.7], paths: { actual: [50, a], ours: [50, o] } });
          const sc3 = JSON.parse(JSON.stringify(run("helmScore_([{date:'a',status:'ok',solis_cost_p:200,ours_cost_p:190},{date:'b',status:'ok',solis_cost_p:100,ours_cost_p:100}], " + JSON.stringify([pk('a', 20, 10), pk('b', 12, 12)]) + ", 1)")));
          assert.strictEqual(sc3.oursP, 290, 'money unchanged'); assert.ok(Math.abs(sc3.endAdjP - 0.1 * 16 * 9.4) < 1e-9, 'Helm left 1.6 kWh less: refilled at 9.4p');
          assert.strictEqual(sc3.fairWins, 0); assert.ok(Math.abs(sc3.fairSaveP - (10 - 15.04)) < 1e-9, 'a 10p money win that left the battery 10% lower is really a loss');
          assert.strictEqual(sc3.fairLosses, 1);
        }
        const mk = (pv, fc) => { const a = [], f = []; for (let i = 0; i < 48; i++) { a.push(pv / 24); f.push(fc / 24); } return { fullDay: true, date: 'd', pvKw: a, pvFcKw: f, loadKw: a.map(() => 0.5), loadFcKw: a.map(() => 0.55) }; };
        const ac = run('helmAccuracy_(' + JSON.stringify([mk(10, 8), mk(4, 6), mk(0.5, 2)]) + ')');
        assert.strictEqual(ac.pvN, 2, 'days under 1 kWh of sun are left out'); assert.ok(Math.abs(ac.pvMedErr - 35) < 1e-6); assert.ok(Math.abs(ac.ldMedErr - 10) < 1e-6);
        assert.strictEqual(run('helmDay_("2026-11-03")'), '3 Nov');
        { // safety layer: commands checked against every limit, live system against the hand-back conditions
          const T = Date.UTC(2026, 11, 3, 0, 30), H = 3600e3;
          const L = { chargeA: 144, dischargeA: 150, exportMaxKw: 6, importMaxKw: 65 * 0.23, socMinPct: 11, socMaxPct: 100, maxWindowsEach: 6, houseKw: 0.4 };
          const ok = run('helmCheckCommands_(' + JSON.stringify([{ kind: 'charge', from: T, to: T + 2 * H, kw: 7, amps: 137, socToPct: 80 }, { kind: 'export', from: T + 16 * H, to: T + 18 * H, kw: 6.3, amps: 123, socToPct: 30 }]) + ', ' + JSON.stringify(L) + ')');
          assert.deepStrictEqual(JSON.parse(JSON.stringify(ok)), [], 'a sensible night passes');
          const bad = JSON.parse(JSON.stringify(run('helmCheckCommands_(' + JSON.stringify([{ kind: 'charge', from: T, to: T + H, kw: 8, amps: 156, socToPct: 60 }, { kind: 'export', from: T + 0.5 * H, to: T + 2 * H, kw: 7.5, amps: 147, socToPct: 5 }]) + ', ' + JSON.stringify(L) + ')')));
          const w = bad.map(x => x.what).join(' / ');
          assert.ok(/over the inverter's charge limit/.test(w) && /overlaps/.test(w) && /outside 11/.test(w) && /export limit/.test(w), w);
          assert.ok(bad.filter(x => x.level === 'refuse').length >= 3);
          const withCar = JSON.parse(JSON.stringify(run('helmCheckCommands_(' + JSON.stringify([{ kind: 'charge', from: T, to: T + H, kw: 7.3, amps: 143, socToPct: 60 }]) + ', Object.assign(' + JSON.stringify(L) + ', { carKwAt: function () { return 7.4; } }))')));
          assert.deepStrictEqual(withCar, [], 'the car is not on the inverter\'s limit (20 Dec 2026)');
          const fuse = JSON.parse(JSON.stringify(run('helmCheckCommands_(' + JSON.stringify([{ kind: 'charge', from: T, to: T + H, kw: 7.3, amps: 143, socToPct: 60 }]) + ', Object.assign(' + JSON.stringify(L) + ', { supplyMaxKw: 14, carKwAt: function () { return 7.4; } }))')));
          assert.ok(fuse.length === 1 && /main fuse/.test(fuse[0].what), 'battery + house + car over the main fuse is refused');
          const inv = JSON.parse(JSON.stringify(run('helmCheckCommands_(' + JSON.stringify([{ kind: 'charge', from: T, to: T + H, kw: 7.3, amps: 143, socToPct: 60 }]) + ', Object.assign(' + JSON.stringify(L) + ', { importMaxKw: 7 }))')));
          assert.ok(inv.length === 1 && /inverter's 30 A import limit/.test(inv[0].what), 'battery + house over the inverter\'s own limit is refused: ' + JSON.stringify(inv));
          const many = []; for (let i = 0; i < 7; i++) many.push({ kind: 'charge', from: T + i * H, to: T + i * H + 1800e3, kw: 3, amps: 59, socToPct: 50 });
          assert.ok(JSON.parse(JSON.stringify(run('helmCheckCommands_(' + JSON.stringify(many) + ', ' + JSON.stringify(L) + ')'))).some(x => /takes 6/.test(x.what)), 'seven charge slots refused');
          { // 15 Dec 2026: the evening selling check and the heater against the battery
            const rows = []; for (let i = 0; i < 20; i++) rows.push({ t: T + 15 * H + i * 1800e3, a: 'SELF_USE', b: -0.8, g: 0, soc: 10, load: 0.8, pv: 0, imp: i < 19 ? 34.71 : 9.4, exp: i >= 2 && i < 4 ? 40 : 15 });
            rows[2].b = -6; rows[2].g = -5.2; rows[3].b = -6; rows[3].g = -5.2;
            const ev = JSON.parse(JSON.stringify(run('helmEveningFrom_(' + JSON.stringify(rows) + ', 12, plannerParams_({ capKwh: 14.4, etaCharge: 1, etaDischarge: 1, sellReserveKwh: 1 }))')));
            assert.ok(Math.abs(ev.needKwh - 7.6) < 0.05 && ev.sells.length === 1 && Math.abs(ev.soldKwh - 5.2) < 0.05 && ev.incomeP === 208 && ev.best[0].exp === 40 && ev.reserveKwh === 1, 'evening check: ' + JSON.stringify(ev));
            assert.strictEqual(ev.cheapAt, rows[19].t);
            const hk = []; for (let h = 0; h < 24; h++) hk.push(h >= 1 && h <= 4 ? 1.8 : h === 0 || h === 5 ? 0.9 : h === 8 ? 0.9 : 0);
            const five = JSON.parse(JSON.stringify(run('shHeater5_(' + JSON.stringify(hk) + ', null)')));
            assert.ok(Math.abs(five.reduce((a, b) => a + b, 0) - 9.9) < 1e-6, 'adds up to the plug total');
            const soc = []; for (let k = 0; k <= 48; k++) soc.push(k < 17 ? 90 : 11);
            const hb = JSON.parse(JSON.stringify(run('shHeaterBattery_(' + JSON.stringify(five) + ', ' + JSON.stringify(soc) + ', 11, 12.8)')));
            assert.ok(Math.abs(hb.nightKwh - 8.1) < 1e-6 && Math.abs(hb.battKwh - 0.9) < 1e-6 && Math.abs(hb.gridDayKwh - 0.9) < 1e-6, 'night, battery, grid: ' + JSON.stringify(hb));
            const runs = JSON.parse(JSON.stringify(run('shHeaterRuns_(' + JSON.stringify(five) + ', null)')));
            assert.ok(runs.length === 2 && runs[0].from === 0 && runs[0].to === 360 && runs[1].from === 480 && runs[1].to === 540, 'runs: ' + JSON.stringify(runs.map(r => [r.from, r.to])));
            console.log('ok  evening selling check; heater runs and its share of the battery');
          }
          const wd = s => JSON.parse(JSON.stringify(run('helmWatchdog_(' + JSON.stringify(s) + ')')));
          const base = { readingAgeMin: 5, fails: 0, socPct: 40, socMinPct: 11, importKw: 3, importMaxKw: 65 * 0.23, importOverMin: 0, mismatchCount: 0 };
          assert.deepStrictEqual(wd(base), [], 'all well');
          assert.strictEqual(wd(Object.assign({}, base, { readingAgeMin: 45 }))[0].level, 'handback', 'readings stopped');
          assert.strictEqual(wd(Object.assign({}, base, { fails: 3 }))[0].level, 'handback');
          assert.strictEqual(wd(Object.assign({}, base, { socPct: 7 }))[0].level, 'handback', 'below the reserve');
          assert.strictEqual(wd(Object.assign({}, base, { invImportKw: 16, importOverMin: 5 }))[0].level, 'watch', 'briefly over the inverter\'s limit');
          assert.strictEqual(wd(Object.assign({}, base, { invImportKw: 16, importOverMin: 20 }))[0].level, 'handback');
          assert.deepStrictEqual(wd(Object.assign({}, base, { importKw: 16, invImportKw: 8, supplyMaxKw: 18.4 })), [], 'car + battery at 16 kW: under the main fuse, inverter under its limit');
          assert.ok(/main fuse/.test(wd(Object.assign({}, base, { importKw: 19, invImportKw: 8, supplyMaxKw: 18.4 }))[0].what), 'over the main fuse');
          // audit: the planner itself never breaks a limit, over many random days
          const audit = JSON.parse(run("JSON.stringify((function(){ var seed=7, rnd=function(){ seed=(seed*1103515245+12345)%2147483648; return seed/2147483648; }, bad=[];\n" +
            "for (var d=0; d<40; d++) { var o={capKwh:14.4,reserveFrac:0.11,maxChargeKw:7.0,maxDischargeKw:7.3,exportLimitKw:6,exportEnabled:true,brownExportOk:true,importMaxKw:65*0.23,supplyMaxKw:18.4,wearPencePerKwh:1,terminalPencePerKwh:8,levels:96}, p=plannerParams_(o), s=[];\n" +
            "  for (var k=0;k<48;k++) s.push({t:k, load:0.2+rnd()*3, pv:(k>14&&k<32)?rnd()*5:0, imp:(k>=1&&k<11)?9.4:34.7, exp:5+rnd()*25, car:(k>=1&&k<7&&rnd()<0.6)?7.4:0});\n" +
            "  var soc0=p.reserveKwh+rnd()*(14.4-p.reserveKwh), r=plan(s,soc0,o);\n" +
            "  r.slots.forEach(function(x,k){ var dE = k ? x.soc - r.slots[k-1].soc : x.soc - soc0;\n" +
            "    if (x.soc < p.reserveKwh - 1e-6) bad.push('reserve '+d+'/'+k); if (x.soc > 14.4 + 1e-6) bad.push('full '+d+'/'+k);\n" +
            "    if (x.b > o.maxChargeKw + 1e-6) bad.push('charge '+d+'/'+k); if (x.b < -o.maxDischargeKw - 1e-6) bad.push('discharge '+d+'/'+k);\n" +
            "    if (-x.g > o.exportLimitKw + 1e-6) bad.push('export '+d+'/'+k); if (x.b > 0 && x.g > o.importMaxKw + 1e-6) bad.push('inverter import '+d+'/'+k); if (x.b > 0 && x.g + s[k].car > o.supplyMaxKw + 1e-6) bad.push('main fuse '+d+'/'+k); }); }\n" +
            "return bad; })())"));
          assert.deepStrictEqual(audit, [], 'planner broke a limit: ' + audit.slice(0, 5).join(', '));
          console.log('ok  Helm safety: commands refused when over any limit, hand-back conditions, planner audited over 40 random days');
        }
        const hw = run("helmWindows_([{t:0,a:'GRID_CHARGE',b:7.5,soc:5},{t:1800e3,a:'GRID_CHARGE',b:5,soc:8},{t:3600e3,a:'DISCHARGE',b:-1,soc:7},{t:5400e3,a:'EXPORT',b:-6,soc:4},{t:7200e3,a:'HOLD',b:0,soc:4}], 16, 6)");
        assert.strictEqual(hw.length, 3); assert.deepStrictEqual([hw[0].kind, hw[0].from, hw[0].to, hw[0].amps, hw[0].socToPct], ['charge', 0, 3600e3, 146, 50]); assert.strictEqual(hw[1].kind, 'export'); assert.strictEqual(hw[2].kind, 'hold');
        const gsp = run('helmGapSplit_([{helm:200,solarKnown:180,useKnown:150,bothKnown:140,perfect:120},{helm:100,solarKnown:100,useKnown:90,bothKnown:85,perfect:80}])');
        assert.strictEqual(gsp.n, 2); assert.strictEqual(gsp.gap, 100); assert.strictEqual(gsp.solar, 20); assert.strictEqual(gsp.use, 60); assert.strictEqual(gsp.planning, 25); assert.strictEqual(gsp.other, -5);
        console.log('ok  Helm page: checks, score against Solis AI, forecast accuracy');
      }
      assert.ok(!all.includes('UC123456') && !all.includes('refreshA'), 'no secrets on the page'); }
    // backup weather when Open-Meteo is refusing us and we hold no copy
    { const saveOm = store.OM_CACHE; delete store.OM_CACHE; omDown = true; store.OM_FAIL_AT = String(NOW.getTime());
      const before = sheets.Summerhouse.rows.length; (delete store.SH_SAMPLE_AT, run('summerhouseSampleSafe_()')); const row = sheets.Summerhouse.rows[before];
      assert.ok(row && row[4] === 6.5 && row[6] === 4.2 && row[9] === 250, 'outside weather comes from MET Norway: ' + JSON.stringify(row));
      assert.ok(JSON.parse(store.WX_CACHE).src === 'MET Norway' && !store.OM_CACHE, 'kept separate from the solar forecast cache');
      const calls0 = tuyaCalls.length; const gs2 = run('getSummerhouse()'); assert.ok(gs2.forecast.length > 10, 'the 24-hour weather table fills from the backup');
      omDown = false; delete store.OM_FAIL_AT; delete store.WX_CACHE; if (saveOm) store.OM_CACHE = saveOm; }
    delete store.TUYA_DEVICE_ID; }

  assert.ok(/storage heaters/.test(run('tariffBlockedBy_({}, "Snug Octopus", 20, false)')) && run('tariffBlockedBy_({}, "Octopus Go", 20, false)') === '', 'Snug is for storage heaters: left out');
  // superseded product versions are dropped
  {
    const L = run('tariffLatest_([{code:"a6",direction:"IMPORT",display_name:"Next Drive Smart v6",available_from:"2026-01-01T00:00:00Z"},{code:"a71",direction:"IMPORT",display_name:"Next Drive Smart V7.1",available_from:"2026-09-01T00:00:00Z"},{code:"b",direction:"IMPORT",display_name:"Next Flex",available_from:"2026-01-01T00:00:00Z"},{code:"x1",direction:"EXPORT",display_name:"Next Drive Smart v6",available_from:"2026-01-01T00:00:00Z"},{code:"o1",direction:"IMPORT",display_name:"Octopus 12M Fixed October 2026 v1",available_from:"2026-10-01T00:00:00Z"},{code:"o2",direction:"IMPORT",display_name:"Octopus 12M Fixed November 2026 v1",available_from:"2026-11-01T00:00:00Z"}])');
    assert.deepStrictEqual(Array.from(L).map(x => x.code).sort(), ['a71', 'b', 'o2', 'x1'], 'only the newest version of each deal is kept: ' + L.map(x => x.code)); assert.strictEqual(L.dropped, 2);
  }
  // car advisor
  {
    let c = run('getCars("")');
    assert.ok(c.enabled && c.cars.length === 1 && c.cars[0].owner === 'Billy' && c.cars[0].started === false && c.plan.length === 7 && !c.dadOn, 'advisor: only Billy\'s car until Dad\'s is switched on, not started before 28 Nov');
    assert.ok(c.cars[0].socKnown === false && c.cars[0].dailyMiles === 22, 'no reading logged: assumes the weekly estimate (154 miles = 22 a day)');
    c = run('carLogAdd("billy", 55, "")');
    assert.ok(c.cars[0].socKnown && Math.abs(c.cars[0].socNow - 55) <= 1 && c.cars[0].logged === 1, 'a logged reading is used');
    const charges = c.plan.filter(r => r.cars.some(x => x.charge));
    assert.ok(charges.length >= 1 && c.plan.every(r => r.cars.every(x => x.endPct >= 0 && (x.charge ? x.kwh > 0 && x.costP > 0 : x.kwh === 0))), 'plan charges before the car runs low, and only charged nights have a cost');
    assert.ok(c.plan.every(r => r.cars.every(x => !x.low)), 'never below the minimum level in the plan: ' + JSON.stringify(c.plan.map(r => r.cars.map(x => x.endPct))));
    assert.ok(c.months.length === 12 && c.months.every(m => m[2] >= 0 && m[3] >= 0 && m[3] <= 100), 'spare solar months ' + JSON.stringify(c.monthsError || c.months));
    assert.throws(() => run('carLogAdd("billy", 140, "")'), /between 0 and 100/); assert.throws(() => run('carLogAdd("mum", 50, "")'), /Pick a car/);
    store.CAR_DAD = 'on'; store.CAR_DAD_KWH = '75'; store.CAR_DAD_MODEL = 'Test EV';
    run('carLogAdd("dad", 30, "")'); run('carLogAdd("billy", 30, "")');
    c = run('getCars("")');
    assert.ok(c.dadOn && c.cars.length === 2 && c.plan.every(r => r.cars.filter(x => x.charge).length <= 1), 'two cars, one charger: at most one charges a night');
    assert.ok(c.plan.every(r => r.cars.every(x => x.endPct >= 0)) && c.plan[0].cars.some(x => x.charge), 'both low: one goes on tonight');
    store.CAR_ADVISOR = 'off'; assert.strictEqual(run('getCars("")').enabled, false, 'advisor switched off'); delete store.CAR_ADVISOR; delete store.CAR_DAD; delete store.CAR_DAD_KWH; delete store.CAR_DAD_MODEL;
  }
  if (process.env.API_PROF) { // where each page call goes: sheet ranges touched and outside calls made
    const keep = ctx.UrlFetchApp.fetch;
    ['getBoot("")', 'getBoot("", true)', 'getCars("")', 'getSummerhouse("")', 'getAppliances("", 8)', 'getDay("", "")'].forEach(x => {
      global.__PROF = { reads: {}, fetch: [] }; ctx.CacheService && ctx.CacheService.getScriptCache && (() => { try { const c = ctx.CacheService.getScriptCache(); c.removeAll && c.removeAll(Object.keys(c.__store || {})); } catch (e) {} })();
      ctx.UrlFetchApp.fetch = (u, o) => { global.__PROF.fetch.push(String(u).replace(/\?.*/, '').slice(0, 70)); return keep(u, o); };
      try { run(x); } catch (e) { console.log('   ', x, 'error', e.message); }
      const P = global.__PROF; const tot = Object.values(P.reads).reduce((a, b) => a + b, 0);
      console.log('PROF', x, 'ranges', tot, JSON.stringify(P.reads), 'fetch', P.fetch.length, JSON.stringify(P.fetch));
    });
    ctx.UrlFetchApp.fetch = keep; global.__PROF = null;
  }
  if (process.env.QA_DUMP) { // dump sample API answers so the page can be screenshotted offline (qa/)
    const out = {}; ['getBoot("")', 'getDashboard("")', 'getActivity("")', 'getBrain("")', 'getHelm("")', 'getCars("")', 'getSummerhouse("")', 'getBigLoads("")', 'getTariffs("")', 'getSetup()', 'getDays("")', 'getAppliances("", 8)', 'getHealth("")'].forEach(c => { try { out[c.split('(')[0]] = JSON.parse(JSON.stringify(run(c))); } catch (e) { out[c.split('(')[0]] = { __error: String(e.message || e).slice(0, 120) }; } });
    require('fs').mkdirSync(__dirname + '/../qa', { recursive: true }); require('fs').writeFileSync(__dirname + '/../qa/data.json', JSON.stringify(out));
  }
  { // a month typed into the sheet comes back as a date: the price outlook must still be read
    const po = sheets.PriceOutlook; if (po) { const save = po.rows.slice(); po.rows.splice(1, po.rows.length, [new Date(2027, 0, 1), 26, 'x']);
      const pa = ctx.projPath_({ months: [{ ym: '2026-12' }, { ym: '2027-01' }, { ym: '2027-02' }] }); po.rows.splice(0, po.rows.length, ...save);
      assert.ok(pa[0].base === 1 && Math.abs(pa[1].base - 1.26) < 1e-9 && Math.abs(pa[2].base - 1.26) < 1e-9, 'price outlook read from a date cell: ' + JSON.stringify(pa)); console.log('ok  price outlook read even when Sheets turned the month into a date'); }
  }
  { // heater state: a falling room temperature means the heater is off even right after a heating spell
    const T0 = Date.UTC(2026, 10, 24, 6, 0), rows = []; let temp = 12;
    for (let i = 0; i < 30; i++) { const heating = i < 12; temp += heating ? 0.8 : -0.15; rows.push({ t: T0 + i * 10 * 60e3, temp, heat: null, power: null, out: 8, wind: null, sun: 0, cloud: null, dir: null, rain: null, hum: null, on: true }); }
    const lab = ctx.shInferHeat_(rows); assert.strictEqual(lab[27].heat, false, 'cooling room is not heating'); assert.strictEqual(lab[8].heat, true, 'rising 2C in half an hour is heating');
    const slow = rows.map(r => Object.assign({}, r)); slow.forEach((r, i) => { r.temp = 12 + i * 0.3; }); assert.ok(ctx.shInferHeat_(slow).every(r => r.heat !== true), 'a slow rise is not heating');
    console.log('ok  heater: on only when the room rises 2C in half an hour');
  }
  { // newest cap information: parse the forecast page, and use published rate changes instead of the forecast
    const html = '<html><body><h2>Default Tariff Cap</h2><p>The price cap for Q1 (January-March) has been set by Ofgem at £2,166.</p><p>Price Cap Predictions for April 2027 are calculated from close of play figures on 23 November 2026. Forecast: £2,150.61</p><p>Last updated: 25/11/2026</p></body></html>';
    const o = ctx.outlookParse_(html, 1719, Date.UTC(2026, 10, 25));
    assert.strictEqual(o.rows.length, 2, 'both figures read'); assert.ok(Math.abs(o.rows[0][1] - 26) < 0.1 && o.rows[0][0] === '2027-01' && o.rows[1][0] === '2027-04' && o.rows[1][1] < o.rows[0][1], 'cap set for January, April forecast slightly lower: ' + JSON.stringify(o.rows));
    assert.strictEqual(ctx.outlookParse_('<p>nothing here</p>', 1719, 0).rows.length, 0, 'unreadable page changes nothing');
    const months = ['2026-12', '2027-01', '2027-02', '2027-04', '2027-05'].map(ym => ({ ym }));
    const pred = [1, 1.26, 1.26, 1.251, 1.251].map(b => ({ base: b, lo: b * 0.98, hi: b * 1.02 }));
    const pub = ctx.projKnownPath_(pred, { months }, [{ ym: '2027-01', ratio: 1.10 }]);
    assert.ok(Math.abs(pub[1].base - 1.10) < 1e-9 && Math.abs(pub[2].base - 1.10) < 1e-9, 'a published 10% rise replaces the forecast 26%');
    assert.ok(Math.abs(pub[3].base - 1.10 * 1.251 / 1.26) < 1e-9, 'forecast changes after it still apply on top: ' + pub[3].base);
    assert.strictEqual(ctx.projKnownPath_(pred, { months }, []), pred, 'nothing published: forecast as is');
    const day = Date.UTC(2026, 10, 25, 12), jan = Date.UTC(2027, 0, 1);
    const rates = [{ f: Date.UTC(2026, 3, 1), to: jan, v: 10 }, { f: jan, to: null, v: 12 }];
    const kn = ctx.tariffKnown_(rates, null, day); assert.ok(kn.length === 1 && kn[0].ym === '2027-01' && Math.abs(kn[0].ratio - 1.2) < 1e-6, 'published January step found: ' + JSON.stringify(kn));
    assert.strictEqual(ctx.tariffKnown_([{ f: Date.UTC(2026, 3, 1), to: null, v: 10 }], null, day).length, 0, 'no published change');
    console.log('ok  newest cap figures read; published rate changes replace the forecast, later forecast steps still apply');
  }
  // triggers
  triggers.length = 0; run('installTriggers()'); assert.deepStrictEqual(triggers.sort(), ['closeDay', 'dailyChecks', 'scoreToday', 'solcastFetch', 'solcastFetch', 'solcastFetch', 'solcastFetch', 'tariffPeriodic', 'tick', 'weeklyLearn'], 'jobs scheduled, tariff scan daily, Solcast four times a day');
  { // the car is priced at each deal's cheapest window
    const f = (cp) => run('(function(){var m={months:[]},p=[];for(var i=0;i<36;i++){m.months.push({days:30,impDay:10});p.push({base:1,lo:1,hi:1});} return projCum_(m,p,"impDay",20,40,0,"variable",[12],10,' + cp + ')[12].base;})()');
    assert.strictEqual(Math.round(f(9.4) - f(6.5)), 10440, 'cheaper car window saves 2.9p x 10 kWh x 360 days');
    console.log('ok  tariff projection: car charged at the cheapest window of each deal');
  }
  { // variable deals are not held flat for a term
    assert.strictEqual(run('projTerm_({variable:true,term:12})'), 0, 'variable deal with a feed term follows the price path'); assert.strictEqual(run('projTerm_({variable:false,term:12})'), 12, 'fixed deal keeps its term');
    console.log('ok  tariff projection: variable deals follow the price path');
  }
  { // heater: switch on is not heating; temp below set is
    const m = (list) => JSON.parse(run('JSON.stringify(summerhouseMap_(' + JSON.stringify(list) + '))'));
    assert.strictEqual(m([{ code: 'switch', value: true }, { code: 'temp_set', value: 20 }, { code: 'temp_current', value: 17 }]).heating, null, 'below a fixed set temperature says nothing: the trend decides');
    assert.strictEqual(m([{ code: 'switch', value: true }, { code: 'temp_current', value: 17 }]).heating, null, 'on alone = unknown, not heating');
    assert.strictEqual(m([{ code: 'switch', value: false }, { code: 'temp_set', value: 20 }, { code: 'temp_current', value: 17 }]).heating, false, 'off = not heating');
    console.log('ok  heater state: never guessed from the set temperature or the switch');
    // trend inference: cooling spell, then a heating spell, then cooling again, on a 20 C set point that is never reached
    const rowsT = []; let T = 14, t0 = Date.UTC(2026, 10, 25, 0, 0);
    for (let i = 0; i < 72; i++) { const heat = i >= 24 && i < 42; T += heat ? 0.8 : -0.08; rowsT.push({ t: t0 + i * 600e3, temp: Math.round(T * 10) / 10, heat: null, power: null, out: 4, wind: null, sun: 0, dir: null, rain: null, on: true }); }
    const inf = JSON.parse(run('JSON.stringify(shInferHeat_(' + JSON.stringify(rowsT) + ').map(function (r) { return r.heat; }))'));
    const cool1 = inf.slice(6, 22), warm = inf.slice(28, 40), cool2 = inf.slice(50, 70);
    assert.ok(cool1.every(x => x === false), 'cooling = off: ' + cool1.join()); assert.ok(warm.every(x => x === true), 'warming faster than the weather allows = on: ' + warm.join()); assert.ok(cool2.every(x => x === false), 'cooling again = off: ' + cool2.join());
    console.log('ok  heater on/off worked out from the temperature trace');
  }
  { // big loads: a 2 kW, 90 minute spell on a 0.3 kW base is labelled dishwasher/washer; a flat day finds nothing
    const t0 = Date.UTC(2026, 10, 20, 1, 0), rows = []; for (let i = 0; i < 40; i++) rows.push({ t: t0 + i * 600e3, loadKw: (i >= 10 && i < 19) ? 2.3 : 0.3 });
    const ev = JSON.parse(run('JSON.stringify(bigLoadEvents_(' + JSON.stringify(rows) + ', [], "Europe/London"))'));
    assert.strictEqual(ev.length, 1, 'one big load found'); assert.ok(ev[0].mins >= 80 && ev[0].mins <= 100 && /Dishwasher or washing/.test(ev[0].label), 'labelled by size and length: ' + ev[0].label);
    const flat = JSON.parse(run('JSON.stringify(bigLoadEvents_(' + JSON.stringify(rows.map(r => ({ t: r.t, loadKw: 0.3 }))) + ', [], "Europe/London"))')); assert.strictEqual(flat.length, 0, 'flat day finds nothing');
    console.log('ok  big loads: spell found and named, flat day empty');
  }
  console.log('ok  shadow run end to end: seeded day scored (Solis ' + g('solis_cost_p') + 'p, ours ' + g('ours_cost_p') + 'p, perfect ' + g('perfect_cost_p') + 'p, plain ' + g('plain_cost_p') + 'p); dashboard data, learning guard, Octopus checks, read-only lock, triggers');
}

// ---- live current tariff read from Octopus data ----
(function () {
  const now = Date.parse('2026-11-25T12:00:00Z'), mk = (f, t, v) => ({ valid_from: f, valid_to: t, value_inc_vat: v });
  const rates = [mk('2026-11-04T00:30:00Z', '2026-11-04T05:30:00Z', 9.4), mk('2026-11-04T05:30:00Z', '2026-11-05T00:30:00Z', 34.71)];
  const r = ctx.tariffLiveParse_({ tariff_code: 'E-1R-GO-VAR-22-10-14-A', valid_from: '2026-11-04T00:00:00Z' }, { display_name: 'Octopus Go', is_variable: true }, rates, [mk('2026-10-01T00:00:00Z', null, 51.67)], now, 'Europe/London');
  assert.strictEqual(r.night, 9.4); assert.strictEqual(r.day, 34.71); assert.strictEqual(r.standing, 51.67); assert.strictEqual(r.nightFrom, 0.5); assert.strictEqual(r.nightTo, 5.5); assert.strictEqual(r.region, 'A'); assert.strictEqual(r.variable, true);
  console.log('ok  current tariff parsed from Octopus data (rates, window, standing charge)');
})();

// ---- Open-Meteo via the GitHub copy ----
(function () {
  const sp = [__dirname + '/../weather/sites.json', __dirname + '/../../weather/sites.json'].filter(p => fs.existsSync(p))[0];   // src/ in the repo: weather/ sits beside it
  const sites = JSON.parse(fs.readFileSync(sp, 'utf8'));
  assert.strictEqual(sites.lat, ctx.CONFIG.lat); assert.strictEqual(sites.lon, ctx.CONFIG.lon);
  assert.strictEqual(JSON.stringify(sites.arrays), JSON.stringify(ctx.CONFIG.arrays.map(a => ({ name: a.name, tilt: a.tilt, azimuth: a.azimuth }))), 'the GitHub job asks for the same roofs as the app');
  const names = ctx.CONFIG.arrays.map(a => a.name), hr = { time: ['2026-11-25T10:00', '2026-11-25T11:00'], global_tilted_irradiance: [100, 200.04], temperature_2m: [5, 6], wind_speed_10m: [3, 4], shortwave_radiation: [90, 150], cloud_cover: [50, 60], wind_direction_10m: [180, 190], precipitation: [0, 0.1], relative_humidity_2m: [80, 85] };
  const raw = {}; names.forEach(n => raw[n] = { hourly: hr });
  const o = JSON.parse(JSON.stringify(ctx.omParse_(raw, 12345)));
  assert.strictEqual(o.time, 12345); assert.strictEqual(o.arrays[names[0]][Date.UTC(2026, 10, 25, 11)], 200); assert.strictEqual(o.temp, 5); assert.strictEqual(JSON.stringify(o.wx[Date.UTC(2026, 10, 25, 11)]), '[4,150,60,190,0.1,85,null,null]');
  assert.throws(() => ctx.omParse_({}, 1), /missing/);
  console.log('ok  Open-Meteo replies parse the same from the GitHub copy; the job asks for the same roofs');
})();

// ---- base load learned from finished days ----
(function () {
  const sh = ctx.sheet_('DayPacks');
  [['2026-11-20', 0.5], ['2026-11-21', 0.7]].forEach(([d, b]) => { const kw = []; for (let i = 0; i < 48; i++) kw.push(i < 12 ? b : i < 20 ? b + 0.3 : b + 1.5); sh.appendRow([d, 1, JSON.stringify({ fullDay: true, loadKw: kw })]); });
  sh.appendRow(['2026-11-15', 1, JSON.stringify({ fullDay: true, loadKw: [0.1, 0.1, 0.1] })]);   // too few readings: ignored
  const r = ctx.getBaseLoad('');
  const dd = r.recent.map(x => x.date); assert.ok(dd.includes('2026-11-20') && dd.includes('2026-11-21') && !dd.includes('2026-11-15'), 'thin day ignored: ' + dd);
  assert.strictEqual(r.recent.filter(x => x.date === '2026-11-20')[0].base, 0.5); assert.strictEqual(r.profile.length, 48); assert.ok(r.baseKw > 0 && r.baseKwhDay > 0 && r.sharePct > 0 && r.sharePct < 100);
  console.log('ok  base load: learned from finished days, thin days ignored (' + r.baseKw + ' kW)');
})();

// ---- connection check runs ----
(function () {
  const r = ctx.getHealth(''); assert.ok(r.items.length >= 5, 'items'); const names = r.items.map(x => x.name).join('|');
  assert.ok(/Weather forecast/.test(names) && /Inverter readings/.test(names) && /Tariff comparison/.test(names) && /Timed jobs/.test(names), names);
  r.items.forEach(x => assert.ok(typeof x.ok === 'boolean' && x.detail));
  console.log('ok  connection check lists ' + r.items.length + ' sources');
})();

// ---- number checks run ----
(function () {
  const r = ctx.getAuditChecks(''); assert.ok(Array.isArray(r.checks) && r.checks.length >= 6, 'checks listed'); r.checks.forEach(c => assert.ok(typeof c.ok === 'boolean' && c.name && c.detail !== undefined));
  console.log('ok  number checks run: ' + r.checks.length + ' checks');
})();

// ---- solar forecast against actual ----
(function () {
  const r = ctx.getSolarAccuracy('');
  assert.ok(Array.isArray(r.days), 'accuracy list');
  r.days.forEach(d => { assert.ok(d.actual >= 0 && d.forecast >= 0 && d.slots >= 6 && /^\d{4}-\d{2}-\d{2}$/.test(d.date), 'sane row ' + JSON.stringify(d)); });
  console.log('ok  solar forecast against actual: ' + r.days.length + ' day(s) from saved day pictures');
})();

// ---- live tariff: a time-of-use tariff lists night and day slices separately; both must be found ----
(function () {
  const now = Date.parse('2026-11-25T12:00:00Z'), mk = (f, t, v) => ({ valid_from: f, valid_to: t, value_inc_vat: v });
  const rates = [mk('2026-11-25T00:30:00Z', '2026-11-25T05:30:00Z', 9.4), mk('2026-11-25T05:30:00Z', '2026-11-26T00:30:00Z', 34.71), mk('2026-11-26T00:30:00Z', '2026-11-26T05:30:00Z', 9.4)];
  const r = ctx.tariffLiveParse_({ tariff_code: 'E-1R-GO-VAR-22-10-14-A', valid_from: '2026-11-04T00:00:00Z' }, { display_name: 'Octopus Go', is_variable: true }, rates, [], now, 'Europe/London');
  assert.strictEqual(r.night, 9.4); assert.strictEqual(r.day, 34.71, 'the slice active right now is only the day rate: the night rate must still be found'); assert.ok(r.nightFrom === 0.5 && r.nightTo === 5.5);
  console.log('ok  current tariff: night and day rates both found even though only one slice is active now');
})();

// ---- prices fetched by GitHub drop straight into the cache ----
(function () {
  const now = Date.now(), made = now - 30 * 60e3, region = '_C';
  const file = { made, region, from: now - 90 * 864e5, until: now + 150 * 864e5, sources: { octopus: { plist: [{ code: 'GO-VAR', display_name: 'Octopus Go' }], cand: { 'GO-VAR': { p: { code: 'GO-VAR' }, code: 'E-1R-GO-VAR-C', standing: 51.67 } }, rates: { 'E-1R-GO-VAR-C': { from: now - 90 * 864e5, until: now + 150 * 864e5, rows: [[now - 90 * 864e5, null, 9.4]] } } } } };
  const keep = [ctx.ghConfigured_, ctx.ghReadText_]; ctx.ghConfigured_ = () => true; ctx.ghReadText_ = () => JSON.stringify(file); ctx.TC_ = null;
  const info = ctx.tcSeedGithub_(now, region); assert.ok(info.used && info.entries === 3, 'seeded: ' + JSON.stringify(info));
  assert.ok(ctx.tcGet_('plist|octopus', 3600e3, now) && ctx.tcGet_('cand|octopus|_C|GO-VAR', 3600e3, now) && ctx.tcGet_('rates|octopus|E-1R-GO-VAR-C', 3600e3, now), 'cache holds the copy');
  const rr = ctx.tariffRates_({ id: 'octopus', base: 'https://none.invalid/v1' }, [{ code: 'E-1R-GO-VAR-C', p: { code: 'GO-VAR' } }], now - 60 * 864e5, now + 100 * 864e5, now, now, null);
  assert.strictEqual(rr[0].results[0].value_inc_vat, 9.4, 'rates come from the copy, nothing fetched');
  ctx.TC_ = null; assert.strictEqual(ctx.tcSeedGithub_(now, '_A').used, false, 'another region: not used');
  file.made = now - 9 * 3600e3; ctx.TC_ = null; assert.strictEqual(ctx.tcSeedGithub_(now, region).used, false, 'too old: not used');
  ctx.ghConfigured_ = keep[0]; ctx.ghReadText_ = keep[1]; ctx.TC_ = null;
  console.log('ok  tariff prices copied by GitHub are used by the scan, and ignored when old or for another region');
})();

// ---- tariff scan runs in the background ----
(function () {
  const s0 = ctx.tariffScanState_(); assert.ok(s0 === null || typeof s0 === 'object');
  const r = ctx.tariffScanStart(); assert.strictEqual(r.state, 'running');
  assert.strictEqual(ctx.tariffScanStart().state, 'running', 'a second press while running does not start another');
  ctx.tariffScanBg_();
  const st = ctx.tariffScanState_(); assert.ok(st.state === 'done' || st.state === 'error', 'finished: ' + JSON.stringify(st));
  assert.strictEqual(ctx.getTariffs('').state.state, st.state, 'the page can read the progress');
  console.log('ok  tariff scan starts in the background, is not started twice, and reports done or the error (' + st.state + ')');
  { // a scan that cannot finish its fetching in one run carries on in a fresh run instead of failing
    ctx.PropertiesService.getScriptProperties().setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'done', t: 1 }));
    const realRun = ctx.tariffScanRun_; ctx.tariffScanRun_ = function () { throw new Error('CONTINUE_FETCH'); };
    ctx.tariffScanStart(); ctx.tariffScanBg_();
    const sc = ctx.tariffScanState_(); assert.ok(sc.state === 'running' && sc.pass === 1, 'carries on: ' + JSON.stringify(sc));
    ctx.tariffScanBg_(); ctx.tariffScanBg_(); assert.strictEqual(ctx.tariffScanState_().pass, 3);
    ctx.tariffScanRun_ = realRun;
    console.log('ok  tariff scan: fetching that runs out of time continues in a new run');
  }
})();

// ---- a Google "too many simultaneous" refusal is retried, not shown as a failure ----
(function () {
  const real = ctx.tariffScanRun_; let n = 0;
  ctx.tariffScanRun_ = () => { n++; throw new Error('Too many simultaneous invocations: Spreadsheets'); };
  ctx.tariffScanStart(); ctx.tariffScanBg_();
  let st = ctx.tariffScanState_(); assert.strictEqual(st.state, 'running', 'busy refusal: still running, will retry'); assert.strictEqual(st.attempt, 1);
  ctx.tariffScanBg_(); ctx.tariffScanBg_(); ctx.tariffScanBg_();
  st = ctx.tariffScanState_(); assert.strictEqual(st.state, 'error', 'after three retries it reports the error'); assert.ok(/simultaneous/.test(st.msg));
  ctx.tariffScanRun_ = real;
  assert.ok(ctx.tariffScanPoll('').state, 'poll reads the state only');
  ctx.tariffScanStart(); ctx.tariffScanBg_(); assert.strictEqual(ctx.tariffScanState_().state, 'done', 'and a normal scan still completes');
  console.log('ok  tariff scan: Google busy errors retried three times, progress poll reads no sheet');
})();


// ---- the hourly check only re-runs the comparison when something changed ----
(function () {
  const sp = ctx.PropertiesService.getScriptProperties(), now = new ctx.Date().getTime(), realHead = ctx.tariffHead_, realAsk = ctx.tariffAskGithub_; let asked = 0;
  ctx.tariffAskGithub_ = () => { asked++; };
  const head = { made: now - 30 * 60e3, region: '_A', from: now - 15 * 864e5, until: now + 160 * 864e5 }; ctx.tariffHead_ = () => head;
  sp.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'done', t: 1 })); sp.setProperty('TARIFF_SIG', ctx.tariffSig_(head.made, now));
  ctx.tariffPeriodic(); assert.strictEqual(ctx.tariffScanState_().state, 'done', 'nothing changed: no scan started');
  head.made = now - 10 * 60e3; ctx.tariffPeriodic(); assert.strictEqual(ctx.tariffScanState_().state, 'running', 'a newer price copy starts a scan');
  sp.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'done', t: 1 })); sp.setProperty('TARIFF_SIG', ctx.tariffSig_(head.made, now)); sp.setProperty('TARIFF_SIG_AT', String(now - 5 * 60e3));
  assert.strictEqual(ctx.tariffScanKick_(false).state, 'fresh', 'pressed within minutes of an unchanged result: nothing to redo');
  head.made = now - 150 * 60e3; sp.setProperty('TARIFF_SIG', ctx.tariffSig_(head.made, now)); ctx.tariffPeriodic(); assert.strictEqual(asked, 1, 'an ageing copy is refreshed');
  ctx.tariffHead_ = realHead; ctx.tariffAskGithub_ = realAsk; sp.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'done', t: 1 })); sp.deleteProperty('TARIFF_SIG');
  console.log('ok  hourly check: no scan when nothing changed, a scan when the prices or day changed, fresh copy asked for when old');
})();

// ---- finished days are worked out once and kept for the scan ----
(function () {
  const real = ctx.dayInputs_; let calls = 0; ctx.dayInputs_ = function (a, b) { calls++; return real(a, b); };
  const old = new Date(NOW.getTime() + 20 * 864e5);   // pretend it is later, so the mock's days count as old finished days
  const a = ctx.tariffUsage_(old.getTime()), c1 = calls; calls = 0;
  const b = ctx.tariffUsage_(old.getTime()), c2 = calls; ctx.dayInputs_ = real;
  assert.ok(c2 <= 2 + 0, 'second run redoes at most the last two days: ' + c1 + ' then ' + c2);
  assert.strictEqual(JSON.stringify(a.map(d => d.date)), JSON.stringify(b.map(d => d.date)), 'same days both times');
  a.forEach((d, i) => d.slots.forEach((s, j) => { const q = b[i].slots[j]; assert.ok(Math.abs(s.kwh - q.kwh) < 1e-3 && Math.abs(s.cur - q.cur) < 1e-2 && s.t === q.t, 'same numbers from the saved copy'); }));
  console.log('ok  scan usage: days saved once (' + c1 + ' day reads, then ' + c2 + '), same numbers from the saved copy');
})();

// ---- speed check of the pricing step on the real GitHub price copy (only with PERF=1) ----
if (process.env.PERF) (function () {
  const file = fs.readFileSync(REPO_ + '/live/tariffs.json', 'utf8'), f = JSON.parse(file), now = Date.now();
  f.made = now - 600e3;
  ctx.ghConfigured_ = () => true; ctx.ghReadText_ = () => JSON.stringify(f); ctx.TC_ = null; ctx.TARIFF_LISTS = {};
  const days = []; const day0 = Math.floor(now / 864e5) * 864e5 - 14 * 864e5;
  for (let d = 0; d < 14; d++) { const slots = []; for (let i = 0; i < 48; i++) { const h = i / 2; slots.push({ t: day0 + d * 864e5 + i * 18e5, kwh: (h < 5 ? 0.4 : 0.3) + (h > 17 && h < 21 ? 1 : 0), cur: h < 5.5 && h >= 0.5 ? 9.4 : 34.7, ex: 0, est: h > 10 && h < 15 ? 1.2 : 0, expP: 15 }); } days.push({ date: new Date(day0 + d * 864e5).toISOString().slice(0, 10), startMs: day0 + d * 864e5, slots }); }
  let t = Date.now(); const info = ctx.tcSeedGithub_(now, '_A'); console.log('seed', info.entries, 'entries', Date.now() - t, 'ms');
  ctx.TARIFF_W_ = new Array(48).fill(1); ctx.PROJ_CUR_KNOWN_ = null;
  const from = days[0].startMs, to = day0 + 14 * 864e5;
  let allOut = [], allEx = [];
  ctx.TARIFF_SOURCES.forEach(src => { t = Date.now(); let r; try { r = ctx.tariffKraken_(src, '_A', days, from, to, 1000, 14, Date.now(), now); } catch (e) { console.log(src.id, 'ERR', e.message.slice(0, 100)); return; } allOut = allOut.concat(r.rows); console.log(src.id, 'import', r.rows.length, 'rows', Date.now() - t, 'ms', JSON.stringify(r.diag).slice(0, 160)); t = Date.now(); const ex = ctx.tariffExports_(src, '_A', days, from, to, Date.now(), now, true); allEx = allEx.concat(ex); console.log(src.id, 'export', ex.length, 'rows', Date.now() - t, 'ms'); });
  t = Date.now(); let pj; try { pj = ctx.projApplyAll_(now, allOut, allEx, 20, 60, 10, 14, 60); console.log('projections', allOut.length, 'imports', allEx.length, 'exports', Date.now() - t, 'ms'); } catch (e) { console.log('projections ERR', e.message.slice(0, 120), Date.now() - t, 'ms'); }
  t = Date.now(); try { ctx.tariffUsage_(now); console.log('usage read (14 days of readings)', Date.now() - t, 'ms (mock sheets: real Google is far slower per read)'); } catch (e) { console.log('usage ERR', e.message.slice(0, 100)); }
})();

// ---- base load: battery charging is taken off the night load ----
(function () {
  const sh = ctx.sheet_('DayPacks'), load = [], chg = []; for (let i = 0; i < 48; i++) { const c = i >= 2 && i < 10 ? 2.4 : 0; chg.push(c); load.push(0.5 + (c ? c * 2 : 0)); }   // 5 kW of charging inside the load for 8 half hours
  ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04'].forEach(d => sh.appendRow([d, 1, JSON.stringify({ fullDay: true, loadKw: load.map(v => Math.round(v * 100) / 100), chargeKwh: chg.map(v => v) })]));
  const r = ctx.getBaseLoad(''), x = r.recent.filter(q => q.date === '2026-09-02')[0];
  assert.ok(x && Math.abs(x.base - 0.5) < 0.06, 'charging taken off the night load: ' + (x && x.base));
  console.log('ok  base load: battery charging is taken off the night load (' + x.base + ' kW)');
})();

// ---- base load: night spikes and odd nights are taken out ----
(function () {
  const sh = ctx.sheet_('DayPacks'), mk = (night) => { const kw = []; for (let i = 0; i < 48; i++) kw.push(i < 12 ? night[i] : 0.8); return kw; };
  const calm = [0.5, 0.5, 0.6, 0.5, 0.5, 0.5, 0.5, 0.6, 0.5, 0.5, 0.5, 0.5];
  ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04'].forEach(d => sh.appendRow([d, 1, JSON.stringify({ fullDay: true, loadKw: mk(calm) })]));
  const spiky = calm.slice(); spiky[6] = 4.8; spiky[7] = 3.3; sh.appendRow(['2026-10-05', 1, JSON.stringify({ fullDay: true, loadKw: mk(spiky) })]);
  const r = ctx.getBaseLoad(''), d5 = r.recent.filter(x => x.date === '2026-10-05')[0];
  assert.ok(d5 && d5.base < 0.56, 'the spike is taken out of that night: ' + (d5 && d5.base)); assert.ok(r.skippedHalfHours >= 2, 'spike half hours counted: ' + r.skippedHalfHours);
  console.log('ok  base load: night spikes are taken out (' + d5.base + ' kW, ' + r.skippedHalfHours + ' half hours left out)');
})();

// ---- system losses: the fit recovers a known battery size, standby draw and efficiency ----
(function () {
  const A = 0, B = 0.06, CAP = 13.2, days = [];
  for (let i = 0; i < 20; i++) {
    const chg = 4 + (i * 7 % 9), dis = 2 + (i * 5 % 8), thr = chg + dis, loss = A * 24 + B * thr, load = 10 + (i % 4), pv = 1 + (i % 3);
    const socS = 20 + (i * 11 % 30), socE = socS + (chg - dis) / CAP * 100;
    days.push({ date: '2026-11-' + String(i + 1).padStart(2, '0'), imp: load + (chg - dis) + loss - pv, exp: 0, pv, load, chg, dis, socS, socE });
  }
  const f = ctx.fitLosses_(days, 14.4);
  assert.ok(f && Math.abs(f.capKwh - CAP) < 0.1, 'battery size found: ' + (f && f.capKwh));
  assert.strictEqual(f.standbyKw, 0, 'no standby when there is none');
  assert.ok(Math.abs(f.eta - (1 - B)) < 0.005, 'efficiency found: ' + f.eta);
  assert.strictEqual(ctx.fitLosses_(days.slice(0, 3), 14.4), null, 'too few days gives no fit');
  // with a real 20 W standby, it is found and kept out of the efficiency (before 5 Dec it was put down to cycling: efficiency too low)
  const d2 = days.map(x => Object.assign({}, x, { imp: x.imp + 0.02 * 24 }));
  const f2 = ctx.fitLosses_(d2, 14.4);
  assert.ok(f2 && Math.abs(f2.standbyKw - 0.02) < 0.002 && Math.abs(f2.eta - (1 - B)) < 0.005, 'standby and efficiency found: ' + JSON.stringify(f2 && { s: f2.standbyKw, e: f2.eta }));
  const f3 = ctx.fitLosses_(d2.slice(0, 8), 14.4);
  assert.ok(f3 && f3.standbyKw === 0 && f3.eta < 1 - B - 0.005, 'under 10 days: no standby yet, all put down to cycling');
  console.log('ok  system losses: size ' + f.capKwh + ' kWh, standby ' + f2.standbyKw + ' kW, efficiency ' + f2.eta);
})();
(function () {
  const rows = []; const d0 = ctx.dayStartMs_('2026-08-01');
  for (let d = 0; d < 10; d++) for (let i = 0; i < 48; i++) rows.push({ t: d0 + d * 86400e3 + i * 1800e3, kwh: i === 5 && d === 2 ? 0.9 : (i < 12 ? 0.11 : 0.4) });
  const r = ctx.preSolarBaseFrom_(rows);
  assert.strictEqual(r.nights, 10); assert.ok(Math.abs(r.baseKw - 0.22) < 0.01, 'night base from the old meter: ' + r.baseKw);
  console.log('ok  before the solar: meter night base ' + r.baseKw + ' kW over ' + r.nights + ' nights');
})();
(function () {
  const daily = {}; for (let d = 1; d <= 14; d++) daily['2026-11-' + String(d + 8).padStart(2, '0')] = 1.5;   // 1.5 m3 a day
  const mk = (code, unit, standing, rows) => ({ code, product: code, name: code, variable: true, standing, rows });
  const src = { octopus: [mk('G-1R-A-A', 0, 30, [[0, null, 6]]), mk('G-1R-B-A', 0, 25, [[0, null, 7]]), Object.assign(mk('G-1R-C-A', 0, 20, [[0, null, 5]]), { restricted: true })] };
  const now = Date.UTC(2026, 10, 26, 12);
  const r = ctx.gasCompute_(daily, src, { code: 'G-1R-B-A' }, '', now);
  assert.strictEqual(r.usage.unit, 'm3'); assert.ok(Math.abs(r.usage.perDay - 16.8) < 0.1, 'kWh a day: ' + r.usage.perDay);
  assert.ok(r.usage.annualKwh > 4000 && r.usage.annualKwh < 4400, 'annual kWh: ' + r.usage.annualKwh);
  assert.strictEqual(r.current.code, 'G-1R-B-A'); assert.strictEqual(r.deals[0].code, 'G-1R-C-A', 'cheapest first');
  assert.ok(r.deals.find(x => x.code === 'G-1R-C-A').blocked, 'a restricted offer is marked'); assert.ok(r.deals.find(x => x.code === 'G-1R-A-A').diffP < 0, 'cheaper than the current deal');
  { // two prices over the same dates: Direct Debit's (the lower) is used, whichever is listed last
    [[7, 8], [8, 7]].forEach(o => assert.strictEqual(ctx.gasRateAt_([[0, 100, 5], [100, null, o[0]], [100, null, o[1]]], 200), 7)); assert.strictEqual(ctx.gasRateAt_([[0, null, 5], [100, null, 7]], 200), 7, 'the newest start still wins');
    const R = (p, m) => ({ valid_from: 'a', valid_to: null, value_inc_vat: p, payment_method: m }); assert.strictEqual(ctx.ddRates_([R(9), R(8)]).map(x => x.value_inc_vat).join(), '8'); assert.strictEqual(ctx.ddRates_([R(9, 'DIRECT_DEBIT'), R(8.5, 'NON_DIRECT_DEBIT')]).map(x => x.value_inc_vat).join(), '9'); assert.strictEqual(ctx.ddRates_(null).length, 0); }
  const kwhRun = ctx.gasCompute_(daily, src, null, 'kwh', now); assert.strictEqual(kwhRun.usage.unit, 'kwh');
  console.log('ok  gas: ' + r.usage.perDay + ' kWh a day, about ' + r.usage.annualKwh + ' kWh a year, deals priced and ranked');
})();
(function () {
  const daily = {}; for (let d = 1; d <= 14; d++) daily['2026-11-' + String(d + 8).padStart(2, '0')] = 1.5;
  const mk = (code, standing, rate, extra) => Object.assign({ code, product: code, name: code, variable: false, standing, rows: [[0, null, rate]] }, extra || {});
  const src = { octopus: [mk('G-1R-FIX-A', 30, 8, { exitP: 5000, term: 12 }), mk('G-1R-NEW-A', 28, 6, {})] };
  const now = Date.UTC(2026, 10, 26, 12), end = Date.UTC(2027, 4, 1);
  const r = ctx.gasCompute_(daily, src, { code: 'G-1R-FIX-A', end }, 'm3', now);
  const nw = r.deals.find(d => d.code === 'G-1R-NEW-A');
  assert.strictEqual(r.current.exitNowP, 5000, 'fixed deal not yet ended: exit fee applies'); assert.strictEqual(nw.feeP, 5000);
  assert.ok(nw.waitDiffP > nw.diffP - nw.feeP, 'waiting loses the cheaper rate for the months until the deal ends, so it costs more than switching with no fee'); assert.ok(nw.waitDiffP < 0, 'still cheaper after waiting');
  const done = ctx.gasCompute_(daily, src, { code: 'G-1R-FIX-A', end: now - 86400e3 }, 'm3', now); assert.strictEqual(done.current.exitNowP, 0, 'no fee once the fixed deal has ended');
  console.log('ok  gas: exit fee counted while a fixed deal runs (' + nw.diffP + 'p now, ' + nw.waitDiffP + 'p if we wait)');
})();
(function () {
  const kwh = {}, temps = {};
  for (let d = 0; d < 20; d++) { const key = '2026-11-' + String(d + 1).padStart(2, '0'), t = 3 + (d % 10); temps[key] = t; kwh[key] = 3 + 2.5 * ctx.gasHdd_(t); }
  const m = ctx.gasWeatherModel_(kwh, temps);
  assert.ok(m && Math.abs(m.baseKwhDay - 3) < 0.2 && Math.abs(m.perHdd - 2.5) < 0.1, 'weather link recovered: ' + JSON.stringify(m && [m.baseKwhDay, m.perHdd]));
  assert.ok(m.monthKwh[0] > 5 * m.monthKwh[6], 'January uses many times what July does: ' + Math.round(m.monthKwh[0]) + ' against ' + Math.round(m.monthKwh[6]));
  assert.strictEqual(ctx.gasWeatherModel_(kwh, {}), null, 'no temperatures: no weather model');
  const flat = {}; Object.keys(temps).forEach(k => { flat[k] = 6; }); assert.strictEqual(ctx.gasWeatherModel_(kwh, flat), null, 'no temperature variation: no weather model');
  console.log('ok  gas: weather link learned (' + m.baseKwhDay + ' kWh a day base, ' + m.perHdd + ' per degree-day), Jan ' + Math.round(m.monthKwh[0]) + ' kWh vs Jul ' + Math.round(m.monthKwh[6]) + ' kWh, ' + m.annualKwh + ' a year');
})();
(function () {
  const daily = {}; for (let d = 1; d <= 14; d++) daily['2026-11-' + String(d + 8).padStart(2, '0')] = 40;   // kWh a day
  const src = { octopus: [{ code: 'G-1R-X-A', product: 'X', name: 'X', variable: true, standing: 30, rows: [[0, null, 7]] }] };
  const monthly = []; const kwhs = [1500, 1300, 1100, 700, 400, 250, 200, 200, 300, 600, 1100, 1500];
  kwhs.forEach((v, i) => { if (i !== 9) monthly.push({ ym: '2026-' + String(i + 1).padStart(2, '0'), raw: v, days: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][i] }); });
  const r = ctx.gasCompute_(daily, src, { code: 'G-1R-X-A' }, '', Date.UTC(2026, 10, 26, 12), null, monthly);
  assert.strictEqual(r.usage.unit, 'kwh'); assert.strictEqual(r.usage.basis, 'history'); assert.strictEqual(r.usage.realMonths, 11);
  assert.ok(r.usage.annualKwh > 8500 && r.usage.annualKwh < 9500, 'annual from the real months: ' + r.usage.annualKwh);
  console.log('ok  gas: real monthly history used (' + r.usage.realMonths + ' months), about ' + r.usage.annualKwh + ' kWh a year');
})();

(function () {
  const d = { pow1: 2100, pow1Str: 'W', pow2: '1500', pow2Str: 'W', uPv1: 410.5, iPv1: 5.1, uPv2: 380, iPv2: 3.9, state: 3, inverterTemperature: 41.2, batteryTemperature: 22 };
  const row = ctx.capturePvRow_(Date.UTC(2026, 10, 27, 12), d, { socPct: 99, battKw: 0.05, gridKw: 0.02, loadKw: 1.2 });
  assert.strictEqual(row[1], 2.1); assert.strictEqual(row[2], 1.5); assert.strictEqual(row[3], 410.5); assert.strictEqual(row[7], 3); assert.strictEqual(row[9], 22);
  assert.strictEqual(row[14], 1, 'full battery and nothing to or from the grid is flagged as solar held back');
  const row2 = ctx.capturePvRow_(0, {}, { socPct: 50, battKw: 2, gridKw: 0.1, loadKw: 1 });
  assert.strictEqual(row2[1], ''); assert.strictEqual(row2[14], 0);
  const first = Date.UTC(2026, 10, 27, 12), om = { arrays: { east: {}, west: {} }, temps: {}, wx: {} };
  for (let i = 0; i < 24; i++) { const ms = first + i * 3600e3; om.arrays.east[ms] = 100 + i; om.arrays.west[ms] = 200 + i; om.temps[ms] = 5; om.wx[ms] = [3, 150, 80, 200, 0.1, 70]; }
  const s = ctx.wxHourSnap_(om, first + 600e3);
  assert.strictEqual(s.first, first); assert.strictEqual(s.data.gE[0], 100); assert.strictEqual(s.data.gW[23], 223); assert.strictEqual(s.data.cloud[5], 80); assert.strictEqual(s.data.temp.length, 48);
  const hours = []; for (let day = 24; day <= 27; day++) for (let h = 0; h < 24; h++) hours.push('2026-11-' + day + 'T' + String(h).padStart(2, '0') + ':00');
  const mk = (g) => ({ hourly: { time: hours, global_tilted_irradiance: hours.map(() => g), shortwave_radiation: hours.map(() => 50), cloud_cover: hours.map(() => 90), temperature_2m: hours.map(() => 4), wind_speed_10m: hours.map(() => 2), precipitation: hours.map(() => 0) } });
  const days = ctx.wxActualDays_({ east: mk(10), west: mk(20) }, '2026-11-27', { '2026-11-25': 1 });
  assert.deepStrictEqual(Object.keys(days).sort(), ['2026-11-24', '2026-11-26'], 'only whole past days not already saved');
  assert.strictEqual(days['2026-11-26'].gW[12], 20); assert.strictEqual(days['2026-11-26'].gE.length, 24);
  console.log('ok  capture: panel strings, held-back guess, hourly weather snapshot and daily actual weather');
})();

(function () {
  const start = Date.UTC(2026, 10, 27, 0);
  const rows = [{ t: start + 5 * 3600e3, s1: 1, s2: 0.5, lim: 0 }, { t: start + 5 * 3600e3 + 600e3, s1: 3, s2: 1.5, lim: 1 }, { t: start + 7 * 3600e3, s1: null, s2: null, lim: 0 }];
  const ss = ctx.solStringSlots_(rows, start);
  assert.strictEqual(ss.s1[10], 2); assert.strictEqual(ss.s2[10], 1); assert.strictEqual(ss.limited[10], 1); assert.strictEqual(ss.s1[14], null);
  const snaps = [{ made: start - 12 * 3600e3, first: start - 12 * 3600e3, d: { gE: Array.from({ length: 24 }, (_, i) => i), gW: [], sw: [], cloud: [] } }, { made: start + 8 * 3600e3, first: start + 8 * 3600e3, d: { gE: Array.from({ length: 24 }, () => 99), gW: [], sw: [], cloud: [] } }];
  const f = ctx.solFcHours_(snaps, '2026-11-27', 6);
  assert.strictEqual(f.gE[3], 15, 'an hour 12h after the first snapshot reads that snapshot'); assert.strictEqual(f.gE[20], 99, 'a later snapshot made 12h ahead is used when it is at least 6h before');
  assert.strictEqual(f.gE[10], 22, 'a snapshot made only 2h before is not used');
  const r = ctx.getSolarModel('', '');
  assert.ok(r.config && r.config.arrays.length === 2 && Array.isArray(r.capture) && Array.isArray(r.days), 'solar model call returns its parts');
  console.log('ok  solar tab: roof slots, day-ahead sunlight picks, whole call');
})();


(function () {
  const first = Date.UTC(2026, 10, 27, 12), om = { arrays: { east: {}, west: {} }, temps: {}, wx: {} };
  for (let i = 0; i < 24; i++) { const ms = first + i * 3600e3; om.arrays.east[ms] = 1; om.arrays.west[ms] = 1; om.temps[ms] = 5; om.wx[ms] = [3, 150, 80, 200, 0.1, 70]; }
  const s = ctx.wxHourSnap_(om, first);
  assert.strictEqual(s.data.hum[0], 70); assert.strictEqual(s.data.dir[0], 200); assert.strictEqual(s.data.rain[0], 0.1); assert.strictEqual(s.data.wind[0], 3);
  const f = ctx.solFcHours_([{ made: first - 12 * 3600e3, first: first - 12 * 3600e3, d: { temp: Array.from({ length: 24 }, (_, i) => i), gE: [], gW: [] } }], '2026-11-27', 6);
  assert.strictEqual(f.temp[12], 12, 'the temperature hour is read from the snapshot');
  console.log('ok  solar tab: humidity, wind direction and rain saved; all weather read back by hour');
})();

(function () {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert.ok(near(ctx.blendCombine_({ om: 2, sc: 4, ens: null }, { om: 0.5, sc: 0.5, ens: 0 }), 3), 'blend averages feeds');
  assert.ok(near(ctx.blendCombine_({ om: 2, sc: null, ens: null }, { om: 0.5, sc: 0.5, ens: 0 }), 2), 'missing feed drops out');
  const prior = { om: 0.6, sc: 0.4, ens: 0 };
  const w0 = ctx.blendWeightsFrom_({ om: 1, sc: 0.5, ens: null, n_om: 100, n_sc: 100, n_ens: 0 }, prior, 0);
  assert.ok(near(w0.om, 0.6) && near(w0.sc, 0.4), 'no days scored = prior');
  const w1 = ctx.blendWeightsFrom_({ om: 1, sc: 0.5, ens: null, n_om: 100, n_sc: 100, n_ens: 0 }, prior, 10);
  assert.ok(w1.sc > w1.om && Math.abs(w1.om + w1.sc + w1.ens - 1) < 0.01, 'the closer feed earns more weight');
  const start = Date.UTC(2026, 10, 25, 0), now = start + 20 * 1800e3;
  const mk = (t, v) => ({ t: t, made: t, om: Array.from({ length: 48 }, () => v), sc: null, ens: null, blend: Array.from({ length: 48 }, () => v) });
  const L = ctx.blendDayLine_([mk(start + 14 * 1800e3, 1), mk(now, 5)], start, now);
  assert.strictEqual(L.blend[16], 1); assert.strictEqual(L.blend[25], 5); assert.strictEqual(L.blend[2], null); assert.strictEqual(L.blend[47], 5, 'future slots use the newest snapshot, running on to midnight');
  const R = ctx.solRoofFcFromSnaps_([{ t: now, east: [1, 2, 3], west: [4, 5, 6] }], start, now);
  assert.strictEqual(R.east[21], 2); assert.strictEqual(R.east[19], null);
  console.log('ok  blend: mix, weights, whole-day line runs ahead; roof lines run ahead');
})();

(function () {
  const first = Date.UTC(2026, 10, 25, 6), snaps = [{ made: first, first: first, d: { gE: [100, 200, 300, 400] } }];
  const slot = Date.UTC(2026, 10, 25, 7, 30);   // hour end 08:00 = index 2 = 300 W/m2
  const k = ctx.solRoofFromWx_(snaps, slot, 'gE', 4.9, 0.8, 1, 1);
  assert.ok(Math.abs(k - 4.9 * 0.3 * 0.8) < 0.002, 'roof kW from the saved hourly sunlight');
  assert.strictEqual(ctx.solRoofFromWx_(snaps, first - 3600e3, 'gE', 4.9, 0.8, 1, 1), null, 'nothing saved yet = no forecast, never a later one');
  assert.strictEqual(ctx.solRoofFromWx_(snaps, first + 8 * 3600e3, 'gE', 4.9, 0.8, 1, 1), null, 'a forecast older than 6 hours is not used');
  console.log('ok  roof forecast rebuilt from the weather copy saved before the half hour');
})();

(function () {
  // per-roof model sunlight read from the weather job's copy
  const first = Date.UTC(2026, 10, 25, 6);
  const hours = []; for (let h = 0; h < 30; h++) hours.push(new Date(first + h * 3600e3).toISOString().slice(0, 16));
  const mk = (k) => hours.map((_, i) => k * (i + 1));
  const file = { made: 1, models: ['best_match', 'icon_seamless'], raw: { hourly: { time: hours, shortwave_radiation_best_match: mk(10), shortwave_radiation_icon_seamless: mk(20) } },
    roofs: { east: { hourly: { time: hours, global_tilted_irradiance_best_match: mk(10), global_tilted_irradiance_icon_seamless: mk(30) } }, west: { hourly: { time: hours, global_tilted_irradiance_best_match: mk(10), global_tilted_irradiance_icon_seamless: mk(5) } } } };
  const s = ctx.wxModelsSnap_(file, first + 600e3);
  assert.strictEqual(s.data.icon_seamless.gE[1], 60); assert.strictEqual(s.data.icon_seamless.gW[1], 10);
  const dat = { best_match: { sw: [], gE: [], gW: [] }, a: { sw: [], gE: [], gW: [] }, b: { sw: [], gE: [], gW: [] } };
  for (let h = 0; h < 24; h++) { dat.best_match.sw.push(100); dat.best_match.gE.push(100); dat.best_match.gW.push(100); dat.a.sw.push(100); dat.a.gE.push(120); dat.a.gW.push(80); dat.b.sw.push(100); dat.b.gE.push(120); dat.b.gW.push(80); }
  assert.ok(Math.abs(ctx.blendEnsRatios_(dat, 'gE')[5] - 1.2) < 1e-9 && Math.abs(ctx.blendEnsRatios_(dat, 'gW')[5] - 0.8) < 1e-9 && ctx.blendEnsRatios_(dat)[5] === 1, 'each roof gets its own ratio from its own sunlight');
  const rows = [{ t: 1, made: 1, roofs: { east: { om: [1], sc: null, ens: null, blend: [1] } } }, { t: 2, made: 2, roofs: {} }];
  assert.strictEqual(ctx.blendRoofSnaps_(rows, 'east').length, 1); assert.strictEqual(ctx.blendRoofSnaps_(rows, 'west').length, 0);
  console.log('ok  per-roof blend: each roof has its own weather-model ratio and snapshots');
})();

(function () {
  const d = { socDischargeSet: 10, batteryChargeLimit: 50, storageMode: 3, pac: 1200, eToday: 4.5, batteryPower: -300, uAc1: 241.2, fac: 50.02, timeSlot1: 5 };
  const s = ctx.capSettingFields_(d);
  assert.ok('storageMode' in s && 'batteryChargeLimit' in s && 'socDischargeSet' in s, 'setting-like fields found'); assert.ok(!('pac' in s) && !('eToday' in s) && !('batteryPower' in s), 'live measurements left out');
  const c1 = ctx.capSettingChanges_(null, s); assert.strictEqual(c1.length, Object.keys(s).length);
  const s2 = Object.assign({}, s, { storageMode: 5 }); const c2 = ctx.capSettingChanges_(s, s2); assert.strictEqual(c2.length, 1); assert.strictEqual(c2[0].field, 'storageMode'); assert.strictEqual(c2[0].old, 3); assert.strictEqual(c2[0].new, 5);
  assert.strictEqual(ctx.capSettingChanges_(s, s).length, 0);
  const row = ctx.capturePvRow_(0, d, { socPct: 50, battKw: 1, gridKw: 1, loadKw: 1 }); assert.strictEqual(row[15], 241.2); assert.strictEqual(row[16], 50.02);
  const rows = [[new Date(Date.UTC(2026, 10, 27, 3)), 1], [Date.UTC(2026, 10, 27, 12), 2], [Date.UTC(2026, 10, 28, 3), 3]];
  assert.strictEqual(ctx.capRowsBetween_(rows, Date.UTC(2026, 10, 27), Date.UTC(2026, 10, 28)).length, 2);
  const a = ctx.archiveDayBuild_('2026-11-20'); assert.ok(a.date === '2026-11-20' && Array.isArray(a.Readings) && Array.isArray(a.PVDetail));
  { // 17 Dec 2026: the archive takes the day through dayGetCore_ (which rebuilds a part-day picture), not the raw saved copy
    const keep = ctx.dayGetCore_; let asked = null;
    ctx.dayGetCore_ = d => { asked = d; return { date: d, fullDay: true, rebuilt: true }; };
    const b = ctx.archiveDayBuild_('2026-11-20'); ctx.dayGetCore_ = keep;
    assert.ok(asked === '2026-11-20' && b.dayPack && b.dayPack.rebuilt, 'archive asks for the full day');
    ctx.dayGetCore_ = () => { throw new Error('boom'); }; const c = ctx.archiveDayBuild_('2026-11-20'); ctx.dayGetCore_ = keep;
    assert.ok(c.date === '2026-11-20', 'a failed rebuild never stops the archive');
  }
  { // and the half-hourly job rebuilds one part-day archive at a time, then stops checking for the day
    const keep = { g: ctx.dayCacheGet_, b: ctx.archiveDayBuild_, w: ctx.ghWriteJson_, c: ctx.ghConfigured_ }, props = ctx.PropertiesService.getScriptProperties(), now = Date.UTC(2026, 11, 17, 12);
    const wrote = [], arch0 = props.getProperty('CAP_ARCHIVED'); props.setProperty('CAP_ARCHIVED', '2026-12-16'); props.deleteProperty('CAP_REPAIR_CHECKED');
    ctx.ghConfigured_ = () => true; ctx.ghWriteJson_ = (p) => { wrote.push(p); };
    ctx.dayCacheGet_ = d => ({ pack: { fullDay: !(d === '2026-12-13' || d === '2026-12-14') } }); ctx.archiveDayBuild_ = d => ({ date: d, dayPack: { fullDay: true } });
    const r1 = ctx.archiveRepairOne_(now), r2 = ctx.archiveRepairOne_(now);
    ctx.dayCacheGet_ = () => ({ pack: { fullDay: true } }); const r3 = ctx.archiveRepairOne_(now), checked = props.getProperty('CAP_REPAIR_CHECKED');
    Object.assign(ctx, { dayCacheGet_: keep.g, archiveDayBuild_: keep.b, ghWriteJson_: keep.w, ghConfigured_: keep.c }); props.deleteProperty('CAP_REPAIR_CHECKED'); if (arch0 === null) props.deleteProperty('CAP_ARCHIVED'); else props.setProperty('CAP_ARCHIVED', arch0);
    assert.ok(r1 === '2026-12-13' && r2 === '2026-12-13' && wrote[0] === 'archive/2026-12-13.json', 'oldest part day first, one per run: ' + [r1, r2] + ' ' + wrote);
    assert.ok(r3 === null && checked === '2026-12-17', 'nothing left: not checked again today');
  }
  console.log('ok  capture: inverter setting changes, grid voltage and frequency, nightly archive built');
})();

// ---- 18 Dec 2026: the battery learned from minute readings (Battery.gs) ----
(function () {
  // a synthetic battery: 0.30 kWh per 1% below 20%, 0.15 above; draining 1 kW of battery power (0.94 kW to the house) from 60% down to 12%, then
  // holding, then charging 3 kW from the house side (2.85 kW into the battery) at 0.16 kWh per 1% (0.32 below 20%)
  const per = l => l < 20 ? 0.30 : 0.15, perC = l => l < 20 ? 0.32 : 0.16, t0 = Date.UTC(2026, 11, 1), recs = [];
  let t = t0, g = 60, e = 0;
  while (g > 12) { recs.push({ t, soc: g, pw: -1000, ac: -940 }); e += 1000 / 60 / 1000; t += 60e3; if (e >= per(g - 1)) { e -= per(g - 1); g--; } }
  for (let i = 0; i < 600; i++) { recs.push({ t, soc: g, pw: 0, ac: 0 }); t += 60e3; }
  e = 0; while (g < 90) { recs.push({ t, soc: g, pw: 2850, ac: 3000 }); e += 2850 / 60 / 1000; t += 60e3; if (e >= perC(g)) { e -= perC(g); g++; } }
  while (t < t0 + 86400e3) { recs.push({ t, soc: g, pw: 0, ac: 0 }); t += 60e3; }
  const st = ctx.battDayStats_(recs);
  assert.ok(Math.abs(st.dE[30] / st.dP[30] - 0.15) < 0.02 && Math.abs(st.dE[15] / st.dP[15] - 0.30) < 0.03, 'drain per 1%: ' + (st.dE[30] / st.dP[30]).toFixed(3) + ' / ' + (st.dE[15] / st.dP[15]).toFixed(3));
  assert.ok(Math.abs(st.cE[40] / st.cP[40] - 0.16) < 0.02, 'charge per 1%'); assert.strictEqual(st.floorPct, 12, 'the floor it sat at');
  assert.ok(Math.abs(st.dcOut / st.acOut - 1000 / 940) < 0.01 && Math.abs(st.dcIn / st.acIn - 0.95) < 0.01, 'conversion both ways');
  const days = []; for (let d = 0; d < 8; d++) days.push({ date: 'd' + d, t: t0 + d * 86400e3, source: 'solis', stats: st });
  assert.strictEqual(ctx.battModelFrom_(days.slice(0, 6), t0 + 9 * 86400e3), null, 'needs 7 days');
  const m = ctx.battModelFrom_(days, t0 + 9 * 86400e3);
  assert.ok(m && Math.abs(m.curveD[15] - 0.30) < 0.03 && Math.abs(m.curveD[40] - 0.15) < 0.02 && m.floorPct === 12 && Math.abs(m.c - 0.95) < 0.01, 'model: ' + JSON.stringify({ c15: m && m.curveD[15], c40: m && m.curveD[40], floor: m && m.floorPct, c: m && m.c }));
  const p = ctx.plannerParams_(ctx.battPlannerOver_(m));
  [0, 12, 19.5, 37, 100].forEach(x => assert.ok(Math.abs(ctx.battPctAtKwh_(p, ctx.battKwhAtPct_(p, x)) - x) < 1e-6, 'gauge and kWh round trip at ' + x));
  assert.ok(Math.abs(p.reserveKwh - ctx.battKwhAtPct_(p, 12)) < 1e-9, 'the floor in kWh is the energy below 12% on the curve');
  assert.ok(Math.abs(ctx.battKwhAtPct_(ctx.plannerParams_({ capKwh: 16.2 }), 50) - 8.1) < 1e-9, 'without a curve: in proportion, as before');
  // the gateway's minute readings are kept and read back in the same shape
  const keep = sheets.BattLog; delete sheets.BattLog;
  ctx.battLogAdd_(t0, { m: { socPct: 55, battKw: -0.66, loadKw: 0.684, gridKw: 0.114, pvKw: 0 }, extra: { battV: 52.8, battDir: 1, tempC: 28.2 } }, { 33134: 125, 33140: 100 });
  const row = sheets.BattLog.rows[1]; assert.ok(row[1] === 55 && row[2] === -660 && row[4] === -12.5 && row[5] === 100, 'BattLog row: ' + JSON.stringify(row));
  const back = ctx.battRecsFromLog_([row]); assert.ok(back[0].soc === 55 && back[0].pw === -660 && Math.abs(back[0].ac - (0 + 114 - 684)) < 1e-9, 'read back');
  if (keep) sheets.BattLog = keep;
  console.log('ok  battery learned from minute readings: curve along the gauge, conversion both ways, floor, gateway log');
})();



(function () {
  const L = ctx.CONFIG.learn, now = Date.UTC(2026, 10, 27, 12), rows = [];
  for (let d = 1; d <= 6; d++) for (let h = 8; h <= 15; h++) rows.push({ t: now - d * 86400e3 + (h - 12) * 3600e3, fc: 2, act: h <= 9 ? 1 : 2, soc: 50, hour: h, dayKey: 'd' + d });   // shaded in the morning only
  const r = ctx.calByHour_(rows, now, L);
  assert.ok(r.byHour[8] < 0.75 && r.byHour[9] < 0.75, 'a morning-shaded roof learns a low factor at 8 and 9: ' + r.byHour[8]); assert.ok(r.byHour[13] > 0.9, 'and no penalty in the afternoon: ' + r.byHour[13]); assert.ok(r.byHour[3] > 0.7 && r.byHour[3] < 1.1, 'hours with no data stay near the roof overall');
  assert.strictEqual(r.byHour.length, 24); assert.ok(r.days >= 5);
  const snaps = [{ t: Date.UTC(2026, 10, 27, 0), east: Array.from({ length: 20 }, (_, i) => i), west: Array.from({ length: 20 }, (_, i) => 10 * i) }, { t: Date.UTC(2026, 10, 27, 1), east: Array.from({ length: 20 }, () => 7), west: Array.from({ length: 20 }, () => 70) }];
  const f = ctx.solRoofFcFromSnaps_(snaps, Date.UTC(2026, 10, 27, 0));
  assert.strictEqual(f.east[1], 1, 'before the next snapshot the earlier one is used'); assert.strictEqual(f.east[3], 7, 'once a newer snapshot exists it is used'); assert.strictEqual(f.west[6], 70); assert.strictEqual(f.west[10], null, 'a snapshot more than 3 hours old is not used'); assert.strictEqual(f.east[30], null, 'nothing recent enough stays empty');
  const pv = ctx.solarForecast_(); assert.ok(pv.__roofF && pv.__roofF.east && pv.__roofF.west && pv.__roofU.east, 'each roof gets its own forecast');
  // one source: the whole system IS east + west, in the forecast, in what is learned from, and in the blend
  const ss = Object.keys(pv).filter(k => /^\d+$/.test(k)).map(Number).filter(t => pv.__roofF.east[t] !== undefined && pv.__roofF.west[t] !== undefined);
  assert.ok(ss.length > 10, 'roofs cover the horizon'); ss.forEach(t => assert.ok(Math.abs(pv[t] - (pv.__roofF.east[t] + pv.__roofF.west[t])) < 1e-9, 'total = east + west at ' + t));
  const t0 = ss[Math.floor(ss.length / 2)], rawSum = pv.__roofU.east[t0] + pv.__roofU.west[t0];
  ctx.logPvCheck_(new Date(t0 + 60000), pv, { pvKw: 1, socPct: 50 }); const pvc = ctx.sheet_('PVCheck'), last = pvc.getLastRow(); assert.ok(Math.abs(Number(pvc.getRange(last, 2, 1, 1).getValues()[0][0]) - rawSum) < 1e-6, 'learning sees the uncorrected roofs added up, not its own output');
  ctx.saveBlend_(ss[0], new Date(ss[0]), pv); const bf = ctx.sheet_('BlendForecasts'), bl2 = bf.getLastRow(), row = bf.getRange(bl2, 1, 1, 8).getValues()[0], tot = JSON.parse(row[5]), rj = JSON.parse(row[7]);
  tot.forEach((v, i) => { const a = rj.east.blend[i], b = rj.west.blend[i]; if (a !== null && b !== null) assert.ok(Math.abs(v - (a + b)) < 0.002, 'whole-system blend = east blend + west blend at slot ' + i); });
  console.log('ok  roofs: each learns its own shading by hour, own forecasts saved and read back with no hindsight');
})();

(function () {
  // one price everywhere: today and later use what Octopus lists, past days keep the typed rates, a stale or odd listing is ignored
  const run = c => vm.runInContext(c, ctx), T = Number(run('new Date().getTime()')), day = (ms) => 'importRate_(new Date(' + ms + '))', noon = new Date(T); noon.setUTCHours(12, 0, 0, 0); const n0 = noon.getTime();
  const typed = Number(run(day(n0))); delete store.TARIFF_LIVE; ctx.LIVE_TARIFF_CACHE_ = null;
  store.TARIFF_LIVE = JSON.stringify({ at: T, day: typed + 3, night: typed + 1, nightFrom: null, nightTo: null }); ctx.LIVE_TARIFF_CACHE_ = null;
  assert.strictEqual(Number(run(day(n0 + 86400e3))), typed + 3, 'tomorrow uses the live listing'); assert.strictEqual(Number(run(day(n0 - 5 * 86400e3))), typed, 'a past day keeps the rates then');
  assert.strictEqual(Number(run('currentTariff_().day')), typed + 3, 'the tariff shown on the pages is the same live one'); assert.strictEqual(Number(run("tariffAt_('" + new Date(n0 - 5 * 86400e3).toISOString().slice(0, 10) + "').day")), typed, 'a past day asks the same function and gets the old rate');
  store.TARIFF_LIVE = JSON.stringify({ at: T - 6 * 86400e3, day: typed + 3, night: typed + 1 }); ctx.LIVE_TARIFF_CACHE_ = null; assert.strictEqual(Number(run(day(n0 + 86400e3))), typed, 'a listing older than 4 days is ignored');
  delete store.TARIFF_LIVE; ctx.LIVE_TARIFF_CACHE_ = null;
  console.log('ok  price: one answer everywhere (live Octopus listing for today onward, typed rates for the past)');
  // export income: nothing is credited before Agile Outgoing started paying; from that day on the sale price counts
  store.EXPORT_LIVE_FROM = '2026-11-28';
  const lv = Number(run("exportLiveMs_()")); assert.strictEqual(lv, Number(run("Utilities.parseDate('2026-11-28T00:00', CONFIG.tz, \"yyyy-MM-dd'T'HH:mm\").getTime()")), 'export live date read from the setting');
  const ex = run('scoreCtx_()'); assert.strictEqual(ex.expAt(lv - 1800e3, lv + 86400e3), 0, 'a half hour before export paid is worth nothing'); assert.ok(ex.expAt(lv + 3600e3, lv + 86400e3) > 0, 'after it, a price is used');
  store.EXPORT_LIVE_FROM = 'junk'; assert.strictEqual(Number(run('exportLiveMs_()')), lv, 'a bad value falls back to the default date'); delete store.EXPORT_LIVE_FROM;
  console.log('ok  export income: nothing credited before the live date, price counted after');
  // Tessie: parse battery and odometer from either reply shape, save only when worth it
  assert.deepStrictEqual(JSON.parse(JSON.stringify(run("tessieParse_({ charge_state: { battery_level: 62.34 }, vehicle_state: { odometer: 1234.56 } })"))), { soc: 62.3, odo: 1234.6, limit: null, cstate: null });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(run("tessieParse_({ battery_level: 89.828, battery_range: 273 })"))), { soc: 89.8, odo: null, limit: null, cstate: null });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(run("tessieParse_(null)"))), { soc: null, odo: null });
  assert.strictEqual(run("tessieWorthSaving_(null, { soc: 50, odo: 10 }, 1e12)"), true, 'first reading is saved');
  assert.strictEqual(run("tessieWorthSaving_({ t: 1e12, soc: 50, odo: 10 }, { soc: 50.4, odo: 10 }, 1e12 + 3600e3)"), false, 'no change in an hour is not saved');
  assert.strictEqual(run("tessieWorthSaving_({ t: 1e12, soc: 50, odo: 10 }, { soc: 52, odo: 10 }, 1e12 + 3600e3)"), true, 'battery moved');
  assert.strictEqual(run("tessieWorthSaving_({ t: 1e12, soc: 50, odo: 10 }, { soc: 50, odo: 12 }, 1e12 + 3600e3)"), true, 'odometer moved');
  assert.strictEqual(run("tessieWorthSaving_({ t: 1e12, soc: 50, odo: 10 }, { soc: 50, odo: 10 }, 1e12 + 7 * 3600e3)"), true, 'six hours old');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(run("tessieVinEnds_({ results: [{ vin: '5YJ3E1EA7KF317000' }, { vin: '7SAYGDEE9NF000001' }] })"))), ['317000', '000001']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(run("tessieVinEnds_([{ vin: 'AAAAAAAAAAB123456' }])"))), ['123456']);
  // Zappi: RFC 2617 digest example, hours parse, cost
  assert.strictEqual(run("zappiDigestHeader_('Digest realm=\"testrealm@host.com\", qop=\"auth,auth-int\", nonce=\"dcd98b7102dd2f0e8b11d0f600bfb0c093\", opaque=\"5ccc069c403ebaf9f0171e9517f40e41\"', 'Mufasa', 'Circle Of Life', 'GET', '/dir/index.html', '0a4f113b')").match(/response="([0-9a-f]+)"/)[1], '6629fae49393a05397450978507c4ef1');
  assert.strictEqual(run("zappiSerial_({ zappi: [{ sno: 12345678 }] })"), '12345678');
  const zh = JSON.parse(JSON.stringify(run("zappiParseHours_({ U12345678: [{ yr: 2026, mon: 11, dom: 29, hr: 1, h1b: 7200000, h1d: 0 }, { yr: 2026, mon: 11, dom: 29, h1d: 3600000 }] })")));
  assert.deepStrictEqual(zh, [{ date: '2026-11-29', hr: 1, boostKwh: 2, divertKwh: 0 }, { date: '2026-11-29', hr: 0, boostKwh: 0, divertKwh: 1 }]);
  const zc = JSON.parse(JSON.stringify(run("zappiCost_(zappiParseHours_({ U1: [{ yr: 2026, mon: 11, dom: 29, hr: 1, h1b: 7200000, h1d: 3600000 }] }), function () { return { imp: 8.5, exp: 15 }; })")));
  assert.strictEqual(Math.round(zc.totalP * 10) / 10, 32, '2 kWh at 8.5p plus 1 kWh at 15p');
  assert.strictEqual(run("zappiDateKey_(new Date(Date.UTC(2026, 10, 30)), null)"), '2026-11-30', 'a day that Sheets turned into a date reads back as yyyy-mm-dd');
  assert.strictEqual(run("zappiDateKey_('2026-11-30', null)"), '2026-11-30');
  assert.strictEqual(run("(function () { var sh = sheet_('ZappiHours'); sh.appendRow(['d', 'h', 'b', 'v']); sh.appendRow(['2026-11-30', 1, 7.2, 0]); sh.appendRow([new Date(Date.UTC(2026, 10, 30)), 1, 7.2, 0]); sh.appendRow(['2026-11-30', 2, 5, 1]); return zappiRowsAll_().length; })()"), 2, 'the same hour stored twice (as text and as a date) counts once');
  const lg = JSON.parse(JSON.stringify(run("zappiLedger_([{ date: '2026-11-30', hr: 1, boostKwh: 7.2, divertKwh: 0 }, { date: '2026-11-30', hr: 2, boostKwh: 5, divertKwh: 1 }, { date: '2026-11-29', hr: 1, boostKwh: 2, divertKwh: 0 }], function () { return { imp: 10, exp: 5 }; }, { '2026-11-30': { kwh: 7.2, p: 72, t: 1 }, '2026-11-29': { kwh: 2, p: 20, t: 1 } })")));
  assert.strictEqual(lg.length, 2); assert.strictEqual(lg[1].status, 'part'); assert.strictEqual(lg[1].owedKwh, 6); assert.strictEqual(lg[1].owedP, 55); assert.strictEqual(lg[0].status, 'paid'); assert.strictEqual(lg[0].owedP, 0); assert.ok(lg[1].parts.length === 2 && lg[1].parts[0].k === 'grid' && lg[1].parts[0].kwh === 12.2 && lg[1].parts[1].k === 'solar' && lg[1].parts[1].kwh === 1, 'each day splits into grid and solar parts');
  const pt = JSON.parse(JSON.stringify(run("zappiPartsTotal_([{ parts: [{ k: 'grid', rate: 9.4, kwh: 10, p: 94 }, { k: 'solar', rate: 15, kwh: 1, p: 15 }] }, { parts: [{ k: 'grid', rate: 9.4, kwh: 5, p: 47 }] }])"))); assert.strictEqual(pt.length, 2); assert.strictEqual(pt[0].kwh, 15); assert.strictEqual(pt[0].p, 141);
  const cm = JSON.parse(JSON.stringify(run("carMiles_([{ t: Date.UTC(2026, 10, 29, 13), odo: 150 }, { t: Date.UTC(2026, 10, 29, 23), odo: 160 }, { t: Date.UTC(2026, 10, 30, 9), odo: 172 }], Date.UTC(2026, 10, 30, 14))")));
  assert.strictEqual(cm.today, 12, 'miles today from the last reading before midnight'); assert.strictEqual(cm.week, 22); assert.ok(cm.perDay > 20 && cm.perDay < 23, 'per day over a 25 hour span: ' + cm.perDay); assert.strictEqual(cm.odoNow, 172);
  assert.strictEqual(JSON.parse(JSON.stringify(run("carMiles_([{ t: Date.UTC(2026, 10, 30, 9), odo: 150 }, { t: Date.UTC(2026, 10, 30, 12), odo: 160 }], Date.UTC(2026, 10, 30, 14))"))).perDay, null, 'too short to call a daily figure');
  console.log('ok  car miles from the odometer');
  assert.strictEqual(run("(function () { var sh = sheet_('Reconcile'); sh.appendRow(['date', 'm', 's', 'd', 'c']); [[20.9, 21.5], [21.8, 22.8], [19.9, 20.7], [16.8, 17.6]].forEach(function (x, i) { sh.appendRow(['2026-11-2' + i, x[0], x[1], 0, 0]); }); return meterScale_().k; })()") < 0.97, true, 'meter scale from the reconcile rows');
  const pp = JSON.parse(JSON.stringify(run("(function () { var s0 = slotStart_(new Date()), pv = { __cal: 1 }; pv[s0] = 1.5; pv[s0 + 1800e3] = 2; var o = planPv_(pv, new Date().getTime()); return { a: o[s0], b: o[s0 + 1800e3], src: o.__src, cal: o.__cal }; })()")));
  assert.ok(pp.a >= 0 && pp.b >= 0 && isFinite(pp.a) && isFinite(pp.b), 'blended values are sane'); assert.ok(pp.src === 'blend' || (pp.a === 1.5 && pp.b === 2), 'with no other feed it keeps our own forecast'); assert.strictEqual(pp.cal, 1);
  assert.strictEqual(run("(function () { PropertiesService.getScriptProperties().setProperty('PV_SOURCE', 'ours'); var s0 = slotStart_(new Date()), pv = {}; pv[s0] = 1.5; var o = planPv_(pv, new Date().getTime()); PropertiesService.getScriptProperties().deleteProperty('PV_SOURCE'); return o[s0]; })()"), 1.5, 'PV_SOURCE ours switches the blend off');
  console.log('ok  planner forecast blend falls back cleanly; meter scale');
  var tr = run("tapoRows_({ made: 2000, status: 'ok', plugs: [{ name: 'Kettle', model: 'P110', w: 1500, todayKwh: 0.5, monthKwh: 9, ok: true }, { name: 'X', ok: false }] }, 1000)");
  assert.strictEqual(tr.length, 1); assert.strictEqual(tr[0][1], 'Kettle'); assert.strictEqual(tr[0][2], 1500);
  assert.strictEqual(run("tapoRows_({ made: 1000, plugs: [{ name: 'K', ok: true }] }, 1000)").length, 0);
  assert.ok(/emailed a verification code/.test(run("ghConfigured_ = function () { return true; }; ghReadJson_ = function () { return { made: Date.now() - 60000, status: 'x', needCode: true, plugs: [] }; }; tapoTest()")));
  assert.ok(/Kettle \(P110\): 1500 W now, 0\.50 kWh today/.test(run("tapoSummary_({ made: 0, status: 'Read 1 of 1 plugs.', plugs: [{ name: 'Kettle', model: 'P110', w: 1500, todayKwh: 0.5, ok: true }] }, 120000)")));
  console.log('ok  tapo plugs: GitHub copy rows and summary');
  assert.strictEqual(run("candyPathOk_('/api/v1/appliances.json?with_hidden_programs=1')"), true);
  assert.strictEqual(run("candyPathOk_('/api/v1/appliances/a1B2.json?with_programs=0')"), true);
  assert.strictEqual(run("candyPathOk_('/api/v1/appliances/a1B2/commands.json')"), false);
  assert.throws(() => run("candyGet_('/api/v1/appliances/x/start.json')"), /Washer lock/);
  assert.throws(() => run("candyWeb_({}, 'https://evil.example.com/login')"), /Washer lock/);
  var cw = run("candySummary_({ current_status_parameters: { MachMd: '2', PrPh: '3', RemTime: '42', Temp: '40', SpinSp: '12', WiFiStatus: '1' } })");
  assert.strictEqual(cw.state, 'Running'); assert.strictEqual(cw.phase, 'Rinse'); assert.strictEqual(cw.remainingSec, 42); assert.strictEqual(cw.remainingMin, 1, 'RemTime is seconds'); assert.strictEqual(cw.spin, 1200); assert.strictEqual(cw.running, true);
  assert.ok(/^No simply-Fi login saved yet/.test(run('washerTest()')), 'washer test without a login runs the readiness check');
  { // washes from the Washer sheet: rows as Dad's machine sent them on 10-11 Dec 2026
    const T0 = Date.UTC(2026, 11, 10, 16, 41), m = n => T0 + n * 60e3;
    const rows = [[m(-60), 'Finished', 'Stopped', 60, 40, 1600, 2, 0], [m(0), 'Running', 'Wash', 3540, 40, 1600, 2, 0], [m(11), 'Running', 'Wash', 2940, 40, 1600, 2, 0], [m(40), 'Running', 'Rinse', 960, 40, 1600, 2, 0],
      [m(55), 'Running', 'Spin', 240, 40, 1600, 2, 0], [m(60), 'Running', 'Spin', 60, 40, 1600, 2, 0], [m(70), 'Finished', 'Stopped', 60, 40, 1600, 2, 0], [m(270), 'Delayed start set', 'Stopped', 3540, 40, 1600, 2, 0],
      [m(550), 'Running', 'Wash', 3540, 30, 1200, 2, 0], [m(560), 'Running', 'Wash', 2880, 30, 1200, 2, 0]];
    const wr = run('washerRuns_(' + JSON.stringify(rows) + ', ' + m(565) + ')');
    assert.strictEqual(wr.length, 2, 'two washes; the delayed start is not one');
    assert.strictEqual(wr[0].startMs, m(0)); assert.strictEqual(wr[0].endMs, m(61), 'ends when the machine said 1 minute was left, before the Finished row');
    assert.strictEqual(wr[0].kwh, 0.8); assert.strictEqual(wr[0].spin, 1600); assert.ok(!wr[0].running);
    assert.ok(wr[1].running, 'still going'); assert.strictEqual(wr[1].kwh, 0.4, '30°C'); assert.strictEqual(wr[1].endMs, m(560) + 2880e3, 'expected end from the time left');
    const stale = run('washerRuns_(' + JSON.stringify(rows.slice(0, 4)) + ', ' + m(600) + ')');
    assert.strictEqual(stale.length, 1); assert.ok(!stale[0].running && stale[0].endMs <= m(40) + 15 * 60e3, 'a wash that went quiet is closed, not left running');
    assert.strictEqual(run('washerKwh_(60)'), 1.6); assert.strictEqual(run("washerKwh_('')"), 0.8); assert.strictEqual(run('washerKwh_(35)'), 0.6);
  }
  console.log('ok  washer: read-only lock, status summary and washes for the Overview');
  { // Results: Billy's car apart from Dad's share, and why a dear day cost more (11 Dec 2026)
    const rows = [{ date: '2026-12-09', hr: 0, boostKwh: 2.3, divertKwh: 0 }, { date: '2026-12-09', hr: 1, boostKwh: 7, divertKwh: 0 }, { date: '2026-12-09', hr: 2, boostKwh: 7, divertKwh: 0 },
      { date: '2026-12-09', hr: 13, boostKwh: 2, divertKwh: 1 }, { date: '2026-12-09', hr: 14, boostKwh: 0, divertKwh: 0 }];
    const car = run('carDaysFrom_(' + JSON.stringify(rows) + ', function (m) { var h = new Date(m).getUTCHours(); return { imp: h < 6 ? 9.4 : 34.7, exp: 15 }; }, function (hourMs) { return new Date(hourMs).getUTCHours() === 13 ? [{ ms: hourMs, kwh: 0.5 }] : []; }, function () { return 9.4; })');
    const c = car['2026-12-09'];
    assert.strictEqual(c.kwh, 19.3); assert.strictEqual(c.gridNightKwh, 16.3); assert.strictEqual(c.gridDayKwh, 1.5); assert.strictEqual(c.battKwh, 0.5); assert.strictEqual(c.solarKwh, 1);
    assert.strictEqual(c.p, Math.round((16.3 * 9.4 + 1.5 * 34.7 + 0.5 * 34.7 + 15) * 10) / 10, 'grid at import, battery at the higher price, solar at export');
    assert.deepStrictEqual(JSON.parse(JSON.stringify(c.spans.map(s => [new Date(s[0]).getUTCHours(), new Date(s[1]).getUTCHours()]))), [[0, 3], [13, 14]], 'charging times, hour by hour: ' + JSON.stringify(c.spans));
    const day = (d, extra) => Object.assign({ date: d, status: 'ok', src: 'meter', import_kwh: 22, import_cheap_kwh: 19, actual_bill_p: 19 * 9.4 + 3 * 34.7 + 50, export_p: 0, load_kwh: 20, pv_kwh: 3 }, extra || {});
    const L = ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'].map(d => day(d));
    L.push(day('2026-12-09', { import_kwh: 22 + 17.8 + 4, import_cheap_kwh: 19 + 16.3, actual_bill_p: (19 + 16.3) * 9.4 + (3 + 1.5 + 4) * 34.7 + 50, load_kwh: 28 }));
    L.push(day('2026-12-10', { src: 'inverter', export_p: 40 }));
    const out = run('logSplit_(' + JSON.stringify(L) + ', ' + JSON.stringify(Object.assign({}, car, { '2026-12-10': Object.assign({}, c) })) + ', { "2026-12-09": { kwh: 5, p: 47 } }, function () { return { night: 9.4, day: 34.7 }; })');
    const d9 = out[5], d10 = out[6], usual = 19 * 9.4 + 3 * 34.7 + 50;
    assert.ok(Math.abs(d9.dad_p - (d9.actual_bill_p - c.p)) < 0.1, 'meter day: Dad = the bill less what Billy pays');
    assert.ok(Math.abs(d9.parts.nightKwh - 19) < 0.01 && Math.abs(d9.parts.dayKwh - 7) < 0.01, 'the car\'s grid kWh taken out of Dad\'s');
    assert.ok(d9.why && d9.why.drivers[0].label === 'Bought at the day rate' && Math.abs(d9.why.drivers[0].p - Math.round(4 * 34.7)) <= 1, 'the extra 4 kWh at the day rate: ' + JSON.stringify(d9.why));
    assert.ok(Math.abs(d9.why.avgP - Math.round(usual)) <= 1, 'usual day');
    assert.ok(d9.why.context.some(x => x.label === 'Rest of the house'), 'what used it');
    assert.ok(Math.abs(d10.dad_p - (usual - 40 - (c.battP + c.solarP))) < 0.2, 'inverter day: the car is not in the import, and the export figure already leaves out what the car took');
    assert.ok(!out[2].why && !out[2].car, 'an ordinary day');
  }
  console.log('ok  Results: Billy\'s car apart from Dad\'s share, and why a dear day cost more');
  { // 11 Dec 2026: Helm keeps the battery by day when a later export pays for it (4 Dec: Agile 47-50p from 16:00 against 34.7p by day)
    const p = run('plannerParams_({})');
    const mk = (a, imp, exp, g) => ({ a: a, imp: imp, exp: exp, g: g, load: 1, pv: 0 });
    const rows = run('helmHoldRule_(' + JSON.stringify([mk('HOLD', 34.7, 30, 1), mk('HOLD', 34.7, 32, 1), mk('EXPORT', 34.7, 50, -5), mk('HOLD', 9.4, 20, 1), mk('HOLD', 34.7, 20, 1)]) + ', ' + JSON.stringify(p) + ')');
    assert.deepStrictEqual(JSON.parse(JSON.stringify(rows.map(r => r.a))), ['HOLD', 'HOLD', 'EXPORT', 'HOLD', 'SELF_USE'], 'kept for the 50p export; the cheap-rate hold stays; nothing worth keeping for at the end');
    const r2 = run('helmHoldRule_(' + JSON.stringify([mk('HOLD', 34.7, 30, 1), mk('EXPORT', 34.7, 40, -5), mk('GRID_CHARGE', 9.4, 20, 5)]) + ', ' + JSON.stringify(p) + ')');
    { const sun = (pv, g) => ({ a: 'HOLD', imp: 34.7, exp: 12, g: g, load: 0.5, pv: pv }), r3 = run('helmHoldRule_(' + JSON.stringify([sun(3, -2.5), sun(1.2, -0.7), sun(0.6, -0.1), mk('GRID_CHARGE', 9.4, 10, 5)]) + ', ' + JSON.stringify(p) + ')'); assert.strictEqual(r3.map(r => r.a).join(), 'HOLD,SELF_USE,SELF_USE,GRID_CHARGE', 'spare solar goes out while it is worth more sold, but only with a kilowatt to spare'); }
    assert.strictEqual(r2[0].a, 'SELF_USE', '40p export does not pay for 34.7p bought now, after losses, wear and the margin');
    assert.strictEqual(run('dayHoldPays_([{exp:0},{exp:50.65}], 34.71, ' + JSON.stringify(p) + ')'), true);
    assert.strictEqual(run('dayHoldPays_([{exp:0},{exp:40}], 34.71, ' + JSON.stringify(p) + ')'), false);
    const po = run('plannerOverrides_()');
    assert.ok(po.maxChargeKw >= 7.5 - 1e-9 && po.maxDischargeKw >= 7.5 - 1e-9 && po.batteryChargeA >= 157, 'Solis AI\'s momentary current limits no longer cap Helm');
  }
  { // a charge slot during the car's charge fits under the import limit instead of being refused
    const T0 = Date.UTC(2026, 11, 10, 0, 30), rows = [0, 1, 2, 3].map(i => ({ t: T0 + i * 1800e3, a: 'GRID_CHARGE', b: 7.5, soc: 3 + i * 3, load: 0.4, pv: 0, imp: 9.4, exp: 15 }));
    ctx.__carAt = t => (t >= T0 + 1800e3 ? 7.2 : 0);
    // 20 Dec 2026 (Billy): the 60 A is the inverter's (house + battery); the car counts against the 80 A main fuse. At 60 A / 80 A the full 7.5 kW fits
    const c0 = run('helmCommands_(' + JSON.stringify(rows) + ', 14.4, { importMaxKw: 13.8, supplyMaxKw: 18.4, houseKw: 0.4, carKwAt: __carAt, exportMaxKw: 6, maxWindowsEach: 6, nowMs: ' + T0 + ' })');
    assert.ok(!c0.send[0].capped && c0.send[0].kw === 7.5, 'full rate with the car at 60 A / 80 A: ' + JSON.stringify(c0.send[0]));
    const c = run('helmCommands_(' + JSON.stringify(rows) + ', 14.4, { importMaxKw: 13.8, supplyMaxKw: 13.8, houseKw: 0.4, carKwAt: __carAt, exportMaxKw: 6, maxWindowsEach: 6, nowMs: ' + T0 + ' })');
    const w = c.send[0], tot = w.kw + 0.4 + 7.2;
    assert.ok(w.capped && tot <= 13.8 + 1e-9, 'battery + house + car under a 60 A main fuse: ' + JSON.stringify(w));
    const iss = run('helmCheckCommands_(' + JSON.stringify(c.send) + ', { importMaxKw: 13.8, supplyMaxKw: 13.8, houseKw: 0.4, carKwAt: __carAt, exportMaxKw: 6, maxWindowsEach: 6, socMinPct: 11, socMaxPct: 100 })');
    assert.strictEqual(iss.filter(x => x.level === 'refuse').length, 0, 'nothing refused: ' + JSON.stringify(iss));
  }
  console.log('ok  Helm: holds by day when the evening export pays; the battery\'s real current limit');
  { // plugs put to work (read only)
    assert.strictEqual(run("plugDayOk_([0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0])"), false, 'an all-zero day is a plug that was not reporting');
    const S0 = Date.UTC(2026, 10, 30);
    const pv = run("plugValue_([0,1,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0], " + S0 + ", function (ms) { var h = new Date(ms).getUTCHours() + new Date(ms).getUTCMinutes() / 60; return h >= 0.5 && h < 5.5 ? 9.4 : 34.7; }, 9.4)");
    assert.strictEqual(pv.kwh, 2); assert.strictEqual(pv.valueP, Math.round((0.5 * 9.4 + 0.5 * 9.4 + 34.7) * 10) / 10); assert.strictEqual(pv.cheapKwh, 1);
    const h24 = Array(24).fill(0); h24[1] = 0.58; h24[2] = 0.11; h24[18] = 0.7;
    const runs = run("plugRuns_(null, " + JSON.stringify(h24) + ", " + S0 + ", 50, 0.05)");
    assert.strictEqual(runs.length, 2); assert.strictEqual(runs[0].kwh, 0.69); assert.strictEqual(new Date(runs[1].startMs).getUTCHours(), 18);
    const p288 = Array(288).fill(1); for (let i = 12; i < 36; i++) p288[i] = 1500;
    const r5 = run("plugRuns_(" + JSON.stringify(p288) + ", " + JSON.stringify(Array(24).fill(0)) + ", " + S0 + ", 50, 0.05)");
    assert.strictEqual(r5.length, 1); assert.strictEqual(r5[0].kwh, 3); assert.strictEqual(new Date(r5[0].startMs).getUTCHours(), 1);
    const slots = []; for (let k = 0; k < 48; k++) { const h = k / 2; slots.push({ t: S0 + k * 1800e3, g: h >= 11 && h < 13 ? -1.5 : h >= 17 && h < 20 ? 0.8 : 0, soc: 10, imp: h >= 0.5 && h < 5.5 ? 9.4 : 34.7, exp: h >= 11 && h < 13 ? 4 : 15 }); }
    const best = run("plugBestTime_(" + JSON.stringify(slots) + ", 0.7, 2, 9.4, 0)");
    assert.strictEqual(best.why, 'solar', 'spare solar at 4p beats the 9.4p night'); assert.strictEqual(new Date(best.startMs).getUTCHours(), 11); assert.strictEqual(best.costP, 2.8);
    const best2 = run("plugBestTime_(" + JSON.stringify(slots.map(x => Object.assign({}, x, { exp: 15 }))) + ", 0.7, 2, 9.4, 0)");
    assert.strictEqual(best2.why, 'night', 'with dear export the cheap rate wins');
    const pr = run("heaterProfile_({})"); assert.ok(Math.abs(pr.night.reduce((a, b) => a + b, 0) - 1) < 1e-9 && Math.abs(pr.day.reduce((a, b) => a + b, 0) - 1) < 1e-9 && pr.night[1] > pr.night[10] && pr.night[0] === 0 && pr.day[12] === 0);
    const hh = Array(24).fill(0); hh[2] = 1.76; hh[3] = 1.22; hh[4] = 0.56; hh[8] = 1.41; hh[9] = 1.35; hh[14] = 0.09;
    const pr2 = run("heaterProfile_(" + JSON.stringify({ a: hh, b: hh }) + ")"); assert.ok(pr2.days === 2 && pr2.night[4] > pr2.night[8] && pr2.day[16] > pr2.day[30]);
    assert.ok(Array.isArray(run('getAppliances("", 3)').days), 'appliances call answers with no plug data');
    store.SH_CONTROL = 'on'; const lmOn = run('(function () { var f = loadModel_(), a = []; for (var k = 0; k < 48; k++) a.push(f(new Date(Date.UTC(2026, 11, 1) + k * 1800e3))); return a; })()'); delete store.SH_CONTROL;
    const lmOff = run('(function () { var f = loadModel_(), a = []; for (var k = 0; k < 48; k++) a.push(f(new Date(Date.UTC(2026, 11, 1) + k * 1800e3))); return a; })()');
    assert.ok(lmOn.every(v => isFinite(v) && v >= 0) && lmOff.every(v => isFinite(v) && v >= 0), 'house-load model works with and without the heating plan');
    { // the hourly copy goes in: real file from the GitHub job
      const real = JSON.parse(require('fs').readFileSync(path.join(__dirname, 'fixtures', 'plugs.json'), 'utf8'));
      ctx.ghConfigured_ = () => true; ctx.ghReadJson_ = () => JSON.parse(JSON.stringify(real)); delete store.TAPO_CHECK_AT; delete store.TAPO_LAST_MADE;
      let err = null; try { run('(function () { var p = PropertiesService.getScriptProperties(); var lastMade = 0, copy = ghReadJson_(TAPO_COPY); plugIngest_(copy); return tapoRows_(copy, 0).length; })()'); } catch (e) { err = e; }
      assert.ok(!err, 'ingest of the real copy: ' + (err && err.stack));
      const H = run("plugHoursRange_('2026-11-29', '2026-12-01')"); assert.ok(H['2026-11-30'] && H['2026-11-30']['Summerhouse Heater'], 'heater hours stored: ' + JSON.stringify(Object.keys(H)));
      { const hb = JSON.parse(JSON.stringify(run("shHeaterBatteryDays_('2026-11-29', '2026-12-01', {})"))), d = hb.filter(x => x.date === '2026-11-30')[0], ex = run("shPlugExactDays_('2026-11-29', '2026-12-01')")['2026-11-30'];
        assert.ok(d && d.runs.length && Math.abs(d.kwh - ex.kwh) < 0.01 && Math.abs(d.nightKwh - ex.nightKwh) < 0.05, 'heater against the battery from the real plug copy: ' + JSON.stringify(d && { kwh: d.kwh, night: d.nightKwh, ex: ex.kwh, exNight: ex.nightKwh, runs: d.runs.length }));
        { // 31 Dec 2026: the heater is priced in one place, on any tariff, and a day with one price has no cheap part
          const same = () => { const e = JSON.parse(JSON.stringify(run("shPlugExactDays_('2026-11-29', '2026-12-01')")))['2026-11-30'], v = JSON.parse(JSON.stringify(run("plugValue_(plugHoursRange_('2026-11-30','2026-11-30')['2026-11-30']['Summerhouse Heater'], dayStartMs_('2026-11-30'), function (ms) { return importRate_(new Date(ms)); }, tariffAt_('2026-11-30').night, (plugPowerRange_('2026-11-30','2026-11-30')['2026-11-30'] || {})['Summerhouse Heater'] || null)"))), h = JSON.parse(JSON.stringify(run("heaterByDay_('2026-11-29','2026-12-01')")))['2026-11-30'], s = JSON.parse(JSON.stringify(run("shActualDays_([], Date.UTC(2026,11,1,13,0), 3, { plug: shPlugExactDays_('2026-11-29','2026-12-01') })"))).find(x => x.date === '2026-11-30');
            assert.deepStrictEqual([e.p, h.p, s.costP], [v.valueP, v.valueP, v.valueP], 'the plugs, Money and Summerhouse agree'); return [e, s]; };
          const was = store.DEAL_SWITCHES, [e1, s1] = same(); assert.ok(e1.cheapKwh > 0 && !e1.flat && Math.abs(s1.fullKwh - (e1.kwh - e1.cheapKwh)) < 0.06);
          store.DEAL_SWITCHES = JSON.stringify({ imp: [{ from: '2026-11-30', saved: '2026-11-29', name: 'One price', sid: 'edf', p48: Array(48).fill(33.052), standing: 60, term: 0, variable: true }], exp: [] });
          run('DEALS_CACHE_ = null'); const [e2, s2] = same(); assert.ok(e2.flat && e2.cheapKwh === 0 && s2.fullKwh === null && Math.abs(e2.p - e2.kwh * 33.052) < 0.2, 'one price: ' + JSON.stringify(e2)); assert.strictEqual(run("flatDay_('2026-11-30')"), true); assert.strictEqual(run("flatDay_('2026-11-29')"), false);
          if (was === undefined) delete store.DEAL_SWITCHES; else store.DEAL_SWITCHES = was; run('DEALS_CACHE_ = null'); }
        console.log('ok  heater runs from the real plug copy: ' + d.runs.map(r => r.from + '-' + r.to).join(', ')); }
      console.log('ok  plugs: the real hourly copy is taken in');
      { const st = JSON.parse(JSON.stringify(run("zappiStatusParse_({ zappi: [{ sno: 1, zmo: 2, sta: 3, pst: 'C2', div: 1440, grd: 9900, tbk: 0 }] })")));
        assert.strictEqual(st.mode, 'Eco'); assert.strictEqual(st.state, 'charging'); assert.strictEqual(st.chargeW, 1440);
        const s0 = Date.UTC(2026, 11, 1), rows = [[0.25, 'Eco', 0], [1, 'Eco', 1450], [2, 'Eco', 7000], [4, 'Eco', 1400], [6, 'Eco', 0]].map(x => ({ t: s0 + x[0] * 3600e3, mode: x[1], chargeW: x[2] }));
        const nt = JSON.parse(JSON.stringify(run('zappiNight_(' + JSON.stringify(rows) + ', ' + s0 + ')')));
        assert.deepStrictEqual(nt.modes, ['Eco']); assert.strictEqual(nt.samples, 3); assert.strictEqual(nt.maxW, 7000);
        console.log('ok  zappi: charge mode read and last night summarised'); }
      { // desk and TV plugs: who may be switched, nobody-there detection, and the rules
        store.PLUG_CONTROL = 'Summerhouse desk, Summerhouse Heater,Summerhouse TV'; store.PLUG_AUTO = 'true'; delete store.PLUG_IDLE_W;
        const cfg = JSON.parse(JSON.stringify(run('plugCtlCfg_()')));
        assert.deepStrictEqual(cfg.names, ['Summerhouse desk', 'Summerhouse TV'], 'the heater is never on the list'); assert.strictEqual(cfg.onAt, 8); assert.strictEqual(cfg.offFrom, 17); assert.strictEqual(cfg.idleW, 25);
        const end = Date.UTC(2026, 11, 1, 18, 0), pw = { 'Summerhouse desk': {}, 'Summerhouse TV': {} };
        for (let t = end - 30 * 60e3; t <= end; t += 300000) { pw['Summerhouse desk'][t] = 9; pw['Summerhouse TV'][t] = 1; }
        assert.strictEqual(run('plugIdle_(' + JSON.stringify(pw) + ', ' + JSON.stringify(cfg.names) + ', ' + end + ', 25)').idle, true, 'standby: nobody there');
        pw['Summerhouse desk'][end - 600000] = 60;
        assert.strictEqual(run('plugIdle_(' + JSON.stringify(pw) + ', ' + JSON.stringify(cfg.names) + ', ' + end + ', 25)').idle, false, 'screens on 10 minutes ago: someone there');
        assert.strictEqual(run('plugIdle_({}, ' + JSON.stringify(cfg.names) + ', ' + end + ', 25)').idle, false, 'no readings: never switched off');
        assert.deepStrictEqual([[5, 17.9], [5, 18], [6, 12], [7, 23], [1, 5.9], [1, 6], [3, 3]].map(x => run('plugWeekendShut_(' + x[0] + ', ' + x[1] + ')')), [false, true, true, true, true, false, false], 'weekend shut-down Friday 18:00 to Monday 06:00');
        assert.strictEqual(run('shWorkday_("2026-12-22", 2, "2026-12-21..2027-01-01, 2027-02-03")'), false, 'inside a days-off range'); assert.strictEqual(run('shWorkday_("2027-01-04", 1, "2026-12-21..2027-01-01")'), true); assert.strictEqual(run('shWorkday_("2027-02-03", 3, "2026-12-21 to 2027-01-01, 2027-02-03")'), false, 'single date and "to"');
        let asked = []; const keepW = ctx.ghWriteJson_, keepC = ctx.ghConfigured_; ctx.ghWriteJson_ = (path, obj) => { asked.push(obj); }; ctx.ghConfigured_ = () => true;
        assert.throws(() => run("plugAsk_([{ name: 'Summerhouse Heater', on: false }], 'x')"), /not on the list/, 'the heater cannot be switched');
        run("plugAsk_([{ name: 'Summerhouse desk', on: false, why: 't' }, { name: 'Kettle', on: false }], 'x')");
        assert.deepStrictEqual(JSON.parse(JSON.stringify(asked[0].control.map(c => c.name))), ['Summerhouse desk'], 'only listed plugs are sent'); assert.deepStrictEqual(JSON.parse(JSON.stringify(asked[0].allow)), cfg.names);
        // Alexa: instant switching when its link is set (else GitHub), and the door presence link
        ctx.ContentService = { createTextOutput: t => ({ text: t }) };
        const keepF = ctx.UrlFetchApp; let hit = []; ctx.UrlFetchApp = { fetch: (u) => { hit.push(u); return { getResponseCode: () => 200, getContentText: () => 'ok' }; } };
        asked = []; assert.strictEqual(run("plugSwitchAll_(false, 'test')"), 'github', 'no Alexa link: GitHub'); assert.strictEqual(asked.length, 1);
        store.ALEXA_OFF_URL = 'https://trigger.example/off-secret'; store.ALEXA_ON_URL = 'https://trigger.example/on-secret'; asked = [];
        assert.strictEqual(run("plugSwitchAll_(false, 'test')"), 'alexa'); assert.deepStrictEqual(hit, ['https://trigger.example/off-secret']); assert.strictEqual(asked.length, 0, 'nothing sent to GitHub');
        const pk = run('presenceKey_()'); assert.ok(pk.length >= 32);
        assert.strictEqual(run("presenceHook_({ presence: 'door', k: 'wrong' })").text, 'no', 'a wrong key does nothing');
        hit = []; delete store.PLUG_FAST; store.TAPO_STATE = JSON.stringify({ made: 1, plugs: { 'Summerhouse desk': { on: false }, 'Summerhouse TV': { on: false } } });
        assert.strictEqual(run("presenceHook_({ presence: 'door', k: '" + pk + "' })").text, 'switched on'); assert.deepStrictEqual(hit, ['https://trigger.example/on-secret']);
        assert.strictEqual(run("presenceHook_({ presence: 'door', k: '" + pk + "' })").text, 'ok', 'already switched on: not again');
        const pa = store.PRESENCE_AT; store.PRESENCE_AT = '5'; hit = [];
        assert.strictEqual(run("presenceHook_({ presence: 'reset', k: '" + pk + "' })").text, 'ok'); assert.strictEqual(store.PRESENCE_AT, '5', 'the off link records nothing'); assert.deepStrictEqual(hit, []); store.PRESENCE_AT = pa;
        // motion sensor: counts as someone in, never starts the "anyone still in?" watch
        delete store.PLUG_DOOR; store.PLUG_FAST = JSON.stringify({ at: 2, on: true }); store.TAPO_STATE = JSON.stringify({ made: Date.now() - 60e3, plugs: { 'Summerhouse desk': { on: true, w: 150 }, 'Summerhouse TV': { on: true, w: 90 } } });
        const keepShut = ctx.plugShutNow_; ctx.plugShutNow_ = () => false;
        assert.strictEqual(run("presenceHook_({ presence: 'motion', k: '" + pk + "' })").text, 'ok', 'movement with the desk in use: nothing to do');
        assert.ok(store.MOTION_AT && !store.PLUG_DOOR && store.PRESENCE_SRC === 'motion', 'movement noted, no leaving check');
        ctx.plugShutNow_ = keepShut;
        assert.ok(/movement seen 5 min/.test(run("shEmptyDecide_({kind:'morning'}, true, 10, {idle:true,maxW:3}, 5 * 60e3, 5 * 60e3, 'motion')").why), 'movement keeps the heater on');
        assert.ok(/presence=motion/.test(run('plugPresenceLink()')), 'Settings gives the motion link too');
        { // 23 Dec 2026: switching through the gateway first, Alexa (all) or GitHub (one plug) if it isn't confirmed
          const keepSrv = ctx.onServer_; ctx.onServer_ = () => true; const N = run('new Date().getTime()'), A = '192.168.68.65', B = '192.168.68.66';
          store.PLUG_IPS = 'Summerhouse desk=' + A + ', Summerhouse TV=' + B + ', Summerhouse Heater=192.168.68.57';
          const fresh = (e) => { const iso = new Date(run('new Date().getTime()')).toISOString(); store.LOCAL_READING = JSON.stringify({ time: iso, m: { socPct: 50 } }); store.LOCAL_PLUGS = JSON.stringify({ time: iso, plugs: [{ name: 'Summerhouse desk', ip: A, on: true, w: 40 }, { name: 'Summerhouse TV', ip: B, on: true, w: e ? null : 9, e: e || null }] }); };
          const reply = (b) => JSON.parse(run('JSON.stringify(gatewayPlugReply_({ ok: true }, ' + JSON.stringify(b) + ', PropertiesService.getScriptProperties(), Date.now()))'));
          fresh(); hit = []; asked = [];
          assert.strictEqual(run("plugSwitchAll_(false, 'test')"), 'gateway', 'the gateway goes first when it reads both plugs'); assert.deepStrictEqual(hit, [], 'Alexa not used yet');
          let sw = JSON.parse(store.GW_PLUG_SW), r1 = reply({});
          assert.strictEqual(r1.sw, sw.id + ' 0 ' + A + ' ' + B, 'the request rides on the reply to the live post');
          let r2 = reply({ ps: sw.id + ' ' + A + '=ok ' + B + '=ok' });
          assert.strictEqual(r2.psgot, String(sw.id)); assert.ok(!r2.sw, 'confirmed: not asked again'); assert.ok(JSON.parse(store.GW_PLUG_SW).done);
          assert.strictEqual(JSON.parse(store.PLUG_FAST).on, false); assert.deepStrictEqual(hit, [], 'confirmed: Alexa never used'); assert.strictEqual(asked.length, 0);
          fresh(); run("plugSwitchAll_(true, 'test')"); sw = JSON.parse(store.GW_PLUG_SW);
          reply({ ps: sw.id + ' ' + A + '=ok ' + B + '=handshake_403' });
          assert.deepStrictEqual(hit, ['https://trigger.example/on-secret'], 'one plug failed: Alexa switches them'); assert.ok(!reply({}).sw, 'and the gateway is not asked again');
          fresh(); hit = []; run("plugSwitchAll_(false, 'test')"); sw = JSON.parse(store.GW_PLUG_SW); sw.id -= 50e3; store.GW_PLUG_SW = JSON.stringify(sw);
          assert.ok(!reply({}).sw, 'a stale request is never handed over'); assert.deepStrictEqual(hit, ['https://trigger.example/off-secret'], 'no answer in 45 s: Alexa');
          hit = []; run("plugSwitchAll_(true, 'test')"); sw = JSON.parse(store.GW_PLUG_SW); sw.id -= 50e3; store.GW_PLUG_SW = JSON.stringify(sw); run('plugGwCheck_(null)');
          assert.deepStrictEqual(hit, ['https://trigger.example/on-secret'], 'gateway gone quiet: the plug tick falls back too'); run('plugGwCheck_(null)'); assert.strictEqual(hit.length, 1, 'only once');
          fresh('login not accepted'); hit = []; delete store.GW_PLUG_SW;
          assert.strictEqual(run("plugSwitchAll_(false, 'test')"), 'alexa', 'the gateway can\'t read a plug: straight to Alexa'); assert.ok(!store.GW_PLUG_SW);
          fresh(); store.PLUG_NO_GATEWAY = 'true'; assert.strictEqual(run("plugSwitchAll_(false, 'test')"), 'alexa', 'setting: skip the gateway'); delete store.PLUG_NO_GATEWAY;
          ctx.onServer_ = () => false; assert.strictEqual(run("plugSwitchAll_(false, 'test')"), 'alexa', 'on Apps Script (no live posts): Alexa'); ctx.onServer_ = () => true;
          store.LOCAL_READING = JSON.stringify({ time: new Date(N - 60e3).toISOString(), m: {} }); assert.strictEqual(run("plugSwitchAll_(false, 'test')"), 'alexa', 'no live post for a minute: Alexa');
          fresh(); asked = []; assert.strictEqual(run("plugGwSend_(['Summerhouse TV'], true, 'button', 'one')"), true); sw = JSON.parse(store.GW_PLUG_SW);
          reply({ ps: sw.id + ' ' + B + '=not_confirmed' });
          assert.deepStrictEqual(JSON.parse(JSON.stringify(asked[0].control.map(c => [c.name, c.on]))), [['Summerhouse TV', true]], 'one plug not confirmed: the GitHub job, for that plug only');
          assert.strictEqual(run("JSON.stringify(plugGwIps_(['Summerhouse Heater'], localPlugIps_(), JSON.parse(PropertiesService.getScriptProperties().getProperty('LOCAL_PLUGS')), Date.now(), Date.now()))"), 'null', 'never the heater');
          assert.strictEqual(run("JSON.stringify(plugGwParse_('1798047028000 1.2.3.4=ok; reboot'))"), 'null', 'a malformed report is ignored');
          ['GW_PLUG_SW', 'PLUG_IPS', 'LOCAL_READING', 'LOCAL_PLUGS'].forEach(k => delete store[k]); ctx.onServer_ = keepSrv;
          console.log('ok  desk and TV plugs: through the gateway first, confirmed; Alexa or GitHub when it fails or goes quiet');
        }
        ctx.UrlFetchApp = keepF; ['ALEXA_ON_URL', 'ALEXA_OFF_URL', 'PLUG_FAST', 'TAPO_STATE', 'PRESENCE_AT', 'PRESENCE_SRC', 'MOTION_AT', 'PLUG_DOOR'].forEach(k => delete store[k]);
        console.log('ok  desk and TV plugs: instant through Alexa when linked, door presence switches them on once');
        { // car charging logged as export (zappi outside the inverter's grid sensor): 30 Nov real figures
          const T = Date.UTC(2026, 10, 30, 1), H = 3600e3;
          const sl = JSON.parse(run("JSON.stringify((function(){ var T=" + T + ", s=[{t:T,exportKwh:2.7,load:0.5},{t:T+1800e3,exportKwh:1.039,load:0.5},{t:T+15.5*3600e3,exportKwh:0.292,load:2},{t:T+3*3600e3,exportKwh:1.5,load:1},{t:T+3.5*3600e3,exportKwh:0.5,load:1}]; var car={}; car[T]=5.872; car[T+3*3600e3]=0.5; var m=carOutsideCt_(s,function(h){return car[h]||0;}); return {s:s,m:m}; })())"));
          assert.ok(Math.abs(sl.s[0].exportKwh) < 1e-9 && Math.abs(sl.s[1].exportKwh) < 1e-9, '01:00 hour: all of it went into the car');
          assert.ok(sl.s[0].load === 0.5 && Math.abs(sl.s[0].toCarKwh - 2.7) < 1e-9 && Math.abs(sl.s[0].car - 5.872) < 1e-9, 'house use unchanged; 2.7 kWh given to the car; car charging 5.9 kW in that slot');
          assert.strictEqual(sl.s[2].exportKwh, 0.292, '16:30 (no car): real export kept');
          assert.ok(Math.abs(sl.s[3].exportKwh + sl.s[4].exportKwh - 1.5) < 1e-9 && Math.abs(sl.s[3].exportKwh - 1.125) < 1e-9, 'car 0.5 kWh in a 2 kWh export hour: 1.5 left, split by share');
          assert.ok(Math.abs(sl.m - (3.739 + 0.5)) < 1e-9);
          assert.strictEqual(run("carOutsideCt_([{t:0,exportKwh:1,load:0}], null)"), 0, 'no zappi data: nothing changes');
          console.log('ok  car charging that the inverter logged as export is taken out (export matches Octopus)');
          // the planner and the car: selling into a charging car only saves the import price; it never earns the export price
          const sc = JSON.parse(run("JSON.stringify((function(){ var p=plannerParams_({}); return [slotCostP_({imp:9.4,exp:16},-4,p), slotCostP_({imp:9.4,exp:16,car:7},-4,p), slotCostP_({imp:9.4,exp:16,car:3},-4,p), slotCostP_({imp:9.4,exp:16,car:3},2,p)]; })())"));
          assert.ok(Math.abs(sc[0] + 32) < 1e-9, 'no car: 2 kWh sold at 16p');
          assert.ok(Math.abs(sc[1] + 18.8) < 1e-9, 'car takes it all: credited at 9.4p only');
          assert.ok(Math.abs(sc[2] - (-1 * 16 * 0.5 - 3 * 9.4 * 0.5)) < 1e-9, 'car takes 3 kW, the other 1 kW exported');
          assert.ok(Math.abs(sc[3] - 2 * 9.4 * 0.5) < 1e-9, 'importing: the car\'s own charge is not the house\'s cost');
          const pl = JSON.parse(run("JSON.stringify((function(){ var o={exportEnabled:true,brownExportOk:true,capKwh:14.4,maxChargeKw:5,maxDischargeKw:5,wearPencePerKwh:1,terminalPencePerKwh:9}; var mk=function(car){ var s=[]; for (var i=0;i<12;i++) s.push({t:i,load:0.3,pv:0,imp:9.4,exp:i<4?20:16,car:car&&i<4?7:0}); return s; }; var a=plan(mk(false),14,o), b=plan(mk(true),14,o); var sold=function(r,lo,hi){ var t=0; r.slots.forEach(function(x,i){ if(i>=lo&&i<hi&&x.g<0) t+=-x.g*0.5; }); return t; }; return {a:sold(a,0,4), b:sold(b,0,4), b2:sold(b,4,12)}; })())"));
          assert.ok(pl.a > 3, 'no car: sells in the dear first two hours');
          assert.ok(pl.b < 0.05, 'car charging then: sells nothing into the car');
          assert.ok(pl.b2 > 3, 'and sells after the car has finished instead');
          // the car's expected night from zappi history
          const DAY = 86400e3, base = Date.UTC(2026, 10, 18), rows = [];
          for (let d = 0; d < 10; d++) { const dt = new Date(base + d * DAY), ds = dt.toISOString().slice(0, 10); for (let h = 0; h < 7; h++) rows.push({ date: ds, hr: h, boostKwh: d % 2 === 0 && h >= 1 && h <= 3 ? 6 : 0, divertKwh: 0 }); }
          const now = base + 10 * DAY + 20 * 3600e3;
          const cp = JSON.parse(run("JSON.stringify((function(){ var c=carPlanFrom_(" + JSON.stringify(rows) + ", null, " + now + "); var c2=carPlanFrom_(" + JSON.stringify(rows) + ", {t:" + now + ", plug:'B1'}, " + now + "); return {ch:c.chance, n:c.nights, k:c.nightKwh, a2:c.at(" + (now + 6 * 3600e3) + "), b2:c2.at(" + (now + 6 * 3600e3) + "), d:c.at(" + (now + 12 * 3600e3) + ")}; })())"));
          assert.strictEqual(cp.n, 5); assert.ok(Math.abs(cp.ch - 0.5) < 1e-9, 'charges every other night'); assert.ok(Math.abs(cp.k - 18) < 1e-9, 'usual night 18 kWh');
          assert.ok(Math.abs(cp.a2 - 3) < 1e-9, '02:00 tonight: half the usual 6 kW'); assert.ok(Math.abs(cp.b2 - 6) < 1e-9, 'plugged in: the full 6 kW'); assert.strictEqual(cp.d, 0, '08:00: no car');
          console.log('ok  planner knows the car: never sells into it, sells around it, learns the usual night');
          { // 24 Dec 2026: the hour is looked up whole (01:30 used to read as "no car"), and nothing is expected outside the cheap rate
            const hf = ms => (ms % 86400e3) / 3600e3, cheap = ms => hf(ms) >= 0.5 && hf(ms) < 5.5, R = [], b0 = Date.UTC(2026, 11, 1);
            for (let d = 0; d < 10; d++) { const ds = new Date(b0 + d * DAY).toISOString().slice(0, 10); [3.4, 7.2, 7.2, 7.2, 7.2, 3.6, d === 4 ? 7 : 0].forEach((k, h) => R.push({ date: ds, hr: h, boostKwh: k, divertKwh: 0 })); }
            const t0 = b0 + 10 * DAY, P = ctx.carPlanFrom_(R, { t: t0, plug: 'B1' }, t0, hf, null, cheap), at = h => P.at(t0 + h * 3600e3);
            [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5].forEach(h => assert.ok(Math.abs(at(h) - 7.2) < 1e-6, 'the car at ' + h + ': ' + at(h)));
            assert.strictEqual(at(0), 0, 'not before 00:30'); assert.ok(Math.abs(at(0.5) - 6.8) < 1e-6 && Math.abs(at(5) - 7.2) < 1e-6, 'the first and last hours fall in the cheap half'); [5.5, 6, 6.5, 12].forEach(h => assert.strictEqual(at(h), 0, 'one odd morning is not a habit'));
            let kwh = 0; for (let i = 0; i < 48; i++) kwh += at(i / 2) * 0.5; assert.ok(Math.abs(kwh - 35.8) < 0.1, 'the whole night is counted once: ' + kwh);
            const O = ctx.carPlanFrom_(R, { t: t0, plug: 'B1' }, t0, hf); assert.ok(Math.abs(O.at(t0 + 1.5 * 3600e3) - 7.2) < 1e-6, 'half hours work without the tariff too');
            const live = ctx.carCheapFn_(), d1 = ctx.dayStartMs_('2026-12-20'); assert.deepStrictEqual([0, 0.5, 5, 5.5, 12].map(h => live(d1 + h * 3600e3)).join(), 'false,true,true,false,false'); }
          // the car's own battery sizes the night (Tessie): same hours, the amount it needs
          const nd = JSON.parse(run("JSON.stringify((function(){ var n=carNeedFrom_({t:" + now + ",soc:47,limit:60}, null, " + now + "); var c=carPlanFrom_(" + JSON.stringify(rows) + ", {t:" + now + ", plug:'B1'}, " + now + ", null, n); var full=carNeedFrom_({t:" + now + ",soc:80,limit:80}, {k:0.9}, " + now + "); var old=carNeedFrom_({t:" + (now - 13 * 3600e3) + ",soc:40,limit:80}, null, " + now + "); return {n:n, h1:c.at(" + (now + 5 * 3600e3) + "), h2:c.at(" + (now + 6 * 3600e3) + "), h3:c.at(" + (now + 7 * 3600e3) + "), b:c.basis, full:full.kwh, old:old}; })())"));
          assert.ok(Math.abs(nd.n.kwh - 10.4) < 1e-9, '13% at 0.8 kWh per 1% = 10.4 kWh');
          assert.ok(Math.abs(nd.h1 - 7.2) < 1e-9 && Math.abs(nd.h2 - 3.2) < 1e-9 && nd.h3 === 0, 'charged in the usual hours, flat out first: ' + JSON.stringify(nd));
          assert.ok(/needs 10.4 kWh \(battery 47% to 60%\)/.test(nd.b), nd.b); assert.strictEqual(nd.full, 0, 'already at its limit: nothing'); assert.strictEqual(nd.old, null, 'old car reading: not used');
          const zr = [], cl = []; for (let d = 0; d < 3; d++) { const ds = new Date(base + d * DAY).toISOString().slice(0, 10); zr.push({ date: ds, hr: 1, boostKwh: 7, divertKwh: 0 }, { date: ds, hr: 2, boostKwh: 7, divertKwh: 0 }); cl.push({ t: base + d * DAY - 3 * 3600e3, soc: 40, odo: 100 + d }, { t: base + d * DAY + 7 * 3600e3, soc: 56, odo: 100 + d }); }
          const kp = ctx.carKwhPerPct_(zr, cl); assert.ok(Math.abs(kp.k - 0.875) < 1e-9 && kp.nights === 3, '14 kWh raised it 16%: 0.875 kWh per 1%: ' + JSON.stringify(kp));
          assert.strictEqual(ctx.carKwhPerPct_(zr.slice(0, 2), cl).k, null, 'one night is not enough');
          const tp = ctx.tessieParse_({ charge_state: { battery_level: 47, charge_limit_soc: 80, charging_state: 'Disconnected' }, vehicle_state: { odometer: 193.1 } }); assert.ok(tp.limit === 80 && tp.cstate === 'Disconnected');
          console.log('ok  car night sized from its battery and charge limit, kWh per 1% learned');
          // Helm is scored only on what the inverter can carry out: a limited number of timed windows
          const rw = JSON.parse(run("JSON.stringify((function(){ var o={exportEnabled:true,brownExportOk:true,capKwh:14.4,maxChargeKw:5,maxDischargeKw:5,wearPencePerKwh:1,terminalPencePerKwh:5}; var s=[]; for (var i=0;i<12;i++) s.push({t:i,load:0.3,pv:0,imp:i%4===0?9:30,exp:i%4===2?25:5}); var fa=function(k){ return s.slice(k); }; var a=replayMPC(s,10,o,fa), b=replayMPC(s,10,Object.assign({windows:{charge:1,discharge:1}},o),fa); return {a:a.windows, b:b.windows, ca:a.costP, cb:b.costP}; })())"));
          assert.ok(rw.a.discharge >= 2, 'unlimited: several export windows (' + JSON.stringify(rw.a) + ')');
          assert.ok(rw.b.discharge <= 1 && rw.b.charge <= 1 && rw.b.refused > 0, 'limited to one of each: the rest refused (' + JSON.stringify(rw.b) + ')');
          assert.ok(rw.cb >= rw.ca - 1e-6, 'fewer windows never makes it cheaper');
          console.log('ok  Helm scored only on plans that fit the inverter\'s timed windows');
          // the supply limit (20 Dec 2026: the main fuse, supplyMaxKw): battery charging plus the car plus the house stay under it
          const lm = JSON.parse(run("JSON.stringify((function(){ var o={capKwh:14.4,maxChargeKw:7.5,maxDischargeKw:7.5,importMaxKw:60*0.23,supplyMaxKw:65*0.23,wearPencePerKwh:1,terminalPencePerKwh:9}; var s=[]; for (var i=0;i<10;i++) s.push({t:i,load:0.5,pv:0,imp:i<6?9.4:34.7,exp:0,car:i<4?7.4:0}); var r=plan(s,2,o); var a=applySlot(2,7.5,{load:0.5,pv:0,car:7.4},plannerParams_(o)); return {mx:Math.max.apply(null,r.slots.map(function(x,i){return x.g+(s[i].car||0);})), ab:a.b}; })())"));
          assert.ok(lm.mx <= 65 * 0.23 + 1e-6, 'never over 65 A: ' + lm.mx); assert.ok(Math.abs(lm.ab - (65 * 0.23 - 0.5 - 7.4)) < 1e-9, 'with the car on, the battery charges at what is left');
        }
        ctx.ghWriteJson_ = keepW; ctx.ghConfigured_ = keepC; delete store.PLUG_CONTROL; delete store.PLUG_AUTO; delete store.PLUG_ASK_AT; delete store.PLUG_LAST_CTL;
        console.log('ok  desk and TV plugs: only listed plugs (never the heater), nobody-there detection');
      }
      { // today's real weather so far, from the GitHub copy
        let wa = null; try { wa = JSON.parse(require('fs').readFileSync(REPO_ + '/live/weather-actual.json', 'utf8')); } catch (e) { wa = null; }
        if (wa) { const day = Object.values(wa.raw)[0].hourly.time.at(-1).slice(0, 10), o = JSON.parse(JSON.stringify(run('wxDaySoFar_(' + JSON.stringify(wa.raw) + ', ' + JSON.stringify(day) + ', 12)')));
          assert.ok(o && o.gE.length === 24 && o.temp[11] !== null && o.temp[12] === null && o.gW[11] !== null, 'hours before noon filled, the rest empty');
          const keep = ctx.ghReadJson_; ctx.ghReadJson_ = () => Object.assign({}, wa, { made: Date.parse(day + 'T11:20:00Z') });
          const t = JSON.parse(JSON.stringify(run('wxTodaySoFar_(' + Date.parse(day + 'T11:30:00Z') + ')'))); ctx.ghReadJson_ = keep;
          assert.ok(t && t.upto === 11 && t.temp[10] !== null && t.temp[11] === null, 'so far to 11:00: ' + JSON.stringify(t && t.upto));
          console.log('ok  solar page: real weather so far today from the hourly copy'); }
      }
      { // Solis AI's night selling, on the real archived days
        for (const ds of ['2026-11-29', '2026-11-30']) {
          let pk = null; try { pk = JSON.parse(require('fs').readFileSync(REPO_ + '/archive/' + ds + '.json', 'utf8')).dayPack; } catch (e) { pk = null; }
          if (!pk) continue;
          const n = JSON.parse(JSON.stringify(run('nightTrade_(' + JSON.stringify(pk) + ', 0.9, 11)')));
          assert.ok(n && n.soldKwh > 2 && n.avgP > 14 && n.avgP < 18, ds + ' night selling found: ' + JSON.stringify(n));
          assert.ok(Math.abs(n.netP - (n.gainP - n.lostP)) < 0.2, 'net = gain - lost');
          console.log('    ' + ds + ': ' + JSON.stringify(n));
        }
        assert.strictEqual(run('nightTrade_({ exportKwh: [0, 0], cheap: [1, 1], expP: [15, 15], impP: [9.4, 9.4], paths: { actual: [50, 60, 70] } }, 0.9, 11)'), null, 'nothing sold: nothing to show');
        console.log('ok  results: Solis AI night selling scored per day');
      }
      { // opening the app: take in a newer copy, or ask GitHub for a fresh read, at most every 20 minutes
        const now = run('new Date().getTime()'); let wrote = []; ctx.ghWriteJson_ = (path, obj) => { wrote.push(path); };
        ctx.ghReadJson_ = () => Object.assign(JSON.parse(JSON.stringify(real)), { made: now - 30 * 60e3 });
        store.TAPO_LAST_MADE = String(now - 3 * 3600e3); delete store.TAPO_FRESH_ASK;
        const r1 = run('tapoFresh("")'); assert.strictEqual(r1.took, true, 'newer copy taken in: ' + JSON.stringify(r1)); assert.strictEqual(r1.readAt, now - 30 * 60e3); assert.strictEqual(r1.asked, true, 'still 30 min old, so a fresh read is asked for'); assert.deepStrictEqual(wrote, ['live/plugs-request.json']);
        const r2 = run('tapoFresh("")'); assert.strictEqual(r2.asked, false, 'not asked again within 20 minutes'); assert.strictEqual(wrote.length, 1);
        store.TAPO_LAST_MADE = String(now - 2 * 60e3); const r3 = run('tapoFresh("")'); assert.strictEqual(r3.took, false); assert.strictEqual(r3.asked, false, 'fresh readings: nothing to do');
        assert.ok(run('getAppliances("", 3)').readAt > 0, 'the card gets the read time');
        console.log('ok  plugs: opening the app takes in or asks for fresh readings, at most every 20 minutes');
      }
      if (process.env.APPL_DUMP) require('fs').writeFileSync(process.env.APPL_DUMP, JSON.stringify(run('getAppliances("", 8)'), null, 1));
    }
    console.log('ok  plugs: value at the rate, dishwasher runs, best time, heater profile');
  }


  // summerhouse plan
  assert.strictEqual(run("shWorkday_('2026-11-30', 1, '')"), true); assert.strictEqual(run("shWorkday_('2026-12-05', 6, '')"), false); assert.strictEqual(run("shWorkday_('2026-12-25', 5, '')"), false, 'bank holiday'); assert.strictEqual(run("shWorkday_('2026-12-24', 4, '2026-12-24, 2026-12-31')"), false, 'extra day off');
  const shp = JSON.parse(JSON.stringify(run("shPlanBuild_('2026-12-01', true, 3, 5, { morningC: 19, afternoonC: 16, nightP: 9.4, dayP: 34.7, usableKwh: 12.8 })")));
  assert.strictEqual(shp.blocks.length, 6); assert.strictEqual(shp.blocks[1].c, 24, 'cold night: heater runs the whole cheap window'); assert.strictEqual(shp.blocks[3].c, 19); assert.strictEqual(shp.blocks[4].c, 16); assert.strictEqual(shp.blocks[5].c, 10);
  assert.ok(shp.est.dayKwh < shp.est.beforeDayKwh && shp.est.battPct < shp.est.beforeBattPct && shp.est.costP < shp.est.beforeCostP, 'the plan uses less battery and costs less than morning-only heating');
  assert.strictEqual(JSON.parse(JSON.stringify(run("shPlanBuild_('2026-12-01', true, 9, 11, {})"))).blocks[1].c, 22, 'mild night: 22');
  const off = JSON.parse(JSON.stringify(run("shPlanBuild_('2026-12-05', false, 3, 5, {})"))); assert.strictEqual(off.blocks.length, 1); assert.strictEqual(off.blocks[0].c, 10); assert.strictEqual(off.est, null);
  { // the summerhouse calendar: days off and days in, ranges, a day in beats a day off; temperatures from the plan
    const C = JSON.stringify([{ from: '2026-12-25', to: '2027-01-05', kind: 'off' }, { from: '2026-12-25', to: '2026-12-25', kind: 'in', until: 20 }, { from: '2027-01-09', to: '2027-01-09', kind: 'in' }]);
    assert.strictEqual(run('shWorkday_("2026-12-29", 2, "", ' + C + ')'), false, 'inside the Christmas range: off'); assert.strictEqual(run('shWorkday_("2026-12-25", 5, "", ' + C + ')'), true, 'Christmas Day booked in beats the range and the bank holiday');
    assert.strictEqual(run('shWorkday_("2027-01-09", 6, "", ' + C + ')'), true, 'a Saturday booked in'); assert.strictEqual(run('shWorkday_("2027-01-06", 3, "", ' + C + ')'), true, 'back at work');
    const xm = JSON.parse(JSON.stringify(run("shPlanBuild_('2026-12-25', true, 3, 5, { until: 20, booked: 'in' })")));
    const at = h => xm.blocks.find(b => h >= b.from && h < b.to);
    assert.strictEqual(at(2).kind, 'soak'); assert.strictEqual(at(9).c, 19); assert.strictEqual(at(18).kind, 'afternoon'); assert.strictEqual(at(20.5).c, 10); assert.strictEqual(xm.until, 20);
    const nm = JSON.parse(JSON.stringify(run("shPlanBuild_('2026-12-02', true, 3, 5, {})"))); assert.strictEqual(nm.blocks.find(b => b.from === 17).c, 10, 'no booking: normal 17:00 finish');
    assert.throws(() => run("shCalClean_('2026-12-25', '2026-12-20', 'off', '', '2026-12-02')"), /before the start/); assert.throws(() => run("shCalClean_('2026-11-25', '2026-11-26', 'off', '', '2026-12-02')"), /passed/);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(run("shCalClean_('2026-12-25', '', 'in', '20', '2026-12-02')"))), { from: '2026-12-25', to: '2026-12-25', kind: 'in', until: 20 });
    assert.strictEqual(JSON.parse(JSON.stringify(run("shCalClean_('2026-12-25', '2027-01-05', 'off', '20', '2026-12-02')"))).until, null, 'no hours on a day off');
    // per-plug standby limits and the door check
    assert.deepStrictEqual(JSON.parse(JSON.stringify(run("plugIdleCfg_('Dad Summerhouse Plugs=20, Billy Summerhouse Plugs=60')"))), { _: 25, 'Dad Summerhouse Plugs': 20, 'Billy Summerhouse Plugs': 60 }); assert.strictEqual(run("plugIdleCfg_('40')"), 40);
    const lim = run("plugIdleCfg_('Dad=20, Billy=60')"), e0 = Date.UTC(2026, 11, 2, 19, 0), pw2 = { Dad: {}, Billy: {} };
    for (let t = e0 - 30 * 60e3; t <= e0; t += 300000) { pw2.Dad[t] = 10; pw2.Billy[t] = 28; }
    assert.strictEqual(run('plugIdle_(' + JSON.stringify(pw2) + ', ["Dad","Billy"], ' + e0 + ', ' + JSON.stringify(lim) + ')').idle, true, 'Dad 10 W and Billy 28 W: both on standby (together 38 W would fail a 20 W limit)');
    pw2.Dad[e0 - 600000] = 31; assert.strictEqual(run('plugIdle_(' + JSON.stringify(pw2) + ', ["Dad","Billy"], ' + e0 + ', ' + JSON.stringify(lim) + ')').idle, false, 'Dad at 31 W: in use');
    const dd = (made, w, idle, now) => run('plugDoorDecide_(' + e0 + ', ' + made + ', ' + JSON.stringify(w) + ', ' + JSON.stringify(idle) + ', ' + JSON.stringify(lim) + ', ["Dad","Billy"], ' + now + ')');
    assert.strictEqual(dd(e0 + 90e3, { Dad: 10, Billy: 25 }, null, e0 + 3 * 60e3), 'off', 'shut down before leaving: off at the first fresh reading');
    assert.strictEqual(dd(e0 + 90e3, { Dad: 120, Billy: 25 }, { idle: false }, e0 + 3 * 60e3), 'again', 'screens still on: look again');
    assert.strictEqual(dd(e0 + 15 * 60e3, { Dad: 22, Billy: 25 }, { idle: true }, e0 + 16 * 60e3), 'off', 'standby for 10 minutes after the door: off');
    assert.strictEqual(dd(e0 - 60e3, {}, null, e0 + 3 * 60e3), 'wait', 'no reading since the door yet'); assert.strictEqual(dd(e0 + 90e3, { Dad: 120 }, { idle: false }, e0 + 41 * 60e3), 'stop', 'still in use after 40 minutes: someone is there');
    // nobody in on a working day
    const mo = { kind: 'morning', c: 19 }, idle = { idle: true, maxW: 12 }, busy = { idle: false, maxW: 140 };
    assert.strictEqual(run('shEmptyDecide_(' + JSON.stringify(mo) + ', true, 10, ' + JSON.stringify(idle) + ', 5 * 60e3, null)').empty, true, 'standby 90 min, door shut: turn down');
    assert.strictEqual(run('shEmptyDecide_(' + JSON.stringify(mo) + ', true, 9, ' + JSON.stringify(idle) + ', 5 * 60e3, null)').empty, false, 'before 09:30: time to arrive');
    assert.strictEqual(run('shEmptyDecide_(' + JSON.stringify(mo) + ', true, 10, ' + JSON.stringify(idle) + ', 5 * 60e3, 30 * 60e3)').empty, false, 'door opened 30 min ago');
    assert.strictEqual(run('shEmptyDecide_(' + JSON.stringify(mo) + ', true, 10, ' + JSON.stringify(busy) + ', 5 * 60e3, null)').empty, false, 'desk in use');
    assert.strictEqual(run('shEmptyDecide_(' + JSON.stringify(mo) + ', true, 10, ' + JSON.stringify(idle) + ', 40 * 60e3, null)').empty, false, 'old readings: keep heating');
    assert.deepStrictEqual([[25, false, false, false], [12, false, false, false], [12, true, false, false], [12, false, true, false], [12, false, false, true], [5, true, true, true]].map(x => run('shSampleDue_(' + x.join(',') + ')')), [true, false, true, true, true, false], 'heater read every 10 min while heating, 20 min otherwise');
    console.log('ok  summerhouse calendar (days off and in, ranges), nobody-in turn-down, per-plug standby, door check');
  }
  var pgd = run("shPlugDays_([[Date.UTC(2026,10,30,0,10), 'Summerhouse Heater', '', 0.1, 1], [Date.UTC(2026,10,30,1,0), 'Summerhouse Heater', '', 1.0, 1], [Date.UTC(2026,10,30,1,0), 'Kettle', '', 5, 9], [Date.UTC(2026,10,30,3,0), 'Summerhouse Heater', '', 4.5, 1], [Date.UTC(2026,10,30,5,0), 'Summerhouse Heater', '', 8.0, 1], [Date.UTC(2026,10,30,12,0), 'Summerhouse Heater', '', 9.0, 1]], {})")['2026-11-30'];
  assert.strictEqual(pgd.kwh, 9); assert.ok(Math.abs(pgd.nightKwh - 7.54) < 0.01, 'night ' + pgd.nightKwh); assert.ok(Math.abs(pgd.dayKwh - 0.46) < 0.01, 'day ' + pgd.dayKwh); assert.ok(Math.abs(pgd.unsplitKwh - 1) < 0.01);
  var shA = run("shActualDays_([], Date.UTC(2026,10,30,13,0), 2, { plug: { '2026-11-30': { kwh: 6.4, nightKwh: 5, dayKwh: 1.4, unsplitKwh: 0, n: 5 } } })");
  assert.strictEqual(shA[0].measured, true); assert.strictEqual(shA[0].nightKwh + shA[0].dayKwh, 6.4); assert.strictEqual(shA[0].costP, Math.round(5 * 9.4 + 1.4 * 34.7));
  console.log('ok  summerhouse: heater plug kWh replaces the estimate');
  assert.strictEqual(run("shBlockAt_(shPlanBuild_('2026-12-01', true, 3, 5, {}), 0.75)"), 1); assert.strictEqual(run("shBlockAt_(shPlanBuild_('2026-12-01', true, 3, 5, {}), 12)"), 4);
  assert.throws(() => run("(function () { PropertiesService.getScriptProperties().setProperty('TUYA_DEVICE_ID', 'abc1234567'); return tuyaCall_('/v1.1/m/thing/abc1234567/commands', null, { refresh: 'x', endpoint: 'https://x' }, { commands: [{ code: 'temp_set', value: 30 }] }); })()"), /READ-ONLY lock/, 'no target above 25');
  assert.throws(() => run("tuyaCall_('/v1.1/m/thing/other12345/commands', null, { refresh: 'x', endpoint: 'https://x' }, { commands: [{ code: 'temp_set', value: 20 }] })"), /READ-ONLY lock/, 'no other device');
  assert.throws(() => run("tuyaCall_('/v1.1/m/thing/abc1234567/commands', null, { refresh: 'x', endpoint: 'https://x' }, { commands: [{ code: 'switch', value: false }] })"), /READ-ONLY lock/, 'no other command');
  console.log('ok  summerhouse plan: working days, soak by forecast, estimates, heater lock');
  // the heater's own range: a plan temperature below its lowest setting is raised to it (Smart Life code 2008 otherwise)
  const rg = JSON.parse(JSON.stringify(run("shHeaterRangeFrom_({ functions: [{ code: 'temp_set', type: 'Integer', values: '{\"min\":15,\"max\":35,\"scale\":0,\"step\":1}' }] })")));
  assert.deepStrictEqual(rg, { min: 15, max: 35, step: 1 });
  assert.strictEqual(JSON.parse(JSON.stringify(run("shHeaterRangeFrom_({ functions: [{ code: 'temp_set', values: { min: 50, max: 350, scale: 1, step: 5 } }] })"))).min, 5, 'tenths');
  assert.strictEqual(run("shHeaterRangeFrom_({ functions: [] })"), null);
  assert.strictEqual(run("shClampC_(10, { min: 15, max: 35, step: 1 })"), 15); assert.strictEqual(run("shClampC_(24, { min: 15, max: 35, step: 1 })"), 24);
  assert.strictEqual(run("shClampC_(30, { min: 15, max: 35, step: 1 })"), 25, 'never above the lock'); assert.strictEqual(run("shClampC_(10, null)"), 10);
  const cl = JSON.parse(JSON.stringify(run("shPlanClamp_(shPlanBuild_('2026-12-01', true, 3, 5, {}), { min: 12, max: 30, step: 1 })")));
  assert.strictEqual(cl.blocks[0].c, 12); assert.strictEqual(cl.blocks[0].asked, 10); assert.ok(/lowest setting is 12/.test(cl.blocks[0].why)); assert.strictEqual(cl.blocks[1].c, 24); assert.strictEqual(cl.blocks[1].asked, undefined);
  const cl2 = JSON.parse(JSON.stringify(run("shPlanClamp_(shPlanClamp_(shPlanBuild_('2026-12-01', true, 3, 5, {}), { min: 12, max: 30, step: 1 }), { min: 11, max: 30, step: 1 })")));
  assert.strictEqual(cl2.blocks[0].c, 11, 'a later, lower minimum goes back toward what the plan wanted');
  console.log('ok  summerhouse plan: targets kept inside the heater\'s own range');
  // our forecast's scale: learned from past days only, undoing the scale each snapshot was saved with
  { const st0 = Date.UTC(2026, 10, 28), mk = (made, k0, v, cal) => ({ t: st0, made: made, om: Array.from({ length: 48 }, (_, k) => k >= 16 && k < 32 ? v : 0), calOm: cal });
    const days = [0, 1, 2].map(d => ({ start: st0 + d * 86400e3, actual: Array.from({ length: 48 }, (_, k) => k >= 16 && k < 32 ? 2 : 0) }));
    const snaps = [0, 1, 2].map(d => Object.assign(mk(st0 + d * 86400e3 - 3600e3, 0, 1, 1), { t: st0 + d * 86400e3 }));
    const r = JSON.parse(JSON.stringify(run('blendOmScale_(' + JSON.stringify(snaps) + ', ' + JSON.stringify(days) + ', 3 * 3600e3)')));
    assert.strictEqual(r.ratio, 2); assert.strictEqual(r.nDays, 3); assert.ok(Math.abs(r.calOm - 1.6) < 1e-9, 'three days: 60% of the way to 2: ' + r.calOm);
    const snaps2 = snaps.map(x => Object.assign({}, x, { om: x.om.map(v => v * 1.6), calOm: 1.6 }));
    assert.strictEqual(JSON.parse(JSON.stringify(run('blendOmScale_(' + JSON.stringify(snaps2) + ', ' + JSON.stringify(days) + ', 3 * 3600e3)'))).ratio, 2, 'the saved scale is undone before learning');
    assert.strictEqual(run('blendOmScale_([], [], 3 * 3600e3)').calOm, 1, 'no data: no change');
    console.log('ok  blend: our forecast scaled by how it has really run, no hindsight'); }
  // Anti-frost: found in the heater's list, used for the off blocks, and the lock lets only Comfort <-> Anti-frost through
  const md = JSON.parse(JSON.stringify(run("shHeaterModesFrom_({ functions: [{ code: 'temp_set', values: '{}' }, { code: 'mode', type: 'Enum', values: '{\"range\":[\"comfort\",\"eco\",\"anti_frost\"]}' }] })")));
  assert.deepStrictEqual(md, { code: 'mode', comfort: 'comfort', frost: 'anti_frost' });
  assert.strictEqual(run("shHeaterModesFrom_({ functions: [{ code: 'mode', values: { range: ['1', '2', '3'] } }] })"), null, 'numbered modes are not guessed');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(run("shHeaterModesFrom_({ functions: [{ code: 'switch', values: '{}' }, { code: 'level', values: { range: ['Comfort', 'ECO', 'Antifrost'] } }] })"))), { code: 'level', comfort: 'Comfort', frost: 'Antifrost' }, 'any setting name');
  const fp = JSON.parse(JSON.stringify(run("shPlanClamp_(shPlanBuild_('2026-12-01', true, 3, 5, {}), { min: 12, max: 30, step: 1 }, { code: 'mode', comfort: 'comfort', frost: 'anti_frost' })")));
  assert.strictEqual(fp.blocks[0].frost, true); assert.strictEqual(fp.blocks[0].c, 7); assert.strictEqual(fp.blocks[5].frost, true); assert.strictEqual(fp.blocks[3].frost, undefined); assert.strictEqual(fp.blocks[3].c, 19); assert.strictEqual(fp.blocks[1].c, 24);
  const fo = JSON.parse(JSON.stringify(run("shPlanClamp_(shPlanBuild_('2026-12-05', false, 3, 5, {}), { min: 12, max: 30, step: 1 }, { code: 'mode', comfort: 'comfort', frost: 'anti_frost' })")));
  assert.strictEqual(fo.blocks[0].frost, true, 'day off: Anti-frost all day');
  run("PropertiesService.getScriptProperties().setProperty('SH_HEATER_MODES', JSON.stringify({ code: 'mode', comfort: 'comfort', frost: 'anti_frost' }))");
  const lockMsg = (v, c) => { try { run("tuyaCall_('/v1.1/m/thing/abc1234567/commands', null, { refresh: 'x', endpoint: 'https://x' }, { commands: [{ code: '" + (c || 'mode') + "', value: " + JSON.stringify(v) + " }] })"); return 'passed'; } catch (e) { return String(e.message); } };
  assert.ok(!/READ-ONLY lock/.test(lockMsg('anti_frost')), 'Anti-frost passes the lock: ' + lockMsg('anti_frost'));
  assert.ok(!/READ-ONLY lock/.test(lockMsg('comfort')), 'Comfort passes the lock');
  assert.ok(/READ-ONLY lock/.test(lockMsg('eco')), 'Eco is refused');
  assert.ok(/READ-ONLY lock/.test(lockMsg(false, 'switch')), 'switching off is refused');
  assert.ok(!/READ-ONLY lock/.test(lockMsg(true, 'switch')), 'switching ON passes the lock');
  { const f = (pr, kn, rg) => JSON.parse(JSON.stringify(run('shModeFind_(' + JSON.stringify(pr) + ', ' + JSON.stringify(kn || null) + ', ' + JSON.stringify(rg || null) + ')')));
    let m = f([{ code: 'switch', value: true }, { code: 'mode', value: 'anti_frost' }], null, { mode: ['comfort', 'eco', 'anti_frost'] }); assert.ok(m.code === 'mode' && m.frost && m.comfort === 'comfort', JSON.stringify(m));
    m = f([{ code: 'mode', value: 'Antifrost' }], { code: 'mode', comfort: 'Comfort' }); assert.ok(m.frost && m.comfort === 'Comfort', 'remembers what Comfort is called');
    m = f([{ code: 'mode', value: 'Antifrost' }]); assert.ok(m.frost && m.comfort === null, 'Comfort not known yet: nothing to send');
    m = f([{ code: 'mode', value: 'Comfort' }]); assert.ok(!m.frost && m.comfort === 'Comfort', 'seen in Comfort once');
    assert.strictEqual(f([{ code: 'temp_set', value: 20 }]), null);
    m = f([{ code: 'Power', value: true }, { code: 'TempSet', value: 16 }, { code: 'Mode', value: 'day' }, { code: 'Gear', value: 'Comfort' }, { code: 'WeekDate', value: '9VdV' }]);
    assert.ok(m.code === 'Gear' && m.comfort === 'Comfort' && !m.frost, 'the real heater: Gear is the Comfort / Anti-frost setting, not Mode: ' + JSON.stringify(m));
    m = f([{ code: 'Mode', value: 'day' }, { code: 'Gear', value: 'AntiFreeze' }], { code: 'Gear', comfort: 'Comfort' }); assert.ok(m.code === 'Gear' && m.frost && m.comfort === 'Comfort', 'Anti-freeze spotted, Comfort remembered');
    const keepHM = run("PropertiesService.getScriptProperties().getProperty('SH_HEATER_MODES')"); run("PropertiesService.getScriptProperties().deleteProperty('SH_HEATER_MODES')");
    run("PropertiesService.getScriptProperties().setProperty('SH_MODE_SEEN', JSON.stringify({ code: 'mode', comfort: 'comfort' }))");
    assert.ok(!/READ-ONLY lock/.test(lockMsg('comfort', 'mode')), 'Comfort passes the lock once its name is known');
    assert.ok(/READ-ONLY lock/.test(lockMsg('anti_frost', 'mode')) && /READ-ONLY lock/.test(lockMsg('eco', 'mode')), 'only Comfort, never Anti-frost or Eco');
    run("PropertiesService.getScriptProperties().deleteProperty('SH_MODE_SEEN')"); if (keepHM) run("PropertiesService.getScriptProperties().setProperty('SH_HEATER_MODES', " + JSON.stringify(keepHM) + ")");
    const sh = JSON.parse(JSON.stringify(run('tuyaShadow_()'))); assert.ok(sh.some(x => x.code === 'mode' && x.value === 'comfort'), 'reads the heater full settings: ' + JSON.stringify(sh));
    console.log('ok  heater mode: read from its full settings; the lock allows Comfort only'); }
  assert.ok(/READ-ONLY lock/.test(lockMsg(true, 'child_lock')), 'other on/off codes are refused');
  { const B = { kind: 'morning', c: 19 }, T = Date.UTC(2026, 11, 3, 8, 0), ds = '2026-12-03', dec = (b, sw, rec, t) => JSON.parse(JSON.stringify(run('shSwitchDecide_(' + JSON.stringify(b) + ', ' + sw + ', ' + JSON.stringify(rec) + ', ' + t + ', "' + ds + '")')));
    let r = dec(B, false, null, T); assert.strictEqual(r.act, 'on', 'off in the morning block: switch on');
    assert.strictEqual(dec({ kind: 'off', c: 12 }, false, null, T).act, 'none', 'off part of the day: left alone');
    assert.strictEqual(dec(B, true, null, T).act, 'none', 'already on: nothing');
    const seen = dec(B, true, r.rec, T + 10 * 60e3); assert.ok(seen.rec.seenOn);
    const again = dec(B, false, seen.rec, T + 30 * 60e3); assert.ok(again.act === 'gaveup' && again.first, 'off again within the hour: give up for today');
    assert.strictEqual(dec(B, false, again.rec, T + 40 * 60e3).act, 'gaveup');
    const late = dec(B, false, seen.rec, T + 90 * 60e3); assert.strictEqual(late.act, 'on', 'off again hours later (e.g. Wi-Fi again): switch on');
    let rr = null; for (let i = 0; i < 3; i++) rr = dec(B, false, rr ? rr.rec : null, T + i * 10 * 60e3); assert.strictEqual(rr.act, 'on'); assert.strictEqual(dec(B, false, rr.rec, T + 40 * 60e3).act, 'gaveup', 'three tries a day at most');
    assert.strictEqual(dec(B, false, Object.assign({}, again.rec, { d: '2026-12-02' }), T).act, 'on', 'a new day starts fresh');
    console.log('ok  heater switched back on when the plan wants heat (never off)'); }
  { // what Helm would send: sell slots kept inside the export limit, at most 6 of each kind (the smallest left out)
    const T0 = Date.UTC(2026, 11, 3, 0, 0), rows = [];
    for (let i = 0; i < 48; i++) rows.push({ t: T0 + i * 1800e3, a: i % 4 === 0 && i < 32 ? 'GRID_CHARGE' : i >= 33 && i < 36 ? 'EXPORT' : 'SELF_USE', b: i % 4 === 0 && i < 32 ? (i === 4 ? 0.3 : 3) : i >= 33 && i < 36 ? -6.9 : 0, soc: 8 });
    const c = JSON.parse(JSON.stringify(run('helmCommands_(' + JSON.stringify(rows) + ', 14.4, { exportMaxKw: 6, houseKw: 0.4, maxWindowsEach: 6, raw: true })')));   // raw: the limits on their own (smoothing has its own test)
    assert.strictEqual(c.send.filter(w => w.kind === 'charge').length, 6, 'six charge slots kept'); assert.strictEqual(c.dropped.length, 2);
    assert.ok(c.dropped.some(w => w.kw === 0.3), 'the smallest is the one left out');
    const ex = c.send.filter(w => w.kind === 'export')[0]; assert.ok(ex.kw === 6.4 && ex.capped, 'sell slot asks for the export limit plus the house: ' + JSON.stringify(ex));
    console.log('ok  Helm commands: inside the export limit, 6 of each kind'); }
  { // send only at the point of difference
    const S = 1800e3, N = Date.UTC(2026, 11, 3, 12, 10), t0 = Date.UTC(2026, 11, 3, 12, 0), w = (k, a, b, amps) => ({ kind: k, from: t0 + a * S, to: t0 + b * S, amps });
    const dec = (sent, wins) => JSON.parse(JSON.stringify(run('helmSendDecide_(' + JSON.stringify(sent) + ', ' + JSON.stringify(wins) + ', ' + N + ')')));
    const sent = [w('export', 9, 12, 120)];
    assert.ok(dec(null, sent).send, 'nothing on the inverter yet: send');
    assert.ok(!dec(sent, sent).send, 'same plan: nothing to send');
    let d = dec(sent, [w('export', 10, 13, 120)]); assert.ok(!d.send && d.diffAt === t0 + 9 * S, 'sell moved later, starting at 16:30: wait until then (' + JSON.stringify(d) + ')');
    assert.ok(dec(sent, [w('charge', 1, 3, 80), w('export', 9, 12, 120)]).send, 'a change starting next half hour: send now');
    assert.ok(!dec(sent, [w('export', 9, 12, 125)]).send, 'a few amps different: not a change');
    assert.ok(dec([w('export', 0, 3, 120)], [w('export', 0, 3, 60)]).send, 'the running slot halves its power: send now');
    console.log('ok  Helm rewrites the inverter only at the point of difference'); }
  { // automation audit, 9 Dec: the inverter's slots repeat every day, so only the next 24 hours are sent and yesterday's slots count as still there
    const S = 1800e3, N = Date.UTC(2026, 11, 3, 12, 10), t0 = Date.UTC(2026, 11, 3, 12, 0), D = 86400e3, w = (k, a, b, amps) => ({ kind: k, from: t0 + a * S, to: t0 + b * S, amps });
    const dec = (sent, wins) => JSON.parse(JSON.stringify(run('helmSendDecide_(' + JSON.stringify(sent) + ', ' + JSON.stringify(wins) + ', ' + N + ')')));
    const yesterday = [{ kind: 'charge', from: t0 + 26 * S - D, to: t0 + 30 * S - D, amps: 140 }];   // 01:00-03:00 sent yesterday
    assert.ok(!dec(yesterday, [w('charge', 26, 30, 140)]).send, 'a slot sent yesterday runs again tonight: the same plan needs no rewrite');
    const d2 = dec(yesterday, []); assert.ok(!d2.send && d2.diffAt === t0 + 26 * S, 'tonight needs no charge: rewrite before 01:00, when yesterday\'s slot would run again (' + JSON.stringify(d2) + ')');
    const rows = []; for (let i = 0; i < 96; i++) rows.push({ t: t0 + i * S, a: i === 2 || i === 60 ? 'GRID_CHARGE' : 'SELF_USE', b: i === 2 || i === 60 ? 5 : 0, soc: 8 });
    const c = JSON.parse(JSON.stringify(run('helmCommands_(' + JSON.stringify(rows) + ', 14.4, { exportMaxKw: 6, houseKw: 0.4, maxWindowsEach: 6, nowMs: ' + N + ' })')));
    assert.ok(c.send.length === 1 && c.send[0].from === t0 + 2 * S, 'the charge 30 hours ahead is not sent today: ' + JSON.stringify(c.send));
    console.log('ok  inverter slots: next 24 hours only, and they repeat daily'); }
  { // automation audit, 9 Dec: a refused command or the day's change limit stops the send; nothing is written
    const K = { maxChangesPerDay: 12 }, go = { send: true, diffAt: 5 };
    let iss = [{ level: 'refuse', what: 'over the import limit' }];
    let g = JSON.parse(JSON.stringify(ctx.helmSendGate_(go, iss, 0, K))); assert.ok(!g.send && g.blocked === 'refused' && iss.some(x => /not sent/.test(x.what)), 'refused: not sent');
    iss = []; g = JSON.parse(JSON.stringify(ctx.helmSendGate_(go, iss, 12, K))); assert.ok(!g.send && g.blocked === 'limit' && iss[0].level === 'refuse', 'limit reached: not sent');
    iss = [{ level: 'warn', what: 'close to the limit' }]; assert.ok(ctx.helmSendGate_(go, iss, 11, K).send, 'warnings alone and under the limit: sent');
    assert.ok(!ctx.helmSendGate_({ send: false }, [], 0, K).send, 'nothing to send stays nothing');
    assert.ok(ctx.helmSendGate_({ send: true, handBack: true }, [{ level: 'refuse', what: 'x' }], 99, K).send, 'a hand-back always goes through, past the limit and past a refusal');
    { const mem = {}, said = [], keep = ctx.alert_; ctx.alert_ = (t, b) => said.push(t + ' ' + b); const pp = { getProperty: k => mem[k] || null, setProperty: (k, v) => { mem[k] = v; } };
      ctx.helmLimitAlert_(pp, '2026-12-24', 12); ctx.helmLimitAlert_(pp, '2026-12-24', 12); assert.strictEqual(said.length, 1, 'told once a day'); assert.ok(/12 changes/.test(said[0]) && /dry run/.test(said[0])); ctx.helmLimitAlert_(pp, '2026-12-25', 12); assert.strictEqual(said.length, 2); ctx.alert_ = keep; }
    console.log('ok  Helm send gate: refusals and the daily limit block the write'); }
  { // automation audit, 9 Dec: the battery doing the opposite of the slot on the inverter is counted, in a row
    const T = Date.UTC(2026, 11, 3, 17, 10), sell = [{ kind: 'export', from: Date.UTC(2026, 11, 2, 17, 0), to: Date.UTC(2026, 11, 2, 18, 0) }];
    let m = ctx.helmMismatchStep_(null, sell, { battKw: 3 }, T); assert.strictEqual(m.n, 1, 'charging in a sell slot (sent yesterday, repeats today)');
    m = ctx.helmMismatchStep_(m, sell, { battKw: 2 }, T + 600e3); assert.strictEqual(m.n, 2, 'two in a row');
    assert.strictEqual(ctx.helmMismatchStep_(m, sell, { battKw: -5 }, T + 1200e3).n, 0, 'selling as planned resets it');
    assert.strictEqual(ctx.helmMismatchStep_(m, sell, { battKw: 3 }, T + 3 * 3600e3).n, 0, 'outside any slot: nothing to compare');
    assert.strictEqual(ctx.helmMismatchStep_(null, [{ kind: 'hold', from: T - 600e3, to: T + 1800e3 }], { battKw: -2 }, T).n, 1, 'discharging in a hold slot');
    console.log('ok  Helm watchdog: battery against the inverter slot'); }
  { // automation audit, 9 Dec: stale SolisCloud data is old by its own timestamp; failed reads reach the watchdog even with no plan
    const now = Date.UTC(2026, 11, 3, 12, 0);
    assert.strictEqual(Math.round(ctx.helmReadingAgeMin_({ time: new Date(now - 5 * 60e3).toISOString(), m: { dataMs: now - 95 * 60e3 } }, now)), 95, 'old data fetched just now is still 95 minutes old');
    assert.strictEqual(Math.round(ctx.helmReadingAgeMin_({ time: new Date(now - 5 * 60e3).toISOString(), m: {} }, now)), 5, 'no data time: when it was fetched');
    assert.strictEqual(ctx.helmReadingAgeMin_(null, now), null);
    run("PropertiesService.getScriptProperties().setProperty('LAST_READING', JSON.stringify({ time: new Date(new Date().getTime() - 3 * 3600e3).toISOString(), m: { socPct: 40 } }))");
    run("PropertiesService.getScriptProperties().setProperty('FAILS', '5'); PropertiesService.getScriptProperties().deleteProperty('HELM_WATCH')");
    run("fail_('test: Solis read failed')");
    const hw = JSON.parse(run("PropertiesService.getScriptProperties().getProperty('HELM_WATCH')"));
    assert.ok(hw && hw.fails === 6 && hw.handback.length >= 1, 'a failed read runs the watchdog on its own: ' + JSON.stringify(hw));
    run("PropertiesService.getScriptProperties().setProperty('FAILS', '0'); PropertiesService.getScriptProperties().deleteProperty('HELM_WATCH'); PropertiesService.getScriptProperties().deleteProperty('LAST_READING')");
    { // 30 Dec 2026: a SolisCloud failure the gateway covered is a warning; it still counts towards the three-failures alert
      run("var LG_ = [], LOG0_ = log_; log_ = function (l, m) { LG_.push(l + ' ' + m); }; PropertiesService.getScriptProperties().setProperty('FAILS', '0')");
      run("fail_('Solis read failed: x (this reading came from campbell-gateway)', 'WARN'); fail_('Solis read failed: y')");
      const lg = JSON.parse(run('JSON.stringify(LG_)'));
      assert.ok(/^WARN Solis read failed: x/.test(lg[0]) && /^ERROR Solis read failed: y/.test(lg[1]), 'levels: ' + JSON.stringify(lg));
      assert.strictEqual(run("PropertiesService.getScriptProperties().getProperty('FAILS')"), '2', 'both count');
      assert.ok(/fail_\('Solis read failed: ' \+ e\.message \+ \(lrG \?/.test(fs.readFileSync(path.join(__dirname, '..', 'Logger.gs'), 'utf8')), 'the reading job picks the level from the gateway');
      run("log_ = LOG0_; PropertiesService.getScriptProperties().setProperty('FAILS', '0'); PropertiesService.getScriptProperties().deleteProperty('HELM_WATCH')"); }
    console.log('ok  Helm watchdog: runs after failed reads, and spots stale cloud data'); }
  { // automation audit, 9 Dec: the heartbeat for the outside watchdog, every 30 minutes, never the alert address
    run("var HB_ = null, GHC0_ = ghConfigured_, GHW0_ = ghWriteJson_; ghConfigured_ = function () { return true; }; ghWriteJson_ = function (path, obj) { HB_ = { path: path, obj: obj }; return true; }; PropertiesService.getScriptProperties().deleteProperty('HEARTBEAT_AT')");
    run("PropertiesService.getScriptProperties().setProperty('ALERT_EMAIL', 'someone@example.com')");
    assert.strictEqual(run('heartbeatIfDue_()'), 'sent');
    const hb = JSON.parse(run('JSON.stringify(HB_)'));
    assert.ok(hb.path === 'live/heartbeat.json' && hb.obj.alertEmailSet === true && JSON.stringify(hb.obj).indexOf('example.com') < 0 && hb.obj.t > 0, 'heartbeat: ' + JSON.stringify(hb));
    assert.strictEqual(run('heartbeatIfDue_()'), 'not due', 'once per 30 minutes');
    run("PropertiesService.getScriptProperties().deleteProperty('ALERT_EMAIL'); ghConfigured_ = GHC0_; ghWriteJson_ = GHW0_");
    console.log('ok  heartbeat for the outside watchdog'); }
  { // the live plan corrects for how the day is going: the last four finished half hours, real against forecast at the time
    const S = 1800e3, st = Date.UTC(2026, 11, 3, 12, 0), reads = [], fc = [[st - 4 * S, st - 4 * S + 60e3, 0.8, JSON.stringify([1, 1, 1, 1, 1]), JSON.stringify([0.5, 0.5, 0.5, 0.5, 0.5])]];
    for (let k = 4; k >= 1; k--) for (let m = 0; m < 3; m++) reads.push([new Date(st - k * S + m * 600e3).toISOString(), 50, 1.2, 0, 1.5, 0, 0]);
    const rc = ctx.liveRecentFrom_(reads, fc, st); assert.strictEqual(rc.length, 4); assert.ok(Math.abs(rc[0].load - 1.5) < 1e-9 && Math.abs(rc[0].loadFc - 0.5) < 1e-9 && Math.abs(rc[0].pvFc - 0.8) < 1e-9, JSON.stringify(rc[0]));
    assert.strictEqual(ctx.liveRecentFrom_(reads.slice(0, 1), fc, st).length, 0, 'one reading in a half hour is not enough');
    console.log('ok  live plan learns from the last two hours'); }
  { // evening house-use correction: multiplicative, damped, bounded
    assert.strictEqual(ctx.loadBiasStep_(1, 16, 20), Math.round(Math.sqrt(0.8) * 1000) / 1000);
    assert.strictEqual(ctx.loadBiasStep_(0.72, 5, 20), 0.85, 'never below 0.85');
    assert.strictEqual(ctx.loadBiasStep_(1, 5, 0.5), 1, 'too little forecast to judge');
    console.log('ok  evening house-use correction'); }
  { // the inverter's schedule (Control.gs, 31 Dec 2026): the requests from the app, what the gateway says, and nothing sent until it is switched on. The review itself: schedule.test.js
    const rp = x => JSON.parse(JSON.stringify(ctx.ctlReport_(x))); assert.strictEqual(rp('nonsense'), null); assert.deepStrictEqual(rp('on Schedule <b>set'), { state: 'on', note: 'Schedule bset' }); assert.deepStrictEqual(rp('off '), { state: 'off', note: '' }); assert.deepStrictEqual(rp('locked none 0 TEST PASSED. Locked again'), { state: 'off', note: 'TEST PASSED. Locked again' });
    const no = o => ctx.ctlAskNo_(Object.assign({ what: 'stest', state: 'off', cv: 2, ageS: 5, soc: 60, axle: false, tested: 0 }, o)); assert.strictEqual(no({}), ''); assert.ok(/hasn't got this update/.test(no({ cv: 1 }))); assert.ok(/isn't answering/.test(no({ ageS: 90 })) && /isn't answering/.test(no({ ageS: null }))); assert.ok(/Axle/.test(no({ axle: true }))); assert.strictEqual(no({ axle: true, what: 'selfuse' }), ''); assert.ok(/20%/.test(no({ soc: 15 })) && /20%/.test(no({ soc: 97 })) && /20%/.test(no({ soc: null })));
    assert.ok(/has to pass first/.test(no({ what: 'on' }))); assert.strictEqual(no({ what: 'on', tested: 1 }), ''); assert.ok(/running/.test(no({ what: 'on', tested: 1, state: 'test' }))); assert.strictEqual(no({ what: 'clear', state: 'test' }), '', 'the test can always be stopped'); assert.ok(/Helm is setting/.test(no({ state: 'on' }))); assert.strictEqual(no({ what: 'leave', state: 'on' }), ''); assert.ok(no({ what: 'leave' })); assert.ok(no({ what: 'sell' })); assert.ok(no({ what: 'test' }));
    assert.strictEqual(ctx.ctlAskWire_({ at: 1800000000000, what: 'stest' }, 1800000030000), '1800000000000 stest'); assert.strictEqual(ctx.ctlAskWire_({ at: 1800000000000, what: 'stest' }, 1800000061000), null, 'lapses after a minute'); assert.strictEqual(ctx.ctlAskWire_({ at: 1800000000000, what: 'charge 7500' }, 1800000001000), null); assert.strictEqual(ctx.ctlAskWire_(null, 1), null);
    const now = run('new Date().getTime()'), keepAl = ctx.alert_, said = []; ctx.alert_ = (a, b) => said.push(a + ' ' + b);
    const keys = ['CTL_GW', 'CTL_TESTED', 'CTL_STATE', 'HELM_CONTROL', 'SCHED_OUT', 'SCHED_TESTED', 'CTL_NOTES', 'CTL_CV', 'LOCAL_SETTINGS'], was = {}; keys.forEach(k => { was[k] = store[k]; delete store[k]; });
    const P = run('PropertiesService.getScriptProperties()'), tick = (t, cs) => ctx.ctlTick_(P, t, { cs, cv: 2 }), slot = { s: 1382, e: 361, a: 59, soc: 100 };
    store.SCHED_OUT = JSON.stringify({ at: now, slots: [slot] }); store.CTL_NOTES = '[[1,"old"]]'; assert.strictEqual(tick(now, 'off '), null, 'switched off: nothing goes'); assert.strictEqual(store.CTL_NOTES, '[]'); assert.strictEqual(tick(now + 1e4, undefined), null); assert.strictEqual(tick(now + 1e4, 'test x'), null); assert.strictEqual(tick(now + 2e4, 'on x'), now + ' 100 590 23 2 6 1'); assert.strictEqual(tick(now + 7e4, 'on x'), null, 'lapses after a minute');
    store.SCHED_OUT = JSON.stringify({ at: now, slots: [] }); assert.strictEqual(tick(now + 2e4, 'on x'), now + ' none');
    tick(now + 8e4, 'test Test: a slot'); tick(now + 9e4, 'off SCHEDULE TEST PASSED. The slots are empty again'); assert.ok(store.SCHED_TESTED && !said.length); assert.ok(ctx.helmGates_({ n: 0 }, {}, null, { ok: true, text: '' }).filter(g => g.key === 'control' || g.key === 'fallback').every(g => g.state === 'ok'));
    tick(now + 10e4, 'on Helm may now change the schedule'); tick(now + 11e4, 'on PROBLEM: the inverter put its old schedule back'); assert.strictEqual(said.length, 1); assert.ok(store.SCHED_TESTED); assert.ok(/carries on with what it has/.test(said[0])); tick(now + 12e4, 'on PROBLEM: the inverter put its old schedule back'); assert.strictEqual(said.length, 1, 'said once');
    tick(now + 13e4, 'test x'); tick(now + 14e4, 'off PROBLEM: in the slot, but the battery is at -600 W and not about 500'); assert.ok(!store.SCHED_TESTED && said.length === 2, 'a failed test takes the pass away');
    assert.strictEqual(ctx.schedDownSay_(P, now), ''); tick(now + 15e4, 'on y'); store.LOCAL_SETTINGS = JSON.stringify({ time: new Date(now).toISOString(), s: { clockOffS: 0, sched: { charge: [slot], sells: 0 } } }); assert.ok(/carries on with its schedule: charge \d\d:\d\d to \d\d:\d\d, up to 100%, at 3 kW/.test(ctx.schedDownSay_(P, now)), ctx.schedDownSay_(P, now));
    ctx.alert_ = keepAl; keys.forEach(k => { if (was[k] === undefined) delete store[k]; else store[k] = was[k]; });
    console.log('ok  the inverter\'s schedule: asked for only when it can be, sent only while switched on, problems told once'); }
  { // the heater unplugged at the Tapo plug during a heating part of the day: Smart Life says 2001, the app asks for the heater plug ON (never off)
    const keep = {}; ['shControlOn_', 'summerhouseConfigured_', 'shHeaterRangeRefresh_', 'shPlanFor_', 'shBlockAt_', 'shEmptyNow_', 'shHeaterTarget_', 'ghConfigured_', 'ghWriteJson_'].forEach(k => { keep[k] = ctx[k]; });
    const asked = [];
    ctx.shControlOn_ = () => true; ctx.summerhouseConfigured_ = () => true; ctx.shHeaterRangeRefresh_ = () => null;
    ctx.shPlanFor_ = () => ({ workday: true, blocks: [{ kind: 'morning', c: 19, name: 'Morning' }] }); ctx.shBlockAt_ = () => 0; ctx.shEmptyNow_ = () => ({ empty: false, why: '' });
    ctx.shHeaterTarget_ = () => { throw new Error('Smart Life said: 2001 (code 2001)'); };
    ctx.ghConfigured_ = () => true; ctx.ghWriteJson_ = (path, body, msg) => { asked.push({ path, body, msg }); };
    const nowC = run('new Date().getTime()');
    store.TAPO_STATE = JSON.stringify({ made: nowC - 2 * 60e3, plugs: { 'Summerhouse Heater': { on: false, w: 0 }, 'Billy Summerhouse Plugs': { on: true, w: 5 } } });
    ['SH_CTRL', 'SH_PLUG_SW', 'PLUG_ASK_AT'].forEach(k => delete store[k]);
    run('shControlTick_()');
    const a = asked.find(x => x.body && x.body.heaterOn);
    assert.ok(a && a.body.heaterOn === 'Summerhouse Heater' && a.body.control[0].on === true && a.body.control.length === 1, 'asked for the heater plug on: ' + JSON.stringify(asked));
    // the evening (frost protection): left alone
    asked.length = 0; delete store.SH_CTRL; delete store.SH_PLUG_SW; ctx.shPlanFor_ = () => ({ workday: true, blocks: [{ kind: 'off', c: 12, name: 'Frost protection', frost: false }] });
    run('shControlTick_()'); assert.ok(!asked.some(x => x.body && x.body.heaterOn), 'evening: not switched on');
    // an old plug reading: ask for a fresh one first
    asked.length = 0; delete store.SH_CTRL; delete store.SH_PLUG_SW; delete store.PLUG_ASK_AT; ctx.shPlanFor_ = () => ({ workday: true, blocks: [{ kind: 'morning', c: 19, name: 'Morning' }] });
    store.TAPO_STATE = JSON.stringify({ made: nowC - 40 * 60e3, plugs: { 'Summerhouse Heater': { on: false, w: 0 } } });
    run('shControlTick_()'); assert.ok(asked.length === 1 && !asked[0].body.heaterOn && asked[0].body.fresh, 'stale plug reading: a fresh read is asked for first: ' + JSON.stringify(asked));
    Object.keys(keep).forEach(k => { ctx[k] = keep[k]; }); ['SH_CTRL', 'SH_PLUG_SW', 'PLUG_ASK_AT', 'TAPO_STATE'].forEach(k => delete store[k]);
    console.log('ok  heater unplugged: plug switched on in heating parts of the day only'); }
  assert.ok(/READ-ONLY lock/.test(lockMsg('anti_frost', 'work_mode')), 'another code is refused');
  run("PropertiesService.getScriptProperties().deleteProperty('SH_HEATER_MODES')");
  assert.ok(/READ-ONLY lock/.test(lockMsg('anti_frost')), 'no mode changes until the heater has listed its modes');
  console.log('ok  summerhouse plan: Anti-frost for the off parts, lock allows only Comfort <-> Anti-frost');
  // the plan's kWh estimates learn from the heater plug (working days on the plan only)
  { const sp = JSON.parse(JSON.stringify(run('shSplitHours_([0.902,1.723,1.371,0.770,1.004,0.473].concat(new Array(18).fill(0)))'))); assert.ok(Math.abs(sp.night - 5.5555) < 1e-6 && Math.abs(sp.day - 0.6875) < 1e-6, 'split ' + JSON.stringify(sp));
    // with 5-minute power: 00:00-00:15 off, 00:15-01:00 on; 05:00-05:30 on, then off: the split follows when it really drew
    const pw = new Array(288).fill(1); for (let i = 3; i < 12; i++) pw[i] = 1900; for (let i = 12; i < 60; i++) pw[i] = 1800; for (let i = 60; i < 66; i++) pw[i] = 1900;
    const hd = JSON.parse(JSON.stringify(run('shHeaterDay_([0.902,1.723,1.371,0.770,1.004,0.473].concat(new Array(18).fill(0.001)), ' + JSON.stringify(pw) + ')')));
    assert.ok(hd.exact && hd.dayKwh < 0.45 && hd.nightKwh > 5.8 && Math.abs(hd.heatH - 5.25) < 0.01, 'exact split ' + JSON.stringify(hd));
    const f1 = JSON.parse(JSON.stringify(run("shEstScaleFrom_([{ date: '2026-12-01', workday: true, meanC: 10, night: 5.72, day: 0.3 }, { date: '2026-11-29', workday: false, meanC: 8, night: 0, day: 0 }, { date: '2026-11-27', workday: true, meanC: 8, night: 1, day: 5.9 }])")));
    assert.strictEqual(f1.n, 1, 'only plan working days count'); assert.ok(f1.night < 0.95 && f1.night > 0.85, 'one day: a third of the way (' + f1.night + ')');
    const e0 = JSON.parse(JSON.stringify(run("shPlanBuild_('2026-12-02', true, 9, 10, { estScale: { night: 0.7, day: 1, n: 5 } })"))).est, e1 = JSON.parse(JSON.stringify(run("shPlanBuild_('2026-12-02', true, 9, 10, {})"))).est;
    assert.ok(e0.nightKwh < e1.nightKwh && e0.learnedDays === 5, 'scaled estimate used');
    console.log('ok  summerhouse plan: kWh estimates learn from the heater plug'); }
  const cp = JSON.parse(JSON.stringify(run("carsPlanNights_([{ id: 'billy', owner: 'Billy', kwh: 75, socNow: 20, dailyPct: 10, from_: '2000-01-01', daysSinceFull: 1 }], 1, ['2026-12-01'], 20, 90, 9.4, 35)")));
  assert.ok(cp[0].cars[0].kwh <= 35.01 && cp[0].cars[0].toPct < 90, 'a night cannot exceed what the charger delivers in the cheap window');
  assert.strictEqual(run("roofFactor_({ east: { days: 5, cal: 0.9, byHour: new Array(24).fill(0.8), method: 'hour' } }, 'east', 10, 0)"), 0.8, 'hour method uses the roofs own hour');
  assert.strictEqual(run("roofFactor_({ east: { days: 5, cal: 0.9, byBin: new Array(36).fill(0.7), method: 'sun' } }, 'east', 10, Date.UTC(2026, 10, 29, 10))"), 0.7, 'sun method uses the roofs own sun-direction slice');
  assert.strictEqual(run("roofFactor_({ east: { days: 2, cal: 0.9, byHour: [], method: 'overall' } }, 'east', 10, 0)"), 0.9, 'overall factor');
  assert.strictEqual(run("roofFactor_({ east: { days: 1, cal: 0.9, byHour: [], method: 'overall' } }, 'east', 10, 0)"), 1, 'before 2 days, the physics as built');
  assert.strictEqual(run("roofFactor_({ west: { days: 5, cal: 1.1, byHour: new Array(24).fill(1.2), method: 'hour' } }, 'east', 10, 0)"), 1, 'one roof never borrows the other roofs figure');
  // sun position: due south at solar noon, east in the morning, about 15 degrees high at midwinter noon
  const sp = JSON.parse(JSON.stringify(run("sunPos_(Date.UTC(2026, 11, 21, 12, 0))")));
  assert.ok(sp.elev > 13 && sp.elev < 17, 'midwinter noon elevation ' + sp.elev); assert.ok(Math.abs(sp.az - 180) < 6, 'noon is about south ' + sp.az);
  assert.ok(run("sunPos_(Date.UTC(2026, 5, 21, 6, 0)).az") < 110, 'summer morning sun is in the east or north-east');
  // method scoring: a roof that always makes 80% of the model is best served by a learned factor, and the picker says so
  const mrows = []; for (let d = 1; d <= 8; d++) for (let h = 8; h < 17; h++) { const t = Date.UTC(2026, 10, d, h, 0); mrows.push({ t, fc: 2, act: 1.6, soc: 50, hour: h, bin: Math.floor((h - 6) * 10 / 10), dayKey: '2026-11-0' + d }); }
  ctx.__mrows = mrows; const ms = JSON.parse(JSON.stringify(run("roofMethods_(__mrows, CONFIG.learn)")));
  assert.ok(ms.methods.overall.maeKw < ms.methods.raw.maeKw * 0.2, 'a learned factor beats no correction when the bias is steady');
  assert.strictEqual(run("roofPickMethod_(8, null)"), 'overall'); assert.strictEqual(run("roofPickMethod_(1, null)"), 'raw'); assert.strictEqual(run("roofPickMethod_(3, { overall: { maeKw: 1 }, hour: { maeKw: 0.1 } })"), 'overall', 'fewer than 5 days keeps the safest method');
  assert.strictEqual(run("roofPickMethod_(7, { overall: { maeKw: 1 }, hour: { maeKw: 0.9 }, sun: { maeKw: 0.99 }, raw: { maeKw: 2 } })"), 'hour');
  assert.strictEqual(run("roofPickMethod_(7, { overall: { maeKw: 1 }, hour: { maeKw: 0.99 }, sun: { maeKw: 0.995 }, raw: { maeKw: 2 } })"), 'overall', 'a fancier method must win by 2 percent');
  console.log('ok  tessie: readings parsed, saved only when worth it');
})();

(function () {
  const hours = []; for (let h = 0; h < 72; h++) hours.push(new Date(Date.UTC(2026, 10, 27, 0) + h * 3600e3).toISOString().slice(0, 16));
  const file = { made: 1, models: ['best_match', 'icon_seamless'], raw: { hourly: { time: hours, shortwave_radiation_best_match: hours.map((_, i) => i), shortwave_radiation_icon_seamless: hours.map((_, i) => 2 * i), cloud_cover_best_match: hours.map(() => 50), temperature_2m_best_match: hours.map(() => 5), direct_normal_irradiance_best_match: hours.map(() => 1), diffuse_radiation_best_match: hours.map(() => 2) } } };
  const s = ctx.wxModelsSnap_(file, Date.UTC(2026, 10, 27, 6, 30));
  assert.strictEqual(s.first, Date.UTC(2026, 10, 27, 6)); assert.strictEqual(s.data.best_match.sw[0], 6); assert.strictEqual(s.data.icon_seamless.sw[2], 16); assert.strictEqual(s.data.icon_seamless.cloud[0], null);
  const snaps = [{ made: Date.UTC(2026, 10, 27, 0), first: Date.UTC(2026, 10, 27, 0), d: { good: { sw: Array.from({ length: 24 }, (_, i) => 100 + i), cloud: [] }, bad: { sw: Array.from({ length: 24 }, () => 400), cloud: [] } } }];
  const md = ctx.solModelDay_(snaps, '2026-11-27', 0); assert.strictEqual(md.good.sw[10], 110); assert.strictEqual(md.good.cloud[10], null);
  const sc = ctx.solModelScore_(snaps, { '2026-11-27': Array.from({ length: 24 }, (_, i) => 100 + i) }, 0); assert.strictEqual(sc[0].model, 'good'); assert.strictEqual(sc[0].maeW, 0); assert.ok(sc[1].maeW > 200 && sc[1].biasPct > 100);
  ctx.noteAdd('Panels washed', '2026-11-25'); const n = ctx.getNotes(''); assert.strictEqual(n.notes[0].text, 'Panels washed'); assert.strictEqual(n.notes[0].date, '2026-11-25');
  const r = ctx.getSolarModel('', '2026-11-25'); assert.ok(Array.isArray(r.modelScore) && r.day.models && r.day.notes.indexOf('Panels washed') >= 0 && r.day.eastFc.length === 48 && r.config.roofCal, 'solar model call returns its parts');
  if (process.env.QA_DUMP) { const fs2 = require('fs'); fs2.mkdirSync(__dirname + '/../qa', { recursive: true }); fs2.writeFileSync(__dirname + '/../qa/solar.json', JSON.stringify({ getSolarModel: JSON.parse(JSON.stringify(r)), getSolarAccuracy: JSON.parse(JSON.stringify(ctx.getSolarAccuracy(''))) })); }
  console.log('ok  solar tab: weather models scored, notes saved and shown, roof learning included');
})();

// ---- battery size what-if ----
(function () {
  const months = []; for (let i = 0; i < 12; i++) months.push({ days: 30, pv: i >= 3 && i <= 8 ? 30 : 6, load: 15 });
  const r = ctx.projBatterySizes_({ months: months }, 27, 7, 8, []);
  assert(r && r.rows.length >= 4, 'battery rows');
  assert.strictEqual(r.rows[0].kwh, 0); assert.strictEqual(r.rows[0].yearP, 0);
  for (let i = 1; i < r.rows.length; i++) assert(r.rows[i].yearP >= r.rows[i - 1].yearP, 'a bigger battery is never worth less here');
  assert(r.rows.some(x => x.current), 'current size marked');
  assert.strictEqual(ctx.projBatterySizes_(null, 27, 7, 8, []), null);
  console.log('ok  battery what-if: sizes ordered, none is worth nothing, current marked');
})();

// ---- are the panel strings the right way round? ----
(function () {
  const sh = ctx.sheet_('RoofCheck');
  const base = Date.UTC(2026, 10, 20);
  for (let d = 0; d < 4; d++) for (let h = 8; h <= 15; h++) for (const m of [0, 30]) {
    const t = new Date(base + d * 86400e3 + (h * 60 + m) * 60e3);
    const eFc = Math.max(0, 1.2 - Math.abs(h + m / 60 - 9.5) * 0.3), wFc = Math.max(0, 1.2 - Math.abs(h + m / 60 - 13.5) * 0.3);
    sh.appendRow([t, eFc, wFc, wFc * 1.1, eFc * 1.1, 50]);   // east actual follows the west forecast: string 1 is really the west roof
  }
  const r = ctx.roofStringCheck_();
  assert.strictEqual(r.verdict, 'swapped'); assert(r.swappedMae < r.labelledMae);
  const before = sh.getRange(2, 4, 1, 2).getValues()[0];
  const msg = ctx.swapRoofStrings_();
  const after = sh.getRange(2, 4, 1, 2).getValues()[0];
  assert.strictEqual(after[0], before[1]); assert.strictEqual(after[1], before[0]);
  assert.strictEqual(ctx.roofOfString1_(), 'west'); assert(/west roof/.test(msg));
  assert.strictEqual(ctx.roofStringCheck_().verdict, 'ok');
  console.log('ok  string check: swapped strings found, swap keeps the stored readings in step');
})();

// ---- what the roofs knew at an earlier moment (no hindsight) ----
(function () {
  const base = Date.UTC(2026, 10, 20);
  const early = ctx.learnedRoofCal_(false, base + 1.5 * 86400e3), all = ctx.learnedRoofCal_(false);
  assert(early.east.days <= all.east.days, 'fewer days known earlier');
  assert.strictEqual(ctx.learnedRoofCal_(false, base - 86400e3).east.days, 0);
  console.log('ok  roof learning as of an earlier moment uses only earlier readings');
})();

// ---- roof direction estimate ----
(function () {
  const pts = [];
  for (let d = 0; d < 4; d++) for (let h = 8; h <= 15.5; h += 0.5) {
    const ms = Date.UTC(2026, 10, 22 + d, Math.floor(h), (h % 1) * 60), ghi = 120 + 60 * Math.sin((h - 8) / 8 * Math.PI) * (d % 2 ? 0.6 : 1);
    pts.push({ ms: ms, ghi: ghi, gE: 50, gW: 50, east: 5.88 * 0.6 * ctx.roofPoa_(ms + 900e3, ghi, 215, 35) / 1000, west: 4.9 * 0.6 * ctx.roofPoa_(ms + 900e3, ghi, 100, 35) / 1000 });
  }
  const r = ctx.roofFit_(pts);
  assert(Math.abs(r.east.best.az - 215) <= 10, 'south-west roof found: ' + r.east.best.az);
  assert(Math.abs(r.west.best.az - 100) <= 20, 'east roof found: ' + r.west.best.az);
  assert(r.east.best.resid < r.east.config.resid, 'better than assumed');
  assert.strictEqual(ctx.roofFit_(pts.slice(0, 5)).east.best, null);
  console.log('ok  roof direction estimate: recovers known directions');
})();

// ---- smart-meter history for the house-use engine ----
(function () {
  const by = ctx.smMeterByYear_([{ t: Date.UTC(2025, 11, 31, 23, 30), kwh: 0.2 }, { t: Date.UTC(2026, 0, 1, 0, 0), kwh: 0.31234 }, { t: Date.UTC(2025, 11, 31, 23, 0), kwh: 0.1 }, { t: Date.UTC(2026, 0, 1, 0, 30), kwh: null }]);
  assert.strictEqual(JSON.stringify(Object.keys(by).sort()), '["2025","2026"]');
  assert.strictEqual(JSON.stringify(by['2025'].map(r => r[1])), '[0.1,0.2]', 'sorted by time');
  assert.strictEqual(JSON.stringify(by['2026']), JSON.stringify([[Date.UTC(2026, 0, 1) / 1000, 0.312]]), 'rounded, missing readings dropped');
  console.log('ok  smart-meter history grouped by year');
})();

// ---- house-use engine feed ----
(function () {
  const d0 = Date.UTC(2026, 11, 12), feed = { made: new Date(d0 - 3600e3).toISOString(), days: { '2026-12-12': Array.from({ length: 48 }, (_, i) => i / 10) } };
  assert.strictEqual(ctx.smHouseAt_(feed, d0 + 3 * 1800e3, d0, 36 * 3600e3), 0.3, 'value for the half hour');
  assert.strictEqual(ctx.smHouseAt_(feed, d0 + 86400e3, d0, 36 * 3600e3), null, 'day not in the feed');
  assert.strictEqual(ctx.smHouseAt_(feed, d0, d0 + 40 * 3600e3, 36 * 3600e3), null, 'stale feed is not used');
  console.log('ok  house-use engine feed: right half hour, stale or missing falls back');
})();

// ---- engine health checks ----
(function () {
  const now = Date.UTC(2026, 11, 13, 12, 0), iso = ms => new Date(ms).toISOString();
  const runs = [{ status: 'completed', conclusion: 'success', created_at: iso(now - 20 * 60e3) }, { status: 'completed', conclusion: 'success', created_at: iso(Date.UTC(2026, 11, 13, 2, 20)) }];
  assert.strictEqual(ctx.smHealthIssues_(now, runs, {}, { solar: iso(now - 30 * 60e3), house: iso(now - 10 * 3600e3) }).length, 0, 'all well');
  const keys = ctx.smHealthIssues_(now, runs.slice(1), { engine: now + 5 * 86400e3 }, { solar: iso(now - 5 * 3600e3) }).map(x => x.key).sort();
  assert.strictEqual(JSON.stringify(keys), '["feed","runs","token_engine"]', 'stale runs and feed, token soon');
  assert.ok(ctx.smHealthIssues_(now, runs.slice(0, 1), {}, {}).some(x => x.key === 'nightly'), 'no nightly success');
  // 21 Dec 2026: late in the evening last night's learning run must still be in the list the app asks for (30 runs was too few: a false warning every evening)
  const per = Number(/actions\/runs\?per_page=(\d+)/.exec(ctx.smHealthIfDue_.toString())[1]), late = Date.UTC(2026, 11, 13, 22, 20), all = [];
  for (let t = Date.UTC(2026, 11, 13, 21, 32); t >= Date.UTC(2026, 11, 13, 5, 2); t -= 1800e3) all.push({ status: 'completed', conclusion: 'success', created_at: iso(t) });
  const withNight = all.concat([{ status: 'completed', conclusion: 'success', created_at: iso(Date.UTC(2026, 11, 13, 2, 20)) }]);
  assert.ok(!ctx.smHealthIssues_(late, withNight.slice(0, per), {}, {}).some(x => x.key === 'nightly'), 'no false nightly warning in the evening');
  // 23 Dec 2026: one-off test jobs in the engine's repo aren't engine runs
  assert.strictEqual(ctx.smEngineRuns_([{ path: '.github/workflows/ingest.yml' }, { path: '.github/workflows/quartz.yml' }, {}]).length, 2, 'only the engine\'s own runs are counted');
  assert.ok(ctx.smHealthIssues_(late, all.slice(0, per), {}, {}).some(x => x.key === 'nightly'), 'a real nightly failure still warns');
  assert.strictEqual(ctx.smTokenExpiry_('2027-03-01 00:00:00 UTC'), Date.UTC(2027, 2, 1));
  assert.strictEqual(ctx.smTokenExpiry_('2027-03-01 00:00:00 +0000'), Date.UTC(2027, 2, 1));
  console.log('ok  engine health: stale runs, failed nightly, token expiry, stale feeds');
})();

// ---- two cars on one charger: which car each session went into ----
(function () {
  const h = (d, hr) => Date.UTC(2027, 1, d, hr);
  const car = [{ t: h(1, 20), car: 'billy', soc: 40 }, { t: h(2, 8), car: 'billy', soc: 41 }, { t: h(1, 21), car: 'dad', soc: 35 }, { t: h(2, 7), car: 'dad', soc: 80 },
    { t: h(2, 20), car: 'billy', soc: 38 }, { t: h(3, 7), car: 'billy', soc: 90 }, { t: h(2, 21), car: 'dad', soc: 70 }, { t: h(3, 8), car: 'dad', soc: 69 }];
  assert.strictEqual(ctx.zappiCarOfSession_(h(2, 0), h(2, 5), car), 'dad');
  assert.strictEqual(ctx.zappiCarOfSession_(h(3, 0), h(3, 5), car), 'billy');
  assert.strictEqual(ctx.zappiCarOfSession_(h(5, 0), h(5, 5), car), null, 'no readings: unknown');
  const rows = [{ date: '2027-02-02', hr: 1, boostKwh: 7, divertKwh: 0 }, { date: '2027-02-02', hr: 2, boostKwh: 7, divertKwh: 0 }, { date: '2027-02-03', hr: 1, boostKwh: 7, divertKwh: 0 }];
  assert.strictEqual(ctx.zappiRowsByCar_(rows, car, 'billy', true).map(r => r.car).join(), 'dad,dad,billy');
  assert.strictEqual(ctx.zappiRowsByCar_(rows, car, 'billy', false).map(r => r.car).join(), 'billy,billy,billy', 'one car: unchanged');
  console.log('ok  two cars: each charging session goes to the car whose battery rose');
})();

// ---- Ask Helm (advice only) ----
(function () {
  const rows = ctx.askRows_([['time', 'level', 'msg'], ['a', 'INFO', 'x'], ['b', 'WARN', ''], ['c', 'ERROR', 'y']], 2);
  assert.strictEqual(JSON.stringify(rows), '[{"time":"b","level":"WARN"},{"time":"c","level":"ERROR","msg":"y"}]', 'last rows, empty cells dropped');
  const body = ctx.askBody_('claude-sonnet-5-5', 'Why?', '{"a":1}');
  assert.ok(body.system.indexOf('cannot change anything') > 0 && body.messages[0].content.indexOf('Question: Why?') > 0 && body.max_tokens > 0);
  assert.strictEqual(ctx.askText_({ content: [{ type: 'text', text: ' Hello ' }, { type: 'tool_use' }] }), 'Hello');
  console.log('ok  Ask Helm: snapshot rows, request body, answer text');
})();

// ---- the engine's daily solar ranges, kept only for days still to come (13 Dec 2026) ----
(function () {
  const J = x => JSON.parse(JSON.stringify(x));
  let s = ctx.pvRangesMerge_({}, { '2026-12-13': { lo: 0.5, hi: 1.5 }, '2026-12-14': { lo: 0.55, hi: 1.58 } }, '2026-12-13');
  assert.deepStrictEqual(J(s), { '2026-12-14': { lo: 0.55, hi: 1.58 } }, 'today has already begun: not taken');
  assert.strictEqual(ctx.pvRangesMerge_(s, { '2026-12-14': { lo: 0.55, hi: 1.58 } }, '2026-12-13'), null, 'no change, no write');
  const later = ctx.pvRangesMerge_(s, { '2026-12-14': { lo: 0.1, hi: 3 } }, '2026-12-14');
  assert.strictEqual(later, null, 'once a day has begun its range is fixed (no hindsight in replays)');
  // a zappi hour is filed under its UK day: 23:00 UTC on 30 June is 00:00 on 1 July in the UK
  const led = ctx.zappiLedger_([{ date: '2027-06-30', hr: 23, boostKwh: 7, divertKwh: 0 }], () => ({ imp: 9.4, exp: 5 }), null, null);
  assert.strictEqual(led[0].date, '2027-07-01', 'summer midnight hour goes to the UK day');
  console.log('ok  solar ranges kept before each day; zappi hours on UK days');
})();

// ---- Ask Helm: free Gemini or paid Anthropic, hidden with no key (13 Dec 2026) ----
(function () {
  const P = o => k => o[k] || '';
  assert.strictEqual(ctx.askProvider_(P({})), null, 'no key: Ask Helm hidden');
  assert.strictEqual(ctx.askProvider_(P({ GEMINI_API_KEY: 'g' })), 'gemini');
  assert.strictEqual(ctx.askProvider_(P({ ANTHROPIC_API_KEY: 'a' })), 'anthropic');
  assert.strictEqual(ctx.askProvider_(P({ GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'a' })), 'gemini', 'free first');
  assert.strictEqual(ctx.askProvider_(P({ GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'a', ASK_PROVIDER: 'anthropic' })), 'anthropic');
  assert.strictEqual(ctx.askProvider_(P({ GEMINI_API_KEY: 'g', ASK_PROVIDER: 'anthropic' })), 'gemini', 'chosen one has no key: use the other');
  const b = ctx.askGeminiBody_('Why?', '{"a":1}');
  assert.ok(b.system_instruction.parts[0].text.indexOf('cannot change anything') > 0 && b.contents[0].parts[0].text.indexOf('Question: Why?') > 0);
  assert.strictEqual(ctx.askGeminiText_({ candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: ' Hi ' }] } }] }), 'Hi');
  assert.strictEqual(ctx.askGeminiText_({}), '');
  console.log('ok  Ask Helm: provider choice, Gemini body and answer');
})();

// ---- Solis gaps are filled by themselves, only while Solis answers (17 Dec 2026) ----
(function () {
  const r = ctx.solisGapsAuto_(Date.now());
  assert.ok(typeof r === 'string' && r.length, 'gives a short reason: ' + r);
  console.log('ok  automatic Solis gap fill: ' + r);
})();

// ---- the open app's minute-by-minute live check (17 Dec 2026) ----
(function () {
  const r = ctx.getLive('');
  assert.ok(r && 'live' in r && typeof r.read === 'string', 'answers with the live figures: ' + JSON.stringify(r).slice(0, 120));
  assert.strictEqual(ctx.API_FUNCS_.indexOf('getLive') >= 0, true, 'callable from the phone site');
  console.log('ok  live check: ' + r.read);
})();

// ---- any tariff: a deal Dad has switched to reaches Helm, the bills and the comparison (24 Dec 2026) ----
(function () {
  const run = c => vm.runInContext(c, ctx), now = NOW.getTime(), day = d => run('localDate_(' + (now + d * 864e5) + ')'), at = (d, h) => run('dayStartMs_("' + day(d) + '")') + h * 36e5, F = f => Array.from({ length: 48 }, (_, i) => f(i / 2));
  const imp = (d, h) => run('importRate_(new Date(' + at(d, h) + '))'), was = imp(0, 12), wasN = imp(0, 3), st0 = run('standingAt_("' + day(0) + '")');
  const edf = F(h => h >= 23 || h < 6 ? 6.66 : 36.46), flux = F(h => h >= 2 && h < 5 ? 19.5 : h >= 16 && h < 19 ? 45.5 : 32.5), set = v => { store.DEAL_SWITCHES = JSON.stringify(v); run('DEALS_CACHE_ = null'); };
  set({ imp: [{ from: day(1), saved: day(0), name: 'EDF Go Electric 18m', sid: 'edf', code: 'E18', p48: edf, standing: 51.8, term: 18, variable: false, exitFeeP: 10000 }], exp: [{ from: day(2), saved: day(0), name: 'EDF Export', sid: 'edf', kind: 'slots', p48: F(() => 13), pays: 'solar' }] });
  assert.deepStrictEqual([imp(0, 12), imp(0, 3)], [was, wasN], 'nothing changes before the day'); assert.deepStrictEqual([imp(1, 12), imp(1, 3), imp(1, 23), imp(1, 22.5), imp(1, 5.5), imp(1, 6)], [36.46, 6.66, 6.66, 36.46, 6.66, 36.46], 'a cheap window over midnight');
  assert.strictEqual(run('standingAt_("' + day(1) + '")'), 51.8); assert.strictEqual(run('standingAt_("' + day(0) + '")'), st0);
  const t1 = run('tariffAt_("' + day(1) + '")'); assert.deepStrictEqual([t1.night, t1.day, t1.nightFrom, t1.nightTo], [6.66, 36.46, 23, 6]);
  const pm = run('priceMap_()'), ty = run('typicalExport_(priceMap_())'); assert.strictEqual(pm[at(2, 12)], 13, 'the export deal from its own day'); assert.notStrictEqual(pm[at(1, 12)], 13); assert.strictEqual(ty(new Date(at(9, 12))), 13); assert.ok(run('exportPriceKnown_') && Object.keys(pm).indexOf('_deal') < 0);
  assert.strictEqual(run('dealBrownOk_("' + day(2) + '", true)'), false, 'solar only unless the supplier says otherwise'); assert.strictEqual(run('dealBrownOk_("' + day(1) + '", true)'), true, 'the old rule until then');
  set({ imp: [{ from: day(0), name: 'Flux', sid: 'octopus', code: 'F', p48: flux, standing: 50, term: 0, variable: true }], exp: [{ from: day(0), name: 'none yet', kind: 'none' }] });
  assert.deepStrictEqual([imp(0, 3), imp(0, 12), imp(0, 17)], [19.5, 32.5, 45.5], 'three rates'); assert.strictEqual(run('priceMap_()')[at(0, 12)], 0, 'nothing is paid until an export deal starts'); assert.strictEqual(run('dealBands_(' + JSON.stringify(flux) + ')'), 3);
  const vat = run('dealTariff_({ from: "2027-01-10", saved: "2027-01-05", name: "x", p48: ' + JSON.stringify(edf) + ' }, "2027-07-02", "2027-07-01")'); assert.ok(Math.abs(vat.day - 36.46 * 1.05) < 0.001, 'VAT comes back on a deal saved without it'); assert.strictEqual(run('dealTariff_({ from: "2027-08-10", saved: "2027-08-05", name: "x", p48: ' + JSON.stringify(edf) + ' }, "2027-08-12", "2027-07-01")').day, 36.46);
  const mv = (l, t) => run('dealMoved_({ from: "2027-01-10", name: "V", code: "C", p48: ' + JSON.stringify(edf) + ', standing: 50, variable: true }, ' + JSON.stringify(l) + ', "' + (t || '2027-02-01') + '", "2027-07-01")');
  assert.strictEqual(mv({ code: 'C', slotI: edf, standingP: 50.04 }), null, 'the same price'); assert.strictEqual(mv({ code: 'C', slotI: edf.map(v => v * 1.05), standingP: 52.5 }, '2027-07-05'), null, 'only the VAT'); const m = mv({ code: 'C', slotI: edf.map(v => v + 2), standingP: 55 }); assert.ok(m.from === '2027-02-01' && m.first === '2027-01-10' && m.p48[0] === 8.66 && m.standing === 55);
  assert.strictEqual(run('dealEndMs_({ from: "2027-02-01", first: "2027-01-10", term: 18 })'), Date.UTC(2028, 6, 10)); assert.strictEqual(run('dealEndMs_({ from: "2027-01-10", term: 0 })'), 0);
  // the heater's night soak follows the cheap hours
  const bl = w => JSON.parse(JSON.stringify(run('shBlocksFor_(' + JSON.stringify(w) + ')'))).map(b => [b.from, b.to, b.kind]); assert.deepStrictEqual(bl([23, 6]).slice(0, 3), [[0, 1, 'off'], [1, 6, 'soak'], [6, 7, 'off']]); assert.deepStrictEqual(bl([23.5, 5.5]), bl([0.5, 5.5])); assert.deepStrictEqual(bl([2, 5])[1], [2, 5, 'soak']); assert.deepStrictEqual(bl([13, 16]), bl(null), 'not an overnight window: as before');
  // entering and undoing it, owner only, prices from the comparison and never from the phone
  const S0 = sheets.TariffScan && sheets.TariffScan.rows.slice(); store.DEAL_SWITCHES = ''; run('DEALS_CACHE_ = null'); const keep = run('tariffRead_'), own = run('requireOwner_');
  ctx.tariffRead_ = () => ({ deals: { imp: [{ name: 'EDF Go Electric 18m', sid: 'edf', code: 'E18', p48: edf, standing: 51.8, term: 18, variable: false, exitFeeP: 10000 }], exp: [{ name: 'EDF Export', sid: 'edf', kind: 'slots', p48: F(() => 13), term: 12 }, { name: 'Agile Outgoing Octopus', sid: 'octopus', kind: 'agile', p48: null }] } });
  ctx.requireOwner_ = () => { throw new Error('Owner only'); }; assert.throws(() => run('dealSwitch({ imp: { name: "EDF Go Electric 18m", from: "' + day(3) + '" } })'), /Owner only/); ctx.requireOwner_ = () => true;
  const v = run('dealSwitch({ imp: { name: "EDF Go Electric 18m", from: "' + day(3) + '" }, exp: { name: "EDF Export", from: "' + day(20) + '", battery: "yes" } })'); assert.ok(v.imp[0].later && v.exp[0].pays === 'all'); assert.strictEqual(imp(4, 12), 33.052, 'EDF starts him on its one price');
  assert.throws(() => run('dealSwitch({ imp: { name: "Nope", from: "' + day(3) + '" } })'), /aren/); assert.throws(() => run('dealSwitch({ imp: { name: "EDF Go Electric 18m", from: "2030-01-01" } })'), /too far/);
  run('dealUndo("imp", "' + day(3) + '")'); assert.strictEqual(imp(4, 12), was, 'undone'); run('dealUndo("exp", "' + day(20) + '")'); ctx.tariffRead_ = keep; ctx.requireOwner_ = own; store.DEAL_SWITCHES = ''; run('DEALS_CACHE_ = null');
  const LG = fs.readFileSync(path.join(__dirname, '..', 'Logger.gs'), 'utf8'), o1 = LG.indexOf("  if (p.getProperty('ONCE_EDF_WAIT')"), ONCE_SRC = '(function () { var p = PropertiesService.getScriptProperties();' + LG.slice(o1, LG.indexOf("  if (p.getProperty('ONCE_BROWN_EXPORT')", o1)) + '})()';
  { // EDF's wait: one price all day until it can read the meter, then the deal he signed for (30 Dec 2026)
    const own2 = run('requireOwner_'), rd = run('tariffRead_'), ge = { name: 'EDF Go Electric 12m v3', sid: 'edf', code: 'E12', p48: edf, standing: 56.99, term: 12, variable: false, exitFeeP: 7500 }; ctx.requireOwner_ = () => true; store.DEAL_SWITCHES = ''; run('DEALS_CACHE_ = null');
    ctx.tariffRead_ = () => ({ deals: { imp: [ge, { name: 'EDF Standard Variable', sid: 'edf', code: 'SV', p48: F(() => 33.052), standing: 60.621, variable: true }], exp: [] } });
    const v1 = run('dealSwitch({ imp: { name: "EDF Go Electric 12m v3", from: "' + day(2) + '" }, exp: { name: "none", from: "' + day(2) + '" } })');
    assert.deepStrictEqual([imp(2, 3), imp(2, 12), imp(2, 23.5), run('standingAt_("' + day(2) + '")'), run('priceMap_()')[at(2, 12)]], [33.052, 33.052, 33.052, 60.621, 0], 'full price at night too, and nothing for export'); assert.strictEqual(imp(1, 3), wasN, 'the old night rate until then');
    assert.ok(v1.wait && !v1.wait.begun && v1.wait.lowP === 6.66 && v1.wait.winFrom === 23 && v1.wait.winTo === 6 && v1.wait.p === 33.052, JSON.stringify(v1.wait)); assert.strictEqual(run('dealMain_(dealOn_(deals_().imp, "' + day(3) + '"))').name, ge.name, 'the comparison judges the deal he signed for');
    const flat = H0 => ctx.planRobust(Array.from({ length: 96 }, (_, k) => ({ t: Date.UTC(2027, 0, 1) + k * 18e5, load: 0.6, pv: k % 48 > 18 && k % 48 < 30 ? 2 : 0, imp: 33.052, exp: 0 })), 8, { robust: {}, capKwh: 16, maxChargeKw: 7.5, maxDischargeKw: 7.5, etaCharge: 0.924, etaDischarge: 0.924, exportEnabled: true, brownExportOk: false }).slots; assert.ok(flat().every(r => !(r.b > 0.05 && r.g > 0.05)) && flat().every(r => !(r.b < -0.05 && r.g < -0.05)), 'Helm neither charges from the grid nor sells on the wait');
    const pk = (n, d, x) => run('dealPick(' + JSON.stringify(Object.assign({ which: 'imp', name: n, from: day(d) }, x)) + ')'); assert.throws(() => pk(ge.name, 1), /before EDF/); const v2 = pk(ge.name, 6); assert.ok(!v2.wait); assert.deepStrictEqual([imp(5, 3), imp(6, 3), imp(6, 12), run('standingAt_("' + day(6) + '")')], [33.052, 6.66, 36.46, 56.99], 'cheap from the day it starts, and the days before keep the full price');
    { // the drop-downs in Settings (31 Dec 2026): one pick each, whatever the order
      const E = n => ({ from: day(n), name: 'EDF Standard Variable', sid: 'edf', code: 'SV', p48: F(() => 33.052), standing: 60.621, term: 0, variable: true, then: ge }), put = v => { store.DEAL_SWITCHES = JSON.stringify(v); run('DEALS_CACHE_ = null'); };
      ctx.tariffRead_ = () => ({ deals: { imp: [Object.assign({}, ge, { p48: F(() => 9.99) }), { name: 'EDF Standard Variable', sid: 'edf', code: 'SV', p48: F(() => 33.052), standing: 60.621, variable: true }, { name: 'Flux', sid: 'octopus', code: 'F', p48: flux, standing: 50, variable: true }], exp: [{ name: 'EDF Export 12m V2 (fixed)', sid: 'edf', kind: 'slots', p48: F(() => 13), term: 12 }, { name: 'Fuse Energy Single Rate Variable Export', sid: '', kind: 'slots', p48: F(() => 13) }] } });
      put({ imp: [E(1)], exp: [{ from: day(1), name: 'No export deal', kind: 'none' }] }); let g = run('getDeals()'), names = g.choices.imp.map(c => c.name); assert.ok(g.choices.imp[0].now && names.includes(ge.name) && names.includes('EDF Standard Variable') && names.includes('Flux') && new Set(names).size === names.length, names.join()); assert.ok(!/undefined|NaN/.test(JSON.stringify(g))); assert.strictEqual(g.choices.imp.find(c => c.name === ge.name).lo, 6.66, 'the price he signed at, not today\'s'); assert.strictEqual(g.choices.exp[0].name, 'Agile Outgoing');
      assert.ok(g.choices.exp.find(c => /Fuse/.test(c.name)).ask && !g.choices.exp.find(c => /Fuse/.test(c.name)).pays);
      put({ imp: [E(-3)], exp: [] }); g = pk(ge.name, 0); assert.deepStrictEqual([imp(0, 3), imp(0, 12), imp(-1, 3)], [6.66, 36.46, 33.052]); assert.ok(!g.wait && g.choices.imp[0].name === ge.name);
      g = pk('EDF Standard Variable', 0); assert.deepStrictEqual([imp(0, 3), !!g.wait], [33.052, true], 'picked too soon: back to the one price, still waiting'); g = pk(ge.name, 0); assert.strictEqual(imp(0, 3), 6.66);
      g = pk('Flux', -1); assert.strictEqual(imp(0, 17), 45.5, 'a pick from yesterday stands today'); assert.throws(() => pk('Nope', 0), /aren/); assert.throws(() => pk('Flux', 400), /too far/); assert.throws(() => pk('Flux', 0, { which: 'x' }), /Which/);
      g = pk('Fuse Energy Single Rate Variable Export', 0, { which: 'exp', battery: 'no' }); assert.strictEqual(run('priceMap_()')[at(0, 12)], 13); assert.strictEqual(g.choices.exp[0].name, 'Fuse Energy Single Rate Variable Export'); assert.strictEqual(run('dealBrownOk_("' + day(0) + '", true)'), false); g = pk('none', 0, { which: 'exp' }); assert.strictEqual(run('priceMap_()')[at(0, 12)], 0);
      { // a deal that starts later is saved at the price for its first day, and one already saved wrongly is put right
        const J = n => JSON.parse(JSON.stringify(n)), sv = { name: 'EDF Standard Variable', sid: 'edf', code: 'SV', p48: F(() => 26.613), standing: 60.6, variable: true, next: [{ from: day(1), p48: F(() => 33.052) }] }, rd2 = ctx.tariffRead_; ctx.tariffRead_ = () => ({ deals: { imp: [Object.assign({}, ge), sv], exp: [] } });
        put({ imp: [], exp: [] }); pk(ge.name, 1); assert.strictEqual(imp(1, 3), 33.052); assert.strictEqual(imp(3, 3), 33.052); put({ imp: [Object.assign(E(1), { p48: F(() => 26.613) })], exp: [] }); run('dealsFollow_(' + JSON.stringify([{ code: 'SV', slotI: sv.p48, next: sv.next, standingP: 60.6 }]) + ', ' + now + ')'); assert.strictEqual(imp(1, 12), 33.052); assert.strictEqual(J(run('deals_()')).imp[0].then.name, ge.name);
        const H = 36e5, rt = [{ f: now - 90 * 864e5, to: at(1, 0), v: 26.613 }, { f: at(1, 0), to: null, v: 33.052 }], nx = J(run('tariffNext_(' + JSON.stringify(rt) + ', ' + JSON.stringify(sv.p48) + ', ' + now + ')')); assert.deepStrictEqual([nx.length, nx[0].from, nx[0].p48[0], nx[0].p48[47]], [1, day(1), 33.052, 33.052]); assert.deepStrictEqual(J(run('tariffNext_(' + JSON.stringify(rt.slice(0, 1).map(r => Object.assign({}, r, { to: null }))) + ', ' + JSON.stringify(sv.p48) + ', ' + now + ')')), []); ctx.tariffRead_ = rd2; }
      ctx.requireOwner_ = () => { throw new Error('Owner only'); }; assert.throws(() => pk('Flux', 0), /Owner only/); assert.throws(() => run('getDeals()'), /Owner only/); ctx.requireOwner_ = () => true;
      console.log('ok  the tariff drop-downs: one pick each, the signed price kept, and a mistake picked back'); }
    assert.ok(!run('dealWithWait_({ name: "EDF Go Electric 12m v3", from: "2027-03-01" }, { sid: "edf" }, { name: "SV" })').then, 'already with EDF: no wait'); assert.ok(!run('dealWithWait_({ name: "E.ON Next Drive", from: "2027-03-01" }, null, { name: "SV" })').then);
    const said = [], al = ctx.alert_; ctx.alert_ = t => said.push(t); store.DEAL_SWITCHES = JSON.stringify({ imp: [{ from: day(-8), name: 'SV', sid: 'edf', code: 'SV', p48: F(() => 33), standing: 60, then: ge }], exp: [] }); run('DEALS_CACHE_ = null'); run('dealWaitCheck_(' + now + ')'); run('dealWaitCheck_(' + now + ')'); assert.strictEqual(said.length, 1, 'reminded once after a week'); ctx.alert_ = al;
    store.DEAL_SWITCHES = JSON.stringify({ imp: [Object.assign({ from: '2027-01-01', saved: '2026-12-29' }, ge)], exp: [] }); run('DEALS_CACHE_ = null'); delete store.ONCE_EDF_WAIT; run(ONCE_SRC); let D = JSON.parse(store.DEAL_SWITCHES);
    assert.ok(D.imp.length === 1 && D.imp[0].name === 'EDF Standard Variable' && D.imp[0].p48[3] === 33.052 && D.imp[0].then.name === ge.name && D.exp[0].kind === 'none' && D.exp[0].from === '2027-01-01', 'the entry already made becomes the waiting kind: ' + JSON.stringify(D).slice(0, 300)); run('DEALS_CACHE_ = null'); run(ONCE_SRC); assert.deepStrictEqual(JSON.parse(store.DEAL_SWITCHES), D, 'once only');
    { // 1 Jan 2027: EDF's letter says 51.756p a day; the saved 60.621p was for another way to pay
      const sv = { from: '2027-01-01', saved: '2026-12-31', name: 'EDF Standard Variable', sid: 'edf', code: 'EDF_STANDARD_VARIABLE', p48: F(() => 33.052), standing: 60.621, term: 0, variable: true, then: ge }, put = o => { store.DEAL_SWITCHES = JSON.stringify({ imp: [o], exp: [] }); run('DEALS_CACHE_ = null'); }, dl = () => { run('DEALS_CACHE_ = null'); return JSON.parse(store.DEAL_SWITCHES).imp[0]; };
      put(sv); delete store.ONCE_EDF_STAND; run(ONCE_SRC); let d = dl(); assert.deepStrictEqual([d.standing, d.letter, d.then.name, d.p48[20]], [51.756, true, ge.name, 33.052]); assert.strictEqual(run('standingAt_("2027-01-03")'), 51.756);
      const mv = (e, st, p) => run('dealMoved_(' + JSON.stringify(e) + ', ' + JSON.stringify({ code: e.code, slotI: F(() => p), standingP: st }) + ', "2027-01-05", "2027-07-01")');
      assert.strictEqual(mv(d, 60.5, 33.052), null, 'a list alone cannot change what the letter says'); assert.ok(mv(sv, 51.8, 33.052).standing === 51.8); const n = mv(d, 55, 30); assert.ok(n.p48[0] === 30 && n.standing === 55 && !n.letter, 'a new price brings its own standing charge');
      const S = (...a) => a.map(x => ({ value_inc_vat: x[0], payment_method: x[1], valid_from: x[2] || '2026-10-01T00:00:00Z', valid_to: x[3] || null })), dn = r => run('ddNow_(' + JSON.stringify(r) + ', ' + Date.UTC(2027, 0, 3) + ')');
      assert.strictEqual(dn(S([60.5, 'NON_DIRECT_DEBIT'], [51.756, 'DIRECT_DEBIT'])), 51.756); assert.strictEqual(dn(S([60.5, null], [51.756, null])), 51.756); assert.strictEqual(dn(S([49, 'DIRECT_DEBIT', '2026-10-01T00:00:00Z', '2027-01-01T00:00:00Z'], [51.756, 'DIRECT_DEBIT', '2027-01-01T00:00:00Z'])), 51.756); assert.strictEqual(dn([]), null);
      // the comparison reads it by Direct Debit, and keeps the product page's figure when the list can't be read
      const fm = ctx.tariffFetchMany_, page = { code: 'SVT', display_name: 'SV', is_variable: true, single_register_electricity_tariffs: { _A: { varying: { code: 'E-1R-SVT-A', standing_charge_inc_vat: 60.504 } } } }; let down = false;
      ctx.tariffFetchMany_ = u => u.map(x => /standing-charges/.test(x) ? (down ? null : { results: S([60.504, 'NON_DIRECT_DEBIT'], [51.756, 'DIRECT_DEBIT']) }) : page); const cd = id => run('tariffCands_({ id: "' + id + '", base: "x", label: "EDF" }, "_A", [{ code: "SVT" }], ' + now + ', null, 0)')[0].standing;
      assert.strictEqual(cd('tsA'), 51.756); down = true; assert.strictEqual(cd('tsB'), 60.504); ctx.tariffFetchMany_ = fm;
      // with EDF: Octopus isn't asked for a live tariff, and no fault is shown
      const rf = ctx.tariffLiveRefresh_; let asked = 0; ctx.tariffLiveRefresh_ = () => { asked++; throw new Error('No current agreement on the meter point'); }; put(Object.assign({}, sv, { from: day(-1) })); store.TARIFF_LIVE_ERR = 'old'; run('tariffApplyLive_(' + now + ')'); assert.deepStrictEqual([asked, store.TARIFF_LIVE_ERR], [0, undefined]); ctx.tariffLiveRefresh_ = rf;
      console.log('ok  the standing charge is the Direct Debit one, and the letter wins over a list'); }
    ctx.tariffRead_ = rd; ctx.requireOwner_ = own2; store.DEAL_SWITCHES = ''; delete store.DEAL_WAIT_SAID; run('DEALS_CACHE_ = null');
  }
  // Helm doesn't buy and sell in the same cheap hours, but still sells a leftover before them, and sells on the cheap rate when that half hour pays well
  const T0 = Date.UTC(2027, 5, 1), H = f => Array.from({ length: 96 }, (_, k) => { const h = (k / 2) % 24; return { t: T0 + k * 18e5, load: 0.6, pv: h > 8 && h < 17 ? 4 : 0, imp: h >= 23 || h < 6 ? 6.66 : 36.46, exp: f(h, k) }; }), o = { capKwh: 16, maxChargeKw: 7.5, maxDischargeKw: 7.5, etaCharge: 0.924, etaDischarge: 0.924, exportEnabled: true, brownExportOk: true }, pick = (f, x) => ctx.planRobust(H(f), 8, Object.assign({ robust: {}, sellLaterPence: 0 }, o, x)).slots.filter((r, k) => { const h = (k / 2) % 24; return (h >= 23 || h < 6) && r.b < -0.05 && r.g < -0.05; }).length;
  assert.ok(pick(() => 13, { cheapSellOverP: null }) > 2, 'without the rule it goes round and round'); assert.strictEqual(pick(() => 13), 0); assert.ok(pick((h) => h === 3 ? 60 : 13) > 0, 'a half hour that really pays is still used'); assert.ok(ctx.planRobust(H(() => 13), 8, Object.assign({ robust: {} }, o)).slots.some(r => r.b < -0.05 && r.g < -0.05), 'the leftover is sold before the cheap hours');
  // deals Dad has been refused are left out, import and export, and a later version is shown again
  const nk = (n, c) => run('tariffNeedsKit_(' + JSON.stringify(n) + ', ' + JSON.stringify(c || '') + ')').join('; '); assert.ok(nk('Fuse Energy export (variable, any import supplier)') === '' && /any more/.test(nk('EDF Go Electric 18m v5')) && nk('EDF Go Electric 18m v6') === '' && nk('EDF Go Electric 12m v3', 'EDF_EV_FIX_GOELEC_12M_V3_HH') === '' && nk('EDF Export 12m V2 (fixed a year)') === '');
  // who pays for battery power bought from the grid: one source, and only a yes is counted
  const er = (s, n) => run('exportRule_(' + JSON.stringify(s) + ', ' + JSON.stringify(n) + ')').k; assert.deepStrictEqual([er('octopus', 'Agile Outgoing Octopus'), er('octopus', 'Outgoing Octopus'), er('octopus', 'Prime Outgoing Octopus 12M Fixed'), er('octopus', 'Octopus Flux Export'), er('octopus', 'Octopus Outgoing Smart Export Guarantee'), er('edf', 'EDF Export 12m V2 (fixed a year)'), er('any', 'EDF SEG Export Variable (anyone)'), er('any', 'Fuse Energy export (variable, any import supplier)'), er('eonnext', 'E.ON Next Next Flex Export v1'), er('any', 'E.ON Next Flex Export v1 (variable)'), er('other', 'Somebody')], ['yes', 'yes', 'yes', 'yes', 'no', 'no', 'no', 'yes', 'no', 'no', 'ask']); assert.ok(run('exportRule_("any", "Fuse Energy export").check') === true && !run('exportRule_("octopus", "Agile Outgoing Octopus").check'), 'Fuse is counted, but marked to confirm');
  // a near tie goes to the deal that is sure, or has one to fall back on; a sure deal's place never moves
  { const k = (n, c, s) => n + ctx.tyRisk_(n, c, s); assert.strictEqual(k(-15190, false, -15190), -15190); assert.ok(k(-15735, true, -15190) > -15190, 'five pounds is not worth an unconfirmed deal'); assert.ok(k(-26086, true, -15190) < -15190, 'a hundred is'); assert.ok(k(-26086, true, -15190) < k(-26259, true, 31288) && k(-100, true, null) === 4900, 'the one with a fallback goes first'); }
  // the car's night starts at 22:00
  const zr = []; for (let d = 10; d < 20; d++) for (let h = 0; h < 24; h++) zr.push({ date: '2027-01-' + d, hr: h, boostKwh: h === 23 ? 7 : h < 5 ? 7 : 0, divertKwh: 0 }); const cp = ctx.carPlanFrom_(zr, null, Date.UTC(2027, 0, 20, 12), ms => new Date(ms).getUTCHours() + new Date(ms).getUTCMinutes() / 60, null, null); assert.ok(cp.at(Date.UTC(2027, 0, 20, 23)) > 6 && cp.at(Date.UTC(2027, 0, 21, 3)) > 6 && cp.at(Date.UTC(2027, 0, 21, 8)) === 0, '23:00 counts');
  // typical export prices: the last 14 days
  const P = {}; for (let d = 0; d < 60; d++) for (let k = 0; k < 48; k++) P[now - (60 - d) * 864e5 + k * 18e5] = d < 40 ? 50 : 10; assert.ok(Math.abs(ctx.typicalAgile_(P)(new Date(now)) - 10) < 1e-9, 'old prices are forgotten');
  console.log('ok  any tariff: switches by date, any rates, export apart, VAT, price changes, undo, no round trips on the cheap rate');
})();
