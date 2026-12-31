// 23 Dec 2026: every script in the app's pages must at least parse. On 21 Dec an unescaped quote in one line of text stopped the whole
// page's script (the app showed nothing), and no other test reads the pages' own code.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
const pages = ['App.html', 'web/index.html', 'web/classic/index.html', 'web/next/index.html'].map(p => path.join(root, p)).filter(p => fs.existsSync(p));
let n = 0;
for (const p of pages) {
  const html = fs.readFileSync(p, 'utf8').replace(/<\?!?=?[\s\S]*?\?>/g, '0');   // Apps Script template tags stand in as a value
  const re = /<script(?![^>]*\bsrc=)(?![^>]*type="(?!text\/javascript|module)[^"]*")[^>]*>([\s\S]*?)<\/script>/gi;
  let m, i = 0;
  while ((m = re.exec(html))) { i++; try { new vm.Script(m[1], { filename: path.relative(root, p) + ' script ' + i }); n++; } catch (e) { assert.fail(path.relative(root, p) + ' script ' + i + ' does not parse: ' + e.message); } }
  assert.ok(i > 0, path.relative(root, p) + ' has no scripts');
}
{ // 24 Dec 2026: the classic page is gone. Its old address opens the app with the key kept, and every call the app makes is one the server answers
  assert.ok(!fs.existsSync(path.join(root, 'Index.html')), 'no classic page'); const app = fs.readFileSync(path.join(root, 'App.html'), 'utf8'), wa = fs.readFileSync(path.join(root, 'WebApp.gs'), 'utf8');
  assert.ok(!/ui=classic|classic\//.test(app), 'nothing links to it'); const api = [...wa.match(/var API_FUNCS_ = \[(.*?)\];/)[1].matchAll(/'(\w+)'/g)].map(m => m[1]);
  const asked = [...new Set([...app.matchAll(/\bgs\('(\w+)'/g)].map(m => m[1]))]; assert.ok(asked.length > 15); assert.deepStrictEqual(asked.filter(f => !api.includes(f)), [], 'the app asks for a call the server refuses');
  assert.deepStrictEqual(api.filter(f => !new RegExp('\\b' + f + '\\b').test(app)), [], 'a call is open that no page makes');
  const cl = path.join(root, 'web/classic/index.html'); if (fs.existsSync(cl)) assert.ok(/location\.replace\("\.\.\/" \+ location\.search \+ location\.hash\)/.test(fs.readFileSync(cl, 'utf8')) && fs.statSync(cl).size < 1000);
}
console.log('page scripts parse: ' + n + ' scripts in ' + pages.length + ' pages');

// 23 Dec 2026 review: faults that no other test would see
{
  const app = fs.readFileSync(path.join(root, 'App.html'), 'utf8'), css = app.slice(app.indexOf('<style>'), app.indexOf('</style>'));
  const defined = new Set([...css.matchAll(/--([a-z0-9-]+)\s*:/g)].map(m => m[1])), used = new Set([...app.matchAll(/var\(--([a-z0-9-]+)/g)].map(m => m[1]));
  assert.deepStrictEqual([...used].filter(v => !defined.has(v)), [], 'a colour is used that is not defined (Helm\'s savings had lost their green and red that way)');
  assert.ok(/\.scroll\s*\{[^}]*overflow-x:\s*auto/.test(css), 'wide tables scroll inside their card');
  assert.ok(!/totalP - \(LV\.exportP/.test(app), 'the day\'s total is already after export: it must not be taken off again');
  assert.ok(!/runs\.slice\(-1\)/.test(app), 'dishwasher runs are newest first');
  assert.strictEqual((app.match(/function ago\(/g) || []).length, 1, 'one ago()');
  // changes are sent once, and only to the system in charge; reads may fall back and be tried again
  const gs = app.slice(app.indexOf('  var KEPT = {};'), app.indexOf('  // ------------------------------------------------------------ state'));
  const run = (fn, answers) => new Promise(res => {
    const calls = [], w = { __API__: { url: 'https://google/exec', live: 'https://server', owner: 'k' } };
    const c = { window: w, JSON, Date, Error, String, clearTimeout: () => {}, setTimeout: (f, ms) => { if (ms < 5000) f(); return 0; }, localStorage: { getItem: () => null, setItem: () => {} }, srvLive: true,
      fetch: (u, o) => { calls.push(u); const a = answers.shift(); return a === 'down' ? Promise.reject(new Error('down')) : Promise.resolve({ text: () => Promise.resolve(JSON.stringify(a)) }); } };
    vm.createContext(c); vm.runInContext("function apiUrl(api, srv) { return api.live + '/'; }\n" + gs, c);
    c.gs(fn, [], r => res({ calls, r }), m => res({ calls, bad: m }));
  });
  (async () => {
    const pay = await run('zappiMarkPaid', ['down', { ok: true, r: 1 }, { ok: true, r: 1 }]);
    assert.ok(pay.calls.length === 1 && /may still have been saved/.test(pay.bad), 'a payment is sent once: ' + JSON.stringify(pay));
    const get = await run('getDay', ['down', 'down', { ok: true, r: 7 }]);
    assert.ok(get.r === 7 && get.calls.length === 3 && get.calls.every(u => u === 'https://server/'), 'a read is tried again, always on Dad\'s server, never the old Google copy: ' + JSON.stringify(get));
    { // 31 Dec 2026 (Billy: "I click it and they come back"): an answer asked for before a payment never replaces the one from after it, on screen or on the phone
      const box = {}, waiting = [], shown = [], c = { window: { __API__: { url: 'https://google/exec', live: 'https://server', owner: 'k' } }, JSON, Date, Error, String, clearTimeout: () => {}, setTimeout: () => 0,
        localStorage: { getItem: k => box[k] === undefined ? null : box[k], setItem: (k, v) => { box[k] = v; } }, fetch: () => new Promise(r => waiting.push(v => r({ text: () => Promise.resolve(JSON.stringify({ ok: true, r: v })) }))) };
      vm.createContext(c); vm.runInContext("function apiUrl(api) { return api.live + '/'; }\n" + gs, c); const tick = () => new Promise(r => setImmediate(r));
      c.gs('getCars', ['k'], r => shown.push(r)); c.gs('zappiMarkPaid', ['all'], r => { shown.push(r); c.keep('getCars', ['k'], r); });
      waiting[1]('paid'); await tick(); await tick(); waiting[0]('owed'); await tick(); await tick(); assert.deepStrictEqual(shown, ['paid'], 'the late answer from before the payment is ignored: ' + shown);
      c.gs('getCars', ['k'], r => shown.push(r)); assert.strictEqual(shown[1], 'paid', 'reopening shows the paid copy at once'); waiting[2]('next'); await tick(); await tick(); assert.strictEqual(shown[2], 'next', 'later answers are used as normal');
      assert.ok(/srvLive = true; try \{ srvLive = localStorage\.getItem\('srvLive'\) !== '0'/.test(app), 'Dad\'s server unless it says otherwise');
    }
    console.log('ok  page checks: colours defined, tables scroll, day totals right, changes sent once');
  })().catch(e => { console.error(e); process.exit(1); });
}
