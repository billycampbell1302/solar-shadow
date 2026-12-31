'use strict';
// What a kWh costs and earns at any moment, and the standing charge. Every price in the app comes from here.
const { dateOf, hourOf } = require('../time');
const on = (list, date) => { let x = null; for (const e of list || []) if (e.from <= date) x = e; return x; };
const byFrom = l => (l || []).slice().sort((a, b) => (a.from < b.from ? -1 : 1));
/**
 * house: { tariffs, standing, vatBackFrom, exportFrom }; s: { deals: {imp, exp}, listed } as stored.
 *  tariffs  the Octopus deals before the first switch: {from, name, night, day, nightFrom, nightTo}
 *  listed   Octopus's own prices, with the day each one started
 *  deals    each switch since: 48 prices, one for each half hour, so any number of rates works
 */
function tariff(house, s) {
  const deals = { imp: byFrom((s.deals || {}).imp), exp: byFrom((s.deals || {}).exp) }, listed = byFrom((s.listed || []).filter(h => isFinite(h.night) && isFinite(h.day))), memo = new Map();
  const vat = (e, date) => (house.vatBackFrom && date >= house.vatBackFrom && (e.saved || e.from) < house.vatBackFrom ? 1.05 : 1);   // prices saved while electricity carried no VAT
  function day(date) {
    let d = memo.get(date); if (d) return d;
    const e = on(deals.imp, date);
    if (e) { const k = vat(e, date); d = { name: e.name, p48: e.p48.map(v => Math.round(v * k * 1000) / 1000), standing: Math.round(e.standing * k * 1000) / 1000, waitingFor: e.then ? e.then.name : null }; }
    else {
      const t = on(house.tariffs, date) || house.tariffs[0], h = on(listed, date), u = h && h.from >= t.from ? h : null, w = u && u.nightFrom != null && u.nightTo != null ? u : t, n = Number((u || t).night), dy = Number((u || t).day);
      const night = i => { const x = i / 2; return w.nightFrom > w.nightTo ? x >= w.nightFrom || x < w.nightTo : x >= w.nightFrom && x < w.nightTo; };
      d = { name: (u && u.name) || t.name, p48: Array.from({ length: 48 }, (_, i) => (night(i) ? n : dy)), standing: Number(h && h.standing != null ? h.standing : (on(house.standing, date) || { p: 0 }).p), waitingFor: null };
    }
    d.low = Math.min(...d.p48); memo.set(date, d); return d;
  }
  const slot = t => Math.round(hourOf(t) * 2) % 48;
  /** Paid for a kWh sent out: the export deal in force, else Agile Outgoing; nothing before export started; plus Axle's £1 in an export event. agileAt(t) -> p or null. */
  function sellAt(t, agileAt, events) {
    const date = dateOf(t); if (date < house.exportFrom) return 0;
    const e = on(deals.exp, date), base = e && e.kind !== 'agile' ? (e.kind === 'none' ? 0 : e.p48[slot(t)]) : agileAt(t);
    const ax = (events || []).some(v => v.kind === 'export' && !v.off && t >= v.start && t < v.end) ? 100 : 0;
    return (base === null || base === undefined ? 0 : base) + ax;
  }
  /** Is there an export tariff that day? */
  const sells = date => { const e = on(deals.exp, date); return date >= house.exportFrom && !(e && e.kind === 'none'); };
  return { day, sells, buyAt: t => day(dateOf(t)).p48[slot(t)], sellAt, isCheap: t => { const d = day(dateOf(t)); return d.p48[slot(t)] <= d.low + 0.01; } };
}
module.exports = { tariff };
