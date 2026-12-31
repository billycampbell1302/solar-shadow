'use strict';
// Billy's car: which charging was real, what it cost him, what he has paid. The one car bill.
const { dateOf, HALF } = require('../time');
const MIN_KWH = 1, r1 = v => Math.round(v * 10) / 10;
/** Only real charges: the charger logs small amounts with no car plugged in. Hours that follow each other are one charge; one under 1 kWh in all is left out. */
function realHours(hours) {
  const on = hours.filter(h => h.grid + h.sun > 0).sort((a, b) => a.t - b.t), runs = [];
  for (const h of on) { const s = runs[runs.length - 1]; if (s && h.t - s.end < 2 * 36e5) { s.end = h.t + 36e5; s.k += h.grid + h.sun; s.h.push(h); } else runs.push({ end: h.t + 36e5, k: h.grid + h.sun, h: [h] }); }
  return runs.filter(s => s.k >= MIN_KWH).flatMap(s => s.h);
}
/** The same payment sent twice within two minutes is one (an early fault in the old app). */
function paidByDay(payments) {
  const seen = [], out = {};
  for (const p of payments) { if (seen.some(q => q.date === p.date && q.kwh === p.kwh && q.p === p.p && Math.abs(q.at - p.at) < 120e3)) continue; seen.push(p); const o = out[p.date] = out[p.date] || { kwh: 0, p: 0, at: 0 }; o.kwh += p.kwh; o.p += p.p; o.at = Math.max(o.at, p.at); }
  return out;
}
/**
 * One line a day. Grid power is charged at the import price (an hour that touches the cheap rate is charged at it, as the charger runs inside it). What came out of
 * Dad's battery is charged at the better of the import and export price, and spare sun at the export price, so Dad never loses by it.
 * buyAt(t), sellAt(t): prices; toCar(t): kWh the house gave the car in that half hour; lowOf(date): that day's cheap rate.
 */
function carDays(hours, buyAt, sellAt, toCar, lowOf) {
  const days = {};
  for (const h of realHours(hours)) {
    const date = dateOf(h.t), d = days[date] = days[date] || { date, kwh: 0, p: 0, gridNight: 0, gridDay: 0, gridP: 0, batt: 0, battP: 0, sun: 0, sunP: 0 };
    const price = Math.min(buyAt(h.t), buyAt(h.t + HALF)), parts = [h.t, h.t + HALF].map(t => ({ k: toCar(t), e: sellAt(t) })), sum = parts.reduce((a, x) => a + x.k, 0), take = sum > 1e-6 ? Math.min(h.grid, sum) : 0;
    const battP = take > 0 ? parts.reduce((a, x) => a + take * x.k / sum * Math.max(price, x.e), 0) : 0, grid = h.grid - take, sunP = h.sun * sellAt(h.t);
    d.kwh += h.grid + h.sun; d.batt += take; d.battP += battP; d.sun += h.sun; d.sunP += sunP; d.gridP += grid * price; d[price <= lowOf(date) + 0.01 ? 'gridNight' : 'gridDay'] += grid; d.p = d.gridP + d.battP + d.sunP;
  }
  return days;
}
/** What is owed on a day, given what has been paid. Payments are saved to 0.1 kWh, so up to 0.05 can be left over. */
function owed(day, paid) { const p = paid || { kwh: 0, p: 0 }, kwh = Math.max(0, day.kwh - p.kwh); return kwh < 0.051 ? { kwh: 0, p: 0 } : { kwh: r1(kwh), p: Math.round(Math.max(0, day.p - p.p)) }; }
module.exports = { realHours, paidByDay, carDays, owed };
