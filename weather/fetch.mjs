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

// Other weather models, side by side, so the app can see how much they disagree and which has been closest. Never stops the main copy: if it fails the old file stays.
const MODELS = ['best_match', 'ukmo_seamless', 'icon_seamless', 'ecmwf_ifs025', 'gfs_seamless'];
const MV = 'shortwave_radiation,direct_normal_irradiance,diffuse_radiation,cloud_cover,temperature_2m';
let modelsRaw = null;
try {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${sites.lat}&longitude=${sites.lon}&hourly=${MV}&models=${MODELS.join(',')}&forecast_days=3&timezone=GMT`;
  let done = false, last = '';
  for (let k = 0; k < 4 && !done; k++) {
    if (k) await sleep(8000 * k);
    try { const r = await fetch(url); const t = await r.text(); if (r.ok) { modelsRaw = JSON.parse(t); done = true; } else last = `HTTP ${r.status} ${t.slice(0, 120)}`; } catch (e) { last = String(e.message || e); }
  }
  // each roof's own sunlight (its tilt and direction) from each model, so each roof can have its own blend
  const roofs = {};
  if (done) for (const a of sites.arrays) {
    const u2 = `https://api.open-meteo.com/v1/forecast?latitude=${sites.lat}&longitude=${sites.lon}&hourly=global_tilted_irradiance&models=${MODELS.join(',')}&tilt=${a.tilt}&azimuth=${a.azimuth}&forecast_days=3&timezone=GMT`;
    for (let k = 0; k < 3 && !roofs[a.name]; k++) {
      if (k) await sleep(8000 * k);
      try { const r2 = await fetch(u2); if (r2.ok) roofs[a.name] = JSON.parse(await r2.text()); } catch (e) { /* try again */ }
    }
    await sleep(1500);
  }
  if (done) fs.writeFileSync('live/models.json', JSON.stringify({ made: Date.now(), models: MODELS, raw: modelsRaw, roofs }));
  console.log(done ? 'Saved live/models.json (roofs: ' + Object.keys(roofs).join(', ') + ')' : `Models not saved (${last}); keeping the old copy.`);
} catch (e) { console.log('Models step skipped:', String(e.message || e)); }

// What the weather really was over the last three days (and today so far), for the Weather and sunlight tab's solid line. Never stops the main copy.
try {
  const actual = {};
  for (const a of sites.arrays) {
    const u3 = `https://api.open-meteo.com/v1/forecast?latitude=${sites.lat}&longitude=${sites.lon}&hourly=${VARS}&wind_speed_unit=ms&tilt=${a.tilt}&azimuth=${a.azimuth}&past_days=3&forecast_days=1&timezone=GMT`;
    for (let k = 0; k < 3 && !actual[a.name]; k++) {
      if (k) await sleep(8000 * k);
      try { const r3 = await fetch(u3); if (r3.ok) actual[a.name] = JSON.parse(await r3.text()); } catch (e) { /* try again */ }
    }
    await sleep(1500);
  }
  if (Object.keys(actual).length === sites.arrays.length) { fs.writeFileSync('live/weather-actual.json', JSON.stringify({ made: Date.now(), raw: actual })); console.log('Saved live/weather-actual.json'); }
  else console.log('Past weather not saved; keeping the old copy.');
} catch (e) { console.log('Past weather step skipped:', String(e.message || e)); }
