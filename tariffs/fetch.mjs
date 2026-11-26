// Fetches the public tariff data (products, details, unit rates) for the app, from GitHub's side where there is no 6-minute limit and requests run side by side.
// Reads live/tariff-request.json = { asked, region:'_C', from:ms, until:ms }; writes live/tariffs.json = { made, region, from, until, sources:{ id:{ plist, cand:{code:entry}, rates:{tariffCode:{from,until,rows}} } } }.
// The shapes match the app's own saved-price cache, so the app can drop them straight in. Keeps the old file if nothing could be fetched.
import fs from 'node:fs';
const req = JSON.parse(fs.readFileSync('live/tariff-request.json', 'utf8'));
const region = req.region || '_A', from = Number(req.from), until = Number(req.until), now = Date.now();
if (!from || !until) { console.error('Request has no dates'); process.exit(1); }
const TEST = process.env.TARIFF_TEST_BASE;   // tests point this at a local fake
const SOURCES = (TEST ? [{ id: 'octopus', base: TEST + '/octopus', query: '' }] : [
  { id: 'octopus', base: 'https://api.octopus.energy/v1', query: 'brand=OCTOPUS_ENERGY&' },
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
  const key = p => String(p.direction || '') + '|' + String(p.display_name || p.full_name || p.code).toLowerCase().replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}\b/g, '').replace(/\bv\d+(\.\d+)*\b/g, '').replace(/\s+/g, ' ').trim();
  const ver = p => { const m = /\bv(\d+)(?:\.(\d+))?/i.exec(String(p.display_name || p.full_name || p.code)); return m ? Number(m[1]) * 1000 + Number(m[2] || 0) : 0; };
  const best = {};
  prods.forEach(p => { const k = key(p), f = p.available_from ? new Date(p.available_from).getTime() : 0, b = best[k]; if (!b || f > b.f || (f === b.f && ver(p) > b.v)) best[k] = { p, f, v: ver(p) }; });
  return Object.values(best).map(b => b.p);
}
const slim = d => { const o = {}; Object.keys(d || {}).forEach(k => { if (!/^(single|dual)_register_|^sample_|^links$/.test(k)) o[k] = d[k]; }); return o; };

const out = { made: now, region, from, until, sources: {} };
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
    const e = pay && pay.code ? { p: slim(d), code: pay.code, standing: Number(pay.standing_charge_inc_vat) } : { none: true, raw: JSON.stringify((d.four_rate_ev_electricity_tariffs || {})[region] || null).slice(0, 2500), why: Object.keys(d).filter(k => /tariffs$/.test(k)).map(k => k + ':' + Object.keys(d[k] || {}).join('/')).join(' ') };
    S.cand[p.code] = e; if (!e.none) cands.push(e);
  });
  await pool(cands, 8, async c => {
    let u = `${src.base}/products/${c.p.code}/electricity-tariffs/${c.code}/standard-unit-rates/?page_size=1500&period_from=${iso(from)}&period_to=${iso(until)}`, pg = 0, rows = [];
    while (u && pg++ < 20) { const j = await get(u); if (!j) { rows = null; break; } (j.results || []).forEach(r => rows.push([new Date(r.valid_from).getTime(), r.valid_to ? new Date(r.valid_to).getTime() : null, Number(r.value_inc_vat)])); u = j.next; }
    if (!rows || !rows.length) return;
    rows.sort((a, b) => a[0] - b[0]);
    const m = [];   // join neighbouring pieces that carry the same price, to keep the file small
    rows.forEach(r => { const l = m[m.length - 1]; if (l && l[1] !== null && l[1] === r[0] && l[2] === r[2]) l[1] = r[1]; else m.push(r.slice()); });
    S.rates[c.code] = { from, until, rows: m }; any++;
  });
  out.sources[src.id] = S;
  console.log(src.id, prods.length, 'deals,', Object.keys(S.rates).length, 'with rates');
}
if (!any) { console.error('No rates fetched: keeping the old file'); process.exit(1); }
fs.mkdirSync('live', { recursive: true });
fs.writeFileSync('live/tariffs.json', JSON.stringify(out));
console.log('Saved live/tariffs.json', Math.round(fs.statSync('live/tariffs.json').size / 1024), 'KB');
