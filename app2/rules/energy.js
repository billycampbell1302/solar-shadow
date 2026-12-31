'use strict';
// The inverter's daily counters -> energy in each half hour. The counters restart at midnight and are read about every 10 minutes.
const { HALF } = require('../time');
const has = v => v !== null && v !== undefined && v !== '' && isFinite(Number(v));
const MAX_KW = 30, MAX_GAP = 25 * 60e3;
/** A counter that dips a little was rounded, not restarted (Christmas night: solar 4.4 became 4.0, and was counted again). */
const dipped = (before, now) => now < before && now > 0.3 && now >= before / 2;
const BOUNCE = 20 * 60e3;
/** One bad reading: the counter drops, then is straight back where it was (1 and 13 November 2026). A real restart can't catch up again that fast. Not just after midnight, when it restarts anyway. */
const bounced = (rows, i, last, start) => { if (rows[i].t - start < 36e5 || Number(rows[i].v) >= last.v) return false; for (let j = i + 1; j < rows.length && rows[j].t - last.t <= BOUNCE + 60e3; j++) if (has(rows[j].v) && Number(rows[j].v) >= last.v) return true; return false; };
/** rows: [{t, v}] in time order. Returns { kwh, seen }: energy in each half hour, and how much of it lies between readings close enough together to trust. */
function spread(rows, start, n) {
  const kwh = Array(n).fill(0), seen = Array(n).fill(0), end = start + n * HALF, pts = [];
  rows.forEach((r, i) => { if (!has(r.v)) return; const v = Number(r.v), last = pts[pts.length - 1]; if (last && r.t > start && (dipped(last.v, v) || bounced(rows, i, last, start))) return; pts.push({ t: r.t, v }); });
  if (!pts.length || pts[0].t > start) pts.unshift({ t: start, v: 0 });
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dt = b.t - a.t; if (dt <= 0) continue;
    let d = b.v - a.v; if (d < -0.051) d = b.v; if (d < 0) d = 0;   // it restarted: what it shows is what came since
    if (d / (dt / 36e5) > MAX_KW) d = 0;                             // more than any house could use in that time: yesterday's total, not reset yet
    const from = Math.max(a.t, start), to = Math.min(b.t, end); if (to <= from) continue;
    for (let k = Math.floor((from - start) / HALF); k <= Math.min(n - 1, Math.floor((to - 1 - start) / HALF)); k++) {
      const s0 = start + k * HALF, over = Math.min(to, s0 + HALF) - Math.max(from, s0); if (over <= 0) continue;
      kwh[k] += d * over / dt; if (dt <= MAX_GAP) seen[k] += over;
    }
  }
  return { kwh, seen };
}
function socAt(pts, t) {
  if (!pts.length) return null; if (t <= pts[0].t) return pts[0].soc; const z = pts[pts.length - 1]; if (t >= z.t) return z.soc;
  let lo = 0, hi = pts.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].t < t) lo = m; else hi = m; }
  const a = pts[lo], b = pts[hi]; return a.soc + (b.soc - a.soc) * (t - a.t) / Math.max(1, b.t - a.t);
}
const CAR_HALF_MAX = 3.9;
/** myenergi gives whole hours. Charging starts and stops on the half hour, so the hour it starts in goes to its second half first, and the hour it ends in to its first. */
function carHalves(z, prev, next) {
  const on = 0.6, p = prev >= on, n = next >= on, big = Math.min(z, CAR_HALF_MAX);
  if (z >= on && n && !p) return [z - big, big]; if (z >= on && p && !n) return [big, z - big]; return [z / 2, z / 2];
}
/** The charger is wired outside the inverter's clamp: what the inverter calls "sent out" while the car charges went into the car, and the meter never saw it. */
function carSplit(rows, carAt) {
  const hours = new Map(); rows.forEach(r => { const h = Math.floor(r.t / 36e5) * 36e5; if (!hours.has(h)) hours.set(h, []); hours.get(h).push(r); });
  for (const [h, rs] of hours) {
    const z = carAt(h) || 0; if (z <= 0) continue;
    const hv = rs.length === 2 ? carHalves(z, carAt(h - 36e5) || 0, carAt(h + 36e5) || 0) : rs.map(() => z / rs.length); rs.forEach((r, j) => { r.car = hv[j]; });
    const out = rs.reduce((a, r) => a + r.exp, 0); if (out <= 1e-9) continue;
    const edge = rs.length === 2 && hv[0] !== hv[1], f = Math.min(out, z);
    rs.forEach((r, j) => { const part = edge ? Math.min(r.exp, hv[j]) : f * r.exp / out; r.exp -= part; r.to_car = part; });
  }
}
/** One day's half hours, energy only. readings: that day's, in time order. */
function halfHours(readings, slots, carAt) {
  const start = slots[0], n = slots.length, S = {}; for (const [k, c] of Object.entries({ pv: 'pv_day', imp: 'imp_day', exp: 'exp_day', load: 'load_day', chg: 'chg_day', dis: 'dis_day' })) S[k] = spread(readings.map(r => ({ t: r.t, v: r[c] })), start, n);
  const hasLoad = readings.some(r => has(r.load_day)), pts = readings.filter(r => has(r.soc)).map(r => ({ t: r.t, soc: Number(r.soc) }));
  const rows = slots.map((t, i) => { const g = k => S[k].kwh[i]; return { t, ok: S.imp.seen[i] >= 0.7 * HALF ? 1 : 0, soc: socAt(pts, t), pv: g('pv'), load: hasLoad ? g('load') : Math.max(0, g('pv') + g('imp') - g('exp') + g('dis') - g('chg')), imp: g('imp'), exp: g('exp'), chg: g('chg'), dis: g('dis'), car: 0, to_car: 0 }; });
  carSplit(rows, carAt); return rows;
}
module.exports = { halfHours, spread, carHalves, dipped };
