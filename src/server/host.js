/*
 * host.js - the server side of the Apps Script services (from 18 Dec 2026). gas-shim.js calls these through __host with strings and numbers only.
 *   - Sheets, properties, cache, locks and triggers live in one SQLite database (WAL, shared safely by the web and jobs processes).
 *   - Web requests go out through curl, so the app's synchronous UrlFetchApp keeps working.
 *   - Watch-only mode: while the server is checked against Apps Script, anything that could change the outside world (device commands,
 *     GitHub writes, emails, Solcast's limited calls) is refused and logged, and reads are allowed.
 */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto'), zlib = require('zlib');
const { execFileSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

const DATA = process.env.CS_DATA || '/var/lib/campbell-solar';
const APP = process.env.CS_APP || '/opt/campbell-solar/app';
const TZ = 'Europe/London';

let db = null;
function open() {
  if (db) return db;
  fs.mkdirSync(DATA, { recursive: true });
  db = new DatabaseSync(path.join(DATA, 'app.db'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=20000; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS sheets (name TEXT PRIMARY KEY, id INTEGER, created INTEGER);
    CREATE TABLE IF NOT EXISTS cells (sheet TEXT, r INTEGER, v TEXT, PRIMARY KEY (sheet, r)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS textfmt (sheet TEXT, r INTEGER, c INTEGER, PRIMARY KEY (sheet, r, c)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS props (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS cache (k TEXT PRIMARY KEY, v TEXT, exp INTEGER);
    CREATE TABLE IF NOT EXISTS locks (name TEXT PRIMARY KEY, owner TEXT, exp INTEGER);
    CREATE TABLE IF NOT EXISTS triggers (id TEXT PRIMARY KEY, fn TEXT, spec TEXT, next INTEGER, created INTEGER, last INTEGER, lastMs INTEGER, lastErr TEXT);
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS runlog (t INTEGER, kind TEXT, fn TEXT, ms INTEGER, ok INTEGER, err TEXT);
    CREATE TABLE IF NOT EXISTS blocked (t INTEGER, method TEXT, url TEXT);`);
  return db;
}
function q(sql) { return open().prepare(sql); }
function tx(fn) { open().exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { } throw e; } }

function meta(k, v) {
  if (v === undefined) { const r = q('SELECT v FROM meta WHERE k=?').get(k); return r ? r.v : null; }
  if (v === null) q('DELETE FROM meta WHERE k=?').run(k); else q('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v));
}
function mode() { return meta('mode') || 'setup'; }   // setup -> watch (checked against Apps Script) -> live

// ------------------------------------------------------------------ Sheets-style value conversion (what Google Sheets does to typed-in text)
function londonMs(y, mo, d, h, mi, s) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s); let t = guess;
  for (let k = 0; k < 3; k++) { const off = tzOffsetMin(t); const nt = guess - off * 60000; if (nt === t) break; t = nt; }
  return t;
}
const offFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
function tzOffsetMin(ms) { const o = {}; offFmt.formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; }); return Math.round((Date.UTC(+o.year, o.month - 1, +o.day, +o.hour % 24, +o.minute, +o.second) - (ms - ms % 1000)) / 60000); }
function coerce(v) {
  if (typeof v !== 'string' || v === '') return v;
  if (v[0] === "'") return v.slice(1);
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(v)) { const n = Number(v); if (isFinite(n) && !(v.replace(/^[-+]/, '').replace(/^0+(?=\d)/, '').replace('.', '').length > 15)) return n; return v; }
  if (/^[-+]?\d+(\.\d+)?%$/.test(v)) return Number(v.slice(0, -1)) / 100;
  if (/^(true|false)$/i.test(v)) return /^t/i.test(v);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return { $d: londonMs(+m[1], +m[2], +m[3], 0, 0, 0) };
  m = /^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(v);
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[4] < 24) return { $d: londonMs(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0)) };
  m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(v);
  if (m && +m[1] < 24 && +m[2] < 60) return { $d: Date.UTC(1899, 11, 30, +m[1], +m[2], +(m[3] || 0)) };   // a time of day: Sheets keeps it as 30 Dec 1899 (GMT then)
  return v;
}

// ------------------------------------------------------------------ sheets
function sheetExists(n) { return !!q('SELECT 1 FROM sheets WHERE name=?').get(n); }
function sheetCreate(n) { const id = (q('SELECT MAX(id) m FROM sheets').get().m || 0) + 1; q('INSERT OR IGNORE INTO sheets(name,id,created) VALUES(?,?,?)').run(n, id, Date.now()); }
function ensureSheet(n) { if (!sheetExists(n)) throw new Error('Sheet ' + n + ' not found'); }
function lastRow(n) { const r = q('SELECT MAX(r) m FROM cells WHERE sheet=?').get(n); return r && r.m ? r.m : 0; }
function trimRow(row) { let e = row.length; while (e > 0 && (row[e - 1] === '' || row[e - 1] === null || row[e - 1] === undefined)) e--; return row.slice(0, e); }
function lastCol(n) { let m = 0; for (const r of q('SELECT v FROM cells WHERE sheet=?').iterate(n)) { const l = JSON.parse(r.v).length; if (l > m) m = l; } return m; }
function putRow(n, r, row) { row = trimRow(row); if (row.length) q('INSERT INTO cells(sheet,r,v) VALUES(?,?,?) ON CONFLICT(sheet,r) DO UPDATE SET v=excluded.v').run(n, r, JSON.stringify(row)); else q('DELETE FROM cells WHERE sheet=? AND r=?').run(n, r); }
function isText(n, r, c) { return !!q('SELECT 1 FROM textfmt WHERE sheet=? AND r=? AND c=?').get(n, r, c); }
function hasTextFmt(n) { return !!q('SELECT 1 FROM textfmt WHERE sheet=? LIMIT 1').get(n); }
function cellsSet(n, r0, c0, vals, raw) {
  ensureSheet(n);
  const tf = !raw && hasTextFmt(n);
  tx(() => {
    for (let i = 0; i < vals.length; i++) {
      const r = r0 + i, cur = q('SELECT v FROM cells WHERE sheet=? AND r=?').get(n, r), row = cur ? JSON.parse(cur.v) : [];
      for (let j = 0; j < vals[i].length; j++) {
        let v = vals[i][j];
        if (!raw && !(tf && isText(n, r, c0 + j))) v = coerce(v);
        while (row.length < c0 - 1 + j) row.push('');
        row[c0 - 1 + j] = v;
      }
      putRow(n, r, row);
    }
  });
}
function rowAppend(n, row) {
  ensureSheet(n);
  return tx(() => { const r = lastRow(n) + 1; const tf = hasTextFmt(n); putRow(n, r, row.map((v, j) => tf && isText(n, r, j + 1) ? v : coerce(v))); return r; });
}
function rowsDelete(n, start, cnt) {
  tx(() => {
    q('DELETE FROM cells WHERE sheet=? AND r>=? AND r<?').run(n, start, start + cnt);
    q('UPDATE cells SET r=-(r-?) WHERE sheet=? AND r>=?').run(cnt, n, start + cnt);
    q('UPDATE cells SET r=-r WHERE sheet=? AND r<0').run(n);
    q('DELETE FROM textfmt WHERE sheet=? AND r>=? AND r<?').run(n, start, start + cnt);
    q('UPDATE textfmt SET r=-(r-?) WHERE sheet=? AND r>=?').run(cnt, n, start + cnt);
    q('UPDATE textfmt SET r=-r WHERE sheet=? AND r<0').run(n);
  });
}
function rowsInsert(n, at, cnt) {
  tx(() => {
    q('UPDATE cells SET r=-(r+?) WHERE sheet=? AND r>=?').run(cnt, n, at);
    q('UPDATE cells SET r=-r WHERE sheet=? AND r<0').run(n);
    q('UPDATE textfmt SET r=-(r+?) WHERE sheet=? AND r>=?').run(cnt, n, at);
    q('UPDATE textfmt SET r=-r WHERE sheet=? AND r<0').run(n);
  });
}
function cellsClear(n, r0, c0, nr, nc) {
  tx(() => {
    for (const row of q('SELECT r, v FROM cells WHERE sheet=? AND r>=? AND r<?').all(n, r0, r0 + nr)) {
      const v = JSON.parse(row.v); for (let c = c0; c < c0 + nc && c - 1 < v.length; c++) v[c - 1] = '';
      putRow(n, row.r, v);
    }
  });
}
function textFmt(n, r0, c0, nr, nc, on) {
  tx(() => { for (let r = r0; r < r0 + nr; r++) for (let c = c0; c < c0 + nc; c++) on ? q('INSERT OR IGNORE INTO textfmt VALUES(?,?,?)').run(n, r, c) : q('DELETE FROM textfmt WHERE sheet=? AND r=? AND c=?').run(n, r, c); });
}

// ------------------------------------------------------------------ properties, cache, locks
function propGet(k) { const r = q('SELECT v FROM props WHERE k=?').get(k); return r ? r.v : null; }
function propSet(k, v) { q('INSERT INTO props(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, v); }
function propAll() { const o = {}; for (const r of q('SELECT k, v FROM props').iterate()) o[r.k] = r.v; return o; }

function lockTry(owner, ms) {
  const until = Date.now() + ms;
  for (;;) {
    const got = tx(() => {
      const now = Date.now(), r = q("SELECT owner, exp FROM locks WHERE name='script'").get();
      if (!r || r.exp < now || r.owner === owner) { q("INSERT INTO locks(name,owner,exp) VALUES('script',?,?) ON CONFLICT(name) DO UPDATE SET owner=excluded.owner, exp=excluded.exp").run(owner, now + 6 * 60e3); return true; }
      return false;
    });
    if (got) return true;
    if (Date.now() >= until) return false;
    sleep(100);
  }
}
function lockRelease(owner) { q("DELETE FROM locks WHERE name='script' AND owner=?").run(owner); }

function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, ms)); }

// ------------------------------------------------------------------ the network
// Watch-only mode refuses anything that could change something outside the server (it is run beside Apps Script to compare).
function watchBlocks(method, url) {
  const u = new URL(url), h = u.hostname;
  if (/solcast/.test(h)) return true;                                   // only 10 forecast calls a day, Apps Script still makes them
  if (method === 'GET' || method === 'HEAD') return /myenergi\.net$/.test(h) && /cgi-(zappi-mode|set|boost|eddi-mode)/.test(u.pathname);   // zappi commands are GETs
  if (/soliscloud\.com$/.test(h)) return /control|atWrite/i.test(u.pathname);   // Solis reads are POSTs
  if (/api\.octopus\.energy$/.test(h)) return false;                    // Octopus GraphQL reads and sign-in are POSTs
  if (h === 'script.google.com' && method === 'POST') return false;     // the server's own hand-over / hand-back request to Apps Script
  if (/candy-home\.com$/.test(h) && /login|oauth2\/token/i.test(u.pathname)) return false;   // the washer's sign-in (to read it)
  if (/(^|\.)push\.apple\.com$|^fcm\.googleapis\.com$|push\.services\.mozilla\.com$|notify\.windows\.com$/.test(h)) return false;   // phone notifications (they only tell, never change anything)
  return true;                                                          // GitHub writes, Tuya/Tapo commands, Tessie commands, anything else
}
const fetched = new Map();   // response bytes, kept for this execution only (getContent / getBlob)
function fetchReq(req, execId) {
  const m = mode();
  if (m === 'setup') return { error: 'This server is not set up yet' };
  if (m === 'watch' && watchBlocks(req.method, req.url)) {
    try { q('INSERT INTO blocked(t,method,url) VALUES(?,?,?)').run(Date.now(), req.method, req.url.replace(/([?&](key|token|api_key|access_token|password)=)[^&]*/gi, '$1***').slice(0, 300)); } catch (e) { }
    return { code: 599, text: '{"error":"Not sent: this server is in watch-only mode while it is checked against Apps Script"}', headers: { 'Content-Type': 'application/json' }, allHeaders: {}, id: '' };
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csf-')), bodyF = path.join(dir, 'b'), hdrF = path.join(dir, 'h'), reqF = path.join(dir, 'r');
  // A POST with a body is left to curl (no -X), so a redirect is followed with GET as UrlFetchApp and browsers do. 21 Dec 2026: with -X POST and
  // --post302 the redirect from Apps Script's /exec to googleusercontent.com was re-POSTed and refused, so every email the server relayed failed.
  const args = ['-sS', '--compressed', '-o', bodyF, '-D', hdrF, '-w', '%{http_code}', '--max-time', /^https:\/\/(generativelanguage\.googleapis\.com|api\.anthropic\.com)\//.test(req.url) ? '170' : '60', '--connect-timeout', '20'];  // Ask Helm's AI can think for over a minute
  if (!(req.method === 'POST' && req.bodyB64 !== undefined)) args.push('-X', req.method);
  if (req.follow) args.push('-L', '--max-redirs', '10');
  if (req.insecure) args.push('-k');
  if (!Object.keys(req.headers).some(k => k.toLowerCase() === 'user-agent')) args.push('-H', 'User-Agent: Mozilla/5.0 (compatible; Google-Apps-Script; beanserver; campbell-solar)');
  for (const [k, v] of Object.entries(req.headers)) args.push('-H', k + ': ' + v);
  if (req.bodyB64 !== undefined) { fs.writeFileSync(reqF, Buffer.from(req.bodyB64, 'base64')); args.push('--data-binary', '@' + reqF); }
  args.push(req.url);
  try {
    let code;
    try { code = parseInt(execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 1 << 20, stdio: ['ignore', 'pipe', 'pipe'] }), 10); }
    catch (e) {
      const ec = e.status;
      return { error: (ec === 28 ? 'Timeout: ' : ec === 6 ? 'DNS error: ' : 'Address unavailable: ') + req.url.split('?')[0] };
    }
    const buf = fs.existsSync(bodyF) ? fs.readFileSync(bodyF) : Buffer.alloc(0);
    const blocks = fs.existsSync(hdrF) ? fs.readFileSync(hdrF, 'latin1').split(/\r?\n\r?\n/).filter(b => /^HTTP\//.test(b)) : [];
    const headers = {}, allHeaders = {};
    (blocks[blocks.length - 1] || '').split(/\r?\n/).slice(1).forEach(l => {
      const i = l.indexOf(':'); if (i < 1) return;
      const k = l.slice(0, i).trim().split('-').map(w => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w).join('-'), v = l.slice(i + 1).trim();
      headers[k] = v; (allHeaders[k] = allHeaders[k] ? [].concat(allHeaders[k], v) : v);
    });
    const id = execId + ':' + fetched.size; fetched.set(id, buf);
    return { code, text: buf.toString('utf8'), headers, allHeaders, id };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ------------------------------------------------------------------ crypto and bytes
const DIG = { MD5: 'md5', SHA_1: 'sha1', SHA_256: 'sha256', SHA_384: 'sha384', SHA_512: 'sha512' };
const MAC = { HMAC_MD5: 'md5', HMAC_SHA_1: 'sha1', HMAC_SHA_256: 'sha256', HMAC_SHA_384: 'sha384', HMAC_SHA_512: 'sha512' };
function signed(buf) { const a = new Array(buf.length); for (let i = 0; i < buf.length; i++) a[i] = buf[i] > 127 ? buf[i] - 256 : buf[i]; return a; }
function csName(cs) { cs = String(cs || 'UTF-8').toLowerCase().replace(/[^a-z0-9]/g, ''); return cs === 'usascii' || cs === 'ascii' ? 'ascii' : cs === 'iso88591' || cs === 'latin1' ? 'latin1' : 'utf8'; }

// ------------------------------------------------------------------ triggers (run by jobs.js)
function nextRun(spec, from) {
  const p = (ms) => { const o = {}; offFmt.formatToParts(new Date(ms)).forEach(x => { o[x.type] = x.value; }); return { y: +o.year, M: +o.month, d: +o.day, H: +o.hour % 24, m: +o.minute }; };
  const t = spec.type;
  if (t === 'once') return spec.at;
  if (t === 'minutes') return from + spec.n * 60e3;
  if (t === 'hours') return from + spec.n * 3600e3;
  const h = spec.hour === undefined ? 0 : spec.hour, mi = spec.minute === undefined ? 0 : spec.minute;
  const now = p(from);
  if (t === 'days') {
    let c = londonMs(now.y, now.M, now.d, h, mi, 0); while (c <= from) { const dd = new Date(Date.UTC(now.y, now.M - 1, now.d) + 864e5); now.y = dd.getUTCFullYear(); now.M = dd.getUTCMonth() + 1; now.d = dd.getUTCDate(); c = londonMs(now.y, now.M, now.d, h, mi, 0); }
    return c;
  }
  if (t === 'weeks') {
    const want = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'].indexOf(spec.day || 'MONDAY');
    for (let k = 0; k < 15; k++) { const dd = new Date(Date.UTC(now.y, now.M - 1, now.d) + k * 864e5); if (dd.getUTCDay() !== want) continue; const c = londonMs(dd.getUTCFullYear(), dd.getUTCMonth() + 1, dd.getUTCDate(), h, mi, 0); if (c > from) return c; }
  }
  if (t === 'monthday') { for (let k = 0; k < 3; k++) { const c = londonMs(now.y, now.M + k > 12 ? now.M + k - 12 : now.M + k, spec.day, h, mi, 0); if (c > from) return c; } }
  return from + 86400e3;
}
function trigCreate(spec) {
  const id = String(Date.now()) + String(Math.floor(Math.random() * 1e6)).padStart(6, '0'), now = Date.now();
  let first;
  if (spec.type === 'minutes' || spec.type === 'hours') first = now + Math.floor(Math.random() * Math.min(spec.n * (spec.type === 'hours' ? 60 : 1), 30)) * 60e3 + 60e3;   // spread like Apps Script
  else first = nextRun(spec, now);
  q('INSERT INTO triggers(id,fn,spec,next,created) VALUES(?,?,?,?,?)').run(id, spec.fn, JSON.stringify(spec), first, now);
  return { id, fn: spec.fn };
}

// ------------------------------------------------------------------ mail, through Apps Script (Google sends it), only once live
function mail(msg) {
  if (mode() !== 'live') { q('INSERT INTO blocked(t,method,url) VALUES(?,?,?)').run(Date.now(), 'MAIL', String(msg.subject || '').slice(0, 200)); return { ok: true, held: true }; }
  const url = meta('apps_url'), key = meta('key');
  if (!url || !key) return { error: 'Email is not set up on this server' };
  const r = fetchReq({ url, method: 'POST', headers: { 'Content-Type': 'text/plain' }, follow: true, bodyB64: Buffer.from(JSON.stringify({ srv: 'mail', k: key, msg })).toString('base64') }, 'mail');
  if (r.error) return r;
  try { const j = JSON.parse(r.text); return j.ok ? { ok: true } : { error: 'Email failed: ' + (j.e || 'unknown') }; } catch (e) { return { error: 'Email failed: HTTP ' + r.code + ' ' + String(r.text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 120) }; }
}

// ------------------------------------------------------------------ phone notifications (Web Push, RFC 8291 + VAPID RFC 8292), 18 Dec 2026
// The server's own VAPID key pair is made once and kept in this database only (never in the app's copy or on GitHub).
const b64u = (b) => Buffer.from(b).toString('base64url');
function vapidKeys() {
  const v = meta('vapid'); if (v) return JSON.parse(v);
  const ec = crypto.createECDH('prime256v1'); ec.generateKeys();
  const k = { pub: b64u(ec.getPublicKey()), priv: b64u(ec.getPrivateKey()) }; meta('vapid', JSON.stringify(k)); return k;
}
function vapidJwt(aud, k) {
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://billycampbell1302.github.io/solar-shadow-web/' }));
  const pub = Buffer.from(k.pub, 'base64url');
  const key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: k.priv, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: 'jwk' });
  return head + '.' + body + '.' + b64u(crypto.sign('sha256', Buffer.from(head + '.' + body), { key, dsaEncoding: 'ieee-p1363' }));
}
function pushEncrypt(keys, plain) {   // aes128gcm content coding, one record
  const ua = Buffer.from(keys.p256dh, 'base64url'), auth = Buffer.from(keys.auth, 'base64url');
  const ec = crypto.createECDH('prime256v1'); ec.generateKeys(); const as = ec.getPublicKey(), shared = ec.computeSecret(ua), salt = crypto.randomBytes(16);
  const hk = (ikm, sl, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, sl, info, n));
  const ikm = hk(shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const cek = hk(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hk(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce), ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(plain), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head, 0); head.writeUInt32BE(4096, 16); head.writeUInt8(65, 20);
  return Buffer.concat([head, as, ct]);
}
function pushSend(x, execId) {
  const sub = x.sub || {}, u = new URL(String(sub.endpoint || ''));
  if (u.protocol !== 'https:' || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return { error: 'Bad subscription' };
  const k = vapidKeys(), body = pushEncrypt(sub.keys, JSON.stringify(x.msg || {}).slice(0, 3000));
  const r = fetchReq({ url: u.href, method: 'POST', follow: false, bodyB64: body.toString('base64'),
    headers: { TTL: '86400', Urgency: 'normal', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: 'vapid t=' + vapidJwt(u.origin, k) + ', k=' + k.pub } }, execId);
  if (r.error) return r;
  return { code: r.code, ok: r.code >= 200 && r.code < 300, gone: r.code === 404 || r.code === 410, text: String(r.text || '').slice(0, 200) };
}

// ------------------------------------------------------------------ the bridge handed to one execution
function bridge(execId, env, logs) {
  return {
    env: () => JSON.stringify(env),
    now: () => Date.now(),
    file: (n) => { for (const f of [n + '.html', n]) { const p = path.join(APP, f); if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8'); } return null; },
    log: (lvl, s) => { logs.push([lvl, String(s).slice(0, 2000)]); if (process.env.CS_VERBOSE) console.log('[' + lvl + '] ' + s); },
    // sheets
    sheetExists: (n) => sheetExists(n), sheetCreate: (n) => sheetCreate(n), sheetNames: () => JSON.stringify(q('SELECT name FROM sheets ORDER BY id').all().map(r => r.name)),
    sheetDelete: (n) => tx(() => { q('DELETE FROM sheets WHERE name=?').run(n); q('DELETE FROM cells WHERE sheet=?').run(n); q('DELETE FROM textfmt WHERE sheet=?').run(n); }),
    sheetRename: (a, b) => tx(() => { q('UPDATE sheets SET name=? WHERE name=?').run(b, a); q('UPDATE cells SET sheet=? WHERE sheet=?').run(b, a); q('UPDATE textfmt SET sheet=? WHERE sheet=?').run(b, a); }),
    sheetClear: (n) => tx(() => { q('DELETE FROM cells WHERE sheet=?').run(n); }),
    sheetId: (n) => { const r = q('SELECT id FROM sheets WHERE name=?').get(n); return r ? r.id : 0; },
    lastRow: (n) => lastRow(n), lastCol: (n) => lastCol(n),
    rowsGet: (n, a, b) => JSON.stringify(q('SELECT r, v FROM cells WHERE sheet=? AND r>=? AND r<=? ORDER BY r').all(n, a, b).map(r => [r.r, JSON.parse(r.v)])),
    cellsSet: (n, r, c, json) => cellsSet(n, r, c, JSON.parse(json), false),
    rowAppend: (n, json) => rowAppend(n, JSON.parse(json)),
    rowsDelete: (n, r, c) => rowsDelete(n, r, c), rowsInsert: (n, r, c) => rowsInsert(n, r, c),
    cellsClear: (n, r, c, nr, nc) => cellsClear(n, r, c, nr, nc), textFmt: (n, r, c, nr, nc, on) => textFmt(n, r, c, nr, nc, on),
    // properties, cache, lock
    propGet: (k) => propGet(k), propSet: (k, v) => propSet(k, v), propDel: (k) => { q('DELETE FROM props WHERE k=?').run(k); },
    propAll: () => JSON.stringify(propAll()),
    propSetMany: (json, delOthers) => tx(() => { if (delOthers) q('DELETE FROM props').run(); for (const [k, v] of Object.entries(JSON.parse(json))) propSet(k, v); }),
    propDelAll: () => { q('DELETE FROM props').run(); },
    cacheGet: (k) => { const r = q('SELECT v, exp FROM cache WHERE k=?').get(k); return r && r.exp > Date.now() ? r.v : null; },
    cachePut: (k, v, ttl) => { q('INSERT INTO cache(k,v,exp) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, exp=excluded.exp').run(k, v, Date.now() + ttl * 1000); },
    cacheDel: (k) => { q('DELETE FROM cache WHERE k=?').run(k); },
    lockTry: (ms) => lockTry(execId, ms), lockRelease: () => lockRelease(execId),
    // network, crypto, time
    fetch: (json) => JSON.stringify(fetchReq(JSON.parse(json), execId)),
    fetchB64: (id) => (fetched.get(id) || Buffer.alloc(0)).toString('base64'),
    fetchText: (id, cs) => (fetched.get(id) || Buffer.alloc(0)).toString(csName(cs)),
    digest: (alg, b64) => { const a = DIG[alg]; if (!a) throw new Error('Digest ' + alg + ' not available'); return crypto.createHash(a).update(Buffer.from(b64, 'base64')).digest('base64'); },
    hmac: (alg, b64, keyB64) => crypto.createHmac(MAC[alg] || 'sha256', Buffer.from(keyB64, 'base64')).update(Buffer.from(b64, 'base64')).digest('base64'),
    bytesToB64: (json) => Buffer.from(JSON.parse(json).map(b => b & 255)).toString('base64'),
    b64ToBytes: (b64) => JSON.stringify(signed(Buffer.from(b64, 'base64'))),
    strToB64: (s, cs) => Buffer.from(s, csName(cs)).toString('base64'),
    b64ToStr: (b64, cs) => Buffer.from(b64, 'base64').toString(csName(cs)),
    gzip: (b64) => zlib.gzipSync(Buffer.from(b64, 'base64')).toString('base64'),
    gunzip: (b64) => zlib.gunzipSync(Buffer.from(b64, 'base64')).toString('base64'),
    sleep: (ms) => sleep(ms), uuid: () => crypto.randomUUID(),
    // triggers, mail
    trigCreate: (json) => JSON.stringify(trigCreate(JSON.parse(json))),
    trigList: () => JSON.stringify(q('SELECT id, fn FROM triggers ORDER BY created').all()),
    trigDelete: (id) => { q('DELETE FROM triggers WHERE id=?').run(id); },
    mail: (json) => JSON.stringify(mail(JSON.parse(json))),
    pushPublic: () => vapidKeys().pub,
    push: (json) => JSON.stringify(pushSend(JSON.parse(json), execId))
  };
}
function endExecution(execId) { for (const k of fetched.keys()) if (k.startsWith(execId + ':')) fetched.delete(k); try { lockRelease(execId); } catch (e) { } }

module.exports = { pushEncrypt, vapidJwt, open, q, tx, meta, mode, bridge, endExecution, coerce, cellsSet, sheetExists, sheetCreate, lastRow, propGet, propSet, propAll, nextRun, fetchReq, sleep, DATA, APP, watchBlocks, tzOffsetMin, londonMs };
