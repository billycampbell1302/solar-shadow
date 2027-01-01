/**
 * Config.gs - settings that are NOT secret. Secrets (Solis and Octopus keys)
 * live in Project Settings > Script Properties, never in this file or a sheet.
 *
 * Script Properties to create:
 *   SOLIS_KEY_ID, SOLIS_KEY_SECRET   from the Solis API access request
 *   SOLIS_INVERTER_SN                inverter serial from SolisCloud
 *   OCTOPUS_API_KEY                  (optional, for meter data later; new key, not the exposed one)
 *   ALERT_EMAIL                      where failure emails go
 *   EXPORT_ENABLED                   'true' only after Agile Outgoing is approved
 *   BROWN_EXPORT_OK                  'true' only after Octopus confirms in writing that
 *                                    exporting grid-charged battery energy is paid
 */
var CONFIG = {
  tz: 'Europe/London',
  lat: 51.8, lon: 0.74,

  // CONFIRM tilt and azimuth with the installer (azimuth: 0 = south, -90 = east, 90 = west).
  // East roof 10 panels x 490 W = 4.90 kWp, west roof 12 panels x 490 W = 5.88 kWp (confirmed). Tilt 35 and orientations 80 deg (west roof) and 100 deg (east roof) from due south are from the installer's proposal.
  arrays: [
    { name: 'east', kwp: 4.90, tilt: 35, azimuth: -100 },
    { name: 'west', kwp: 5.88, tilt: 35, azimuth: 80 }
  ],
  // CALIBRATED on Dad's real output, 30 Oct to 20 Nov 2026, 22 days (analysis/solar_yield.py): 6.2 kWh made per
  // kWh/m2 of horizontal sunlight. For east/west roofs at 35 degrees that is a performance of about 0.60 in
  // winter, which already includes the tree shading on the low winter sun. The learner (Learn.gs) keeps correcting it.
  pvPerformance: 0.58,
  // ASSUMPTION, to be learned: the tree shades the panels a little when the sun is low. As the sun climbs the
  // shading falls, so forecast output per unit of sunlight rises. Multiplier by month (Jan..Dec), 1.0 = winter level.
  shadeRecovery: [1.00, 1.02, 1.06, 1.10, 1.12, 1.12, 1.12, 1.10, 1.06, 1.02, 1.00, 1.00],
  learn: { windowDays: 21, halfLifeDays: 4, priorWeight: 0.5, minCal: 0.3, maxCal: 3.0, skipSocPct: 98 },
  // Plan on the forecast as it is (was 0.8 until 13 Dec 2026). The cautious planner (planRobust) already plans across 40-125% of the forecast,
  // so the extra 0.8 made it plan on about two-thirds; a year sample showed 0.8 and 1.0 within 14p over 28 days. The weekly tuner may still move it by 0.1.
  pvHedge: 1.0,

  solisBase: 'https://www.soliscloud.com:13333',
  readEveryMin: 10,   // how often the inverter is read (5, 10, 15 or 30). Solis's daily request limit is UNCONFIRMED:
                      // 10 minutes = 144 reads a day. If Solis says the limit is 200, keep it at 10 or slower.
  // What the house has, so the Tariffs tab only offers deals it can take. Billy's Tesla charges here from 28 Nov 2026 (Dad's own car comes later).
  // The cars. Billy's Tesla charges at the house from 28 Nov 2026; Dad's own car comes in 2027 (add it here when known).
  cars: [{ owner: 'Billy', model: 'Tesla Model 3 (LFP)', batteryKwh: 60, from: '2026-11-28', milesFrom: '2026-11-29', chargesAt: 'the house' }],   // milesFrom: odometer miles count from this day (28 Nov was the collection drive)
  equipment: { smartMeter: true, solar: true, battery: true, ev: true, evCharger: 'zappi', heatPump: false, storageHeaters: false, prepayMeter: false, mobilityScooter: false },
  octopus: {
    region: 'A',                                   // Eastern England
    agileOutgoingProduct: 'AGILE-OUTGOING-19-05-13' // CONFIRM from the Octopus API or your account
  },

  // Import tariffs in order. p/kWh as billed (check whether your figures include VAT).
  // Update the second entry with the version you actually choose.
  // productPrefix is used by checkRates() to find the product in Octopus's public product list.
  tariffs: [
    { from: '2026-10-29', name: 'Octopus standard (before Go)', nightFrom: 0.5, nightTo: 5.5, night: 24.73, day: 24.73, productPrefix: 'VAR-22-11-01' },
    { from: '2026-11-04', name: 'Go variable',          nightFrom: 0.5,  nightTo: 5.5, night: 9.4,  day: 34.71, productPrefix: 'GO-' }
  ],
  // Deals that are only being compared, never assumed. The planner and the scores use the tariff above; when you do switch, add the new one to the list above with its start date.
  candidateTariffs: [
    { name: 'Intelligent Octopus Go (rates from Config; not in Octopus\'s feed)', nightFrom: 23.5, nightTo: 5.5, night: 9.9, day: 34.46, standing: 51.94, productPrefix: 'IOG-SMB-VAR' }
  ],

  // Standing charge (p/day, inc VAT) for each tariff above, by start date. Go figure is from Dad's Octopus account.
  standing: [
    { from: '2026-10-29', p: 51.67 }     // from the Octopus account; update when the tariff changes
  ],

  // Ofgem price cap, used only as the "what would this day have cost with no solar or battery" yardstick on the Daily log tab.
  // NATIONAL AVERAGE direct-debit figures for 1 Oct to 31 Dec 2026: 26.32p/kWh and 54.83p/day. There is NO VAT on electricity from
  // 1 Oct 2026 to 30 June 2027 (Ofgem, 25 Nov 2026; first announced to 31 March), so these are the final figures.
  // Not the Eastern England (region A) figures: replace with those if wanted, and add a new line each quarter (next one published by 23 Feb 2027).
  priceCap: [
    { from: '2026-10-01', unitP: 26.32, standingP: 54.83 },
    { from: '2027-01-01', unitP: 32.69, standingP: 54.77 }   // Ofgem, 1 Jan to 31 Mar 2027
  ],
  // when Ofgem has said it will publish the next caps, and when VAT comes back onto electricity (Ofgem's cap page, checked 24 Dec 2026)
  capAnnounce: [{ from: '2027-04-01', by: '2027-02-23' }, { from: '2027-07-01', by: '2027-05-26' }],
  // How much of what perfect selling could add Helm would get on Agile, January first (24 Dec 2026, Billy: the winter days' 39% isn't right for the year). From
  // Helm's own planner and commands run through 22 Dec 2025 - 21 Dec 2026: real Agile prices, this roof's solar from satellite records, knowing only what it could
  // have known. At two night prices, as a cheaper refill makes more sales worth while. Already trimmed: 10% for real forecasts (26 real days: 82% against 91%),
  // 15% for what real life takes (HelmReal), and set against a month's average day as TariffYear.gs plays it. Doc: claude/helm-year.md
  helmYear: { made: '2026-12-24', at: [{ nightP: 8.2, share: [0.9, 0.77, 0.73, 0.65, 0.68, 0.66, 0.61, 0.57, 0.66, 0.69, 0.77, 0.5] }, { nightP: 11.7, share: [0.83, 0.28, 0.57, 0.48, 0.45, 0.49, 0.4, 0.53, 0.69, 0.75, 0.69, 0.77] }] },
  vatBackFrom: '2027-07-01',
  // EDF's Standard Variable in Dad's area from 1 January 2027 (its own price list, read 30 Dec 2026): what a new customer pays until EDF can read the meter
  edfStandard: { code: 'EDF_STANDARD_VARIABLE', p: 33.052, standing: 51.756 },   // standing: EDF's letter to Dad, 1 Jan 2027
  // The April standing charge, p/day on top of January's: Cornwall Insight forecasts 64p against 54.77p (prices to 23 Nov 2026). Deals that aren't fixed follow it.
  // Set to null once the April cap is in priceCap.
  standForecast: { from: '2027-04-01', addP: 9.2 },
  // The cars over a year, for the tariff comparison. Only Billy's for now (24 Dec 2026, Billy: "I don't want to include the 2 cars in the app just the one for now"):
  // Dad's counts once CAR_DAD is switched on in Settings, or from dadFrom if a date is put there.
  // milesPerWallKwh: a year's average from the charger. Measured 13 to 24 Dec 2026: 370 miles on 156 kWh, 2.37 in December, which season[] turns into 2.8.
  // miles: what Billy said each car would do in a year. His own moves to what the zappi really logs as days build up.
  carYear: { milesPerWallKwh: 2.8, season: [1.18, 1.15, 1.06, 0.97, 0.9, 0.87, 0.86, 0.87, 0.91, 0.98, 1.08, 1.17], billyMiles: 8000, dadMiles: 8000, dadFrom: null },
  // Deals Dad can't have although the price lists still show them, found out by asking (Billy). re is matched against the deal's name and code, import and export.
  // EDF's own page shows only the 12-month Go Electric; a newer version of the 18-month one (v6 on) would be shown again.
  cantHave: [
    { re: 'go ?electric 18m v[1-5]\\b', why: 'EDF doesn\'t offer it any more', at: '2026-12-24' }
  ],
  // How the house uses its power through a day when nothing is heated, in thousandths of the day: the smart meter, 28 Aug to 30 Sep 2026, before the panels.
  // coldBy: how far each month is towards the winter shape (heating degree days against December's).
  warmShape: { s: [15.8, 14.9, 13.5, 15.3, 14.1, 13.9, 13.7, 13.7, 13.5, 12.5, 12.4, 12.4, 12.9, 12.2, 13.8, 14.6, 17.4, 20.3, 23.2, 23.6, 23.1, 23.3, 25.3, 32.1, 26.1, 23.6, 26.2, 31.7, 25.3, 29.0, 25.1, 24.0, 23.9, 25.2, 20.8, 26.6, 26.7, 26.8, 27.3, 27.4, 23.8, 27.2, 28.0, 22.2, 20.2, 20.1, 18.9, 16.6], coldBy: [1, 0.95, 0.8, 0.5, 0.2, 0, 0, 0, 0.05, 0.4, 0.75, 1] },

  // The scoring engine (Score.gs, Shadow.gs). READ-ONLY: it only measures and replays, it never sends anything.
  shadow: {
    minReadingCoverage: 0.8,   // a day counts toward totals only if 80% of it has readings (gaps hide energy)
    maxGapMin: 25,             // a gap between readings longer than this counts as "not covered"
    minForecastCoverage: 0.9,  // and only if 90% of its half hours have a forecast that was saved at the time
    staleForecastSlots: 6,     // a saved forecast older than 3 hours is not used for a slot
    keepForecastDays: 400,     // frozen forecasts, plans and forecast checks older than this are deleted. Kept long so the future planner can learn from a full year; a nightly copy also goes to GitHub (archive/)
    tuneLevels: 60,            // battery grid used for the weekly tuning replays (coarser than live = faster, still fair for comparing settings)
    tuneMinDays: 7,            // weekly self-tuning needs this many usable days before it may change anything
    tuneMinGainFrac: 0.02,     // ...and the better setting must have saved at least 2% of cost
    tuneMinGainP: 15           // ...and at least 15p over the window
  },

  // Summerhouse heater. days: 0 = Sunday ... 6 = Saturday.
  heater: { kw: 1.85, schedule: [ { days: [1], from: 5, to: 8 }, { days: [2, 3, 4, 5], from: 7, to: 8 } ] },

  houseKwhPerDay: 15.3,    // 5,593 kWh a year from the tracker; replaced by learned values
  winterLoadFactor: 1.25,  // Nov to Feb

  fallbackExportP: 8,      // p/kWh assumed past the published prices until learned

  planner: {               // overrides for PLANNER_DEFAULTS in Planner.gs
    // MEASURED 16 Dec 2026 from 117 night-time charge and discharge blocks (5-minute Solis data, 29 Oct-15 Dec, 5,900 battery-% points): AC in 0.175 kWh
    // and AC out 0.150 kWh per 1% of the battery gauge, so the round trip is 85.4% (83.8% and 86.8% in the two halves). Modelled as 16.2 kWh per 100%
    // at 92.4% each way. 14.4 kWh was the usable part above the 11% reserve (16.2 x 0.89), so with the reserve taken off again Helm saw 1.6 kWh too little.
    // The inverter's own idle draw (about 61 W) costs every plan the same and is left out. Solar-Model's nightly reports/battery.md re-measures this.
    capKwh: 16.2, reserveFrac: 0.11, etaCharge: 0.924, etaDischarge: 0.924,
    maxChargeKw: 7.5, maxDischargeKw: 7.5,   // from the readings: the battery really charges at about 7.7-8.2 kW (2 Dec 2026). At 5 kW the planner was handicapped against Solis AI (replay: about 9% dearer)
    exportLimitKw: 6, exportDailyKwh: 0, levels: 120, wearPencePerKwh: 3, terminalPencePerKwh: 6.5,
    chargeSoonerPence: 0.01   // 14 Dec 2026: fill from the start of the cheap window (at most about 1p/kWh over 48 hours: it only breaks ties between equal prices)
  },

  // Tariffs projection (Projection.gs). extraKwhPerDay: add the electric car if the recorded days do not include it yet.
  projection: { priorDays: 7, spreadPctPerMonth: 1, maxSpreadPct: 15, extraKwhPerDay: 0,
    capBaselineBill: 1719,   // typical dual-fuel bill (£ a year) under today's cap (Oct to Dec 2026); a forecast bill divided by this gives the price change. 2166 / 1.26
    outlookUrl: 'https://cornwall-insight.com/predictions-and-insights-into-the-default-tariff-cap' },

  solcast: { maxCallsPerDay: 8 },   // hobbyist limit believed to be 10 a day (unconfirmed); two roofs = 2 calls per fetch

  horizonSlots: 96         // plan 48 hours ahead
};

function prop_(name, fallback) {
  var v = PropertiesService.getScriptProperties().getProperty(name);
  return v === null || v === '' ? fallback : v;
}
/** When Agile Outgoing started paying (EXPORT_LIVE_FROM, a date). Before it, exported energy earned nothing, so no past half hour is credited with a sale price. */
function exportLiveMs_() {
  var d = String(prop_('EXPORT_LIVE_FROM', '2026-11-28') || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) d = '2026-11-28';
  return Utilities.parseDate(d + 'T00:00', CONFIG.tz, "yyyy-MM-dd'T'HH:mm").getTime();
}

/** The summerhouse heater's rated power (kW): the one figure every heater calculation uses. */
function heaterRatedKw_() { return (typeof CONFIG !== 'undefined' && CONFIG.heater && CONFIG.heater.kw) || 1.85; }

/** The battery's nominal voltage: amps on the battery side x this = power (16 kWh LFP pack). */
var BATTERY_V = 51.2;
var BATTERY_MAX_A = 157;   // the highest charge and discharge current Solis AI set, 1-10 Dec 2026 (about 8 kW at 51.2 V)

var SELL_RESERVE_DEFAULT_KWH = 0;   // 15 Dec 2026 replay (4, 7, 11, 12 Dec, real outcomes): 1 kWh kept back cost 32p over the four days and never saved anything, so off; the setting stays to trial it

function plannerOverrides_() {
  var o = {}, k;
  for (k in CONFIG.planner) o[k] = CONFIG.planner[k];
  o.exportEnabled = prop_('EXPORT_ENABLED', 'false') === 'true';
  o.brownExportOk = dealBrownOk_(localDate_(new Date().getTime()), prop_('BROWN_EXPORT_OK', 'false') === 'true');
  var fit = lossFit_();   // what the real system loses, learned from every finished day (see getSystemLosses)
  // 16 Dec 2026: the day-books loss fit no longer sets the efficiency or size. It charged the inverter's idle draw to cycling (88% each way against a
  // measured 92.4%) and took the nominal 14.4 kWh; the measured values above stand. It is still worked out and shown on the Helm page.
  void fit;
  // 17 Dec 2026 (Billy): the battery as it really behaves, learned from the gauge on recent scored days (gaugeLearned_): its charge and discharge response
  // and the floor it really stops at (12% on the gauge, though Solis AI's setting is 11%). BATTERY_CAL = off keeps the measured 92.4% and 11%.
  try {
    if (String(prop_('BATTERY_CAL', 'on')).toLowerCase() !== 'off') {
      // 18 Dec 2026: from minute readings when there are enough days (Battery.gs): a curve along the gauge, the inverter's conversion both ways and
      // its running draw; otherwise the half-hour gauge fit below
      var bm = battModel_(), bo = battPlannerOver_(bm);
      if (bo) {
        Object.keys(bo).forEach(function (k) { o[k] = bo[k]; });
        o.capKwh = battKwhAtPct_(o, 100); o.reserveFrac = battKwhAtPct_(o, o.floorPct) / o.capKwh; o.batteryModel = bm;
        // the efficiencies the plan uses are measured on the same half-hour house figures it forecasts (each scored day, along the curve); the
        // minute readings' own conversion is kept until 5 such days exist
        var gc = gaugeLearned_(parseJson_(PropertiesService.getScriptProperties().getProperty('GAUGE_DAYS'), {}), new Date().getTime(), o.capKwh, true);
        if (gc && gc.etaD) { o.etaCharge = Math.min(1, gc.etaC); o.etaDischarge = Math.min(1, gc.etaD); o.batteryCal = gc; }
      } else {
        var gl = gaugeLearned_(parseJson_(PropertiesService.getScriptProperties().getProperty('GAUGE_DAYS'), {}), new Date().getTime(), o.capKwh);
        if (gl && gl.etaD) { o.etaCharge = gl.etaC; o.etaDischarge = gl.etaD; o.batteryCal = gl; }
        if (gl && gl.floorPct) { o.reserveFrac = Math.max(o.reserveFrac, gl.floorPct / 100); o.batteryCal = gl; }
      }
    }
  } catch (egl) { /* the measured values stand */ }
  o.robust = {};   // two-stage planning: overnight charge sized across cautious, expected and optimistic solar
  // the engine's likely range for each day, as it stood before that day began (live plan and replays read the same store: no hindsight)
  // 25 Dec 2026: auto (the default) plans on each day's own confidence range once its daily trial has saved money, and stops if it no longer does (Confidence.gs).
  // on = the engine's plain range every day: in a 28-day year sample the fixed cases (40-125%, leaning cautious) beat the engine's range weighted 0.3/0.4/0.3 by about 9p a
  // day, likely because each case's follow-on plan knows its solar exactly and so needs the extra caution.
  try { var rm = String(prop_('PV_RANGE_CASES', 'auto')), rg = rm === 'on' ? pvRangesMap_() : rm === 'off' ? null : confRangesLive_(); if (rg) { o.robust.ranges = rg; o.robust.dateOf = localDate_; if (rm !== 'on') o.robust.lean = CONF_LEAN; } } catch (erg) { /* the fixed cases stand */ }
  // the inverter's own battery current limits (Solis AI changes them; read at every reading) cap the planner's charge and discharge power
  try {
    // 11 Dec 2026: Solis AI turns these down and up all day (0 to 157 A, 1-10 Dec), and whatever it had set when a day was scored capped Helm's replay
    // (4 Dec: about 5 kW instead of 7.5). Helm would set its own currents, so only the highest Solis AI has set counts: the battery's real limit.
    var mx = parseJson_(PropertiesService.getScriptProperties().getProperty('BATT_MAX_A'), null) || {}, ca = Math.max(Number(mx.c) || 0, BATTERY_MAX_A), da = Math.max(Number(mx.d) || 0, BATTERY_MAX_A);
    if (ca > 20 && ca < 400) { o.maxChargeKw = Math.min(o.maxChargeKw, ca * BATTERY_V / 1000); o.batteryChargeA = ca; }
    if (da > 20 && da < 400) { o.maxDischargeKw = Math.min(o.maxDischargeKw, da * BATTERY_V / 1000); o.batteryDischargeA = da; }
  } catch (ecs) { /* the configured rates stand */ }
  // 20 Dec 2026 (Billy): the installer's 60 A limit is the inverter's own (house + battery charging), NOT including the car charger; the whole
  // supply, car included, is on the 80 A main fuse. importMaxKw = the inverter side, supplyMaxKw = everything.
  var ga = Number(prop_('GRID_IMPORT_A', '')); if (ga >= 20 && ga <= 100) { o.importMaxKw = ga * 0.23; o.importMaxA = ga; }
  var fa = Number(prop_('SUPPLY_FUSE_A', '80')); if (fa >= 40 && fa <= 100) { o.supplyMaxKw = fa * 0.23; o.supplyMaxA = fa; }
  // 14 Dec 2026 (Billy): under that limit the battery charges at full power and the car gives way (the zappi's grid limit turns it down); CAR_YIELDS = off restores car first
  o.carYields = String(prop_('CAR_YIELDS', 'on')).toLowerCase() !== 'off';
  // 15 Dec 2026 (Billy): keep this much back when selling before the next cheap window (the plan sells as if the house will use it)
  var sr = Number(prop_('SELL_RESERVE_KWH', String(SELL_RESERVE_DEFAULT_KWH))); if (sr >= 0 && sr <= 5) o.sellReserveKwh = sr;
  return o;
}

/** The rates Octopus currently lists for Dad's own agreement (saved by the tariff scan), if fresh. Read once a minute at most. */
var LIVE_TARIFF_CACHE_ = null;
function liveTariff_() {
  var now = new Date().getTime();
  if (LIVE_TARIFF_CACHE_ && now - LIVE_TARIFF_CACHE_.at < 60000) return LIVE_TARIFF_CACHE_.v;
  var v = null; try { v = parseJson_(prop_('TARIFF_LIVE', ''), null); } catch (e) { v = null; }
  if (v && (!(Number(v.at) > 0) || now - Number(v.at) > 4 * 86400e3 || isNaN(Number(v.day)) || isNaN(Number(v.night)))) v = null;   // stale or unusable: use the typed rates
  LIVE_TARIFF_CACHE_ = { at: now, v: v };
  return v;
}

/** Octopus's prices for Dad's tariff, oldest first: [{from: 'yyyy-MM-dd', night, day, standing, nightFrom, nightTo, name}] (written by tariffHistKeep_). */
var TARIFF_HIST_CACHE_ = null;
function tariffHist_() {
  var now = new Date().getTime();
  if (TARIFF_HIST_CACHE_ && now - TARIFF_HIST_CACHE_.at < 60000) return TARIFF_HIST_CACHE_.v;
  var v = []; try { v = parseJson_(prop_('TARIFF_HIST', ''), []) || []; } catch (e) { v = []; }
  v = v.filter(function (h) { return h && /^\d{4}-\d{2}-\d{2}$/.test(h.from) && !isNaN(Number(h.night)) && !isNaN(Number(h.day)); }).sort(function (a, b) { return a.from < b.from ? -1 : 1; });
  TARIFF_HIST_CACHE_ = { at: now, v: v };
  return v;
}
/** The entry in force on a day, or null before the first one. */
function tariffHistAt_(dateStr) { var o = null; tariffHist_().forEach(function (h) { if (h.from <= dateStr) o = h; }); return o; }

/** The typed tariff in force on a day (yyyy-MM-dd): exactly what is written in Config. Used to compare the typed rates against Octopus. */
function tariffRaw_(dateStr) {
  var t = CONFIG.tariffs[0]; CONFIG.tariffs.forEach(function (x) { if (x.from <= dateStr) t = x; }); return t;
}
/** THE tariff for a day. The typed one, except that today and later take what Octopus lists for the agreement (the same figures the Tariffs tab shows). Past days keep the rates in force then. Every page, plan and score asks here. */
function tariffAt_(dateStr) {
  var t = tariffRaw_(dateStr), sw = dealImport_(dateStr); if (sw) return sw;   // a deal Dad has switched to since (Deals.gs)
  // 23 Dec 2026: Octopus's own prices, kept with the date each one started (tariffHist_), so a finished day keeps the price it was really bought at
  // after Octopus changes its rates, and tomorrow's plan uses a change already announced.
  var hx = tariffHistAt_(dateStr);
  if (hx && hx.code && dateStr >= Utilities.formatDate(new Date(), CONFIG.tz, 'yyyy-MM-dd')) { var lvc = liveTariff_(); if (lvc && lvc.code && lvc.code !== hx.code) hx = null; }   // Dad has moved to another tariff
  if (hx && hx.from >= t.from) {
    var ho = {}; Object.keys(t).forEach(function (k) { ho[k] = t[k]; });
    ho.night = Number(hx.night); ho.day = Number(hx.day); if (hx.name) ho.name = hx.name;
    if (hx.nightFrom !== null && hx.nightFrom !== undefined && hx.nightTo !== null && hx.nightTo !== undefined) { ho.nightFrom = Number(hx.nightFrom); ho.nightTo = Number(hx.nightTo); }
    return ho;
  }
  if (t !== CONFIG.tariffs[CONFIG.tariffs.length - 1] || dateStr < Utilities.formatDate(new Date(), CONFIG.tz, 'yyyy-MM-dd')) return t;
  var live = liveTariff_(); if (!live) return t;
  if (Math.abs(Number(live.night) - Number(live.day)) < 0.01 && Math.abs((t.night !== null && t.night !== undefined ? t.night : t.day) - t.day) > 0.01) return t;   // a single listed rate for a two-rate tariff is not trusted
  var o = {}; Object.keys(t).forEach(function (k) { o[k] = t[k]; });
  o.night = Number(live.night); o.day = Number(live.day); if (live.name) o.name = live.name;
  if (live.nightFrom !== null && live.nightFrom !== undefined) { o.nightFrom = Number(live.nightFrom); if (live.nightTo !== null && live.nightTo !== undefined) o.nightTo = Number(live.nightTo); }
  return o;
}
/** The tariff in force today. */
function currentTariff_() { return tariffAt_(Utilities.formatDate(new Date(), CONFIG.tz, 'yyyy-MM-dd')); }
/** The standing charge (p/day) in force on a day: typed, with today's and later taken from Octopus when it lists one. */
function standingAt_(dateStr) {
  var ds = dealStanding_(dateStr); if (ds !== null) return ds;
  var hx = tariffHistAt_(dateStr);
  if (hx && hx.standing !== null && hx.standing !== undefined && !isNaN(Number(hx.standing))) return Number(hx.standing);
  var st = null; (CONFIG.standing || []).forEach(function (x) { if (x.from <= dateStr) st = x; });
  var live = dateStr >= Utilities.formatDate(new Date(), CONFIG.tz, 'yyyy-MM-dd') ? liveTariff_() : null;
  if (live && live.standing !== null && live.standing !== undefined && !isNaN(Number(live.standing))) return Number(live.standing);
  return st ? st.p : 0;
}

/** Import price (p/kWh) for the slot starting at a Date. */
/** Is there one price all day? Then nothing that day was bought "at the cheap rate" (31 Dec 2026: EDF's variable tariff). */
function flatDay_(dateStr) { var t = tariffAt_(dateStr); return t.night === null || t.night === undefined || Math.abs(Number(t.day) - Number(t.night)) < 0.05; }
function importRate_(d) {
  var t = tariffAt_(Utilities.formatDate(d, CONFIG.tz, 'yyyy-MM-dd')), h = hourOf_(d);
  if (t.p48) return t.p48[Math.floor(h * 2 + 1e-6) % 48];   // any number of rates
  var night = t.nightFrom > t.nightTo ? (h >= t.nightFrom || h < t.nightTo) : (h >= t.nightFrom && h < t.nightTo);
  return night ? t.night : t.day;
}
function hourOf_(d) {
  return Number(Utilities.formatDate(d, CONFIG.tz, 'H')) + Number(Utilities.formatDate(d, CONFIG.tz, 'm')) / 60;
}
function dowOf_(d) { return Number(Utilities.formatDate(d, CONFIG.tz, 'u')) % 7; } // 0 = Sunday
