/*
 * jobs.js - the server's background side (from 18 Dec 2026):
 *   1. Joining: asks Solar Shadow (Apps Script) to be connected; Billy presses "Connect the server" and checks the code.
 *   2. Copying: once connected, copies every sheet and setting across from Apps Script, then runs the app in watch-only mode.
 *   3. Running: the app's own timed jobs (installTriggers' schedule), one at a time, like Apps Script's triggers.
 *   4. Reporting: every 15 minutes a health report goes to live/server.json in the app's GitHub repo, so progress can be checked remotely.
 *   5. Commands: instructions pushed to ops/server-cmd.json in that repo are carried out (update, restart, re-copy, run a function,
 *      read-only database queries, mode changes, shell), and the result goes to live/server-cmd-result.json. Nobody needs to log in.
 */
'use strict';
const crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path');
const { execFile, execFileSync } = require('child_process');
const host = require('./host'), run = require('./run');
const BASE = 'https://billycampbell1302.github.io/solar-shadow-web';
host.open();

function log(s) { console.log(new Date().toISOString().slice(11, 19) + ' ' + s); }
function key() { let k = host.meta('key'); if (!k) { k = crypto.randomBytes(24).toString('hex'); host.meta('key', k); } return k; }
function code() { return crypto.createHash('sha256').update(key()).digest('hex').slice(0, 6).toUpperCase(); }
async function appsUrl() {
  let u = host.meta('apps_url');
  if (!u) { const t = await (await fetch(BASE + '/config.js', { cache: 'no-store' })).text(); const m = /execUrl:\s*'([^']+)'/.exec(t); if (m) { u = m[1]; host.meta('apps_url', u); } }
  return u;
}
async function apps(body, timeoutMs) {
  const u = await appsUrl(); if (!u) throw new Error('No Apps Script address');
  const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(Object.assign({ k: key() }, body)), redirect: 'follow', signal: AbortSignal.timeout(timeoutMs || 120e3) });
  const t = await r.text(); try { return JSON.parse(t); } catch (e) { throw new Error('Apps Script answered ' + r.status + ': ' + t.slice(0, 120)); }
}

// ------------------------------------------------------------------ 1. joining
async function join() {
  const r = await apps({ srv: 'join', host: host.meta('public_url') || '', code: code() }, 60e3);
  if (r.approved) { log('connected'); host.meta('mode', 'copying'); return true; }
  host.meta('join_state', r.pending ? 'waiting for Connect the server' : (r.e || 'refused'));
  return false;
}

// ------------------------------------------------------------------ 2. copying everything from Apps Script
async function copyAll() {
  host.meta('import_state', 'Copying the app\'s data from Google...');
  const list = await apps({ srv: 'export', what: 'list' }, 120e3);
  if (!list.ok) throw new Error('List failed: ' + (list.e || ''));
  const db = host.open();
  // 18 Dec 2026: what the server makes itself is kept, not replaced by Google's copy: the gateway's minutes (Google keeps only 14 days of them),
  // the phones signed up for notifications and Helm's 5-minute record, and the settings that go with them.
  const KEEP_SHEETS = ['LocalMin', 'GatewayNet', 'PushSubs', 'HelmVsInverter', 'Battery2', 'BrightDays', 'DataChecks', 'PvMorning', 'LoadMorning', 'ChristmasDays'], KEEP_PROPS = ['NOTIFY_STATE', 'HELM_REPLAN', 'LOCAL_READING', 'LOCAL_LAST_T', 'LOCAL_NET', 'LOCAL_SETTINGS', 'MONEY_MONTHS', 'PV_MORNING'];
  const kept = {}; for (const n of KEEP_SHEETS) { const rows = db.prepare('SELECT r, v FROM cells WHERE sheet=? ORDER BY r').all(n); if (rows.length > 1) kept[n] = rows; }
  const keptProps = {}; for (const k of KEEP_PROPS) { const v = host.propGet(k); if (v !== null && v !== undefined) keptProps[k] = v; }
  db.exec('DELETE FROM sheets; DELETE FROM cells; DELETE FROM textfmt;');
  let id = 0, rowsDone = 0;
  for (const [n, rows] of Object.entries(kept)) {
    db.prepare('INSERT INTO sheets(name,id,created) VALUES(?,?,?)').run(n, ++id, Date.now());
    host.tx(() => { const ins = db.prepare('INSERT INTO cells(sheet,r,v) VALUES(?,?,?)'); rows.forEach(x => ins.run(n, x.r, x.v)); });
  }
  for (const s of list.sheets) {
    if (kept[s.name]) continue;
    db.prepare('INSERT INTO sheets(name,id,created) VALUES(?,?,?)').run(s.name, ++id, Date.now());
    const per = Math.max(100, Math.min(5000, Math.floor(1.5e6 / Math.max(1, s.bytesPerRow || (s.cols * 30)))));
    for (let from = 1; from <= s.rows; from += per) {
      const n = Math.min(per, s.rows - from + 1);
      let part = null;
      for (let tries = 0; tries < 4 && !part; tries++) { try { part = await apps({ srv: 'export', what: 'sheet', name: s.name, from, n }, 300e3); if (!part.ok) throw new Error(part.e); } catch (e) { part = null; log('retry ' + s.name + ' ' + from + ': ' + e.message); await new Promise(r => setTimeout(r, 5000)); } }
      if (!part) throw new Error('Could not copy ' + s.name + ' from row ' + from);
      host.tx(() => { const ins = db.prepare('INSERT INTO cells(sheet,r,v) VALUES(?,?,?) ON CONFLICT(sheet,r) DO UPDATE SET v=excluded.v'); part.rows.forEach((row, i) => { let e = row.length; while (e > 0 && row[e - 1] === '') e--; if (e) ins.run(s.name, from + i, JSON.stringify(row.slice(0, e))); }); });
      rowsDone += n; host.meta('import_state', 'Copying: ' + s.name + ' (' + rowsDone + ' rows so far)');
    }
  }
  const p = await apps({ srv: 'export', what: 'props' }, 120e3);
  if (!p.ok) throw new Error('Settings copy failed: ' + (p.e || ''));
  host.tx(() => { db.exec('DELETE FROM props'); const ins = db.prepare('INSERT INTO props(k,v) VALUES(?,?)'); for (const [k, v] of Object.entries(p.props)) ins.run(k, String(v)); });
  if (Object.keys(kept).length) for (const [k, v] of Object.entries(keptProps)) host.propSet(k, v);   // with the server's own minutes, its own pointers to them
  else for (const k of ['NOTIFY_STATE', 'HELM_REPLAN']) if (keptProps[k] !== undefined) host.propSet(k, keptProps[k]);
  if (p.ownerEmail) host.meta('owner_email', p.ownerEmail);
  host.propSet('SRV_SELF_KEY', key()); host.propSet('SRV_APPS_URL', await appsUrl());   // the Settings buttons on this server forward to Apps Script
  host.meta('copied_at', new Date().toISOString()); host.meta('copied_rows', rowsDone);
  host.meta('import_state', 'Copied ' + rowsDone + ' rows from ' + list.sheets.length + ' sheets and ' + Object.keys(p.props).length + ' settings at ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC');
  log(host.meta('import_state'));
}

// ------------------------------------------------------------------ 3. the app's timed jobs
function runDue() {
  const now = Date.now(), t = host.q('SELECT * FROM triggers WHERE next<=? ORDER BY next LIMIT 1').get(now);
  if (!t) return false;
  const spec = JSON.parse(t.spec);
  // move the schedule on first, so a job that crashes the process doesn't run again straight away
  if (spec.type === 'once') host.q('DELETE FROM triggers WHERE id=?').run(t.id);
  else host.q('UPDATE triggers SET next=? WHERE id=?').run(host.nextRun(spec, Math.max(now, t.next)), t.id);
  const r = run.exec(t.fn, [{ triggerUid: t.id, authMode: 'FULL' }], { kind: 'trigger', timeoutMin: 30 });
  if (spec.type !== 'once') host.q('UPDATE triggers SET last=?, lastMs=?, lastErr=? WHERE id=?').run(now, r.ms, r.ok ? null : String(r.error).slice(0, 500), t.id);
  log(t.fn + (r.ok ? ' ok ' : ' FAILED ') + r.ms + 'ms' + (r.ok ? '' : ': ' + String(r.error).split('\n')[0]));
  return true;
}

// ------------------------------------------------------------------ 4/5. GitHub: health report and commands
function gh() { return { token: host.propGet('GITHUB_TOKEN'), repo: host.propGet('GITHUB_REPO') }; }
async function ghReq(method, p, body) {
  const g = gh(); if (!g.token || !g.repo) throw new Error('No GitHub access yet');
  const r = await fetch('https://api.github.com/repos/' + g.repo + '/contents/' + p, { method, headers: { Authorization: 'Bearer ' + g.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'campbell-solar' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60e3) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
async function ghWrite(p, obj, msg) {
  const cur = await ghReq('GET', p), sha = cur.status === 200 && cur.json ? cur.json.sha : undefined;
  const r = await ghReq('PUT', p, { message: msg, content: Buffer.from(JSON.stringify(obj, null, 1)).toString('base64'), sha });
  if (r.status >= 300) throw new Error('GitHub write ' + p + ' ' + r.status);
}
// this file goes to the public repo: blank anything that looks like a key, a link's query string or an email address (23 Dec 2026)
const clean = s => String(s).replace(/([?#&](?:o|k|token|key)=)[^\s&"']+/gi, '$1[hidden]').replace(/\b[0-9a-f]{24,}\b/gi, '[hidden]').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]');
function report() {
  const q = host.q, now = Date.now(), hour = now - 3600e3, day = now - 86400e3;
  const lastLog = (() => { try { const lr = q("SELECT MAX(r) m FROM cells WHERE sheet='Log'").get().m; return q("SELECT v FROM cells WHERE sheet='Log' AND r>? ORDER BY r").all(Math.max(0, lr - 25)).map(x => { const v = JSON.parse(x.v); return [v[0] && v[0].$d ? new Date(v[0].$d).toISOString() : v[0], v[1], clean(v[2]).slice(0, 200)]; }); } catch (e) { return []; } })();
  const lastReading = (() => { try { const lr = q("SELECT MAX(r) m FROM cells WHERE sheet='Readings'").get().m; const v = JSON.parse(q("SELECT v FROM cells WHERE sheet='Readings' AND r=?").get(lr).v); return [v[0] && v[0].$d ? new Date(v[0].$d).toISOString() : v[0]].concat(v.slice(1, 13)); } catch (e) { return null; } })();
  const runs = q('SELECT kind, fn, COUNT(*) n, SUM(ok=0) bad, ROUND(AVG(ms)) avgMs, MAX(ms) maxMs FROM runlog WHERE t>? GROUP BY kind, fn ORDER BY n DESC').all(day);
  const fails = q('SELECT t, fn, err FROM runlog WHERE ok=0 AND t>? ORDER BY t DESC LIMIT 10').all(day).map(r => [new Date(r.t).toISOString(), r.fn, r.err]);
  const blocked = q('SELECT method, url, COUNT(*) n, MAX(t) last FROM blocked WHERE t>? GROUP BY method, url ORDER BY n DESC LIMIT 20').all(day);
  let disk = null; try { disk = execFileSync('df', ['-h', host.DATA], { encoding: 'utf8' }).split('\n')[1]; } catch (e) { }
  return {
    at: new Date(now).toISOString(), mode: host.mode(), build: host.meta('build'), copied: host.meta('import_state'), host: os.hostname(), url: host.meta('public_url'),
    uptimeMin: Math.round(process.uptime() / 60), load: os.loadavg().map(x => Math.round(x * 100) / 100), memFreeMb: Math.round(os.freemem() / 1048576), disk,
    dbMb: (() => { try { return Math.round(fs.statSync(path.join(host.DATA, 'app.db')).size / 1048576); } catch (e) { return null; } })(),
    triggers: q('SELECT fn, next, last, lastMs, lastErr FROM triggers ORDER BY next').all().map(t => ({ fn: t.fn, next: new Date(t.next).toISOString(), last: t.last ? new Date(t.last).toISOString() : null, ms: t.lastMs, err: t.lastErr })),
    runsLastDay: runs, failuresLastDay: fails, blockedInWatchMode: blocked,
    lastReading, lastReadingProp: (() => { try { const lr = JSON.parse(host.propGet('LAST_READING')); return { time: lr.time, soc: lr.m && lr.m.socPct }; } catch (e) { return null; } })(),
    appLog: lastLog, liveSince: host.meta('live_since'),
    backup: (() => { try { return JSON.parse(host.meta('backup_last') || 'null'); } catch (e) { return null; } })(), backupError: host.meta('backup_err'), ownerKeySynced: host.meta('owner_key_synced') || null, githubJobs: host.propGet('RUNNER_STATE') || null,
    next: (() => { try { return JSON.parse(require('fs').readFileSync(host.DATA + '/next/status.json', 'utf8')); } catch (e) { return null; } })()   // the new app (app2/): counts and names only
  };
}
async function commands() {
  const r = await ghReq('GET', 'ops/server-cmd.json');
  if (r.status !== 200 || !r.json) return;
  let cmd; try { cmd = JSON.parse(Buffer.from(r.json.content, 'base64').toString('utf8')); } catch (e) { return; }
  if (!cmd || !cmd.id || cmd.id === host.meta('cmd_done')) return;
  host.meta('cmd_done', cmd.id);
  log('command ' + cmd.id + ': ' + cmd.do);
  let ok = true, out = null;
  try {
    if (cmd.do === 'update') { execFile('sudo', ['-n', '/bin/systemctl', 'start', 'campbell-update.service'], () => { }); out = 'update started'; }
    else if (cmd.do === 'restart') { out = 'restarting'; setTimeout(() => process.exit(0), 3000); }
    else if (cmd.do === 'copy') { await copyAll(); out = host.meta('import_state'); }
    else if (cmd.do === 'mode') { if (!/^(watch|live)$/.test(cmd.mode)) throw new Error('mode must be watch or live'); host.meta('mode', cmd.mode); out = 'mode ' + cmd.mode; }
    else if (cmd.do === 'run') { const x = run.exec(cmd.fn, cmd.args || [], { kind: 'command', timeoutMin: 30 }); ok = x.ok; out = { ms: x.ms, out: x.out && x.out.slice(0, 60000), error: x.error, logs: x.logs.slice(-50) }; }
    else if (cmd.do === 'sql') { if (!/^\s*(select|pragma|with)\b/i.test(cmd.sql)) throw new Error('read-only queries only'); out = host.q(cmd.sql).all().slice(0, 500); }
    else if (cmd.do === 'backup') { await backup(true); out = host.meta('backup_last'); }
    else if (cmd.do === 'triggers') { const x = run.exec('installTriggers', [], { kind: 'command' }); ok = x.ok; out = x.error || host.q('SELECT fn, next FROM triggers').all(); }
    else if (cmd.do === 'shell') { out = await new Promise(res => execFile('/bin/bash', ['-c', cmd.cmd], { timeout: 120e3, maxBuffer: 4 << 20 }, (e, so, se) => res({ code: e ? e.code : 0, stdout: String(so).slice(-60000), stderr: String(se).slice(-20000) }))); }
    else throw new Error('unknown command ' + cmd.do);
  } catch (e) { ok = false; out = String(e && e.stack || e).slice(0, 4000); }
  try { await ghWrite('live/server-cmd-result.json', { id: cmd.id, do: cmd.do, at: new Date().toISOString(), ok, out }, 'Server command ' + cmd.id); } catch (e) { log('result write failed: ' + e.message); }
}

// ------------------------------------------------------------------ the loop
let lastKeySync = 0, lastJoin = 0, lastReport = 0, lastCmd = 0, copyFailures = 0, lastState = 0, lastBackupTry = 0;

// ------------------------------------------------------------------ hand-over: Apps Script's button decides who is in charge
async function handover() {
  const st = await apps({ srv: 'export', what: 'state', url: host.meta('public_url') || '' }, 60e3); if (!st.ok) return;   // Google's side notes each call: it is how it knows this server is alive
  const m = host.mode();
  if (st.handedOver && m === 'watch') {
    log('handed over: copying the latest data and taking charge');
    host.meta('import_state', 'Taking over from Apps Script...');
    await copyAll();
    host.q('DELETE FROM triggers').run(); host.meta('triggers_installed', '0');
    host.meta('mode', 'live'); host.meta('live_since', new Date().toISOString());
  } else if (!st.handedOver && m === 'live') {
    log('handed back: Apps Script is in charge again, back to watch-only');
    host.meta('mode', 'watch'); host.q('DELETE FROM triggers').run(); host.meta('triggers_installed', '0');
  }
}

// ------------------------------------------------------------------ owner link (23 Dec 2026)
// A new owner link can only be made in Apps Script (makePhoneOwnerLink). The server copied the owner key once, at the hand-over, so a link
// made after that was refused here ('Not allowed'). Every 5 minutes the server takes Apps Script's current owner key. Only that one setting;
// the key itself is never logged or reported, only when it last changed.
async function ownerKeySync() {
  const p = await apps({ srv: 'export', what: 'props' }, 120e3); if (!p || !p.ok || !p.props) return;
  const want = p.props.OWNER_KEY ? String(p.props.OWNER_KEY) : '';
  if (want.length < 32 || host.propGet('OWNER_KEY') === want) return;
  host.propSet('OWNER_KEY', want); host.meta('owner_key_synced', new Date().toISOString());
  log('owner link: took the newer owner key from Apps Script');
}

// ------------------------------------------------------------------ nightly backup (from 18 Dec 2026)
// After 03:30 each night: a copy of the database WITHOUT any keys or passwords (the settings table is emptied; those stay in Apps Script),
// compressed and saved in the 'Backups' sheet of Dad's private Google spreadsheet (serverBackupSave_). The newest 3 are kept. Never on GitHub,
// because the app's repo is public. Restore: join the row's data cells, base64-decode, gunzip, put back as app.db, then 'copy' for the settings.
function londonNow() { const o = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).forEach(p => { o[p.type] = p.value; }); return { day: o.year + '-' + o.month + '-' + o.day, hm: +o.hour * 60 + +o.minute }; }
async function ghApi(method, url, body, headers) {
  const g = gh(); if (!g.token) throw new Error('No GitHub access yet');
  const r = await fetch(url.startsWith('http') ? url : 'https://api.github.com' + url, { method, headers: Object.assign({ Authorization: 'Bearer ' + g.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'campbell-solar' }, headers || {}), body, signal: AbortSignal.timeout(300e3) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { }
  return { status: r.status, json: j, text: t };
}
async function backup(force) {
  const ln = londonNow();
  if (!force && (host.meta('backup_day') === ln.day || ln.hm < 210)) return;
  const zlib = require('zlib'), { DatabaseSync } = require('node:sqlite'), tmp = path.join(os.tmpdir(), 'cs-backup.db');
  fs.rmSync(tmp, { force: true });
  host.open().exec("VACUUM INTO '" + tmp + "'");
  const b = new DatabaseSync(tmp); b.exec("DELETE FROM props; DELETE FROM cache; DELETE FROM locks; DELETE FROM meta WHERE k IN ('key'); VACUUM;"); b.close();
  const gz = zlib.gzipSync(fs.readFileSync(tmp), { level: 9 }); fs.rmSync(tmp, { force: true });
  const b64 = gz.toString('base64');
  const r = await apps({ srv: 'backup', day: ln.day, bytes: gz.length, b64 }, 300e3);
  if (!r.ok) throw new Error('Backup not saved: ' + (r.e || 'no answer'));
  host.meta('backup_day', ln.day); host.meta('backup_last', JSON.stringify({ day: ln.day, mb: Math.round(gz.length / 1048576 * 10) / 10, at: new Date().toISOString() })); host.meta('backup_err', null);
  log('backup ' + ln.day + ' ' + gz.length + ' bytes');
}
let lastBeat = 0;
async function loop() {
  for (;;) {
    const now = Date.now(), m = host.mode();
    if (now - lastBeat > 30e3) { lastBeat = now; try { host.meta('jobs_at', String(now)); } catch (e) { /* the next one */ } }   // read by /health
    try {
      if (m === 'setup') { if (now - lastJoin > 60e3) { lastJoin = now; await join().catch(e => { host.meta('join_state', e.message); log('join: ' + e.message); }); } }
      else if (m === 'copying') {
        try { await copyAll(); host.meta('mode', 'watch'); copyFailures = 0; execFile('sudo', ['-n', '/bin/systemctl', 'start', 'campbell-update.service'], () => { }); }
        catch (e) { copyFailures++; host.meta('import_state', 'Copy failed, retrying: ' + e.message); log('copy: ' + e.message); await new Promise(r => setTimeout(r, Math.min(600e3, 30e3 * copyFailures))); }
      } else {
        // the app's own schedule needs the app code: update.sh sets app_ready once Code.gs is built
        if (host.meta('app_ready') === '1') {
          if (!host.q('SELECT 1 FROM triggers LIMIT 1').get() && host.meta('triggers_installed') !== '1') { const x = run.exec('installTriggers', [], { kind: 'setup' }); host.meta('triggers_installed', x.ok ? '1' : '0'); log('installTriggers ' + (x.ok ? 'ok' : x.error)); }
          while (runDue()) { /* one at a time, until none are due */ }
        }
        if (now - lastState > 300e3) { lastState = now; await handover().catch(e => log('handover check: ' + e.message)); }
        if (now - lastKeySync > 300e3) { lastKeySync = now; await ownerKeySync().catch(e => log('owner key check: ' + e.message)); }
        if (now - lastBackupTry > 600e3) { lastBackupTry = now; await backup().catch(e => { host.meta('backup_err', e.message); log('backup: ' + e.message); }); }
        if (now - lastCmd > 120e3) { lastCmd = now; await commands().catch(e => log('commands: ' + e.message)); }
        if (now - lastReport > 900e3) { lastReport = now; await ghWrite('live/server.json', report(), 'Server health').catch(e => log('report: ' + e.message)); }
      }
    } catch (e) { log('loop: ' + (e && e.stack || e)); }
    await new Promise(r => setTimeout(r, 5000));
  }
}
key(); log('campbell-solar jobs starting, mode ' + host.mode() + ', code ' + code());
loop();
