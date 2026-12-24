// Fetches the public tariff data (products, details, unit rates) for the app, from GitHub's side where there is no 6-minute limit and requests run side by side.
// Reads live/tariff-request.json = { asked, region:'_C', from:ms, until:ms }; writes live/tariffs.json = { made, region, from, until, sources:{ id:{ plist, cand:{code:entry}, rates:{tariffCode:{from,until,rows}} } } }.
// The shapes match the app's own saved-price cache, so the app can drop them straight in. Keeps the old file if nothing could be fetched.
import fs from 'node:fs';
// 24 Dec 2026: many flat deals list two prices for the same dates, one for Direct Debit and a dearer one for other ways to pay. Dad pays by Direct Debit, so only that one
// is kept. Where the feed doesn't say which is which, the lower of the two is the Direct Debit one.
export function directDebit(results) {
  const by = new Map();
  (results || []).filter(r => r.payment_method !== 'NON_DIRECT_DEBIT').forEach(r => { const k = r.valid_from + '|' + (r.valid_to || ''), o = by.get(k); if (!o || Number(r.value_inc_vat) < Number(o.value_inc_vat)) by.set(k, r); });
  return [...by.values()];
}
const req = JSON.parse(fs.readFileSync('live/tariff-request.json', 'utf8'));
const region = req.region || '_A', from = Number(req.from), until = Number(req.until), now = Date.now();
if (!from || !until) { console.error('Request has no dates'); process.exit(1); }
const TEST = process.env.TARIFF_TEST_BASE;   // tests point this at a local fake
const SOURCES = (TEST ? [{ id: 'octopus', base: TEST + '/octopus', query: '' }] : [
  { id: 'octopus', base: 'https://api.oegb-kraken.energy/v1', query: 'brand=OCTOPUS_ENERGY&' },
  { id: 'edf', base: 'https://api.edfgb-kraken.energy/v1', query: '' },
  { id: 'eonnext', base: 'https://api.eonnext-kraken.energy/v1', query: '' }
]);
const iso = ms => new Date(ms).toISOString();
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url) {
  for (let k = 0; k < 4; k++) {
    try { const r = await fetch(url, { headers: { accept: 'application/json' } }); if (r.status === 404) return null; if (r.ok) return await r.json(); if (r.status !== 429 && r.status < 500) return null; } catch (e) { /* retry */ }
    await sleep(1500 * (k + 1));
  }
  return null;
}
async function pool(items, n, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const j = i++; out[j] = await fn(items[j], j); } })); return out; }
// the same rules as the app: only deals on sale now, and only the newest version of each
const open = p => !p.is_prepay && !p.is_business && (!p.available_to || new Date(p.available_to).getTime() > now) && (!p.available_from || new Date(p.available_from).getTime() <= now);
function latest(prods) {
  const key = p => String(p.direction || '') + '|' + String(p.display_name || p.full_name || p.code).toLowerCase().replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}\b/g, '').replace(/\bv\d+(\.\d+)*\b/g, '').replace(/\s+/g, ' ').trim() + (/_GAS(_|$)/.test(String(p.code)) ? '|gas' : '');   // E.ON sells each car deal as two products of the same name, electricity and gas
  const ver = p => { const m = /\bv(\d+)(?:\.(\d+))?/i.exec(String(p.display_name || p.full_name || p.code)); return m ? Number(m[1]) * 1000 + Number(m[2] || 0) : 0; };
  const best = {};
  prods.forEach(p => { const k = key(p), f = p.available_from ? new Date(p.available_from).getTime() : 0, b = best[k]; if (!b || f > b.f || (f === b.f && ver(p) > b.v)) best[k] = { p, f, v: ver(p) }; });
  return Object.values(best).map(b => b.p);
}
const slim = d => { const o = {}; Object.keys(d || {}).forEach(k => { if (!/^(single|dual)_register_|^sample_|^links$/.test(k)) o[k] = d[k]; }); return o; };

const out = { made: now, region, from, until, sources: {} };
const GAS = { made: now, region, sources: {} };
let any = 0;
for (const src of SOURCES) {
  const S = { plist: [], cand: {}, rates: {} };
  let url = `${src.base}/products/?${src.query}is_business=false&page_size=100`, pages = 0;
  while (url && pages++ < 5) { const j = await get(url); if (!j) break; S.plist = S.plist.concat(j.results || []); url = j.next; }
  if (!S.plist.length) { console.error(src.id, 'gave no product list'); continue; }
  const prods = latest(S.plist.filter(open));
  const details = await pool(prods, 8, p => get(`${src.base}/products/${p.code}/`));
  const cands = [];
  prods.forEach((p, i) => {
    const d = details[i]; if (!d) return;
    const reg1 = d.single_register_electricity_tariffs && d.single_register_electricity_tariffs[region], pay = reg1 && (reg1.direct_debit_monthly || reg1[Object.keys(reg1)[0]]);
    // Intelligent Octopus Go (all versions) comes as a "four rate EV" tariff: a day rate and a night rate (the car's own two rates are the same numbers), so it is priced from those two
    const reg4 = d.four_rate_ev_electricity_tariffs && d.four_rate_ev_electricity_tariffs[region], pay4 = reg4 && (reg4.direct_debit_monthly || reg4[Object.keys(reg4)[0]]);
    const e = pay && pay.code ? { p: slim(d), code: pay.code, standing: Number(pay.standing_charge_inc_vat) }
      : pay4 && pay4.code ? { p: Object.assign(slim(d), { exit_fees_inc_vat: pay4.exit_fees_inc_vat || 0 }), code: pay4.code, standing: Number(pay4.standing_charge_inc_vat), four: true }
      : { none: true, why: Object.keys(d).filter(k => /tariffs$/.test(k)).map(k => k + ':' + Object.keys(d[k] || {}).join('/')).join(' ') };
    S.cand[p.code] = e; if (!e.none) cands.push(e);
  });
  await pool(cands.filter(c => c.four), 4, async c => {
    const base = `${src.base}/products/${c.p.code}/electricity-tariffs/${c.code}`;
    const grab = async kind => { let u = `${base}/${kind}-unit-rates/?page_size=1500&period_from=${iso(from)}&period_to=${iso(until)}`, pg = 0, r = []; while (u && pg++ < 20) { const j = await get(u); if (!j) return null; directDebit(j.results).forEach(x => r.push([new Date(x.valid_from).getTime(), x.valid_to ? new Date(x.valid_to).getTime() : Infinity, Number(x.value_inc_vat)])); u = j.next; } return r; };
    const day = await grab('day'), night = await grab('night'); if (!day || !night || !day.length || !night.length) return;
    const at = (list, t) => { const h = list.filter(r => r[0] <= t && t < r[1]); return h.length ? h[h.length - 1][2] : null; };
    // the cheap window is 23:30 to 05:30 on the clock in Britain, so build each day's three pieces from the clock, not from UTC
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const localMs = (y, m, d, hh, mm) => { let guess = Date.UTC(y, m - 1, d, hh, mm); for (let k = 0; k < 2; k++) { const p = Object.fromEntries(parts.formatToParts(new Date(guess)).map(x => [x.type, x.value])); const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute); guess += Date.UTC(y, m - 1, d, hh, mm) - shown; } return guess; };
    const rows = [], s0 = new Date(from - 86400e3);
    for (let ms = Date.UTC(s0.getUTCFullYear(), s0.getUTCMonth(), s0.getUTCDate()); ms <= until + 86400e3; ms += 86400e3) {
      const d0 = new Date(ms), y = d0.getUTCFullYear(), m = d0.getUTCMonth() + 1, dd = d0.getUTCDate();
      const eon = src.id === 'eonnext', a = localMs(y, m, dd, 0, 0), b = eon ? localMs(y, m, dd, 6, 0) : localMs(y, m, dd, 5, 30), c2 = eon ? localMs(y, m, dd + 1, 0, 0) : localMs(y, m, dd, 23, 30), e2 = localMs(y, m, dd + 1, 0, 0);
      [[a, b, night], [b, c2, day], [c2, e2, night]].forEach(([f, to, list]) => { const v = at(list, f); if (v !== null && to > from && f < until) rows.push([f, to, v]); });
    }
    rows.sort((x, y) => x[0] - y[0]);
    const m2 = []; rows.forEach(r => { const l = m2[m2.length - 1]; if (l && l[1] === r[0] && l[2] === r[2]) l[1] = r[1]; else m2.push(r.slice()); });
    S.rates[c.code] = { from, until, rows: m2 }; any++;
  });
  await pool(cands.filter(c => !c.four), 8, async c => {
    let u = `${src.base}/products/${c.p.code}/electricity-tariffs/${c.code}/standard-unit-rates/?page_size=1500&period_from=${iso(from)}&period_to=${iso(until)}`, pg = 0, rows = [];
    while (u && pg++ < 20) { const j = await get(u); if (!j) { rows = null; break; } directDebit(j.results).forEach(r => rows.push([new Date(r.valid_from).getTime(), r.valid_to ? new Date(r.valid_to).getTime() : null, Number(r.value_inc_vat)])); u = j.next; }
    if (!rows || !rows.length) return;
    rows.sort((a, b) => a[0] - b[0]);
    const m = [];   // join neighbouring pieces that carry the same price, to keep the file small
    rows.forEach(r => { const l = m[m.length - 1]; if (l && l[1] !== null && l[1] === r[0] && l[2] === r[2]) l[1] = r[1]; else m.push(r.slice()); });
    S.rates[c.code] = { from, until, rows: m }; any++;
  });
  // gas: every open deal that has a gas tariff in this region, with its unit rate history and standing charge (written to live/gas.json for the Gas tab)
  const gasList = [];
  prods.forEach((p, i) => { const d = details[i]; if (!d) return; const g = d.single_register_gas_tariffs && d.single_register_gas_tariffs[region], pay = g && (g.direct_debit_monthly || g[Object.keys(g)[0]]); if (pay && pay.code) gasList.push({ p, d, pay }); });
  GAS.sources[src.id] = await pool(gasList, 6, async x => {
    let u = `${src.base}/products/${x.p.code}/gas-tariffs/${x.pay.code}/standard-unit-rates/?page_size=200&period_from=${iso(now - 86400e3)}&period_to=${iso(now + 400 * 86400e3)}`, rows = [], pg = 0;
    while (u && pg++ < 5) { const j = await get(u); if (!j) { rows = null; break; } directDebit(j.results).forEach(r => rows.push([new Date(r.valid_from).getTime(), r.valid_to ? new Date(r.valid_to).getTime() : null, Number(r.value_inc_vat)])); u = j.next; }
    if (!rows || !rows.length) return null;
    rows.sort((a, b) => a[0] - b[0]);
    return { code: x.pay.code, product: x.p.code, name: x.p.display_name || x.p.full_name, full: x.p.full_name, desc: x.p.description || '', variable: !!x.p.is_variable, tracker: !!x.p.is_tracker, restricted: !!x.p.is_restricted, term: x.p.term || 0, exitP: Number(x.pay.exit_fees_inc_vat) || 0, standing: Number(x.pay.standing_charge_inc_vat), from: x.p.available_from || null, rows };
  });
  GAS.sources[src.id] = GAS.sources[src.id].filter(Boolean);
  out.sources[src.id] = S;
  console.log(src.id, prods.length, 'deals,', Object.keys(S.rates).length, 'with rates');
}
// Export deals with no price feed (24 Dec 2026, Billy: "updates every time the price changes on each tariff"): the price is read off the supplier's own page. The last good
// price is kept with the time it was read, so a page that can't be read, or has changed its wording, never passes off an old price as today's.
const PAGES = TEST ? [] : [
  { id: 'edf12', url: 'https://www.edfenergy.com/node/20365', name: /\bExport 12m V\d+\b/i },
  { id: 'fuse', url: 'https://www.fuseenergy.com/blog/seg-licensee', name: /Single Rate Variable Export/i }
];
export function pagePrice(html, name) {
  const t = String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ');
  // the first price within 200 characters after the deal's own name; "Export Exclusive" is another deal
  const re = new RegExp(name.source, 'gi'); let m;
  while ((m = re.exec(t))) { const q = /(\d{1,2}(?:\.\d{1,2})?)\s?p\s?(?:per|\/)\s?kWh/i.exec(t.slice(m.index + m[0].length, m.index + m[0].length + 200)); if (q && Number(q[1]) > 0 && Number(q[1]) < 40) return { p: Number(q[1]), name: m[0] }; }
  return null;
}
let was = {}; try { was = JSON.parse(fs.readFileSync('live/tariffs.json', 'utf8')).pages || {}; } catch (e) { was = {}; }
out.pages = {};
for (const g of PAGES) {
  let hit = null, why = '';
  try { const r = await fetch(g.url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; solar-shadow tariff check)', accept: 'text/html' }, signal: AbortSignal.timeout(20000) }); if (r.ok) { hit = pagePrice(await r.text(), g.name); if (!hit) why = 'no price found on the page'; } else why = 'HTTP ' + r.status; } catch (e) { why = String(e.message).slice(0, 60); }
  out.pages[g.id] = hit ? { p: hit.p, name: hit.name, at: now } : Object.assign({}, was[g.id] || {}, { err: why, errAt: now });
  console.log('page', g.id, JSON.stringify(out.pages[g.id]));
}

fs.mkdirSync('live', { recursive: true });
if (Object.values(GAS.sources).some(a => a.length)) { fs.writeFileSync('live/gas.json', JSON.stringify(GAS)); console.log('Saved live/gas.json', Object.values(GAS.sources).map(a => a.length).join('/'), 'gas deals'); }
if (!any) { console.error('No rates fetched: keeping the old file'); process.exit(1); }
fs.mkdirSync('live', { recursive: true });
fs.writeFileSync('live/tariffs.json', JSON.stringify(out));
console.log('Saved live/tariffs.json', Math.round(fs.statSync('live/tariffs.json').size / 1024), 'KB');
