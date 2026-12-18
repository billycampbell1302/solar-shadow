/*
 * web.js - the app's web address on the server: the same doGet/doPost the Apps Script web app answers, plus a setup page.
 * Listens on 127.0.0.1 only; Caddy in front gives it HTTPS at https://dad-<ip>.sslip.io.
 */
'use strict';
const http = require('http'), crypto = require('crypto');
const host = require('./host'), run = require('./run');
const PORT = +(process.env.CS_PORT || 8081);
host.open();

function code() { const k = host.meta('key'); return k ? crypto.createHash('sha256').update(k).digest('hex').slice(0, 6).toUpperCase() : '------'; }
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function setupPage() {
  const m = host.mode(), imp = host.meta('import_state') || '';
  const msg = m === 'setup' ? 'Waiting to be connected. In Solar Shadow, open Settings and press <b>Connect the server</b>, then check this code matches.' : 'Connected. ' + esc(imp);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>campbell-solar</title>
<style>body{font:17px/1.5 system-ui,sans-serif;margin:0;padding:32px 24px;background:#0f1720;color:#e6edf3}h1{font-size:20px;margin:0 0 16px}.c{font:600 44px ui-monospace,monospace;letter-spacing:.12em;margin:12px 0 20px;color:#7ee2b8}p{max-width:34em;color:#b7c3cf}</style></head>
<body><h1>Dad's Solar Shadow server</h1><div>Connection code</div><div class="c">${code()}</div><p>${msg}</p></body></html>`;
}

function eventOf(u, body, type) {
  const parameter = {}, parameters = {};
  for (const [k, v] of u.searchParams) { if (!(k in parameter)) parameter[k] = v; (parameters[k] = parameters[k] || []).push(v); }
  const e = { parameter, parameters, queryString: u.search.slice(1), contextPath: '', pathInfo: u.pathname.replace(/^\/+/, '').replace(/^api\/?/, ''), contentLength: body ? Buffer.byteLength(body) : -1 };
  if (body !== null) e.postData = { contents: body, type: type || 'text/plain', length: Buffer.byteLength(body), name: 'postData' };
  return e;
}
function send(res, status, type, body, extra) {
  res.writeHead(status, Object.assign({ 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, extra || {}));
  res.end(body);
}
function htmlDoc(o) {
  const head = '<meta charset="utf-8"><title>' + esc(o.title || '') + '</title>' + (o.meta || []).map(m => '<meta name="' + esc(m[0]) + '" content="' + esc(m[1]) + '">').join('');
  return /<head[^>]*>/i.test(o.body) ? o.body.replace(/<head[^>]*>/i, h => h + head) : '<!DOCTYPE html><html><head>' + head + '</head><body>' + o.body + '</body></html>';
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') return send(res, 204, 'text/plain', '', { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' });
  if (u.pathname === '/health') return send(res, 200, 'application/json', JSON.stringify({ ok: true, mode: host.mode(), build: host.meta('build') || null, at: new Date().toISOString() }));
  const ready = host.mode() !== 'setup' && host.meta('app_ready') === '1';
  if (u.pathname === '/setup' || (!ready && req.method === 'GET')) return send(res, 200, 'text/html; charset=utf-8', setupPage());
  let body = '', size = 0;
  req.on('data', c => { size += c.length; if (size > 20e6) { req.destroy(); return; } body += c; });
  req.on('end', () => {
    if (!ready) return send(res, 503, 'application/json', JSON.stringify({ ok: false, e: 'This server is still being set up' }));
    const isPost = req.method === 'POST';
    const r = run.execEvent(isPost ? 'doPost' : 'doGet', eventOf(u, isPost ? body : null, req.headers['content-type']), { kind: isPost ? 'post' : 'get', timeoutMin: 6 });
    if (!r.ok) {
      console.error((isPost ? 'doPost' : 'doGet') + ' failed: ' + r.error);
      return isPost ? send(res, 200, 'application/json', JSON.stringify({ ok: false, e: 'Server error' })) : send(res, 500, 'text/html; charset=utf-8', '<p>Sorry, something went wrong.</p>');
    }
    let o; try { o = JSON.parse(r.out); } catch (e) { o = { kind: 'value', body: null }; }
    if (o.kind === 'text') return send(res, 200, (o.mime || 'text/plain') + '; charset=utf-8', o.body);
    if (o.kind === 'html') return send(res, 200, 'text/html; charset=utf-8', htmlDoc(o));
    return send(res, 200, 'application/json', JSON.stringify(o.body));
  });
}).listen(PORT, '127.0.0.1', () => console.log('campbell-solar web on 127.0.0.1:' + PORT));
