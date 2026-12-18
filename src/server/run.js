/*
 * run.js - runs one app function the way Apps Script does: a fresh sandbox per execution, with the app's code (Code.gs) and the
 * Apps Script services (gas-shim.js) loaded into it. Nothing carries over between executions except what the app stores.
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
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
  const execId = process.pid + '-' + (++seq) + '-' + Date.now(), logs = [], t0 = Date.now();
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

module.exports = { exec, execEvent };
