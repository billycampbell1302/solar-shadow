'use strict';
// Works the figures out from the facts. The ONLY writer of half_hour and day. A day is worked out again whenever anything it rests on has changed, so there are no saved copies to go stale.
const crypto = require('crypto');
const { dateOf, dayStart, addDays, halves } = require('./time');
const { tariff } = require('./rules/tariff'), { halfHours } = require('./rules/energy'), car = require('./rules/car'), { dayMoney } = require('./rules/money');
const r = (v, d) => (v === null || v === undefined || !isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const VERSION = 1;   // raise it when a rule changes: every day is then worked out again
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
function build(store, house, now = Date.now(), only) {
  const { q, tx, setting } = store, T = tariff(house, { deals: setting('deals', null), listed: setting('listed', null) }), today = dateOf(now), first = house.tariffs[0].from;
  const scale = meterScale(q('SELECT * FROM meter_match ORDER BY date').all()), events = q('SELECT * FROM event').all(), hours = q('SELECT * FROM car_hour ORDER BY t').all(), carAt = new Map(hours.map(h => [h.t, h.grid + h.sun]));
  const agile = new Map(q('SELECT t,p FROM agile').all().map(x => [x.t, x.p])), sellAt = t => T.sellAt(t, u => (agile.has(u) ? agile.get(u) : null), events), paid = car.paidByDay(q('SELECT * FROM payment ORDER BY id').all());
  const last = q('SELECT MAX(t) t FROM reading').get().t, dates = []; for (let d = first; d <= today && last && dayStart(d) <= last; d = addDays(d, 1)) dates.push(d);
  const meter = (d, kind) => q("SELECT * FROM meter_day WHERE date=? AND kind=? ORDER BY src='octopus' DESC").get(d, kind) || null, done = [];
  for (const d of dates) {
    if (only && !only.includes(d)) continue;
    const slots = halves(d), a = slots[0], z = a + slots.length * 1800e3, facts = dayReadings(q, a, z), imp = d < today ? meter(d, 'import') : null, exp = d < today ? meter(d, 'export') : null, tf = T.day(d);
    if (!facts.length && !imp) continue;   // nothing was read that day: it has no figures, rather than wrong ones
    const hs = hours.filter(h => h.t >= a - 2 * 36e5 && h.t < z + 2 * 36e5), stamp = crypto.createHash('sha1').update(JSON.stringify([VERSION, facts, imp, exp, imp ? 0 : scale, tf, slots.map(sellAt), hs, paid[d] || 0, d === today ? Math.floor(now / 1800e3) : 0])).digest('hex');
    const was = q('SELECT v FROM day WHERE date=?').get(d); if (was && JSON.parse(was.v).stamp === stamp) continue;
    const upto = d === today ? slots.filter(t => t < now) : slots, hh = facts.length ? halfHours(facts, upto, t => carAt.get(t) || 0) : [];
    hh.forEach(x => { x.imp_p = T.buyAt(x.t); x.exp_p = sellAt(x.t); });
    const toCar = new Map(hh.map(x => [x.t, x.to_car])), c = car.carDays(hs, T.buyAt, sellAt, t => toCar.get(t) || 0, x => T.day(x).low)[d] || null;
    const s = f => (hh.length ? hh.reduce((n, x) => n + f(x), 0) : null), ok = hh.length ? s(x => x.ok) / hh.length : 0, m = dayMoney(hh, tf, imp, exp, scale, c), due = c ? car.owed(c, paid[d]) : { kwh: 0, p: 0 };
    const v = { stamp, date: d, full: d < today, read: r(ok, 3), tariff: tf.name, solar: r(s(x => x.pv), 2), house: r(s(x => x.load), 2), battIn: r(s(x => x.chg), 2), battOut: r(s(x => x.dis), 2), socStart: hh.length ? r(hh[0].soc, 0) : null,
      bought: r(m.bought, 2), boughtCheap: r(m.boughtCheap, 2), sold: r(m.sold, 2), src: m.src, powerP: r(m.powerP, 1), standingP: r(m.standingP, 2), soldP: r(m.soldP, 1), costP: r(m.costP, 1), noSolarP: hh.length ? r(s(x => x.load * x.imp_p) + m.standingP, 1) : null,
      carKwh: c ? r(c.kwh, 2) : 0, carP: c ? Math.round(c.p) : 0, carPaidP: paid[d] ? Math.round(paid[d].p) : 0, carOwedKwh: due.kwh, carOwedP: due.p };
    tx(() => {
      q('DELETE FROM half_hour WHERE date=?').run(d); const ins = q('INSERT OR REPLACE INTO half_hour(t,date,ok,soc,pv,load,imp,exp,chg,dis,car,to_car,imp_p,exp_p) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
      hh.forEach(x => ins.run(x.t, d, x.ok, x.soc, x.pv, x.load, x.imp, x.exp, x.chg, x.dis, x.car, x.to_car, x.imp_p, x.exp_p));
      q('INSERT INTO day(date,v,made) VALUES(?,?,?) ON CONFLICT(date) DO UPDATE SET v=excluded.v, made=excluded.made').run(d, JSON.stringify(v), now);
    }); done.push(d);
  }
  return { days: dates.length, done, scale };
}
module.exports = { build, meterScale };
