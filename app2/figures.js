'use strict';
// Every figure the app can show: its one name, its unit, and what it means. Screens ask here and only ever show what comes back; they never add up or take away.
const { dateOf, dayStart, addDays, HALF } = require('./time');
const FIGURES = {
  solar:       { label: 'Solar made', unit: 'kWh', dp: 1, colour: 'sun', means: 'What the panels made' },
  house:       { label: 'House used', unit: 'kWh', dp: 1, colour: 'house', means: 'Everything in the house and summerhouse, without the car' },
  battIn:      { label: 'Into the battery', unit: 'kWh', dp: 1, colour: 'batt', means: 'From the sun and the grid' },
  battOut:     { label: 'Out of the battery', unit: 'kWh', dp: 1, colour: 'batt', means: 'To the house, the car and the grid' },
  bought:      { label: 'Bought', unit: 'kWh', dp: 1, colour: 'grid', means: 'From the smart meter once it is in, car included; before that from the inverter' },
  boughtCheap: { label: 'Bought at the cheap rate', unit: 'kWh', dp: 1, colour: 'grid', means: 'The part of what was bought at the day\'s lowest price. None on a day with one price' },
  sold:        { label: 'Sold', unit: 'kWh', dp: 1, colour: 'exp', means: 'What left the house past the meter' },
  powerP:      { label: 'Power bought', unit: 'p', colour: 'grid', means: 'What was bought, at the price it cost' },
  standingP:   { label: 'Standing charge', unit: 'p', colour: 'house', means: 'The same every day, whatever is used' },
  creditP:     { label: 'Billy\'s share', unit: 'p', colour: 'car', means: 'Power his car took, which Dad doesn\'t pay for' },
  soldP:       { label: 'Paid for selling', unit: 'p', colour: 'exp', means: 'At each half hour\'s export price' },
  costP:       { label: 'Dad\'s cost', unit: 'p', colour: 'grid', means: 'Power and standing charge, less what was sold and what Billy owes for the car. Battery wear is not in it' },
  noSolarP:    { label: 'Without solar or battery', unit: 'p', colour: 'house', means: 'The same house use bought from the grid at the same prices' },
  savedP:      { label: 'Saved', unit: 'p', colour: 'batt', means: 'Without solar or battery, less Dad\'s cost' },
  carKwh:      { label: 'Billy\'s car', unit: 'kWh', dp: 1, colour: 'car', means: 'Real charges only' },
  carP:        { label: 'Billy\'s car', unit: 'p', colour: 'car', means: 'What the charging cost' },
  carOwedKwh:  { label: 'Billy owes for', unit: 'kWh', dp: 1, colour: 'car', means: 'Charging not yet marked as paid' },
  carOwedP:    { label: 'Billy owes', unit: 'p', colour: 'car', means: 'Charging not yet marked as paid' }
};
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, KWH = ['solar', 'house', 'battIn', 'battOut', 'bought', 'boughtCheap', 'sold', 'carKwh'], PENCE = ['powerP', 'standingP', 'creditP', 'soldP', 'costP', 'noSolarP', 'carP', 'carOwedP'];
const withSaved = d => Object.assign(d, { savedP: d.noSolarP === null ? null : r1(d.noSolarP - d.costP) });
function days(store, from = '0000', to = '9999') { return store.q('SELECT v FROM day WHERE date>=? AND date<=? ORDER BY date').all(from, to).map(x => { const d = JSON.parse(x.v); delete d.stamp; return withSaved(d); }); }
/** A stretch of days added up: the same sum for a week, a month or a year. Days with too few readings are counted but named. */
function total(all) { const list = all.filter(d => d.solar !== null), o = { days: list.length, poor: list.filter(d => d.full && d.read < 0.8).map(d => d.date) }; for (const k of KWH) o[k] = r2(list.reduce((a, d) => a + (d[k] || 0), 0)); for (const k of PENCE) o[k] = r1(list.reduce((a, d) => a + (d[k] || 0), 0)); return withSaved(o); }
function months(store) { const by = {}; for (const d of days(store)) if (d.full) (by[d.date.slice(0, 7)] = by[d.date.slice(0, 7)] || []).push(d); return Object.keys(by).sort().map(ym => Object.assign({ ym }, total(by[ym]))); }
function day(store, date) { const d = days(store, date, date)[0]; return d ? Object.assign(d, { halves: store.q('SELECT t,ok,soc,pv,load,imp,exp,chg,dis,car,imp_p,exp_p FROM half_hour WHERE date=? ORDER BY t').all(date) }) : null; }
/** The day drawn: the average of every 5 minutes where the gateway's minutes are held, else the half hours. kW, and the battery's %. cheap: stretches at the day's lowest price. */
function curve(store, date) {
  const a = dayStart(date), z = dayStart(addDays(date, 1)), STEP = 300e3, rd = v => (v === null || v === undefined ? null : Math.round(v * 100) / 100), hh = store.q('SELECT t,soc,pv,load,imp,exp,chg,dis,imp_p FROM half_hour WHERE date=? ORDER BY t').all(date);
  const m = store.q('SELECT (t-?)/? k, COUNT(*) n, AVG(pv) pv, AVG(load) house, AVG(grid) grid, AVG(batt) battery, AVG(soc) soc FROM minute WHERE t>=? AND t<? GROUP BY k ORDER BY k').all(a, STEP, a, z);
  const fine = m.reduce((n, x) => n + x.n, 0) > 60 * Math.min(12, hh.length / 4), points = fine ? m.map(x => ({ t: a + x.k * STEP, solar: rd(x.pv), house: rd(x.house), grid: rd(x.grid), battery: rd(x.battery), soc: rd(x.soc) })) : hh.map(x => ({ t: x.t, solar: rd(x.pv * 2), house: rd(x.load * 2), grid: rd((x.imp - x.exp) * 2), battery: rd((x.chg - x.dis) * 2), soc: rd(x.soc) }));
  const price = new Map(hh.map(x => [x.t, x.imp_p])); points.forEach(x => { x.buyP = price.has(x.t - (x.t - a) % HALF) ? price.get(x.t - (x.t - a) % HALF) : null; });
  const ps = hh.map(x => x.imp_p), lo = Math.min(...ps), cheap = []; if (hh.length && Math.max(...ps) - lo > 0.05) for (const x of hh) if (x.imp_p <= lo + 0.01) { const l = cheap[cheap.length - 1]; if (l && l.to === x.t) l.to = x.t + HALF; else cheap.push({ from: x.t, to: x.t + HALF }); }
  return { start: a, end: z, step: fine ? STEP : HALF, points, cheap, top: Math.max(1, Math.ceil(points.reduce((n, x) => Math.max(n, x.solar || 0, x.house || 0, x.grid || 0), 0))), bottom: Math.min(0, Math.floor(points.reduce((n, x) => Math.min(n, x.grid || 0), 0) + 0.05)) };
}
/** Billy's car: what is owed, charge by charge, and what has been paid, newest first. One list for every screen. */
function car(store) {
  const all = days(store), due = all.filter(d => d.carOwedP > 0).reverse(), pay = store.q('SELECT date, kwh, p, at FROM payment ORDER BY at DESC, id DESC').all(), seen = {}, paid = [];
  for (const x of pay) { const o = seen[x.date]; if (o) { o.kwh = r1(o.kwh + x.kwh); o.p = r1(o.p + x.p); } else { seen[x.date] = { date: x.date, kwh: r1(x.kwh), p: x.p, at: x.at }; paid.push(seen[x.date]); } }
  const real = require('./rules/car').paidByDay(pay.slice().reverse()); paid.forEach(x => { x.kwh = r1(real[x.date].kwh); x.p = r1(real[x.date].p); });   // the same payment sent twice counts once
  return { carOwedP: r1(due.reduce((a, d) => a + d.carOwedP, 0)), carOwedKwh: r1(due.reduce((a, d) => a + d.carOwedKwh, 0)), due: due.map(d => ({ date: d.date, carOwedKwh: d.carOwedKwh, carOwedP: d.carOwedP })), paid: paid.slice(0, 40) };
}
function home(store, now = Date.now()) { const all = days(store), today = dateOf(now), done = all.filter(d => d.full); return { today: all.find(d => d.date === today) || null, yesterday: done[done.length - 1] || null, week: total(done.slice(-7)), car: car(store), months: months(store).reverse() }; }
module.exports = { FIGURES, days, day, months, total, home, curve, car };
