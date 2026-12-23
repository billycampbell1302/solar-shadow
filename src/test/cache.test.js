// Tests the fast-copy layer: pieces stored/dropped, finished days kept, today refreshed, history fill invalidates, recheck, boot.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const store = {}; let clock = Date.UTC(2026, 10, 25, 14, 0), builds = 0, sheetPacks = {}, owner = true, filled = {};
const ctx = { onServer_: () => false, console, JSON, Math, Date: class extends Date { constructor(...a) { super(...(a.length ? a : [clock])); } static now() { return clock; } }, String, Array, Error, Object, Number, parseInt, RegExp,
  CacheService: { getScriptCache: () => ({ get: k => store[k] === undefined ? null : store[k], getAll: ks => { const o = {}; ks.forEach(k => { if (store[k] !== undefined) o[k] = store[k]; }); return o; }, putAll: m => Object.assign(store, m), removeAll: ks => ks.forEach(k => delete store[k]) }) },
  CONFIG: { tariffs: [{ from: '2026-10-29' }], tz: 'Europe/London' },
  prop_: (n, d) => n === 'HIST_FILLED' ? JSON.stringify(filled) : (d || ''),
  localDate_: ms => new Date(ms).toISOString().slice(0, 10),
  dayStartMs_: d => Date.parse(d + 'T00:00:00Z'), nextDayStartMs_: ms => ms + 86400e3,
  requireView_() {}, requireOwner_() { if (!owner) throw new Error('Only the owner can do that'); },
  getDashboard: () => ({ d: 1 }),
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'WebApp.gs'), 'utf8').replace(/^function requireView_.*$/m, '').replace(/^function requireOwner_.*$/m, ''), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Day.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'HelmReal.gs'), 'utf8'), ctx);
// the sheet layer, faked: rows keyed by date with a made time
vm.runInContext(`var __rows = {};
function dayCacheGet_(d) { var r = __rows[d]; return r ? { row: 2, made: r.made, pack: JSON.parse(r.json) } : null; }
function dayCachePut_(d, now, pack) { __rows[d] = { made: now, json: JSON.stringify(pack) }; }
ctx_build = null;
function sheet_() { var ks = Object.keys(__rows); return { getLastRow: () => ks.length + 1, getRange: (r, c, n) => ({ getValues: () => ks.map(k => [k]), setValue: v => { __rows[ks[r - 2]].made = v; } }) }; }`, ctx);
ctx.dashboardBuild_ = () => ({ d: 1 });
ctx.dayPackBuild_ = (d, now) => { builds++; return { date: d, coverage: 0.6, startMs: 0 }; };
const ok = (c, m) => { assert(c, m); console.log('ok ', m); };
let p = ctx.dayGetCore_('2026-11-24'); ok(builds === 1 && p.coverage === 0.6, 'finished day built once');
p = ctx.dayGetCore_('2026-11-24'); ok(builds === 1, 'second request comes from the fast copy');
p = ctx.getDays('', ['2026-11-24', '2026-11-23']); ok(builds === 2 && Object.keys(p).length === 2, 'batch builds only the missing day');
p = ctx.dayGetCore_(null); ok(builds === 3 && p.date === '2026-11-25' && p.maxDate === '2026-11-25', 'today built');
clock += 4 * 60e3; ctx.dayGetCore_(null); ok(builds === 3, 'today kept for 4 minutes');
clock += 27 * 60e3; ctx.dayGetCore_(null); ok(builds === 4, 'today rebuilt after 30 minutes (DAYPACK_TODAY_MS, 3 Dec)');
// history fill makes an older picture stale
filled['2026-11-24'] = clock + 1000; clock += 2000; ctx.dayGetCore_('2026-11-24'); ok(builds === 5, 'a picture made before a history fill is rebuilt');
ctx.dayGetCore_('2026-11-24'); ok(builds === 5, '... and then kept');
// recheck
owner = false; assert.throws(() => ctx.recheckDay('', '2026-11-24'), /owner/); ok(true, 'recheck is owner only'); owner = true;
assert.throws(() => ctx.recheckDay('', 'nope'), /day/); ok(true, 'recheck needs a date');
const b0 = builds; const r = ctx.recheckDay('', '2026-11-24'); ok(builds === b0 + 1 && /60%/.test(r.recheck), 'recheck rebuilds and reports coverage');
// boot
const bt = ctx.getBoot(''); ok(bt.dash.d === 1 && bt.day.date === '2026-11-25', 'boot gives dashboard and today');
// big values are split and dropped cleanly
ctx.cachePutBig_('x', { a: 'y'.repeat(90000) }, 60); ok(ctx.cacheGetBig_('x').a.length === 90000 && store.x_n === '3', 'big value in pieces');
ctx.cacheDropBig_('x'); ok(ctx.cacheGetBig_('x') === null && !Object.keys(store).some(k => /^x_/.test(k)), 'dropped completely');
console.log('cache.test.js: all passed');
