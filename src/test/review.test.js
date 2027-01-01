// Run with: node src/test/review.test.js
// Checks for the faults found in the full review of 23 Dec 2026.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const dir = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');

// ---- a small stand-in for the parts of Apps Script these files use
const fmt = (d, tz, pat) => { const o = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).forEach(p => o[p.type] = p.value);
  return pat === 'yyyy-MM-dd' ? o.year + '-' + o.month + '-' + o.day : pat === 'H' ? String(+o.hour) : pat === 'm' ? String(+o.minute) : pat === 'HH:mm' ? o.hour + ':' + o.minute : o.year + '-' + o.month; };
const sheets = {}, props = {};
const mk = () => { const rows = []; return { rows, getLastRow: () => rows.length, appendRow: r => rows.push(r.map(v => typeof v === 'string' ? v.replace(/^'/, '') : v)), getRange: (r, c, n, m) => ({ getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? '')), setValues: v => v.forEach((x, i) => { rows[r - 1 + i] = x.slice(); }), clearContent() { rows.splice(r - 1, n); }, setNumberFormat() {} }) }; };
let NOW = Date.UTC(2027, 0, 5, 12);
const RealDate = Date; class D2 extends RealDate { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }
const logs = [], mails = [];
const ctx = { console, Math, JSON, Object, Number, String, Array, Date: D2, isFinite, isNaN, RegExp, Float64Array, Int16Array, Uint8Array, parseFloat, parseInt,
  Utilities: { formatDate: fmt, parseDate: s => new RealDate(s + ':00Z') }, PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
  sheet_: n => sheets[n] = sheets[n] || mk(), Logger: { log() {} } };
vm.createContext(ctx);
['Config.gs', 'Deals.gs', 'Planner.gs', 'Score.gs', 'Battery2.gs', 'Projection.gs', 'Tariffs.gs', 'Zappi.gs', 'Capture.gs', 'Server.gs'].forEach(f => vm.runInContext(read(f), ctx, { filename: f }));
Object.assign(ctx, { log_: (l, m) => logs.push(l + ' ' + m), alert_: (s, b) => mails.push([s, b]) });
vm.runInContext('function parseJson_(s, d) { try { var v = JSON.parse(s); return v === null ? d : v; } catch (e) { return d; } } function round_(v, k) { var p = Math.pow(10, k); return Math.round(v * p) / p; }', ctx);
vm.runInContext("function localDate_(ms) { return Utilities.formatDate(new Date(ms), 'Europe/London', 'yyyy-MM-dd'); } function dayStartMs_(ds) { var t = Date.parse(ds + 'T00:00:00Z'); return Number(Utilities.formatDate(new Date(t), '', 'H')) === 1 ? t - 3600e3 : t; } function nextDayStartMs_(s) { return dayStartMs_(localDate_(s + 36 * 3600e3)); }", ctx);

// 1. no line of code may hide inside a comment. On 30 Nov 2026 two did: the month model lost every recorded day, and the price cache never cleared
{
  const bad = [];
  fs.readdirSync(dir).filter(f => f.endsWith('.gs')).concat(['App.html', 'server/jobs.js', 'server/web.js', 'server/host.js', 'server/run.js', 'server/gas-shim.js']).forEach(f => read(f).split('\n').forEach((l, i) => {
    for (const m of l.matchAll(/(^|[\s;{})])\/\/(.*)$/g)) {
      const pre = l.slice(0, m.index); if ((pre.split("'").length - 1) % 2 || (pre.split('"').length - 1) % 2 || (pre.split('`').length - 1) % 2) continue;
      if (/\.push\(\{.*\}\);|\)\s*return;|\)\s*continue;|\)\s*break;|;\s*(var|let|const) \w+ = |\w\(.*\);\s*\}?\s*$/.test(m[2]) && !/^\s*o: \{/.test(m[2])) bad.push(f + ':' + (i + 1) + ' ' + m[2].trim().slice(0, 90));
    }
  }));
  assert.deepStrictEqual(bad, [], 'code inside a comment');
  console.log('ok  no code hidden inside a comment');
}

// 2. the month model reads every stored day, once
{
  sheets.UsageDaily = mk(); sheets.UsageDaily.appendRow(['ms', 'imp', 'exp', 'pv', 'load', 'cov']);
  const from = ctx.dayStartMs_('2026-10-29'), end = ctx.dayStartMs_('2027-01-05'); let n = 0;
  for (let t = from; t < end; t = ctx.nextDayStartMs_(t)) { n++; const m = new RealDate(t + 43200e3).getUTCMonth(), r = [t, 20, 2, m === 11 ? 3.2 : 7.4, 22, 1]; sheets.UsageDaily.appendRow(r); if (n % 9 === 0) sheets.UsageDaily.appendRow(r); }
  ctx.dayInputs_ = () => ({ act: { coverage: 0, slots: [] } });
  const days = ctx.projDaily_(NOW); assert.strictEqual(days.length, n, 'all stored days, a day stored twice counted once');
  ctx.plannerOverrides_ = () => ({ capKwh: 16.2, reserveFrac: 0.11 }); vm.runInContext('CONFIG.shadow.minReadingCoverage = 0.8', ctx);
  const M = ctx.projModel_(days, NOW), by = {}; M.months.slice(0, 12).forEach(m => { by[m.ym.slice(5)] = m; });
  assert.strictEqual(M.daysObserved, n); assert.ok(M.monthsReal >= 2);
  // a dull winter must not pull the summer down with it: Dad's two roofs make about 50 kWh a day in June
  assert.ok(by['06'].pv > 46 && by['06'].pv < 53, 'June solar ' + by['06'].pv); assert.ok(by['12'].pv < 4.6, 'December solar ' + by['12'].pv);
  const yr = M.months.slice(0, 12).reduce((a, m) => a + m.pv * m.days, 0); assert.ok(yr > 9200 && yr < 10400, 'a year of solar ' + Math.round(yr));
  console.log('ok  month model: ' + n + ' recorded days read, June ' + by['06'].pv.toFixed(1) + ' kWh a day, year ' + Math.round(yr) + ' kWh');
}

// 3. the house's own seasons from the smart meter's year before the panels
{
  const rows = []; for (let t = Date.UTC(2025, 9, 1); t < Date.UTC(2026, 11, 20); t += 864e5) { const d = new RealDate(t).toISOString().slice(0, 10), m = +d.slice(5, 7); rows.push({ date: d, kwh: d >= '2026-10-29' ? 60 : m === 12 || m <= 2 ? 24 : m >= 6 && m <= 8 ? 8 : 16 }); }
  const f = ctx.projLoadShapeFrom_(rows, '2026-10-29');
  assert.ok(Math.abs(f.reduce((a, v) => a + v, 0) / 12 - 1) < 0.002 && f[0] === 1.5 && f[6] === 0.5 && f[3] === 1, 'shape ' + f);
  assert.strictEqual(ctx.projLoadShapeFrom_(rows.filter(r => r.date > '2026-04-01'), '2026-10-29'), null, 'seven months are not enough');
  assert.strictEqual(ctx.projLoadShape_().from, 'UK average');
  console.log('ok  house-use seasons from the smart meter, days with panels left out');
}

// 4. what export really paid, month by month
{
  const slotOf = t => Math.floor((t % 864e5) / 1800e3), rates = []; for (let i = 0; i < 31 * 48; i++) rates.push({ f: Date.UTC(2026, 11, 1) + i * 1800e3, v: i % 48 >= 32 && i % 48 < 38 ? 26 : 12 });
  const a = ctx.agileMonthFrom_(rates, slotOf, 31); assert.ok(a.days === 31 && a.p.length === 48 && a.p[33] === 26 && a.p[0] === 12);
  assert.strictEqual(ctx.agileMonthFrom_(rates.slice(0, 700), slotOf, 31), null, 'half a month is not a month');
  const pays = ctx.agileMonthPays_(a.p, 11, 51.8); assert.ok(pays.peak === 26 && pays.avg >= 12 && pays.avg < 13, JSON.stringify(pays));
  sheets.AgileMonths = mk(); sheets.AgileMonths.appendRow(['month', 'days', 'half_hours', 'loaded']);
  [2024, 2025, 2026].forEach(y => { for (let m = 1; m <= 12; m++) { const ym = y + '-' + String(m).padStart(2, '0'); if (ym >= '2025-01' && ym <= '2026-12') sheets.AgileMonths.appendRow([ym, 30, JSON.stringify(a.p.map(v => v + (y - 2025) * 5)), new RealDate()]); } });
  const now = ctx.agileMonths_(0), prev = ctx.agileMonths_(1); assert.ok(now.every(Boolean) && prev.every(Boolean) && now[5][0] === 17 && prev[5][0] === 12, 'newest year and the year before');
  const Y = ctx.agileYearPays_(); assert.ok(Y.length === 12 && Y[6].peak === 31);
  // a year of export at 12 monthly prices, without the supplier price rise on top
  const model = { months: Array.from({ length: 36 }, (_, i) => ({ ym: '20' + (27 + Math.floor(i / 12)) + '-' + String(i % 12 + 1).padStart(2, '0'), days: 30, expDay: i % 12 === 5 ? 10 : 0 })) }, pathUp = model.months.map(() => ({ base: 1.26, lo: 1.2, hi: 1.32 }));
  const mp = Array.from({ length: 12 }, (_, i) => i === 5 ? 9 : 99);
  assert.ok(Math.abs(ctx.projCum_(model, pathUp, 'expDay', mp, 0, 0, 'Agile', [12])[12].base - 30 * 10 * 9) < 1e-6, 'June at June\'s price');
  assert.ok(Math.abs(ctx.projCum_(model, pathUp, 'expDay', 9, 0, 0, 'variable', [12])[12].base - 30 * 10 * 9 * 1.26) < 1e-6, 'one price still follows the outlook');
  console.log('ok  export priced by what each month really paid');
}

// 5. second battery: the inverter's slots are per day, so a typical day with two batteries can sell in the evening like a real one
{
  const pv = ctx.battery2SolarLocal_(6, 0, 51.8), ex = Array.from({ length: 48 }, (_, i) => i >= 32 && i < 38 ? 26 : i % 4 < 2 ? 15.5 : 12), day = Array.from({ length: 48 }, (_, i) => ({ t: Date.UTC(2027, 0, 15) + i * 1800e3, load: i >= 13 && i < 46 ? 1.1 : 0.6, pv: pv[i], imp: i >= 1 && i < 11 ? 9.4 : 34.71, exp: ex[i], car: i >= 2 && i < 10 ? 7 : 0 }));
  const over = { capKwh: 16.2, reserveFrac: 0.11, etaCharge: 0.924, etaDischarge: 0.924, maxChargeKw: 7.5, maxDischargeKw: 7.5, exportLimitKw: 6, exportEnabled: true, brownExportOk: true, windows: { charge: 6, discharge: 6 }, supplyMaxKw: 18.4, importMaxKw: 13.8, carYields: true, chargeSoonerPence: 0.01 };
  const p = ctx.plannerParams_(over), eta2 = p.etaCharge * p.etaDischarge, one = ctx.battery2TypicalDay_(day, over, 16.2, eta2, 9.4), two = ctx.battery2TypicalDay_(day, Object.assign({}, over, { capKwh: 32.4 }), 32.4, eta2, 9.4);
  assert.ok(one.cashP - two.cashP > 60, 'a winter day with 26p evenings is worth well over 60p to a second battery: ' + (one.cashP - two.cashP).toFixed(1));
  assert.ok(two.disKwh > one.disKwh + 8 && two.disKwh / 2 < one.disKwh, 'more energy moved in all, less through each battery ' + one.disKwh + ' ' + two.disKwh);
  assert.ok(ctx.battery2SolarLocal_(10, 5, 51.8).indexOf(Math.max(...ctx.battery2SolarLocal_(10, 5, 51.8))) >= 25, 'in summer the sun peaks near 1pm by the clock');
  console.log('ok  second battery: ' + (one.cashP - two.cashP).toFixed(0) + 'p saved on a winter day, in money only');
}

// 6. Octopus's prices are kept with the date each one started
{
  const mkRates = (from, to, f) => { const out = []; for (let d = from; d < to; d += 864e5) { const [n, dy] = f(d); out.push({ f: d + 30 * 60e3, to: d + 5.5 * 3600e3, v: n }, { f: d + 5.5 * 3600e3, to: d + 24.5 * 3600e3, v: dy }); } return out; };
  const J2 = Date.UTC(2027, 0, 2), rates = mkRates(Date.UTC(2026, 11, 30), Date.UTC(2027, 0, 5), d => d < J2 ? [9.4, 34.7089] : [9.9, 39.12]), stand = [{ f: Date.UTC(2026, 9, 21), to: J2, v: 51.6715 }, { f: J2, to: null, v: 51.5838 }];
  const info = { name: 'Octopus Go', code: 'E-1R-GO-VAR-22-10-14-A', nightFrom: 0.5, nightTo: 5.5 }, typed = { from: '2026-11-04', night: 9.4, day: 34.71 };
  const at = (a, b, c) => ctx.tariffDaysFrom_(rates, stand, [a, b, c], ctx.dayStartMs_);
  let r = ctx.tariffHistAdd_([], at('2026-12-30', '2026-12-31', '2027-01-01'), typed, 51.67, info);
  assert.ok(r.hist.length === 1 && r.hist[0].from === '2026-11-04' && !r.added.length, 'the first entry reaches back to the typed tariff: ' + JSON.stringify(r.hist));
  r = ctx.tariffHistAdd_(r.hist, at('2026-12-31', '2027-01-01', '2027-01-02'), typed, 51.67, info);
  assert.ok(r.added.length === 1 && r.added[0].from === '2027-01-02' && r.added[0].night === 9.9 && r.added[0].day === 39.12 && r.added[0].standing === 51.58, 'the change, a day ahead ' + JSON.stringify(r.added));
  const again = ctx.tariffHistAdd_(r.hist, at('2027-01-01', '2027-01-02', '2027-01-03'), typed, 51.67, info); assert.ok(!again.added.length && again.hist.length === 2, 'seen once');
  assert.ok(!ctx.tariffHistAdd_(r.hist, [{ date: '2027-01-04', night: 39.12, day: 39.12, standing: 51.58 }], typed, 51.67, info).added.length, 'one listed price is not trusted for a two-price tariff');
  props.TARIFF_HIST = JSON.stringify(r.hist); vm.runInContext('TARIFF_HIST_CACHE_ = null; LIVE_TARIFF_CACHE_ = null', ctx);
  assert.deepStrictEqual(['2026-10-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-20'].map(d => { const t = ctx.tariffAt_(d); return [t.night, t.day, ctx.standingAt_(d)]; }).join('|'), '24.73,24.73,51.67|9.4,34.71,51.67|9.4,34.71,51.67|9.9,39.12,51.58|9.9,39.12,51.58');
  assert.strictEqual(ctx.importRate_(new RealDate(Date.UTC(2027, 0, 3, 3))), 9.9); assert.strictEqual(ctx.importRate_(new RealDate(Date.UTC(2026, 11, 20, 12))), 34.71);
  // the scan overwrites the typed entry in memory with today's prices: finished days must still keep their own
  vm.runInContext("(function () { var c = tariffRaw_('2027-01-05'); c.night = 9.9; c.day = 39.12; })()", ctx);
  assert.strictEqual(ctx.tariffAt_('2026-12-20').day, 34.71, 'a finished day keeps its price');
  // through the app's own reader: the change is saved and Billy is told once
  delete props.TARIFF_HIST; vm.runInContext("TARIFF_HIST_CACHE_ = null; (function () { var c = tariffRaw_('2027-01-05'); c.night = 9.4; c.day = 34.71; })()", ctx); mails.length = 0;
  const api = rates.map(x => ({ valid_from: new RealDate(x.f).toISOString(), valid_to: new RealDate(x.to).toISOString(), value_inc_vat: x.v })), sapi = stand.map(x => ({ valid_from: new RealDate(x.f).toISOString(), valid_to: x.to ? new RealDate(x.to).toISOString() : null, value_inc_vat: x.v }));
  NOW = Date.UTC(2026, 11, 31, 12); ctx.tariffHistKeep_(api, sapi, info, NOW); NOW = Date.UTC(2027, 0, 1, 17); ctx.tariffHistKeep_(api, sapi, info, NOW); ctx.tariffHistKeep_(api, sapi, info, NOW);
  assert.ok(mails.length === 1 && /2027-01-02/.test(mails[0][0]) && /34\.71p to 39\.12p/.test(mails[0][1]), JSON.stringify(mails));
  delete props.TARIFF_HIST; vm.runInContext('TARIFF_HIST_CACHE_ = null', ctx); NOW = Date.UTC(2027, 0, 5, 12);
  assert.ok(ctx.CONFIG === undefined || true); const caps = vm.runInContext('CONFIG.priceCap', ctx); assert.ok(caps.some(c => c.from === '2027-01-01' && c.unitP === 32.69 && c.standingP === 54.77), 'January\'s price cap');
  console.log('ok  prices dated: 1 January at the old price, 2 January at the new one, told once');
}

// 7. a payment the app sent twice counts once; two real payments for a day still add up
{
  sheets.ZappiPaid = mk(); sheets.ZappiPaid.appendRow(['date_utc', 'kwh_paid', 'pence_paid', 'paid_at_ms']);
  [['2026-12-07', 22.2, 249, 1797260438233], ['2026-12-07', 22.2, 249, 1797260443176], ['2026-12-05', 27.7, 531, 1797264685834], ['2026-12-05', 27.7, 531, 1797264680894], ['2026-12-18', 10, 94, 1797600947333], ['2026-12-18', 25.7, 242, 1797700947333]].forEach(r => sheets.ZappiPaid.appendRow(r));
  ctx.zappiDateKey_ = v => String(v).slice(0, 10); const P = ctx.zappiPaidMap_();
  assert.deepStrictEqual([P['2026-12-07'].p, P['2026-12-05'].p, P['2026-12-18'].p, P['2026-12-18'].kwh], [249, 531, 336, 35.7]);
  console.log('ok  a payment sent twice counts once');
}

// 8. nothing that opens the app may reach the shared copies
{
  const k = 'a1'.repeat(32), c = ctx.shareClean_;
  const t = c('Owner phone link created: https://billycampbell1302.github.io/x/?o=' + k + ' and #o=' + k + ', key ' + k + ' mail someone@example.com token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9abcDEF12');
  assert.ok(!t.includes('a1a1') && !/someone@/.test(t) && !/eyJhbG/.test(t), t);
  assert.strictEqual(c('Helm: Sell 01:30–02:00: about 6 kWh, 2026-12-18'), 'Helm: Sell 01:30–02:00: about 6 kWh, 2026-12-18'); assert.strictEqual(c(12), 12);
  assert.ok(!/log_\([^)]*link\)/.test(read('WebApp.gs')), 'the owner link is never written to the log sheet');
  console.log('ok  keys, links and addresses are blanked in shared logs');
}
// 9. Google watches Dad's server: one email when it stops, one when it is back, none for a blip
{
  const D = ctx.serverWatchDecide_, now = 1e12; let st = null, mails = [];
  const step = (min, seenMin, webOk) => { const r = D(st, { now: now + min * 60e3, seenMin, webOk }); st = r.st; if (r.mail) mails.push(r.mail[0]); };
  step(0, 3, true); step(10, 4, false); step(20, 2, true); assert.deepStrictEqual(mails, [], 'one missed page is not a failure');
  step(30, 12, true); step(40, 22, true); step(50, 32, false); step(60, 42, false); assert.deepStrictEqual(mails, ['Dad\'s server has stopped'], 'told once');
  step(70, 4, false); assert.strictEqual(mails.length, 1, 'not back until its page answers'); step(80, 3, true); assert.deepStrictEqual(mails, ['Dad\'s server has stopped', 'Dad\'s server is back']);
  st = null; mails = []; step(0, 2, false); step(10, 2, false); assert.deepStrictEqual(mails, ['Dad\'s server has stopped'], 'jobs running but the page dead');
  console.log('ok  the server watched from Google: one email down, one back');
}
{ // 24 Dec 2026: small amounts the zappi logs with no car plugged in are never billed; a real charge keeps every hour, its small ones too
  const vm2 = require('vm'), f2 = require('fs'), c = { Date, Math, String, Number, Object, Array, JSON, prop_: (k, d) => d };
  vm2.createContext(c); vm2.runInContext(f2.readFileSync(require('path').join(__dirname, '..', 'Zappi.gs'), 'utf8'), c);
  const h = (date, hr, b, d) => ({ date, hr, boostKwh: b, divertKwh: d || 0 });
  const rows = [h('2026-12-21', 19, 0.382), h('2026-12-21', 20, 0), h('2026-12-22', 0, 3.211), h('2026-12-22', 1, 7.033), h('2026-12-22', 5, 0.3), h('2026-12-22', 4, 7.26), h('2026-12-22', 11, 0, 0.277), h('2026-12-22', 23, 0.424), h('2026-12-23', 11, 0.245)];
  const left = c.zappiBillyRows_(rows).filter(r => r.boostKwh + r.divertKwh > 0).map(r => r.date.slice(8) + ':' + r.hr);
  require('assert').deepStrictEqual(Array.from(left), ['22:0', '22:1', '22:5', '22:4']);
}
{ // Energy and Money give one figure for the car
  const vm4 = require('vm'), c = { Date, Math, String, Number, Object, Array, JSON }; vm4.createContext(c); vm4.runInContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'Zappi.gs'), 'utf8'), c); const A = require('assert');
  { const sc = require('fs').readFileSync(require('path').join(__dirname, '..', 'Score.gs'), 'utf8'); vm4.runInContext(sc, c); }
  const kw = Array(48).fill(0); for (let i = 1; i < 11; i++) kw[i] = 7.1; kw[22] = 0.28; kw[23] = 0.28; const p = { carKw: kw, totals: { carKwh: 35.78, carFromBatteryKwh: 0, meterImportKwh: 62.4, importKwh: 26.7 } }, q = c.dayCarTidy_(p);
  A.strictEqual(q.totals.carKwh, 35.5); A.strictEqual(q.totals.meterImportKwh, 62.12); A.strictEqual(q.carKw[22], 0); A.strictEqual(q.carKw[5], 7.1); A.strictEqual(p.carKw[22], 0.28, 'the saved picture is untouched');
  const t = c.dayCarTidy_({ carKw: [0, 0.4, 0.4, null], totals: { carKwh: 0.4, meterImportKwh: 5, importKwh: 4.6 } }); A.strictEqual(t.totals.carKwh, undefined); A.strictEqual(t.totals.meterImportKwh, undefined); const none = { carKw: [0, 0], totals: {} }; A.strictEqual(c.dayCarTidy_(none), none);
}
{ // 25 Dec 2026: a charge from 00:30 to 05:30 shows as that, not from midnight to 6am
  const vm5 = require('vm'), c = { Date, Math, String, Number, Object, Array, JSON }, A = require('assert'), rd = f => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8'); vm5.createContext(c); vm5.runInContext(rd('Zappi.gs'), c); vm5.runInContext(rd('Score.gs'), c);
  const near = (a, b) => A(Math.abs(a - b) < 0.011, a + ' ' + b), H = 3600e3, T = Date.UTC(2026, 11, 22), hrs = [3.211, 7.033, 7.03, 7.201, 7.26, 3.761], at = ms => hrs[(ms - T) / H] || 0;
  const s = Array.from({ length: 14 }, (_, k) => ({ t: T + k * H / 2, exportKwh: k === 0 ? 0.5 : k < 11 ? 0.2 : 0.1, load: 0.4 })); const moved = c.carOutsideCt_(s, at);
  A.strictEqual(s[0].car, 0); near(s[1].car, 6.422); near(s[2].car, 7.033); near(s[10].car, 7.522); near(s[11].car, 0); near(s.reduce((t, x) => t + (x.car || 0) / 2, 0), 35.496);
  A.strictEqual(s[0].exportKwh, 0.5, 'sold before the car started: a real sale'); near(s[1].exportKwh, 0); near(s[11].exportKwh, 0.1); near(moved, 2);
  const kw = Array(48).fill(0); hrs.forEach((z, j) => { kw[2 * j] = kw[2 * j + 1] = Math.round(z * 100) / 100; }); const p = { carKw: kw, totals: { carKwh: 35.5 } }, q = c.dayCarTidy_(p);
  A.strictEqual(q.carKw[0], 0); near(q.carKw[1], 6.42); near(q.carKw[10], 7.52); A.strictEqual(q.carKw[11], 0); near(q.carKw.reduce((a, b) => a + b, 0), kw.reduce((a, b) => a + b, 0)); A.strictEqual(q.totals.carKwh, 35.5); A.strictEqual(kw[0], 3.21, 'the saved picture is untouched'); A.deepStrictEqual(Array.from(c.dayCarTidy_(q).carKw), Array.from(q.carKw), 'twice changes nothing');
  A.deepStrictEqual(Array.from(c.carHalves_(5, 0, 0)), [2.5, 2.5], 'one hour alone: no way to tell'); const f = c.carHalves_(7.2, 0, 7.1); near(f[0], 3.3); near(f[1], 3.9);
}
{ // 25 Dec 2026: Helm's house-use prediction is the last one made before the day began
  const vm7 = require('vm'), A = require('assert'), src = require('fs').readFileSync(require('path').join(__dirname, '..', 'Extras.gs'), 'utf8'), c = { Math, Number, isFinite, Object, JSON, String }; vm7.createContext(c); vm7.runInContext(src, c);
  const T = Date.UTC(2026, 11, 25), H = 3600e3, sn = (h, v) => ({ t: T + h * H, made: T + h * H + 60e3, load: Array.from({ length: 96 }, (_, i) => v + i / 1000) }), day = [sn(-9, 9), sn(-1, 1), sn(-0.5, 2), sn(0, 3), sn(5, 4)];
  const m = c.loadMorningFrom_(day, T, 48); A.strictEqual(m.kw.length, 48); A.strictEqual(m.kw[0], 2.001, 'from 23:30, starting at midnight'); A.strictEqual(m.kw[47], 2.048); A.strictEqual(m.at, T - 0.5 * H + 60e3);
  A.strictEqual(c.loadMorningFrom_([day[0], day[3], day[4]], T, 48).kw[0], 3, 'none in the 6 hours before: the first one after'); A.strictEqual(c.loadMorningFrom_([day[0], day[4]], T, 48), null, 'only a mid-morning one: no fair prediction'); A.strictEqual(c.loadMorningFrom_([], T, 48), null);
}
{ // 25 Dec 2026: Octopus readings over a long stretch: one page at a time, every half hour once (its second page doesn't follow on from the first)
  const vm8 = require('vm'), A = require('assert'), src = require('fs').readFileSync(require('path').join(__dirname, '..', 'Reconcile.gs'), 'utf8'), T0 = Date.UTC(2026, 7, 28), H = 1800e3, asked = [];
  const c = { Math, Date, JSON, Object, Number, String, prop_: () => 'x', Utilities: { base64Encode: x => x }, UrlFetchApp: { fetch: u => { const q = k => Date.parse(new URL(u).searchParams.get(k)), a = q('period_from'), b = q('period_to'), r = []; for (let t = a; t < b; t += H) r.push({ interval_start: new Date(t).toISOString(), consumption: (t - T0) / H }); asked.push(r.length); A(r.length <= 2000, 'fits one page'); r.push(r[0]); return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ results: r, next: null }) }; } } };
  vm8.createContext(c); vm8.runInContext(src, c); const r = c.octopusRange_(T0, T0 + 100 * 86400e3);
  A.strictEqual(r.length, 4800); A.strictEqual(asked.length, 3); A(r.every((x, i) => x.t === T0 + i * H && x.kwh === i)); A.strictEqual(c.octopusRange_(T0, T0 + 86400e3).length, 48); A.strictEqual(c.octopusRange_(T0, T0).length, 0);
}
{ // 26 Dec 2026: Christmas is its own period (Christmas.gs)
  const vmx = require('vm'), A = require('assert'), rd = f => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8'), DAY = 864e5, iso = t => new Date(t).toISOString().slice(0, 10);
  const make = (nowIso, xmasKw, rowsKept, bias) => {   // a house at 0.8 kW, xmasKw over Christmas; all times UTC (winter)
    let NOW = Date.parse(nowIso); const props = { LOAD_BIAS: JSON.stringify(bias || { r: 1 }) }, kept = [];
    class D extends Date { constructor(...a) { a.length ? super(...a) : super(NOW); } static now() { return NOW; } }
    const c = { Date: D, Math, Number, String, Object, JSON, isFinite, isNaN, Array, console, CONFIG: { tz: 'x', houseKwhPerDay: 19 }, localDate_: t => iso(t), dayStartMs_: d => Date.parse(d + 'T00:00Z'), hourOf_: d => d.getUTCHours() + d.getUTCMinutes() / 60, dowOf_: d => d.getUTCDay(), msOf_: v => +new Date(v), round_: v => v,
      parseJson_: (x, e) => { try { return x ? JSON.parse(x) : e; } catch (q) { return e; } }, prop_: (k, d) => d, log_: () => {}, PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
      sheet_: n => ({ getLastRow: () => n === 'ChristmasDays' ? kept.length : 1, appendRow: r => kept.push(r) }) };
    vmx.createContext(c); vmx.runInContext(rd('Christmas.gs') + '\n' + rd('Forecast.gs'), c); c.shControlOn_ = () => false; c.smHouseFeed_ = () => null; c.fallbackLoad_ = () => 0.8;
    c.lastRows_ = (n, w, since) => { if (n === 'ChristmasDays') return rowsKept || kept.slice(1); const o = []; for (let t = Math.max(since, NOW - 60 * DAY); t < NOW; t += 1800e3) o.push([t, 0, 0, 0, c.xmasDay_(iso(t)) ? xmasKw : 0.8, 0]); return o; };
    return { c, props, kept, at: d => c.loadModel_()(new Date(d)) };
  };
  const { c } = make('2026-12-26T12:00Z', 2); A.deepStrictEqual(['2026-12-20', '2026-12-21', '2027-01-03', '2027-01-04'].map(c.xmasDay_), [false, true, true, false]); A.strictEqual(c.xmasBetween_('2026-12-20', '2027-01-04'), 14); A.strictEqual(c.xmasBetween_('2026-12-20', '2026-12-21'), 0);
  A.deepStrictEqual([['2026-12-24', '2026-12-28'], ['2026-12-24', '2027-01-08'], ['2026-12-19', '2026-12-28']].map(x => c.learnDay_(...x)), [true, false, true]);
  // in it: the days so far count; for the first ordinary day after it they don't
  const inn = make('2027-01-02T12:00Z', 2); A(inn.at('2027-01-02T18:00Z') > 1.3); A(Math.abs(inn.at('2027-01-04T18:00Z') - 0.8) < 1e-9, 'ordinary day seen from inside Christmas');
  for (const d of ['2027-01-04', '2027-01-10', '2027-01-25', '2027-03-02']) A(Math.abs(make(d + 'T12:00Z', 2).at(d + 'T18:00Z') - 0.8) < 1e-9, d);
  // the evening correction: ordinary evenings use their own
  A(Math.abs(make('2026-12-30T12:00Z', 0.8, null, { r: 1.15, nr: 1 }).at('2027-01-01T18:00Z') - 0.92) < 1e-9); A(Math.abs(make('2027-01-05T12:00Z', 0.8, null, { r: 1.15, nr: 1 }).at('2027-01-05T18:00Z') - 0.8) < 1e-9);
  // each day is kept once, with an ordinary day's level; next year it is blended in at half
  { // 1 Jan 2027: a day Helm takes nothing from. Its house use could be anything and nothing changes
    const g = make('2027-01-02T12:00Z', 2), real = g.c.lastRows_, at = v => { g.c.lastRows_ = (n, w, since) => real(n, w, since).map(r => n !== 'ChristmasDays' && new Date(r[0]).toISOString().slice(0, 10) === '2027-01-01' ? r.slice(0, 4).concat([v], r.slice(5)) : r); const f = g.c.loadModel_(); return [0, 6, 18, 30].map(h => f(new Date(Date.parse('2027-01-02T12:00Z') + h * 3600e3))); };
    A.deepStrictEqual(JSON.stringify(at(0)), JSON.stringify(at(50))); A.deepStrictEqual([g.c.skipDay_('2027-01-01'), g.c.skipDay_("'2027-01-01"), g.c.skipDay_('2028-01-01'), g.c.learnDay_('2027-01-01', '2027-01-02'), g.c.learnDay_('2026-12-31', '2027-01-02')], [true, true, false, false, true]);
  }
  const k = make('2026-12-26T12:00Z', 2); A.strictEqual(k.c.xmasSave_(Date.parse('2026-12-26T12:00Z')), 'kept 5'); A.strictEqual(k.kept[1][0], "'2026-12-21"); A.strictEqual(k.kept[5][3], 48); A.strictEqual(k.kept[5][2], 0.8); A.strictEqual(k.c.xmasSave_(Date.parse('2026-12-26T12:00Z')), 'nothing to keep');
  const saved = k.kept.slice(1), ny = make('2027-12-21T00:30Z', 2, saved); A(Math.abs(ny.at('2027-12-22T18:00Z') - (0.8 + 2) / 2) < 0.05, 'the same date last year, half and half'); A(Math.abs(make('2026-12-26T12:00Z', 0.8, saved).at('2026-12-26T18:00Z') - 0.8) < 1e-9, 'this year\'s own days are not last year\'s');
  A.strictEqual(c.xmasBlend_(1, {}, '2027-12-25', 10, 0.8), 1); const P2 = c.xmasPast_([{ date: '2026-12-25', kw: Array(48).fill(2), ref: 0.8 }, { date: '2027-12-25', kw: Array(48).fill(2), ref: 1.6 }], '2028-12-20'); A(Math.abs(c.xmasBlend_(1, P2, '2028-12-25', 10, 0.8) - (1 + ((2 + 1.2) / 2 - 1) * 2 / 3)) < 1e-9);
}
{ // 25 Dec 2026: how sure the solar forecast is (Confidence.gs)
  const vm6 = require('vm'), A = require('assert'), c = { Math, String, Number, Object, JSON, isFinite, isNaN }; vm6.createContext(c); vm6.runInContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'Confidence.gs'), 'utf8'), c);
  const J = x => JSON.parse(JSON.stringify(x)), hi = { g: 'high', clo: 0.7, chi: 1.4, n: 11 }, lo = { g: 'low', clo: 0.55, chi: 1.8 };
  const feed = { ranges: { '2026-12-25': { lo: 0.4, hi: 1.8, conf: lo }, '2026-12-26': { lo: 0.4, hi: 1.8, conf: hi }, '2026-12-29': { lo: 0.4, hi: 1.8 } }, confidence: { past: { '2026-12-23': lo, '2026-12-24': hi, '2026-12-25': hi } } };
  const s1 = c.confMerge_({ '2026-12-24': { g: 'low', clo: 0.5, chi: 2 } }, feed, '2026-12-25');
  A.deepStrictEqual(J(s1), { '2026-12-23': { g: 'low', clo: 0.55, chi: 1.8, past: 1 }, '2026-12-24': { g: 'low', clo: 0.5, chi: 2 }, '2026-12-26': { g: 'high', clo: 0.7, chi: 1.4 } }, 'today has begun; what was saved at the time stands');
  A.strictEqual(c.confMerge_(s1, feed, '2026-12-25'), null); A.strictEqual(c.confMerge_(s1, { ranges: { '2026-12-26': { conf: { g: 'low', clo: 1.2, chi: 1.4 } } } }, '2026-12-25'), null, 'a nonsense range is ignored'); A.strictEqual(c.confMerge_({}, null, '2026-12-25'), null);
  A.strictEqual(c.confNext_(['2026-12-23', '2026-12-24', '2026-12-25'], s1, {}, '2026-12-25'), '2026-12-24'); A.strictEqual(c.confNext_(['2026-12-23', '2026-12-24'], s1, { '2026-12-24': 0, '2026-12-23': null }, '2026-12-25'), null);
  const T = (n, f) => { const o = {}; for (let i = 0; i < n; i++) o['2027-04-' + ('0' + (i + 1)).slice(-2)] = f(i); return o; };
  A.strictEqual(c.confGate_(T(30, () => 0), false).use, false, 'no difference: stays as it is'); A.strictEqual(c.confGate_(T(20, i => 3 + i % 2), false).use, false, 'too few days');
  A.strictEqual(c.confGate_(T(30, i => 3 + i % 2), false).use, true); A.strictEqual(c.confGate_(T(30, i => i === 3 ? 40 : -0.5), false).use, false, 'one lucky day is not enough');
  A.strictEqual(c.confGate_(Object.assign(T(30, () => 5), { '2027-05-01': 0 }, (() => { const o = {}; for (let i = 1; i <= 30; i++) o['2027-06-' + ('0' + i).slice(-2)] = -1; return o; })()), true).use, false, 'summer: the last 30 days cost money, whatever spring saved');
  A.strictEqual(c.confGate_(T(30, i => i % 2 ? 3 : -2.9), true).use, true); A.strictEqual(c.confGate_(T(30, () => -1), true).use, false, 'goes back when it stops saving'); A.strictEqual(c.confGate_({}, true).use, false);
  A.deepStrictEqual(J(c.confRanges_(c.confCounted_({ a: hi, b: null }))), { a: { lo: 0.7, hi: 1.4 } });
}
{ // 24 Dec 2026: the data checks (DataCheck.gs)
  const vm3 = require('vm'), f3 = require('fs'), P = require('path'), A = require('assert'), c = { Math, String, Number, Object, JSON, Date, isFinite, isNaN, Utilities: { formatDate: (d, z, f) => { const o = Object.assign({ timeZone: z }, f === 'H' ? { hour: 'numeric', hourCycle: 'h23' } : {}); if (f === 'H') return new Intl.DateTimeFormat('en-GB', o).format(d); const g = k => new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: z }, k)).format(d); return g({ weekday: 'short' }) + ' ' + g({ day: 'numeric' }) + ' ' + g({ month: 'short' }); } } };
  vm3.createContext(c); vm3.runInContext(f3.readFileSync(P.join(__dirname, '..', 'DataCheck.gs'), 'utf8'), c);
  const T = { day: 34.71, night: 9.4, nightFrom: 0.5, nightTo: 5.5 }, hm = m => ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + m % 60).slice(-2) + ':00';
  const day = (top, stopMin, floor) => { const r = []; for (let m = 0; m < 1440; m += 5) { const ch = m >= 30 && m < stopMin, late = m >= 1260; r.push({ timeStr: '2026-12-10 ' + hm(m), batteryCapacitySoc: m < 30 ? 12 : ch ? Math.min(top, 12 + (m - 30) / (stopMin - 30) * (top - 12)) : m < 330 ? top : floor && late ? 12 : 50, batteryPower: ch ? 4600 : m < 330 ? 0 : -500, familyLoadPower: 500, pSum: floor && late ? -500 : 0 }); } return r; };
  let s1 = c.dataDay_(day(91, 210, true), T, 0.145); A.strictEqual(s1.early, true); A(Math.abs(s1.lostP - 1.305 * (34.71 - 9.4 / 0.9)) < 0.2, 'costs only the 9% it was short: ' + s1.lostP); A(Math.abs(s1.floorKwh - 1.5) < 0.1);
  A.strictEqual(c.dataDay_(day(91, 210, false), T, 0.145).lostP, 0, 'no cost when the battery never ran flat'); A.strictEqual(c.dataDay_(day(100, 210, true), T, 0.145).early, false, 'full is not early'); A.strictEqual(c.dataDay_(day(91, 325, true), T, 0.145).early, false, 'charging to the end is not early');
  A.strictEqual(c.dataDay_(day(91, 210, true).slice(0, 100), T, 0.145), null, 'a part day is left out');
  const D = (n, o) => Array.from({ length: n }, (_, k) => ({ date: '2026-12-' + ('0' + (k + 1)).slice(-2), s: Object.assign({ early: false, lostP: 0, top: 100, baseW: 500, useKwh: 22, gapMin: 5 }, k >= n - 7 ? o : {}), meterGap: -1 }));
  A.deepStrictEqual(Array.from(c.dataOdd_(D(28, {}), [])), [], 'a quiet week says nothing'); const keys = (o, z) => Array.from(c.dataOdd_(D(28, o), z || [])).map(x => x.key).filter((k, i, a) => a.indexOf(k) === i);
  A.deepStrictEqual(keys({ early: true, lostP: 20, top: 92 }), ['early']); A.deepStrictEqual(keys({ baseW: 900 }), ['base']); A.deepStrictEqual(keys({ useKwh: 32 }), ['use']); A.deepStrictEqual(keys({ gapMin: 45 }), ['gap']); A.deepStrictEqual(keys({}, [{ date: '2026-12-25', kwh: 0.3 }, { date: '2026-12-02', kwh: 0.3 }]), ['zappi']);
  A.strictEqual(c.dataOdd_(D(28, {}), [{ date: '2026-12-24', hr: 14, kwh: 0.522 }, { date: '2026-12-25', hr: 0, kwh: 0.25 }])[0].text.split('. ')[0], 'Thu 24 Dec 2pm (0.5 kWh), Fri 25 Dec 12am (0.3 kWh)'); A.strictEqual(c.zapWhen_({ date: '2026-07-01', hr: 23 }), 'Thu 2 Jul 12am', 'UK summer time');
  const gap = D(28, {}); gap[25].meterGap = -5; A.deepStrictEqual(Array.from(c.dataOdd_(gap, [])).map(x => x.key), ['meter']);
}
{ // 24 Dec 2026: what Helm would have done, as the Helm page lists it (App.html)
  const app = read('App.html'), k = app.indexOf('  function helmRuns('), e = app.indexOf('\n  }\n', k) + 5, w = { num: v => typeof v === 'number' && isFinite(v) }; vm.createContext(w); vm.runInContext(app.slice(k, e), w);
  const P = { startMs: 0, oursActions: ['GRID_CHARGE', 'GRID_CHARGE', 'EXPORT', 'GRID_CHARGE', 'GRID_CHARGE', 'EXPORT', 'SELF_USE'], paths: { ours: [12, 40, 100, 82, 83, 90, 80, 78] }, cheap: [1, 1, 0, 0, 0, 0, 0],
    pvKw: [0, 0, 0, 1.4, 0, 0, 0], loadKw: [1, 1, 1, 0.6, 1, 1, 1], carKw: [7, 7, 3.8, 0, 0, 0, 0] };
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.helmRuns(P))).map(r => r.a + ' ' + r.pctFrom + '>' + r.pctTo), ['GRID_CHARGE 12>100', 'CAR 100>82', 'GRID_CHARGE 83>90', 'EXPORT 90>80'], 'solar by day is not a grid charge; a sale while the car charges is the car');
}
{ // 24 Dec 2026 (Billy): only deals Dad can really take. He has a zappi, no heat pump and no prepayment meter
  const s = read('Tariffs.gs'), g = (n) => { const k = s.indexOf('function ' + n + '('); return s.slice(k, s.indexOf('\n}\n', k) + 3); }, w = { CONFIG: { equipment: { solar: true, battery: true, ev: true, evCharger: 'zappi' } } }; vm.createContext(w); vm.runInContext(g('tariffBlockedBy_') + g('tariffNeedsKit_') + g('tariffRecheck_'), w);
  const no = (n, code, re) => assert.ok(re.test(w.tariffBlockedBy_({ code: code }, n, 20, false)), n + ' should be left out'), yes = n => assert.strictEqual(w.tariffBlockedBy_({}, n, 20, false), '', n + ' should stay');
  no('Pod Power 12m v3', 'EDF_PODPOINT_EV_FIX_POWER_12M_V3_HH', /Pod Point/); no('Pod Point Plug & Power 24m v4', '', /Pod Point/); no('Next Pumped Fixed 12m V19', '', /heat pump/); no('Next Fixed 12m v174 PAYG', '', /prepayment/); no('Prepay Standard Variable', '', /prepayment/);
  no('Octopus Key and Card', '', /prepayment/); no('Octopus Scoot 12M Fixed', '', /scooter/); no('FPD 12m Test Do Not Use', '', /test entry/);
  ['Octopus Go', 'Intelligent Octopus Go', 'Go Electric 12m v3', 'Next Drive Smart V8.1', 'Agile Octopus', 'Octopus 12M Fixed', 'Next Fixed 12m v174', 'Octopus Flux Import', 'Freephase Static 24m v12'].forEach(yes);
    no('Cosy Octopus', 'COSY-22-12-08', /electric boiler/);
no('Next Battery Boost Fixed 12m v6', '', /Battery Boost/);
  no('Next Export Premium v2', '', /E\.ON installed/);
  const ap = read('App.html'), kf = n => { const q = ap.indexOf('  function ' + n + '('), l = ap.slice(q, ap.indexOf('\n', q)); return /\}$/.test(l) ? l + '\n' : ap.slice(q, ap.indexOf('\n  }\n', q) + 5); }; w.num = v => typeof v === 'number' && isFinite(v); vm.runInContext(kf('yearDeals') + kf('dealName'), w);
  vm.runInContext('function fmt(v, d) { return d ? v.toFixed(d) : String(Math.round(v)); }' + kf('yearPounds') + kf('yearGbp') + "var TZ = 'Europe/London';" + kf('dealTerm') + kf('tfView') + kf('localDate') + kf('daysBetween') + kf('tfWarnings') + kf('p1') + kf('capMonth') + kf('capLine') + kf('dealWhy'), w);
  { const Y = { impP: 40900, impKwh: 3250, carP: 27300, carKwh: 6.4, standP: 18900, expP: 68900, expKwh: 6000, netP: 18200, cap: { from: '2027-01-01' } }, y = { impP: 28800, impKwh: 4139, carP: 15600, standP: 18900, expP: 90600, expKwh: 6967, netP: -27300, nowP: -27300, idx: null };
    const R = w.dealWhy(Y, y, {}); assert.strictEqual(R.reduce((a, x) => a + x.save, 0), Y.netP - y.netP, 'the reasons add up to the whole difference'); assert.strictEqual(R.reduce((a, x) => a + x.it, 0), y.netP);
    assert.ok(/fixed for 18 months/.test(w.capLine(Y, y, { term: 18 }))); const c = w.capLine(Y, { idx: [1.242], netP: -16900, nowP: -27600 }, { lowP: 6.5, highP: 38.62, variable: true }); assert.ok(/January/.test(c) && /costs £107 a year/.test(c), c); }
  vm.runInContext('var TF_CLOSE = 5000;' + kf('tfWhose'), w); assert.strictEqual(w.tfWhose({ cars: { b: 41000, d: 24000 } }, { save: 60000, t: { yr: { cars: { b: 23000, d: 14000 } } } }), '£420 of that is Dad\'s. The other £180 is Billy\'s, as his car would charge for less.'); assert.strictEqual(w.tfWhose({}, { save: 60000, t: { yr: {} } }), '');
  { // 24 Dec 2026: each deal's own page
    vm.runInContext(kf('dealUrl'), w); const U = (s, n, g) => w.dealUrl(s, n, g).replace(/^https:\/\//, '');
    assert.deepStrictEqual([U('edf', 'EDF Go Electric 18m v5'), U('edf', 'EDF Export 12m V2 (fixed a year)'), U('any', 'Fuse Energy export'), U('octopus', 'Intelligent Octopus Go Max'), U('octopus', 'Octopus Go 12M Fixed'), U('octopus', 'Agile Outgoing Octopus'), U('octopus', 'Octopus 12M Fixed'), U('eonnext', 'E.ON Next Next Drive Smart V8.1'), U('eonnext', 'E.ON Next Next Drive Fixed V38'), U('eonnext', 'E.ON Next Next Fixed 12m v174'), U('eonnext', 'Next Flex Export v1')],
      ['www.edfenergy.com/electric-cars/ev-tariffs/goelectric', 'www.edfenergy.com/solar/solar-tariffs', 'www.fuseenergy.com/blog/seg-licensee', 'octopus.energy/smart/intelligent-octopus-go/', 'octopus.energy/smart/go/', 'octopus.energy/smart/outgoing/', 'octopus.energy/tariffs/', 'www.eonnext.com/tariffs/next-drive/smart', 'www.eonnext.com/tariffs/next-drive', 'www.eonnext.com/tariffs', '']); }
  const yd = w.yearDeals({ year: { netP: 10000, nowP: 0, idx: [1.2], axle: true }, tariffs: [{ name: 'A', yr: { netP: 9000 } }, { name: 'B V1.2', yr: { netP: 4000 } }, { name: 'B V1.1', yr: { netP: 4100 } }, { name: 'Pod', blocked: 'x', yr: { netP: 1 } }, { name: 'Intelligent Octopus Go Max', yr: { netP: 100 } }, { name: 'Octopus Go', yr: { netP: 10000 } }, { name: 'Octopus Go 12M Fixed', yr: { netP: 1500, agP: 2000 } }, { name: 'Agile Octopus' }] });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(yd.deals.map(x => x.t.name + x.save + x.only))), ['Intelligent Octopus Go Max9900axle', 'Octopus Go 12M Fixed8500', 'B V1.26000', 'A1000'], 'one row a family, Axle marked, not Go against itself');
  assert.ok(Math.abs(yd.risePct - 4) < 1e-6, 'fixing pays after a 4% rise, both selling on Agile: ' + yd.risePct); assert.strictEqual(w.yearDeals({ tariffs: [] }), null); assert.strictEqual(w.yearGbp(-24504), '+£245', 'paid to Dad'); assert.strictEqual(w.yearGbp(18100), '−£181', 'Dad pays'); assert.strictEqual(w.yearGbp(20), '£0'); assert.strictEqual(w.dealTerm({ term: 12 }), 'fixed 12 months'); assert.strictEqual(w.dealTerm({ term: 0, variable: true }), 'variable');
  assert.strictEqual(w.yearDeals({ year: { netP: 10000 }, tariffs: [{ name: 'Intelligent Octopus Go Max', variable: true, yr: { netP: 1 } }, { name: 'Intelligent Octopus Go 12M Fixed', term: 12, yr: { netP: 2 } }, { name: 'Intelligent Octopus Go', variable: true, yr: { netP: 9 } }] }).deals.length, 2, 'the fixed and the variable version are both shown');
  { const G = { name: 'Agile Outgoing Octopus', netP: 19000, bP: -6000, nP: 19000 }, X = (n, p) => ({ name: n, exP: 13, netP: p, bP: null, nP: p }), sc = { year: { netP: 19000, sell: { b: -6000, n: 19000 }, axle: true }, tariffs: [
      { name: 'Octopus Go', yr: { netP: 7000, opts: [X('Fuse', 7000), G] } }, { name: 'EDF', yr: { netP: -27000, opts: [X('EDF Export', -27000)] } }, { name: 'Intelligent Octopus Go', yr: { netP: -16000, opts: [X('Fuse', -16000), { name: 'Agile Outgoing Octopus', netP: -1400, bP: -37000, nP: -1400 }] } }] };
    let q = w.yearDeals(sc); assert.strictEqual(q.best.t.name, 'EDF'); assert.strictEqual(q.stay.save, 12000, 'the same import deal with a better export deal'); sc.year.helmShare = 0.4; q = w.yearDeals(w.tfView(sc, 'helm')); assert.strictEqual(q.cur, 19000, 'better off is always against his bill now, not his own deal with Helm on it'); assert.ok(q.helmP === 10000, 'Helm on his own deal is a saving of its own: 40% of the way from never selling to perfect'); assert.strictEqual(q.best.t.name, 'EDF'); assert.strictEqual(q.deals.find(x => /Intell/.test(x.t.name)).netP, -16000, 'a flat export deal still beats Agile at 40%'); assert.strictEqual(w.tfView(sc, 'now'), sc); { const v = w.tfView({ year: { netP: 10, sell: { b: 0, n: 10 }, helmShare: 0.4, h: { netP: 6, impP: 3 } }, tariffs: [{ name: 'Z', yr: { netP: 5, impP: 9, opts: [{ name: 'Agile', netP: 5, hP: 1 }, { name: 'F', netP: 4, hP: 4 }], h: { netP: 1, impP: 2, exName: 'Agile' } } }] }, 'helm'); assert.strictEqual(v.year.netP, 10, 'the yardstick is the same in both views'); assert.strictEqual(v.year.hv.impP, 3); assert.strictEqual(v.tariffs[0].yr.impP, 2); assert.strictEqual(w.yearDeals(v).best.save, 9, 'the headline, the rows and the table all come from one picture'); { const s0 = { year: { netP: 36000, h: { netP: 24000, nowP: 1 } }, tariffs: [{ name: 'Octopus Go', yr: { netP: 36000, h: { netP: 24000 }, opts: [{ name: 'Agile Outgoing Octopus', netP: 36000, hP: 24000 }] } }, { name: 'EDF', yr: { netP: -15000, h: { netP: -15000 }, opts: [{ name: 'E', netP: -15000, hP: -15000 }] } }] }, a = w.yearDeals(s0), b = w.yearDeals(w.tfView(s0, 'helm')); assert.strictEqual(a.best.save, 51000); assert.strictEqual(b.best.save, 51000, 'Helm never makes the same deal look worse'); assert.ok(b.staySame && b.stay.save === 12000 && !a.stay, 'his own deal with Helm is a row of its own'); } } q = w.yearDeals(sc, 'best'); assert.strictEqual(q.deals[0].netP, -37000, 'sold at the best times, Agile wins'); assert.strictEqual(q.deals[0].only, 'axle'); assert.strictEqual(q.cur, -6000); assert.strictEqual(q.best.t.name, 'EDF', 'but not while Dad has Axle');
    // 24 Dec 2026 (Billy): warn when prices are likely to move soon
    sc.current = { name: 'Go variable' }; Object.assign(sc.year, { nowP: 6000, cap: { from: '2027-01-01', pct: 24.2, set: true }, capAfter: { from: '2027-04-01', by: '2027-02-23' }, vatFrom: '2027-07-01' }); sc.tariffs.forEach(t => { t.yr.nowP = t.yr.netP; });
    let W = w.tfWarnings(sc, Date.UTC(2026, 11, 24, 9)); assert.ok(/24% for electricity on 1 January, in 8 days/.test(W[0].t) && W[0].hot, W[0].t); assert.ok(/still leave Dad about £330 a year better/.test(W[0].d), W[0].d); assert.ok(W.some(x => /April price cap is announced by 23 February/.test(x.t)) && W.some(x => /VAT/.test(x.t)));
    sc.year.cap = { from: '2027-04-01', by: '2027-02-23', set: false }; W = w.tfWarnings(sc, Date.UTC(2027, 0, 5, 9)); assert.ok(!W.some(x => x.hot), 'nothing is close on 5 January'); }
  vm.runInContext(g('tariffExitFee_') + g('tariffLatest_'), w); assert.deepStrictEqual(['This tariff has a £50 exit fee.', '<li>£75 Exit fee </li>', '£50 early exit fee per fuel', 'An exit fee of £100 per fuel', 'no exit fees'].map(d => w.tariffExitFee_({ description: d })), [5000, 7500, 5000, 10000, 0]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.tariffLatest_([{ code: 'D_GAS_V2', display_name: 'D V2', available_from: '2026-12-01' }, { code: 'D_V2', display_name: 'D V2', available_from: '2026-12-01' }, { code: 'D_V1', display_name: 'D V1', available_from: '2026-11-01' }]).map(p => p.code))), ['D_GAS_V2', 'D_V2'], 'E.ON\'s electricity version is kept beside its gas one');
  assert.strictEqual(w.dealName({ supplier: 'EDF', name: 'EDF Go Electric' }), 'EDF Go Electric'); assert.strictEqual(w.dealName({ supplier: 'Fuse', name: 'Smart' }), 'Fuse Smart');
  const r = w.tariffRecheck_({ days: 14, tariffs: [{ name: 'EDF Pod Power 12m v3', blocked: '' }, { name: 'Octopus Go', blocked: '' }, { name: 'EDF Heat Pump Tracker', blocked: 'needs a heat pump' }] }); assert.deepStrictEqual(r.tariffs.map(x => x.blocked), ['needs a Pod Point charger', '', 'needs a heat pump'], 'a comparison made before the rule is corrected too'); assert.strictEqual(w.tariffRecheck_(null), null);
}
{ // 24 Dec 2026: a day played with the battery at its best (TariffYear.gs)
  const w = { Math }; vm.createContext(w); vm.runInContext(read('TariffYear.gs').replace(/^if \(typeof module[^\n]*$/m, ''), w);
  const B = { cap: 14, kw: 7.5, ac: 8, exKw: 6, ec: 1, ed: 1, wear: 3 }, F = v => Array(48).fill(v), go = F(30).map((v, i) => i >= 1 && i < 11 ? 10 : v), z = F(0);
  let d = w.tyDay_({ load: F(0.5), pv: z }, F(20), z, B); assert.ok(Math.abs(d.impKwh - 12) < 1e-6 && Math.abs(d.impP - 240) < 1e-6, 'one price: the battery stays out of it');
  d = w.tyDay_({ load: F(0.5), pv: z }, go, z, B); assert.ok(Math.abs(d.impP - 120) < 1e-6, 'a day that fits in the battery is all bought cheap: ' + d.impP);
  d = w.tyDay_({ load: F(1), pv: z }, go, z, B); assert.ok(Math.abs(d.impP - (19 * 10 + 5 * 30)) < 1e-6, 'five kWh too many are bought at the day rate: ' + d.impP);
  const pk = z.map((v, i) => i >= 32 && i < 38 ? 32 : v); d = w.tyDay_({ load: z, pv: z }, go, pk, B); assert.ok(Math.abs(d.expKwh - 14) < 1e-6 && Math.abs(d.expP - 448) < 1e-6, 'fills cheap and sells at the peak');
  d = w.tyDay_({ load: z, pv: z }, go, F(12), B); assert.strictEqual(d.expKwh, 0, '2p a kWh does not cover 3p of wear');
  d = w.tyDay_({ load: z, pv: F(0).map((v, i) => i >= 20 && i < 30 ? 8 : 0) }, go, F(12), B); assert.ok(d.expKwh <= 40.01 && d.expKwh >= 29.9, 'export stays under 6 kW: ' + d.expKwh);
  d = w.tyDay_({ load: z, pv: z }, go, F(40), Object.assign({ solarOnly: true }, B)); assert.strictEqual(d.expP, 0, 'a solar-only export deal never pays for grid power out of the battery');
  d = w.tyDay_({ load: z, pv: z.map((v, i) => i === 24 ? 4 : 0) }, go, F(13), Object.assign({ solarOnly: true }, B)); assert.ok(Math.abs(d.expP - 26) < 1e-6, 'but it does pay for the solar: ' + d.expP);
  assert.strictEqual(JSON.stringify(w.tyNextCap_([{ from: '2026-10-01', unitP: 26.32 }, { from: '2027-01-01', unitP: 32.69 }], [], '2026-12-24')), JSON.stringify({ from: '2027-01-01', pct: 24.2, set: true })); assert.strictEqual(w.tyNextCap_([{ from: '2027-01-01', unitP: 32.69 }], [{ from: '2027-04-01', by: '2027-02-23' }], '2027-01-02').by, '2027-02-23');
  // 24 Dec 2026: the Tariffs page. When it is sold and how much of it came out of the battery
  d = w.tyDay_({ load: z, pv: z }, go, pk, B); assert.ok(Math.abs(d.soldKwh - 14) < 1e-6 && Math.abs(d.x48.slice(32, 38).reduce((a, v) => a + v, 0) - 14) < 1e-6, 'all 14 kWh came from the battery, at teatime');
  const D30 = (s, p, f, n) => Array.from({ length: n }, (_, i) => ({ date: 'd' + i, solis: s, helm: s - 25, plain: p, perfect: f }));
  const sh = x => JSON.stringify(x); assert.strictEqual(sh(w.tyShare_(D30(150, 200, 100, 25))), sh({ s: 0.5, h: 0.75, days: 25 }), 'half of what perfect selling would have made'); assert.strictEqual(w.tyShare_(D30(210, 200, 100, 25)).s, 0, 'worse than never selling counts as none'); assert.strictEqual(w.tyShare_(D30(150, 200, 100, 12)).s, null, 'too few days to say');
  assert.strictEqual(w.tyShare_(D30(150, 200, 100, 21), { d1: 1, d2: 1 }).days, 19, 'days Axle ran the battery are left out');

  { // Helm's share is by month: a summer month's figure is used for summer only
    const mm = (m, c) => ({ m, days: 30, su: m >= 3 && m <= 8, impP: c, expP: 0, impKwh: 10, expKwh: 0, soldKwh: 0, x: F(0) }), R = (a, b) => ({ standP: 5, carP: 7, days: 60, m: [a, b], q: [mm(0, a), mm(6, b)], impP: a + b, expP: 0, impKwh: 20, expKwh: 0, soldKwh: 0, sum: F(0), win: F(0), netP: a + b + 12 });
    const W = Array(12).fill(0); W[0] = 0.5; W[6] = 1; const o = w.tyMonths_(R(100, 200), R(60, 100), W); assert.deepStrictEqual([o.impP, o.netP, o.m[0], o.m[1]], [180, 192, 80, 100]); assert.strictEqual(w.tyMonths_(R(1, 2), null, W).netP, 15, 'a deal that never pays for battery power is untouched');
    const HY = { at: [{ nightP: 8, share: Array(12).fill(0.8) }, { nightP: 12, share: Array(12).fill(0.4) }] }; assert.strictEqual([5, 8, 10, 12, 20].map(x => w.tyHelmShare_(HY, x)[3]).join(), '0.8,0.8,0.6,0.4,0.4', 'a dearer night leaves fewer sales worth making'); assert.strictEqual(w.tyHelmShare_(null, 9), null);
    const same = w.tyMonths_(R(100, 200), R(60, 100), Array(12).fill(0)); assert.strictEqual(same.netP, 312); }
  assert.strictEqual(sh(w.tyWindow_(F(9).map((v, i) => i >= 46 || i < 12 ? 6.66 : 36))), '[23,6]', 'a cheap window over midnight'); assert.strictEqual(w.tyWindow_(F(20)), null);
  // price changes: a new version of a deal is a price change; only the ones that matter are told
  assert.strictEqual(w.tyKey_('EDF Go Electric 18m v5'), w.tyKey_('EDF Go Electric 18m v6')); assert.notStrictEqual(w.tyKey_('EDF Go Electric 18m v5'), w.tyKey_('EDF Go Electric 12m v5'));
  const c1 = w.tyChanges_({ e: { n: 'E v5', a: 6.66, d: 36 }, own: { n: 'Go', a: 9.4, d: 34.7, own: true } }, { e: { n: 'E v6', a: 7, d: 36 }, own: { n: 'Go', a: 9.4, d: 34.7, own: true }, n: { n: 'New', a: 1 } }, 5);
  assert.strictEqual(sh(c1), sh([{ at: 5, n: 'E v6', w: 'night', o: 6.66, v: 7, own: false }]));
  const T = (o) => Object.assign({ bestK: 'e', best: 'E', save: 46400, wasSave: 46400, step: '' }, o);
  assert.strictEqual(w.tyNews_(null, T({}), []), null, 'the first run says nothing'); assert.strictEqual(w.tyNews_({ bestK: 'e', step: '' }, T({}), c1), null, 'another deal moving a little says nothing');
  assert.ok(/night 9.4p to 10.9p/i.test(w.tyNews_({ bestK: 'e', step: '' }, T({}), [{ own: true, w: 'night', o: 9.4, v: 10.9 }]).body)); assert.ok(/changing/.test(w.tyNews_({ bestK: 'e', step: '' }, T({ step: 'A new price starts on 1 January.' }), []).title));
  assert.strictEqual(w.tyNews_({ bestK: 'x', step: '' }, T({ wasSave: 45000 }), []), null, 'two deals £14 apart swapping places is no news'); assert.ok(/different tariff/.test(w.tyNews_({ bestK: 'x', step: '' }, T({ wasSave: 20000 }), []).title));
  // export prices off the suppliers' own pages
  const fm = fs.readFileSync(path.join(__dirname, '../../tariffs/fetch.mjs'), 'utf8'), pf = vm.runInNewContext('(' + fm.slice(fm.indexOf('function pagePrice'), fm.indexOf('\n}\n', fm.indexOf('function pagePrice')) + 2) + ')', { RegExp, String, Number });
  assert.strictEqual(pf('<h3>Export Exclusive 12m V3</h3><li>18p per kWh</li><h3>Export 12m V2</h3><ul><li><b>13p</b> per kWh for the energy', /\bExport 12m V\d+\b/i).p, 13); assert.strictEqual(pf('<p>Export 12m V2 has gone</p>', /\bExport 12m V\d+\b/i), null); assert.strictEqual(pf('Single Rate Variable Export and pays 12.5p/kWh', /Single Rate Variable Export/i).p, 12.5);
  w.PROJ_WEATHER = [{ w: 1, k: 1 }]; w.battery2SolarLocal_ = () => z; const mo = Array.from({ length: 12 }, (_, i) => ({ ym: '2027-' + String(i + 1).padStart(2, '0'), days: 30, pv: 0, load: 12 })), pr = idx => w.tyPair_(mo, F(1 / 48), 51.8, B, 0, F(20), 0, () => z, idx).netP;
  assert.ok(Math.abs(pr() - 12 * 20 * 360) < 1e-3 && Math.abs(pr(Array(12).fill(1).map((v, i) => i < 6 ? 1 : 1.25)) - 12 * 20 * 360 * 1.125) < 1e-3, 'a rise half way through the year costs half of it');
  const cp = w.tyCapPath_([1.26, 1.26, 1.26, 1.25, 1.134].map(b => ({ base: b, lo: b, hi: b })), ['2027-01', '2027-02', '2027-03', '2027-04', '2027-07'].map(ym => ({ ym })), [{ from: '2026-10-01', unitP: 26.32 }, { from: '2027-01-01', unitP: 32.69 }], '2026-12-24').map(x => Math.round(x.base * 1000) / 1000);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(cp)), [1.242, 1.242, 1.242, 1.232, 1.118], 'electricity has its own rise, then follows the forecast');
  { // 24 Dec 2026 audit: two cars month by month, whose saving it is, and the day's shape by season
    const C = { milesPerWallKwh: 2, season: Array(12).fill(1).map((v, i) => i === 0 ? 1.5 : 1), billyMiles: 7300, dadMiles: 7300, dadFrom: '2027-04-16' }, near = (x, y) => Math.abs(x - y) < 1e-9;
    let c = w.tyCars_(C, mo, null, { on: false }); assert.ok(near(c.b[0], 15) && near(c.b[5], 10) && c.byear === 3650 && c.miles === 7300, 'the miles he gave, more in the cold');
    assert.ok(c.d[2] === 0 && near(c.d[3], 5) && near(c.d[4], 10) && c.dadFrom === '2027-04-16', 'Dad\'s car from the middle of April');
    const seen = { kwh: 30 * 30, days: 30, months: Array(12).fill(0).map((v, i) => i === 0 ? 30 : 0) }; c = w.tyCars_(C, mo, seen, { on: true, week: 280 }); assert.ok(near(c.b[5], 15), '30 cold days at 30 kWh are 20 on an average day, half way from 10: ' + c.b[5]); assert.ok(near(c.d[0], 30) && c.dadFrom === null, 'his own miles once his car is switched on');
    assert.ok(near(w.tyCars_(C, mo, Object.assign({}, seen, { days: 10 }), null).b[5], 10), 'ten days are too few');
    c = w.tyCars_(Object.assign({}, C, { dadFrom: null }), mo, null, { on: false }); assert.ok(c.d.every(v => v === 0) && c.dadOn === false, 'Dad\'s car is left out until it is switched on'); assert.ok(w.tyCars_(Object.assign({}, C, { dadFrom: null }), mo, null, { on: true, week: 140 }).d[0] > 0);
    const cars = mo.map((m, i) => i < 3 ? 0 : 10), t = w.tyPair_(mo, F(1 / 48), 51.8, B, cars, F(20), 0, () => z); assert.ok(near(t.carP, 9 * 30 * 10 * 20) && near(t.q[0].cheap, 20), 'the second car only from April');
    const sh = w.tyShapes_(F(1), F(3), [1, 0.5, 0].concat(Array(9).fill(0))); assert.deepStrictEqual([sh[0][5], sh[1][5], sh[2][5]], [3, 2, 1]);
    const warm = JSON.parse('[' + read('Config.gs').match(/warmShape: \{ s: \[([^\]]+)\]/)[1] + ']'); assert.ok(warm.length === 48 && Math.abs(warm.reduce((x, y) => x + y) - 1000) < 2, 'a whole day'); }
  assert.ok(!w.tyGoes_({ sid: 'eonnext', name: 'Next Drive', slotI: go }, { sid: 'eonnext', name: 'Export Exclusive' }) && w.tyGoes_({ sid: 'eonnext', name: 'Next Fixed', slotI: F(25) }, { sid: 'eonnext', name: 'Export Exclusive' }) && !w.tyGoes_({ sid: 'edf', name: 'x', slotI: go }, { sid: 'octopus', name: 'Agile Outgoing' }), 'only export deals that go with it');
}
{ // 24 Dec 2026: Energy's bought and sold are the same figures as Money's (finished days) and Home's (today)
  const app = read('App.html'), k = app.indexOf('  function dayBought('), e = app.indexOf('\n  }\n', k) + 5, w = { Math, num: v => typeof v === 'number' && isFinite(v) }; vm.createContext(w); vm.runInContext(app.slice(k, e), w);
  const T = { importKwh: 20.6, importCheapKwh: 19.59, exportKwh: 0.2, exportP: 4, carKwh: 35.53, carFromBatteryKwh: 3 }, J = x => JSON.parse(JSON.stringify(x));
  let b = J(w.dayBought({ fullDay: true, totals: T }, { import_kwh: 50.55, import_cheap_kwh: 49.71, src: 'meter', export_kwh: 0.15, export_p: 3 })); assert.deepStrictEqual([b.kwh, b.cheapKwh, Math.round(b.carKwh * 100) / 100, b.carIn, b.soldKwh, b.soldP], [50.55, 49.71, 32.53, true, 0.15, 3], 'the meter sees house and car');
  b = J(w.dayBought({ fullDay: true, totals: T }, { import_kwh: 19.9, import_cheap_kwh: 18.9, src: 'inverter', export_kwh: 0.2, export_p: 4 })); assert.deepStrictEqual([b.kwh, b.carIn], [19.9, false], 'before the meter day is in, the car is on top');
  b = J(w.dayBought({ fullDay: false, totals: T, live: { cheapKwh: 18, otherKwh: 0.7, exportKwh: 0.1, exportP: 2 } }, null)); assert.deepStrictEqual([Math.round(b.kwh * 10) / 10, b.cheapKwh, b.soldKwh, b.soldP], [18.7, 18, 0.1, 2], "today is Home's figure");
  const k2 = app.indexOf('  function soldWhen('), e2 = app.indexOf('\n  }\n', k2) + 5, at = i => String(Math.floor(i / 2)).padStart(2, '0') + (i % 2 ? ':30' : ':00'); vm.runInContext(app.slice(k2, e2), w);
  assert.strictEqual(w.soldWhen([[18, 19], [32, 33]], at), '09:00–09:30 and 16:00–16:30'); assert.strictEqual(w.soldWhen([[32, 35]], at), '16:00–17:30'); assert.strictEqual(w.soldWhen([[18, 19], [32, 33], [40, 42]], at), '3 times between 09:00 and 21:00');
  b = J(w.dayBought({ fullDay: true, totals: { importKwh: 5, importCheapKwh: 4, exportKwh: 1, exportP: 9 } }, null)); assert.deepStrictEqual([b.kwh, b.carKwh, b.soldP], [5, 0, 9]);
}
{ // 24 Dec 2026: months, payback, faults, this morning's forecast (Extras.gs) and how long the battery lasts (App.html)
  const vmx = require('vm'), fx = require('fs'), Px = require('path'), A = require('assert'), c = { Math, String, Number, Object, JSON, isFinite, isNaN };
  vmx.createContext(c); vmx.runInContext(fx.readFileSync(Px.join(__dirname, '..', 'Extras.gs'), 'utf8'), c);
  const M = c.moneyMonths_([{ date: '2026-11-29', dad_p: 200, nosolar_bill_p: 700, export_p: 50, pv_kwh: 5 }, { date: '2026-12-01', dad_p: 300, nosolar_bill_p: 650, export_p: 0, pv_kwh: 2, car: { p: 334 } }, { date: '2026-12-02', dad_p: null, pv_kwh: 1 }]);
  A.deepStrictEqual(JSON.parse(JSON.stringify(M)).map(m => [m.ym, m.days, m.costP, m.savedP, m.carP]), [['2026-11', 1, 200, 500, 0], ['2026-12', 1, 300, 350, 334]]);
  A.strictEqual(c.payback_(M, '100').pct, 8.5); A.strictEqual(c.payback_(M, '').pct, null); A.strictEqual(c.monthText_(M, '2026-11'), null, 'a part month is not summed up');
  { const wa = fx.readFileSync(Px.join(__dirname, '..', 'WebApp.gs'), 'utf8'); A(/'solarBias', 'months'\]\.forEach/.test(wa) && /out\.payback = /.test(wa), 'the months reach the screen'); }
  A.strictEqual(c.invFault_(3), null); A.strictEqual(c.invFault_(6), null, 'bypass is not a fault'); A.strictEqual(c.invFault_(null), null); A.strictEqual(c.invFault_(0x1060), null); A.strictEqual(c.invFault_(0x2012).text, 'Lost contact with the battery'); A.strictEqual(c.invFault_(0x1010).code, '1010'); A.strictEqual(c.invFault_(0x1999).text, 'Unknown fault');
  A.deepStrictEqual(JSON.parse(JSON.stringify(c.pvMorningLine_({ east: [null, 0.5], west: [0, 0.25] }))).east.slice(0, 2), [0, 0.5]); A.strictEqual(c.pvMorningLine_({ east: [null], west: [] }), null);
  { // this morning's prediction stays put once the sun is up, and is kept for later days
    const props = {}, tab = []; let day = { east: [0, 1], west: [0, 1] }, H = 3; Object.assign(c, { PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) }, localDate_: t => new Date(t).toISOString().slice(0, 10), Date,
      parseJson_: (x, d) => { try { return JSON.parse(x) || d; } catch (e) { return d; } }, hourOf_: d => d.getUTCHours(), smEngineDay_: () => day, dayStartMs_: d => Date.parse(d + 'T00:00:00Z'), msOf_: x => new Date(x).getTime(), sheet_: () => ({ appendRow: r => tab.push(r) }), lastRows_: () => tab });
    const T = h => Date.parse('2026-12-24T00:00:00Z') + h * 3600e3; c.pvMorningKeep_(T(3)); day = { east: [0, 2], west: [0, 2] }; A.strictEqual(c.pvMorningKeep_(T(6.5)).east[1], 2, 'newer before sunrise'); day = { east: [0, 9], west: [0, 9] };
    A.strictEqual(c.pvMorningKeep_(T(8)).east[1], 2, 'fixed after 07:00'); c.pvMorningKeep_(T(12)); A.strictEqual(tab.length, 1, 'kept once'); A.strictEqual(c.pvMorningFor_('2026-12-24', T(40)).east[1], 2, 'a past day shows the prediction it showed'); A.strictEqual(c.pvMorningFor_('2026-12-20', T(40)), null);
    A.strictEqual(c.pvTomorrow_(T(8)), 9); }
  const app = fx.readFileSync(Px.join(__dirname, '..', 'App.html'), 'utf8'), k = app.indexOf('  function battLasts('), e = app.indexOf('\n  }\n', k) + 5, w = { Math, num: v => v !== null && v !== undefined && v !== '' && isFinite(Number(v)) };
  vmx.createContext(w); const c0 = app.indexOf('  function cheapMax('); vmx.runInContext(app.slice(c0, app.indexOf('  function cheapNow(', c0)) + app.slice(k, e), w); const plan = (n, load, pv) => Array.from({ length: n }, (_, i) => ({ t: i * 1800e3, impP: i < n - 1 ? 34.7 : 9.4, loadKw: load, pvKw: pv || 0 }));
  let b = w.battLasts(plan(21, 1), 100, 16, 0); A(b.say === 'lasts' && b.emptyAt === null && Math.abs(b.marginKwh - (0.88 * 16 * 0.94 - 10.4)) < 0.01, 'spare after 10 hours at 1 kW'); b = w.battLasts(plan(21, 1), 42, 16, 0);
  A.strictEqual(b.say, 'out'); A(Math.abs(b.emptyAt / 3600e3 - 4.512 / 1.04) < 0.01); A(Math.abs(b.costP - (10.4 - 4.512) * 34.7) < 1); A.strictEqual(w.battLasts(plan(21, 1), 75, 16, 0).say, 'close', 'a kWh short is too close to call');
  A.strictEqual(w.battLasts(plan(21, 1), 12, 16, 0).say, 'empty'); A.strictEqual(w.battLasts(plan(1, 1), 50, 16, 0), null, 'nothing to say in the cheap rate'); const flat = plan(21, 1).map(p => Object.assign({}, p, { impP: 33.05 })); A.strictEqual(w.battLasts(flat, 12, 16, 0), null, 'one price all day: no cheap rate to last until');
  A.strictEqual(w.cheapMax([33.05, 33.05]), null, 'one price'); A.strictEqual(w.cheapMax([34.7, 33.05]), null, 'the night one price gives way to another'); { const t = w.cheapMax([6.66, 35.92, 35.92]); A(t > 6.66 && t < 35.92, 'EDF\'s night'); } A(w.cheapMax([18, 40]) >= 18, 'a dear night rate still counts, where "under 15p" missed it'); A.strictEqual(w.battLasts(plan(21, 1, 2), 12, 16, 0).say, 'lasts', 'solar carries it');
}
console.log('review tests passed');
{ // 24 Dec 2026: Home and the Helm tab show one saving for a day (Home said 16p cheaper, the Helm tab "same")
  const { helmRealRows_, helmSaveP_ } = require('../HelmReal.gs'), day = { date: '2026-12-23', status: 'ok', solis_cost_p: 224, ours_cost_p: 208, plain_cost_p: 224, perfect_cost_p: 200 };
  assert.strictEqual(helmSaveP_(helmRealRows_([day], { '2026-12-23': { method: 'min', diff: 0, plainDiff: 0, perfDiff: -8 } })[0]), 0, 'under 10p counts as the same'); assert.strictEqual(helmSaveP_(helmRealRows_([day], { '2026-12-23': { method: 'min', diff: -27 } })[0]), 27);
  assert.strictEqual(helmSaveP_(helmRealRows_([day], {})[0]), null, 'not worked out yet is not "the same"');
  // the standing check on figures that show on more than one screen
  const { figuresAgree_ } = require('../HelmReal.gs'), row = { date: '2026-12-23', status: 'ok', pv_kwh: 6, load_kwh: 20, dad_p: 276, helm_save_p: 0 }, pic = { totals: { pvKwh: 6, loadKwh: 20 }, costP: { solis: 224, ours: 224 } }, mon = [{ ym: '2026-12', days: 1, costP: 276 }];
  assert.deepStrictEqual(JSON.parse(JSON.stringify(figuresAgree_([row], { '2026-12-23': pic }, mon, '2026-12-10'))), { n: 1, bad: [] });
  assert.ok(/Helm's saving on 2026-12-23: 16 and 0p/.test(figuresAgree_([Object.assign({}, row, { helm_save_p: 16 })], { '2026-12-23': pic }, mon, '2026-12-10').bad[0]), 'this morning\'s mix-up would have been caught');
  assert.ok(/Solar made/.test(figuresAgree_([Object.assign({}, row, { pv_kwh: 5 })], { '2026-12-23': pic }, mon, '2026-12-10').bad[0])); assert.ok(/Dad's cost on 2026-12/.test(figuresAgree_([row], {}, [{ ym: '2026-12', days: 1, costP: 300 }], '2026-12-10').bad[0]));
  assert.strictEqual(figuresAgree_([row], { '2026-12-23': Object.assign({}, pic, { totals: {} }) }, [{ ym: '2026-12', days: 9, costP: 900 }], '2026-12-10').bad.length, 0, 'missing figures and part months are not mismatches');
  { // replay money must never be set against a bill: the new app may not read raw costs, and the log may not carry them
    const app = read('App.html'), wa = read('WebApp.gs'); ['ours_cost_p', 'solis_cost_p', 'ours_bill_p', 'perfect_bill_p', 'plain_bill_p', 'predbat_bill_p'].forEach(k => assert.ok(!app.includes(k), 'App.html reads ' + k));
    assert.ok(!/(ours|perfect|plain|predbat)_bill_p/.test(wa), 'the daily rows carry no replay money dressed as a bill'); assert.ok(!/\boursP\b\s*[<>-]\s*d\.houseP|houseP\s*-\s*d\.oursP/.test(app)); }
  const ap = read('App.html'); assert.ok(!/ours_bill_p/.test(ap), 'no screen takes Helm\'s saving from the bill'); assert.ok(/num\(r\.helm_save_p\)/.test(ap) && /num\(d\.saveP\)/.test(ap));
}
{ // 24 Dec 2026: gas deals on the Tariffs page (moved from the classic app)
  const ap = read('App.html'), kf = n => { const q = ap.indexOf('  function ' + n + '('), l = ap.slice(q, ap.indexOf('\n', q)); return /\}$/.test(l) ? l + '\n' : ap.slice(q, ap.indexOf('\n  }\n', q) + 5); }, g = { Math, Number, String, Intl, isFinite, Array }; vm.createContext(g);
  vm.runInContext(['num', 'fmt', 'dealName', 'yearPounds', 'gasName', 'gasView'].map(kf).join(''), g);
  const cur = { code: 'A', name: 'Flexible Octopus', costP: 90000 }, U = { days: 30 }, D = (code, name, diffP, blocked) => ({ code, name, supplier: '', diffP, costP: 90000 + diffP, blocked: blocked || '' });
  const v = g.gasView({ current: cur, usage: U, deals: [D('A', 'Flexible Octopus', 0), D('B', 'Dear', 5000), D('C', 'Octopus 12M Fixed', -6000), D('X', 'Members only', -9000, 'not open')] });
  assert.strictEqual(v.best.d.code, 'C', 'never a deal he can\'t take, nor his own'); assert.ok(/would save about £60 a year/.test(v.head)); assert.ok(/Nothing beats/.test(g.gasView({ current: cur, usage: U, deals: [D('B', 'Dear', 5000)] }).head)); assert.ok(/is fine/.test(g.gasView({ current: cur, usage: U, deals: [D('B', 'Near', -900)] }).head));
  assert.strictEqual(g.gasView({ error: 'x' }), null); assert.strictEqual(g.gasView({ current: cur, usage: { days: 0 } }), null);
}
{ // 24 Dec 2026: "Needs attention" at the top of Home: only when something does
  const w = { Object, Number, String, Math, Date, Intl, INV_FAULTS_: {}, INV_NOT_FAULTS_: {} }; vm.createContext(w); const ex = read('Extras.gs'); vm.runInContext(ex.slice(ex.indexOf('function troubles_('), ex.indexOf('function troublesNow_(')), w);
  const ok = { fault: null, faultSeen: true, panels: { roofs: { east: { pct: 107, low: false } } }, gwAgeMin: 0.2, loggerDownMin: 0 }; assert.strictEqual(w.troubles_(ok).length, 0);
  assert.strictEqual(w.troubles_(Object.assign({}, ok, { fault: { code: '1015', text: 'No grid' }, faultSeen: false })).length, 0, 'a blip says nothing'); assert.ok(/No grid/.test(w.troubles_(Object.assign({}, ok, { fault: { code: '1015', text: 'No grid' } }))[0].t));
  assert.strictEqual(w.troubles_(Object.assign({}, ok, { gwAgeMin: 40, loggerDownMin: 40, fault: { code: '1', text: 'old' } })).map(x => x.k).join(), 'gateway', 'a quiet gateway is one message, not three'); assert.strictEqual(w.troubles_(Object.assign({}, ok, { panels: { roofs: { west: { pct: 60, low: true } } } }))[0].go, 'energy');
  const ap = read('App.html'), kf = n => { const q = ap.indexOf('  function ' + n + '('), l = ap.slice(q, ap.indexOf('\n', q)); return /\}$/.test(l) ? l + '\n' : ap.slice(q, ap.indexOf('\n  }\n', q) + 5); };
  vm.runInContext("var TZ = 'Europe/London';" + ['num', 'fmt', 'gbp', 'hhmm', 'localDate', 'addDays', 'dayName', 'daysBetween', 'homeAlerts'].map(kf).join(''), w);
  const now = Date.UTC(2026, 11, 24, 15), good = { trouble: [], readAt: now - 60e3, batt: { say: 'lasts' }, cap: { from: '2027-01-01', pct: 24.2, set: true }, health: [{ name: 'A', ok: true }], now };
  assert.strictEqual(w.homeAlerts(good).length, 0, 'eight days before a price change, all is well'); assert.ok(/rise in 7 days/.test(w.homeAlerts(Object.assign({}, good, { now: now + 864e5, readAt: now + 864e5 }))[0].t));
  assert.strictEqual(w.homeAlerts(Object.assign({}, good, { batt: { say: 'out', emptyAt: now + 5 * 36e5, cheapAt: now + 9 * 36e5, costP: 150 } })).length, 0, 'five hours off is not news'); assert.ok(/runs out at about 17:00/.test(w.homeAlerts(Object.assign({}, good, { batt: { say: 'out', emptyAt: now + 2 * 36e5, cheapAt: now + 9 * 36e5, costP: 150 } }))[0].t));
  const st = w.homeAlerts(Object.assign({}, good, { readAt: now - 2 * 36e5, health: [{ name: 'Solis inverter readings', ok: false, detail: 'x' }, { name: 'Weather forecast', ok: false, detail: 'Updated 8 h ago' }] })); assert.strictEqual(st.map(x => x.k).join(), 'readings,health', 'stopped readings are said once'); assert.ok(/Weather forecast/.test(st[1].t));
  assert.strictEqual(w.homeAlerts(Object.assign({}, good, { health: [{ name: 'Weather copy on GitHub', ok: false, detail: 'x' }] })).length, 0, 'a late back-up copy is not news');
  assert.strictEqual(w.homeAlerts(Object.assign({}, good, { batt: { say: 'empty', cheapAt: now + 9 * 36e5 } })).length, 0, 'a battery at its lowest on a winter evening is ordinary: Home says so below, not as a warning');
}
{ // 24 Dec 2026: the to-do list on Home
  const w = { Object, Number, String }; vm.createContext(w); vm.runInContext(read('Actions.gs'), w);
  const A = [{ id: 'a', t: 'A', due: '2026-12-31' }, { id: 'b', t: 'B', auto: 'bright' }, { id: 'c', t: 'C', due: '2026-12-20' }], L = w.actionsList_(A, { done: { a: 5 }, mine: [{ id: 'm1', t: 'Mine', due: '2026-12-25' }] }, { bright: false }, '2026-12-24');
  assert.strictEqual(L.map(x => x.id).join(), 'c,m1,b,a', 'late first, then by date, then undated, done last'); assert.ok(L[0].late && !L[1].late); assert.strictEqual(w.actionsList_(A, null, { bright: true }, '2026-12-24').find(x => x.id === 'b').self, true, 'Bright ticks itself off once it is connected');
  const ids = w.ACTIONS_.map(x => x.id); assert.strictEqual(new Set(ids).size, ids.length); w.ACTIONS_.forEach(x => assert.ok(x.t.length <= 70 && (!x.url || /^https:/.test(x.url)) && (!x.go || new RegExp("'" + x.go + "'").test(read('App.html'))), x.id));
  assert.ok(/requireOwner_\(\)/.test(String(w.actionSet)) && /requireOwner_\(\)/.test(String(w.actionAdd)) && /requireOwner_\(\)/.test(String(w.actionRemove)) && /isOwner_\(\)/.test(String(w.getActions)), 'Billy\'s link only');
}
