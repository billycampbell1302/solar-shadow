'use strict';
// UK clock times. A day is a UK day; a half hour is named by its start in milliseconds.
const TZ = 'Europe/London', HALF = 1800e3;
const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const memo = new Map();
function parts(ms) {
  const k = Math.floor(ms / HALF) * HALF; let p = memo.get(k);
  if (!p) { p = {}; for (const x of fmt.formatToParts(new Date(k))) p[x.type] = x.value; if (memo.size > 200000) memo.clear(); memo.set(k, p); }
  return p;
}
const dateOf = ms => { const p = parts(ms); return `${p.year}-${p.month}-${p.day}`; };
const hourOf = ms => { const p = parts(ms); return +p.hour + (+p.minute) / 60; };          // 13.5 = 1:30pm, to the half hour
function dayStart(date) { const u = Date.parse(date + 'T00:00:00Z'); for (const t of [u, u - 3600e3]) if (dateOf(t) === date && hourOf(t) === 0) return t; throw new Error('Not a date: ' + date); }
const addDays = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const halves = date => { const out = [], end = dayStart(addDays(date, 1)); for (let t = dayStart(date); t < end; t += HALF) out.push(t); return out; };   // 46 or 50 when the clocks change
module.exports = { TZ, HALF, dateOf, hourOf, dayStart, addDays, halves };
