/*
 * run.js - runs one app function the way Apps Script does: a fresh sandbox per execution, with the app's code (Code.gs) and the
 * Apps Script services (gas-shim.js) loaded into it. Nothing carries over between executions except what the app stores.
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), { threadId, Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const host = require('./host');

let compiled = null, compiledKey = '';
function script() {
  const codeF = path.join(host.APP, 'Code.gs'), shimF = path.join(__dirname, 'gas-shim.js');
  const key = [codeF, shimF].map(f => fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0).join('|');
  if (compiled && key === compiledKey) return compiled;
  if (!fs.existsSync(codeF)) throw new Error('The app code is not installed yet');
  const src = fs.readFileSync(shimF, 'utf8') + '\n;\n' + fs.readFileSync(codeF, 'utf8') + '\n;\nthis.__done = true;';
  compiled = new vm.Script(src, { filename: 'Code.gs' }); compiledKey = key;
  return compiled;
}

let seq = 0;
/** Run fnName(args) in a fresh sandbox. Returns { ok, out (JSON string from __serverOut), ms, logs, error }. */
function exec(fnName, args, opts) {
  opts = opts || {};
  const execId = process.pid + '.' + threadId + '-' + (++seq) + '-' + Date.now(), logs = [], t0 = Date.now();
  const env = { url: host.meta('public_url') || '', ownerEmail: host.meta('owner_email') || '', mode: host.mode(), scriptId: host.meta('script_id') || 'campbell-solar' };
  const ctx = vm.createContext({ __host: host.bridge(execId, env, logs) });
  let ok = true, out = null, error = null;
  try {
    script().runInContext(ctx, { timeout: 60e3 });
    if (typeof ctx[fnName] !== 'function') throw new Error('Script function not found: ' + fnName);
    ctx.__argsJson = JSON.stringify(args || []);   // parsed inside the sandbox, so the arguments belong to the app's world
    out = new vm.Script('__serverOut(' + String(fnName).replace(/[^A-Za-z0-9_$]/g, '') + '.apply(null, JSON.parse(__argsJson)))').runInContext(ctx, { timeout: (opts.timeoutMin || 30) * 60e3 });
  } catch (e) {
    ok = false; error = (e && e.stack ? String(e.stack) : String(e)).split('\n').slice(0, 6).join('\n');
  } finally { host.endExecution(execId); }
  const ms = Date.now() - t0;
  try { host.q('INSERT INTO runlog(t,kind,fn,ms,ok,err) VALUES(?,?,?,?,?,?)').run(t0, opts.kind || 'call', fnName, ms, ok ? 1 : 0, error ? error.slice(0, 500) : null); } catch (e) { }
  return { ok, out, ms, logs, error };
}
/** For web requests: e is a plain object; the sandbox builds the event object itself so it belongs to the app's world. */
function execEvent(fnName, e, opts) { return exec(fnName, [e], opts); }

// ------------------------------------------------------------------ requests side by side (23 Dec 2026)
/*
 * Until now one slow request (opening the app cold, a question to Helm) held up everything else: the live figures, the gateway's readings and
 * every other phone. Now each web request runs in a worker thread, in one of three lanes:
 *   read  - two workers, for anything that only reads (get...);
 *   write - one worker, one at a time and in order, for everything that saves (the gateway's readings, Paid, settings, plugs);
 *   slow  - one worker, for the few long jobs a person starts (Ask Helm, tools in Settings, the tariff scan).
 * Each worker opens the same database (SQLite in WAL mode, already shared with the jobs process). A worker that dies or runs far past its time is
 * replaced; the request it had gets an error and the rest carry on. This lives in run.js because the updater copies a fixed list of files.
 */
/** Which lane a request belongs in, from its body (POST) or its address (GET). */
const SLOW = /^(askHelm|runSetupAction|tariffScanStart|tariffScanPoll|recheckDay|scoreToday|solisHistoryLoad)$/;
function laneOf(isPost, body, params) {
  if (!isPost) return params && params.presence ? 'write' : 'read';
  let b = null; try { b = JSON.parse(body || '{}'); } catch (e) { return 'read'; }   // the app answers 'Bad request' itself
  if (b.srv || b.gw) return 'write';
  const fn = String(b.fn || '');
  return SLOW.test(fn) ? 'slow' : /^get[A-Z]/.test(fn) ? 'read' : 'write';
}

function createPool(opts) {
  opts = opts || {};
  const sizes = Object.assign({ read: 2, write: 1, slow: 1 }, opts.sizes), file = opts.file || __filename, lanes = {};
  let seq = 0, closed = false;
  const bad = msg => ({ ok: false, out: null, ms: 0, error: msg });
  function start(L) {
    const w = { busy: null, timer: null, t: new Worker(file, { workerData: { campbellPool: true }, resourceLimits: { maxOldGenerationSizeMb: 512 } }) };
    const lost = why => { if (w.dead) return; w.dead = true; clearTimeout(w.timer); const j = w.busy; w.busy = null; L.workers = L.workers.filter(x => x !== w); if (j) j.done(bad(why)); if (!closed) { L.workers.push(start(L)); next(L); } };
    w.t.on('message', m => { if (w.dead || !w.busy || m.id !== w.busy.id) return; const j = w.busy; clearTimeout(w.timer); w.busy = null; j.done(m.r); next(L); });
    w.t.on('error', e => lost('worker stopped: ' + (e && e.message)));
    w.t.on('exit', () => lost('worker stopped'));
    w.lost = lost; return w;
  }
  function next(L) {
    while (L.queue.length) {
      const w = L.workers.find(x => !x.busy && !x.dead); if (!w) return;
      const j = L.queue.shift(); w.busy = j; j.waited = Date.now() - j.t;
      w.timer = setTimeout(() => { const t = w.t; w.lost('took too long'); t.terminate(); }, ((j.opts && j.opts.timeoutMin) || 6) * 60e3 + (opts.graceMs === undefined ? 30e3 : opts.graceMs));
      w.t.postMessage({ id: j.id, fn: j.fn, args: j.args, opts: j.opts });
    }
  }
  Object.keys(sizes).forEach(k => { const L = lanes[k] = { queue: [], workers: [] }; for (let i = 0; i < sizes[k]; i++) L.workers.push(start(L)); });
  return {
    /** Runs fn(args) in a lane; resolves with run.exec's answer { ok, out, ms, error } (never rejects). */
    exec: (lane, fn, args, o) => new Promise(done => { const L = lanes[lane] || lanes.read; if (L.queue.length >= 200) return done(bad('too busy')); L.queue.push({ id: ++seq, fn, args, opts: o, done, t: Date.now() }); next(L); }),
    state: () => Object.keys(lanes).reduce((m, k) => { m[k] = { queued: lanes[k].queue.length, busy: lanes[k].workers.filter(w => w.busy).length }; return m; }, {}),
    close: () => { closed = true; Object.values(lanes).forEach(L => L.workers.forEach(w => { w.dead = true; clearTimeout(w.timer); w.t.terminate(); })); }
  };
}

if (!isMainThread && parentPort && workerData && workerData.campbellPool) {
  host.open();
  parentPort.on('message', m => { let r; try { r = exec(m.fn, m.args, m.opts); } catch (e) { r = { ok: false, out: null, ms: 0, error: String(e && e.message || e) }; } parentPort.postMessage({ id: m.id, r: { ok: r.ok, out: r.out, ms: r.ms, error: r.error } }); });
}

module.exports = { exec, execEvent, createPool, laneOf };
