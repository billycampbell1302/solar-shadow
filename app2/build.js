'use strict';
// Works the figures out from the facts. The ONLY writer of half_hour and day. A day is worked out again whenever anything it rests on has changed, so there are no saved copies to go stale.
const crypto = require('crypto');
const { dateOf, dayStart, addDays, halves } = require('./time');
const { tariff } = require('./rules/tariff'), { halfHours } = require('./rules/energy'), car = require('./rules/car'), { dayMoney } = require('./rules/money');
const r = (v, d) => (v === null || v === undefined || !isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const VERSION = 4;   // raise it when a rule changes: every day is then worked out again
/** The meter against the inverter over the last 14 days both were read. */
function meterScale(list) {
  let m = 0, i = 0, n = 0; for (const x of list.slice(-14)) if (x.meter > 1 && x.inverter > 1 && Math.abs(x.meter / x.inverter - 1) < 0.2) { m += x.meter; i += x.inverter; n++; }
  const k = i > 0 ? m / i : 1; return n < 3 || k < 0.85 || k > 1.1 ? 1 : Math.round(k * 1000) / 1000;
}
/** Readings for a day: the live ones, and a filled-in one only where there is no live one within 6 minutes. */
function dayReadings(q, a, z) {
  const all = q('SELECT * FROM reading WHERE t>=? AND t<? ORDER BY t').all(a - 6 * 60e3, z + 6 * 60e3), live = all.filter(x => x.src === 'live'); let i = 0;
  return all.filter(x => { if (x.src === 'live') return true; while (i < live.length - 1 && live[i + 1].t <= x.t) i++; return !live.some((l, j) => (j === i || j === i + 1) && Math.abs(l.t - x.t) < 6 * 60e3); }).filter(x => x.t >= a && x.t < z);
}
/** Everything needed to work a day out, read once. day(d, now) gives { v, hh } for one day as it stood at a moment, without writing anything; null if nothing was read that day. */
function worker(store, house) {
  const { q, setting } = store, T = tariff(house, { deals: setting('deals', null), listed: setting('listed', null) });
  const scale = meterScale(q('SELECT * FROM meter_match ORDER BY date').all()), events = q('SELECT * FROM event').all(), hours = q('SELECT * FROM car_hour ORDER BY t').all(), carAt = new Map(hours.map(h => [h.t, h.grid + h.sun]));
  const agile = new Map(q('SELECT t,p FROM agile').all().map(x => [x.t, x.p])), sellAt = t => T.sellAt(t, u => (agile.has(u) ? agile.get(u) : null), events), paid = car.paidByDay(q('SELECT * FROM payment ORDER BY id').all());
  const meter = (d, kind) => q("SELECT * FROM meter_day WHERE date=? AND kind=? ORDER BY src='octopus' DESC").get(d, kind) || null;
  function day(d, now, known, to = now) {   // to: add up only the half hours that start before this, from the same readings
    const today = dateOf(now), slots = halves(d), a = slots[0], z = a + slots.length * 1800e3, facts = dayReadings(q, a, Math.min(z, now + 1)), imp = d < today ? meter(d, 'import') : null, exp = d < today ? meter(d, 'export') : null, tf = T.day(d);
    if (!facts.length && !imp) return null;   // nothing was read that day: it has no figures, rather than wrong ones
    const hs = hours.filter(h => h.t >= a - 2 * 36e5 && h.t < z + 2 * 36e5), stamp = crypto.createHash('sha1').update(JSON.stringify([VERSION, facts, imp, exp, imp ? 0 : scale, tf, slots.map(sellAt), hs, paid[d] || 0, d === today ? Math.floor(now / 1800e3) : 0])).digest('hex');
    if (stamp === known) return { same: true };
    const upto = d === today ? slots.filter(t => t < Math.min(now, to)) : slots, hh = facts.length ? halfHours(facts, upto, t => carAt.get(t) || 0) : [];
    hh.forEach(x => { x.imp_p = T.buyAt(x.t); x.exp_p = sellAt(x.t); });
    const toCar = new Map(hh.map(x => [x.t, x.to_car])), c = car.carDays(hs, T.buyAt, sellAt, t => toCar.get(t) || 0, x => T.day(x).low)[d] || null;
    const s = f => (hh.length ? hh.reduce((n, x) => n + f(x), 0) : null), ok = hh.length ? s(x => x.ok) / hh.length : 0, m = dayMoney(hh, tf, imp, exp, scale, c), due = c ? car.owed(c, paid[d]) : { kwh: 0, p: 0 };
    const v = { stamp, date: d, full: d < today, upTo: facts.length ? facts[facts.length - 1].t : null, read: r(ok, 3), tariff: tf.name, solar: r(s(x => x.pv), 2), house: r(s(x => x.load), 2), battIn: r(s(x => x.chg), 2), battOut: r(s(x => x.dis), 2), socStart: hh.length ? r(hh[0].soc, 0) : null,
      bought: r(m.bought, 2), boughtCheap: r(m.boughtCheap, 2), sold: r(m.sold, 2), src: m.src, powerP: r(m.powerP, 1), standingP: r(m.standingP, 1), soldP: r(m.soldP, 1), creditP: r(m.creditP, 1), costP: r(m.costP, 1), noSolarP: hh.length ? r(s(x => x.load * x.imp_p) + m.standingP, 1) : null,
      carKwh: c ? r(c.kwh, 2) : 0, carP: c ? Math.round(c.p) : 0, carPaidP: paid[d] ? Math.round(paid[d].p) : 0, carOwedKwh: due.kwh, carOwedP: due.p };
    return { v, hh };
  }
  const sellKnown = t => { let known = true; T.sellAt(t, u => { known = agile.has(u); return known ? agile.get(u) : null; }, events); return known; };   // Agile's price for this half hour may not be in yet
  return { T, sellAt, sellKnown, scale, day };
}
function build(store, house, now = Date.now(), only) {
  const { q, tx } = store, W = worker(store, house), today = dateOf(now), last = q('SELECT MAX(t) t FROM reading').get().t, dates = [], done = [];
  for (let d = house.tariffs[0].from; d <= today && last && dayStart(d) <= last; d = addDays(d, 1)) dates.push(d);
  for (const d of dates) {
    if (only && !only.includes(d)) continue;
    const was = q('SELECT v FROM day WHERE date=?').get(d), x = W.day(d, now, was ? JSON.parse(was.v).stamp : null); if (!x || x.same) continue;
    tx(() => {
      q('DELETE FROM half_hour WHERE date=?').run(d); const ins = q('INSERT OR REPLACE INTO half_hour(t,date,ok,soc,pv,load,imp,exp,chg,dis,car,to_car,imp_p,exp_p) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
      x.hh.forEach(y => ins.run(y.t, d, y.ok, y.soc, y.pv, y.load, y.imp, y.exp, y.chg, y.dis, y.car, y.to_car, y.imp_p, y.exp_p));
      q('INSERT INTO day(date,v,made) VALUES(?,?,?) ON CONFLICT(date) DO UPDATE SET v=excluded.v, made=excluded.made').run(d, JSON.stringify(x.v), now);
    }); done.push(d);
  }
  return { days: dates.length, done, scale: W.scale };
}
module.exports = { build, worker, meterScale };
