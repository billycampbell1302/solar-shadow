// Run with: node src/test/audit.test.js
// Checks for the fixes made after the 16 Dec 2026 audit.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const dir = path.join(__dirname, '..');
const ctx = { console, Math, JSON, Object, Number, String, Array, Date, isFinite, isNaN, Float64Array, Int16Array, Uint8Array, module: undefined };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(dir, 'Planner.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(dir, 'Helm.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(dir, 'Safety.gs'), 'utf8'), ctx);
let n = 0;
const ok = (c, msg) => { assert.ok(c, msg); n++; };

// 1. plan() against a plain search that prices every move from scratch (the method before the speed-up): same value on random horizons
function slow(slots, soc0, over) {
  const p = ctx.plannerParams_(over), K = slots.length, N = p.levels, W = N + 1, V = new Float64Array((K + 1) * W);
  let termP = p.terminalPencePerKwh * p.etaDischarge;
  if (p.terminalAuto) { let a = 1e9, b = 0; slots.forEach(s => { a = Math.min(a, s.imp); b = Math.max(b, s.imp); }); termP = Math.max(1, Math.min(a / (p.etaCharge * p.etaDischarge) + p.wearPencePerKwh, b * p.etaDischarge - p.wearPencePerKwh)); }
  for (let i = 0; i <= N; i++) V[K * W + i] = i < p.minLevel ? 1e9 : -termP * i * p.step;
  const up = Math.floor(p.maxChargeKw * p.etaCharge * p.dt / p.step + 1e-9), dn = Math.floor(p.maxDischargeKw * p.dt / p.etaDischarge / p.step + 1e-9);
  for (let k = K - 1; k >= 0; k--) for (let i = p.minLevel; i <= N; i++) {
    let best = 1e18;
    for (let j = Math.max(p.minLevel, i - dn); j <= Math.min(N, i + up); j++) {
      const dE = (j - i) * p.step, b = ctx.powerFor_(dE, p), g = ctx.gridFor_(slots[k], b, p);
      if (b > 0 && ((p.importMaxKw && g > p.importMaxKw + 1e-9) || (p.supplyMaxKw && !p.carYields && slots[k].car > 0 && g + slots[k].car > p.supplyMaxKw + 1e-9))) continue;   // 20 Dec 2026: inverter 60 A (house + battery), main fuse 80 A with the car
      const c = ctx.slotCostP_(slots[k], g, p) + (dE < 0 ? -dE * p.wearPencePerKwh : 0) + (b > 0 && g > 0 ? Math.min(b, g) * p.dt * (p.tradeMarginPencePerKwh || 0) : 0) + (p.chargeSoonerPence && b > 0 && g > 0 ? Math.min(b, g) * p.dt * p.chargeSoonerPence * k : 0) + V[(k + 1) * W + j];
      if (c < best) best = c;
    }
    V[k * W + i] = best;
  }
  return V[Math.max(p.minLevel, Math.min(N, Math.round(soc0 / p.step)))];
}
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let t = 0; t < 12; t++) {
  const h = []; for (let k = 0; k < 48; k++) { const hr = k / 2; h.push({ t: k, imp: hr >= 0.5 && hr < 5.5 ? 9.4 : 34.71, exp: 5 + rnd() * 40, pv: hr > 8 && hr < 16 ? rnd() * 5 : 0, load: 0.3 + rnd() * 2, car: t % 2 && hr >= 1 && hr < 4 ? 7 : 0 }); }
  const over = { capKwh: 14.4, maxChargeKw: 7.5, maxDischargeKw: 7.5, exportEnabled: true, brownExportOk: true, chargeSoonerPence: 0.01, importMaxKw: 13.8, supplyMaxKw: t % 4 === 1 ? 14 : 18.4, carYields: t % 3 === 0 };
  const s0 = 3 + t; ok(Math.abs(ctx.plan(h, s0, over).value - slow(h, s0, over)) < 1e-9, 'fast plan() matches the plain search, case ' + t);
}

// 2. the 11% overnight target can now be met
const night = []; for (let k = 0; k < 96; k++) { const hr = (18 + k / 2) % 24; night.push({ t: k, imp: hr >= 0.5 && hr < 5.5 ? 9.4 : 34.71, exp: 0, pv: hr > 9 && hr < 15 ? 3 : 0, load: 0.6, car: 0 }); }
const p0 = ctx.plannerParams_({}), idx = ctx.cheapWindowEnd_(night);
ok(ctx.plan(night, 6, {}, { idx: idx, kwh: 0.11 * p0.capKwh, exact: true }).feasible, '11% target feasible');

// 3. a daytime hold survives into the would-send windows when the rows carry g and exp (as runPlan_ now passes them)
const T0 = Date.UTC(2026, 11, 4, 8, 0), day = [];
for (let k = 0; k < 96; k++) { const hr = (8 + k / 2) % 24; day.push({ t: T0 + k * 1800e3, load: 0.9 + (hr >= 16.5 && hr < 22 ? 1 : 0), pv: hr > 9 && hr < 15 ? 0.4 : 0, imp: hr >= 0.5 && hr < 5.5 ? 9.4 : 34.71, exp: hr >= 16 && hr < 19 ? 48 : 15, car: 0 }); }
const over2 = { capKwh: 14.4, maxChargeKw: 7.5, maxDischargeKw: 7.5, exportEnabled: true, brownExportOk: true };
const pl = ctx.planRobust(day, 14.4, Object.assign({ robust: {} }, over2));
const rows = pl.slots.map((r, i) => ({ t: r.t, a: ctx.classify(day[i], r), b: r.b, g: r.g, soc: r.soc, load: day[i].load, pv: day[i].pv, imp: day[i].imp, exp: day[i].exp }));
ctx.helmHoldRule_(rows, ctx.plannerParams_(over2));
const wins = ctx.helmCommands_(rows, 14.4, { exportMaxKw: 6, houseKw: 0.4, maxWindowsEach: 6, nowMs: T0 }).send;
ok(wins.some(w => w.kind === 'hold' && w.from === T0), 'daytime hold is sent');
ok(/g: r\.g/.test(fs.readFileSync(path.join(dir, 'Logger.gs'), 'utf8')) && /exp: slots\[i\]\.exp \}/.test(fs.readFileSync(path.join(dir, 'Logger.gs'), 'utf8')), 'runPlan_ passes g and exp to the safety run');

// 4. load model: a reading at :20 belongs to its own half hour
ok(/slot = Math\.floor\(hourOf_\(t\) \* 2\) % 48/.test(fs.readFileSync(path.join(dir, 'Forecast.gs'), 'utf8')), 'loadModel_ bins readings by the half hour they are in');

// 5. engine feed: 6 hours overnight, 3 by day
vm.runInContext(fs.readFileSync(path.join(dir, 'SolarModel.gs'), 'utf8').replace(/^var [A-Z_]+ = .*$/mg, ''), ctx);
ok(ctx.smEngineMaxAgeMs_(Date.UTC(2026, 11, 16, 1, 30)) === 6 * 3600e3 && ctx.smEngineMaxAgeMs_(Date.UTC(2026, 11, 16, 12, 0)) === 3 * 3600e3, 'engine feed age limit');

// 20 Dec 2026: Helm only rewrites the inverter when the new slots are worth it, and the hand-back rules use the gateway's readings
{
  const p = ctx.plannerParams_({ capKwh: 14.4, maxChargeKw: 7.5, maxDischargeKw: 7.5, exportEnabled: true, brownExportOk: true });
  const T0 = Date.UTC(2026, 11, 21, 0, 0), S = 1800e3, rows = [];
  for (let k = 0; k < 48; k++) { const hr = k / 2; rows.push({ t: T0 + k * S, load: 0.5, pv: 0, imp: hr >= 0.5 && hr < 5.5 ? 9.4 : 34.7, exp: hr >= 16 && hr < 19 ? 30 : 12 }); }
  const night = [{ kind: 'charge', from: T0 + 1 * S, to: T0 + 11 * S, kw: 7.5 }];
  ok(Math.abs(ctx.helmChangeWorthP_(night, night, rows, 3, p)) < 1e-9, 'the same slots are worth nothing');
  const shifted = [{ kind: 'charge', from: T0 + 1 * S, to: T0 + 10 * S, kw: 7.5 }];   // ends half an hour earlier: the battery is already full by then
  ok(Math.abs(ctx.helmChangeWorthP_(night, shifted, rows, 3, p)) < 5, 'a small change is worth under 5p: ' + ctx.helmChangeWorthP_(night, shifted, rows, 3, p));
  ok(ctx.helmChangeWorthP_([], night, rows, 3, p) > 100, 'adding the night charge is worth a lot: ' + ctx.helmChangeWorthP_([], night, rows, 3, p));
  const props = {}, P = { getProperty: k => props[k] === undefined ? null : props[k] };
  ctx.parseJson_ = (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } }; ctx.msOf_ = t => new Date(t).getTime();
  const now = T0 + 20 * 60e3;
  props.LAST_READING = JSON.stringify({ time: new Date(now - 40 * 60e3).toISOString(), m: {} }); props.FAILS = '3';
  let lv = ctx.helmLiveState_(P, now); ok(lv.age > 39 && lv.fails === 3, 'without the gateway: SolisCloud decides');
  props.LOCAL_READING = JSON.stringify({ time: new Date(now - 30e3).toISOString(), m: {} });
  lv = ctx.helmLiveState_(P, now); ok(lv.age < 1 && lv.fails === 0, 'with the gateway fresh: no hand-back for a SolisCloud outage');
  props.LOCAL_READING = JSON.stringify({ time: new Date(now - 20 * 60e3).toISOString(), m: {} });
  lv = ctx.helmLiveState_(P, now); ok(lv.age > 19 && lv.fails === 3, 'gateway quiet too: the counts stand');
}
console.log('audit.test.js: ' + n + ' checks passed');
