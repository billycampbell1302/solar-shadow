// "What the battery is doing, and why" (src/Why.gs): the right words for each slot, the reason from the plan's prices, and "the same" only when it is.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert'), S = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const c = { console }; vm.createContext(c); const L = S('Local.gs'), i = L.indexOf('function invState_('); vm.runInContext(L.slice(i, L.indexOf('\n}', i) + 2) + '\n' + S('Why.gs'), c);
const T0 = Date.UTC(2026, 11, 30, 19, 0), H = 1800e3, at = (h, m) => Date.UTC(2026, 11, 30, h, m || 0), hm = ms => new Date(ms).toISOString().slice(11, 16);
const rows = (o) => Array.from({ length: 48 }, (_, k) => { const t = T0 + k * H, h = new Date(t).getUTCHours() + new Date(t).getUTCMinutes() / 60; return Object.assign({ t, load: 0.6, pv: h >= 10 && h < 14 ? 1.5 : 0, imp: h >= 0.5 && h < 5.5 ? 9.4 : 34.7, exp: h >= 16 && h < 19 ? 30 : 12 }, o ? o(h) : {}); });
const W = (m, wins, o) => c.whyBattery_(Object.assign({ now: T0 + 60e3, m: Object.assign({ pvKw: 0, loadKw: 0.6, gridKw: 0, battKw: -0.6, socPct: 60 }, m), floorPct: 12, rows: rows(), wins, hm, eff: 0.85 }, o)), J = x => JSON.stringify(x);
const night = [{ kind: 'charge', from: at(24, 30), to: at(29, 30), kw: 3 }];
{ const r = W({}, night); assert.strictEqual(r.doing, 'The battery is running the house'); assert(r.helm.same && r.helm.why === 'it saves buying at 34.7p', J(r));
  assert(r.next.at === at(24, 30) && r.next.say === 'fill it from the grid' && r.next.why === 'power is 9.4p, the cheapest coming up. It\'s 34.7p from 05:30', J(r.next)); }
{ const r = W({ gridKw: -3, battKw: -3.6 }, night); assert(r.doing === 'The battery is selling to the grid' && !r.helm.same && r.helm.say === 'run the house from it', J(r)); }
{ const r = W({ socPct: 12, battKw: 0, gridKw: 0.6 }, night); assert(/at its lowest/.test(r.doing) && r.helm.same && r.helm.why === null, J(r)); }
{ const r = W({ battKw: 0, gridKw: 0.6 }, night); assert(/holding/.test(r.doing) && !r.helm.same, 'Solis AI holds, Helm would use it: ' + J(r)); }
{ const now = at(25), r = W({ battKw: 0, gridKw: 0.6 }, [{ kind: 'hold', from: at(24, 30), to: at(29, 30) }], { now, rows: rows().filter(x => x.t + H > now) }); assert(r.helm.same && r.helm.why === 'power is only 9.4p, so the battery is kept for the 34.7p hours from 05:30', J(r)); assert(r.next.at === at(29, 30) && r.next.say === 'run the house from it' && r.next.why === 'it saves buying at 34.7p', J(r.next)); }
{ const now = at(40, 10), r = W({ battKw: -4, gridKw: -3.4 }, [{ kind: 'export', from: at(40), to: at(41), kw: 4 }], { now, rows: rows().filter(x => x.t + H > now) }); assert(r.helm.same && r.helm.why === 'selling pays up to 30p', 'nothing cheap left in the plan to put it back with: ' + J(r)); }
{ const r = W({}, [{ kind: 'export', from: T0, to: T0 + H }, night[0]], { rows: rows(h => h >= 19 && h < 19.5 ? { exp: 38 } : {}) }); assert(!r.helm.same && r.helm.why === 'selling pays up to 38p, and putting it back costs about 11.1p', J(r)); assert(r.next.at === T0 + H && r.next.say === 'run the house from it', J(r.next)); }
{ const r = W({ pvKw: 3, battKw: 2, gridKw: 0 }, night, { rows: rows(h => h >= 19 ? { pv: 3 } : {}) }); assert(r.doing === 'The battery is filling from the sun' && r.helm.same && r.helm.why === 'it saves buying at 34.7p later', J(r)); }
{ const flat = rows(() => ({ imp: 33.052, exp: 0 })), r = W({ battKw: 3, gridKw: 3.6 }, [], { rows: flat }); assert(r.doing === 'The battery is filling from the grid' && !r.helm.same && /33.1p all day, so there's nothing to gain/.test(r.helm.why) && !r.next, 'EDF\'s one-price days: ' + J(r)); }
{ const r = W({}, null); assert(r.doing && r.helm === null && r.next === null, 'no fresh plan: only what is seen'); assert.strictEqual(W({ battKw: null }, night), null); }
{ const r = W({ socPct: 100, battKw: 0, gridKw: 0.6 }, [{ kind: 'charge', from: T0, to: T0 + 4 * H }]); assert(r.helm.same, 'full on a charge slot'); }
{ const r = W({ gridKw: -5, battKw: -5.6 }, night, { axle: {} }); assert(r.axle && r.helm === null && r.next === null, 'an Axle event: Axle runs it'); }
console.log('what the battery is doing, and why: ok');
