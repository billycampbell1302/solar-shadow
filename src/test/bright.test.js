// Tests the Bright (Glowmarkt) smart-meter reader (Bright.gs): which readings are used, parsing, days, storing, backfill and the money merge.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const props = { BRIGHT_EMAIL: 'dad@example.com', BRIGHT_PASSWORD: 'x' }, sheets = {}, calls = [], logs = [];
function mkSheet(name) {
  const rows = sheets[name] = sheets[name] || [];
  return { getLastRow: () => rows.length, appendRow: r => rows.push(r),
    getRange: (r0, c0, nr, nc) => ({ setValues: v => { v.forEach((row, i) => { rows[r0 - 1 + i] = row; }); }, getValues: () => rows.slice(r0 - 1, r0 - 1 + nr).map(r => r.slice(0, nc)) }) };
}
const DAY = 86400e3, T0 = Date.parse('2026-12-01T00:00:00Z');   // December: UK time is UTC
let now = Date.parse('2026-12-23T15:00:00Z');
const series = {};   // resource id -> [[ms, kWh]]
function fetch(url, o) {
  calls.push(url);
  const ok = b => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(b) });
  if (/\/auth$/.test(url)) return ok({ valid: true, token: 'tok', exp: Math.floor(now / 1000) + 7 * 86400 });
  if (/\/resource$/.test(url)) return ok([{ resourceId: 'imp', classifier: 'electricity.consumption' }, { resourceId: 'impc', classifier: 'electricity.consumption.cost' }, { resourceId: 'gas', classifier: 'gas.consumption' }]);
  let m = url.match(/\/resource\/(\w+)\/first-time/); if (m) return ok({ data: { firstTs: (T0 - 20 * DAY) / 1000 } });
  m = url.match(/\/resource\/(\w+)\/last-time/); if (m) return ok({ data: { lastTs: (now - 2 * 3600e3) / 1000 } });
  m = url.match(/\/resource\/(\w+)\/readings\?from=([^&]+)&to=([^&]+)/);
  if (m) { const a = Date.parse(m[2] + 'Z'), b = Date.parse(m[3] + 'Z'), out = []; for (let t = a; t <= b; t += 1800e3) out.push([t / 1000, t >= T0 - 20 * DAY && t <= now ? (m[1] === 'gas' ? 1 : 0.25) : 0]); return ok({ data: out }); }
  return { getResponseCode: () => 404, getContentText: () => 'no' };
}
const ctx = { console, JSON, Math, Date, String, Array, Error, Object, Number, isNaN,
  prop_: n => props[n] || '', log_: (l, m) => logs.push(m), parseJson_: (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } },
  sheet_: mkSheet, localDate_: ms => new Date(ms).toISOString().slice(0, 10), dayStartMs_: ds => Date.parse(ds + 'T00:00:00Z'),
  tariffAt_: () => ({ nightFrom: 0.5, nightTo: 5.5, night: 7, day: 27 }),
  Utilities: { formatDate: (d, tz, f) => d.toISOString().slice(0, 19), sleep: () => {} },
  UrlFetchApp: { fetch },
  PropertiesService: { getScriptProperties: () => ({ setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; }, getProperty: k => props[k] === undefined ? null : props[k] }) } };
ctx.Date = class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Bright.gs'), 'utf8'), ctx);

assert.strictEqual(ctx.brightKind_('electricity.consumption'), 'import');
assert.strictEqual(ctx.brightKind_('electricity.consumption.cost'), null, 'costs are left alone');
assert.strictEqual(ctx.brightKind_('electricity.export'), 'export');
assert.strictEqual(ctx.brightKind_('gas.consumption'), 'gas');
const p = ctx.brightParse_({ data: [[100, 0.2], [1900, null], [3700, -1], [5500, 0.3]] }, 0, 4000e3);
assert.deepStrictEqual(JSON.parse(JSON.stringify(p)), [{ t: 100e3, kwh: 0.2 }, { t: 3700e3, kwh: 0 }], 'gaps skipped, negatives zero, nothing after the newest reading');
const days = ctx.brightDays_([{ t: T0, kwh: 1 }, { t: T0 + 1800e3, kwh: 1 }, { t: T0 + 3 * 3600e3, kwh: 2 }, { t: T0 + 12 * 3600e3, kwh: 4 }], 'import');
assert(Math.abs(days['2026-12-01'].kwh - 8) < 1e-9 && Math.abs(days['2026-12-01'].cheap - 3) < 1e-9 && days['2026-12-01'].n === 4, 'cheap share from the tariff (00:30-05:30)');

let msg = ctx.brightTick();
assert(/import/.test(msg) && /gas/.test(msg), msg);
const rows = sheets.BrightDays.slice(1);
const imp = rows.filter(r => r[1] === 'import').map(r => r[0]).sort();
assert(imp[0] <= '2026-11-12' && imp[imp.length - 1] === '2026-12-23', 'history back to the first reading, up to today: ' + imp[0] + '..' + imp[imp.length - 1]);
assert(JSON.parse(props.BRIGHT_STATE).import.done, 'history finished: the first reading was reached');
const full = rows.find(r => r[0] === '2026-12-10' && r[1] === 'import');
assert(full[4] === 48 && Math.abs(full[2] - 12) < 1e-6 && Math.abs(full[3] - 2.5) < 1e-6 && JSON.parse(full[5]).length === 48, 'a whole day: 48 half-hours, 12 kWh, 2.5 kWh cheap');
const n1 = sheets.BrightDays.length; ctx.brightTick();
assert.strictEqual(sheets.BrightDays.length, n1, 'a second run updates rows, never duplicates them');
const md = ctx.brightImportDays_();
assert(md['2026-12-22'] && !md['2026-12-23'], 'finished days only, never today');
assert.strictEqual(JSON.stringify(md['2026-12-22'].slice(1).map(Number)), '[12,2.5,48]');
assert(!calls.some(u => /readings/.test(u) && /impc/.test(u)), 'cost readings are never read');
const st = ctx.brightStatus_(now); assert.strictEqual(st.state, 'ok', st.text);
{ // 30 Dec 2026: one 'Address unavailable' or HTTP 500 is retried once; a bad hour is only logged once it happens twice running
  let n = 0; const real = ctx.UrlFetchApp.fetch;
  ctx.UrlFetchApp.fetch = (u, o) => { if (/\/resource$/.test(u) && n++ === 0) throw new Error('Address unavailable: ' + u); return real(u, o); };
  delete props.BRIGHT_RES; assert.ok(Array.isArray(ctx.brightGet_('/resource')), 'thrown once, then answered');
  n = 0; ctx.UrlFetchApp.fetch = (u, o) => /\/resource$/.test(u) && n++ === 0 ? { getResponseCode: () => 500, getContentText: () => '{"status":"error"}' } : real(u, o);
  assert.ok(Array.isArray(ctx.brightGet_('/resource')), 'a 500, then answered');
  ctx.UrlFetchApp.fetch = (u, o) => /\/resource$/.test(u) ? { getResponseCode: () => 500, getContentText: () => 'down' } : real(u, o);
  const before = logs.length; delete props.BRIGHT_RES; ctx.brightTick(); assert.strictEqual(logs.length, before, 'first bad hour: not logged');
  ctx.brightTick(); assert.strictEqual(logs.length, before + 1, 'second bad hour running: logged'); assert.ok(/Bright HTTP 500/.test(logs[logs.length - 1]));
  ctx.UrlFetchApp.fetch = real; ctx.brightTick(); assert.ok(!props.BRIGHT_FAILS, 'a good hour clears the count');
}
props.BRIGHT_PASSWORD = ''; assert(/Settings/.test(ctx.brightTick()), 'nothing without a login');
console.log('bright tests passed');
