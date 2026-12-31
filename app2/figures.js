'use strict';
// Every figure the app can show: its one name, its unit, and what it means. Screens ask here and only ever show what comes back; they never add up or take away.
const { dateOf } = require('./time');
const FIGURES = {
  solar:       { label: 'Solar made', unit: 'kWh', dp: 1, colour: 'sun', means: 'What the panels made' },
  house:       { label: 'House used', unit: 'kWh', dp: 1, colour: 'house', means: 'Everything in the house and summerhouse, without the car' },
  battIn:      { label: 'Into the battery', unit: 'kWh', dp: 1, colour: 'batt', means: 'From the sun and the grid' },
  battOut:     { label: 'Out of the battery', unit: 'kWh', dp: 1, colour: 'batt', means: 'To the house, the car and the grid' },
  bought:      { label: 'Bought', unit: 'kWh', dp: 1, colour: 'grid', means: 'From the smart meter once it is in, car included; before that from the inverter' },
  boughtCheap: { label: 'Bought at the cheap rate', unit: 'kWh', dp: 1, colour: 'grid', means: 'The part of what was bought at the day\'s lowest price' },
  sold:        { label: 'Sold', unit: 'kWh', dp: 1, colour: 'exp', means: 'What left the house past the meter' },
  soldP:       { label: 'Paid for selling', unit: 'p', colour: 'exp', means: 'At each half hour\'s export price' },
  costP:       { label: 'Dad\'s cost', unit: 'p', colour: 'grid', means: 'Power and standing charge, less what was sold and what Billy owes for the car. Battery wear is not in it' },
  noSolarP:    { label: 'Without solar or battery', unit: 'p', colour: 'house', means: 'The same house use bought from the grid at the same prices' },
  savedP:      { label: 'Saved', unit: 'p', colour: 'batt', means: 'Without solar or battery, less Dad\'s cost' },
  carKwh:      { label: 'Billy\'s car', unit: 'kWh', dp: 1, colour: 'car', means: 'Real charges only' },
  carP:        { label: 'Billy\'s car', unit: 'p', colour: 'car', means: 'What the charging cost' },
  carOwedP:    { label: 'Billy owes', unit: 'p', colour: 'car', means: 'Charging not yet marked as paid' }
};
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, KWH = ['solar', 'house', 'battIn', 'battOut', 'bought', 'boughtCheap', 'sold', 'carKwh'], PENCE = ['soldP', 'costP', 'noSolarP', 'carP', 'carOwedP'];
const withSaved = d => Object.assign(d, { savedP: d.noSolarP === null ? null : r1(d.noSolarP - d.costP) });
function days(store, from = '0000', to = '9999') { return store.q('SELECT v FROM day WHERE date>=? AND date<=? ORDER BY date').all(from, to).map(x => { const d = JSON.parse(x.v); delete d.stamp; return withSaved(d); }); }
/** A stretch of days added up: the same sum for a week, a month or a year. Days with too few readings are counted but named. */
function total(all) { const list = all.filter(d => d.solar !== null), o = { days: list.length, poor: list.filter(d => d.full && d.read < 0.8).map(d => d.date) }; for (const k of KWH) o[k] = r2(list.reduce((a, d) => a + (d[k] || 0), 0)); for (const k of PENCE) o[k] = r1(list.reduce((a, d) => a + (d[k] || 0), 0)); return withSaved(o); }
function months(store) { const by = {}; for (const d of days(store)) if (d.full) (by[d.date.slice(0, 7)] = by[d.date.slice(0, 7)] || []).push(d); return Object.keys(by).sort().map(ym => Object.assign({ ym }, total(by[ym]))); }
function day(store, date) { const d = days(store, date, date)[0]; return d ? Object.assign(d, { halves: store.q('SELECT t,ok,soc,pv,load,imp,exp,chg,dis,car,imp_p,exp_p FROM half_hour WHERE date=? ORDER BY t').all(date) }) : null; }
function home(store, now = Date.now()) { const all = days(store), today = dateOf(now), t = all.find(d => d.date === today) || null, done = all.filter(d => d.full); return { today: t, yesterday: done[done.length - 1] || null, week: total(done.slice(-7)), carOwed: { p: r1(all.reduce((a, d) => a + d.carOwedP, 0)), days: all.filter(d => d.carOwedP > 0).map(d => ({ date: d.date, kwh: d.carOwedKwh, p: d.carOwedP })) }, months: months(store).reverse() }; }
module.exports = { FIGURES, days, day, months, total, home };
