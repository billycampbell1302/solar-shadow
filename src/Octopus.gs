/**
 * Octopus.gs - public price data (no key needed) for Agile Outgoing.
 * Prices are logged even before export is approved, so the replay can show
 * what exports would have earned.
 */

function agileTariffCode_() {
  return 'E-1R-' + CONFIG.octopus.agileOutgoingProduct + '-' + CONFIG.octopus.region;
}

function fetchAgileOutgoing_(fromDate, toDate) {
  var url = 'https://api.oegb-kraken.energy/v1/products/' + CONFIG.octopus.agileOutgoingProduct +
    '/electricity-tariffs/' + agileTariffCode_() + '/standard-unit-rates/?page_size=200' +
    '&period_from=' + fromDate.toISOString() + '&period_to=' + toDate.toISOString();
  var out = [];
  while (url && out.length < 1000) {
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('Octopus HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
    var j = JSON.parse(res.getContentText());
    j.results.forEach(function (r) { out.push({ t: new Date(r.valid_from).getTime(), p: r.value_inc_vat }); });
    url = j.next;
  }
  return out; // newest first
}

/** Store new prices in the Prices sheet (one row per half hour, no duplicates). */
function refreshPrices_() {
  var sh = sheet_('Prices'), now = new Date();
  var have = {}, last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { have[new Date(r[0]).getTime()] = true; });
  var from = new Date(now.getTime() - 3 * 3600e3), to = new Date(now.getTime() + 48 * 3600e3);
  var rows = fetchAgileOutgoing_(from, to).filter(function (r) { return !have[r.t]; })
    .sort(function (a, b) { return a.t - b.t; }).map(function (r) { return [new Date(r.t), r.p, now]; });   // when it arrived: the replay must not use a price before then (audit 16 Dec 2026)
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, 3).setValues(rows);
  return rows.length;
}

/** Map of slotStartMs -> export price p/kWh from the Prices sheet. */
function priceMap_() {
  var sh = sheet_('Prices'), m = {}, last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (r) { m[new Date(r[0]).getTime()] = Number(r[1]); });
  return dealPrices_(m, new Date().getTime());   // from the day another export deal starts, its prices (Deals.gs)
}

/** Map of slotStartMs -> when that export price was fetched (ms). Rows saved before 16 Dec 2026 have no time and are left out (the 16:00 rule stands for them). */
function priceFetchMap_() {
  var sh = sheet_('Prices'), m = {}, last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, 3).getValues().forEach(function (r) { if (r[2] !== '' && r[2] !== null && r[2] !== undefined) { var f = new Date(r[2]).getTime(); if (isFinite(f)) m[new Date(r[0]).getTime()] = f; } });
  return m;
}

/** True when we already hold tomorrow's prices (they appear at about 4pm). */
function haveTomorrowPrices_(pm) {
  var now = new Date(), end = new Date(now.getTime() + 24 * 3600e3);
  var target = Utilities.formatDate(end, CONFIG.tz, 'yyyy-MM-dd') + 'T22:30';
  var tms = Utilities.parseDate(target, CONFIG.tz, "yyyy-MM-dd'T'HH:mm").getTime();
  return pm[tms] !== undefined;
}

/**
 * Typical export price by half hour of day, for hours past the published prices: the last 14 days of them. 24 Dec 2026: it had used every price ever stored, fine
 * for the first weeks but not for years. Over two years of prices, the last 14 days miss by 2.03p on average, all history by 3.08p (7 days 2.04p, 28 days 2.08p).
 * On an export deal with set prices, those prices.
 */
var TYP_EXPORT_DAYS = 14;
function typicalExport_(pm) {
  var agile = typicalAgile_(pm), seen = {};
  return function (d) { var ds = localDate_(d.getTime()); if (seen[ds] === undefined) seen[ds] = dealExport_(ds); return seen[ds] ? dealExP_(seen[ds], Math.floor(hourOf_(d) * 2 + 1e-6)) : agile(d); };
}
function typicalAgile_(pm) {
  var sum = {}, cnt = {}, k, mark = pm._deal || {}, top = 0;
  for (k in pm) if (!mark[k] && Number(k) > top) top = Number(k);
  for (k in pm) { if (mark[k] || Number(k) <= top - TYP_EXPORT_DAYS * 86400e3) continue; var s = Math.round(hourOf_(new Date(Number(k))) * 2); sum[s] = (sum[s] || 0) + pm[k]; cnt[s] = (cnt[s] || 0) + 1; }
  return function (d) { var s = Math.round(hourOf_(d) * 2); return cnt[s] > 3 ? sum[s] / cnt[s] : CONFIG.fallbackExportP; };
}
