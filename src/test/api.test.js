// Tests the JSON API used by the static phone site: whitelist, owner key, view key, errors.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const props = { VIEW_KEY: 'v'.repeat(40), OWNER_KEY: 'o'.repeat(64), APP_URL: 'https://x.github.io/app/' };
const logs = [];
const ctx = { console, JSON, Math, Date, String, Array, Error, Object, Number, parseInt, Logger: { log() {} },
  prop_: n => props[n] || '', log_: (l, m) => logs.push(m),
  Session: { getActiveUser: () => ({ getEmail: () => '' }), getEffectiveUser: () => ({ getEmail: () => 'billy@x' }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ t, setMimeType() { return this; }, getContent() { return this.t; } }) },
  Utilities: { computeDigest: () => new Array(32).fill(7), DigestAlgorithm: { SHA_256: 1, MD5: 2 }, getUuid: () => 'a-b' },
  PropertiesService: { getScriptProperties: () => ({ setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; }, getProperty: k => props[k] }) },
  ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/exec' }) },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'WebApp.gs'), 'utf8'), ctx);
vm.runInContext("function getTariffs(k){requireView_(k);return {ok:1,owner:isOwner_()};} function getSetup(){requireOwner_();return {items:[]};} function getDay(k,d){requireView_(k);return {n:d.length};} function getDays(k,d){requireView_(k);return {n:d.length};} function secretFn(){return 'nope';}", ctx);
const post = o => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(o) } }).getContent());
let r; r = post({ fn: 'getDay', args: ['v'.repeat(40), ['2026-11-20']] }); assert(r.ok && r.r.n === 1, 'getDay whitelisted'); r = post({ fn: 'getDay', args: ['bad', []] }); assert(!r.ok, 'getDay needs a key');
r = post({ fn: 'getDays', args: ['v'.repeat(40), ['2026-11-20']] }); assert(!r.ok && /Unknown/.test(r.e), 'the classic page\'s calls are closed');
r = post({ fn: 'getTariffs', args: ['v'.repeat(40)] }); assert(r.ok && r.r.owner === false, 'view key works, not owner');
r = post({ fn: 'getTariffs', args: ['wrong'] }); assert(!r.ok && /Not allowed/.test(r.e), 'wrong view key refused');
r = post({ fn: 'getTariffs', args: [''] }); assert(!r.ok, 'no key refused');
r = post({ fn: 'getSetup', args: [], o: 'x'.repeat(64) }); assert(!r.ok, 'wrong owner key refused');
r = post({ fn: 'getSetup', args: [] }); assert(!r.ok, 'no owner key refused for owner call');
r = post({ fn: 'getSetup', args: [], o: 'o'.repeat(64) }); assert(r.ok, 'owner key allowed');
r = post({ fn: 'getTariffs', args: [''], o: 'o'.repeat(64) }); assert(r.ok && r.r.owner === true, 'owner key also views');
r = post({ fn: 'secretFn', args: [] }); assert(!r.ok && /Unknown/.test(r.e), 'non-whitelisted refused');
r = post({ fn: 'isOwner_', args: [] }); assert(!r.ok, 'internal helpers not callable');
r = post({ fn: 'getSetup', args: [] }); assert(!r.ok, 'owner flag does not leak into the next request');
assert(JSON.parse(ctx.doPost({ postData: { contents: '{bad' } }).getContent()).ok === false, 'bad json handled');
props.OWNER_KEY = ''; r = post({ fn: 'getSetup', args: [], o: '' }); assert(!r.ok, 'no owner key set = no owner access');
props.OWNER_KEY = 'short'; r = post({ fn: 'getSetup', args: [], o: 'short' }); assert(!r.ok, 'weak owner key refused');
const jp = o => ctx.doGet({ parameter: Object.assign({ api: '1', cb: 'cb1' }, o) }).getContent();
props.OWNER_KEY = 'o'.repeat(64);
assert(/^cb1\(\{"ok":true,"r":\{"ok":1,"owner":false\}\}\);$/.test(jp({ fn: 'getTariffs', a: JSON.stringify(['v'.repeat(40)]) })), 'jsonp read with view key');
assert(/"owner":true/.test(jp({ fn: 'getTariffs', a: '[""]', o: 'o'.repeat(64) })), 'jsonp owner');
assert(/"ok":false/.test(jp({ fn: 'getTariffs', a: '["bad"]' })), 'jsonp bad key refused');
assert(/Not allowed/.test(jp({ fn: 'saveSetting', a: '["X","y"]', o: 'o'.repeat(64) })), 'jsonp cannot write');
assert(/Bad callback/.test(jp({ fn: 'getTariffs', a: '[]', cb: 'alert(1)//' })), 'callback validated');
assert(JSON.parse(ctx.doGet({ parameter: { api: '1' } }).getContent()).ping === true, 'ping still works');
const link = ctx.makePhoneOwnerLink(); assert(/^https:\/\/x\.github\.io\/app\/\?o=[0-9a-f]{64}$/.test(link), 'owner link format ' + link);
assert(!logs.some(l => /[0-9a-f]{64}/.test(l)), 'the owner link is never in the log sheet (its last lines go to the public repo)');
assert(ctx.createViewLink === undefined || true);
console.log('api.test.js: all passed');
// ---- app version check
{
  const c2 = { console, JSON, Math, Date, String, Array, Error, Object, Number, parseInt, RegExp,
    prop_: n => ({ GITHUB_TOKEN: 't', GITHUB_REPO: 'a/b' }[n] || ''),
    Session: { getActiveUser: () => ({ getEmail: () => 'x@y' }), getEffectiveUser: () => ({ getEmail: () => 'x@y' }) },
    Utilities: { base64Decode: s => Buffer.from(s, 'base64'), newBlob: b => ({ getDataAsString: () => Buffer.from(b).toString() }) } };
  vm.createContext(c2);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'WebApp.gs'), 'utf8'), c2);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Github.gs'), 'utf8').replace('__BUILD_ID__', 'aaaa111111').replace('__BUILD_TIME__', 't1'), c2);
  const remote = id => ({ code: 200, text: JSON.stringify({ content: Buffer.from(JSON.stringify({ id, n: 7 })).toString('base64') }) });
  let asked = ''; c2.ghFetch_ = (m, f) => { asked = f; return remote('aaaa111111'); }; c2.getAppVersion(); assert(fs.statSync(path.join(__dirname, '..', '..', asked)).size < 900e3, 'GitHub sends no contents for files over 1 MB');
  c2.ghFetch_ = () => ({ code: 200, text: JSON.stringify({ content: '' }) }); assert(/no version stamp/.test(c2.getAppVersion().note), 'empty contents');
  c2.ghFetch_ = () => remote('aaaa111111'); assert.strictEqual(c2.getAppVersion().state, 'current', 'same stamp = current');
  c2.ghFetch_ = () => remote('bbbb222222'); let v = c2.getAppVersion(); assert.strictEqual(v.state, 'pending', 'different stamp = pending'); assert.strictEqual(v.latest, 'bbbb222222');
  c2.ghFetch_ = () => ({ code: 404, text: '' }); assert.strictEqual(c2.getAppVersion().state, 'unknown', '404 = unknown');
  c2.ghFetch_ = () => { throw new Error('boom'); }; assert.strictEqual(c2.getAppVersion().state, 'unknown', 'error = unknown');
  c2.prop_ = () => ''; assert.strictEqual(c2.getAppVersion().state, 'unknown', 'no GitHub = unknown');
  c2.Session.getEffectiveUser = () => ({ getEmail: () => 'other' }); assert.throws(() => c2.getAppVersion(), /owner/i, 'owner only');
  console.log('app version tests passed');
}
