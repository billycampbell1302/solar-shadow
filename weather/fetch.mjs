// Asks Open-Meteo from GitHub's side (Google's shared addresses get refused with HTTP 429) and saves the raw replies for the Apps Script to read.
// Reads weather/sites.json; writes live/weather.json = { made, raw: { <array name>: <Open-Meteo reply> } }. Keeps the old file if Open-Meteo says no.
import fs from 'node:fs';
const sites = JSON.parse(fs.readFileSync(new URL('./sites.json', import.meta.url), 'utf8'));
const VARS = 'global_tilted_irradiance,temperature_2m,wind_speed_10m,shortwave_radiation,cloud_cover,wind_direction_10m,precipitation,relative_humidity_2m';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const raw = {};
for (const a of sites.arrays) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${sites.lat}&longitude=${sites.lon}&hourly=${VARS}&wind_speed_unit=ms&tilt=${a.tilt}&azimuth=${a.azimuth}&forecast_days=3&timezone=GMT`;
  let ok = false, last = '';
  for (let k = 0; k < 5 && !ok; k++) {
    if (k) await sleep(8000 * k);
    try { const r = await fetch(url); const t = await r.text(); if (r.ok) { raw[a.name] = JSON.parse(t); ok = true; } else last = `HTTP ${r.status} ${t.slice(0, 120)}`; } catch (e) { last = String(e.message || e); }
  }
  if (!ok) { console.error(`Open-Meteo refused ${a.name}: ${last}. Keeping the old copy.`); process.exit(1); }
  await sleep(1500);
}
fs.mkdirSync('live', { recursive: true });
fs.writeFileSync('live/weather.json', JSON.stringify({ made: Date.now(), raw }));
console.log('Saved live/weather.json for', Object.keys(raw).join(', '));
