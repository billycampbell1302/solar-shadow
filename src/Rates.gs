/**
 * Rates.gs - once a day, compares the import rates in Config.gs with Octopus's PUBLIC rates (no key needed).
 * Best effort: product names and the way Octopus lists time-of-use rates can change, so when the answer is
 * unclear it says so rather than guessing. The result shows on the dashboard.
 * Read-only: it never changes Config.gs; you do that after a mismatch.
 */

function octopusPublicGet_(url) {
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Octopus HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 150));
  return JSON.parse(res.getContentText());
}

/** Every variable product whose code starts with prefix (old and new versions: customers stay on the version they signed up to). */
function findProducts_(prefix) {
  var url = 'https://api.oegb-kraken.energy/v1/products/?brand=OCTOPUS_ENERGY&page_size=100', found = [], pages = 0;
  while (url && pages++ < 6) {
    var j = octopusPublicGet_(url);
    (j.results || []).forEach(function (p) {
      if (String(p.code).indexOf(prefix) !== 0 || p.is_business || p.is_prepay) return;
      found.push(p);
    });
    url = j.next;
  }
  found.sort(function (a, b) { return String(b.available_from) > String(a.available_from) ? 1 : -1; });
  return found.slice(0, 5);
}


/** Returns { ok: true|false|null, text }. ok null means "could not tell". */
function compareRates_(t, values) {
  var distinct = [];
  values.forEach(function (v) { v = Math.round(v * 100) / 100; if (distinct.indexOf(v) < 0) distinct.push(v); });
  distinct.sort(function (a, b) { return a - b; });
  if (distinct.length < 2) return { ok: null, night: distinct[0], day: distinct[0], text: 'Octopus listed one rate (' + (distinct[0] === undefined ? 'none' : distinct[0] + 'p') + '), so night and day could not be compared. Check your bill.' };
  var night = distinct[0], day = distinct[distinct.length - 1];
  var ok = Math.abs(night - t.night) <= 0.15 && Math.abs(day - t.day) <= 0.15;
  return { ok: ok, night: night, day: day, text: ok ? 'Config rates match Octopus.' : 'DIFFERENT: config has ' + t.night + 'p night / ' + t.day + 'p day, Octopus lists ' + night + 'p / ' + day + 'p.' };
}

function checkRates() {
  var now = new Date(), t = tariffRaw_(localDate_(now.getTime())), out;
  if (dealImport_(localDate_(now.getTime()))) { PropertiesService.getScriptProperties().setProperty('RATES_CHECK', JSON.stringify({ time: now.toISOString(), tariff: tariffAt_(localDate_(now.getTime())).name, ok: null, text: 'Not on Octopus Go any more: prices come from the new supplier\'s own list.' })); return { ok: null, text: 'Not on Octopus Go any more' }; }
  try {
    var prods = findProducts_(t.productPrefix), best = null, tried = 0;
    if (!prods.length) { out = { ok: null, text: 'Could not find an Octopus product starting ' + t.productPrefix + '.' }; }
    else {
      for (var i = 0; i < prods.length; i++) {
        var prod = prods[i], r;
        try {
          var url = 'https://api.oegb-kraken.energy/v1/products/' + prod.code + '/electricity-tariffs/E-1R-' + prod.code + '-' + CONFIG.octopus.region +
            '/standard-unit-rates/?page_size=100&period_from=' + new Date(now.getTime() - 24 * 3600e3).toISOString() + '&period_to=' + new Date(now.getTime() + 48 * 3600e3).toISOString();
          var j = octopusPublicGet_(url), vals = (j.results || []).map(function (x) { return Number(x.value_inc_vat); });
          if (!vals.length) continue;
          r = compareRates_(t, vals);
        } catch (e) { continue; }
        tried++;
        r.product = prod.code;
        if (r.ok) { best = r; r.text = 'Config rates match Octopus (' + prod.code + ').'; break; }
        if (!best) best = r;
      }
      out = best || { ok: null, text: 'Octopus listed no current rates for ' + t.productPrefix + ' products, so nothing to compare.' };
      if (best && best.ok === false && tried > 1) out.text += ' (No other ' + t.productPrefix + ' version matches either.)';
    }
  } catch (e) { out = { ok: null, text: 'Rate check failed: ' + e.message }; }
  sheet_('Rates').appendRow([now, t.name, t.night, out.night === undefined ? '' : out.night, t.day, out.day === undefined ? '' : out.day, out.text]);
  PropertiesService.getScriptProperties().setProperty('RATES_CHECK', JSON.stringify({ time: now.toISOString(), tariff: t.name, ok: out.ok, text: out.text }));
  if (out.ok === false) alert_('Tariff rates differ from Octopus', out.text + '\nUpdate Config.gs so the cost scores use the right prices.');
  return out;
}
