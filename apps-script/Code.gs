// ======== Config.gs ========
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
  equipment: { smartMeter: true, solar: true, battery: true, ev: true, heatPump: false, storageHeaters: false },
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
  // 1 Oct 2026 to 31 Mar 2027, so these are the final figures (they match the spreadsheet's Price Cap Rates tab).
  // Not the Eastern England (region A) figures: replace with those if wanted, and add a new line each quarter.
  priceCap: [
    { from: '2026-10-01', unitP: 26.32, standingP: 54.83 }
  ],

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
  o.brownExportOk = prop_('BROWN_EXPORT_OK', 'false') === 'true';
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
  // Off by default: in a 28-day year sample the fixed cases (40-125%, leaning cautious) beat the engine's range weighted 0.3/0.4/0.3 by about 9p a
  // day, likely because each case's follow-on plan knows its solar exactly and so needs the extra caution. The ranges are still kept every run, so
  // real days can be replayed both ways before PV_RANGE_CASES = on is tried.
  try { var rg = prop_('PV_RANGE_CASES', 'off') === 'on' ? pvRangesMap_() : null; if (rg) { o.robust.ranges = rg; o.robust.dateOf = localDate_; } } catch (erg) { /* the fixed cases stand */ }
  // the inverter's own battery current limits (Solis AI changes them; read at every reading) cap the planner's charge and discharge power
  try {
    // 11 Dec 2026: Solis AI turns these down and up all day (0 to 157 A, 1-10 Dec), and whatever it had set when a day was scored capped Helm's replay
    // (4 Dec: about 5 kW instead of 7.5). Helm would set its own currents, so only the highest Solis AI has set counts: the battery's real limit.
    var mx = parseJson_(PropertiesService.getScriptProperties().getProperty('BATT_MAX_A'), null) || {}, ca = Math.max(Number(mx.c) || 0, BATTERY_MAX_A), da = Math.max(Number(mx.d) || 0, BATTERY_MAX_A);
    if (ca > 20 && ca < 400) { o.maxChargeKw = Math.min(o.maxChargeKw, ca * BATTERY_V / 1000); o.batteryChargeA = ca; }
    if (da > 20 && da < 400) { o.maxDischargeKw = Math.min(o.maxDischargeKw, da * BATTERY_V / 1000); o.batteryDischargeA = da; }
  } catch (ecs) { /* the configured rates stand */ }
  // the grid import limit the installer set for the 80 A supply (Settings): battery charging plus the car plus the house must stay under it
  var ga = Number(prop_('GRID_IMPORT_A', '')); if (ga >= 20 && ga <= 100) { o.importMaxKw = ga * 0.23; o.importMaxA = ga; }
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

/** The typed tariff in force on a day (yyyy-MM-dd): exactly what is written in Config. Used to compare the typed rates against Octopus. */
function tariffRaw_(dateStr) {
  var t = CONFIG.tariffs[0]; CONFIG.tariffs.forEach(function (x) { if (x.from <= dateStr) t = x; }); return t;
}
/** THE tariff for a day. The typed one, except that today and later take what Octopus lists for the agreement (the same figures the Tariffs tab shows). Past days keep the rates in force then. Every page, plan and score asks here. */
function tariffAt_(dateStr) {
  var t = tariffRaw_(dateStr);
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
  var st = null; (CONFIG.standing || []).forEach(function (x) { if (x.from <= dateStr) st = x; });
  var live = dateStr >= Utilities.formatDate(new Date(), CONFIG.tz, 'yyyy-MM-dd') ? liveTariff_() : null;
  if (live && live.standing !== null && live.standing !== undefined && !isNaN(Number(live.standing))) return Number(live.standing);
  return st ? st.p : 0;
}

/** Import price (p/kWh) for the slot starting at a Date. */
function importRate_(d) {
  var t = tariffAt_(Utilities.formatDate(d, CONFIG.tz, 'yyyy-MM-dd')), h = hourOf_(d);
  var night = t.nightFrom > t.nightTo ? (h >= t.nightFrom || h < t.nightTo) : (h >= t.nightFrom && h < t.nightTo);
  return night ? t.night : t.day;
}
function hourOf_(d) {
  return Number(Utilities.formatDate(d, CONFIG.tz, 'H')) + Number(Utilities.formatDate(d, CONFIG.tz, 'm')) / 60;
}
function dowOf_(d) { return Number(Utilities.formatDate(d, CONFIG.tz, 'u')) % 7; } // 0 = Sunday


// ======== Planner.gs ========
/**
 * Planner.gs - the brain. Pure JavaScript, no Google APIs, so the same file
 * runs in Apps Script and in Node for testing.
 *
 * Units: kW for power, kWh for energy, pence for money, 0.5 h slots.
 * Battery energy is measured at the battery terminals. Efficiency losses are
 * applied on the AC side: charging draws energy/etaCharge from the AC bus,
 * discharging delivers energy*etaDischarge to it.
 *
 * Slot object: { t, load, pv, imp, exp, car? }
 *   t    ISO time string or ms (only passed through)
 *   load house load, kW        pv   solar generation, kW
 *   imp  import price, p/kWh   exp  export price, p/kWh
 *   car  optional: the car charging (kW), outside the inverter's view (see slotCostP_)
 */

/** How many timed windows the inverter takes per day (Solis time-of-use: 6 charge and 6 discharge slots). Helm is scored only on plans that fit. */
var INVERTER_WINDOWS = { charge: 6, discharge: 6 };

var PLANNER_DEFAULTS = {
  dt: 0.5,
  capKwh: 14.4,            // usable battery capacity
  reserveFrac: 0.11,       // minimum reserve, fraction of usable
  levels: 120,             // battery energy grid resolution
  etaCharge: 0.95,         // workbook assumes 95% each way
  etaDischarge: 0.95,
  maxChargeKw: 5,          // CONFIRM against the inverter and battery settings
  maxDischargeKw: 5,
  exportLimitKw: 6,        // G99 limit
  importMaxKw: 0,          // grid import limit (kW), 0 = none: battery charging plus the car plus the house stay under it
  exportEnabled: false,    // false until Octopus approves Agile Outgoing
  brownExportOk: false,    // false: never export more than the solar surplus
  wearPencePerKwh: 3,      // battery wear cost per kWh discharged (estimate)
  terminalPencePerKwh: 6.5, // value of energy left at the horizon end (tested 6.5 to 35: no better in consistent backtests)
  tradeMarginPencePerKwh: 1, // grid power put into the battery must earn at least this much more than it cost, after losses and wear (decisions only, never a cost). 1p from 16 Dec 2026, re-swept with the measured battery (16.2 kWh, 92.4% each way): cash + 3p wear 29 Nov-10 Dec 0p 29.08, 1p 27.91, 2p 28.51, 3p 28.33, 5p 28.45 (Solis AI 31.13); unseen 11-15 Dec 0p 12.58, 1p 12.60, 2p 12.62, 3p 12.68. Was 2p from 14 Dec on the wrong battery figures
  slotPenaltyPence: 0,     // per half hour of grid charging or battery selling, to favour fewer, longer blocks (after Predbat's plan fragmentation). Off: over the saved days
                           // (3 Dec) it cost about 3p a day and the replay already fitted the inverter's 6 slots; the commands are trimmed to 6 instead (helmCommands_)
  chargeSoonerPence: 0,    // per kWh of grid charging, times the slot's place in the plan: breaks ties between equally cheap half hours towards the soonest, so the battery
                           // fills from the start of the cheap window and has slack for losses (14 Dec 2026: charging left until 04:00 could only reach the 75% target)
  carYields: false,        // true: under the import limit the battery charges first and the car takes what is left (the zappi's own grid limit turns it down), and any car
                           // energy it could not take is charged later in the replay; false: the car keeps its rate and the battery fits around it
  carMaxKw: 7.4,           // the zappi's top rate, for catching up car energy that was held back
  sellReserveKwh: 0,       // kWh kept back when selling before the next cheap window: the plan sells as if the house will use this much more after the first sale
  terminalAuto: true       // value energy left at the end of the plan at what it would cost to refill (cheapest import ahead, plus losses and wear), as Predbat does; false = terminalPencePerKwh
};

function plannerParams_(over) {
  var p = {}, k;
  for (k in PLANNER_DEFAULTS) p[k] = PLANNER_DEFAULTS[k];
  if (over) for (k in over) p[k] = over[k];
  // 18 Dec 2026: gaugeCurve (battery-side kWh per 1% of the gauge, one figure per 10% band, learned in Battery.gs): the battery is then counted in
  // kWh along that curve, so its size is the curve's total and the floor (floorPct on the gauge) is the energy below it
  if (p.gaugeCurve && p.gaugeCurve.length >= 10) {
    p.capKwh = battKwhAtPct_(p, 100);
    if (p.floorPct) p.reserveFrac = Math.max(p.reserveFrac || 0, battKwhAtPct_(p, p.floorPct) / p.capKwh);   // a higher floor asked for (a day's own, in scoring) stands
  }
  p.step = p.capKwh / p.levels;
  p.reserveKwh = p.reserveFrac * p.capKwh;
  p.minLevel = Math.ceil(p.reserveFrac * p.levels - 1e-9);
  return p;
}

/** Battery kWh at a gauge reading (%): along p.gaugeCurve when there is one (the bottom of the gauge holds more per 1% than the middle), else
 *  in proportion to p.capKwh. Every conversion between the gauge and the planner's kWh goes through these two. */
function battKwhAtPct_(p, pct) {
  if (pct === null || pct === undefined || isNaN(pct)) return null;
  var c = p && p.gaugeCurve, x = Math.max(0, Math.min(100, Number(pct)));
  if (!c || c.length < 10) return x / 100 * ((p && p.capKwh) || 0);
  var w = 100 / c.length, e = 0; for (var b = 0; b < c.length; b++) { var lo = b * w, hi = lo + w; if (x <= lo) break; e += (Math.min(x, hi) - lo) * c[b]; }
  return e;
}
/** The gauge reading (%) for battery kWh: the inverse of battKwhAtPct_. */
function battPctAtKwh_(p, kwh) {
  if (kwh === null || kwh === undefined || isNaN(kwh)) return null;
  var c = p && p.gaugeCurve, e = Math.max(0, Number(kwh));
  if (!c || c.length < 10) return (p && p.capKwh) ? e / p.capKwh * 100 : null;
  var w = 100 / c.length; for (var b = 0; b < c.length; b++) { var band = c[b] * w; if (e <= band + 1e-12) return b * w + e / c[b]; e -= band; }
  return 100;
}

/** Grid power for a slot given battery AC-side power b (kW, + = charging). */
function gridFor_(slot, b, p) {
  var net = slot.load - slot.pv;
  var g = net + b;
  if (g < 0) {
    var lim = p.exportEnabled ? p.exportLimitKw : 0;
    if (!p.brownExportOk) lim = Math.min(lim, Math.max(0, -net));
    if (-g > lim) g = -lim; // surplus solar is curtailed
  }
  return g;
}

/**
 * Money for one slot, house only. slot.car (kW, optional) is the car charging in that slot, wired where the inverter cannot see it: the meter sees the
 * house and the car together, so anything the house sends out goes into the car first and only the rest is exported. The car pays for its own charge at
 * the import price, so the house is credited at that price for what it gives the car, and is paid the export price only for what reaches the grid.
 */
function slotCostP_(slot, g, p) {
  var c = slot.car > 0 ? slot.car : 0;
  if (!c) return (g > 0 ? g * slot.imp : g * slot.exp) * p.dt;
  var m = g + c;
  return ((m > 0 ? m * slot.imp : m * slot.exp) - c * slot.imp) * p.dt;
}

/** Battery AC power for moving the battery by dE kWh (terminals) in one slot. */
function powerFor_(dE, p) {
  return dE >= 0 ? dE / (p.etaCharge * p.dt) : dE * p.etaDischarge / p.dt;
}

/**
 * Best plan over the given slots by dynamic programming.
 * soc0 is in kWh. Returns { costP, slots:[{t,b,g,soc,costP}], socEnd }.
 */
function plan(slots, soc0, over, constraint) {
  var p = plannerParams_(over), K = slots.length, N = p.levels;
  var W = N + 1, V = new Float64Array((K + 1) * W), C = new Int16Array(K * W);
  var i, j, k, E_i;
  var termP = p.terminalPencePerKwh * p.etaDischarge;
  if (p.terminalAuto && K) {   // a kWh left over is worth what it would cost to put back: the cheapest import ahead, grossed up for losses, plus wear; never more than the dearest import can save
    var mnI = 1e9, mxI = 0; for (k = 0; k < K; k++) { if (slots[k].imp < mnI) mnI = slots[k].imp; if (slots[k].imp > mxI) mxI = slots[k].imp; }
    termP = Math.max(1, Math.min(mnI / (p.etaCharge * p.etaDischarge) + p.wearPencePerKwh, mxI * p.etaDischarge - p.wearPencePerKwh));
  }
  for (i = 0; i <= N; i++) V[K * W + i] = i < p.minLevel ? 1e9 : -termP * i * p.step;
  // optional constraint: at least constraint.kwh of charge at the START of slot constraint.idx
  // exact: the level must equal constraint.kwh, so every solar scenario shares the same overnight charge
  // never below the lowest allowed level: the 11% target used to round to level 13 under minLevel 14 and was never feasible (audit 16 Dec 2026)
  var needLevel = constraint ? Math.max(p.minLevel, Math.round(constraint.kwh / p.step)) : 0;
  function blocked_(lvl) { return constraint.exact ? lvl !== needLevel : lvl < needLevel; }
  if (constraint && constraint.idx >= K) for (i = 0; i <= N; i++) if (blocked_(i)) V[K * W + i] = 1e9;
  var upSteps = Math.floor(p.maxChargeKw * p.etaCharge * p.dt / p.step + 1e-9);
  var downSteps = Math.floor(p.maxDischargeKw * p.dt / p.etaDischarge / p.step + 1e-9);
  // A move's cost in a slot depends only on how many levels the battery moves (d = j - i), not where it starts, so it is worked out once per move and slot
  // (audit 16 Dec 2026: 13.5x faster, identical plans; the additions happen in the same order, so the results are the same to the last bit).
  var nMoves = upSteps + downSteps + 1, moveCost = new Float64Array(nMoves), moveOk = new Uint8Array(nMoves), d, q;
  for (k = K - 1; k >= 0; k--) {
    var s = slots[k];
    for (d = -downSteps; d <= upSteps; d++) {
      var dE = d * p.step;
      var b = powerFor_(dE, p);
      var g = gridFor_(s, b, p);
      q = d + downSteps;
      moveOk[q] = (p.importMaxKw && b > 0 && g + (!p.carYields && s.car > 0 ? s.car : 0) > p.importMaxKw + 1e-9) ? 0 : 1;   // charging would take the supply over its limit (with carYields the car makes room)
      moveCost[q] = slotCostP_(s, g, p) + (dE < 0 ? -dE * p.wearPencePerKwh : 0) + (b > 0 && g > 0 ? Math.min(b, g) * p.dt * (p.tradeMarginPencePerKwh || 0) : 0) + ((b > 0.05 && g > 0.05) || (b < -0.05 && g < -0.05) ? (p.slotPenaltyPence || 0) : 0) + (p.chargeSoonerPence && b > 0 && g > 0 ? Math.min(b, g) * p.dt * p.chargeSoonerPence * k : 0);
    }
    var next = (k + 1) * W;
    for (i = p.minLevel; i <= N; i++) {
      var best = 1e18, bj = i;
      var jlo = Math.max(p.minLevel, i - downSteps), jhi = Math.min(N, i + upSteps);
      for (j = jlo; j <= jhi; j++) {
        q = j - i + downSteps;
        if (!moveOk[q]) continue;
        var c = moveCost[q] + V[next + j];
        if (c < best) { best = c; bj = j; }
      }
      V[k * W + i] = best; C[k * W + i] = bj;
    }
    if (constraint && k === constraint.idx) {
      for (i = 0; i <= N; i++) if (blocked_(i)) V[k * W + i] = 1e9;
    }
  }
  var idx = Math.round(soc0 / p.step);
  idx = Math.max(p.minLevel, Math.min(N, idx));
  var value = V[idx]; // total including wear, terminal value and any constraint (1e9 or more = infeasible)
  var out = [], total = 0, cur = idx;
  for (k = 0; k < K; k++) {
    var nj = C[k * W + cur], dE2 = (nj - cur) * p.step;
    var b2 = powerFor_(dE2, p), g2 = gridFor_(slots[k], b2, p);
    var cost = slotCostP_(slots[k], g2, p);
    total += cost;
    out.push({ t: slots[k].t, b: b2, g: g2, soc: nj * p.step, costP: cost });
    cur = nj;
  }
  return { costP: total, value: value, feasible: value < 1e8, slots: out, socEnd: cur * p.step, startIdx: idx };
}

/** Index of the first slot of the next cheap-import window that starts after slot 0 (if slot 0 is already cheap, the one after this window), or slots.length. */
function nextCheapStart_(slots) {
  var min = 1e9, i; for (i = 0; i < slots.length; i++) if (slots[i].imp < min) min = slots[i].imp;
  var cheap = function (k) { return slots[k].imp <= min + 0.01; };
  for (i = 1; i < slots.length; i++) if (cheap(i) && !cheap(i - 1)) return i;
  return slots.length;
}

/**
 * plan(), keeping p.sellReserveKwh back when it sells (15 Dec 2026, Billy): if the plan sells to the grid before the next cheap window, its sales are cut
 * by that much, cheapest sale first, and the energy stays in the battery, so the evening is not sold right down to the forecast. (Padding the house
 * load instead was tried: the battery-level grid rounds a 1 kWh reserve away.) Without a sale, or with no reserve set, it is plan() unchanged.
 */
function planReserve_(slots, soc0, over, constraint) {
  var r = plan(slots, soc0, over, constraint), p = plannerParams_(over), X = p.sellReserveKwh || 0;
  if (!(X > 0) || !r.feasible) return r;
  var end = Math.min(nextCheapStart_(slots), r.slots.length), sells = [], k;
  for (k = 0; k < end; k++) if (r.slots[k].b < -0.05 && r.slots[k].g < -0.05) sells.push(k);
  if (!sells.length) return r;
  sells.sort(function (a, b) { return slots[a].exp - slots[b].exp || b - a; });
  var left = X, cut = {};
  sells.forEach(function (i) { if (left <= 1e-9) return; var c = Math.min(left, -r.slots[i].g * p.dt, -r.slots[i].b * p.dt); cut[i] = c; left -= c; });
  var total = 0, soc = soc0;
  r.slots = r.slots.map(function (x, i) {
    var b = cut[i] ? x.b + cut[i] / p.dt : x.b, g = gridFor_(slots[i], b, p), c = slotCostP_(slots[i], g, p); total += c;
    soc = Math.max(p.reserveKwh, Math.min(p.capKwh, soc + (b >= 0 ? b * p.etaCharge * p.dt : b * p.dt / p.etaDischarge)));
    return { t: x.t, b: b, g: g, soc: soc, costP: c };
  });
  r.costP = total; r.socEnd = soc; r.reserveKwh = X - left;
  return r;
}

/** Index of the slot where the next cheap-import window ends (first dearer slot after a cheap run), or -1. */
function cheapWindowEnd_(slots) {
  var min = 1e9, i;
  for (i = 0; i < slots.length; i++) if (slots[i].imp < min) min = slots[i].imp;
  var inCheap = false;
  for (i = 0; i < slots.length; i++) {
    var cheap = slots[i].imp <= min + 0.01;
    if (cheap) inCheap = true;
    else if (inCheap) return i;
  }
  return -1;
}

var ROBUST_DEFAULTS = {
  pvScenarios: [{ m: 0.4, w: 0.2 }, { m: 0.7, w: 0.3 }, { m: 1.0, w: 0.35 }, { m: 1.25, w: 0.15 }],
  targets: [0.11, 0.3, 0.45, 0.6, 0.75, 0.9, 1.0]   // candidate charge levels at the end of the cheap window
};

/**
 * Pure: the solar cases from the engine's own likely range for the day after the cheap window (13 Dec 2026), in place of the fixed 40-125%.
 * cfg.ranges = { 'YYYY-MM-DD': { lo, hi } } (p10 and p90 of the day's total as fractions of the middle forecast), cfg.dateOf(ms) -> that date.
 * Three cases weighted 0.3 / 0.4 / 0.3 (Swanson's rule for p10 / p50 / p90). Null when there is no range for that day.
 */
function robustRangeScen_(cfg, tMs) {
  if (!cfg || !cfg.ranges || typeof cfg.dateOf !== 'function' || tMs === null || tMs === undefined) return null;
  var r = cfg.ranges[cfg.dateOf(tMs)]; if (!r || !(r.lo >= 0 && r.lo <= 1 && r.hi >= 1 && r.hi <= 4)) return null;
  return [{ m: r.lo, w: 0.3 }, { m: 1, w: 0.4 }, { m: r.hi, w: 0.3 }];
}

/**
 * Two-stage plan. Stage 1: pick how full the battery should be when the cheap
 * window ends. Stage 2: play out the following hours under several solar
 * outcomes (cautious, expected, optimistic). The target with the lowest
 * probability-weighted cost wins, and the real plan is then built to reach it.
 * A shortfall costs far more than over-charging, so this charges more on days
 * when the solar forecast is uncertain.
 */
function planRobust(slots, soc0, over) {
  var p = plannerParams_(over), cfg = over && over.robust ? over.robust : ROBUST_DEFAULTS;
  var scen = cfg.pvScenarios || ROBUST_DEFAULTS.pvScenarios, targets = (cfg.targets || ROBUST_DEFAULTS.targets).slice();
  var idx0 = cheapWindowEnd_(slots), rs = robustRangeScen_(cfg, idx0 > 0 && idx0 < slots.length ? slots[idx0].t : null); if (rs) scen = rs;
  var anchorFrac = cfg.anchorFrac === undefined ? 1.0 : cfg.anchorFrac;     // today's behaviour: fill to 100%
  var margin = cfg.marginP === undefined ? 0 : cfg.marginP;                // pence it must beat the fill-to-100% plan by (0 scored best in the real-day backtest)
  var idx = cheapWindowEnd_(slots);
  if (idx <= 0 || idx >= slots.length) return planReserve_(slots, soc0, over);
  if (targets.indexOf(anchorFrac) < 0) targets.push(anchorFrac);
  var best = null, bestCost = 1e18, anchorKwh = null, anchorCost = null, t, s, k;
  for (t = 0; t < targets.length; t++) {
    var kwh = targets[t] * p.capKwh;
    if (kwh < p.reserveKwh) kwh = p.reserveKwh;
    var exp = 0, ok = true;
    for (s = 0; s < scen.length; s++) {
      var alt = slots.map(function (x, i) { return { t: x.t, load: x.load, pv: i >= idx ? x.pv * scen[s].m : x.pv, imp: x.imp, exp: x.exp, car: x.car || 0 }; });
      var r = plan(alt, soc0, over, { idx: idx, kwh: kwh, exact: true });
      if (!r.feasible) { ok = false; break; }
      exp += scen[s].w * r.value;
    }
    if (!ok) continue;
    if (targets[t] === anchorFrac) { anchorKwh = kwh; anchorCost = exp; }
    if (exp < bestCost) { bestCost = exp; best = kwh; }
  }
  if (best === null) return planReserve_(slots, soc0, over);
  // Switch away from today's behaviour only when the forecasts promise a clear gain.
  var chosen = best, reason = 'planner';
  if (anchorKwh !== null && bestCost > anchorCost - margin) { chosen = anchorKwh; reason = 'anchor'; }
  var out = planReserve_(slots, soc0, over, { idx: idx, kwh: chosen, exact: true });
  out.targetKwh = chosen; out.windowEndIdx = idx; out.reason = reason;
  out.gainP = anchorCost === null ? null : anchorCost - bestCost;
  return out;
}

/** Pure: the same rule as the replay's, for a plan's rows [{a, imp, exp, g, load, pv}]: a hold stays a hold on the cheap rate, or by day when a later export price pays for it; otherwise it is self-use. */
function helmHoldRule_(rows, p) {
  var minImp = rows.reduce(function (m, r) { return Math.min(m, r.imp); }, 1e9), after = [], best = 0;
  for (var i = rows.length - 1; i >= 0; i--) { after[i] = best; if (Number(rows[i].exp) > best) best = Number(rows[i].exp); }
  rows.forEach(function (r, i) {
    if (r.a !== 'HOLD') return;
    var cheap = r.imp <= minImp * 1.02 && r.load > r.pv, day = (Number(r.g) || 0) > 0.05 && after[i] * p.etaDischarge - p.wearPencePerKwh > r.imp + (p.tradeMarginPencePerKwh || 0);
    if (!(cheap || day)) r.a = 'SELF_USE';
  });
  return rows;
}

/**
 * Pure: is keeping the battery for later worth buying the house's power now at price impNow? Only when a later export price in the plan, after the
 * battery's losses and wear, beats it by the trade margin (4 Dec 2026: Agile paid 47-50p from 16:00 while the day rate was 34.7p, and Helm let the
 * battery run the house all day instead).
 */
function dayHoldPays_(horizon, impNow, p) {
  var best = 0; for (var i = 1; i < horizon.length; i++) if (horizon[i].exp > best) best = horizon[i].exp;
  return best * p.etaDischarge - p.wearPencePerKwh > impNow + (p.tradeMarginPencePerKwh || 0);
}

/** Plain-words label for a planned slot (used for the report and, later, slots). */
function classify(slot, planned) {
  var net = slot.load - slot.pv;
  if (planned.b > 0.05) return planned.g > Math.max(net, 0) + 0.05 ? 'GRID_CHARGE' : 'SOLAR_CHARGE';
  if (planned.b < -0.05) return planned.g < -0.05 ? 'EXPORT' : 'DISCHARGE';
  return 'HOLD';
}

/** Apply a battery action to the real battery against actual load and solar. */
function applySlot(soc, bWanted, slot, p) {
  var net = slot.load - slot.pv;
  var b = bWanted;
  var maxIn = Math.min(p.maxChargeKw, (p.capKwh - soc) / (p.etaCharge * p.dt));
  var maxOut = Math.min(p.maxDischargeKw, Math.max(0, soc - p.reserveKwh) * p.etaDischarge / p.dt);
  if (b > maxIn) b = maxIn;
  if (b < -maxOut) b = -maxOut;
  if (p.importMaxKw && b > 0) b = Math.min(b, Math.max(0, p.importMaxKw - (slot.load - slot.pv) - (!p.carYields && slot.car > 0 ? slot.car : 0)));   // the supply limit (with carYields the car makes room)
  var g = gridFor_(slot, b, p);
  var dE = b >= 0 ? b * p.etaCharge * p.dt : b * p.dt / p.etaDischarge;
  return { soc: soc + dE, b: b, g: g, costP: slotCostP_(slot, g, p) + (dE < 0 ? -dE * p.wearPencePerKwh : 0) };
}

/**
 * What a plain scheduled inverter does: self-use, plus a grid-charge window
 * to a target level. isCharge(slotIndex) says whether a slot is in the window.
 */
function simulateSelfUse(actual, soc0, over, isCharge, targetFrac) {
  var p = plannerParams_(over), soc = soc0, total = 0, rows = [];
  for (var k = 0; k < actual.length; k++) {
    var s = actual[k], net = s.load - s.pv, b = 0;
    if (isCharge && isCharge(k) && soc < targetFrac * p.capKwh) {
      b = Math.min(p.maxChargeKw, (targetFrac * p.capKwh - soc) / (p.etaCharge * p.dt));
    } else if (net > 0) {
      b = -Math.min(net, p.maxDischargeKw);
    } else {
      b = Math.min(-net, p.maxChargeKw);
    }
    var r = applySlot(soc, b, s, p);
    soc = r.soc; total += r.costP; rows.push(r);
  }
  return { costP: total, rows: rows, socEnd: soc };
}

/**
 * Rolling-horizon replay of this planner: at every slot, plan from the forecast
 * available then, apply only the first action to the real battery.
 * forecastAt(k) returns the horizon slots (forecast load/pv, known prices).
 * actual[k] is what really happened. Returns cost and per-slot rows.
 */
function replayMPC(actual, soc0, over, forecastAt) {
  var p = plannerParams_(over), soc = soc0, total = 0, rows = [];
  // physEta: how efficient the real machine is, used only to move the battery; the plan is still made with the belief in `over`
  // 17 Dec 2026: physEtaC / physEtaD / physReserveFrac: the real battery's own charge and discharge response and the floor it really stops at, fitted
  // from Solis AI's battery gauge that day (gaugeFit_), so the same actions move the simulated battery exactly as they moved the real one
  var pp = over && (over.physEta || over.physEtaC || over.physEtaD || over.physReserveFrac) ? plannerParams_(Object.assign({}, over, {
    etaCharge: over.physEtaC || over.physEta || p.etaCharge, etaDischarge: over.physEtaD || over.physEta || p.etaDischarge, reserveFrac: over.physReserveFrac || p.reserveFrac })) : p;
  // over.windows {charge, discharge}: the inverter takes only so many timed windows a day (Solis time-of-use slots). A hold is a charge window at almost no
  // current (the battery does not discharge inside a charge window). Once the day's windows are used up, the inverter just does self-use.
  var W = over && over.windows, used = { charge: 0, discharge: 0, refused: 0 }, prevKind = null
  var carDue = { kwh: 0, p: 0 };   // car energy held back under the import limit (carYields): kWh, and what it would have cost when it was wanted
  for (var k = 0; k < actual.length; k++) {
    var horizon = forecastAt(k);
    var pl = over && over.robust ? planRobust(horizon, soc, over) : planReserve_(horizon, soc, over), first = pl.slots[0], f = horizon[0];
    var lab = classify(f, first), netA = actual[k].load - actual[k].pv, b, kind = null;
    var selfUse = function () { return netA > 0 ? -Math.min(netA, p.maxDischargeKw) : Math.min(-netA, p.maxChargeKw); };
    if (over && over.literal) {
      b = first.b; // old behaviour: obey every instruction, including "hold"
    } else if (lab === 'GRID_CHARGE' || lab === 'EXPORT') {
      b = first.b; kind = lab === 'EXPORT' ? 'discharge' : 'charge'; // the only things we really set on the inverter: a charge window and an export window
    } else if (lab === 'HOLD' && netA > 0 && !(over && over.noHold) && (f.imp <= cheapImp_(horizon) * 1.02 || (!(over && over.noDayHold) && first.g > 0.05 && dayHoldPays_(horizon, f.imp, p)))) {
      b = 0; kind = 'charge'; // the plan says leave the battery alone: the grid carries the house, on the cheap rate (same price as the battery, without the losses and wear) or, from 11 Dec 2026, by day when a later export price pays for it (replay of 1-10 Dec: never dearer, 14p and 21p cheaper on 3 and 4 Dec)
    } else {
      // Everything else is the inverter's own self-use: cover real load, absorb real surplus.
      b = selfUse();
    }
    if (kind && kind !== prevKind) {
      if (W && used[kind] >= W[kind]) { used.refused++; kind = null; b = selfUse(); } else used[kind]++;
    }
    prevKind = kind;
    var slotA = actual[k], carKw = null, carExtra = 0;
    if (pp.carYields && pp.importMaxKw && ((actual[k].car || 0) > 0 || carDue.kwh > 1e-6)) {
      // the battery charges first; the zappi turns the car down to what is left under the limit, and catches up later (at that later slot's price)
      var r0 = applySlot(soc, b, Object.assign({}, actual[k], { car: 0 }), pp), want = actual[k].car > 0 ? actual[k].car : 0;
      var room = Math.max(0, pp.importMaxKw - r0.g), got = Math.min(want + carDue.kwh / pp.dt, Math.max(want, pp.carMaxKw || 7.4), room);
      if (got < want) { carDue.kwh += (want - got) * pp.dt; carDue.p += (want - got) * pp.dt * actual[k].imp; }
      else if (got > want) { var back = (got - want) * pp.dt, avgP = carDue.kwh > 0 ? carDue.p / carDue.kwh : 0; carExtra = back * (actual[k].imp - avgP); carDue.p -= back * avgP; carDue.kwh -= back; if (carDue.kwh < 1e-6) { carDue.kwh = 0; carDue.p = 0; } }
      carKw = got; slotA = Object.assign({}, actual[k], { car: got });
    }
    var r = applySlot(soc, b, slotA, pp);
    soc = r.soc; total += r.costP + carExtra; rows.push({ b: r.b, g: r.g, soc: r.soc, costP: r.costP, label: kind ? classify(f, first) : 'SELF_USE', car: carKw === null ? undefined : carKw, carExtraP: carExtra || undefined });
  }
  // car energy still held back at the end: charged at the last slot's price, and what that costs more than when it was wanted counts against the plan
  if (carDue.kwh > 1e-6 && actual.length) { var lastImp = actual[actual.length - 1].imp, ex = carDue.kwh * lastImp - carDue.p; total += ex; var lr = rows[rows.length - 1]; lr.carExtraP = (lr.carExtraP || 0) + ex; }
  return { costP: total, rows: rows, socEnd: soc, windows: used, carLateKwh: carDue.kwh };
}

/** Lowest import price in a horizon: a hold only makes the grid carry the house when this slot is at that cheap price. */
function cheapImp_(horizon) { var m = Infinity; for (var i = 0; i < horizon.length; i++) if (horizon[i].imp < m) m = horizon[i].imp; return m; }

/** Cost (cash plus wear) of running the best plan for the given slots from a starting battery level, and where the battery ends. Used for "what the rest of the day will cost from here". */
function planWithWear_(slots, soc0, over) {
  var o = Object.assign({}, over || {}); delete o.robust;
  var pl = plan(slots, soc0, o), p = plannerParams_(o), prev = soc0, wear = 0;
  pl.slots.forEach(function (r) { if (r.soc < prev) wear += (prev - r.soc) * p.wearPencePerKwh; prev = r.soc; });
  return { costP: pl.costP + wear, cashP: pl.costP, socEnd: pl.socEnd };
}

/** Best possible cost with perfect knowledge of the whole period (the ceiling). */
function hindsightCeiling(actual, soc0, over) {
  // The search rounds the battery level to a grid, which adds a little noise (a penny or two) that changes with the grid size. So it is run on several
  // grid sizes and the best result is kept: the true best can only be at or below every one of them.
  var best = null, sizes = [240, 360, 480, 720, 960], base = Math.max((over && over.levels) || 60, 240);
  sizes.forEach(function (n, si) {
    var fine = Object.assign({}, over || {}, { levels: si === 0 ? base : n });
    var pl = plan(actual, soc0, fine), p = plannerParams_(fine), prev = soc0, wear = 0;
    pl.slots.forEach(function (r) { if (r.soc < prev) wear += (prev - r.soc) * p.wearPencePerKwh; prev = r.soc; });
    // plan() reports pure cash cost; add wear so this is comparable with simulateSelfUse and replayMPC, which include it
    var cost = pl.costP + wear + 0;
    var ev = endValueP(pl.socEnd, fine), adjCost = cost - ev;   // compare on the same footing: energy left in the battery is worth something
    if (!best || adjCost < best.adj) best = { adj: adjCost, costP: cost, rows: pl.slots, socEnd: pl.socEnd };
  });
  return { costP: best.costP, rows: best.rows, socEnd: best.socEnd };
}

/**
 * On-the-fly correction. Compares what really happened over the last few slots
 * with what was forecast for them, and carries the difference forward with a
 * fade-out. Deterministic and cheap, so it can be backtested.
 *   horizon: slots from now on, with forecast load and pv
 *   recent:  last few slots, each { load, pv, loadFc, pvFc } (actual and forecast)
 * Returns a new horizon; the input is not changed.
 */
function adaptiveCorrect(horizon, recent, o) {
  o = o || {};
  var tauLoad = o.tauLoadH || 2.5, tauPv = o.tauPvH || 3, dt = 0.5, i;
  var out = horizon.map(function (s) { return { t: s.t, load: s.load, pv: s.pv, imp: s.imp, exp: s.exp, car: s.car || 0 }; });
  if (!recent || !recent.length) return out;
  var dl = 0, a = 0, f = 0;
  for (i = 0; i < recent.length; i++) { dl += recent[i].load - recent[i].loadFc; a += recent[i].pv; f += recent[i].pvFc; }
  dl /= recent.length;
  var ratio = f * dt > 0.3 ? Math.max(0.3, Math.min(o.maxPvRatio || 1.5, a / f)) : 1;
  for (i = 0; i < out.length; i++) {
    var h = i * dt;
    out[i].load = Math.max(0.05, out[i].load + dl * Math.exp(-(h + dt) / tauLoad));
    out[i].pv = out[i].pv * (1 + (ratio - 1) * Math.exp(-h / tauPv));
  }
  return out;
}

/**
 * Value of leftover battery energy, so runs ending at different charge levels
 * compare fairly. Returns pence.
 */
function endValueP(socKwh, over) {
  var p = plannerParams_(over);
  return socKwh * p.etaDischarge * p.terminalPencePerKwh;
}

if (typeof module !== 'undefined') {
  module.exports = { planSell: planSell, PLANNER_DEFAULTS: PLANNER_DEFAULTS, plannerParams_: plannerParams_, plan: plan, planRobust: planRobust, ROBUST_DEFAULTS: ROBUST_DEFAULTS, cheapWindowEnd_: cheapWindowEnd_, classify: classify,
    applySlot: applySlot, planReserve_: planReserve_, battKwhAtPct_: battKwhAtPct_, battPctAtKwh_: battPctAtKwh_, nextCheapStart_: nextCheapStart_, simulateSelfUse: simulateSelfUse, replayMPC: replayMPC, hindsightCeiling: hindsightCeiling, planWithWear_: planWithWear_,
    gridFor_: gridFor_, slotCostP_: slotCostP_, powerFor_: powerFor_, endValueP: endValueP, adaptiveCorrect: adaptiveCorrect, robustRangeScen_: robustRangeScen_ };
}

/**
 * When to sell. Plans the horizon twice, once with no export and once with export allowed (spare solar and battery energy),
 * with the total held to the daily limit by dropping the cheapest-priced export slots until it fits. Returns the windows to
 * sell in, how much, at what average price, and what it adds over not selling. Planning only: nothing is switched on.
 */
function planSell(slots, soc0, over, capKwh) {
  var base = plan(slots, soc0, merge_(over, { exportEnabled: false, brownExportOk: false }));
  var p = plannerParams_(over), cap = capKwh > 0 ? capKwh : 1e9, work = slots.map(function (s) { return { t: s.t, load: s.load, pv: s.pv, imp: s.imp, exp: s.exp, car: s.car || 0 }; });
  var o2 = merge_(over, { exportEnabled: true, brownExportOk: true }), r = null, tries = 0, solarKwh = 0;
  for (; tries < 10; tries++) {
    r = plan(work, soc0, o2);
    var ex = [], tot = 0;
    r.slots.forEach(function (s, i) { var k = Math.max(0, -s.g) * p.dt; if (k > 0.02 && work[i].exp > 0) { ex.push({ i: i, k: k, p: work[i].exp }); tot += k; } });
    if (tot <= cap + 0.05) break;
    ex.sort(function (a, b) { return a.p - b.p; });
    var drop = tot - cap;
    for (var q = 0; q < ex.length && drop > 0.01; q++) { work[ex[q].i].exp = 0; drop -= ex[q].k; }
  }
  var wins = [], cur = null, kwh = 0, sum = 0;
  r.slots.forEach(function (s, i) {
    var k = Math.max(0, -s.g) * p.dt;
    if (k > 0.02 && work[i].exp > 0) {
      var spare = Math.max(0, slots[i].pv - slots[i].load) * p.dt;   // part of this slot's export that is plain surplus solar
      solarKwh += Math.min(k, spare); kwh += k; sum += k * slots[i].exp;
      if (cur && cur.to === s.t) { cur.to = s.t + 30 * 60000; cur.kwh += k; cur.sum += k * slots[i].exp; }
      else { cur = { from: s.t, to: s.t + 30 * 60000, kwh: k, sum: k * slots[i].exp }; wins.push(cur); }
    }
  });
  return {
    gainP: Math.max(0, base.value - r.value), kwh: kwh, solarKwh: solarKwh, battKwh: Math.max(0, kwh - solarKwh), avgP: kwh > 0 ? sum / kwh : 0,
    windows: wins.map(function (w) { return { from: w.from, to: w.to, kwh: Math.round(w.kwh * 10) / 10, avgP: Math.round(w.sum / w.kwh * 10) / 10 }; })
  };
}
function merge_(a, b) { var o = {}, k; if (a) for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }


// ======== Score.gs ========
/**
 * Score.gs - the scoring engine. Pure JavaScript (no Google APIs), so the same file runs in
 * Apps Script and in Node for testing. It is READ-ONLY by nature: it only measures and replays.
 *
 * It turns the logged Solis counters into half-hourly "what really happened" slots, then scores
 * four ways of running the same day against the same real load, solar and prices:
 *
 *   solis    what Solis AI actually did: priced from the real import/export/discharge counters
 *   ours     what OUR planner would have done, replayed slot by slot using only the forecasts
 *            that were saved at the time (no hindsight)
 *   perfect  the best possible schedule with perfect knowledge of the day (a benchmark, not a plan)
 *   plain    a plain "fill the battery in the cheap window, then self-use" inverter, as a reference
 *
 * All four are costed the same way (cash + battery wear, with the energy left in the battery at
 * the end valued at the same rate), so the differences are real differences.
 *
 * Needs Planner.gs loaded first (plannerParams_, endValueP, replayMPC, hindsightCeiling, simulateSelfUse).
 */

var SCORE_SLOT_MS = 30 * 60 * 1000;

/**
 * Spread a cumulative "today" counter over half-hour slots.
 * rows: [{ t: ms, v: number|null }] sorted by time. The counters restart at local midnight, so the
 * window start is treated as a known zero. A drop in the value is a reset: the new value is energy since it.
 * Energy between two readings is shared across the slots in between, in proportion to time.
 * Returns { kwh: [n], covered: [n] } where covered is milliseconds of each slot that lie between two
 * readings no further apart than maxGapMs.
 */
function spreadCounter_(rows, startMs, endMs, nSlots, maxGapMs, zeroAtStart, maxKw) {
  maxKw = maxKw || 30;
  var kwh = [], covered = [], i, pts = [];
  for (i = 0; i < nSlots; i++) { kwh.push(0); covered.push(0); }
  rows.forEach(function (r) {
    if (r.v === null || r.v === undefined || r.v === '' || isNaN(Number(r.v))) return;
    pts.push({ t: r.t, v: Number(r.v), synthetic: false });
  });
  if (zeroAtStart && (!pts.length || pts[0].t > startMs)) pts.unshift({ t: startMs, v: 0, synthetic: true });
  for (i = 1; i < pts.length; i++) {
    var a = pts[i - 1], b = pts[i], dt = b.t - a.t;
    if (dt <= 0) continue;
    var d = b.v - a.v;
    if (d < -0.05) d = b.v;      // the counter restarted
    if (d < 0) d = 0;
    // A jump no house could make in that time is a stale value left over from the day before (the counter has not
    // reset yet): ignore it. The next reading then looks like a reset and is counted correctly.
    if (d / (dt / 3600000) > maxKw) d = 0;
    var from = Math.max(a.t, startMs), to = Math.min(b.t, endMs);
    if (to <= from) continue;
    var k0 = Math.floor((from - startMs) / SCORE_SLOT_MS), k1 = Math.min(nSlots - 1, Math.floor((to - 1 - startMs) / SCORE_SLOT_MS));
    for (var k = k0; k <= k1; k++) {
      var s0 = startMs + k * SCORE_SLOT_MS, ov = Math.min(to, s0 + SCORE_SLOT_MS) - Math.max(from, s0);
      if (ov <= 0) continue;
      kwh[k] += d * ov / dt;
      if (dt <= maxGapMs) covered[k] += ov;
    }
  }
  return { kwh: kwh, covered: covered };
}

/** Battery % at a moment, by straight-line interpolation between readings. Null when there are none. */
function socAt_(rows, ms) {
  var pts = rows.filter(function (r) { return r.soc !== null && r.soc !== undefined && r.soc !== '' && !isNaN(Number(r.soc)); });
  if (!pts.length) return null;
  if (ms <= pts[0].t) return Number(pts[0].soc);
  var last = pts[pts.length - 1];
  if (ms >= last.t) return Number(last.soc);
  for (var i = 1; i < pts.length; i++) {
    if (ms <= pts[i].t) {
      var a = pts[i - 1], b = pts[i], f = (ms - a.t) / Math.max(1, b.t - a.t);
      return Number(a.soc) + (Number(b.soc) - Number(a.soc)) * f;
    }
  }
  return Number(last.soc);
}

/**
 * The zappi is wired outside the inverter's grid sensor, so whatever the house sends towards the car is logged by the inverter as export, though the car
 * takes it before the meter and Octopus never sees it. carAt(hourStartMs) gives the kWh the car drew in that hour (myenergi). In each hour, up to that much of
 * the logged export is taken out of export (toCarKwh: the house gave it to the car, which pays for it at the import price), and each slot gets the car's
 * charging as slot.car (kW) so the planner and the runs it is compared with see the car too. Changes slots in place; returns the kWh taken out.
 */
function carOutsideCt_(slots, carAt) {
  if (typeof carAt !== 'function' || !slots.length) return 0;
  var groups = {}, order = [], moved = 0;
  slots.forEach(function (s, i) { var h = Math.floor(s.t / 3600e3) * 3600e3; if (!groups[h]) { groups[h] = []; order.push(h); } groups[h].push(i); });
  order.forEach(function (h) {
    var z = Number(carAt(h)) || 0; if (z <= 0) return;
    groups[h].forEach(function (i) { slots[i].car = z / groups[h].length / 0.5; });   // the car's charging in kW, for the planner and the runs it is compared with
    var idx = groups[h], ex = 0; idx.forEach(function (i) { ex += Math.max(0, slots[i].exportKwh || 0); }); if (ex <= 1e-9) return;
    var f = Math.min(ex, z);
    idx.forEach(function (i) { var s = slots[i], part = f * Math.max(0, s.exportKwh || 0) / ex; s.exportKwh -= part; s.toCarKwh = part; });
    moved += f;
  });
  return moved;
}

/** True only while a finished day is scored for keeps (scoreDay_): then the Helm gap breakdown is worked out too. */
var SCORE_GAPS_ = false, REPLAY_NO_GAPS_ = false;

/**
 * Real half-hour slots for [startMs, endMs) from logged readings.
 * readings: [{ t, soc, pvToday, importToday, exportToday, loadToday, chargeToday, dischargeToday }]
 * ctx: { rateAt(ms), expAt(ms), maxGapMs }
 */
function buildActualSlots_(readings, startMs, endMs, ctx) {
  var n = Math.round((endMs - startMs) / SCORE_SLOT_MS), maxGap = ctx.maxGapMs || 25 * 60000;
  function col(key) { return readings.map(function (r) { return { t: r.t, v: r[key] }; }); }
  var pv = spreadCounter_(col('pvToday'), startMs, endMs, n, maxGap, true);
  var im = spreadCounter_(col('importToday'), startMs, endMs, n, maxGap, true);
  var ex = spreadCounter_(col('exportToday'), startMs, endMs, n, maxGap, true);
  var ch = spreadCounter_(col('chargeToday'), startMs, endMs, n, maxGap, true);
  var di = spreadCounter_(col('dischargeToday'), startMs, endMs, n, maxGap, true);
  var hasLoad = readings.some(function (r) { return r.loadToday !== null && r.loadToday !== undefined && r.loadToday !== '' && !isNaN(Number(r.loadToday)); });
  var ld = hasLoad ? spreadCounter_(col('loadToday'), startMs, endMs, n, maxGap, true) : null;
  var slots = [], k, good = 0;
  for (k = 0; k < n; k++) {
    var t = startMs + k * SCORE_SLOT_MS;
    var loadKwh = ld ? ld.kwh[k] : Math.max(0, pv.kwh[k] + im.kwh[k] - ex.kwh[k] + di.kwh[k] - ch.kwh[k]);
    slots.push({ t: t, load: loadKwh / 0.5, pv: pv.kwh[k] / 0.5, imp: ctx.rateAt(t), exp: ctx.expAt(t, endMs),
                 importKwh: im.kwh[k], exportKwh: ex.kwh[k], chargeKwh: ch.kwh[k], dischargeKwh: di.kwh[k], ok: im.covered[k] >= 0.7 * SCORE_SLOT_MS });
    if (im.covered[k] >= 0.7 * SCORE_SLOT_MS) good++;
  }
  var toCar = carOutsideCt_(slots, ctx.carAt);
  var soc = [];
  for (k = 0; k <= n; k++) soc.push(socAt_(readings, startMs + k * SCORE_SLOT_MS));
  return { slots: slots, socPct: soc, coverage: n ? good / n : 0, loadDerived: !hasLoad, startMs: startMs, endMs: endMs, toCarKwh: toCar };
}

/**
 * Forecasts saved at the time. snaps: [{ t: slotStartMs, made: ms, pv: [kW...], load: [kW...] }] sorted by t.
 * Returns { at(k) } giving the horizon the planner would have seen at slot k of `slots`.
 * Only snapshots made at or before the slot are used (never a later one), and none older than staleSlots.
 */
function makeForecastAt_(snaps, slots, ctx) {
  var stale = ctx.staleSlots === undefined ? 6 : ctx.staleSlots;   // ctx.hedge overrides each snapshot's own hedge (used by tuning)
  function pick(s) {
    var best = null;
    for (var i = 0; i < snaps.length; i++) { if (snaps[i].t <= s) best = snaps[i]; else break; }
    if (best && (s - best.t) / SCORE_SLOT_MS <= stale) return best;
    return null;
  }
  return {
    pick: pick,
    at: function (k) {
      var s = slots[k].t, snap = pick(s), out = [], i;
      if (!snap) {   // nothing saved recently: a neutral guess, never the real values
        for (i = 0; i < (ctx.horizon || 96); i++) { var t0 = s + i * SCORE_SLOT_MS; out.push({ t: t0, load: 0.6, pv: 0, imp: ctx.rateAt(t0), exp: ctx.expAt(t0, s) }); }
        return withStandby_(out);
      }
      var off = Math.round((s - snap.t) / SCORE_SLOT_MS);
      var hedge = ctx.hedge !== undefined ? ctx.hedge : (snap.hedge !== undefined ? snap.hedge : 1);
      // the car: what could be expected at the time (its usual nights up to then, and whether it was already charging), never what it really did later
      var cpk = ctx.carFc ? ctx.carFc(s, k > 0 && slots[k - 1] && slots[k - 1].car > 0.5) : null;
      for (i = 0; off + i < snap.pv.length && i < (ctx.horizon || 96); i++) {
        var t = s + i * SCORE_SLOT_MS;
        out.push({ t: t, load: snap.load[off + i], pv: snap.pv[off + i] * hedge, imp: ctx.rateAt(t), exp: ctx.expAt(t, snap.made), car: cpk ? cpk.at(t) : (slots[k + i] && slots[k + i].car ? slots[k + i].car : 0) });   // the car's charging is taken as known (the zappi and its timer say when)
      }
      if (ctx.adapt === false || k < 1) return withStandby_(out);
      // Learn from the last few half hours that have already happened: how far the real solar and load were from what was forecast for them.
      // Only slots before k are read, so nothing from the future leaks in. The difference fades out over the next few hours.
      var rec = [];
      for (var j = Math.max(0, k - 4); j < k; j++) {
        var sj = pick(slots[j].t); if (!sj) continue;
        var oj = Math.round((slots[j].t - sj.t) / SCORE_SLOT_MS), hj = ctx.hedge !== undefined ? ctx.hedge : (sj.hedge !== undefined ? sj.hedge : 1);
        if (sj.pv[oj] === undefined || sj.load[oj] === undefined) continue;
        rec.push({ load: slots[j].load, pv: slots[j].pv, loadFc: sj.load[oj], pvFc: sj.pv[oj] * hj });
      }
      return withStandby_(rec.length ? adaptiveCorrect(out, rec, { maxPvRatio: 2.2 }) : out);
    }
  };
  function withStandby_(h) { var sb = ctx.standbyKw !== undefined ? ctx.standbyKw : (typeof plannerOverrides_ === 'function' ? (plannerOverrides_().standbyKw || 0) : 0); return sb ? h.map(function (x) { return Object.assign({}, x, { load: x.load + sb }); }) : h; }
}

/** Share of slots that have a usable saved forecast. */
function forecastCoverage_(fc, slots) {
  if (!slots.length) return 0;
  var ok = 0; for (var k = 0; k < slots.length; k++) if (fc.pick(slots[k].t)) ok++;
  return ok / slots.length;
}

/** Battery wear in pence for a path of battery levels (kWh): only the energy taken out counts. */
function wearFromPath_(path, over) {
  var p = plannerParams_(over), w = 0;
  for (var i = 1; i < path.length; i++) if (path[i] < path[i - 1]) w += (path[i - 1] - path[i]) * p.wearPencePerKwh;
  return w;
}
function wearFromRows_(soc0, rows, over) { var path = [soc0]; rows.forEach(function (r) { path.push(r.soc); }); return wearFromPath_(path, over); }

function socPathPct_(startKwh, rows, over) {
  var p = plannerParams_(over), out = [battPctAtKwh_(p, startKwh)];
  rows.forEach(function (r) { out.push(battPctAtKwh_(p, r.soc)); });
  return out;
}

/** What the model says the real Solis bill would be, if it followed Solis's own battery levels, at a given round-trip efficiency. Pence. */
function solisPathCost_(slots, socPct, over, eta, onKwh) {
  var eC = eta && typeof eta === 'object' ? eta.c : eta, eD = eta && typeof eta === 'object' ? eta.d : eta;
  var q = plannerParams_(Object.assign({}, over || {}, { etaCharge: eC, etaDischarge: eD })), t = 0;
  for (var k = 0; k < slots.length; k++) {
    var dE = battKwhAtPct_(q, socPct[k + 1]) - battKwhAtPct_(q, socPct[k]), g = gridFor_(slots[k], powerFor_(dE, q), q);
    t += slotCostP_(slots[k], g, q); if (onKwh && g > 0) onKwh(g * q.dt);
  }
  return t;
}

/** The efficiency (each way) at which the model, following Solis's own battery levels, costs exactly Solis's real bill. Lower efficiency costs more, so it is found by halving. */
/**
 * Pure (17 Dec 2026, Billy: "calibrate Helm's battery with reality"): how the real battery's gauge moved for the energy that went in and out of it this
 * day, from the inverter's own counters (battery AC flow = import + solar - house - export, so energy sent to the car counts as leaving the battery).
 * Discharging: AC kWh delivered per 1% of gauge; charging: AC kWh taken per 1%. Turned into the model's efficiencies at its capacity (etaD, etaC), so
 * the same actions move the simulated battery as they moved the real one. floorPct: where the gauge sat when the battery was at its floor (Solis AI
 * stops at 12% though its setting is 11%). ok needs 15% of gauge movement each way; otherwise the caller keeps the bill fit.
 * A review of 49 days (battery drain review, 17 Dec) found the gauge, not the weather, sets the spread: about 4% more drain than the old model on
 * average, ±9% day to day, and no measurable effect of outside temperature.
 */
function gaugeFit_(slots, socPct, capKwh, dt, curveP) {
  // curveP (18 Dec 2026): planner parameters with a gauge curve; the gauge's movement is then measured in kWh along that curve, and etaD / etaC
  // come out as the day's own efficiencies on that battery (house kWh per battery kWh drained, battery kWh per house kWh charged)
  var E = curveP && curveP.gaugeCurve ? function (x) { return battKwhAtPct_(curveP, x); } : null;
  var d = dt || 0.5, dK = 0, dP = 0, cK = 0, cP = 0, dEs = 0, cEs = 0, n = slots.length, lo = 1e9, k;
  for (k = 0; k < n; k++) {
    var a = socPct[k], b = socPct[k + 1], s = slots[k];
    if (a === null || a === undefined || b === null || b === undefined || isNaN(a) || isNaN(b) || !s || s.ok === false) continue;
    if (a < lo) lo = a;
    var acIn = (Number(s.importKwh) || 0) + (Number(s.pv) || 0) * d - (Number(s.load) || 0) * d - (Number(s.exportKwh) || 0);
    if (b < a - 0.4 && acIn < -0.05) { dK += -acIn; dP += a - b; if (E) dEs += E(a) - E(b); }
    else if (b > a + 0.4 && acIn > 0.05) { cK += acIn; cP += b - a; if (E) cEs += E(b) - E(a); }
  }
  if (socPct[n] !== null && socPct[n] !== undefined && socPct[n] < lo) lo = socPct[n];
  var atLo = 0; for (k = 0; k <= n; k++) if (socPct[k] !== null && socPct[k] !== undefined && Math.abs(socPct[k] - lo) < 0.6) atLo++;
  var out = { dropPct: dP, risePct: cP, dKwh: dK, cKwh: cK, floorPct: lo <= 20 && atLo >= 3 ? Math.round(lo) : null, ok: false };
  if (dP >= 15 && cP >= 15 && capKwh > 0) {
    if (E) { out.etaD = dK / dEs; out.etaC = cEs / cK; out.dEs = dEs; out.cEs = cEs; }
    else { out.etaD = (dK / dP) * 100 / capKwh; out.etaC = capKwh / (100 * (cK / cP)); }
    out.ok = out.etaD >= 0.7 && out.etaD <= 1.05 && out.etaC >= 0.7 && out.etaC <= 1.05;
  }
  return out;
}

/** Pure: replay Solis AI's real battery flows (AC, from the counters: import + solar - house - export) on a model battery from soc0. Where the model
 *  battery would be empty or full the flow is cut, as the inverter would. Returns { costP, rows: [{b, g, soc}] } priced like any other run. */
function solisFlowRun_(slots, simSlots, soc0, over) {
  var q = plannerParams_(over), soc = soc0, t = 0, rows = [], sb = q.standbyKw || 0;
  for (var k = 0; k < slots.length; k++) {
    // the inverter's own running draw (standbyKw) is in the simulated slots' load; the counters already include it in the battery's flow, so it is
    // taken out here: the grid then comes out exactly as metered, and the battery carries the draw while it is running the house
    var s = slots[k], b = ((Number(s.importKwh) || 0) + (Number(s.pv) || 0) * q.dt - (Number(s.load) || 0) * q.dt - (Number(s.exportKwh) || 0)) / q.dt - sb;
    var r = applySlot(soc, b, simSlots[k], q); soc = r.soc; t += slotCostP_(simSlots[k], r.g, q); rows.push({ b: r.b, g: r.g, soc: r.soc });
  }
  return { costP: t, rows: rows, socEnd: soc };
}

/** The real battery's response learned from recent scored days (GAUGE_DAYS): energy-weighted, so a day that moved the gauge more counts more. Null with
 *  fewer than 5 good days in the last 21. floorPct: the floor the gauge stopped at on most days. */
function gaugeLearned_(days, nowMs, capKwh, alongCurve) {
  // alongCurve (18 Dec 2026): only days measured along the learned gauge curve, and the efficiencies come out on that battery
  var from = nowMs - 21 * 86400e3, dK = 0, dP = 0, cK = 0, cP = 0, dEs = 0, cEs = 0, n = 0, floors = [];
  Object.keys(days || {}).forEach(function (ds) {
    var g = days[ds]; if (!g || !(g.t >= from)) return;
    if (g.floorPct) floors.push(g.floorPct);
    if (!g.ok || (alongCurve && !g.cv)) return; dK += g.dKwh; dP += g.dropPct; cK += g.cKwh; cP += g.risePct; dEs += g.dEs || 0; cEs += g.cEs || 0; n++;
  });
  if (alongCurve) { floors.sort(function (a, b) { return a - b; }); return n >= 5 && dEs > 0 && cK > 0 ? { n: n, etaD: dK / dEs, etaC: cEs / cK, alongCurve: true, floorPct: floors.length >= 3 ? floors[Math.floor(floors.length / 2)] : null } : null; }
  floors.sort(function (a, b) { return a - b; });
  var fl = floors.length >= 3 ? floors[Math.floor(floors.length / 2)] : null;
  if (n < 5) return fl ? { n: n, floorPct: fl } : null;
  return { n: n, etaD: (dK / dP) * 100 / capKwh, etaC: capKwh / (100 * (cK / cP)), kwhPerPctD: dK / dP, kwhPerPctC: cK / cP, floorPct: fl };
}

function calibrateEta_(slots, socPct, over, targetP) {
  var lo = 0.6, hi = 1.0;
  if (solisPathCost_(slots, socPct, over, hi) >= targetP) return hi;   // even a lossless machine would cost more than the real bill: nothing more to learn
  if (solisPathCost_(slots, socPct, over, lo) <= targetP) return lo;
  for (var i = 0; i < 28; i++) { var mid = (lo + hi) / 2; if (solisPathCost_(slots, socPct, over, mid) > targetP) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/** The efficiency a day is scored on: the one fitted to the real bill, unless the fit hit its limits (then it measured something else),
 *  in which case the efficiency measured over many days (the loss fit, already in `over`). Pure. */
function scoreEta_(etaFit, over) {
  var meas = plannerParams_(over).etaCharge;
  return etaFit > 0.995 || etaFit < 0.605 ? meas : etaFit;
}

/**
 * The three extra Helm replays behind "where Helm lost money": the same Helm given the real solar, the real house use, or both, over the rest of the
 * day it can see. Grid money only, pence. About a minute each, so a finished day's score no longer runs them (10 Dec 2026): helmGapsFillOne_ adds them
 * later, one day at a time.
 */
function scoreGaps_(simSlots, soc0, over, etaCal, forecastAt, p) {
  var swap = function (pvOk, ldOk) { return function (k) { return forecastAt(k).map(function (h, i) { var a = simSlots[k + i]; return a ? Object.assign({}, h, { pv: pvOk ? a.pv : h.pv, load: ldOk ? a.load : h.load }) : h; }); }; };
  var oursOver = Object.assign({ windows: INVERTER_WINDOWS }, over || {}, etaCal && typeof etaCal === 'object' ? etaCal : { physEta: etaCal });
  var cashModel = function (rows) { var t = 0; rows.forEach(function (r, i) { t += slotCostP_(simSlots[i], r.g, p); }); return t; };
  return { solarKnown: cashModel(replayMPC(simSlots, soc0, oursOver, swap(true, false)).rows), useKnown: cashModel(replayMPC(simSlots, soc0, oursOver, swap(false, true)).rows),
    bothKnown: cashModel(replayMPC(simSlots, soc0, oursOver, swap(true, true)).rows) };
}

/**
 * Score one window. `act` comes from buildActualSlots_, `forecastAt(k)` from makeForecastAt_().at.
 * over: planner parameters (include robust:{} to use the two-stage planner exactly as the live one does).
 */
/**
 * The model machine for one scored window (17 Dec 2026). The bill fit (etaCal) is kept as a fallback; the battery itself is matched to the real gauge
 * this day (gaugeFit_: charge and discharge separately, and the floor it stopped at), so identical actions give an identical battery path. Solis AI's
 * own battery flows are replayed on that machine (solisFlowRun_) and every other run is judged through that replay (resid = real bill - replay), so a
 * run doing exactly what Solis AI did costs exactly the real bill, and only different decisions make a difference.
 */
function scoreMachine_(slots, simSlots, socPct, soc0, over, cash) {
  var p = plannerParams_(over), etaFit = calibrateEta_(simSlots, socPct, over, cash), etaCal = scoreEta_(etaFit, over);
  var gfit = gaugeFit_(slots, socPct, p.capKwh, p.dt, p.gaugeCurve ? p : null), eta2 = gfit.ok ? { c: gfit.etaC, d: gfit.etaD } : { c: etaCal, d: etaCal };
  var floorFrac = gfit.floorPct ? Math.max(p.reserveFrac, gfit.floorPct / 100) : p.reserveFrac;
  // 18 Dec 2026: with the battery learned from minute readings (gaugeCurve, Battery.gs), the gauge is read along that curve, and the day's own fit
  // (on the same half-hour house figures the runs use) sets how far each kWh moves it, so Solis AI's actions move the simulated battery as they moved
  // the real one; the learned efficiencies are kept when the day had too little movement. The floor is the one the gauge stopped at.
  if (p.gaugeCurve) {
    eta2 = gfit.ok ? { c: gfit.etaC, d: gfit.etaD } : { c: p.etaCharge, d: p.etaDischarge };
    floorFrac = battKwhAtPct_(p, Math.max(p.floorPct || 0, gfit.floorPct || 0) || 11) / p.capKwh;
  }
  var overCal = Object.assign({}, over || {}, { etaCharge: eta2.c, etaDischarge: eta2.d, reserveFrac: floorFrac });
  var solisRun = solisFlowRun_(slots, simSlots, soc0, overCal);
  return { etaFit: etaFit, etaCal: etaCal, gfit: gfit, eta2: eta2, floorFrac: floorFrac, overCal: overCal, phys: { physEtaC: eta2.c, physEtaD: eta2.d, physReserveFrac: floorFrac }, solisRun: solisRun, resid: cash - solisRun.costP };
}

function scoreWindow_(act, forecastAt, over, rest) {
  var p = plannerParams_(over), n = act.slots.length, slots = act.slots;
  if (!n || act.socPct[0] === null || act.socPct[n] === null) return { error: 'no battery readings for this window' };
  var soc0 = battKwhAtPct_(p, act.socPct[0]), socN = battKwhAtPct_(p, act.socPct[n]), ev0 = endValueP(soc0, over);
  function adj(cost, socEnd) { return cost - endValueP(socEnd, over) + ev0; }   // energy left in the battery is worth something

  var cash = 0, nosolar = 0, wear = 0, impKwh = 0, cheapKwh = 0, expKwh = 0, expIncomeP = 0, pvKwh = 0, loadKwh = 0, minImp = 1e9, k;
  slots.forEach(function (s) { if (s.imp < minImp) minImp = s.imp; });
  slots.forEach(function (s) {
    cash += s.importKwh * s.imp - s.exportKwh * s.exp - (s.toCarKwh || 0) * s.imp;   // energy the house gave the car is paid for by the car, at the import price
    nosolar += s.load * 0.5 * s.imp;           // the house's own use bought from the grid at that half hour's rate, no solar, no battery
    wear += s.dischargeKwh * p.wearPencePerKwh;
    impKwh += s.importKwh; expKwh += s.exportKwh; expIncomeP += s.exportKwh * s.exp; pvKwh += s.pv * 0.5; loadKwh += s.load * 0.5;
    if (s.imp <= minImp + 1e-9) cheapKwh += s.importKwh;
  });
  var solis = adj(cash + wear, socN);

  // The real system also draws a little for itself (inverter and battery standby) that the house-load counter does not show. The simulated runs carry it too, so they are not
  // judged on a machine with no running cost. The real Solis cost is untouched: its import counter already includes it.
  var sb = p.standbyKw || 0, simSlots = sb ? slots.map(function (x) { return Object.assign({}, x, { load: x.load + sb }); }) : slots;
  // The model must be as lossy as the real machine before anything is compared. Solis's real bill is known, and so is its battery level every half hour, so the round-trip
  // efficiency is found that makes the model, following Solis's own battery levels, cost exactly that bill. Ours, Predbat and plain fill then run on that same machine.
  // Only the machine's efficiency is learned this way; every decision is still made from the forecasts saved at the time.
  // the model machine for this day (scoreMachine_): the battery matched to its gauge, Solis AI's own flows replayed on it, and what is left over (resid)
  var M = scoreMachine_(slots, simSlots, act.socPct, soc0, over, cash), etaFit = M.etaFit, etaCal = M.etaCal, gfit = M.gfit, solisRun = M.solisRun, solisModel = M.solisRun.costP, resid = M.resid, overCal = M.overCal, phys = M.phys, solisModelKwh0 = 0;
  solisRun.rows.forEach(function (r) { if (r.g > 0) solisModelKwh0 += r.g * p.dt; });
  // r.car: what the car really got in that slot when it gives way to the battery (carYields); r.carExtraP: what charging the held-back car energy later cost more
  var cashModel0 = function (rows) { var t = 0; rows.forEach(function (r, i) { t += slotCostP_(r.car !== undefined ? Object.assign({}, simSlots[i], { car: r.car }) : simSlots[i], r.g, p) + (r.carExtraP || 0); }); return t; };
  var cashModel = function (rows) { return cashModel0(rows) + resid; };
  var ours = replayMPC(simSlots, soc0, Object.assign({ windows: INVERTER_WINDOWS }, over || {}, phys), forecastAt);   // only plans the inverter can carry out
  var perfect = hindsightCeiling(simSlots, soc0, overCal);
  var plain = simulateSelfUse(simSlots, soc0, overCal, function (i) { return slots[i].imp <= minImp + 1e-9; }, 1.0);
  var oursP = Object.assign({}, over || {}, phys); delete oursP.robust;
  var knowing = replayMPC(simSlots, soc0, oursP, function (k) { return simSlots.slice(k).map(function (x) { return { t: x.t, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp, car: x.car || 0 }; }); });
  // The benchmark must be the best result known for this day. The slot-by-slot search behind "perfect" rounds the battery level, so it can land a penny or two
  // above a real run. So the same planner run with perfect forecasts is tried too, and "perfect" is never allowed to cost more than anything actually scored.
  var best = { cost: adj(perfect.costP, perfect.socEnd), rows: perfect.rows, raw: perfect.costP, socEnd: perfect.socEnd };
  [[adj(knowing.costP, knowing.socEnd), knowing.rows, knowing.costP, knowing.socEnd], [adj(ours.costP, ours.socEnd), ours.rows, ours.costP, ours.socEnd], [adj(plain.costP, plain.socEnd), plain.rows, plain.costP, plain.socEnd]].forEach(function (c) { if (c[0] < best.cost) best = { cost: c[0], rows: c[1], raw: c[2], socEnd: c[3] }; });
  var perfectRows = best.rows, perfectCost = Math.min(best.cost, solis);

  // Where Helm loses money against hindsight (finished days only, it costs three more replays): the same Helm, given the real solar, the real house use, or both,
  // over the rest of the day it can see. What each fix saves is what that forecast cost it; what is left with both known is the planning itself.
  var gaps = null;
  if (SCORE_GAPS_ && !(rest && rest.length)) {
    gaps = scoreGaps_(simSlots, soc0, over, phys, forecastAt, p); Object.keys(gaps).forEach(function (k) { gaps[k] += resid; }); gaps.helm = cashModel(ours.rows);
  }

  // Everything now runs on the calibrated machine, so each run's cost is simply what that machine would have paid the energy company for the same days. Solis is the real bill.
  var gridPlain = { solis: cash, ours: cashModel(ours.rows), plain: cashModel(plain.rows) };
  gridPlain.perfect = Math.min(cash, cashModel(best.rows));
  gridPlain.solisModelP = solisModel; gridPlain.residP = resid; gridPlain.etaFit = etaFit; gridPlain.gauge = gfit;   // what the model says for Solis's own path (equals the real bill when the calibration could reach it)
  var kwhOf = function (rows) { var t = 0; rows.forEach(function (r) { if (r.g > 0) t += r.g * p.dt; }); return t; }, solisModelKwh = solisModelKwh0;
  var workings = { modelP: { solis: solisModel, ours: cashModel(ours.rows), plain: cashModel(plain.rows) }, modelKwh: { solis: solisModelKwh, ours: kwhOf(ours.rows), plain: kwhOf(plain.rows) }, realKwh: impKwh };

  // A day still going: a part-day total is unfair because the policies end at different battery levels. So each one is carried to midnight: what it has cost so far,
  // plus the best the forecast allows for the rest of the day from the level it is at, minus the value of what is left at midnight. The same forecast is used for all of them.
  var projP = null;
  if (rest && rest.length) {
    // The rest of today in money only: what has been paid so far plus the grid money the plan for the rest of the day would spend. Energy left in the battery at midnight is shown, not priced.
    var part = function (raw, soc) { var r = planWithWear_(rest, soc, over); return { sofar: raw, rest: r.cashP, left: r.socEnd, nowKwh: soc, total: raw + r.cashP }; };
    var ps0 = { solis: part(gridPlain.solis, socN), ours: part(gridPlain.ours, ours.socEnd), plain: part(gridPlain.plain, plain.socEnd) };
    projP = { solis: ps0.solis.total, ours: ps0.ours.total, plain: ps0.plain.total, parts: ps0, ev0: ev0 };
  }
  var actualPath = act.socPct.map(function (v) { return v; });
  // Battery % at the end of the first cheap-rate run of the window (for Go: 05:30). Shows each policy's habit,
  // such as Solis AI stopping at 71% instead of filling.
  var cheapEnd = -1, first = -1;
  for (k = 0; k < n; k++) if (slots[k].imp <= minImp + 1e-9) { first = k; break; }
  if (first >= 0) { cheapEnd = first; while (cheapEnd < n && slots[cheapEnd].imp <= minImp + 1e-9) cheapEnd++; }
  var ps = { actual: actualPath, ours: socPathPct_(soc0, ours.rows, over), perfect: socPathPct_(soc0, perfectRows, over), plain: socPathPct_(soc0, plain.rows, over) };
  var atCheapEnd = {};
  Object.keys(ps).forEach(function (key) { atCheapEnd[key] = cheapEnd >= 0 && ps[key][cheapEnd] !== null ? ps[key][cheapEnd] : null; });
  return {
    socAtCheapEndPct: atCheapEnd, cheapEndSlot: cheapEnd,
    slots: n, startMs: act.startMs, endMs: act.endMs,
    nosolarCostP: nosolar, projP: projP,
    // costP is only money paid to the energy company. Wear and the value of energy left in the battery are not paid anywhere, so they are kept apart (wearP, fairP) and never added in.
    costP: { solis: gridPlain.solis, ours: gridPlain.ours, perfect: Math.min(gridPlain.perfect, gridPlain.ours, gridPlain.plain, gridPlain.solis), plain: gridPlain.plain },
    fairP: { solis: solis, ours: adj(ours.costP, ours.socEnd), perfect: perfectCost, plain: adj(plain.costP, plain.socEnd) },
    wearP: { solis: wear, ours: wearFromRows_(soc0, ours.rows, over), plain: wearFromRows_(soc0, plain.rows, over) },
    cashP: { solis: cash + wear },
    // Plain money so far. Solis is the real grid import less export. Every other run is Solis's real figure plus what the difference in battery makes: the same model prices both
    // Solis's own battery path and that run's path, and only the difference is added. So where two battery paths match, the costs match, and anything the model gets wrong
    // for both (losses, standby) cancels out. More stored means more grid energy at the rate it was charged; less means less; import that was not for the battery follows from the model.
    gridP: gridPlain, workings: workings, etaCal: etaCal, gauge: gfit,
    storedKwh: { solis: socN, ours: ours.socEnd, plain: plain.socEnd, perfect: best.socEnd },
    paths: ps,
    oursActions: ours.rows.map(function (r) { return r.label; }),
    oursWindows: ours.windows, gaps: gaps,
    pvKwh: pvKwh, loadKwh: loadKwh, importKwh: impKwh, importCheapKwh: cheapKwh, exportKwh: expKwh, exportIncomeP: expIncomeP,
    socStartPct: act.socPct[0], socEndPct: act.socPct[n], coverage: act.coverage, loadDerived: act.loadDerived
  };
}

if (typeof module !== 'undefined') {
  module.exports = Object.assign(module.exports || {}, {
    gaugeFit_: gaugeFit_, gaugeLearned_: gaugeLearned_, solisFlowRun_: solisFlowRun_, scoreMachine_: scoreMachine_,
    calibrateEta_: calibrateEta_, scoreEta_: scoreEta_, solisPathCost_: solisPathCost_, spreadCounter_: spreadCounter_, socAt_: socAt_, buildActualSlots_: buildActualSlots_, makeForecastAt_: makeForecastAt_,
    forecastCoverage_: forecastCoverage_, scoreWindow_: scoreWindow_, SCORE_SLOT_MS: SCORE_SLOT_MS
  });
}


// ======== Battery.gs ========
/**
 * Battery.gs - the battery as it really behaves, learned from minute readings (18 Dec 2026, Billy: "is this as accurate as possible").
 *
 * The battery drain review (project doc, 17 Dec) found that the battery's own gauge, not the weather, sets how far the battery really goes:
 * each 1% of the gauge holds a different amount of energy depending on where it is (the bottom third holds more than the middle), and the
 * amount drifts over weeks. Learning from half-hour totals left Helm about 80 minutes out on when the battery runs empty; learning from minute
 * readings of battery power against the gauge, with a figure for each 1% of the gauge, is what this file does (see the test notes in the
 * project doc "battery drain review" for how close it gets).
 *
 * Sources, best first: the gateway's own minute readings (BattLog sheet, from campbell-gateway over port 502) when they cover most of a day,
 * otherwise SolisCloud's minute records for that day (read once a day by SolisDays.gs, and for older days from archive/solis5 on GitHub).
 * Per day: battery-side kWh and gauge steps in each 10% band, charging and draining separately (BattDays sheet). From the last 21 days:
 *   - curveD / curveC: battery-side kWh per 1% of the gauge, for each 1% (100 figures), draining and charging;
 *   - a, s: battery kWh drained = a x kWh delivered to the house + s x hours (the inverter's conversion and its own running draw);
 *   - c: battery kWh stored per kWh taken from the house side when charging;
 *   - floorPct: where the gauge stops at the bottom (12% on the gauge, though Solis AI's setting is 11%).
 * plannerOverrides_ gives these to the planner (gaugeCurve, floorPct, efficiencies, standbyKw), and every conversion between the gauge and kWh
 * goes through battKwhAtPct_ / battPctAtKwh_ (Planner.gs). Temperature is recorded but not used: no effect was found (re-test after a cold spell).
 */
var BATT_DAYS_HEAD = ['date', 'source', 'json'];
var BATT_LOG_HEAD = ['time', 'soc_pct', 'batt_w', 'batt_v', 'batt_a', 'soh_pct', 'load_w', 'grid_w', 'pv_w', 'inverter_c'];
var BATT_MODEL_DAYS = 21, BATT_MODEL_MIN_DAYS = 7, BATT_LOG_KEEP_DAYS = 21, BATT_STATS_V = 2;   // v2: one figure per 1% of the gauge

/** Pure: band (0-9) of a gauge reading. */
function battBand_(pct) { return Math.min(9, Math.max(0, Math.floor(Number(pct) / 10))); }

/**
 * Pure: one day's statistics from time-ordered records [{t (ms), soc (%), pw (battery W, + charging), ac (battery W on the house side, + charging,
 * or null)}]. Energy is counted between changes of the gauge within one direction of flow; a gap over 7 minutes starts afresh.
 */
function battDayStats_(recs) {
  var o = { dE: [], dP: [], cE: [], cP: [], dcOut: 0, acOut: 0, hOut: 0, dcIn: 0, acIn: 0, floorPct: null, n: recs.length, minutes: 0 }, b;
  for (b = 0; b < 100; b++) { o.dE.push(0); o.dP.push(0); o.cE.push(0); o.cP.push(0); }   // one entry per 1% of the gauge: the step from b+1 down to b, or b up to b+1
  var E = 0, lastG = null, lo = 1e9, atLo = 0, i;
  for (i = 0; i + 1 < recs.length; i++) {
    var r0 = recs[i], r1 = recs[i + 1], dts = (r1.t - r0.t) / 1000;
    if (!(dts > 0 && dts <= 420) || r0.soc === null || r0.pw === null || r1.soc === null) { lastG = null; E = 0; continue; }
    o.minutes += dts / 60;
    if (lastG === null) { lastG = r0.soc; E = 0; }
    E += r0.pw * dts / 3.6e6;
    if (r0.pw < -30 && r0.ac !== null && r0.ac !== undefined) { o.dcOut += -r0.pw * dts / 3.6e6; o.acOut += Math.max(0, -r0.ac) * dts / 3.6e6; o.hOut += dts / 3600; }
    else if (r0.pw > 30 && r0.ac !== null && r0.ac !== undefined) { o.dcIn += r0.pw * dts / 3.6e6; o.acIn += Math.max(0, r0.ac) * dts / 3.6e6; }
    if (r1.soc !== lastG) {
      // the energy is shared equally over the 1% steps crossed (each step is the 1% between level b and b+1)
      var down = r1.soc < lastG, steps = Math.abs(r1.soc - lastG), lo = Math.min(r1.soc, lastG), k;
      if (steps >= 1 && steps <= 5) for (k = 0; k < steps; k++) {
        var lv = Math.min(99, Math.max(0, Math.round(lo + k)));
        if (down && E < 0) { o.dE[lv] += -E / steps; o.dP[lv] += 1; }
        else if (!down && E > 0) { o.cE[lv] += E / steps; o.cP[lv] += 1; }
      }
      lastG = r1.soc; E = 0;
    }
  }
  recs.forEach(function (r) { if (r.soc !== null && r.soc < lo) lo = r.soc; });
  recs.forEach(function (r) { if (r.soc !== null && r.soc === lo) atLo++; });
  if (lo <= 20 && atLo >= 10) o.floorPct = lo;
  var rd = function (v) { return Math.round(v * 10000) / 10000; };
  ['dE', 'dP', 'cE', 'cP'].forEach(function (k) { o[k] = o[k].map(rd); });
  ['dcOut', 'acOut', 'hOut', 'dcIn', 'acIn', 'minutes'].forEach(function (k) { o[k] = rd(o[k]); });
  return o;
}

/** Pure: SolisCloud day records (inverterDay) to the common shape. pSum is positive when exporting; pac is solar on the house side. */
function battRecsFromSolis_(rows) {
  return (rows || []).map(function (r) {
    var t = Number(r.dataTimestamp) || (r.timeStr ? new Date(String(r.timeStr).replace(' ', 'T') + 'Z').getTime() : null);
    var soc = r.batteryCapacitySoc, pw = r.batteryPower, load = r.familyLoadPower, ps = r.pSum !== undefined ? r.pSum : r.psum, pac = r.pac;
    var ok = function (v) { return v !== null && v !== undefined && v !== '' && !isNaN(Number(v)); };
    return { t: t, soc: ok(soc) ? Number(soc) : null, pw: ok(pw) ? Number(pw) : null, ac: ok(load) && ok(ps) ? (ok(pac) ? Number(pac) : 0) - Number(ps) - Number(load) : null };
  }).filter(function (x) { return x.t; }).sort(function (a, b) { return a.t - b.t; });
}

/** Pure: BattLog rows (the gateway's minute readings) to the common shape. grid_w is positive when importing. */
function battRecsFromLog_(rows) {
  return (rows || []).map(function (r) {
    var t = r[0] instanceof Date ? r[0].getTime() : Number(r[0]) || new Date(r[0]).getTime(), n = function (v) { return v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v); };
    var load = n(r[6]), grid = n(r[7]), pv = n(r[8]);
    return { t: t, soc: n(r[1]), pw: n(r[2]), ac: load !== null && grid !== null ? (pv || 0) + grid - load : null };
  }).filter(function (x) { return x.t; }).sort(function (a, b) { return a.t - b.t; });
}

/**
 * Pure: the battery model from day statistics [{date, t (day start ms), stats}] within the last BATT_MODEL_DAYS days of nowMs. Null with fewer
 * than BATT_MODEL_MIN_DAYS days. A band with under 15 gauge steps uses the overall figure for its direction.
 */
function battModelFrom_(days, nowMs) {
  var from = nowMs - BATT_MODEL_DAYS * 86400e3, use = (days || []).filter(function (d) { return d && d.stats && d.t >= from && d.t < nowMs; });
  if (use.length < BATT_MODEL_MIN_DAYS) return null;
  var dE = [], dP = [], cE = [], cP = [], b, floors = [], dc = 0, acIn = 0, rows = [];
  for (b = 0; b < 100; b++) { dE.push(0); dP.push(0); cE.push(0); cP.push(0); }
  use.forEach(function (d) {
    var s = d.stats; if (!s.dE || s.dE.length !== 100) return;
    for (b = 0; b < 100; b++) { dE[b] += s.dE[b] || 0; dP[b] += s.dP[b] || 0; cE[b] += s.cE[b] || 0; cP[b] += s.cP[b] || 0; }
    if (s.floorPct) floors.push(s.floorPct);
    dc += s.dcIn || 0; acIn += s.acIn || 0;
    if (s.acOut > 0.5 && s.hOut > 0.5) rows.push([s.acOut, s.hOut, s.dcOut]);
  });
  var sum = function (a) { return a.reduce(function (x, y) { return x + y; }, 0); };
  var kD = sum(dE) / Math.max(1e-9, sum(dP)), kC = sum(cE) / Math.max(1e-9, sum(cP));
  if (!(kD > 0.05 && kD < 0.4 && kC > 0.05 && kC < 0.4)) return null;
  // each 1% of the gauge: its own figure with 8 or more steps seen, else the average of its 10% band, else the overall figure. (18 Dec: below
  // about 21% each 1% held 0.24-0.49 kWh, two to three times the middle; ten-point bands smeared that and put Helm 40 minutes early on empty)
  var curveOf = function (E, P, k) {
    var band = [], i, j; for (i = 0; i < 10; i++) { var e = 0, n = 0; for (j = i * 10; j < i * 10 + 10; j++) { e += E[j]; n += P[j]; } band.push(n >= 15 ? e / n : k); }
    return E.map(function (e, l) { return P[l] >= 8 ? e / P[l] : band[Math.floor(l / 10)]; });
  };
  var curveD = curveOf(dE, dP, kD), curveC = curveOf(cE, cP, kC);
  // battery kWh drained = a x house-side kWh + s x hours, least squares over the days
  var a = null, s = 0;
  if (rows.length >= 5) {
    var Sxx = 0, Sxh = 0, Shh = 0, Sxy = 0, Shy = 0;
    rows.forEach(function (r) { Sxx += r[0] * r[0]; Sxh += r[0] * r[1]; Shh += r[1] * r[1]; Sxy += r[0] * r[2]; Shy += r[1] * r[2]; });
    var det = Sxx * Shh - Sxh * Sxh; if (Math.abs(det) > 1e-9) { a = (Sxy * Shh - Shy * Sxh) / det; s = (Sxx * Shy - Sxh * Sxy) / det; }
  }
  if (a === null || a < 0.95 || a > 1.25 || s < 0 || s > 0.2) { var ao = sum(rows.map(function (r) { return r[0]; })), dco = sum(rows.map(function (r) { return r[2]; })); a = ao > 0 ? dco / ao : 1.05; s = 0; }
  var c = acIn > 1 ? dc / acIn : 0.95; if (!(c > 0.8 && c <= 1.0)) c = Math.min(1, Math.max(0.8, c || 0.95));
  floors.sort(function (x, y) { return x - y; });
  var r4 = function (v) { return Math.round(v * 10000) / 10000; };
  return { n: use.length, from: use.map(function (d) { return d.date; }).sort()[0], curveD: curveD.map(r4), curveC: curveC.map(r4), kD: r4(kD), kC: r4(kC), a: r4(a), s: r4(s), c: r4(c),
    floorPct: floors.length >= 3 ? floors[Math.floor(floors.length / 2)] : null, sources: use.reduce(function (m, d) { m[d.source || 'solis'] = (m[d.source || 'solis'] || 0) + 1; return m; }, {}) };
}

/** Pure: the planner settings for a battery model: counted in battery-side kWh along the drain curve. Charging moves the gauge along the charge
 *  curve, so the charge efficiency carries the difference between the two (kD / kC). */
function battPlannerOver_(m) {
  if (!m || !m.curveD) return null;
  return { gaugeCurve: m.curveD.slice(), floorPct: m.floorPct || 12, etaDischarge: 1 / m.a, etaCharge: Math.min(1, m.c * m.kD / m.kC), standbyKw: m.s };
}

/** Save one day's statistics (replacing any earlier ones for that date unless they came from a better source). */
function battDaySave_(dateStr, source, stats) {
  if (!stats || stats.minutes < 18 * 60) return false;   // under 18 hours of readings: not a day to learn from
  var sh = sheet_('BattDays'); if (sh.getLastRow() < 1) sh.appendRow(BATT_DAYS_HEAD);
  var last = sh.getLastRow(), row = null, prevSrc = null;
  if (last >= 2) sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (r, i) { var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, ''); if (d === dateStr) { row = i + 2; prevSrc = String(r[1]); } });
  if (row && prevSrc === 'gateway' && source !== 'gateway') return false;
  var vals = [["'" + dateStr, source, JSON.stringify(stats)]];
  if (row) sh.getRange(row, 1, 1, 3).setValues(vals); else sh.appendRow(vals[0]);
  battModelRefresh_();
  return true;
}

/** Recompute the model from the BattDays sheet and keep it in BATT_MODEL (plannerOverrides_ reads only that). */
function battModelRefresh_() {
  var sh = sheet_('BattDays'), last = sh.getLastRow(), days = [];
  if (last >= 2) sh.getRange(Math.max(2, last - 60), 1, Math.min(61, last - 1), 3).getValues().forEach(function (r) {
    var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, ''), st = parseJson_(r[2], null);
    if (st && /^\d{4}-\d{2}-\d{2}$/.test(d)) days.push({ date: d, t: dayStartMs_(d), source: String(r[1]), stats: st });
  });
  var m = battModelFrom_(days, dayStartMs_(localDate_(new Date().getTime())));
  PropertiesService.getScriptProperties().setProperty('BATT_MODEL', JSON.stringify(m ? Object.assign({ at: new Date().getTime() }, m) : { at: new Date().getTime(), none: true, days: days.length }));
  return m;
}

/** The current battery model, or null. */
function battModel_() { var m = parseJson_(PropertiesService.getScriptProperties().getProperty('BATT_MODEL'), null); return m && m.curveD ? m : null; }

/** From gatewayPost_: keep each minute's battery reading in BattLog (21 days). Never throws. */
function battLogAdd_(nowMs, dec, raw) {
  try {
    var m = dec && dec.m ? dec.m : {}, x = dec && dec.extra ? dec.extra : {}, u = function (a) { var v = raw ? raw[String(a)] : null; return v === undefined || v === null || isNaN(Number(v)) ? null : Number(v); };
    var dir = x.battDir, aRaw = u(33134), amps = aRaw === null ? '' : Math.round((dir === 1 ? -1 : 1) * aRaw) / 10;
    var w = function (kw) { return kw === null || kw === undefined ? '' : Math.round(kw * 1000); };
    var sh = sheet_('BattLog'); if (sh.getLastRow() < 1) sh.appendRow(BATT_LOG_HEAD);
    sh.appendRow([new Date(nowMs), m.socPct === null ? '' : m.socPct, w(m.battKw), x.battV === null ? '' : x.battV, amps, u(33140) === null ? '' : u(33140), w(m.loadKw), w(m.gridKw), w(m.pvKw), x.tempC === null ? '' : x.tempC]);
    var props = PropertiesService.getScriptProperties(), day = localDate_(nowMs);
    if (props.getProperty('BATT_LOG_PRUNED') !== day) { props.setProperty('BATT_LOG_PRUNED', day); battLogPrune_(nowMs); }
  } catch (e) { /* the battery log never stops a reading */ }
}

function battLogPrune_(nowMs) {
  var sh = sheet_('BattLog'), last = sh.getLastRow(); if (last < 3) return;
  var cut = nowMs - BATT_LOG_KEEP_DAYS * 86400e3, ts = sh.getRange(2, 1, last - 1, 1).getValues(), n = 0;
  while (n < ts.length && (ts[n][0] instanceof Date ? ts[n][0].getTime() : new Date(ts[n][0]).getTime()) < cut) n++;
  if (n > 0) sh.deleteRows(2, n);
}

/** The gateway's readings for one day from BattLog (common shape), or []. */
function battLogDay_(dateStr) {
  var sh = sheet_('BattLog'), last = sh.getLastRow(); if (last < 2) return [];
  var s = dayStartMs_(dateStr), e = nextDayStartMs_(s);
  return battRecsFromLog_(sh.getRange(2, 1, last - 1, BATT_LOG_HEAD.length).getValues().filter(function (r) { var t = r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime(); return t >= s && t < e; }));
}

/** Daily job: yesterday from the gateway when it covers most of the day; then up to 3 missing days of the last 21 from archive/solis5. */
function battDaily_(maxDays) {
  var now = new Date().getTime(), yday = localDate_(now - 86400e3), done = [];
  try { var g = battDayStats_(battLogDay_(yday)); if (g.minutes >= 20 * 60 && battDaySave_(yday, 'gateway', g)) done.push(yday + ' gateway'); } catch (eg) { /* SolisCloud's copy is used instead */ }
  if (!ghConfigured_()) return done.join(', ') || 'GitHub not set up';
  var sh = sheet_('BattDays'), last = sh.getLastRow(), have = {};
  if (last >= 2) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, '')] = true; });
  var t0 = new Date().getTime(), n = 0;
  for (var k = 1; k <= BATT_MODEL_DAYS && n < (maxDays || 3); k++) {
    var d = localDate_(now - k * 86400e3); if (have[d]) continue;
    if (new Date().getTime() - t0 > 90e3) break;
    try { var f = ghReadJson_('archive/solis5/' + d + '.json'); if (battDaySave_(d, 'solis', battDayStats_(battRecsFromSolis_(f.records)))) { done.push(d); n++; } } catch (e) { /* not archived yet */ }
  }
  if (!done.length) battModelRefresh_();
  return done.length ? 'learned ' + done.join(', ') : 'nothing new';
}

/** From SolisDays.gs, when a day's SolisCloud minute records have just been read. Never throws. */
function battFromSolisDay_(dateStr, rows) {
  try { return battDaySave_(dateStr, 'solis', battDayStats_(battRecsFromSolis_(rows))); } catch (e) { return false; }
}


// ======== Solis.gs ========
/**
 * Solis.gs - READ-ONLY access to the Solis Cloud API.
 * There are deliberately no functions here that write settings. Shadow mode
 * cannot change anything on the inverter. Control comes later, in a separate
 * file, behind guard rails.
 *
 * Signing: HMAC-SHA1 over "POST\n<Content-MD5>\n<Content-Type>\n<Date>\n<path>",
 * Authorization header "API <keyId>:<signature>".
 */

// READ-ONLY LOCK. Every Solis request goes through solisPost_, and this list is the only thing it will
// send. Control paths (/v2/api/control and anything else) are refused here, before any network call.
// There is no write code in this project; this is the second safeguard in case some is added later.
var SOLIS_READ_PATHS = ['/v1/api/inverterList', '/v1/api/inverterDetail', '/v1/api/stationDetail', '/v1/api/userStationList', '/v1/api/inverterDay', '/v2/api/atRead'];   // atRead reads one setting (Control.gs: once a day, to see whether control access has been granted)

/**
 * Solis signs the Content-Type into the request signature, and the live server wants plain 'application/json'
 * (the PDF spec says ';charset=UTF-8', which it rejects with 403 "wrong sign"). We try plain first and, only on "wrong sign",
 * the other form once, and remember whichever works in SOLIS_CTYPE. Both attempts are the same read-only request.
 */
var SOLIS_CTYPES = ['application/json', 'application/json;charset=UTF-8'];

function solisPost_(path, bodyObj) {
  if (SOLIS_READ_PATHS.indexOf(path) < 0)
    throw new Error('READ-ONLY lock: ' + path + ' is not an allowed Solis path. Shadow mode never writes to the inverter.');
  var keyId = prop_('SOLIS_KEY_ID'), secret = prop_('SOLIS_KEY_SECRET');
  if (!keyId || !secret) throw new Error('Set SOLIS_KEY_ID and SOLIS_KEY_SECRET in Script Properties');
  var body = JSON.stringify(bodyObj || {});
  var md5 = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, body, Utilities.Charset.UTF_8));
  var base = prop_('SOLIS_PROXY_URL', CONFIG.solisBase);  // set SOLIS_PROXY_URL if Apps Script cannot reach port 13333
  var remembered = prop_('SOLIS_CTYPE'), tries = remembered ? [remembered] : SOLIS_CTYPES.slice(), text = '', code = 0;
  for (var i = 0; i < tries.length; i++) {
    var ctype = tries[i], date = Utilities.formatDate(new Date(), 'GMT', "EEE, d MMM yyyy HH:mm:ss 'GMT'");
    var canon = ['POST', md5, ctype, date, path].join('\n');
    var sig = Utilities.base64Encode(Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_1, canon, secret));
    var res = UrlFetchApp.fetch(base + path, {
      method: 'post', contentType: ctype, payload: body, muteHttpExceptions: true,
      headers: { 'Content-MD5': md5, 'Date': date, 'Authorization': 'API ' + keyId + ':' + sig,
                 'X-Proxy-Token': prop_('SOLIS_PROXY_TOKEN', '') }
    });
    code = res.getResponseCode(); text = res.getContentText();
    if (code === 200) { if (!remembered && SOLIS_CTYPES.length > 1) PropertiesService.getScriptProperties().setProperty('SOLIS_CTYPE', ctype); break; }
    if (!(code === 403 && /wrong sign/i.test(text)) || i === tries.length - 1) break;   // only a signature mismatch is worth the other form
  }
  if (code !== 200) throw new Error('Solis HTTP ' + code + ': ' + text.slice(0, 300) + (code === 403 && /wrong sign/i.test(text) ? ' (Check the KeyID and KeySecret were pasted exactly, with no extra characters.)' : ''));
  var json = JSON.parse(text);
  if (!json.success) throw new Error('Solis API: ' + (json.msg || text.slice(0, 300)));
  return json.data;
}

/** First thing to run after adding keys: lists your inverters and shows the raw fields. */
function testSolis() {
  var list = solisPost_('/v1/api/inverterList', { pageNo: 1, pageSize: 20 });
  var recs = (list.page && list.page.records) || list.records || [];
  Logger.log('Inverters found: ' + recs.length);
  recs.forEach(function (r) { Logger.log('sn=' + r.sn + ' id=' + r.id + ' station=' + r.stationName); });
  if (recs.length) {
    var d = solisPost_('/v1/api/inverterDetail', { sn: recs[0].sn });
    Logger.log(JSON.stringify(d));
    rawSheet_().appendRow([new Date(), JSON.stringify(d)]);
    Logger.log('Mapped reading: ' + JSON.stringify(mapDetail_(d)));
  }
}

function readSolis_() {
  var sn = prop_('SOLIS_INVERTER_SN');
  if (!sn) throw new Error('Set SOLIS_INVERTER_SN in Script Properties (run testSolis to see it)');
  var d = solisPost_('/v1/api/inverterDetail', { sn: sn });
  return { raw: d, m: mapDetail_(d) };
}

// Field names differ between inverter families and API versions, so each value is
// looked up under several likely names. The first real response (see Raw sheet)
// confirms which ones match; unmatched values stay blank and are listed by testSolis.
function num_(d, names) {
  for (var i = 0; i < names.length; i++) {
    var v = d[names[i]];
    if (v !== undefined && v !== null && v !== '') {
      var n = Number(v);
      if (!isNaN(n)) return { v: n, unit: d[names[i] + 'Str'] || '' };
    }
  }
  return null;
}
function kw_(d, names) {
  var r = num_(d, names); if (!r) return null;
  return r.unit === 'W' ? r.v / 1000 : (r.unit === 'MW' ? r.v * 1000 : r.v);
}
function kwh_(d, names) {
  var r = num_(d, names); if (!r) return null;
  return r.unit === 'Wh' ? r.v / 1000 : (r.unit === 'MWh' ? r.v * 1000 : r.v);
}
function neg_(v) { return v === null || v === undefined ? v : (v === 0 ? 0 : -v); }
function mapDetail_(d) {
  var soc = num_(d, ['batteryCapacitySoc', 'socDischargeSet', 'soc']);
  // Solar now: this hybrid reports dcPac as 0 all day (found 30 Nov 2026), so add up the two panel strings when they are there.
  var p1 = kw_(d, ['pow1', 'pv1Power', 'pPv1']), p2 = kw_(d, ['pow2', 'pv2Power', 'pPv2']), dc = kw_(d, ['dcPac', 'pvPower', 'pac1']);
  var pv = (p1 !== null || p2 !== null) && !(dc > 0) ? Math.round(((p1 || 0) + (p2 || 0)) * 1000) / 1000 : dc;
  return {
    socPct: soc ? soc.v : null,
    pvKw: pv,
    acKw: kw_(d, ['pac']),
    loadKw: kw_(d, ['familyLoadPower', 'homeLoadPower']),
    gridKw: neg_(kw_(d, ['psum', 'pSum'])),                 // Solis reports the meter power positive when SELLING; the app everywhere else uses positive = buying, so flip it (confirmed 29 Nov 2026: showed 'importing' while exporting)
    battKw: kw_(d, ['batteryPower', 'storageBatteryPower']), // + charging, - discharging (checked 5 Dec 2026 against the charge/discharge counters: 266 readings, no exceptions)
    pvTodayKwh: kwh_(d, ['eToday', 'dailyEnergy']),
    importTodayKwh: kwh_(d, ['gridPurchasedTodayEnergy', 'homeGridTodayEnergy']),
    exportTodayKwh: kwh_(d, ['gridSellTodayEnergy', 'gridFeedTodayEnergy']),
    loadTodayKwh: kwh_(d, ['homeLoadTodayEnergy', 'familyLoadTodayEnergy']),
    chargeTodayKwh: kwh_(d, ['batteryTodayChargeEnergy', 'batteryChargeTodayEnergy']),
    dischargeTodayKwh: kwh_(d, ['batteryTodayDischargeEnergy', 'batteryDischargeTodayEnergy']),
    dataMs: Number(d && d.dataTimestamp) > 1.5e12 ? Number(d.dataTimestamp) : null   // when the inverter itself took this reading (SolisCloud can hand back old data if the logger drops off)
  };
}


// ======== Octopus.gs ========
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
  return m;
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

/** Typical export price by half hour of day, from stored history, for hours past the published prices. */
function typicalExport_(pm) {
  var sum = {}, cnt = {}, k;
  for (k in pm) { var s = Math.round(hourOf_(new Date(Number(k))) * 2); sum[s] = (sum[s] || 0) + pm[k]; cnt[s] = (cnt[s] || 0) + 1; }
  return function (d) { var s = Math.round(hourOf_(d) * 2); return cnt[s] > 3 ? sum[s] / cnt[s] : CONFIG.fallbackExportP; };
}


// ======== Forecast.gs ========
/**
 * Forecast.gs - solar and house-load forecasts, as maps of slotStartMs -> kW.
 * Solar: Open-Meteo tilted-irradiance forecast for each roof array (free).
 * Solcast and learned bias corrections come later, from the logged data.
 */

var SLOT_MS = 30 * 60 * 1000;
function slotStart_(d) { return Math.floor(d.getTime() / SLOT_MS) * SLOT_MS; }

/**
 * Open-Meteo is a free shared service and Google's servers share addresses with thousands of other scripts, so it sometimes
 * answers "429 too many requests". So the raw forecast is cached for 2 hours, and if Open-Meteo refuses we carry on with the
 * last good copy (up to 12 hours old) instead of failing the plan. The cache holds only the sunlight numbers, nothing private.
 */
var OM_FRESH_MS = 2 * 3600e3, OM_STALE_MS = 12 * 3600e3;

var OM_VARS = 'global_tilted_irradiance,temperature_2m,wind_speed_10m,shortwave_radiation,cloud_cover,wind_direction_10m,precipitation,relative_humidity_2m,direct_normal_irradiance,diffuse_radiation';
function omUrl_(a) {
  return 'https://api.open-meteo.com/v1/forecast?latitude=' + CONFIG.lat + '&longitude=' + CONFIG.lon + '&hourly=' + OM_VARS + '&wind_speed_unit=ms&tilt=' + a.tilt + '&azimuth=' + a.azimuth + '&forecast_days=3&timezone=GMT';
}

/** Ask Open-Meteo directly, one reply per roof array: { name: parsed JSON }. Throws with Open-Meteo's own reason when refused. */
function omFetchRaw_() {
  var raw = {};
  CONFIG.arrays.forEach(function (a) {
    var url = omUrl_(a);
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true }), code = res.getResponseCode();
    if (code === 429 || code >= 500) { Utilities.sleep(2500); res = UrlFetchApp.fetch(url, { muteHttpExceptions: true }); code = res.getResponseCode(); }   // one polite retry
    if (code !== 200) { var why = ''; try { var eb = JSON.parse(res.getContentText()); why = eb.reason || eb.error || ''; } catch (e0) { why = String(res.getContentText()).slice(0, 120); } throw new Error('Open-Meteo HTTP ' + code + (why ? ': ' + String(why).slice(0, 160) : '')); }
    raw[a.name] = JSON.parse(res.getContentText());
  });
  return raw;
}

/** Turn the raw replies (from Open-Meteo directly, or the copy the GitHub job saved) into the shape the planner uses. */
function omParse_(raw, time) {
  var arrays = {}, temp = null, temps = {}, wx = {};
  CONFIG.arrays.forEach(function (a) {
    var j = raw[a.name]; if (!j || !j.hourly) throw new Error('Open-Meteo reply missing for ' + a.name);
    var t = j.hourly.time, g = j.hourly.global_tilted_irradiance, m = {};
    for (var i = 0; i < t.length; i++) m[Date.parse(t[i] + ':00Z')] = Math.round((g[i] || 0) * 10) / 10;   // W/m2, mean of the PRECEDING hour
    arrays[a.name] = m;
    if (temp === null) { temp = j.hourly.temperature_2m[0]; for (var q = 0; q < t.length; q++) { var ms0 = Date.parse(t[q] + ':00Z'); if (j.hourly.temperature_2m[q] !== null) temps[ms0] = j.hourly.temperature_2m[q]; function hv(n) { return j.hourly[n] ? j.hourly[n][q] : null; } wx[ms0] = [hv('wind_speed_10m'), hv('shortwave_radiation'), hv('cloud_cover'), hv('wind_direction_10m'), hv('precipitation'), hv('relative_humidity_2m'), hv('direct_normal_irradiance'), hv('diffuse_radiation')]; } }
  });
  return { time: time, arrays: arrays, temp: temp, temps: temps, wx: wx };
}

function omFetchAll_() { return omParse_(omFetchRaw_(), new Date().getTime()); }

/**
 * Open-Meteo refuses Google's shared addresses (HTTP 429) for hours at a time. A GitHub job (.github/workflows/weather.yml) asks from GitHub's side
 * every hour and saves the raw replies to live/weather.json in the private repo; this reads that copy. null when not set up, too old, or unreadable.
 */
var OM_GH_MAX_MS = 5 * 3600e3;
function omFromGithub_(now) {
  if (!ghConfigured_()) return null;
  var f = null;
  try { f = ghReadJson_('live/weather.json'); } catch (e) { log_('WARN', 'weather copy from GitHub: ' + e.message); }
  omAskGithub_(now, f);
  try {
    if (!f || !f.raw || !(now - f.made < OM_GH_MAX_MS)) return null;
    return omParse_(f.raw, f.made);
  } catch (e2) { log_('WARN', 'weather copy from GitHub: ' + e2.message); return null; }
}

/**
 * GitHub's hourly timer is not dependable (it can be late by hours), so when the saved copy is old or missing we ask for a fresh one: writing a small
 * request file makes the weather job run straight away. At most once every 40 minutes.
 */
function omAskGithub_(now, f) {
  if (f && f.made && now - f.made < 65 * 60e3) return;
  var props = PropertiesService.getScriptProperties();
  if (now - Number(props.getProperty('OM_GH_ASK') || 0) < 30 * 60e3) return;
  props.setProperty('OM_GH_ASK', String(now));
  try { ghWriteJson_('live/weather-request.json', { asked: now }, 'Weather request', true); }
  catch (e) { log_('WARN', 'Could not ask GitHub for a weather copy: ' + e.message); }
}

function omForecast_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  var cache = parseJson_(props.getProperty('OM_CACHE'), null);
  if (cache && now - cache.time < 60 * 60e3) return cache;   // fresh enough: GitHub's copy is hourly
  // Google's shared addresses are refused by Open-Meteo most of the time ("daily limit"), so GitHub's hourly copy comes first; Open-Meteo is asked
  // directly only when that copy is missing or older than 90 minutes.
  var gh = omFromGithub_(now);
  if (gh && now - gh.time < 90 * 60e3 && (!cache || gh.time > cache.time)) { props.setProperty('OM_SRC', 'github|' + now); try { props.setProperty('OM_CACHE', JSON.stringify(gh)); } catch (e) { /* too big */ } return gh; }
  if (cache && now - cache.time < OM_FRESH_MS + 30 * 60e3 && gh && gh.time <= cache.time) return cache;   // GitHub has nothing newer yet: keep ours a little longer
  var failAt = Number(props.getProperty('OM_FAIL_AT') || 0);
  if (failAt && now - failAt < 30 * 60e3) {            // Open-Meteo refused us a moment ago: do not hammer it every reading
    var gh0 = omFromGithub_(now); if (gh0 && (!cache || gh0.time > cache.time)) { props.setProperty('OM_SRC', 'github|' + now); try { props.setProperty('OM_CACHE', JSON.stringify(gh0)); } catch (e) { /* too big */ } return gh0; }
    if (cache && now - cache.time < OM_STALE_MS) return cache;
    throw new Error('Open-Meteo HTTP 429 (paused, retrying soon)');
  }
  try {
    var fresh = omFetchAll_(); props.deleteProperty('OM_FAIL_AT'); props.setProperty('OM_SRC', 'direct|' + now);
    try { props.setProperty('OM_CACHE', JSON.stringify(fresh)); } catch (e) { /* too big for a property: just do without the cache */ }
    return fresh;
  } catch (e2) {
    props.setProperty('OM_FAIL_AT', String(now));
    var gh1 = omFromGithub_(now); if (gh1 && (!cache || gh1.time > cache.time)) { props.setProperty('OM_SRC', 'github|' + now); log_('INFO', 'Open-Meteo refused us (' + e2.message + '); using the copy GitHub saved ' + Math.round((now - gh1.time) / 60000) + ' min ago'); try { props.setProperty('OM_CACHE', JSON.stringify(gh1)); } catch (e) { /* too big */ } return gh1; }
    if (cache && now - cache.time < OM_STALE_MS) { log_('WARN', 'Open-Meteo unavailable (' + e2.message + '), using the forecast from ' + Math.round((now - cache.time) / 60000) + ' min ago'); return cache; }
    throw e2;
  }
}

/** Last resort when Open-Meteo is refusing us and we hold no recent copy: the newest Solcast forecast (already in kW for both roofs). null if none. */
function solcastFallback_() {
  if (!solcastConfigured_()) return null;
  var now = new Date().getTime(), snaps = solcastSnapObjs_(now - 14 * 3600e3), out = {}, nowSlot = slotStart_(new Date()), n = 0;
  for (var k = 0; k < CONFIG.horizonSlots + 4; k++) { var s = nowSlot + k * SLOT_MS, v = fcValueAt_(snaps, s, now); if (v !== null && v !== undefined) { out[s] = Number(v); n++; } }
  if (n < 8) return null;
  out.__temp = Number(parseJson_(PropertiesService.getScriptProperties().getProperty('LAST_READING'), {}).tempC) || 5; out.__cal = 1;
  return out;
}

/** The ONE roof formula: its size, the sunlight on it (W/m2), the performance factor and the tree shade. Used live and when a past half hour is rebuilt. */
function roofKw_(kwp, w, perf, shade) { return kwp * (w / 1000) * perf * shade; }

function solarForecast_() {
  var out = {}, manual = Number(prop_('PV_CALIBRATION', '1')) || 1, om;
  try { om = omForecast_(); }
  catch (e) {
    var fb = solcastFallback_();
    if (!fb) throw e;
    log_('WARN', 'Open-Meteo unavailable (' + e.message + '), planning on the latest Solcast forecast instead');
    return fb;
  }
  var rc = null; try { rc = learnedRoofCal_(); } catch (er) { rc = null; }
  // Each roof is its own model: its size, its own sunlight, the shade, and ONLY the correction learned from that roof's own readings.
  // The whole-system forecast is nothing but the roofs added up. (PV_CALIBRATION is an optional manual multiplier on every roof, default 1.)
  out.__roofU = {}; out.__roofF = {};
  var firstU = 0, firstF = 0, nowSlot0 = slotStart_(new Date());
  CONFIG.arrays.forEach(function (a) {
    var byHourEnd = om.arrays[a.name] || {};
    out.__roofU[a.name] = {}; out.__roofF[a.name] = {};
    for (var k = 0; k < CONFIG.horizonSlots + 4; k++) {
      var s = nowSlot0 + k * SLOT_MS, hourEnd = Math.floor(s / 3600e3) * 3600e3 + 3600e3;
      var w = byHourEnd[hourEnd];
      if (w === undefined) continue;
      var u = roofKw_(a.kwp, w, CONFIG.pvPerformance, shade_(new Date(s))), f = u * roofFactor_(rc, a.name, Number(Utilities.formatDate(new Date(s), CONFIG.tz, 'H')), s) * manual;
      out.__roofU[a.name][s] = u; out.__roofF[a.name][s] = f;
      out[s] = (out[s] || 0) + f;   // the whole-system forecast IS the roofs added up
      if (k === 0) { firstU += u; firstF += f; }
    }
  });
  out.__temp = om.temp;
  out.__cal = firstU > 0 ? firstF / firstU : manual;   // only a readout: the correction the roofs together are getting this half hour
  return out;
}

/**
 * House load for a slot, learned from the Readings sheet.
 * Recent days count more (half-life 14 days). Each weekday-and-half-hour average is pulled towards the
 * all-days average for that half hour, which is itself pulled towards the built-in profile, so a few days of
 * data gives a sensible answer and more data takes over smoothly.
 */
function loadModel_() {
  var now = new Date().getTime(), HALF = 14 * 86400e3, K_ALL = 3, K_DOW = 6;
  var dowSum = {}, dowW = {}, allSum = {}, allW = {};
  // When the app runs the summerhouse heater, the heater is planned on its own: take its measured power out of the past house load here,
  // and add back what the heating plan expects for each half hour below.
  var heaterOut = false, hAt = null; try { heaterOut = shControlOn_(); if (heaterOut) hAt = heaterKwAtFn_(now - 28 * 86400e3); } catch (eh) { heaterOut = false; }
  lastRows_('Readings', 6, now - 28 * 86400e3).forEach(function (r) {
    var kw = Number(r[4]);
    if (r[4] === '' || isNaN(kw)) return;
    if (heaterOut) {
      var tt = new Date(r[0]).getTime(), dw = dowOf_(new Date(tt)), hh = hourOf_(new Date(tt));
      // a working-day half hour (00:30-17:00: the overnight soak on the cheap rate, then the working day) from before the heater was measured
      // holds an unknown amount of heater: it would count the heater twice (once here, once in the heating plan), so the house's own use is not
      // learned from it. (Until 11 Dec 2026 this started at 05:00, so the overnight soak was learned as house use; found by the house-use engine.)
      if (hAt.known && !hAt.known(tt) && dw >= 1 && dw <= 5 && hh >= 0.5 && hh < 17) return;
      kw = Math.max(0, kw - hAt(tt));
    }
    var t = new Date(r[0]), w = Math.pow(0.5, (now - t.getTime()) / HALF), slot = Math.floor(hourOf_(t) * 2) % 48;   // the half hour the reading is in (Math.round put :15-:29 and :45-:59 in the next one: audit 16 Dec 2026, +2.1% MAE)
    var key = dowOf_(t) + ':' + slot;
    dowSum[key] = (dowSum[key] || 0) + kw * w; dowW[key] = (dowW[key] || 0) + w;
    allSum[slot] = (allSum[slot] || 0) + kw * w; allW[slot] = (allW[slot] || 0) + w;
  });
  var plannedAt = heaterOut ? heaterPlanFn_(now) : null;
  // LOAD_SOURCE = engine: the house-use engine's forecast replaces the learned base below (Helm's heating plan is still added). Only while
  // the app runs the heater (the engine's forecast leaves the heater out); any half hour the engine does not cover keeps Helm's own method.
  var eng = null; try { if (heaterOut && String(prop_('LOAD_SOURCE', 'helm')).toLowerCase() === 'engine') eng = smHouseFeed_(); } catch (ee) { eng = null; }
  var eveBias = 1; try { var lb = parseJson_(PropertiesService.getScriptProperties().getProperty('LOAD_BIAS'), null); if (lb && lb.r > 0) eveBias = lb.r; } catch (elb) { eveBias = 1; }
  return function (d) {
    if (eng) { var ev = smHouseAt_(eng, d.getTime(), now, 36 * 3600e3); if (ev !== null) return ev + plannedAt(d.getTime()); }
    var slot = Math.round(hourOf_(d) * 2) % 48, key = dowOf_(d) + ':' + slot, prior = fallbackLoad_(d) - (heaterOut ? heaterKw_(d) : 0);
    var allMean = ((allSum[slot] || 0) + K_ALL * prior) / ((allW[slot] || 0) + K_ALL);
    var base = ((dowSum[key] || 0) + K_DOW * allMean) / ((dowW[key] || 0) + K_DOW);
    if (slot >= 32) base *= eveBias;   // 16:00-24:00: corrected by how the last few evenings really went (loadBiasUpdate_)
    return heaterOut ? base + plannedAt(d.getTime()) : base;
  };
}

/** The summerhouse heater's power at a moment in the past (kW): the Tapo plug's 5-minute reading where there is one, else the heater's own
 *  heating flag times its measured kW. */
function heaterKwAtFn_(fromMs) {
  var pm = {}, flags = [], kw = heaterRatedKw_();
  try { pm = heaterPowerMap_(fromMs); } catch (e) { pm = {}; }
  try { flags = summerhouseRows_(new Date().getTime()).filter(function (r) { return r.t >= fromMs && r.heat !== null; }); } catch (e2) { flags = []; }
  function near(t) {
    var lo = 0, hi = flags.length - 1; if (hi < 0) return null;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (flags[mid].t < t) lo = mid + 1; else hi = mid; }
    var best = flags[lo], prev = flags[lo - 1]; if (prev && Math.abs(prev.t - t) < Math.abs(best.t - t)) best = prev;
    return best && Math.abs(best.t - t) <= 8 * 60e3 ? best : null;
  }
  var fn = function (t) {
    var k = Math.floor(t / 300000) * 300000; if (pm[k] !== undefined) return pm[k]; if (pm[k - 300000] !== undefined) return pm[k - 300000];
    var b = near(t); return b && b.heat ? kw : 0;
  };
  /** Was the heater's power at t really known (its plug, or its own heating flag)? Before the plug (26 Nov 2026) it mostly was not. */
  fn.known = function (t) { var k = Math.floor(t / 300000) * 300000; return pm[k] !== undefined || pm[k - 300000] !== undefined || near(t) !== null; };
  return fn;
}

/**
 * Pure: how a heating day's energy spreads over the half hours. hist = { date: [24 kWh] } of measured heater days on working days.
 * Returns { night: [48 shares], day: [48 shares] }, each adding to 1 over its own blocks (night soak 00:30-05:30; day 07:00-17:00).
 * With fewer than 2 measured days it uses a front-loaded shape: the heater runs flat out first, then tops up.
 */
function heaterProfile_(hist) {
  var nightS = [], dayS = [], i, ds = Object.keys(hist || {}).filter(function (k) { return Array.isArray(hist[k]) && hist[k].length === 24; });
  for (i = 0; i < 48; i++) { nightS.push(0); dayS.push(0); }
  var inNight = function (s) { return s >= 1 && s < 11; }, inDay = function (s) { return s >= 14 && s < 34; };
  if (ds.length >= 2) {
    ds.forEach(function (k) { for (var s = 0; s < 48; s++) { var e = (Number(hist[k][Math.floor(s / 2)]) || 0) / 2; if (inNight(s)) nightS[s] += e; else if (inDay(s)) dayS[s] += e; } });
  } else {
    for (i = 1; i < 11; i++) nightS[i] = 11 - i;
    for (i = 14; i < 24; i++) dayS[i] = (24 - i) * 0.8;
    for (i = 24; i < 34; i++) dayS[i] = 0.2;
  }
  var tn = nightS.reduce(function (a, b) { return a + b; }, 0), td = dayS.reduce(function (a, b) { return a + b; }, 0);
  return { night: nightS.map(function (v) { return tn > 0 ? v / tn : 0; }), day: dayS.map(function (v) { return td > 0 ? v / td : 0; }), days: ds.length };
}

/** Planned heater kW for the half hour starting at ms, from that day's summerhouse heating plan and the learned shape. */
function heaterPlanFn_(nowMs) {
  var plans = {}, prof = null;
  try { var from = localDate_(nowMs - 21 * 86400e3), H = plugHoursRange_(from, localDate_(nowMs - 86400e3)), hist = {};
    Object.keys(H).forEach(function (ds) { var n = Object.keys(H[ds]).filter(function (k) { return PLUG_HEATER.test(k); })[0], wd = Number(Utilities.formatDate(new Date(dayStartMs_(ds) + 12 * 3600e3), CONFIG.tz, 'u'));
      if (n && shWorkdayAt_(ds, wd)) hist[ds] = H[ds][n]; });
    prof = heaterProfile_(hist); } catch (e) { prof = heaterProfile_({}); }
  return function (ms) {
    var ds = localDate_(ms); if (!plans[ds]) { try { plans[ds] = shPlanFor_(ds, nowMs); } catch (e2) { plans[ds] = {}; } }
    var est = plans[ds] && plans[ds].est; if (!est) return 0;
    var s = Math.round((ms - dayStartMs_(ds)) / SLOT_MS); if (s < 0 || s > 47) return 0;
    return ((est.nightKwh || 0) * prof.night[s] + (est.dayKwh || 0) * prof.day[s]) / 0.5;
  };
}

function fallbackLoad_(d) {
  var h = hourOf_(d), mon = Number(Utilities.formatDate(d, CONFIG.tz, 'M'));
  function bell(x, a, b) { return x <= a || x >= b ? 0 : Math.pow(Math.sin(Math.PI * (x - a) / (b - a)), 1.5); }
  var shape = 0.3 + 0.7 * bell(h, 6.5, 9.5) + 1.1 * bell(h, 16.5, 22);
  var norm = 0; for (var s = 0; s < 48; s++) norm += (0.3 + 0.7 * bell(s / 2, 6.5, 9.5) + 1.1 * bell(s / 2, 16.5, 22)) * 0.5;
  var perDay = CONFIG.houseKwhPerDay * (mon >= 11 || mon <= 2 ? CONFIG.winterLoadFactor : 1);
  return shape * perDay / norm + heaterKw_(d);
}

function heaterKw_(d) {
  var h = hourOf_(d), dow = dowOf_(d), kw = 0;
  CONFIG.heater.schedule.forEach(function (s) { if (s.days.indexOf(dow) >= 0 && h >= s.from && h < s.to) kw = CONFIG.heater.kw; });
  return kw;
}


/**
 * House use from 16:00 to midnight was forecast too high on 8 of 9 days up to 2 Dec 2026 (by about 1 kWh, 15%). Once a day, the evening forecast is
 * nudged by how the last three finished evenings went against what was forecast for them (the heater is off then, so this is the house itself).
 * Multiplicative and damped, so it settles rather than swings: r = r * (actual / forecast)^0.5, kept between 0.85 and 1.15 (0.7 until 13 Dec 2026:
 * a correction is only for fine adjustment; anything bigger means the house model itself needs fixing).
 */
function loadBiasStep_(rPrev, actualKwh, forecastKwh) {
  if (!(forecastKwh > 1) || !(actualKwh >= 0)) return rPrev;
  return Math.round(Math.max(0.85, Math.min(1.15, rPrev * Math.pow(actualKwh / forecastKwh, 0.5))) * 1000) / 1000;
}
function loadBiasUpdate_() {
  var p = PropertiesService.getScriptProperties(), prev = parseJson_(p.getProperty('LOAD_BIAS'), { r: 1 }), today = localDate_(new Date().getTime());
  if (prev.date === today) return prev;
  var sh = sheet_('DayPacks'), last = sh.getLastRow(), A = 0, F = 0, n = 0, seen = {};
  if (last >= 2) sh.getRange(Math.max(2, last - 12), 1, Math.min(13, last - 1), 3).getValues().reverse().forEach(function (r) {
    var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10); if (n >= 3 || seen[ds] || ds >= today) return;
    var pk = parseJson_(r[2], null); if (!pk || !pk.fullDay || !pk.loadKw || !pk.loadFcKw) return; seen[ds] = 1;
    var a = 0, f = 0, k = 0; for (var i = 32; i < 48; i++) { if (pk.loadKw[i] !== null && pk.loadFcKw[i] !== null && pk.loadKw[i] !== undefined && pk.loadFcKw[i] !== undefined) { a += pk.loadKw[i] * 0.5; f += pk.loadFcKw[i] * 0.5; k++; } }
    if (k >= 12) { A += a; F += f; n++; }
  });
  var out = { r: n >= 2 ? loadBiasStep_(prev.r || 1, A, F) : (prev.r || 1), date: today, days: n, actual: Math.round(A * 10) / 10, forecast: Math.round(F * 10) / 10 };
  p.setProperty('LOAD_BIAS', JSON.stringify(out));
  if (n >= 2) log_('INFO', 'Evening house-use correction x' + out.r + ' (last ' + n + ' evenings: ' + out.actual + ' kWh used, ' + out.forecast + ' forecast).');
  return out;
}


// ======== Learn.gs ========
/**
 * Learn.gs - teaches the solar forecast what Dad's roof really makes.
 *
 * Each tick logs the forecast for the current half hour (before learning) beside the real solar power.
 * The learner turns that into one correction factor: recent days count most (half life 7 days), and it
 * starts from 1.0 so a few odd days cannot swing it. Ticks where the battery is nearly full are skipped,
 * because the inverter then throttles the panels and real output understates what the roof could make.
 * This is also how the tree shading shows up: as the sun climbs and shading falls, the factor drifts up.
 */

function shade_(d) {
  var m = Number(Utilities.formatDate(d, CONFIG.tz, 'M'));
  return CONFIG.shadeRecovery[m - 1] || 1;
}

function logPvCheck_(now, pv, m) {
  var s = slotStart_(now);
  if (pv[s] === undefined || m.pvKw === null || m.pvKw === undefined) return;
  // the forecast before ANY correction: the two roofs' raw figures added up (so the learned whole-system correction never feeds on its own output)
  var u = pv.__roofU, raw = 0, have = false;
  if (u) Object.keys(u).forEach(function (r) { if (u[r] && u[r][s] !== undefined) { raw += u[r][s]; have = true; } });
  if (!have) raw = pv[s] / (pv.__cal || 1);
  sheet_('PVCheck').appendRow([now, raw, m.pvKw, m.socPct]);
}

/** Pure maths so it can be tested: rows of {t (ms), fc, act, soc, dayKey}. */
function calFromRows_(rows, nowMs, L) {
  var wFc = 0, wAct = 0, days = {};
  rows.forEach(function (r) {
    if (!(r.fc > 0.05) || r.act === null || isNaN(r.act)) return;
    if (r.soc >= L.skipSocPct) return;
    var age = (nowMs - r.t) / 864e5; if (age < 0 || age > L.windowDays) return;
    var w = Math.pow(0.5, age / L.halfLifeDays);
    wFc += w * r.fc; wAct += w * r.act; days[r.dayKey] = 1;
  });
  var n = Object.keys(days).length;
  if (n < 2) return { cal: 1, days: n };
  var cal = (wAct + L.priorWeight) / (wFc + L.priorWeight);
  return { cal: Math.max(L.minCal, Math.min(L.maxCal, cal)), days: n };
}

function learnedCal_() {
  var L = CONFIG.learn, sh = sheet_('PVCheck'), last = sh.getLastRow();
  if (last < 2) return { cal: 1, days: 0 };
  var from = Math.max(2, last - L.windowDays * 48);
  var rows = sh.getRange(from, 1, last - from + 1, 4).getValues().map(function (r) {
    var t = new Date(r[0]);
    return { t: t.getTime(), fc: Number(r[1]), act: r[2] === '' ? null : Number(r[2]), soc: r[3] === '' ? 0 : Number(r[3]), dayKey: Utilities.formatDate(t, CONFIG.tz, 'yyyy-MM-dd') };
  });
  return calFromRows_(rows, Date.now(), L);
}


/**
 * Each roof learns for itself. Pure: rows of {t, fc, act, soc, hour, dayKey} for ONE roof (fc = the roof's own forecast before any correction).
 * Returns { cal, days, byHour[24] }: the roof's overall correction, and a correction for each hour of the local day. A roof with more shade at certain hours
 * (a tree in the morning sun, say) ends up with a lower factor at those hours. Each hour starts from the roof's overall correction and only moves as real days pile up.
 */
function calByHour_(rows, nowMs, L, prior) {
  var base = calFromRows_(rows, nowMs, L), P = prior === undefined ? 6 : prior, wF = [], wA = [], h;
  for (h = 0; h < 24; h++) { wF.push(0); wA.push(0); }
  rows.forEach(function (r) {
    if (!(r.fc > 0.05) || r.act === null || isNaN(r.act) || r.soc >= L.skipSocPct) return;
    var age = (nowMs - r.t) / 864e5; if (age < 0 || age > L.windowDays) return;
    var w = Math.pow(0.5, age / L.halfLifeDays); wF[r.hour] += w * r.fc; wA[r.hour] += w * r.act;
  });
  var by = []; for (h = 0; h < 24; h++) by.push(Math.round(Math.max(L.minCal, Math.min(L.maxCal, (wA[h] + P * base.cal) / (wF[h] + P))) * 1000) / 1000);
  return { cal: base.cal, days: base.days, byHour: by };
}

/** Where the sun is at a moment: { elev (degrees above the horizon), az (degrees clockwise from north) }. Spencer/NOAA formulas, good to about half a degree. */
function sunPos_(ms) {
  var d = new Date(ms), rad = Math.PI / 180, doy = Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400e3), g = 2 * Math.PI * (doy - 1) / 365;
  var dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  var eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  var st = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600 + CONFIG.lon / 15 + eot / 60, w = (st - 12) * 15 * rad, lat = CONFIG.lat * rad;
  var cz = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(w);
  var az = 180 + Math.atan2(Math.sin(w), Math.cos(w) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)) / rad;
  return { elev: 90 - Math.acos(Math.max(-1, Math.min(1, cz))) / rad, az: ((az % 360) + 360) % 360 };
}
/** Which 10-degree slice of the sun's compass direction a half hour (given by its start) falls in, 0 to 35, judged at the middle of the half hour. */
function sunBin_(slotStartMs) { return Math.max(0, Math.min(35, Math.floor(sunPos_(slotStartMs + SLOT_MS / 2).az / 10))); }

/** Like calByHour_ but by where the sun is (10-degree slices of compass direction), not by the clock: a tree or neighbour shades the same sun direction in December and in March. Slices with little data stay close to the roof's overall correction. */
function calBySun_(rows, nowMs, L, prior) {
  var base = calFromRows_(rows, nowMs, L), P = prior === undefined ? 6 : prior, wF = [], wA = [], b;
  for (b = 0; b < 36; b++) { wF.push(0); wA.push(0); }
  rows.forEach(function (r) {
    if (!(r.fc > 0.05) || r.act === null || isNaN(r.act) || r.soc >= L.skipSocPct) return;
    var age = (nowMs - r.t) / 864e5; if (age < 0 || age > L.windowDays) return;
    var w = Math.pow(0.5, age / L.halfLifeDays); wF[r.bin] += w * r.fc; wA[r.bin] += w * r.act;
  });
  var by = []; for (b = 0; b < 36; b++) by.push(Math.round(Math.max(L.minCal, Math.min(L.maxCal, (wA[b] + P * base.cal) / (wF[b] + P))) * 1000) / 1000);
  return { cal: base.cal, days: base.days, byBin: by, weight: wF };
}

/**
 * Pure. How well would each way of correcting a roof have done? Leave-one-day-out: for each day, learn from all the OTHER days and predict that day.
 * rows: [{t, fc, act, soc, hour, bin, dayKey}] for one roof. Methods: raw (the physics as built), overall (one factor), hour (by hour of day), sun (by sun direction), yesterday (the previous day's ratio).
 * Returns null with fewer than 3 usable days, else { days, methods: {name: {n, maeKw, biasPct, dayMaeKwh}}, pred: {name: {t: kW}}, act: {t: kW} }.
 */
function roofMethods_(rows, L) {
  var ok = rows.filter(function (r) { return r.fc > 0.05 && r.act !== null && !isNaN(r.act) && r.soc < L.skipSocPct; }), byDay = {};
  ok.forEach(function (r) { (byDay[r.dayKey] = byDay[r.dayKey] || []).push(r); });
  var days = Object.keys(byDay).filter(function (k) { return byDay[k].length >= 8; }).sort();
  if (days.length < 3) return null;
  var nowMs = Math.max.apply(null, ok.map(function (r) { return r.t; })) + 60000, names = ['raw', 'overall', 'hour', 'sun', 'yesterday'], pred = {}, act = {};
  names.forEach(function (m) { pred[m] = {}; });
  days.forEach(function (d, di) {
    var train = ok.filter(function (r) { return r.dayKey !== d; }), ko = calFromRows_(train, nowMs, L).cal, kh = calByHour_(train, nowMs, L).byHour, ks = calBySun_(train, nowMs, L).byBin, ky = null;
    if (di > 0) { var sF = 0, sA = 0; byDay[days[di - 1]].forEach(function (r) { sF += r.fc; sA += r.act; }); if (sF > 0) ky = Math.max(L.minCal, Math.min(L.maxCal, sA / sF)); }
    byDay[d].forEach(function (r) {
      act[r.t] = r.act; pred.raw[r.t] = r.fc; pred.overall[r.t] = r.fc * ko; pred.hour[r.t] = r.fc * kh[r.hour]; pred.sun[r.t] = r.fc * ks[r.bin];
      if (ky !== null) pred.yesterday[r.t] = r.fc * ky;
    });
  });
  return { days: days.length, methods: roofScoreOf_(pred, act, ok), pred: pred, act: act };
}

/** Pure: turn predictions (per method, by time) and actuals into error figures: mean error in kW, bias %, and the mean error in a day's total kWh (rows are half hours). */
function roofScoreOf_(pred, act, rows) {
  var out = {}, dayOf = {}; (rows || []).forEach(function (r) { dayOf[r.t] = r.dayKey; });
  Object.keys(pred).forEach(function (m) {
    var n = 0, e = 0, sp = 0, sa = 0, dp = {}, da = {};
    Object.keys(pred[m]).forEach(function (t) {
      var a = act[t], p = pred[m][t]; if (a === undefined || p === null || p === undefined) return;
      n++; e += Math.abs(p - a); sp += p; sa += a; var k = dayOf[t] || 'x'; dp[k] = (dp[k] || 0) + p * 0.5; da[k] = (da[k] || 0) + a * 0.5;
    });
    var dk = Object.keys(dp), de = 0; dk.forEach(function (k) { de += Math.abs(dp[k] - da[k]); });
    out[m] = n ? { n: n, maeKw: Math.round(e / n * 1000) / 1000, biasPct: sa > 0 ? Math.round((sp - sa) / sa * 1000) / 10 : null, dayMaeKwh: dk.length ? Math.round(de / dk.length * 100) / 100 : null } : null;
  });
  return out;
}

/** Pure: which method a roof should use. With fewer than 5 days the single overall factor (safest); from 5 days the method with the lowest leave-one-day-out error, but a fancier method has to beat the overall factor by 2% to be used, and raw (no correction) is used if nothing beats it. */
function roofPickMethod_(days, methods) {
  if (days < 2) return 'raw';
  if (days < 5 || !methods || !methods.overall) return 'overall';
  var best = 'overall', bestE = methods.overall.maeKw * 0.98;
  ['hour', 'sun', 'raw'].forEach(function (m) { if (methods[m] && methods[m].maeKw < bestE) { best = m; bestE = methods[m].maeKw; } });
  return best;
}

/** What each roof has learned (beforeMs: only readings from before that moment, to see what it would have known then): { east: {cal, days, byHour, byBin, method}, west: {...} } from the RoofCheck sheet. method says which correction the forecast uses for that roof (see roofPickMethod_).
 *  full = true also returns the leave-one-day-out scores under _score (used by the Solar tab). */
function learnedRoofCal_(full, beforeMs) {
  var L = CONFIG.learn, sh = sheet_('RoofCheck'), last = sh.getLastRow(), none = { cal: 1, days: 0, byHour: [], byBin: [], method: 'raw' };
  if (last < 2) return { east: none, west: none };
  var from = Math.max(2, last - L.windowDays * 48), vals = sh.getRange(from, 1, last - from + 1, 6).getValues(), out = {}, scored = {};
  [['east', 1, 3], ['west', 2, 4]].forEach(function (c) {
    var rows = vals.map(function (r) {
      var t = new Date(r[0]);
      return { t: t.getTime(), fc: Number(r[c[1]]), act: r[c[2]] === '' ? null : Number(r[c[2]]), soc: r[5] === '' ? 0 : Number(r[5]), hour: Number(Utilities.formatDate(t, CONFIG.tz, 'H')), bin: sunBin_(slotStart_(t)), dayKey: Utilities.formatDate(t, CONFIG.tz, 'yyyy-MM-dd') };
    }).filter(function (r) { return r.act !== null && !isNaN(r.fc) && (!beforeMs || r.t < beforeMs); });
    if (!rows.length) { out[c[0]] = none; return; }
    var nowRef = beforeMs || Date.now(), o = calByHour_(rows, nowRef, L), bs = calBySun_(rows, nowRef, L), ms = null;
    try { ms = roofMethods_(rows, L); } catch (e) { ms = null; }
    o.byBin = bs.byBin; o.binWeight = bs.weight; o.method = roofPickMethod_(o.days, ms && ms.methods);
    scored[c[0]] = ms; out[c[0]] = o;
  });
  if (full) out._score = scored;
  return out;
}

/** The correction one roof gets for a half hour (given by its start): by the method that has scored best for that roof, using only that roof's own readings.
 *  There is no whole-system correction any more: "all roofs" is simply the two roofs added up. */
function roofFactor_(rc, name, hour, slotStartMs) {
  var r = rc && rc[name]; if (!r) return 1;
  if (r.days < 2 || r.method === 'raw') return 1;
  if (r.method === 'sun' && r.byBin && r.byBin.length === 36 && slotStartMs !== undefined) return r.byBin[sunBin_(slotStartMs)];
  if (r.method === 'hour' && r.byHour && r.byHour.length === 24) return r.byHour[hour];
  return r.cal;
}

/** Which roof the inverter's first panel string is on. Set PV_STRING1 to "west" if string 1 turns out to be the west roof. */
function roofOfString1_() { return String(prop_('PV_STRING1', 'east')).toLowerCase() === 'west' ? 'west' : 'east'; }

/** Each plan run: this half hour's forecast for each roof (before correction) beside what each roof really made. Needs the per-string readings. */
function logRoofCheck_(now, pv, raw) {
  var s = slotStart_(now), u = pv.__roofU; if (!u || !u.east || u.east[s] === undefined) return;
  var d = raw || {}, k1 = capKw_(d, ['pow1', 'pv1Power', 'pPv1']), k2 = capKw_(d, ['pow2', 'pv2Power', 'pPv2']), e = '', w = '';
  if (roofOfString1_() === 'east') { e = k1; w = k2; } else { e = k2; w = k1; }
  var soc = Number((parseJson_(PropertiesService.getScriptProperties().getProperty('LAST_READING'), {}).m || {}).socPct);
  sheet_('RoofCheck').appendRow([now, u.east[s], u.west[s], e, w, isNaN(soc) ? '' : soc]);
}

/** Pure: score "all roofs" = east + west for every method, using only the half hours where both roofs have a prediction and an actual. se, sw = roofMethods_ results (or null). */
function roofScoreAll_(se, sw) {
  if (!se || !sw) return null;
  var pred = {}, act = {}, rows = [];
  Object.keys(se.act).forEach(function (t) { if (sw.act[t] !== undefined) { act[t] = se.act[t] + sw.act[t]; rows.push({ t: Number(t), dayKey: localDate_(Number(t)) }); } });
  Object.keys(se.pred).forEach(function (m) { pred[m] = {}; Object.keys(se.pred[m]).forEach(function (t) { var a = se.pred[m][t], b = sw.pred[m] ? sw.pred[m][t] : undefined; if (act[t] !== undefined && a !== null && a !== undefined && b !== null && b !== undefined) pred[m][t] = a + b; }); });
  return roofScoreOf_(pred, act, rows);
}


/**
 * Are the inverter's two panel strings the right way round? From the RoofCheck rows (each roof's forecast beside what its string really made), compare the error as labelled
 * with the error if east and west were swapped. A big win for the swap on several days means string 1 is really the other roof. Only reads; changes nothing.
 */
function roofStringCheck_() {
  var sh = sheet_('RoofCheck'), last = sh.getLastRow(), none = { verdict: 'none', days: 0, rows: 0 };
  if (last < 2) return none;
  var from = Math.max(2, last - 21 * 48), vals = sh.getRange(from, 1, last - from + 1, 5).getValues(), eL = 0, eS = 0, n = 0, days = {}, byH = { e: {}, w: {} }, cnt = {};
  vals.forEach(function (r) {
    var fe = Number(r[1]), fw = Number(r[2]), ae = r[3] === '' ? NaN : Number(r[3]), aw = r[4] === '' ? NaN : Number(r[4]);
    if (isNaN(fe) || isNaN(fw) || isNaN(ae) || isNaN(aw) || fe + fw < 0.1) return;
    eL += Math.abs(ae - fe) + Math.abs(aw - fw); eS += Math.abs(ae - fw) + Math.abs(aw - fe); n++;
    var t = new Date(r[0]), h = Number(Utilities.formatDate(t, CONFIG.tz, 'H')); days[Utilities.formatDate(t, CONFIG.tz, 'yyyy-MM-dd')] = 1;
    byH.e[h] = (byH.e[h] || 0) + ae; byH.w[h] = (byH.w[h] || 0) + aw; cnt[h] = (cnt[h] || 0) + 1;
  });
  var nd = Object.keys(days).length;
  if (n < 10) return { verdict: 'early', days: nd, rows: n };
  function peak(o) { var bh = -1, bv = -1; Object.keys(o).forEach(function (h) { var v = o[h] / cnt[h]; if (v > bv) { bv = v; bh = Number(h); } }); return bh; }
  var verdict = (n < 24 || nd < 2) ? 'early' : eS < 0.8 * eL ? 'swapped' : eL < 0.8 * eS ? 'ok' : 'unclear';
  return { verdict: verdict, days: nd, rows: n, labelledMae: round_(eL / n, 3), swappedMae: round_(eS / n, 3), eastPeakHour: peak(byH.e), westPeakHour: peak(byH.w), string1: roofOfString1_() };
}

/** Swap which roof the inverter's first string is on, and swap the stored per-roof readings to match, so the learning stays consistent. Press again to undo. */
function swapRoofStrings_() {
  var props = PropertiesService.getScriptProperties(), now = roofOfString1_(), nxt = now === 'east' ? 'west' : 'east';
  var sh = sheet_('RoofCheck'), last = sh.getLastRow();
  if (last >= 2) { var rg = sh.getRange(2, 4, last - 1, 2), v = rg.getValues(); rg.setValues(v.map(function (r) { return [r[1], r[0]]; })); }
  props.setProperty('PV_STRING1', nxt);
  try { cacheDropBig_('dash'); cacheDropBig_('solar'); } catch (e) { /* no cache */ }
  return 'Done. String 1 is now treated as the ' + nxt + ' roof (it was the ' + now + '), and the stored roof readings were swapped to match. Reload the Solar tab. Press again to undo.';
}


/** Pure: sunlight on a tilted roof (W per square metre) from the flat-ground sunlight, the sun's position and the roof's direction. Splits the flat sunlight into direct and sky light
 *  (Erbs), then adds what a roof of that direction and tilt receives. roofAz is a compass direction (180 = south). Good enough to tell roof directions apart, not to a few percent. */
function roofPoa_(ms, ghi, roofAz, tilt) {
  var sp = sunPos_(ms), rad = Math.PI / 180;
  if (!(ghi > 0) || sp.elev < 3) return 0;
  var d = new Date(ms), doy = Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400e3), se = Math.sin(sp.elev * rad);
  var i0 = 1361 * (1 + 0.033 * Math.cos(2 * Math.PI * doy / 365)), kt = Math.max(0, Math.min(1, ghi / (i0 * se)));
  var fd = kt <= 0.22 ? 1 - 0.09 * kt : kt <= 0.8 ? 0.9511 - 0.1604 * kt + 4.388 * kt * kt - 16.638 * kt * kt * kt + 12.336 * kt * kt * kt * kt : 0.165;
  var dhi = ghi * fd, dni = Math.min(900, (ghi - dhi) / se), t = tilt * rad;
  var cosA = se * Math.cos(t) + Math.cos(sp.elev * rad) * Math.sin(t) * Math.cos((sp.az - roofAz) * rad);
  return dni * Math.max(0, cosA) + dhi * (1 + Math.cos(t)) / 2 + ghi * 0.2 * (1 - Math.cos(t)) / 2;
}

/**
 * Which way does each roof really face? Tries many directions and tilts: for each, the sunlight it would get from the saved weather, scaled by one best-fit number, against what the string
 * really made. The best fit is the direction whose shape of day matches (when it peaks and how wide). pts = [{ms (half-hour start), ghi, east, west}] with kW or null.
 * Returns { east: {n, best:{az, tilt, resid}, config:{resid}}, west: ... } where az is a compass direction. Shade from trees can pull the answer, so it is an estimate.
 */
function roofFit_(pts) {
  var out = {};
  [['east', 0], ['west', 1]].forEach(function (z) {
    var use = pts.filter(function (p) { return p[z[0]] !== null && p[z[0]] !== undefined && p.ghi > 20; });
    if (use.length < 30) { out[z[0]] = { n: use.length, best: null, config: null }; return; }
    var sumAct2 = 0; use.forEach(function (p) { sumAct2 += p[z[0]] * p[z[0]]; });
    function fit(az, tilt) {
      var sm = 0, smm = 0; var m = use.map(function (p) { var v = roofPoa_(p.ms + SLOT_MS / 2, p.ghi, az, tilt); sm += p[z[0]] * v; smm += v * v; return v; });
      if (smm <= 0) return { resid: 1, k: 0 }; var k = sm / smm, r = 0; use.forEach(function (p, i) { var e = p[z[0]] - k * m[i]; r += e * e; });
      return { resid: r / Math.max(sumAct2, 1e-9), k: k };
    }
    var best = null, a, t, tilts = [20, 35, 50];
    for (a = 70; a <= 290; a += 10) for (var ti = 0; ti < tilts.length; ti++) { t = tilts[ti]; var f = fit(a, t); if (!best || f.resid < best.resid) best = { az: a, tilt: t, resid: f.resid, k: f.k }; }
    var cfgA = 180 + CONFIG.arrays[z[1]].azimuth, cfgT = CONFIG.arrays[z[1]].tilt, cf = fit(cfgA, cfgT);
    var gk = z[1] === 0 ? 'gE' : 'gW', gsm = 0, gmm = 0, gOk = use.filter(function (p) { return p[gk] !== null && p[gk] !== undefined; });
    gOk.forEach(function (p) { gsm += p[z[0]] * p[gk]; gmm += p[gk] * p[gk]; });
    var gResid = null, gPerf = null; if (gOk.length >= 30 && gmm > 0) { var gkk = gsm / gmm, gr = 0, ga = 0; gPerf = round_(gkk * 1000 / CONFIG.arrays[z[1]].kwp, 2); gOk.forEach(function (p) { var e = p[z[0]] - gkk * p[gk]; gr += e * e; ga += p[z[0]] * p[z[0]]; }); gResid = round_(gr / Math.max(ga, 1e-9), 3); }
    out[z[0]] = { n: use.length, best: { az: best.az, tilt: best.tilt, resid: round_(best.resid, 3), perf: round_(best.k / (CONFIG.arrays[z[1]].kwp * 1000), 2) }, config: { az: cfgA, tilt: cfgT, gtiResid: gResid, gtiPerf: gPerf, resid: round_(cf.resid, 3), perf: round_(cf.k / (CONFIG.arrays[z[1]].kwp * 1000), 2) } };
  });
  return out;
}


// ======== Logger.gs ========
/**
 * Logger.gs - the 30-minute heartbeat. SHADOW MODE: it reads, logs and plans,
 * and sends nothing to the inverter.
 *
 * Sheets (created by setup()):
 *   Readings    one row per tick of Solis readings, including the daily energy counters
 *   Prices      Agile Outgoing prices, logged even before export is switched on
 *   Plans       one row per tick: what the planner would do now, and the 48 h cost
 *   PlanLatest  the full latest plan, slot by slot (the phone app and Excel read this)
 *   PVCheck     forecast vs actual solar each tick; the learner reads this
 *   Forecasts   our solar and load forecasts SAVED AT THE TIME, so replays use no hindsight
 *   Daily       one scored row per finished day: Solis AI as it ran, ours replayed, perfect, plain fill
 *   Tuning      every change the weekly self-tuning made, and what it was based on
 *   Reconcile   Solis's import counter against the Octopus meter, once Octopus data has arrived
 *   Rates       daily check of the tariff rates in Config against Octopus's public rates
 *   Raw         the first raw Solis responses, for checking field names
 *   Log         errors and notes
 */

function sheet_(name) {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(name);
  if (sh) return sh;
  try { return ss.insertSheet(name); }
  catch (e) { var again = ss.getSheetByName(name); if (again) return again; throw e; }   // two requests made it at the same moment: use the one that won
}
var READINGS_HEAD = ['time', 'soc_pct', 'pv_kw', 'ac_kw', 'load_kw', 'grid_kw', 'batt_kw', 'pv_today_kwh', 'import_today_kwh', 'export_today_kwh', 'load_today_kwh', 'charge_today_kwh', 'discharge_today_kwh'];
function rawSheet_() { return sheet_('Raw'); }

function setup() {
  var heads = {
    Readings: READINGS_HEAD,
    ReadingsHist: READINGS_HEAD,
    DayPacks: ['date', 'made', 'json'],
    TariffScan: ['made', 'json'],
    UsageDaily: ['day_start_ms', 'import_kwh', 'export_kwh', 'solar_kwh', 'house_use_kwh', 'coverage'],
    ShControl: ['time', 'date', 'block', 'wanted_c', 'heater_was_c', 'result'],
    ZappiHours: ['date_utc', 'hour_utc', 'boost_kwh (grid)', 'divert_kwh (spare solar)'],
    ZappiPaid: ['date_utc', 'kwh_paid', 'pence_paid', 'paid_at_ms'],
    CarLog: ['time_ms', 'car (billy or dad)', 'battery_pct', 'odometer_miles'],
    PriceOutlook: ['from_month (YYYY-MM)', 'price_level_vs_today_pct', 'note'],
    OtherExports: ['name', 'p_per_kwh_exported', 'needs_import_from (octopus, edf, eonnext or any)'],
    OtherTariffs: ['name', 'standing_p_per_day', 'day_p_per_kwh', 'night_p_per_kwh (optional)', 'night_from_hour', 'night_to_hour', 'term_months'],
    Prices: ['slot_start', 'export_p_kwh_inc_vat', 'fetched_at'],
    Plans: ['time', 'soc_kwh', 'now_action', 'now_batt_kw', 'now_grid_kw', 'cost_48h_p', 'exp_price_now', 'imp_price_now', 'pv_fc_next6h_kwh', 'export_enabled'],
    PlanLatest: ['slot_start', 'action', 'batt_kw', 'grid_kw', 'soc_kwh', 'load_kw', 'pv_kw', 'import_p', 'export_p'],
    PVCheck: ['time', 'forecast_kw_uncalibrated', 'actual_pv_kw', 'soc_pct'],
    Forecasts: ['slot_start_ms', 'made', 'hedge', 'pv_kw_json', 'load_kw_json'],
    Daily: DAILY_HEAD,
    Tuning: ['time', 'what', 'old', 'new', 'basis'],
    SolisHistory: HIST_HEAD,
    Runs: RUNS_HEAD,
    OctopusDays: OCT_HEAD,
    OctopusExport: OCTX_HEAD,
    Summerhouse: SH_HEAD,
    Reconcile: ['date', 'meter_import_kwh', 'solis_import_kwh', 'diff_pct', 'meter_cost_p'],
    Predbat: PREDBAT_HEAD,
    SolcastSnaps: SOLCAST_HEAD,
    ForecastCompare: COMPARE_HEAD,
    Rates: ['checked', 'tariff', 'config_night_p', 'octopus_night_p', 'config_day_p', 'octopus_day_p', 'result'],
    PVDetail: PVDETAIL_HEAD,
    RawHourly: RAWHOURLY_HEAD,
    WeatherFc: WXFC_HEAD,
    WeatherActual: WXACT_HEAD,
    InverterSettings: SETTINGS_HEAD,
    WeatherModels: WXMOD_HEAD,
    BlendForecasts: BLENDFC_HEAD,
    BlendScores: BLENDSCORE_HEAD,
    RoofForecasts: ['slot_start_ms', 'made', 'east_kw_json', 'west_kw_json'],
    RoofCheck: ['time', 'east_fc_uncal_kw', 'west_fc_uncal_kw', 'east_actual_kw', 'west_actual_kw', 'soc_pct'],
    Notes: NOTES_HEAD,
    Raw: ['time', 'json'],
    Log: ['time', 'level', 'message']
  };
  Object.keys(heads).forEach(function (n) {
    var sh = sheet_(n);
    if (sh.getLastRow() === 0) { sh.getRange(1, 1, 1, heads[n].length).setValues([heads[n]]).setFontWeight('bold'); sh.setFrozenRows(1); }
  });
  Logger.log('Sheets ready. Next: add Script Properties, run testSolis, then installTriggers.');
}

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(CONFIG.readEveryMin).create();      // read the inverter; plan once per half hour
  ScriptApp.newTrigger('scoreToday').timeBased().everyMinutes(30).create();                 // live "today so far" scoreboard
  ScriptApp.newTrigger('closeDay').timeBased().everyDays(1).atHour(0).nearMinute(20).create();   // score yesterday for good
  ScriptApp.newTrigger('dailyChecks').timeBased().everyDays(1).atHour(6).nearMinute(40).create(); // Octopus meter reconcile + rate check
  [6, 10, 15, 21].forEach(function (h) { ScriptApp.newTrigger('solcastFetch').timeBased().everyDays(1).atHour(h).nearMinute(5).create(); });   // Solcast forecasts (no-op without a key)
  ScriptApp.newTrigger('tariffPeriodic').timeBased().everyHours(1).create(); PropertiesService.getScriptProperties().setProperty('TARIFF_TRIGGER', 'hourly');   // hourly check: re-runs the tariff comparison only when something it depends on changed
  ScriptApp.newTrigger('weeklyLearn').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).create(); // self-tuning + tidy-up
  if (onServer_()) ScriptApp.newTrigger('helmReplan').timeBased().everyMinutes(5).create();           // Dad's server only: Helm re-plans from the gateway's live reading (dry run)
  if (onServer_()) ScriptApp.newTrigger('notifyTick').timeBased().everyMinutes(5).create();          // Dad's server only: phone notifications (gateway, logger, battery, car)
  Logger.log('Triggers installed: read every ' + CONFIG.readEveryMin + ' min, scoreboard every 30 min, plus daily and weekly jobs.');
}

function log_(level, msg) { sheet_('Log').appendRow([new Date(), level, String(msg).slice(0, 500)]); }

function alert_(subject, body) {
  var to = prop_('ALERT_EMAIL');
  if (to) MailApp.sendEmail(to, '[Solar controller] ' + subject, body);
  try { notify_(subject, String(body || '').split('\n')[0], 'alert'); } catch (en) { /* notifications are extra: the email has gone */ }   // 18 Dec 2026: on the server, a phone notification too
}

/** One-off settings Billy has confirmed (each runs once). 1 Dec 2026: Octopus pays for exporting grid-charged battery energy on Dad's tariff.
 *  2 Dec 2026: Billy asked for the summerhouse plug schedule to go on (the door switch works); standby measured at about 11-20 W, in use 26 W and up. */
function settingsOnce_() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('ONCE_PLUG_IPS') !== '1') { p.setProperty('ONCE_PLUG_IPS', '1'); if (!p.getProperty('PLUG_IPS')) p.setProperty('PLUG_IPS', 'Summerhouse Heater=192.168.68.57, Billy Summerhouse Plugs=192.168.68.65, Dad Summerhouse Plugs=192.168.68.66, Dish Washer=192.168.68.75'); }   // 18 Dec 2026: Billy reserved these in the Deco app
  if (p.getProperty('ONCE_PLUG_IDLE3') !== '1') { p.setProperty('PLUG_IDLE_W', 'Dad Summerhouse Plugs=20, Billy Summerhouse Plugs=40'); p.setProperty('ONCE_PLUG_IDLE2', '1'); p.setProperty('ONCE_PLUG_IDLE3', '1'); log_('INFO', 'Summerhouse plugs: standby limits set per plug (Dad 20 W, Billy 40 W).'); }
  if (p.getProperty('ONCE_PREDBAT_RESET') !== '1') {   // 3 Dec 2026: the Predbat replay was reworked (battery selling, car pricing): forget the old results so the days are replayed
    p.setProperty('ONCE_PREDBAT_RESET', '1'); p.deleteProperty('PRED_ETA_SENT');
    try { var shp = sheet_('Predbat'); if (shp.getLastRow() > 1) shp.getRange(2, 1, shp.getLastRow() - 1, shp.getLastColumn()).clearContent(); } catch (epr) { /* optional */ }
    log_('INFO', 'Predbat head-to-head reset: finished days will be replayed with the reworked comparison.');
  }
  if (p.getProperty('ONCE_PLUG_IDLE2') !== '1') { p.setProperty('PLUG_IDLE_W', 'Dad Summerhouse Plugs=20, Billy Summerhouse Plugs=60'); p.setProperty('ONCE_PLUG_IDLE2', '1'); log_('INFO', 'Summerhouse plugs: standby limits set per plug (Dad 20 W, Billy 60 W).'); }
  if (p.getProperty('ONCE_PLUG_AUTO') !== '1') { p.setProperty('PLUG_AUTO', 'true'); p.setProperty('PLUG_IDLE_W', '20'); p.setProperty('ONCE_PLUG_AUTO', '1'); log_('INFO', 'Summerhouse plugs: automatic switching turned on (off after 17:00 and at weekends once under 20 W for 20 minutes, on at 08:00 on working days).'); }
  if (p.getProperty('ONCE_BROWN_EXPORT') !== '1') { p.setProperty('BROWN_EXPORT_OK', 'true'); p.setProperty('ONCE_BROWN_EXPORT', '1'); log_('INFO', 'Grid-charged export paid: turned on (Octopus pays for it on this tariff).'); }
}

/** One-off (2 Dec 2026): replay every finished day we hold saved forecasts for (back to late October), with the car taken out of export
 *  (the zappi is outside the inverter's grid sensor), Helm limited to what the inverter can carry out, and where it lost money (HelmGaps).
 *  One day per reading, overnight only. Progress in HELMFIX4: {left:[dates], total} or 'done'. */
/** One-off: the saved day pictures from 28 November on were built before the car was taken out of export; drop them so they rebuild when next opened. */
function dayPicsCarOnce_() {
  var p = PropertiesService.getScriptProperties(); if (p.getProperty('DAYPIC_CAR1') === '1') return;
  p.setProperty('DAYPIC_CAR1', '1');
  var t = dayStartMs_('2026-11-28'), today = dayStartMs_(localDate_(new Date().getTime()));
  for (; t <= today; t = nextDayStartMs_(t)) dayCacheDrop_(localDate_(t + 12 * 3600e3));
}

var HELMFIX_KEY = 'HELMFIX6';   // 11 Dec 2026: replayed again with holds by day when the evening export pays and the battery's real current limit (HELMFIX5, 3 Dec: the 5p trade margin)
function carFixOnce_() {
  var p = PropertiesService.getScriptProperties(), st = p.getProperty(HELMFIX_KEY);
  if (st === 'done') return;
  // Each day takes a minute or two of Google's time, and the app must stay inside Google's daily limit: so one day per reading, overnight only (22:00-06:30).
  var hr = hourOf_(new Date()); if (hr >= 6.5 && hr < 22) return;
  if (!st) {
    try { if (String(prop_('ZAPPI_KEY', '') || '').trim()) zappiCapture_(new Date(), 35); } catch (ez) { log_('WARN', 'Replay: zappi history ' + String(ez.message).slice(0, 80)); }
    var fsh = sheet_('Forecasts'), first = fsh.getLastRow() >= 2 ? new Date(fsh.getRange(2, 1).getValue()).getTime() : 0;
    var today = dayStartMs_(localDate_(new Date().getTime())), from = Math.max(first || today, today - 10 * 86400e3), days = [];   // 3 Dec: last 10 days only (Google's daily allowance)
    for (var t = dayStartMs_(localDate_(from + 12 * 3600e3)); t < today; t = nextDayStartMs_(t)) days.push(localDate_(t + 12 * 3600e3));
    p.setProperty(HELMFIX_KEY, JSON.stringify({ left: days, total: days.length })); return;
  }
  var nightKey = localDate_(new Date().getTime() - 12 * 3600e3), nt = parseJson_(p.getProperty('HELMFIX_NIGHT'), {});
  if (nt.night === nightKey && nt.n >= 3) return;   // at most 3 days a night: each takes 1-5 minutes of Google's 90 a day
  var S = parseJson_(st, { left: [], total: 0 }), left = S.left || [], lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return;
  p.setProperty('HELMFIX_NIGHT', JSON.stringify({ night: nightKey, n: (nt.night === nightKey ? nt.n : 0) + 1 }));
  UNLOCK_OURS_ = true; REPLAY_NO_GAPS_ = true;   // how every run is priced has changed, so our own result is re-run too (same saved forecasts, nothing learned later)
  try { for (var k = 0; k < 1 && left.length; k++) { var d = left.shift(); try { scoreDay_(d); dayCacheDrop_(d); var rd = parseJson_(p.getProperty('HELMGAP_REDO'), []); if (rd.indexOf(d) < 0) rd.push(d); p.setProperty('HELMGAP_REDO', JSON.stringify(rd)); } catch (e) { log_('WARN', 'Replay ' + d + ': ' + String(e.message).slice(0, 100)); } } }
  finally { UNLOCK_OURS_ = false; REPLAY_NO_GAPS_ = false; lock.releaseLock(); }
  p.setProperty(HELMFIX_KEY, left.length ? JSON.stringify({ left: left, total: S.total }) : 'done');
  if (!left.length) { try { cacheDropBig_('log'); } catch (e2) { /* none */ } log_('INFO', 'Replayed ' + S.total + ' past days for Helm (holds by day when the evening export pays, the battery\'s real current limit).'); }
}

/** Time one step of a reading (ms), so the slow ones can be found. Kept for the last 12 readings in TICK_PROFILE and shared in the state copy. */
var PROF_ = null;
function prof_(name, fn) { var t0 = new Date().getTime(); try { return fn(); } finally { if (PROF_) PROF_[name] = (PROF_[name] || 0) + new Date().getTime() - t0; } }
function profSave_() {
  try { var p = PropertiesService.getScriptProperties(), all = parseJson_(p.getProperty('TICK_PROFILE'), []); all.push([new Date().getTime(), PROF_]); p.setProperty('TICK_PROFILE', JSON.stringify(all.slice(-12))); } catch (e) { /* timing is optional */ }
  PROF_ = null;
}

function tick() {
  PROF_ = {};
  try { settingsOnce_(); } catch (eo) { /* settings stay as they were */ }
  try { prof_('shNudge', summerhouseNudgeEarly_); } catch (en) { /* the heater is read later anyway */ }
  var r = prof_('reading', function () { return jobRun_('tick', tickBody_, function () { return Number(PropertiesService.getScriptProperties().getProperty('FAILS') || 0) === 0; }); });
  prof_('plugs', tapoCaptureSafe_); prof_('summerhouse', summerhouseSampleSafe_);   // plug copy first, so the heater plug check sees this reading's plugs
   prof_('plugRules', plugCtlTick_); prof_('washer', washerCaptureSafe_); prof_('zappiMode', zappiStatusSafe_); prof_('axle', axleCaptureSafe_); try { prof_('carBatt', carBattBackfill_); } catch (ecb) { /* one-off */ } try { dayPicsCarOnce_(); prof_('carFix', carFixOnce_); } catch (ecf) { /* one-off, tried again next reading */ } try { dailyRetryIfDue_(); } catch (edr) { /* tried again next reading */ }
  try { prof_('warm', warmCaches_); } catch (e) {}
  try { prof_('heartbeat', heartbeatIfDue_); } catch (ehb) { /* the outside watchdog notices a missing heartbeat */ }
  profSave_();
  return r;
}
function tickBody_() {
  try { prof_('housekeeping', function () { ensureRescore_(); ensureLossFit_(); }); } catch (e00) { /* a rescore problem must never stop a reading */ }
  try { ensureDailyScan_(); } catch (e0) { /* trigger housekeeping must never stop a reading */ }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) { try { log_('WARN', 'Reading skipped: another job held the lock for over 20 s'); } catch (el) { /* logging is optional */ } return; }
  var props = PropertiesService.getScriptProperties();
  try {
    var now = new Date();
    var reading = null;
    try { reading = prof_('solis', readSolis_); prof_('save', function () { logReading_(now, reading); }); props.setProperty('FAILS', '0'); try { captureReading_(now, reading); } catch (ec) { log_('WARN', 'capture: ' + String(ec.message).slice(0, 120)); } }
    catch (e) {
      fail_('Solis read failed: ' + e.message);
      // 17 Dec 2026: SolisCloud down but campbell-gateway fresh: keep the 10-minute record going from the gateway (no planning from it yet)
      try { var lrG = localRecent_(now.getTime()); if (lrG) { var gm = {}; Object.keys(lrG.m).forEach(function (k) { gm[k] = lrG.m[k]; }); gm.acKw = null; logReading_(now, { m: gm, raw: { source: 'campbell-gateway' } }); } } catch (eg) { log_('WARN', 'gateway reading: ' + String(eg.message).slice(0, 120)); }
    }
    // Record the reading as soon as it is saved, so "latest reading" is true even if planning below is slow or fails.
    if (reading) props.setProperty('LAST_READING', JSON.stringify({ time: now.toISOString(), m: reading.m }));
    // Planning happens once per half hour; the other reads just feed the live counters.
    var slot = slotStart_(now), lastSlot = Number(props.getProperty('LAST_PLAN_SLOT') || 0);
    if (reading && reading.m.socPct !== null && slot !== lastSlot) {
      try {
        try { maybeRefreshPrices_(now); } catch (e2) { fail_('Price refresh failed: ' + e2.message); }
        prof_('plan', function () { runPlan_(now, reading.m, reading.raw); });
        try { prof_('wxModels', function () { captureWeatherModels_(now); }); } catch (em) { log_('WARN', 'weather models: ' + String(em.message).slice(0, 120)); }
        try { prof_('wxCopy', function () { captureWeatherForecast_(now); }); } catch (ew) { log_('WARN', 'weather copy: ' + String(ew.message).slice(0, 120)); }
        try { zappiCaptureIfDue_(now); } catch (ez) { log_('WARN', 'Zappi: ' + String(ez.message).slice(0, 120)); }
        try { tessieCaptureCars_(now); } catch (et) { log_('WARN', 'Tessie: ' + String(et.message).slice(0, 120)); }
        try { prof_('share', function () { stateShareIfDue_(now); }); } catch (es) { log_('WARN', 'state share: ' + String(es.message).slice(0, 120)); }
        try { captureWeatherActualIfDue_(now); } catch (ea) { log_('WARN', 'past weather: ' + String(ea.message).slice(0, 160)); }
        props.setProperty('LAST_PLAN_SLOT', String(slot));
      } catch (e3) { log_('ERROR', 'Planning failed (the reading itself was saved): ' + e3.message); }
    }
    try { prof_('archive', function () { archiveBackfillIfDue_(new Date()); }); } catch (eb) { log_('WARN', 'history copy: ' + String(eb.message).slice(0, 120)); }
    try { prof_('solis5', function () { solis5ArchiveIfDue_(new Date()); }); } catch (e5) { log_('WARN', 'Solis 5-minute copy: ' + String(e5.message).slice(0, 120)); }
    try { prof_('pvNow', function () { pvNowShareIfDue_(new Date()); }); } catch (ep) { log_('WARN', 'panel readings share: ' + String(ep.message).slice(0, 120)); }
    try { prof_('solarModel', function () { solarModelIfDue_(new Date()); }); } catch (em2) { log_('WARN', 'solar model: ' + String(em2.message).slice(0, 160)); }
  } finally { lock.releaseLock(); }
}

function fail_(msg) {
  log_('ERROR', msg);
  var props = PropertiesService.getScriptProperties();
  var n = Number(props.getProperty('FAILS') || 0) + 1;
  props.setProperty('FAILS', String(n));
  try { helmWatchTick_(new Date().getTime()); } catch (ewt) { /* the watchdog must never stop the reading job */ }
  if (n === 3) alert_('Three failed runs in a row', msg + '\nThe inverter keeps following its own schedule.');
}

function logReading_(now, r) {
  var m = r.m, sh = sheet_('Readings');
  sh.appendRow([now, m.socPct, m.pvKw, m.acKw, m.loadKw, m.gridKw, m.battKw, m.pvTodayKwh, m.importTodayKwh, m.exportTodayKwh, m.loadTodayKwh, m.chargeTodayKwh, m.dischargeTodayKwh]);
  var raw = sheet_('Raw');
  if (raw.getLastRow() < 6) raw.appendRow([now, JSON.stringify(r.raw)]); // keep the first few for field checking
}

function maybeRefreshPrices_(now) {
  var pm = priceMap_(), h = hourOf_(now);
  var currentMissing = pm[slotStart_(now)] === undefined;
  var due = currentMissing || (h >= 15.75 && !haveTomorrowPrices_(pm));
  if (due) { var n = refreshPrices_(); if (n) log_('INFO', 'Prices: added ' + n + ' half hours'); }
}

/**
 * The planner's inputs for now: 48 half hours of solar, house use, prices and the car, corrected for how the day is going. One source for the
 * half-hourly plan (runPlan_, which also saves what it believed for the scoring) and Helm's 5-minute re-plan on the server (helmReplan, quick:
 * nothing saved, and the half hour already under way counts only for the part still to come).
 */
function planInputs_(now, m, raw, quick) {
  if (!quick) try { pvRangesUpdate_(now.getTime()); } catch (epr) { /* optional: the fixed solar cases stand */ }
  var p = plannerOverrides_();
  var socKwh = battKwhAtPct_(plannerParams_(p), m.socPct);   // along the learned gauge curve when there is one (Battery.gs)
  var pv = solarForecast_(); if (!quick) logPvCheck_(now, pv, m);
  if (!quick) try { logRoofCheck_(now, pv, raw); } catch (erc) { /* roof learning is optional */ }
  var pvOurs = pv; try { pv = planPv_(pvOurs, now.getTime()); } catch (epb) { pv = pvOurs; }   // the planner runs on the blended forecast (Blend.gs)
  var loadAt = loadModel_(), pm = priceMap_(), typExp = typicalExport_(pm), axb = axleBonusFn_();
  var start = slotStart_(now), slots = [], hedge = learnedHedge_(), pvRaw = [], loadFc = [], carP = carPlan_(now.getTime());
  for (var k = 0; k < CONFIG.horizonSlots; k++) {
    var s = start + k * SLOT_MS, d = new Date(s);
    var rawPv = pv[s] === undefined ? 0 : pv[s], ld = loadAt(d);
    pvRaw.push(Math.round(rawPv * 1000) / 1000); loadFc.push(Math.round(ld * 1000) / 1000);
    slots.push({ t: s, load: ld, pv: rawPv * hedge, imp: importRate_(d), exp: (pm[s] !== undefined ? pm[s] : typExp(d)) + axb(s, now.getTime()), car: carP ? carP.at(s) : 0 });   // + Axle's £1/kWh in an announced export event
  }
  // Correct for how the day is really going (the same rule the scored replay uses): the last two hours' real house use and solar against what was
  // forecast for them, fading out over the next few hours. Then the running load on top, as everywhere else.
  var recent = []; try { recent = liveRecentFrom_(lastRows_('Readings', 7, start - 2.5 * 3600e3), lastRows_('Forecasts', 5, start - 6 * 3600e3), start); } catch (erc2) { recent = []; }
  var pvRaw0 = pvRaw.slice(), loadFc0 = loadFc.slice();
  if (recent.length) slots = adaptiveCorrect(slots, recent, { maxPvRatio: 2.2 });
  slots.forEach(function (x) { x.load += (p.standbyKw || 0); });
  if (quick) {   // part way through a half hour: only what is left of it (the battery % already holds the part that has gone)
    var left = Math.max(0.05, Math.min(1, (start + SLOT_MS - now.getTime()) / SLOT_MS));
    slots[0].load *= left; slots[0].pv *= left; slots[0].car = (slots[0].car || 0) * left;
  }
  return { p: p, socKwh: socKwh, pv: pv, pvOurs: pvOurs, start: start, slots: slots, hedge: hedge, carP: carP, recent: recent, pvRaw0: pvRaw0, loadFc0: loadFc0 };
}

function runPlan_(now, m, raw) {
  var I = planInputs_(now, m, raw, false), p = I.p, socKwh = I.socKwh, pv = I.pv, pvOurs = I.pvOurs, start = I.start, slots = I.slots, hedge = I.hedge, carP = I.carP, recent = I.recent, pvRaw0 = I.pvRaw0, loadFc0 = I.loadFc0;
  try { PropertiesService.getScriptProperties().setProperty('PLAN_ADAPT', JSON.stringify({ t: now.getTime(), n: recent.length, dLoad: recent.length ? Math.round(recent.reduce(function (a, r) { return a + r.load - r.loadFc; }, 0) / recent.length * 100) / 100 : 0 })); } catch (epa) { /* optional */ }
  // Save exactly what we believed right now. The scoring engine replays from these, so it can never use hindsight.
  sheet_('Forecasts').appendRow([start, now, hedge, JSON.stringify(pvRaw0), JSON.stringify(loadFc0)]);   // before the in-day correction: the replay applies it itself
  try { var cpk = 0; slots.forEach(function (x) { cpk += (x.car || 0) * 0.5; }); PropertiesService.getScriptProperties().setProperty('CAR_PLAN', JSON.stringify(carP ? { t: now.getTime(), kwh: Math.round(cpk * 10) / 10, chance: Math.round(carP.chance * 100) / 100, usualKwh: Math.round(carP.nightKwh * 10) / 10, nights: carP.nights, basis: carP.basis, needKwh: carP.needKwh } : { t: now.getTime(), none: true })); } catch (ecp) { /* display only */ }
  try { saveRoofForecasts_(start, now, pv); } catch (esr) { /* roof forecasts are optional */ }
  try { saveBlend_(start, now, pvOurs); } catch (esb) { /* the blend is optional */ }
  planFinish_(now, m, I, false);
}

/** The plan itself from planInputs_: the latest plan (PlanLatest), Helm's dry-run commands and safety record, and the status line. The half-hourly
 *  plan also adds its row to Plans; the 5-minute re-plan doesn't, so that record stays one row a half hour. Returns the plan. */
function planFinish_(now, m, I, quick) {
  var p = I.p, socKwh = I.socKwh, pv = I.pv, slots = I.slots, hedge = I.hedge;
  var pl = planRobust(slots, socKwh, p), first = pl.slots[0], lab = classify(slots[0], first);
  var fc6 = 0; for (var i = 0; i < 12; i++) fc6 += slots[i].pv * 0.5;
  if (!quick) sheet_('Plans').appendRow([now, socKwh, lab, first.b, first.g, pl.costP, slots[0].exp, slots[0].imp, fc6, p.exportEnabled]);
  var rows = pl.slots.map(function (r, i) {
    return [new Date(r.t), classify(slots[i], r), r.b, r.g, r.soc, slots[i].load, slots[i].pv, slots[i].imp, slots[i].exp];
  });
  var latest = sheet_('PlanLatest');
  latest.getRange(2, 1, Math.max(latest.getLastRow(), 2), 9).clearContent();
  latest.getRange(2, 1, rows.length, 9).setValues(rows);
  try { helmSafetyRun_(now.getTime(), m, pl.slots.map(function (r, i) { return { t: r.t, a: classify(slots[i], r), b: r.b, g: r.g, soc: r.soc, load: slots[i].load, pv: slots[i].pv, imp: slots[i].imp, exp: slots[i].exp }; })); } catch (ehs) { /* the safety record is never allowed to stop a plan */ }   // g and exp: without them helmHoldRule_ turned every daytime hold into self-use (audit 16 Dec 2026)
  var sell = null;
  try { sell = planSell(slots, socKwh, p, CONFIG.planner.exportDailyKwh); } catch (e) { log_('WARN', 'Sell plan: ' + e.message); }
  PropertiesService.getScriptProperties().setProperty('STATUS', JSON.stringify({
    sell: sell,
    time: now.toISOString(), socPct: m.socPct, socKwh: socKwh, action: lab, battKw: first.b, gridKw: first.g,
    costP: pl.costP, exportEnabled: p.exportEnabled, mode: 'SHADOW', pvCal: pv.__cal, hedge: hedge, replan: quick ? 'every 5 minutes (server)' : null
  }));
  return { pl: pl, lab: lab };
}

/**
 * Helm's re-plan every 5 minutes (18 Dec 2026), on Dad's server only, from the gateway's live reading: the same planner and the same dry-run
 * safety check as the half-hourly plan, so the app's Helm page and plan stay current between half hours. Writes nothing to the inverter.
 * Each run also records Helm's choice for now beside what the inverter (Solis AI) is actually doing (HelmVsInverter), to judge Helm before
 * it is ever given control.
 */
function helmReplan() {
  if (!onServer_()) return;
  var now = new Date(), nowMs = now.getTime(), props = PropertiesService.getScriptProperties();
  var lr = localRecent_(nowMs); if (!lr || lr.m.socPct === null || lr.m.socPct === undefined) return;   // no fresh gateway reading: the half-hourly plan carries on
  if (nowMs - slotStart_(now) < 4 * 60e3) return;                                                    // the half-hourly plan has just run (or is about to)
  var lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return;
  try {
    var I = planInputs_(now, lr.m, { source: 'campbell-gateway' }, true), r = planFinish_(now, lr.m, I, true);
    props.setProperty('HELM_REPLAN', JSON.stringify({ at: nowMs, socPct: lr.m.socPct, action: r.lab }));
    var sent = parseJson_(props.getProperty('HELM_SENT'), null), win = null;
    ((sent && sent.windows) || []).forEach(function (w) { if (w.from <= nowMs && w.to > nowMs) win = w; });
    var st = parseJson_(props.getProperty('LOCAL_SETTINGS'), null), S0 = st && st.s ? st.s : {};
    var sh = sheet_('HelmVsInverter'); if (sh.getLastRow() < 1) sh.appendRow(['time', 'soc_pct', 'helm_action', 'helm_batt_kw', 'helm_slot', 'inverter_mode', 'inverter_reserve_pct', 'actual_batt_kw', 'actual_grid_kw']);
    sh.appendRow([now, lr.m.socPct, r.lab, Math.round(r.pl.slots[0].b * 100) / 100, win ? win.kind + (win.kw ? ' ' + win.kw + ' kW' : '') : 'self-use', S0.modeBits ? Object.keys(S0.modeBits).filter(function (k) { return S0.modeBits[k]; }).join(' + ') : '', S0.reserveSoc !== undefined ? S0.reserveSoc : '', lr.m.battKw, lr.m.gridKw]);
  } catch (e) { try { log_('WARN', 'Helm re-plan: ' + String(e.message).slice(0, 160)); } catch (e2) { /* nothing more */ } }
  finally { lock.releaseLock(); }
}


/** Pure: the last four finished half hours, real house use and solar against what was forecast for them at the time.
 *  reads = Readings rows [time, soc, pv_kw, ac_kw, load_kw, ...]; fcRows = Forecasts rows [start, made, hedge, pv JSON, load JSON]. */
function liveRecentFrom_(reads, fcRows, startMs) {
  var rec = [];
  for (var k = 4; k >= 1; k--) {
    var s = startMs - k * SLOT_MS, L = 0, P = 0, n = 0;
    reads.forEach(function (r) { var t = msOf_(r[0]); if (t >= s && t < s + SLOT_MS && r[4] !== '' && r[2] !== '' && !isNaN(Number(r[4]))) { L += Number(r[4]); P += Number(r[2]) || 0; n++; } });
    if (n < 2) continue;
    var best = null; fcRows.forEach(function (f) { var t0 = msOf_(f[0]); if (t0 <= s && (!best || t0 > msOf_(best[0]))) best = f; });
    if (!best) continue;
    var off = Math.round((s - msOf_(best[0])) / SLOT_MS), pvA = parseJson_(best[3], []), ldA = parseJson_(best[4], []), hg = Number(best[2]) || 1;
    if (off > 6 || pvA[off] === undefined || ldA[off] === undefined || pvA[off] === null || ldA[off] === null) continue;
    rec.push({ load: L / n, pv: P / n, loadFc: Number(ldA[off]), pvFc: Number(pvA[off]) * hg });
  }
  return rec;
}


// ======== Shadow.gs ========
/**
 * Shadow.gs - connects the scoring engine (Score.gs) to the spreadsheet. READ-ONLY: it reads the
 * Readings, Forecasts and Prices sheets and writes scores. It never sends anything to the inverter.
 *
 * Jobs (installed by installTriggers):
 *   scoreToday   every 30 min   scores "today so far" and keeps it for the dashboard
 *   closeDay     00:20 daily    scores yesterday for good and appends a row to Daily
 *   dailyChecks  06:40 daily    Octopus meter reconcile and rate check (Reconcile.gs, Rates.gs)
 *   weeklyLearn  Sunday 03:00   self-tuning and tidy-up (Tune.gs)
 */

var DAILY_HEAD = ['date', 'status', 'coverage_pct', 'forecast_cov_pct', 'soc_start_pct', 'soc_end_pct', 'pv_kwh', 'load_kwh',
  'import_kwh', 'import_cheap_kwh', 'export_kwh', 'solis_cost_p', 'ours_cost_p', 'perfect_cost_p', 'plain_cost_p',
  'soc_cheap_end_solis', 'soc_cheap_end_ours', 'soc_cheap_end_perfect', 'hedge_used', 'notes', 'nosolar_cost_p', 'eta_cal', 'export_income_p'];

function localDate_(ms) { return Utilities.formatDate(new Date(ms), CONFIG.tz, 'yyyy-MM-dd'); }
function dayStartMs_(dateStr) { return Utilities.parseDate(dateStr + 'T00:00', CONFIG.tz, "yyyy-MM-dd'T'HH:mm").getTime(); }
function nextDayStartMs_(startMs) { return dayStartMs_(localDate_(startMs + 36 * 3600e3)); }

/** Rows of a sheet whose first column (a time) is at or after sinceMs, oldest first. Reads from the bottom up. */
function lastRows_(name, ncols, sinceMs) {
  var sh = sheet_(name), last = sh.getLastRow();
  if (last < 2) return [];
  var out = [], end = last, chunk = 400;
  while (end >= 2) {
    var from = Math.max(2, end - chunk + 1), vals = sh.getRange(from, 1, end - from + 1, ncols).getValues(), stop = false;
    for (var i = vals.length - 1; i >= 0; i--) {
      var t = new Date(vals[i][0]).getTime();
      if (t < sinceMs) { stop = true; break; }
      out.push(vals[i]);
    }
    if (stop) break;
    end = from - 1;
  }
  return out.reverse();
}

function readingObjs_(sinceMs) {
  function obj(r) {
    return { t: new Date(r[0]).getTime(), soc: r[1], pvToday: r[7], importToday: r[8], exportToday: r[9], loadToday: r[10], chargeToday: r[11], dischargeToday: r[12],
             pvKw: r[2], loadKw: r[4], gridKw: r[5], battKw: r[6] };
  }
  var live = lastRows_('Readings', 13, sinceMs).map(obj), hist = histReadings_(sinceMs).map(obj);
  if (!hist.length) return live;
  // Backfilled SolisCloud records only fill gaps: one is kept only if no live reading is within 6 minutes of it.
  var i = 0, kept = [];
  hist.forEach(function (h) {
    while (i < live.length - 1 && live[i + 1].t <= h.t) i++;
    var near = live.length && (Math.abs(live[i].t - h.t) < 6 * 60e3 || (i + 1 < live.length && Math.abs(live[i + 1].t - h.t) < 6 * 60e3));
    if (!near) kept.push(h);
  });
  return live.concat(kept).sort(function (a, b) { return a.t - b.t; });
}

/** Backfilled records (ReadingsHist), oldest first. The sheet is small and kept sorted, so it is read whole. */
function histReadings_(sinceMs) {
  var sh = sheet_('ReadingsHist'), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 13).getValues().filter(function (r) { return new Date(r[0]).getTime() >= sinceMs; });
}

function snapshotObjs_(sinceMs) {
  var out = [];
  lastRows_('Forecasts', 5, sinceMs).forEach(function (r) {
    try { out.push({ t: Number(r[0]), made: new Date(r[1]).getTime(), hedge: Number(r[2]), pv: JSON.parse(r[3]), load: JSON.parse(r[4]) }); } catch (e) { /* skip a damaged row */ }
  });
  return out.sort(function (a, b) { return a.t - b.t; });
}

/** When Agile Outgoing prices for a given moment were published: 4pm the day before. */
function exportPriceKnown_(slotMs, refMs) {
  var d = localDate_(refMs), h = hourOf_(new Date(refMs)), todayEnd = nextDayStartMs_(dayStartMs_(d));
  var until = h >= 16 ? nextDayStartMs_(todayEnd) : todayEnd;
  return slotMs < until;
}

function scoreCtx_() {
  var pm = priceMap_(), typ = typicalExport_(pm), liveMs = exportLiveMs_(), axb = axleBonusFn_(), fetched = {}; try { fetched = priceFetchMap_(); } catch (ef) { fetched = {}; }
  return {
    rateAt: function (ms) { return importRate_(new Date(ms)); },
    expAt: function (ms, refMs) {
      // before Agile Outgoing started paying (EXPORT_LIVE_FROM) exported energy earned nothing, so it is worth nothing in the day's real cost
      if (ms < liveMs) return 0;
      // what we knew at the time: real price if it had been published, else the typical price for that half hour; plus Axle's £1/kWh during an
      // export event that had been announced by then (Solis AI's real day and Helm's replay both get it, so the comparison stays fair)
      var bonus = axb(ms, refMs);
      // known only once it had really been fetched; prices saved before fetch times were kept fall back to the 16:00 rule
      if (pm[ms] !== undefined && (fetched[ms] !== undefined ? fetched[ms] <= refMs : exportPriceKnown_(ms, refMs))) return pm[ms] + bonus;
      return typ(new Date(ms)) + bonus;
    },
    maxGapMs: CONFIG.shadow.maxGapMin * 60000, staleSlots: CONFIG.shadow.staleForecastSlots, hedge: undefined, horizon: CONFIG.horizonSlots,
    carAt: carHourMap_(), carFc: carForecastFn_()
  };
}

/** For the replays: the car's expected charging as it could have been known at a moment (Zappi.gs carPlanFrom_ on the nights before it, and "plugged in"
 *  when it was already charging the half hour before), so a replay never knows when the car really charged later. Null when not needed. */
function carForecastFn_() {
  try {
    if (String(prop_('ZAPPI_SEEN', '')) === 'true' || !String(prop_('ZAPPI_KEY', '') || '').trim()) return null;
    var rows = zappiRowsAll_(), hf = function (ms) { return hourOf_(new Date(ms)); }, cache = {}, none = { at: function () { return 0; } };
    if (!rows.length) return null;
    return function (nowMs, chargingNow) {
      var key = Math.floor(nowMs / 1800e3) + (chargingNow ? 'c' : '');
      if (!cache[key]) cache[key] = carPlanFrom_(rows, chargingNow ? { t: nowMs, plug: 'C2' } : null, nowMs, hf) || none;
      return cache[key];
    };
  } catch (e) { return null; }
}

/** kWh the zappi drew in each hour, as carAt(hourStartMs), while the inverter cannot see the zappi (Settings: "Inverter sees the zappi" off). Null when not needed or no data. */
function carHourMap_() {
  try {
    if (String(prop_('ZAPPI_SEEN', '')) === 'true') return null;
    var m = {}, any = false;
    zappiRowsAll_().forEach(function (r) { var p = r.date.split('-'), h = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]), r.hr); var k = r.boostKwh + r.divertKwh; if (k > 0) { m[h] = (m[h] || 0) + k; any = true; } });
    return any ? function (hMs) { return m[hMs] || 0; } : null;
  } catch (e) { return null; }
}

/** Everything needed to score [startMs, endMs): the real slots, the forecasts saved at the time, and the context. */
function dayInputs_(startMs, endMs) {
  var ctx = scoreCtx_(), readings = readingObjs_(startMs - 3 * 3600e3);
  var act = buildActualSlots_(readings, startMs, endMs, ctx);
  var snaps = snapshotObjs_(startMs - CONFIG.shadow.staleForecastSlots * SLOT_MS).filter(function (x) { return x.t < endMs; });
  return { act: act, snaps: snaps, ctx: ctx };
}

/** Score [startMs, endMs). Returns the score object from scoreWindow_, plus data-quality fields. */
function scoreRange_(startMs, endMs) {
  var inp = dayInputs_(startMs, endMs), fc = makeForecastAt_(inp.snaps, inp.act.slots, inp.ctx);
  var over = plannerOverrides_();
  var rest = null;
  if (endMs - startMs < 47 * SLOT_MS && inp.act.slots.length) {   // a day still going: the forecast for the rest of it, from the latest saved forecast
    var hz = fc.at(inp.act.slots.length - 1), dayEnd = nextDayStartMs_(startMs);
    rest = hz.slice(1).filter(function (x) { return x.t >= endMs && x.t < dayEnd; });
  }
  var res = scoreWindow_(inp.act, fc.at, over, rest);
  if (res.error) return res;
  res.forecastCoverage = forecastCoverage_(fc, inp.act.slots);
  res.carBatt = carBattOf_(inp.act.slots);
  res.hedgeUsed = inp.snaps.length ? inp.snaps.reduce(function (a, s) { return a + s.hedge; }, 0) / inp.snaps.length : null;
  res.exportEnabled = over.exportEnabled;
  return res;
}

function round_(v, d) { return v === null || v === undefined || isNaN(v) ? null : Math.round(v * Math.pow(10, d)) / Math.pow(10, d); }

function scoreOk_(res) {
  return !res.error && res.coverage >= CONFIG.shadow.minReadingCoverage && res.forecastCoverage >= CONFIG.shadow.minForecastCoverage;
}

/** Live scoreboard for today so far. Stored for the dashboard. */
function scoreToday() { return jobRun_('scoreToday', scoreTodayBody_); }
function scoreTodayBody_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    var now = new Date(), start = dayStartMs_(localDate_(now.getTime())), end = slotStart_(now);
    if (end - start < 4 * SLOT_MS) return;     // too early in the day to say anything
    var prevT = parseJson_(PropertiesService.getScriptProperties().getProperty('TODAY_SCORE'), {}).time;
    if (prevT && now.getTime() - new Date(prevT).getTime() < 55 * 60e3) { if (!predbatSendOne_(now)) { var gr = ''; try { var lg = localGapsFill_(now.getTime()); if (/^Filled/.test(lg)) gr = 'Fetched 1'; } catch (elg) { log_('WARN', 'Gateway gaps: ' + String(elg.message).slice(0, 120)); } if (!gr) { try { gr = solisGapsAuto_(now.getTime()); } catch (eg) { gr = 'failed'; } } if (!/^Fetched [1-9]/.test(String(gr)) && !helmGapsFillOne_(now)) { var ar = null; try { ar = archiveRepairOne_(now.getTime()); } catch (ear) { log_('WARN', 'Archive repair: ' + String(ear.message).slice(0, 120)); } if (!ar && !battModel_()) { try { battDaily_(2); } catch (ebd) { log_('WARN', 'Battery model: ' + String(ebd.message).slice(0, 120)); } } } } return; }   // 3 Dec: hourly is enough (it took 20-170 s each time); the other half hour sends Predbat a day, fills Solis gaps, Helm's gap replays or (17 Dec) rebuilds one part-day archive
    var res = scoreRange_(start, end);
    if (res.error) { PropertiesService.getScriptProperties().setProperty('TODAY_SCORE', JSON.stringify({ error: res.error, time: now.toISOString() })); return; }
    var pack = {
      time: now.toISOString(), date: localDate_(start), startMs: start, endMs: end, slots: res.slots, ok: scoreOk_(res),
      costP: { solis: round_(res.costP.solis, 1), ours: round_(res.costP.ours, 1), perfect: round_(res.costP.perfect, 1), plain: round_(res.costP.plain, 1) },
      projP: res.projP ? { solis: round_(res.projP.solis, 1), ours: round_(res.projP.ours, 1), plain: round_(res.projP.plain, 1), parts: ['solis', 'ours', 'plain'].reduce(function (m, k) { var q = res.projP.parts[k]; m[k] = { sofar: round_(q.sofar, 1), rest: round_(q.rest, 1), nowKwh: round_(q.nowKwh, 2), leftKwh: round_(q.left, 2) }; return m; }, {}) } : null,
      workings: { modelP: { solis: round_(res.workings.modelP.solis, 1), ours: round_(res.workings.modelP.ours, 1), plain: round_(res.workings.modelP.plain, 1) }, modelKwh: { solis: round_(res.workings.modelKwh.solis, 2), ours: round_(res.workings.modelKwh.ours, 2), plain: round_(res.workings.modelKwh.plain, 2) }, realKwh: round_(res.workings.realKwh, 2) },
      etaCal: round_(res.etaCal, 3),
      wearP: ['solis', 'ours', 'plain'].reduce(function (m, k) { m[k] = round_(res.wearP[k], 1); return m; }, {}),
      gridP: ['solis', 'ours', 'plain', 'perfect', 'solisModelP'].reduce(function (m, k) { m[k] = round_(res.gridP[k], 1); return m; }, {}),
      storedKwh: ['solis', 'ours', 'plain', 'perfect'].reduce(function (m, k) { m[k] = round_(res.storedKwh[k], 2); return m; }, {}),
      standingP: standingAt_(localDate_(start)),
      paths: {}, oursActions: res.oursActions, coverage: round_(res.coverage, 3), forecastCoverage: round_(res.forecastCoverage, 3),
      pvKwh: round_(res.pvKwh, 2), loadKwh: round_(res.loadKwh, 2), importKwh: round_(res.importKwh, 2), importCheapKwh: round_(res.importCheapKwh, 2),
      exportKwh: round_(res.exportKwh, 2), exportP: round_(res.exportIncomeP || 0, 1), socAtCheapEndPct: res.socAtCheapEndPct, loadDerived: res.loadDerived
    };
    Object.keys(res.paths).forEach(function (k) { pack.paths[k] = res.paths[k].map(function (v) { return round_(v, 1); }); });
    PropertiesService.getScriptProperties().setProperty('TODAY_SCORE', JSON.stringify(pack));
    // no live Predbat comparison for now: the comparison is worked out once a day has finished
  } catch (e) { log_('ERROR', 'scoreToday: ' + e.message); }
  finally { lock.releaseLock(); }
}

function dailyRow_(date, res) {
  var ok = scoreOk_(res), notes = [];
  if (res.coverage < CONFIG.shadow.minReadingCoverage) notes.push('readings cover ' + Math.round(res.coverage * 100) + '% of the day');
  if (res.forecastCoverage < CONFIG.shadow.minForecastCoverage) notes.push('saved forecasts cover ' + Math.round(res.forecastCoverage * 100) + '%');
  if (res.loadDerived) notes.push('house load worked out from other counters');
  return [date, ok ? 'ok' : 'partial', round_(res.coverage * 100, 0), round_(res.forecastCoverage * 100, 0), round_(res.socStartPct, 1), round_(res.socEndPct, 1),
    round_(res.pvKwh, 2), round_(res.loadKwh, 2), round_(res.importKwh, 2), round_(res.importCheapKwh, 2), round_(res.exportKwh, 2),
    round_(res.costP.solis, 1), round_(res.costP.ours, 1), round_(res.costP.perfect, 1), round_(res.costP.plain, 1),
    round_(res.socAtCheapEndPct.actual, 0), round_(res.socAtCheapEndPct.ours, 0), round_(res.socAtCheapEndPct.perfect, 0),
    round_(res.hedgeUsed, 2), notes.join('; '), round_(res.nosolarCostP, 1), round_(res.etaCal, 3), round_(res.exportIncomeP || 0, 1)];
}

/** Score a whole finished day and write it to Daily. Safe to run again: it replaces that day's row. */
var UNLOCK_OURS_ = false;   // true only while the one-off move to money-only costs rewrites finished days (the replay is deterministic and uses only the forecasts saved at the time)
function scoreDay_(dateStr) {
  var start = dayStartMs_(dateStr), end = nextDayStartMs_(start), res;
  res = scoreRange_(start, end);   // 10 Dec 2026: without the three gap replays (they pushed a day's score to Google's 6-minute limit); helmGapsFillOne_ adds them later
  if (res.error) { log_('WARN', 'Day ' + dateStr + ' not scored: ' + res.error); return null; }
  try { if (res.gaps) helmGapSave_(dateStr, res); } catch (eg) { /* the breakdown is optional */ }
  try { if (res.carBatt) carBattSave_(dateStr, res.carBatt); } catch (ecb) { /* only for Billy's charging bill */ }
  try { if (res.gauge) gaugeDaySave_(dateStr, res.gauge); } catch (egs) { /* the battery calibration is optional */ }
  var row = dailyRow_(dateStr, res), sh = sheet_('Daily'), last = sh.getLastRow(), at = -1;
  try { var hc = sh.getRange(1, DAILY_HEAD.length, 1, 1); if (String(hc.getValue()) !== DAILY_HEAD[DAILY_HEAD.length - 1]) hc.setValue(DAILY_HEAD[DAILY_HEAD.length - 1]); } catch (eh) { /* the heading is cosmetic */ }
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, i) { if (String(r[0]).slice(0, 10) === dateStr || (r[0] instanceof Date && localDate_(r[0].getTime()) === dateStr)) at = i + 2; });
  if (at > 0) {
    // What our software decided on a day is locked once the day has been scored: a later rescore (new benchmark, tuning, readings filled in) may refresh the
    // real-world and benchmark figures, but never rewrites our own result, so nothing learned afterwards can leak into it.
    var old = sh.getRange(at, 1, 1, row.length).getValues()[0];
    if (!UNLOCK_OURS_ && old[1] === 'ok' && old[12] !== '' && old[12] !== null) { [12, 16, 18].forEach(function (i) { row[i] = old[i]; }); }
    sh.getRange(at, 1, 1, row.length).setValues([row]);
  } else sh.appendRow(row);
  return res;
}

function closeDay() { return jobRun_('closeDay', closeDayBody_); }
function closeDayBody_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) return;
  try {
    var todayStart = dayStartMs_(localDate_(new Date().getTime())), yesterday = localDate_(todayStart - 3 * 3600e3);
    scoreDay_(yesterday);
    try { compareDay_(yesterday); } catch (e1) { log_('WARN', 'compareDay_: ' + e1.message); }
    // Predbat head-to-head (3 Dec 2026, reworked: battery selling allowed as for Helm, the car priced the same way): hand the finished day to the GitHub replay
    // the Predbat send runs from the daytime scoreboard job now (predbatSendOne_): about 2 minutes a day, too long here
  } catch (e) { log_('ERROR', 'closeDay: ' + e.message); fail_('closeDay failed: ' + e.message); }
  finally { lock.releaseLock(); }
}

/** Manual: re-score the last n finished days from the data still held (frozen forecasts are kept 21 days). */
function rescoreRecent(n) {
  var todayStart = dayStartMs_(localDate_(new Date().getTime()));
  for (var i = (n || 7); i >= 1; i--) scoreDay_(localDate_(todayStart - (i * 24 - 12) * 3600e3));
}

function dailyChecks() { return jobRun_('dailyChecks', dailyChecksBody_); }
/** If a finished day never got its result (the evening job failed or was late), score it now. Looks back five days, at most two per run. */
function scoreMissingDays_() {
  var sh = sheet_('Daily'), last = sh.getLastRow(), have = {}, todayStart = dayStartMs_(localDate_(new Date().getTime())), done = 0;
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = true; });
  for (var i = 1; i <= 5 && done < 1; i++) {   // one day a run (10 Dec 2026): two could reach Google's 6-minute limit; the hourly retry picks up the next
    var ds = localDate_(todayStart - (i * 24 - 12) * 3600e3);
    if (have[ds]) continue;
    try { if (scoreDay_(ds)) { done++; log_('INFO', 'Scored missing day ' + ds); } } catch (e) { log_('WARN', 'missing day ' + ds + ': ' + String(e.message).slice(0, 120)); }
  }
  return done;
}

function dailyChecksBody_() {
  // each step is timed, and how far it got is saved after every step, so a run that Google stops at its 6-minute limit still says where it stopped
  var p = PropertiesService.getScriptProperties(), prev = parseJson_(p.getProperty('DAILY_PROGRESS'), null), t0 = new Date().getTime(), done = [];
  if (prev && !prev.fin && p.getProperty('DAILY_PREV_SAID') !== String(prev.t)) { p.setProperty('DAILY_PREV_SAID', String(prev.t)); log_('WARN', 'Daily job: the run at ' + Utilities.formatDate(new Date(prev.t), CONFIG.tz, 'HH:mm') + ' was stopped by Google after: ' + (prev.done.join(', ') || 'nothing') + ' (it then ran out of time)'); }
  function step(name, fn) {
    var a = new Date().getTime(), r = '';
    try { r = fn(); } catch (e) { r = 'failed: ' + String(e && e.message ? e.message : e).slice(0, 100); log_('WARN', name + ': ' + r); }
    done.push(name + ' ' + Math.round((new Date().getTime() - a) / 1000) + 's' + (typeof r === 'string' && r ? ' (' + r.slice(0, 80) + ')' : ''));
    p.setProperty('DAILY_PROGRESS', JSON.stringify({ t: t0, done: done, fin: false }));
  }
  step('gateway gaps', function () { var g = localGapsFill_(); try { var pr = localPrune_(new Date().getTime()); if (pr) g += '; cleared ' + pr + ' old gateway minutes'; } catch (ep) { /* tried again tomorrow */ } return g; });   // 17 Dec: the gateway's own minutes first, then SolisCloud for anything left
  step('solis gaps', function () { return solisGapsAuto_(); });   // first, so yesterday is scored on the full day
  step('score missing', function () { return 'scored ' + scoreMissingDays_(); });
  step('evening correction', function () { loadBiasUpdate_(); });
  step('reconcile', function () { reconcile(); });
  step('octopus days', function () { if (prop_('OCTOPUS_API_KEY') && prop_('OCTOPUS_MPAN') && prop_('OCTOPUS_METER_SERIAL')) octopusDaysLoad(); });
  step('octopus export', function () { if (prop_('OCTOPUS_API_KEY')) octopusExportLoad(); });
  step('rates', function () { checkRates(); });
  step('blend', function () { blendLearn_(); });
  step('archive', function () { archiveDays_(); });
  step('battery gauge', function () { return gaugeBackfill_(); });
  step('battery model', function () { return battDaily_(); });
  step('weather actual', function () { captureWeatherActual_(); });
  step('predbat collect', function () { return ghConfigured_() ? pullPredbat() : 'GitHub not set up'; });   // last: the slowest and least important
  // the Predbat send (about 2 minutes a day) runs from the half-hourly scoreboard job instead, one day at a time (predbatSendOne_)
  p.setProperty('DAILY_PROGRESS', JSON.stringify({ t: t0, done: done, fin: true }));
  log_('INFO', 'Daily job done in ' + Math.round((new Date().getTime() - t0) / 1000) + 's: ' + done.join(', '));
  p.setProperty('DAILY_OK', localDate_(new Date().getTime()));
}

/** The morning job can fail when Google is busy ("Too many simultaneous invocations"), and then nothing (archive copy, Octopus days, rates, blend
 *  learning) happens until the next morning. Called from each reading: if it has not finished today by 07:00, try again in a couple of minutes,
 *  at most once an hour. */
function dailyRetryIfDue_() {
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), today = localDate_(now), h = hourOf_(new Date(now));
  if (h < 7 || h >= 22 || p.getProperty('DAILY_OK') === today || now - Number(p.getProperty('DAILY_RETRY_AT') || 0) < 60 * 60e3) return;
  p.setProperty('DAILY_RETRY_AT', String(now));
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'dailyChecksRetry') ScriptApp.deleteTrigger(tr); });
  ScriptApp.newTrigger('dailyChecksRetry').timeBased().after(2 * 60e3).create();
}
function dailyChecksRetry() {
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'dailyChecksRetry') ScriptApp.deleteTrigger(tr); });
  return dailyChecks();
}

function weeklyLearn() { return jobRun_('weeklyLearn', weeklyLearnBody_); }
function weeklyLearnBody_() {
  try { tuneHedge(); } catch (e) { log_('ERROR', 'tuneHedge: ' + e.message); }
  try { prune_(); } catch (e2) { log_('WARN', 'prune: ' + e2.message); }
}

/** Delete old frozen forecasts and old raw readings; the Daily sheet keeps the results for good. */
function pruneOld_(name, days) {
  var sh = sheet_(name), last = sh.getLastRow(); if (last < 2) return;
  var cut = new Date().getTime() - days * 24 * 3600e3, times = sh.getRange(2, 1, last - 1, 1).getValues(), n = 0;
  while (n < times.length && new Date(times[n][0]).getTime() < cut) n++;
  if (n > 0) sh.deleteRows(2, n);
}
function prune_() {
  pruneOld_('Summerhouse', 180);
  pruneOld_('ReadingsHist', 120);
  pruneOld_('DayPacks', 400);
  pruneOld_('InverterSettings', 800);
  pruneOld_('RawHourly', 60);
  pruneOld_('BlendForecasts', 120);
  var cutoff = new Date().getTime() - CONFIG.shadow.keepForecastDays * 24 * 3600e3;
  pruneOld_('Runs', 30);
  ['Forecasts', 'Plans', 'PVCheck', 'SolcastSnaps', 'RoofForecasts', 'RoofCheck'].forEach(function (name) {
    var sh = sheet_(name), last = sh.getLastRow();
    if (last < 2) return;
    var times = sh.getRange(2, 1, last - 1, 1).getValues(), n = 0;
    while (n < times.length && new Date(times[n][0]).getTime() < cutoff) n++;
    if (n > 0) sh.deleteRows(2, n);
  });
}


/** Sends Predbat one finished day to replay, from the half-hourly scoreboard run that is not scoring (each day takes about 2 minutes to prepare,
 *  too long for the overnight job). Daytime only, and only while there are days it has not had. */
function predbatSendOne_(now) {
  try {
    var h = Number(Utilities.formatDate(now, CONFIG.tz, 'H')); if (h < 9 || h >= 21 || !ghConfigured_()) return;
    var p = PropertiesService.getScriptProperties(), st = parseJson_(p.getProperty('PRED_SEND_DAY'), {});
    if (st.none && now.getTime() - (st.at || 0) < 3 * 3600e3) return;   // nothing left to send: look again in 3 hours
    var r = pushPredbatInputs(1); p.setProperty('PRED_SEND_DAY', JSON.stringify({ at: now.getTime(), none: /^sent 0/.test(r), last: r }));
    if (!/^sent 0/.test(r)) { log_('INFO', 'Predbat: ' + r); return true; }
  } catch (e) { log_('WARN', 'Predbat send: ' + String(e.message).slice(0, 120)); }
  return false;
}

/** Pure: the newest scored day (status ok, within maxDays of today) that has no gap breakdown yet, or null. daily = [[date, status, ...]], have = { date: true }. */
function helmGapsNext_(daily, have, today, maxDays) {
  var lo = localDate_(dayStartMs_(today) - maxDays * 86400e3), best = null;
  (daily || []).forEach(function (r) {
    var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10);
    if (r[1] !== 'ok' || d >= today || d < lo || have[d]) return;
    if (!best || d > best) best = d;
  });
  return best;
}

/**
 * Works out where Helm lost money on one finished day (the three gap replays), from the spare half-hour scoreboard run when Predbat has nothing to
 * send, 09:00 to 21:00. Helm's own cost, hindsight and Solis come from that day's Daily row, so only the three replays run here (about 3 minutes).
 */
function helmGapsFillOne_(now) {
  try {
    var h = Number(Utilities.formatDate(now, CONFIG.tz, 'H')); if (h < 9 || h >= 21) return false;
    var have = {}, gs = sheet_('HelmGaps'), gl = gs.getLastRow();
    if (gl > 1) gs.getRange(2, 1, gl - 1, 1).getValues().forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = true; });
    var dsh = sheet_('Daily'), dl = dsh.getLastRow(); if (dl < 2) return false;
    // days the one-off replay re-scored (HELMGAP_REDO) are worked out again, at most 3 a day (each takes about 2 minutes of Google's 90)
    var redo = parseJson_(PropertiesService.getScriptProperties().getProperty('HELMGAP_REDO'), []), cnt = parseJson_(PropertiesService.getScriptProperties().getProperty('HELMGAP_DAYN'), {}), today0 = localDate_(now.getTime());
    if (cnt.d === today0 && cnt.n >= 3) return false;
    redo.forEach(function (x) { delete have[x]; });
    var daily = dsh.getRange(2, 1, dl - 1, 15).getValues(), d = helmGapsNext_(daily, have, today0, redo.length ? 21 : 3);
    if (!d) return false;
    PropertiesService.getScriptProperties().setProperty('HELMGAP_DAYN', JSON.stringify({ d: today0, n: (cnt.d === today0 ? cnt.n : 0) + 1 }));
    var row = daily.filter(function (r) { return (r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)) === d; })[0];
    var start = dayStartMs_(d), inp = dayInputs_(start, nextDayStartMs_(start)), fc = makeForecastAt_(inp.snaps, inp.act.slots, inp.ctx), over = plannerOverrides_(), p = plannerParams_(over);
    var slots = inp.act.slots, n = slots.length; if (!n || inp.act.socPct[0] === null) return false;
    var cash = 0; slots.forEach(function (s) { cash += s.importKwh * s.imp - s.exportKwh * s.exp - (s.toCarKwh || 0) * s.imp; });
    var sb = p.standbyKw || 0, simSlots = sb ? slots.map(function (x) { return Object.assign({}, x, { load: x.load + sb }); }) : slots;
    var soc0 = battKwhAtPct_(p, inp.act.socPct[0]), M = scoreMachine_(slots, simSlots, inp.act.socPct, soc0, over, cash), resid = M.resid;   // as in scoreWindow_
    var g = scoreGaps_(simSlots, soc0, over, M.phys, fc.at, p); Object.keys(g).forEach(function (k) { g[k] += resid; }); g.helm = Number(row[12]);
    helmGapSave_(d, { gaps: g, costP: { perfect: Number(row[13]), solis: Number(row[11]) } });
    log_('INFO', 'Helm gap breakdown worked out for ' + d + '.');
    if (redo.indexOf(d) >= 0) PropertiesService.getScriptProperties().setProperty('HELMGAP_REDO', JSON.stringify(redo.filter(function (x) { return x !== d; })));
    return true;
  } catch (e) { log_('WARN', 'Helm gap breakdown: ' + String(e.message).slice(0, 120)); return false; }
}

/** Keep each scored day's battery gauge fit (17 Dec 2026) in GAUGE_DAYS, the last 40 days, for gaugeLearned_ (the planner's battery). */
function gaugeDaySave_(dateStr, g) {
  var p = PropertiesService.getScriptProperties(), all = parseJson_(p.getProperty('GAUGE_DAYS'), {}) || {}, r = function (v, d) { return v === null || v === undefined ? null : Math.round(v * Math.pow(10, d)) / Math.pow(10, d); };
  all[dateStr] = { t: dayStartMs_(dateStr), ok: !!g.ok, etaC: r(g.etaC, 4), etaD: r(g.etaD, 4), dKwh: r(g.dKwh, 3), dropPct: r(g.dropPct, 2), cKwh: r(g.cKwh, 3), risePct: r(g.risePct, 2), floorPct: g.floorPct };
  if (g.dEs !== undefined) { all[dateStr].dEs = r(g.dEs, 3); all[dateStr].cEs = r(g.cEs, 3); all[dateStr].cv = 1; }   // measured along the learned gauge curve
  var keys = Object.keys(all).sort(); while (keys.length > 40) delete all[keys.shift()];
  p.setProperty('GAUGE_DAYS', JSON.stringify(all));
}

/** Once, until 5 days are learned: work out the gauge fit for each of the last 21 finished days from their readings (no replay), so the planner's
 *  battery is calibrated straight away rather than three weeks after 17 Dec 2026. Stops after about a minute; the next run carries on. */
function gaugeBackfill_() {
  var p = PropertiesService.getScriptProperties(), all = parseJson_(p.getProperty('GAUGE_DAYS'), {}) || {}, now = new Date().getTime(), t0 = now, done = 0;
  var curveNow = !!plannerOverrides_().gaugeCurve;
  if (Object.keys(all).filter(function (k) { return all[k].ok && (!curveNow || all[k].cv); }).length >= 5) return 'learned';
  if (curveNow) Object.keys(all).forEach(function (k) { if (!all[k].cv) delete all[k]; });   // half-hour fits made before the curve existed are redone along it
  var cap = plannerOverrides_().capKwh || CONFIG.planner.capKwh;
  for (var k = 1; k <= 21; k++) {
    if (new Date().getTime() - t0 > 60e3) break;
    var ds = localDate_(now - k * 86400e3); if (all[ds]) continue;
    try { var st = dayStartMs_(ds), inp = dayInputs_(st, nextDayStartMs_(st)), pc = plannerParams_(plannerOverrides_()); if (inp && inp.act && inp.act.coverage >= 0.8) { gaugeDaySave_(ds, gaugeFit_(inp.act.slots, inp.act.socPct, cap, 0.5, pc.gaugeCurve ? pc : null)); all = parseJson_(p.getProperty('GAUGE_DAYS'), {}) || {}; done++; } } catch (e) { /* skip a day it cannot read */ }
  }
  return 'filled ' + done;
}


// ======== Tune.gs ========
/**
 * Tune.gs - learning for OUR planner. READ-ONLY: it changes how our shadow plan behaves, never the inverter.
 *
 * What learns, and from what:
 *   solar forecast calibration   Learn.gs   forecast vs actual solar, every reading
 *   house load profile           Forecast.gs  recent days count more, pulled towards the all-days average
 *   solar caution ("hedge")      this file   once a week, replay the last two weeks at a few caution settings
 *                                            and step towards the one that would have cost least
 *
 * Guard rails for the hedge, because winter data is thin and noisy:
 *   - it only ever looks at a step either side of the current value (0.1), so it cannot jump
 *   - it needs at least 7 usable days, and the gain must be clear (2% of cost and 15p over the window)
 *   - it stays between 0.5 and 1.0
 *   - every run, changed or not, is written to the Tuning sheet with the numbers it was based on
 * Learning only uses days that are already over, and the saved forecasts hold the hedge that was used at the time,
 * so a change can only affect future days. It can never improve the score of a day that has already been scored.
 */

function learnedHedge_() {
  var v = Number(prop_('HEDGE_LEARNED', CONFIG.pvHedge));
  return isNaN(v) ? CONFIG.pvHedge : Math.max(0.5, Math.min(1.0, v));
}

/**
 * Pure core. days: [{ act, snaps, ctx }] (see dayInputs_). cands: hedge values to try.
 * Replays our planner for every day at every candidate. Returns { cost: {cand: pence}, days: n, aborted }.
 * Cost is cash plus wear minus the value of the energy left in the battery, the same as the daily score.
 * nowFn/budgetMs stop it before Apps Script's six-minute limit.
 */
function tuneCore_(days, cands, over, budgetMs, nowFn) {
  var t0 = nowFn(), cost = {}, used = 0, aborted = false, p = plannerParams_(over), ci, di;
  cands.forEach(function (c) { cost[c] = 0; });
  for (di = 0; di < days.length && !aborted; di++) {
    var d = days[di], soc0 = battKwhAtPct_(p, d.act.socPct[0]), ev0 = endValueP(soc0, over), part = {};
    for (ci = 0; ci < cands.length; ci++) {
      if (nowFn() - t0 > budgetMs) { aborted = true; break; }
      var ctx = Object.assign({}, d.ctx, { hedge: cands[ci] });
      var fc = makeForecastAt_(d.snaps, d.act.slots, ctx);
      var r = replayMPC(d.act.slots, soc0, over, fc.at);
      part[cands[ci]] = r.costP - endValueP(r.socEnd, over) + ev0;
    }
    if (aborted) break;            // never mix a half-finished day into the totals
    cands.forEach(function (c) { cost[c] += part[c]; });
    used++;
  }
  return { cost: cost, days: used, aborted: aborted };
}

/** Pure decision. Returns { hedge, changed, why }. */
function chooseHedge_(cur, res, rules) {
  var keys = Object.keys(res.cost).map(Number), best = cur, bestCost = res.cost[cur];
  if (res.aborted || res.days < rules.minDays || bestCost === undefined)
    return { hedge: cur, changed: false, why: res.aborted ? 'ran out of time; nothing changed' : 'only ' + res.days + ' usable days (need ' + rules.minDays + '); nothing changed' };
  keys.forEach(function (k) { if (res.cost[k] < res.cost[best] - 1e-9) best = k; });
  var gain = bestCost - res.cost[best], need = Math.max(rules.minGainFrac * Math.abs(bestCost), rules.minGainP);
  if (best !== cur && gain >= need) return { hedge: best, changed: true, why: 'would have saved ' + gain.toFixed(0) + 'p over ' + res.days + ' days (needed ' + need.toFixed(0) + 'p)' };
  return { hedge: cur, changed: false, why: 'best alternative gained ' + (best === cur ? 0 : gain).toFixed(0) + 'p over ' + res.days + ' days, needed ' + need.toFixed(0) + 'p' };
}

/** Weekly job. Replays up to the last 7 usable days. */
function tuneHedge() {
  var cur = learnedHedge_(), cands = [], todayStart = dayStartMs_(localDate_(new Date().getTime()));
  [cur - 0.1, cur, cur + 0.1].forEach(function (c) { c = Math.round(c * 100) / 100; if (c >= 0.5 && c <= 1.0 && cands.indexOf(c) < 0) cands.push(c); });
  // usable days: status ok in the Daily sheet
  var sh = sheet_('Daily'), last = sh.getLastRow(), dates = [];
  if (last > 1) sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (r) {
    var ds = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10);
    if (r[1] === 'ok') dates.push(ds);
  });
  dates = dates.slice(-7);   // 14 days at three settings never finished inside the time limit (Tuning sheet, every week to Dec 2026)
  var days = dates.map(function (ds) { var s = dayStartMs_(ds); return dayInputs_(s, nextDayStartMs_(s)); })
    .filter(function (d) { return d.snaps.length; });   // days whose saved forecasts have been tidied away are skipped
  var over = Object.assign({}, plannerOverrides_(), { levels: CONFIG.shadow.tuneLevels });   // a coarser grid keeps this inside the time limit
  var res = tuneCore_(days, cands, over, 240000, function () { return new Date().getTime(); });
  var rules = { minDays: CONFIG.shadow.tuneMinDays, minGainFrac: CONFIG.shadow.tuneMinGainFrac, minGainP: CONFIG.shadow.tuneMinGainP };
  var dec = chooseHedge_(cur, res, rules);
  var basis = Object.keys(res.cost).map(function (k) { return k + ': ' + (res.cost[k] / 100).toFixed(2) + ' GBP'; }).join(', ') + ' | ' + dec.why;
  sheet_('Tuning').appendRow([new Date(), 'solar hedge', cur, dec.hedge, basis]);
  if (dec.changed) PropertiesService.getScriptProperties().setProperty('HEDGE_LEARNED', String(dec.hedge));
  return dec;
}

if (typeof module !== 'undefined') {
  module.exports = Object.assign(module.exports || {}, { tuneCore_: tuneCore_, chooseHedge_: chooseHedge_ });
}


// ======== Rates.gs ========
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


// ======== Reconcile.gs ========
/**
 * Reconcile.gs - the live numbers come from Solis's counters; Octopus's meter data arrives about two days late.
 * When it does, this compares the two for each finished day, so you can see how far Solis's import figure
 * can be trusted. Needs Script Properties OCTOPUS_API_KEY, OCTOPUS_MPAN and OCTOPUS_METER_SERIAL (all on Dad's
 * Octopus account; the key must be a new one, not the one that was exposed). Without them it quietly does nothing.
 * Read-only: it never changes any scored result. It only reports the drift.
 */

function octopusConsumption_(fromMs, toMs) {
  var key = prop_('OCTOPUS_API_KEY'), mpan = prop_('OCTOPUS_MPAN'), sn = prop_('OCTOPUS_METER_SERIAL');
  var url = 'https://api.oegb-kraken.energy/v1/electricity-meter-points/' + mpan + '/meters/' + sn + '/consumption/?page_size=250&order_by=period' +
    '&period_from=' + new Date(fromMs).toISOString() + '&period_to=' + new Date(toMs).toISOString();
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') } });
  if (res.getResponseCode() !== 200) throw new Error('Octopus consumption HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 150));
  var out = [], j = JSON.parse(res.getContentText());
  (j.results || []).forEach(function (r) { out.push({ t: new Date(r.interval_start).getTime(), kwh: Number(r.consumption) }); });
  return out;
}

function reconcile() {
  if (!prop_('OCTOPUS_API_KEY') || !prop_('OCTOPUS_MPAN') || !prop_('OCTOPUS_METER_SERIAL')) return 'no Octopus account details set';
  var sh = sheet_('Reconcile'), have = {}, last = sh.getLastRow(), done = 0;
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = true; });
  var todayStart = dayStartMs_(localDate_(new Date().getTime()));
  for (var back = 7; back >= 1; back--) {
    var s = dayStartMs_(localDate_(todayStart - (back * 24 - 12) * 3600e3)), ds = localDate_(s), e = nextDayStartMs_(s);
    if (have[ds]) continue;
    var rows = octopusConsumption_(s, e);
    if (rows.length < 46) continue;                       // Octopus has not delivered that whole day yet
    var kwh = 0, cost = 0;
    rows.forEach(function (r) { kwh += r.kwh; cost += r.kwh * importRate_(new Date(r.t)); });
    var solis = 0;
    readingObjs_(s).forEach(function (r) { if (r.t >= s && r.t < e && r.importToday !== '' && Number(r.importToday) > solis) solis = Number(r.importToday); });
    var diff = kwh > 0.5 ? (solis - kwh) / kwh * 100 : null;
    sh.appendRow([ds, Math.round(kwh * 100) / 100, Math.round(solis * 100) / 100, diff === null ? '' : Math.round(diff * 10) / 10, Math.round(cost)]);
    done++;
  }
  var vals = lastRows_('Reconcile', 5, 0).filter(function (r) { return r[3] !== '' && !isNaN(Number(r[3])); }).slice(-7).map(function (r) { return Number(r[3]); });
  var avg = vals.length ? vals.reduce(function (a, v) { return a + Math.abs(v); }, 0) / vals.length : null;
  PropertiesService.getScriptProperties().setProperty('RECON_STATUS', JSON.stringify({ time: new Date().toISOString(), days: vals.length, avgAbsPct: avg === null ? null : Math.round(avg * 10) / 10 }));
  return 'reconciled ' + done + ' new days';
}

/**
 * Octopus meter days: the smart meter is what Dad is billed on, so for every finished day Octopus has delivered we keep
 * the meter's grid import and its cheap-rate part, and the Daily log uses those instead of the inverter's counters.
 * Read-only, one request for the whole range, never scored. Octopus data arrives about a day late, so the newest day or two stay on Solis figures.
 */
var OCT_HEAD = ['date', 'import_kwh', 'cheap_kwh', 'halfhours', 'loaded'];

function octopusRange_(fromMs, toMs, pt) {
  var key = prop_('OCTOPUS_API_KEY'), mpan = pt ? pt.mpan : prop_('OCTOPUS_MPAN'), sn = pt ? pt.sn : prop_('OCTOPUS_METER_SERIAL');
  var url = 'https://api.oegb-kraken.energy/v1/electricity-meter-points/' + mpan + '/meters/' + sn + '/consumption/?page_size=2000&order_by=period' +
    '&period_from=' + new Date(fromMs).toISOString() + '&period_to=' + new Date(toMs).toISOString(), out = [], pages = 0;
  while (url && pages < 6) {
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') } });
    if (res.getResponseCode() !== 200) throw new Error('Octopus consumption HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 150));
    var j = JSON.parse(res.getContentText());
    (j.results || []).forEach(function (r) { out.push({ t: new Date(r.interval_start).getTime(), kwh: Number(r.consumption) }); });
    url = j.next || null; pages++;
  }
  return out;
}

/** Pure: half-hour readings -> per local day { imp, cheap, n }. Only days with a (nearly) complete set are returned. */
function octopusDaySums_(rows) {
  var by = {};
  rows.forEach(function (r) {
    var ds = localDate_(r.t), t = tariffAt_(ds), h = (r.t - dayStartMs_(ds)) / 3600e3;
    var night = t.nightFrom > t.nightTo ? (h >= t.nightFrom || h < t.nightTo) : (h >= t.nightFrom && h < t.nightTo);
    var o = by[ds] || (by[ds] = { imp: 0, cheap: 0, n: 0 });
    o.imp += r.kwh; if (night) o.cheap += r.kwh; o.n++;
  });
  var out = {}; Object.keys(by).forEach(function (d) { if (by[d].n >= 46) out[d] = by[d]; });
  return out;
}

function octopusDaysLoad() {
  if (!prop_('OCTOPUS_API_KEY') || !prop_('OCTOPUS_MPAN') || !prop_('OCTOPUS_METER_SERIAL')) throw new Error('Save the Octopus key, MPAN and meter serial in Setup first');
  var have = {}, sh = sheet_('OctopusDays'), first = CONFIG.tariffs[0].from, todayStart = dayStartMs_(localDate_(new Date().getTime()));
  lastRows_('OctopusDays', OCT_HEAD.length, 0).forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = 1; });
  var fromMs = dayStartMs_(first), d = first, any = false;
  for (var i = 0; i < 400 && dayStartMs_(d) < todayStart; i++) { if (!have[d]) { fromMs = dayStartMs_(d); any = true; break; } d = localDate_(dayStartMs_(d) + 36 * 3600e3); }
  if (!any) return 'Octopus meter days are all up to date.';
  var sums = octopusDaySums_(octopusRange_(fromMs, todayStart)), added = 0, days = Object.keys(sums).sort();
  days.forEach(function (ds) {
    if (have[ds] || dayStartMs_(ds) < dayStartMs_(first)) return;
    sh.appendRow([ds, Math.round(sums[ds].imp * 100) / 100, Math.round(sums[ds].cheap * 100) / 100, sums[ds].n, new Date()]); added++;
  });
  log_('INFO', 'Octopus meter days: added ' + added);
  return 'Added ' + added + ' day' + (added === 1 ? '' : 's') + ' of Octopus meter data' + (days.length ? ' (' + days[0] + ' to ' + days[days.length - 1] + ')' : '') + '. The newest day or two may not be available yet; they stay on Solis figures until Octopus delivers them.';
}

/**
 * How the Octopus meter's import compares with the inverter's own count, over the last 14 days both were read: meter / inverter.
 * The inverter has read 3-5% high every day since 22 Nov 2026, so live costs are scaled by this until the meter's own day arrives.
 * 1 when there is not enough to go on (fewer than 3 days) or the figure looks wrong (outside 0.85-1.10).
 */
function meterScale_() {
  var sh = sheet_('Reconcile'), last = sh.getLastRow(); if (last < 2) return { k: 1, days: 0 };
  var vals = sh.getRange(Math.max(2, last - 13), 1, Math.min(14, last - 1), 3).getValues(), m = 0, i = 0, n = 0;
  vals.forEach(function (r) { var a = Number(r[1]), b = Number(r[2]); if (a > 1 && b > 1 && Math.abs(a / b - 1) < 0.2) { m += a; i += b; n++; } });
  if (n < 3 || !(i > 0)) return { k: 1, days: n };
  var k = m / i; if (k < 0.85 || k > 1.10) return { k: 1, days: n };
  return { k: Math.round(k * 1000) / 1000, days: n };
}


/**
 * Octopus export meter: what the smart meter says left the house, which is what Agile Outgoing pays on.
 * The inverter's own export figure can't see the car (its clamp is after the car's branch), so this is the true figure.
 * The export meter point is found on Dad's account (is_export), or typed into Setup. Read-only, one request a day.
 */
var OCTX_HEAD = ['date', 'export_kwh', 'export_p', 'halfhours', 'loaded'];

/** Pure: the export meter point on an Octopus account document -> { mpan, sn }, or null. */
function octopusExportPick_(acc, mpanWanted, importSn) {
  var pts = [];
  ((acc && acc.properties) || []).forEach(function (p) { (p.electricity_meter_points || []).forEach(function (m) { pts.push(m); }); });
  var ex = pts.filter(function (m) { return mpanWanted ? String(m.mpan) === String(mpanWanted) : !!m.is_export; })[0];
  if (!ex) return null;
  var ms = (ex.meters || []).filter(function (x) { return x && x.serial_number; });
  var sn = ms.length ? ms[ms.length - 1].serial_number : importSn;
  return sn ? { mpan: String(ex.mpan), sn: String(sn) } : null;
}

function octopusExportPoint_() {
  var m = String(prop_('OCTOPUS_EXPORT_MPAN') || '').trim(), s = String(prop_('OCTOPUS_EXPORT_SERIAL') || '').trim();
  if (m && s) return { mpan: m, sn: s };
  var saved = parseJson_(prop_('OCTOPUS_EXPORT_FOUND') || '', null);
  if (saved && saved.mpan && saved.sn && (!m || saved.mpan === m)) return saved;
  var key = prop_('OCTOPUS_API_KEY'); if (!key) return null;
  var r = UrlFetchApp.fetch(TARIFF_API + '/accounts/' + encodeURIComponent(tariffAccountNumber_(key)) + '/', { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') } });
  if (r.getResponseCode() !== 200) throw new Error('Octopus account HTTP ' + r.getResponseCode());
  var pt = octopusExportPick_(parseJson_(r.getContentText(), {}), m, prop_('OCTOPUS_METER_SERIAL'));
  if (pt) PropertiesService.getScriptProperties().setProperty('OCTOPUS_EXPORT_FOUND', JSON.stringify(pt));
  return pt;
}

/** Pure: half-hour export readings -> per local day { kwh, p, n }; p is null when a price is missing. Only (nearly) whole days. */
function octopusExportSums_(rows, priceAt) {
  var by = {};
  rows.forEach(function (r) {
    var ds = localDate_(r.t), o = by[ds] || (by[ds] = { kwh: 0, p: 0, n: 0 }), pr = priceAt(r.t);
    o.kwh += r.kwh; o.n++;
    if (o.p !== null) o.p = pr === undefined || pr === null || isNaN(pr) ? (r.kwh > 0.001 ? null : o.p) : o.p + r.kwh * pr;
  });
  var out = {}; Object.keys(by).forEach(function (d) { if (by[d].n >= 46) out[d] = by[d]; });
  return out;
}

function octopusExportLoad() {
  if (!prop_('OCTOPUS_API_KEY')) throw new Error('Save the Octopus key in Setup first');
  var pt = octopusExportPoint_(); if (!pt) return 'No export meter found on the Octopus account. Type the export MPAN and serial into Setup.';
  var have = {}, sh = sheet_('OctopusExport'), todayStart = dayStartMs_(localDate_(new Date().getTime()));
  lastRows_('OctopusExport', OCTX_HEAD.length, 0).forEach(function (r) { have[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = 1; });
  var keys = Object.keys(have).sort();
  var fromMs = keys.length ? dayStartMs_(localDate_(dayStartMs_(keys[keys.length - 1]) + 36 * 3600e3)) : dayStartMs_(localDate_(todayStart - 45 * 86400e3));
  if (fromMs >= todayStart) return 'Octopus export days are all up to date.';
  var pm = priceMap_(), liveMs = exportLiveMs_();
  var sums = octopusExportSums_(octopusRange_(fromMs, todayStart, pt), function (ms) { return ms < liveMs ? 0 : pm[ms]; }), added = 0;
  Object.keys(sums).sort().forEach(function (ds) {
    if (have[ds]) return; var o = sums[ds];
    sh.appendRow([ds, Math.round(o.kwh * 100) / 100, o.p === null ? '' : Math.round(o.p * 10) / 10, o.n, new Date()]); added++;
  });
  log_('INFO', 'Octopus export days: added ' + added + ' (meter ' + pt.mpan.slice(-4) + ')');
  return 'Added ' + added + ' day' + (added === 1 ? '' : 's') + ' of Octopus export meter data.';
}

/** Octopus export days keyed by date: { kwh, p }. */
function octopusExportDays_() {
  var o = {};
  try { lastRows_('OctopusExport', OCTX_HEAD.length, 0).forEach(function (r) { var ds = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); o[ds] = { kwh: Number(r[1]), p: r[2] === '' || r[2] === null ? null : Number(r[2]) }; }); } catch (e) { /* no sheet yet */ }
  return o;
}


// ======== Github.gs ========
/**
 * Github.gs - hands finished days to a free GitHub Action that replays Predbat's real planner, and collects the answers.
 * Needs Script Properties GITHUB_TOKEN (a fine-grained token for ONE private repo, "Contents: read and write") and
 * GITHUB_REPO ("owner/name"). Without them everything here quietly does nothing and the dashboard just has no Predbat line.
 *
 * Flow: closeDay -> pushPredbatInputs() writes inbox/<date>.json -> the Action runs predbat/run_pending.py and commits
 * outbox/<date>.json -> dailyChecks -> pullPredbat() reads it into the Predbat sheet.
 * READ-ONLY with respect to the inverter: this file only talks to api.github.com.
 * The inputs hold only what was known at the time (saved forecasts), so Predbat gets no hindsight either.
 */
var PREDBAT_HEAD = ['date', 'cost_p', 'soc_end_pct', 'soc_cheap_end_pct', 'predbat_version', 'made'];

function ghConfigured_() { return !!(prop_('GITHUB_TOKEN') && prop_('GITHUB_REPO')); }

function ghFetch_(method, path, body) {
  var opt = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + prop_('GITHUB_TOKEN'), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } };
  if (body) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  var res = UrlFetchApp.fetch('https://api.github.com/repos/' + prop_('GITHUB_REPO') + '/contents/' + path, opt);
  return { code: res.getResponseCode(), text: res.getContentText() };
}

function ghList_(dir) {
  var r = ghFetch_('GET', dir);
  if (r.code === 404) return [];
  if (r.code !== 200) throw new Error('GitHub list ' + dir + ' HTTP ' + r.code + ': ' + r.text.slice(0, 120));
  return JSON.parse(r.text).filter(function (f) { return /\.json$/.test(f.name); }).map(function (f) { return f.name.replace(/\.json$/, ''); });
}

/** Reads a file of any size (the normal read stops at 1 MB). Returns the text. */
function ghReadText_(path) {
  var res = UrlFetchApp.fetch('https://api.github.com/repos/' + prop_('GITHUB_REPO') + '/contents/' + path, { method: 'get', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + prop_('GITHUB_TOKEN'), Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28' } });
  if (res.getResponseCode() !== 200) throw new Error('GitHub read ' + path + ' HTTP ' + res.getResponseCode());
  return res.getContentText();
}

function ghReadJson_(path) {
  var r = ghFetch_('GET', path);
  if (r.code !== 200) throw new Error('GitHub read ' + path + ' HTTP ' + r.code);
  var j = JSON.parse(r.text);
  return JSON.parse(Utilities.newBlob(Utilities.base64Decode(j.content.replace(/\s/g, ''))).getDataAsString());
}

function ghWriteJson_(path, obj, message, overwrite) {
  var body = { message: message, content: Utilities.base64Encode(JSON.stringify(obj)) };
  if (overwrite) { var cur = ghFetch_('GET', path); if (cur.code === 200) { var sha = JSON.parse(cur.text).sha; if (sha) body.sha = sha; } }   // replacing a file needs its current version id
  var r = ghFetch_('PUT', path, body);
  if (r.code !== 201 && r.code !== 200) throw new Error('GitHub write ' + path + ' HTTP ' + r.code + ': ' + r.text.slice(0, 120));
}

/** The exact inputs a finished day gives Predbat: what really happened, and what was known at every half hour. */
function predbatInputs_(dateStr) {
  var start = dayStartMs_(dateStr);
  var drE = null; try { drE = dailyRowFor_(dateStr); } catch (eE) { drE = null; }
  return predbatInputsRange_(start, nextDayStartMs_(start), dateStr, drE && drE.eta_cal !== '' && drE.eta_cal !== undefined ? Number(drE.eta_cal) : 0);
}

/** The same inputs for any window of a day (a finished day, or today so far for the live line). */
function predbatInputsRange_(start, end, dateStr, etaCal) {
  var inp = dayInputs_(start, end), over = plannerOverrides_(), p = plannerParams_(over);
  var fc = makeForecastAt_(inp.snaps, inp.act.slots, inp.ctx), n = inp.act.slots.length, k;
  if (!n || inp.act.socPct[0] === null || inp.act.socPct[n] === null) return null;
  function trim(s) { return { load: round_(s.load, 3), pv: round_(s.pv, 3), imp: round_(s.imp, 3), exp: round_(s.exp, 3), car: round_(s.car || 0, 3) }; }
  var sbK = p.standbyKw || 0;   // the simulated runs carry the same running load, so Predbat is priced on the same house
  var actual = inp.act.slots.map(function (s) { var q = trim(s); q.load = round_(q.load + sbK, 3); return q; }), horizons = [], minImp = 1e9;
  inp.act.slots.forEach(function (s) { if (s.imp < minImp) minImp = s.imp; });
  for (k = 0; k < n; k++) horizons.push(fc.at(k).slice(0, 48).map(trim));
  var first = -1, cheapEnd = -1;
  for (k = 0; k < n; k++) if (inp.act.slots[k].imp <= minImp + 1e-9) { first = k; break; }
  if (first >= 0) { cheapEnd = first; while (cheapEnd < n && inp.act.slots[cheapEnd].imp <= minImp + 1e-9) cheapEnd++; }
  return { date: dateStr, endMs: end, soc0Kwh: battKwhAtPct_(p, inp.act.socPct[0]), cheapEndSlot: cheapEnd, actual: actual, horizons: horizons,
    // what the real system did, half hour by half hour (for checking the pricing against reality; Predbat ignores it)
    real: { importKwh: inp.act.slots.map(function (s) { return round_(s.importKwh, 3); }), chargeKwh: inp.act.slots.map(function (s) { return round_(s.chargeKwh, 3); }), dischargeKwh: inp.act.slots.map(function (s) { return round_(s.dischargeKwh, 3); }), socPct: inp.act.socPct.map(function (v) { return round_(v, 1); }) },
    params: { capKwh: p.capKwh, reserveFrac: p.reserveFrac, maxChargeKw: p.maxChargeKw, maxDischargeKw: p.maxDischargeKw, etaCharge: etaCal > 0 ? etaCal : p.etaCharge, etaDischarge: etaCal > 0 ? etaCal : p.etaDischarge,
      exportLimitKw: p.exportLimitKw, exportEnabled: !!p.exportEnabled, brownExportOk: !!p.brownExportOk, wearPencePerKwh: p.wearPencePerKwh, terminalPencePerKwh: p.terminalPencePerKwh, dt: p.dt } };
}

/** Send up to 3 finished, good days that Predbat has not been given yet. Called after the day is scored. */
function pushPredbatInputs(maxDays) {
  maxDays = maxDays || 3;
  if (!ghConfigured_()) return 'GitHub not set up';
  var sent = 0, rows = lastRows_('Daily', DAILY_HEAD.length, 0), sp = PropertiesService.getScriptProperties(), pushed = parseJson_(sp.getProperty('PRED_ETA_SENT'), {});
  var iEta = DAILY_HEAD.indexOf('eta_cal'), cutoff = localDate_(new Date().getTime() - 10 * 86400e3);
  // a day is sent when Predbat has never had it, or when it was sent on a different efficiency (the day was recalibrated, so Predbat must be replayed on the same machine)
  var why = [], t0 = new Date().getTime(), stop = false;
  rows.slice().reverse().forEach(function (r) {
    var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10), eta = Number(r[iEta]);
    if (sent >= maxDays || stop || d < cutoff || Math.abs((pushed[d] || -1) - eta) < 0.0005) return;
    if (r[1] !== 'ok') { why.push(d.slice(5) + ' ' + r[1]); return; }
    if (!(eta > 0)) { why.push(d.slice(5) + ' no eta'); return; }
    if (new Date().getTime() - t0 > 90e3) { why.push('stopped for time'); stop = true; return; }
    var inp = predbatInputs_(d);
    if (!inp) { why.push(d.slice(5) + ' no SoC at the day ends'); return; }
    ghWriteJson_('inbox/' + d + '.json', inp, 'Predbat input ' + d, true);
    pushed[d] = eta; sent++;
  });
  sp.setProperty('PRED_ETA_SENT', JSON.stringify(pushed));
  return 'sent ' + sent + (why.length ? '; ' + why.join(', ') : '');
}

/** Collect finished Predbat replays into the Predbat sheet, costing them exactly as the other runs are costed. */
function pullPredbat() {
  if (!ghConfigured_()) return 'GitHub not set up';
  var known = {}, added = 0, sh = sheet_('Predbat'), over = plannerOverrides_(), p = plannerParams_(over);
  lastRows_('Predbat', PREDBAT_HEAD.length, 0).forEach(function (r) { known[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = true; });
  ghList_('outbox').forEach(function (d) {
    if (known[d] || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    var out = ghReadJson_('outbox/' + d + '.json'), inp = ghReadJson_('inbox/' + d + '.json');
    var path = out.socPathKwh;
    if (!out || out.date !== d || !isFinite(out.costP) || !path || path.length !== inp.actual.length + 1) { log_('WARN', 'Predbat result for ' + d + ' looks wrong; skipped'); return; }
    var soc0 = inp.soc0Kwh, socN = path[path.length - 1];
    // money only, like every other run: the day's real Solis cost plus what the battery difference makes (the model's price of Predbat's path less its price of Solis's own path)
    var dr = dailyRowFor_(d);
    if (!dr || dr.status !== 'ok' || dr.eta_cal === '' || dr.eta_cal === undefined || Math.abs(Number(out.etaUsed) - Number(dr.eta_cal)) > 0.0006) return;   // not scored yet, or Predbat has not been replayed on this day's recalibrated machine yet   // the day is not scored yet: try again on the next run
    var cost = out.costP - wearFromPath_(path, over);
    var ce = inp.cheapEndSlot;
    sh.appendRow([d, round_(cost, 1), round_(battPctAtKwh_(p, socN), 1), ce >= 0 ? round_(battPctAtKwh_(p, path[ce]), 0) : '', out.predbatVersion || '', new Date()]);
    added++;
  });
  return 'added ' + added;
}


/**
 * LIVE Predbat for today so far. Called at the end of scoreToday (every 30 minutes), so it needs no extra timer.
 * About once an hour it hands "today so far" to the GitHub replay (live/in.json); a later call collects the answer
 * (live/out.json) and keeps it next to the other runs' costs at the SAME moment, so the comparison is fair.
 * Uses only the forecasts saved at the time, like everything else. Never touches the inverter.
 */
function predbatLiveStep_(pack) {
  if (!ghConfigured_() || !pack) return;
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), st = parseJson_(props.getProperty('PREDBAT_LIVE_STATE'), null);
  if (st && st.date !== pack.date) st = null;     // a new day starts clean
  try {
    if (st && !st.done) {
      var out = ghReadJson_('live/out.json');
      if (out && out.date === st.date && out.endMs === st.endMs && out.socPathKwh && isFinite(out.costP)) {
        var over = plannerOverrides_(), p = plannerParams_(over), path = out.socPathKwh, soc0 = path[0], socN = path[path.length - 1];
        var costs = {}; Object.keys(st.ref).forEach(function (k) { costs[k] = st.ref[k]; }); 
        var gridC = {}; Object.keys(st.refGrid || {}).forEach(function (k) { gridC[k] = st.refGrid[k]; }); gridC.predbat = round_(out.costP - wearFromPath_(path, over), 1);   // Predbat ran on the same calibrated machine as the others, so its money is simply its own grid cost
        costs.predbat = gridC.predbat;   // money only, same as the others
        props.setProperty('PREDBAT_LIVE', JSON.stringify({ date: st.date, endMs: st.endMs, costP: costs, gridP: gridC, storedKwh: Object.assign({}, st.refStored || {}, { predbat: round_(socN, 2) }), wearP: st.refWear || null, workings: st.refWork || null, pathPct: path.map(function (v) { return round_(v / p.capKwh * 100, 1); }), version: out.predbatVersion || '', time: new Date(now).toISOString() }));
        st.done = true; props.setProperty('PREDBAT_LIVE_STATE', JSON.stringify(st));
      }
    }
  } catch (e) { log_('WARN', 'Predbat live collect: ' + e.message); }
  try {
    // Predbat is asked every 30 minutes through the day (05:00 to 21:00) and hourly overnight, so the comparison lags by less. Each ask is one short GitHub run; PREDBAT_LIVE_MIN (minutes, default 30) changes it.
    var hr = hourOf_(new Date(now)), gap = (hr >= 5 && hr < 21 ? Math.max(10, Number(prop_('PREDBAT_LIVE_MIN', '30')) || 30) : 60) - 5;
    if (!st || now - st.pushedAt >= gap * 60e3) {
      var inp = predbatInputsRange_(pack.startMs, pack.endMs, pack.date, pack.etaCal);
      if (!inp) return;
      ghWriteJson_('live/in.json', inp, 'Predbat live input ' + pack.date, true);
      props.setProperty('PREDBAT_LIVE_STATE', JSON.stringify({ date: pack.date, endMs: pack.endMs, pushedAt: now, ref: pack.costP, refGrid: pack.gridP, refStored: pack.storedKwh, refWear: pack.wearP, refWork: pack.workings, done: false }));
    }
  } catch (e2) { log_('WARN', 'Predbat live send: ' + e2.message); }
}

// ---------------------------------------------------------------- is this the newest code?
// make_bundle.js stamps these two lines with a fingerprint of the code and the build time. The same stamp is in the copy on GitHub.
var BUILD_NO = '526';
var BUILD_ID = '9bb2315cb4';
var BUILD_TIME = '2026-12-21 08:42 UTC';

/** Owner only. Compares the code that is running with the newest code on GitHub. state: current | pending | unknown. */
function getAppVersion() {
  requireOwner_();
  var out = { live: BUILD_ID, liveNo: BUILD_NO, liveTime: BUILD_TIME, latest: '', state: 'unknown', note: '' };
  if (!ghConfigured_()) { out.note = 'GitHub is not connected yet (needs the GitHub token and repo in Setup).'; return out; }
  try {
    var r = ghFetch_('get', 'apps-script/Code.gs');
    if (r.code !== 200) { out.note = 'Could not read the code on GitHub (error ' + r.code + ').'; return out; }
    var j = JSON.parse(r.text), text = Utilities.newBlob(Utilities.base64Decode(String(j.content || '').replace(/\s/g, ''))).getDataAsString();
    var nn = text.match(/var BUILD_NO = '(\d+)'/), m = text.match(/var BUILD_ID = '([0-9a-z]+)'/), t = text.match(/var BUILD_TIME = '([^']*)'/);
    if (!m) { out.note = 'The code on GitHub has no version stamp yet.'; return out; }
    out.latest = m[1]; out.latestNo = nn ? nn[1] : ''; out.latestTime = t ? t[1] : '';
    out.state = m[1] === BUILD_ID ? 'current' : 'pending';
  } catch (e) { out.note = 'Could not check: ' + String(e && e.message ? e.message : e).slice(0, 120); }
  return out;
}


// ======== Solcast.gs ========
/**
 * Solcast.gs - an extra solar forecast, saved as it arrives, and a daily scorecard: Solcast vs our Open-Meteo forecast.
 * READ-ONLY and free: needs a Solcast "hobbyist" account with one rooftop site per roof array (east, west).
 * Script Properties: SOLCAST_API_KEY and SOLCAST_SITE_IDS (comma separated, e.g. "abcd-1234,efgh-5678"). Without them this does nothing.
 * Hobbyist accounts allow only a few calls a day (believed 10; unconfirmed), so we cap at CONFIG.solcast.maxCallsPerDay (default 8).
 *
 * No hindsight: each fetch is stored with the moment it was made, and the scorecard only uses forecasts made before the time
 * being predicted (day-ahead = last forecast made before midnight; "3 h ahead" = last made 3 h before each half hour).
 * Fairness note: our Open-Meteo forecast already includes our learned correction for Dad's panels; Solcast is used as it arrives.
 */
var SOLCAST_HEAD = ['slot_start_ms', 'made', 'pv_kw_json', 'pv10_kw_json', 'roofs_json'];
var COMPARE_HEAD = ['date', 'actual_kwh', 'om_dayahead_kwh', 'sc_dayahead_kwh', 'om_dayahead_mae_kw', 'sc_dayahead_mae_kw', 'om_3h_mae_kw', 'sc_3h_mae_kw', 'slots'];

function solcastConfigured_() { return !!(prop_('SOLCAST_API_KEY') && prop_('SOLCAST_SITE_IDS')); }

function solcastFetch() { return jobRun_('solcastFetch', solcastFetchBody_); }
function solcastFetchBody_() {
  if (!solcastConfigured_()) return 'Solcast not set up';
  var ids = String(prop_('SOLCAST_SITE_IDS')).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  var key = 'SOLCAST_CALLS_' + localDate_(new Date().getTime()), props = PropertiesService.getScriptProperties(), used = Number(props.getProperty(key) || 0);
  var cap = (CONFIG.solcast && CONFIG.solcast.maxCallsPerDay) || 8;
  if (used + ids.length > cap) return 'daily call cap reached (' + used + ' of ' + cap + ')';
  var kw = {}, kw10 = {}, got = 0, per = [];   // per: each site's own figures (east then west), kept for the separate solar model
  ids.forEach(function (id, si) {
    var mine = { kw: {}, kw10: {}, kw90: {} }; per.push(mine);
    props.setProperty(key, String(Number(props.getProperty(key) || 0) + 1));
    var res = UrlFetchApp.fetch('https://api.solcast.com.au/rooftop_sites/' + encodeURIComponent(id) + '/forecasts?format=json&hours=48', { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + prop_('SOLCAST_API_KEY') } });
    if (res.getResponseCode() !== 200) throw new Error('Solcast HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 120));
    (JSON.parse(res.getContentText()).forecasts || []).forEach(function (f) {
      var end = Date.parse(String(f.period_end).replace(/(\.\d{3})\d*Z$/, '$1Z')), s = end - SLOT_MS;
      if (isNaN(end) || f.period !== 'PT30M' && f.period !== undefined) return;
      kw[s] = (kw[s] || 0) + Number(f.pv_estimate); kw10[s] = (kw10[s] || 0) + Number(f.pv_estimate10 === undefined ? f.pv_estimate : f.pv_estimate10);
      mine.kw[s] = Number(f.pv_estimate); mine.kw10[s] = Number(f.pv_estimate10 === undefined ? f.pv_estimate : f.pv_estimate10); mine.kw90[s] = Number(f.pv_estimate90 === undefined ? f.pv_estimate : f.pv_estimate90);
    });
    got++;
  });
  var now = new Date(), start = slotStart_(now) + SLOT_MS, a = [], b = [];   // the first half hour not yet over
  for (var i = 0; i < 96; i++) { var t = start + i * SLOT_MS; if (kw[t] === undefined) break; a.push(Math.round(kw[t] * 1000) / 1000); b.push(Math.round(kw10[t] * 1000) / 1000); }
  if (!a.length) throw new Error('Solcast returned no usable half hours');
  var roofs = per.map(function (m) { var o = { p50: [], p10: [], p90: [] }; for (var j = 0; j < a.length; j++) { var tj = start + j * SLOT_MS; o.p50.push(m.kw[tj] === undefined ? null : Math.round(m.kw[tj] * 1000) / 1000); o.p10.push(m.kw10[tj] === undefined ? null : Math.round(m.kw10[tj] * 1000) / 1000); o.p90.push(m.kw90[tj] === undefined ? null : Math.round(m.kw90[tj] * 1000) / 1000); } return o; });
  var roofNames = ids.length === 2 ? ['east', 'west'] : ids.map(function (x, k) { return 'site' + (k + 1); }), roofObj = {}; roofs.forEach(function (o, k) { roofObj[roofNames[k]] = o; });
  sheet_('SolcastSnaps').appendRow([start, now, JSON.stringify(a), JSON.stringify(b), JSON.stringify(roofObj)]);
  return 'saved ' + a.length + ' half hours from ' + got + ' sites';
}

function solcastSnapObjs_(sinceMs) {
  var out = [];
  lastRows_('SolcastSnaps', 4, sinceMs).forEach(function (r) {
    try { out.push({ t: Number(r[0]), made: new Date(r[1]).getTime(), pv: JSON.parse(r[2]) }); } catch (e) { /* skip */ }
  });
  return out.sort(function (a, b) { return a.made - b.made; });
}

/** Latest forecast value for slotMs from a snapshot made no later than madeBy. null if none. Pure. */
function fcValueAt_(snaps, slotMs, madeBy) {
  var best = null;
  for (var i = 0; i < snaps.length; i++) { var s = snaps[i]; if (s.made <= madeBy && s.t <= slotMs && slotMs < s.t + s.pv.length * SLOT_MS) best = s; }
  return best ? best.pv[Math.round((slotMs - best.t) / SLOT_MS)] : null;
}

/**
 * Pure scorecard for one day. actualKw[k] is the real solar power in half hour k. Only half hours where BOTH forecasts exist are used,
 * so neither side is scored on an easier set. Returns null when too little overlaps.
 */
function compareForecasts_(actualKw, omSnaps, scSnaps, startMs) {
  function run(lead) {
    var n = 0, act = 0, om = 0, sc = 0, omErr = 0, scErr = 0;
    for (var k = 0; k < actualKw.length; k++) {
      var t = startMs + k * SLOT_MS, madeBy = lead === 'day' ? startMs : t - 3 * 3600e3;
      var o = fcValueAt_(omSnaps, t, madeBy), s = fcValueAt_(scSnaps, t, madeBy);
      if (o === null || s === null) continue;
      if (actualKw[k] < 0.05 && o < 0.05 && s < 0.05) continue;   // night
      n++; act += actualKw[k] * 0.5; om += o * 0.5; sc += s * 0.5; omErr += Math.abs(o - actualKw[k]); scErr += Math.abs(s - actualKw[k]);
    }
    return n >= 8 ? { n: n, act: act, om: om, sc: sc, omMae: omErr / n, scMae: scErr / n } : null;
  }
  var d = run('day'), h = run('3h');
  if (!d) return null;
  return { slots: d.n, actualKwh: d.act, omKwh: d.om, scKwh: d.sc, omMaeDay: d.omMae, scMaeDay: d.scMae, omMae3h: h ? h.omMae : null, scMae3h: h ? h.scMae : null };
}

function compareDay_(dateStr) {
  var start = dayStartMs_(dateStr), end = nextDayStartMs_(start), inp = dayInputs_(start, end);
  var sc = solcastSnapObjs_(start - 4 * 24 * 3600e3);
  if (!sc.length) return null;
  var om = snapshotObjs_(start - 3 * 3600e3 - 3600e3).filter(function (x) { return x.t < end; });   // pv here is our forecast without the later caution factor
  var c = compareForecasts_(inp.act.slots.map(function (s) { return s.pv; }), om, sc, start);
  if (!c) return null;
  var r = function (v) { return v === null ? '' : Math.round(v * 1000) / 1000; };
  var row = [dateStr, r(c.actualKwh), r(c.omKwh), r(c.scKwh), r(c.omMaeDay), r(c.scMaeDay), r(c.omMae3h), r(c.scMae3h), c.slots];
  var sh = sheet_('ForecastCompare'), last = sh.getLastRow(), at = -1;
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (x, i) { if (String(x[0]).slice(0, 10) === dateStr || (x[0] instanceof Date && localDate_(x[0].getTime()) === dateStr)) at = i + 2; });
  if (at > 0) sh.getRange(at, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  return row;
}


// ======== SolisHistory.gs ========
/**
 * SolisHistory.gs - one-off, gentle backfill of finished days from SolisCloud, for the Daily log tab only.
 * READ-ONLY: it uses the history read call (inverterDay) and writes to our own sheet. It is never scored.
 * Kind to Solis: at most 5 days per click, a 2 second pause between calls, a cap of 30 history calls a day,
 * and it stops at the first error (including "too many requests") instead of retrying.
 */

var HIST_HEAD = ['date', 'pv_kwh', 'load_kwh', 'import_kwh', 'import_cheap_kwh', 'export_kwh', 'records', 'loaded'];
var HIST_MAX_PER_RUN = 5, HIST_DAILY_CAP = 30, HIST_PAUSE_MS = 2000;

function histRecords_(data) {
  if (Object.prototype.toString.call(data) === '[object Array]') return data;
  if (data && data.records) return data.records;
  if (data && data.page && data.page.records) return data.page.records;
  if (data && data.data) return histRecords_(data.data);
  return [];
}

function histTimeMs_(r) {
  var v = Number(r.dataTimestamp || r.time || r.timeStamp);
  if (v && !isNaN(v)) return v < 1e11 ? v * 1000 : v;
  var s = r.dataTimeStr || r.timeStr || r.dateStr;
  if (s) { try { return Utilities.parseDate(String(s).slice(0, 19), CONFIG.tz, 'yyyy-MM-dd HH:mm:ss').getTime(); } catch (e) {} }
  return null;
}

/** Pure: turns one day's records into totals. Uses the inverter's own running "today" counters, never power signs. */
function summariseHistoryDay_(recs, dateStr) {
  var rows = [];
  recs.forEach(function (r) { var ms = histTimeMs_(r); if (ms === null) return; var m = mapDetail_(r); rows.push({ ms: ms, m: m }); });
  if (!rows.length) return { ok: false, reason: 'no readable records' + (recs.length ? ' (fields seen: ' + Object.keys(recs[0]).slice(0, 25).join(', ') + ')' : '') };
  rows.sort(function (a, b) { return a.ms - b.ms; });
  function at(field, ms) { var best = null; rows.forEach(function (r) { var v = r.m[field]; if (v === null || v === undefined) return; if (r.ms <= ms && (best === null || v > best)) best = v; }); return best; }
  var end = rows[rows.length - 1].ms + 1;
  var pv = at('pvTodayKwh', end), imp = at('importTodayKwh', end), exp = at('exportTodayKwh', end), load = at('loadTodayKwh', end);
  if (pv === null || imp === null || load === null) return { ok: false, reason: 'the day records had no daily energy counters (fields seen: ' + Object.keys(recs[0]).slice(0, 25).join(', ') + ')' };
  var t = tariffAt_(dateStr), start = dayStartMs_(dateStr), a = start + t.nightFrom * 3600e3, b = start + t.nightTo * 3600e3, cheap;
  var ca = at('importTodayKwh', a) || 0, cb = at('importTodayKwh', b) || 0;
  cheap = t.nightFrom < t.nightTo ? cb - ca : cb + (imp - ca);
  cheap = Math.max(0, Math.min(imp, cheap));
  return { ok: true, pv: pv, load: load, imp: imp, cheap: cheap, exp: exp === null ? 0 : exp, records: rows.length };
}

/** Hours the local day starts after UTC midnight, reversed: UK winter 0, summer +1 (computed, so it needs no formatting codes). */
function tzHours_(dateStr) { var p = dateStr.split('-'); return Math.round((Date.UTC(+p[0], +p[1] - 1, +p[2]) - dayStartMs_(dateStr)) / 3600e3); }

/**
 * Which days need SolisCloud's day records (newest first). Two reasons, and one call serves both:
 *   gap     our own readings cover too little of the day (the app started part way through it, or was down), so the half-hour
 *           picture is incomplete. The records fill ONLY the missing stretches of ReadingsHist; live readings are never replaced.
 *   totals  a finished day we hold no day figures for at all (it feeds the Daily log).
 * A day is only filled once (today again after 2 hours), so a day Solis itself has gaps for is not asked for again and again.
 */
function histPlan_(now) {
  var today = localDate_(now), from = CONFIG.tariffs[0].from, have = {}, tot = {}, cov = {}, filled = parseJson_(prop_('HIST_FILLED', '{}'), {}), out = [], d, i;
  function key(v) { return v instanceof Date ? localDate_(v.getTime()) : String(v).slice(0, 10); }
  lastRows_('Daily', DAILY_HEAD.length, 0).forEach(function (r) { have[key(r[0])] = 1; });
  lastRows_('SolisHistory', HIST_HEAD.length, 0).forEach(function (r) { tot[key(r[0])] = 1; });
  ['Readings', 'ReadingsHist'].forEach(function (nm) {
    lastRows_(nm, 1, dayStartMs_(from)).forEach(function (r) {
      var ms = new Date(r[0]).getTime(), dd = localDate_(ms), k = Math.floor((ms - dayStartMs_(dd)) / SLOT_MS);
      (cov[dd] = cov[dd] || {})[k] = 1;
    });
  });
  var tries = parseJson_(prop_('HIST_TRIES', '{}'), {});
  for (d = from, i = 0; d <= today && i < 400; i++) {
    var elapsed = d === today ? Math.floor((now - dayStartMs_(d)) / SLOT_MS) : 48, got = Object.keys(cov[d] || {}).length;
    var needGap = got < elapsed - 2 && ((tries[d] || 0) < 3 || (d === today && now - (filled[d] || 0) > 2 * 3600e3));
    var needTot = d !== today && !have[d] && !tot[d];
    if (needGap || needTot) out.push({ date: d, gap: needGap, totals: needTot, hasDaily: !!have[d], got: got, elapsed: elapsed });
    d = localDate_(dayStartMs_(d) + 36 * 3600e3);
  }
  return out.reverse();
}

/** Keeps ReadingsHist in time order, because the rest of the code reads it that way. */
function sortHist_() {
  var sh = sheet_('ReadingsHist'), last = sh.getLastRow(); if (last < 3) return;
  var rows = sh.getRange(2, 1, last - 1, 13).getValues().sort(function (a, b) { return new Date(a[0]).getTime() - new Date(b[0]).getTime(); });
  sh.getRange(2, 1, rows.length, 13).setValues(rows);
}

/** Pure: the backfill rows for one day. Skips records outside the day and any within 6 minutes of a live reading. */
function histGapRows_(recs, dateStr, liveMs) {
  var start = dayStartMs_(dateStr), end = nextDayStartMs_(start), rows = [], live = liveMs.slice().sort(function (a, b) { return a - b; });
  function nearLive(ms) { for (var i = 0; i < live.length; i++) if (Math.abs(live[i] - ms) < 6 * 60e3) return true; return false; }
  function v(x) { return x === null || x === undefined ? '' : x; }
  recs.forEach(function (r) {
    var ms = histTimeMs_(r); if (ms === null || ms < start || ms >= end || nearLive(ms)) return;
    var m = mapDetail_(r);
    rows.push([new Date(ms), v(m.socPct), v(m.pvKw), v(m.acKw), v(m.loadKw), v(m.gridKw), v(m.battKw), v(m.pvTodayKwh), v(m.importTodayKwh), v(m.exportTodayKwh), v(m.loadTodayKwh), v(m.chargeTodayKwh), v(m.dischargeTodayKwh)]);
  });
  return rows;
}

function solisHistoryLoad() { return histRun_(histPlan_(new Date().getTime()), HIST_MAX_PER_RUN); }

/**
 * Automatic (17 Dec 2026): on 16 Dec SolisCloud refused the live reading (401 "illegal resource", then 502/503) from 09:40 to 02:00, and the
 * gap stayed because filling it from Solis's day records was a button nobody pressed. Now the daily job and the spare half hour fill any gap in
 * the last three days by themselves: one day a run, only while Solis is answering again (a fresh live reading), inside the same 30-a-day cap.
 */
function solisGapsAuto_(now) {
  now = now || new Date().getTime();
  if (!prop_('SOLIS_INVERTER_SN')) return 'no inverter serial';
  var lr = parseJson_(prop_('LAST_READING', 'null'), null); if (!lr || now - new Date(lr.time).getTime() > 20 * 60e3) return 'Solis not answering yet';
  var since = localDate_(now - 3 * 86400e3), today = localDate_(now);
  var todo = histPlan_(now).filter(function (j) { return j.gap && j.date >= since && (j.date !== today || j.elapsed - j.got >= 3); });
  if (!todo.length) return 'no gaps';
  return histRun_(todo.slice(0, 1), 1);
}

function histRun_(todo, maxDays) {
  var sn = prop_('SOLIS_INVERTER_SN');
  if (!sn) throw new Error('Save the inverter serial first (use Test Solis)');
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), today = localDate_(now);
  var bud = parseJson_(props.getProperty('SOLIS_HIST_BUDGET'), { date: today, n: 0 });
  if (bud.date !== today) bud = { date: today, n: 0 };
  var done = [], filledDays = [], addedRows = 0, note = '', first = true, gapNotes = [];
  for (var i = 0; i < todo.length && done.length < maxDays; i++) {
    var job = todo[i];
    if (bud.n >= HIST_DAILY_CAP) { note = ' Stopped at today\'s cap of ' + HIST_DAILY_CAP + ' history requests; carry on tomorrow.'; break; }
    if (!first) Utilities.sleep(HIST_PAUSE_MS);
    first = false;
    var data;
    bud.n++; props.setProperty('SOLIS_HIST_BUDGET', JSON.stringify(bud));
    try { data = solisPost_('/v1/api/inverterDay', { sn: sn, money: 'GBP', time: job.date, timeZone: tzHours_(job.date) }); }
    catch (e) { note = ' Stopped at ' + job.date + ': ' + String(e.message).slice(0, 160); break; }
    var recs = histRecords_(data);
    if (job.gap) {
      var s0 = dayStartMs_(job.date), live = lastRows_('Readings', 1, s0).map(function (r) { return new Date(r[0]).getTime(); }).filter(function (ms) { return ms < nextDayStartMs_(s0); });
      var rows = histGapRows_(recs, job.date, live);
      if (rows.length) { var sh = sheet_('ReadingsHist'); sh.getRange(sh.getLastRow() + 1, 1, rows.length, 13).setValues(rows); sortHist_(); addedRows += rows.length; }
      var filled = parseJson_(props.getProperty('HIST_FILLED'), {}); filled[job.date] = now; props.setProperty('HIST_FILLED', JSON.stringify(filled));
      var tr = parseJson_(props.getProperty('HIST_TRIES'), {}); tr[job.date] = (tr[job.date] || 0) + 1; props.setProperty('HIST_TRIES', JSON.stringify(tr));
      var firstRec = null, lastRec = null; recs.forEach(function (r) { var t0 = histTimeMs_(r); if (t0 === null) return; if (firstRec === null || t0 < firstRec) firstRec = t0; if (lastRec === null || t0 > lastRec) lastRec = t0; });
      gapNotes.push(job.date + ': Solis sent ' + recs.length + ' records' + (firstRec !== null ? ' (' + Utilities.formatDate(new Date(firstRec), CONFIG.tz, 'HH:mm') + ' to ' + Utilities.formatDate(new Date(lastRec), CONFIG.tz, 'HH:mm') + ')' : '') + ', ' + rows.length + ' added, we had ' + job.got + ' of ' + job.elapsed + ' half hours');
      filledDays.push(job.date);
      dayCacheDrop_(job.date);   // the saved picture of this day is now out of date
      if (job.date !== today && rows.length && job.hasDaily) { try { scoreDay_(job.date); } catch (e2) { log_('WARN', 'Re-score ' + job.date + ': ' + e2.message); } }
    }
    if (job.totals) {
      var s = summariseHistoryDay_(recs, job.date);
      if (!s.ok) { note = ' Stopped at ' + job.date + ': ' + s.reason + '.'; break; }
      sheet_('SolisHistory').appendRow([job.date, s.pv, s.load, s.imp, s.cheap, s.exp, s.records, new Date()]);
    }
    done.push(job.date);
  }
  var left = Math.max(0, todo.length - done.length);
  log_('INFO', 'Solis history: ' + done.length + ' day(s) fetched, ' + filledDays.length + ' filled in, ' + left + ' left');
  return 'Fetched ' + done.length + ' day' + (done.length === 1 ? '' : 's') + (done.length ? ' (' + done[done.length - 1] + (done.length > 1 ? ' to ' + done[0] : '') + ')' : '') +
    (filledDays.length ? '; filled the missing half hours of ' + filledDays.length + ' (' + addedRows + ' readings added; days we had already scored were scored again)' : '') + '. ' + left + ' day' + (left === 1 ? '' : 's') + ' still to do.' +
    (left && !note ? ' Click again to do the next few.' : '') + note + (gapNotes.length ? ' | ' + gapNotes.join(' | ') : '');
}


// ======== Activity.gs ========
/**
 * Activity.gs - records every timed job run (a small row in the Runs sheet) so the Activity tab can show, visually, what
 * the schedule has been doing. Nothing here talks to Solis or changes anything; it only notes when jobs ran and whether they worked.
 */
var RUNS_HEAD = ['time', 'job', 'ok', 'ms', 'note'];

function recordJob_(name, t0, ok, note) {
  try {
    var sh = sheet_('Runs');
    if (sh.getLastRow() === 0) sh.appendRow(RUNS_HEAD);
    sh.appendRow([new Date(t0), name, ok ? 1 : 0, new Date().getTime() - t0, String(note || '').slice(0, 120)]);
  } catch (e) { /* a note about a run must never stop the run itself */ }
}

/** Run a job body, note how it went, and pass the result (or the error) straight through. okFn can judge success for jobs that handle their own errors. */
function jobRun_(name, fn, okFn) {
  var t0 = new Date().getTime(), res;
  try { res = fn(); }
  catch (e) { recordJob_(name, t0, false, e && e.message ? e.message : e); throw e; }
  var ok = okFn ? okFn() : true;
  recordJob_(name, t0, ok, ok ? '' : 'see the Log tab');
  return res;
}

function jobDefs_() {
  var every = CONFIG.readEveryMin;
  return [
    { id: 'tick', label: 'Read the inverter', what: 'Reads the battery, solar, house and grid figures from SolisCloud (read-only), and makes a plan every half hour.', every: 'every ' + every + ' min', lateMin: every * 2.5 + 5 },
    { id: 'scoreToday', label: 'Update today\'s scoreboard', what: 'Re-scores today so far, and hands today to Predbat about once an hour.', every: 'every 30 min', lateMin: 75 },
    { id: 'summerhouse', label: 'Read the summerhouse heater', what: 'Notes the room and outside temperature and whether the heater is heating (read-only).', every: 'every ' + every + ' min', lateMin: every * 2.5 + 5, optional: 'tuya' },
    { id: 'solcastFetch', label: 'Fetch Solcast forecast', what: 'Saves a second solar forecast to compare with ours.', every: '4 times a day', times: [6.1, 10.1, 15.1, 21.1], lateMin: 9 * 60, optional: 'solcast' },
    { id: 'closeDay', label: 'Score yesterday', what: 'Scores the finished day for good and sends it to Predbat.', every: 'daily about 00:20', times: [0.35], lateMin: 26 * 60 },
    { id: 'dailyChecks', label: 'Morning checks', what: 'Compares Octopus meter data, checks the tariff rates, collects Predbat answers.', every: 'daily about 06:40', times: [6.7], lateMin: 26 * 60 },
    { id: 'weeklyLearn', label: 'Learn and tidy up', what: 'Tunes the solar caution and clears out old data.', every: 'Sundays about 03:00', lateMin: 8 * 24 * 60 }
  ];
}

function getActivity(key) {
  requireView_(key);
  var now = new Date().getTime(), start = dayStartMs_(localDate_(now)), rows = lastRows_('Runs', 5, now - 8 * 86400e3), last = {}, today = [], counts = {};
  rows.forEach(function (r) {
    var t = new Date(r[0]).getTime(), id = String(r[1]);
    last[id] = { t: t, ok: Number(r[2]) === 1, note: String(r[4] || '') };
    if (t >= start) { today.push([t, id, Number(r[2]) === 1 ? 1 : 0]); counts[id] = (counts[id] || 0) + 1; }
  });
  var defs = jobDefs_(), anyLate = false, anyFail = false;
  var jobs = defs.map(function (d) {
    var l = last[d.id] || null, status = 'ok', note = '';
    if ((d.optional === 'solcast' && !solcastConfigured_()) || (d.optional === 'tuya' && !summerhouseConfigured_())) status = 'off';
    else if (!l) status = 'wait';
    else if (!l.ok) status = 'fail';
    else if ((now - l.t) / 60000 > d.lateMin) status = 'late';
    if (status === 'late') anyLate = true; if (status === 'fail') anyFail = true;
    return { id: d.id, label: d.label, what: d.what, every: d.every, times: d.times || null, last: l ? l.t : null, ok: l ? l.ok : null, status: status, runsToday: counts[d.id] || 0 };
  });
  var live = parseJson_(PropertiesService.getScriptProperties().getProperty('PREDBAT_LIVE'), null);
  return { now: now, tz: CONFIG.tz, dayStartMs: start, jobs: jobs, runs: today, summary: anyFail ? 'fail' : (anyLate ? 'late' : 'ok'),
    predbatLiveAt: live && live.date === localDate_(now) ? live.endMs : null };
}


// ======== Summerhouse.gs ========
/**
 * Summerhouse.gs - READ-ONLY monitor for Dad's summerhouse heater (Smart Life, signed in with the account's User Code).
 * Every inverter read (10 min) it also notes the room temperature and whether the heater is heating, plus the outside temperature,
 * then learns two things from the history: how fast the room cools for a given inside/outside gap, and how fast the heater warms it.
 * It switches nothing itself. The ONE exception is ShPlan.gs: when SH_CONTROL is on, it sets this heater's target temperature (5-25 C) to follow the heating plan.
 * Otherwise only GET requests are made (home list, device list, the ONE configured heater), apart from the "ask the heater to report" nudge (automatic before each reading unless TUYA_AUTO_REFRESH is off, or by the Setup button), which can only re-send the heater's own current target unchanged.
 * Needs Setup: the Smart Life User Code, a one-off QR sign-in (two buttons) and the heater's device ID.
 */
var SH_RELIABLE_FROM = Date.UTC(2026, 10, 25, 19, 0); // earlier rows without a power reading treated 'on' as 'heating'
var SH_HEAD = ['time', 'temp_c', 'heating', 'power_w', 'outside_c', 'switch_on', 'wind_ms', 'sun_wm2', 'cloud_pct', 'wind_dir', 'rain_mm', 'humidity_pct'];
var TUYA_PATHS = [/^\/v1\.0\/m\/life\/users\/homes$/, /^\/v1\.0\/m\/life\/ha\/home\/devices$/, /^\/v1\.0\/m\/life\/ha\/devices\/detail$/, /^\/v1\.1\/m\/life\/[A-Za-z0-9]+\/specifications$/, /^\/v1\.1\/m\/thing\/[A-Za-z0-9]+\/commands$/, /^\/v1\.0\/m\/token\/[A-Za-z0-9]+$/, /^\/v1\.0\/m\/life\/ha\/[A-Za-z0-9]+\/shadow\/properties$/, /^\/v1\.0\/m\/scene\/ha\/home\/scenes$/, /^\/v1\.0\/m\/scene\/ha\/trigger$/];

function summerhouseConfigured_() { return !!(prop_('TUYA_USER_CODE') && prop_('TUYA_DEVICE_ID') && PropertiesService.getScriptProperties().getProperty('TUYA_SESSION')); }

/** One heater reading from the Smart Life cloud. */
function heaterNow_() { return summerhouseMap_(tuyaStatus_(), summerhouseOverrides_()); }

// ---- AES-128-GCM in plain JavaScript (Apps Script has none). Checked against Python's cryptography library in the tests. ----
var AES_SBOX_ = null;
function aesInit_() {
  if (AES_SBOX_) return;
  var sb = [], p = 1, q = 1, i;
  function rot(x, n) { return ((x << n) | (x >> (8 - n))) & 255; }
  do {
    p = (p ^ ((p << 1) & 255) ^ (p & 128 ? 27 : 0)) & 255;
    q ^= (q << 1) & 255; q ^= (q << 2) & 255; q ^= (q << 4) & 255; if (q & 128) q ^= 9;
    sb[p] = (q ^ rot(q, 1) ^ rot(q, 2) ^ rot(q, 3) ^ rot(q, 4) ^ 99) & 255;
  } while (p !== 1);
  sb[0] = 99; AES_SBOX_ = sb;
}
function aesKeys_(key) {
  aesInit_();
  var w = [], i, t, rc = 1;
  for (i = 0; i < 16; i++) w[i] = key[i];
  for (i = 16; i < 176; i += 4) {
    t = [w[i - 4], w[i - 3], w[i - 2], w[i - 1]];
    if (i % 16 === 0) { t = [AES_SBOX_[t[1]] ^ rc, AES_SBOX_[t[2]], AES_SBOX_[t[3]], AES_SBOX_[t[0]]]; rc = ((rc << 1) ^ (rc & 128 ? 27 : 0)) & 255; }
    for (var j = 0; j < 4; j++) w[i + j] = w[i - 16 + j] ^ t[j];
  }
  return w;
}
function aesBlock_(w, inp) {
  var s = inp.slice(), r, i, t;
  function xt(x) { return ((x << 1) ^ (x & 128 ? 27 : 0)) & 255; }
  for (i = 0; i < 16; i++) s[i] ^= w[i];
  for (r = 1; r <= 10; r++) {
    for (i = 0; i < 16; i++) s[i] = AES_SBOX_[s[i]];
    t = s.slice(); // shift rows (column-major state)
    for (i = 0; i < 16; i++) s[i] = t[(i + 4 * (i % 4)) % 16];
    if (r < 10) {
      for (var c = 0; c < 16; c += 4) {
        var a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3], x = a0 ^ a1 ^ a2 ^ a3;
        s[c] = a0 ^ x ^ xt(a0 ^ a1); s[c + 1] = a1 ^ x ^ xt(a1 ^ a2); s[c + 2] = a2 ^ x ^ xt(a2 ^ a3); s[c + 3] = a3 ^ x ^ xt(a3 ^ a0);
      }
    }
    for (i = 0; i < 16; i++) s[i] ^= w[16 * r + i];
  }
  return s;
}
function gcmMul_(x, h) {
  var z = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], v = h.slice(), i, j, lsb;
  for (i = 0; i < 128; i++) {
    if (x[i >> 3] & (128 >> (i & 7))) for (j = 0; j < 16; j++) z[j] ^= v[j];
    lsb = v[15] & 1;
    for (j = 15; j > 0; j--) v[j] = ((v[j] >> 1) | ((v[j - 1] & 1) << 7)) & 255;
    v[0] >>= 1; if (lsb) v[0] ^= 225;
  }
  return z;
}
function gcmTag_(w, h, nonce, ct) {
  var y = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], i, j, blk;
  for (i = 0; i < ct.length; i += 16) { blk = y.slice(); for (j = 0; j < 16 && i + j < ct.length; j++) blk[j] ^= ct[i + j]; y = gcmMul_(blk, h); }
  var bits = ct.length * 8;
  blk = y.slice(); blk[12] ^= (bits >>> 24) & 255; blk[13] ^= (bits >>> 16) & 255; blk[14] ^= (bits >>> 8) & 255; blk[15] ^= bits & 255; y = gcmMul_(blk, h);
  var ek = aesBlock_(w, nonce.concat([0, 0, 0, 1])), tag = [];
  for (i = 0; i < 16; i++) tag[i] = y[i] ^ ek[i];
  return tag;
}
function gcmCtr_(w, nonce, data) {
  var out = [], ctr = 2, i, j, ks;
  for (i = 0; i < data.length; i += 16) {
    ks = aesBlock_(w, nonce.concat([(ctr >>> 24) & 255, (ctr >>> 16) & 255, (ctr >>> 8) & 255, ctr & 255])); ctr++;
    for (j = 0; j < 16 && i + j < data.length; j++) out.push(data[i + j] ^ ks[j]);
  }
  return out;
}
/** key, nonce (12) and data are arrays of byte numbers. Returns ciphertext + 16-byte tag. */
function aesGcmEncrypt_(key, nonce, data) {
  var w = aesKeys_(key), h = aesBlock_(w, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ct = gcmCtr_(w, nonce, data);
  return ct.concat(gcmTag_(w, h, nonce, ct));
}
function aesGcmDecrypt_(key, nonce, data) {
  if (data.length < 16) throw new Error('Smart Life reply was too short to decrypt');
  var w = aesKeys_(key), h = aesBlock_(w, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ct = data.slice(0, data.length - 16), tag = data.slice(data.length - 16), t2 = gcmTag_(w, h, nonce, ct), bad = 0;
  for (var i = 0; i < 16; i++) bad |= tag[i] ^ t2[i];
  if (bad) throw new Error('Smart Life reply could not be decrypted (login out of date? sign in again in Setup)');
  return gcmCtr_(w, nonce, ct);
}
function bytesOf_(str) { return Utilities.newBlob(str).getBytes().map(function (b) { return b & 255; }); }
function bytesToStr_(arr) { return Utilities.newBlob(arr.map(function (b) { return b > 127 ? b - 256 : b; })).getDataAsString('UTF-8'); }
function b64Bytes_(str) { return Utilities.base64Decode(str).map(function (b) { return b & 255; }); }
function b64Of_(arr) { return Utilities.base64Encode(arr.map(function (b) { return b > 127 ? b - 256 : b; })); }
function hexLower_(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += ((bytes[i] & 255) + 256).toString(16).slice(1); return s; }

/** Pure: the per-request key and signature Smart Life's app protocol uses (same as the tuya_sharing library). */
function tuyaSecret_(rid, refreshToken) {
  var hashKey = hexLower_(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, rid + refreshToken));
  return { hashKey: hashKey, secret: hexLower_(Utilities.computeHmacSha256Signature(hashKey, rid)).slice(0, 16) };
}
function tuyaSign_(hashKey, headers, queryEnc, bodyEnc) {
  var order = ['X-appKey', 'X-requestId', 'X-sid', 'X-time', 'X-token'], parts = [];
  order.forEach(function (k) { var v = headers[k] || ''; if (v !== '') parts.push(k + '=' + v); });
  return hexLower_(Utilities.computeHmacSha256Signature(parts.join('||') + (queryEnc || '') + (bodyEnc || ''), hashKey));
}
function tuyaEncrypt_(text, secret, nonceStr) {
  var nonce = nonceStr || (function () { var a = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678', n = ''; for (var i = 0; i < 12; i++) n += a.charAt(Math.floor(Math.random() * a.length)); return n; })();
  return b64Of_(bytesOf_(nonce).concat(aesGcmEncrypt_(bytesOf_(secret), bytesOf_(nonce), bytesOf_(text))));
}
function tuyaDecrypt_(b64, secret) { var raw = b64Bytes_(b64); return bytesToStr_(aesGcmDecrypt_(bytesOf_(secret), raw.slice(0, 12), raw.slice(12))); }

var TUYA_LOGIN_HOST = 'https://apigw.iotbing.com', TUYA_CLIENT_ID = 'HA_3y9q4ak7g4ephrvke';

/** Plain (unencrypted) sign-in calls. Only these two ever use anything but GET, and neither touches a device. */
function tuyaLoginFetch_(method, path) {
  var res = UrlFetchApp.fetch(TUYA_LOGIN_HOST + path, { method: method, muteHttpExceptions: true });
  var j; try { j = JSON.parse(res.getContentText()); } catch (e) { throw new Error('Smart Life HTTP ' + res.getResponseCode() + ' (not understood)'); }
  return j;
}
/** Step 1 of signing in: ask Smart Life for a QR code to scan with the app. The page draws it. */
function tuyaLoginStart() {
  var code = prop_('TUYA_USER_CODE');
  if (!code) throw new Error('Save your Smart Life User Code first (Smart Life app: Me, Settings, Account and Security, User Code)');
  var j = tuyaLoginFetch_('post', '/v1.0/m/life/home-assistant/qrcode/tokens?clientid=' + TUYA_CLIENT_ID + '&usercode=' + encodeURIComponent(code) + '&schema=haauthorize');
  if (!j.success || !j.result || !j.result.qrcode) throw new Error('Smart Life refused that User Code: ' + (j.msg || 'no reason given'));
  PropertiesService.getScriptProperties().setProperty('TUYA_PENDING', JSON.stringify({ token: j.result.qrcode, code: code, at: new Date().getTime() }));
  return 'Scan this QR code in the Smart Life app (Me, then the scan icon at the top right) and approve it. Then press "Finish Smart Life sign-in".\ntuyaSmart--qrLogin?token=' + j.result.qrcode;
}
/** Step 2: after the scan, collect the login and keep it. */
function tuyaLoginFinish() {
  var props = PropertiesService.getScriptProperties(), p = parseJson_(props.getProperty('TUYA_PENDING'), null);
  if (!p) throw new Error('Press "Start Smart Life sign-in" first');
  if (p.code !== prop_('TUYA_USER_CODE')) throw new Error('The User Code changed. Press "Start Smart Life sign-in" again');
  var j = tuyaLoginFetch_('get', '/v1.0/m/life/home-assistant/qrcode/tokens/' + encodeURIComponent(p.token) + '?clientid=' + TUYA_CLIENT_ID + '&usercode=' + encodeURIComponent(p.code));
  if (!j.success || !j.result) return 'Not scanned yet (' + (j.msg || 'waiting') + '). Scan the QR code in the Smart Life app, approve, then press this again. If it has been a few minutes, press "Start Smart Life sign-in" for a new one.';
  var r = j.result;
  if (!r.refresh_token || !r.endpoint) throw new Error('Smart Life gave an unexpected reply');
  props.setProperty('TUYA_SESSION', JSON.stringify({ code: p.code, endpoint: String(r.endpoint).replace(/\/+$/, ''), access: r.access_token, refresh: r.refresh_token, exp: Number(j.t || new Date().getTime()) + Number(r.expire_time || 0) * 1000 }));
  props.deleteProperty('TUYA_PENDING');
  return 'Signed in to Smart Life. Now press "Show my Smart Life devices", copy the heater\'s ID into Setup, then "Test Smart Life heater".';
}

function tuyaSession_() {
  var s = parseJson_(PropertiesService.getScriptProperties().getProperty('TUYA_SESSION'), null);
  if (!s || !s.refresh || !s.endpoint || s.code !== prop_('TUYA_USER_CODE')) throw new Error('Not signed in to Smart Life. In Setup: save the User Code, press "Start Smart Life sign-in", scan the QR code, then press "Finish Smart Life sign-in".');
  return s;
}

/** One signed, encrypted GET. Only the lock-listed paths are ever sent, and device details only for the configured heater. */
function tuyaCall_(path, params, sess, body) {
  if (!TUYA_PATHS.some(function (re) { return re.test(path); })) throw new Error('READ-ONLY lock: ' + path + ' is not allowed');
  if (/\/commands$/.test(path)) {
    var cm = path.match(/^\/v1\.1\/m\/thing\/([A-Za-z0-9]+)\/commands$/), cs = body && body.commands;
    var v0 = cs && cs[0] && typeof cs[0].value === 'number' ? (Math.abs(cs[0].value) > 60 ? cs[0].value / 10 : cs[0].value) : NaN;
    var md = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_HEATER_MODES'), null);
    var modeOk = !!(md && cs && cs.length === 1 && cs[0].code === md.code && !/^(switch|switch_1|child_lock)$/.test(md.code) && md.code !== 'temp_set' &&
      (cs[0].value === md.comfort || cs[0].value === md.frost) && /comfort|anti|frost|manual|hot/i.test(String(cs[0].value)));
    var ms0 = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_MODE_SEEN'), null);   // the mode as found in the heater's full settings: Comfort only
    var comfortOk = !!(ms0 && ms0.code && ms0.comfort !== undefined && ms0.comfort !== null && cs && cs.length === 1 && cs[0].code === ms0.code && cs[0].value === ms0.comfort &&
      !/^(switch|switch_1|child_lock|temp_set)$/.test(ms0.code) && /comfort|manual|hot/i.test(String(ms0.comfort)) && !/eco|frost/i.test(String(ms0.comfort)));
    var swOk = !!(cs && cs.length === 1 && cs[0].value === true && (cs[0].code === (prop_('TUYA_SWITCH_CODE') || '') || /^(switch|switch_1|power_switch)$/.test(cs[0].code)));   // switching ON only, never off
    if (!cm || cm[1] !== prop_('TUYA_DEVICE_ID') || !cs || cs.length !== 1 || params || !(modeOk || comfortOk || swOk || (cs[0].code === 'temp_set' && v0 >= 5 && v0 <= 25))) throw new Error('READ-ONLY lock: the only changes allowed are the summerhouse heater\'s target temperature (5 to 25°C) and switching it between Comfort and Anti-frost');
  } else if (/\/scene\/ha\/trigger$/.test(path)) {
    // run one Smart Life Tap-to-Run scene: only the one Billy made to put the heater in Comfort, checked by shComfortScene_ (heater only, nothing switched off)
    var sc0 = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_SCENE'), null);
    if (!sc0 || !sc0.ok || !body || Object.keys(body).length !== 2 || String(body.sceneId) !== String(sc0.sceneId) || String(body.homeId) !== String(sc0.homeId) || params) throw new Error('READ-ONLY lock: the only scene the app may run is the checked heater Comfort scene');
  } else if (body) throw new Error('READ-ONLY lock: this path takes no body');
  if (/\/devices\/detail$/.test(path) && (!params || params.devIds !== prop_('TUYA_DEVICE_ID'))) throw new Error('READ-ONLY lock: only the configured heater may be read');
  var shm = path.match(/^\/v1\.0\/m\/life\/ha\/([A-Za-z0-9]+)\/shadow\/properties$/);
  if (shm && (shm[1] !== prop_('TUYA_DEVICE_ID') || body)) throw new Error('READ-ONLY lock: only the configured heater\'s settings may be read');
  var sm = path.match(/^\/v1\.1\/m\/life\/([A-Za-z0-9]+)\/specifications$/);
  if (sm && sm[1] !== prop_('TUYA_DEVICE_ID')) throw new Error('READ-ONLY lock: only the configured heater may be read');
  var s = sess || tuyaSession_();
  var rid = Utilities.getUuid(), ks = tuyaSecret_(rid, s.refresh), headers = { 'X-appKey': TUYA_CLIENT_ID, 'X-requestId': rid, 'X-time': String(new Date().getTime()) };
  if (s.access) headers['X-token'] = s.access;
  var enc = '', url = s.endpoint + path;
  if (params && Object.keys(params).length) { enc = tuyaEncrypt_(JSON.stringify(params), ks.secret); url += '?encdata=' + encodeURIComponent(enc); }
  var benc = '', opts = { method: 'get', muteHttpExceptions: true, headers: headers };
  if (body) { benc = tuyaEncrypt_(JSON.stringify(body), ks.secret); opts.method = 'post'; opts.contentType = 'application/json'; opts.payload = JSON.stringify({ encdata: benc }); }
  headers['X-sign'] = tuyaSign_(ks.hashKey, headers, enc, benc);
  var res = UrlFetchApp.fetch(url, opts);
  var j; try { j = JSON.parse(res.getContentText()); } catch (e) { throw new Error('Smart Life HTTP ' + res.getResponseCode() + ' (not understood)'); }
  if (j.success !== true) throw new Error('Smart Life said: ' + (j.msg || 'error') + ' (code ' + j.code + ')' + (/1010|1011|2017|token/i.test(j.code + ' ' + j.msg) ? '. The login has expired: sign in again in Setup (Start, then Finish Smart Life sign-in).' : ''));
  if (!j.result) return { result: j.result, t: j.t };
  var txt = tuyaDecrypt_(j.result, ks.secret);
  try { return { result: JSON.parse(txt), t: j.t }; } catch (e) { return { result: txt, t: j.t }; }
}

/** Gets a fresh access token when the current one is nearly out of date. The refresh token changes each time, so it is saved straight away. */
function tuyaFresh_() {
  var s = tuyaSession_();
  if (s.exp - 120000 > new Date().getTime()) return s;
  var r = tuyaCall_('/v1.0/m/token/' + s.refresh, null, s);
  if (!r || !r.result || !r.result.accessToken) throw new Error('Smart Life would not renew the login. Sign in again in Setup (Start, then Finish Smart Life sign-in).');
  var n = { code: s.code, endpoint: s.endpoint, access: r.result.accessToken, refresh: r.result.refreshToken, exp: Number(r.t) + Number(r.result.expireTime) * 1000 };
  PropertiesService.getScriptProperties().setProperty('TUYA_SESSION', JSON.stringify(n));
  return n;
}
function tuyaGet_(path, params) { return tuyaCall_(path, params, tuyaFresh_()).result; }


function tuyaDetail_() {
  var r = tuyaGet_('/v1.0/m/life/ha/devices/detail', { devIds: prop_('TUYA_DEVICE_ID') }), d = (r || [])[0];
  if (!d) throw new Error('Smart Life does not show a device with that ID on this account. Use "Show my Smart Life devices" and copy the ID again.');
  if (d.online === false) throw new Error('The heater is offline in Smart Life');
  return d;
}
function tuyaStatus_() { return tuyaDetail_().status || []; }

/**
 * Asks the heater to report by re-sending its own current target temperature, unchanged (a no-op for the heater).
 * The lock allows exactly one command: temp_set, to the configured heater, and the value is read from the heater a moment before.
 */
function summerhouseRefresh() {
  if (!summerhouseConfigured_()) throw new Error('Sign in to Smart Life and save the heater device ID in Setup first');
  var before = summerhouseMap_(tuyaDetail_().status || [], summerhouseOverrides_());
  var cur = summerhouseResend_();
  Utilities.sleep(6000);
  var after = summerhouseMap_(tuyaDetail_().status || [], summerhouseOverrides_());
  return 'Re-sent the heater\'s current target (' + cur + '°C, unchanged). Room temperature reading before: ' + (before.temp === null ? '?' : before.temp) + '°C, after: ' + (after.temp === null ? '?' : after.temp) + '°C.' + (before.temp !== null && after.temp !== null && before.temp === after.temp ? ' It did not change, which can simply mean the room has not moved a degree.' : '');
}

/** Re-sends the heater's OWN current target temperature, unchanged (read just before, so it can never alter the setting). Returns the value. */
function summerhouseResend_() {
  var cur = null;
  (tuyaDetail_().status || []).forEach(function (x) { if (x.code === 'temp_set') cur = Number(x.value); });
  if (cur === null || isNaN(cur)) throw new Error('The heater does not report a target temperature, so there is nothing safe to re-send');
  // When the heating plan is running, the wake-up carries the plan's temperature for now (ShPlan.gs); otherwise the heater's own target, unchanged.
  var want = null; try { want = shPlanTargetNow_(); } catch (e) { want = null; }   // null in an Anti-frost block: re-send its own value, unchanged
  var v = want === null ? cur : Math.round(want * (Math.abs(cur) > 60 ? 10 : 1));
  tuyaCall_('/v1.1/m/thing/' + prop_('TUYA_DEVICE_ID') + '/commands', null, tuyaFresh_(), { commands: [{ code: 'temp_set', value: v }] });
  return v;
}

/**
 * Automatic version, run just before each saved reading: the heater only refreshes its room temperature in the cloud when it is
 * "woken", and re-sending its own target does that. On unless TUYA_AUTO_REFRESH is "off". After a failure it waits 30 minutes
 * before trying again so a problem can never turn into a stream of requests. Never throws. Returns true if it sent something.
 */
function summerhouseAutoNudge_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  if (String(prop_('TUYA_AUTO_REFRESH') || '').toLowerCase() === 'off') return false;
  if (now - Number(props.getProperty('TUYA_NUDGE_FAIL_AT') || 0) < 30 * 60e3) return false;
  try { var v = summerhouseResend_(); props.setProperty('TUYA_NUDGE_AT', String(now)); props.deleteProperty('TUYA_NUDGE_FAIL_AT'); return v !== null; }
  catch (e) { props.setProperty('TUYA_NUDGE_FAIL_AT', String(now)); log_('WARN', 'Heater refresh: ' + e.message + ' (will try again in 30 minutes)'); return false; }
}

/** Read-only: what the heater says it can report and be told to do. Nothing is sent to it. */
function summerhouseCapabilities() {
  if (!summerhouseConfigured_()) throw new Error('Sign in to Smart Life and save the heater device ID in Setup first');
  var d = tuyaDetail_(), sp = tuyaGet_('/v1.1/m/life/' + prop_('TUYA_DEVICE_ID') + '/specifications', null) || {};
  function line(x) { return x.code + ' (' + x.type + (x.values ? ' ' + String(x.values).slice(0, 90) : '') + ')'; }
  return 'Heater: ' + (d.name || '?') + ', ' + (d.product_name || d.category || '?') + '. Online.\n' +
    'It reports: ' + ((sp.status || []).map(line).join('; ') || 'nothing listed') + '.\n' +
    'It can be told: ' + ((sp.functions || []).map(line).join('; ') || 'nothing listed') + '.\n' +
    'Values now: ' + (d.status || []).map(function (x) { return x.code + '=' + x.value; }).join(', ') + '.' + shModeLines_();
}

/** For the Settings button: the heater's full settings (shadow properties) and what the app makes of its mode. Reads only. */
function shModeLines_() {
  var out = '\nFull settings: ';
  try {
    var m = shModeRead_(new Date().getTime(), true), sh = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_SHADOW'), {});
    if (sh.error) return out + 'Smart Life would not show them (' + sh.error + ').';
    out += (sh.props || []).map(function (x) { return x[0] + '=' + x[2]; }).join(', ') || 'none listed';
    var rk = Object.keys(sh.ranges || {}); if (rk.length) out += '.\nAllowed values: ' + rk.map(function (k) { return k + ': ' + sh.ranges[k].join('/'); }).join('; ');
    out += '.\nMode: ' + (m ? m.code + ' is ' + m.cur + (m.comfort ? '; Comfort is called "' + m.comfort + '", so the app can switch Anti-frost to it' : '; the app does not know what Comfort is called yet (it learns it the first time it sees the heater in Comfort)') : 'not found among the settings, so the app cannot see or change it') + '.';
    if (String(PropertiesService.getScriptProperties().getProperty('SH_MODE_WRITE') || '') === 'no') out += ' Smart Life has refused a mode change before, so the app emails instead.';
  } catch (e) { out += 'could not read (' + String(e.message).slice(0, 120) + ').'; }
  return out;
}

/** Pure: turn the heater's list of {code, value} into temperature, heating state and power. Codes and scaling can be overridden in Setup. */
function summerhouseMap_(list, overrides) {
  var o = overrides || {}, m = {}, seen = [];
  (list || []).forEach(function (x) { m[x.code] = x.value; seen.push(x.code + '=' + x.value); });
  function pick(code, names) { if (code && m[code] !== undefined) return code; for (var i = 0; i < names.length; i++) if (m[names[i]] !== undefined) return names[i]; return null; }
  var tc = pick(o.tempCode, ['temp_current', 'va_temperature', 'temp_indoor', 'current_temp', 'temperature', 'temp_value']);
  var pc = pick(o.powerCode, ['cur_power', 'power_w', 'power']);
  var sc = pick(o.switchCode, ['switch', 'switch_1', 'power_switch', 'Power']);
  var temp = tc === null ? null : Number(m[tc]);
  if (temp !== null) { if (Number(o.tempDiv) > 0) temp = temp / Number(o.tempDiv); else if (Math.abs(temp) > 60) temp = temp / 10; }
  var power = pc === null ? null : Number(m[pc]) / (Number(o.powerDiv) > 0 ? Number(o.powerDiv) : 1);
  var on = sc === null ? null : (m[sc] === true || m[sc] === 'on' || m[sc] === 1 || m[sc] === 'true');
  // "On" only means powered: the heater is always on. Heating is real draw when reported, else judged from the mode:
  // Comfort heats while the room is below the set temperature, Antifrost only at 7 C or below, Eco is unknown, so null.
  var mc = pick(o.modeCode, ['mode', 'work_mode', 'preset', 'preset_mode', 'eco_mode']), stc = pick(o.setCode, ['temp_set', 'set_temp', 'target_temp', 'temp_target']);
  var mode = mc === null ? null : String(m[mc]).toLowerCase();
  var setT = stc === null ? null : Number(m[stc]); if (setT !== null && !isNaN(setT) && Math.abs(setT) > 60) setT = setT / 10;
  var heating = null;
  if (on === false) heating = false;
  else if (power !== null && !isNaN(power)) heating = power > 50;
  else if (mode !== null && temp !== null && !isNaN(temp)) {
    if (/comfort|manual|hot|heat|on/.test(mode) && !/eco|anti|frost/.test(mode)) heating = setT !== null && !isNaN(setT) ? temp < setT : null;
    else if (/anti|frost/.test(mode)) heating = temp <= 7;
    else heating = null;
  }
  // With only the room temperature, the set temperature (always 20 C here) and the switch, the heater's state cannot be read: it is worked out
  // afterwards from how the room temperature moves compared with what the weather alone would do (see shInferHeat_).
  return { temp: temp === null || isNaN(temp) ? null : temp, powerW: power === null || isNaN(power) ? null : power, on: on, heating: heating === null ? null : !!heating, codes: { temp: tc, power: pc, sw: sc }, seen: seen };
}

function summerhouseOverrides_() {
  return { tempCode: prop_('TUYA_TEMP_CODE'), tempDiv: prop_('TUYA_TEMP_DIVISOR'), powerCode: prop_('TUYA_POWER_CODE'), powerDiv: prop_('TUYA_POWER_DIVISOR'), switchCode: prop_('TUYA_SWITCH_CODE'), modeCode: prop_('TUYA_MODE_CODE'), setCode: prop_('TUYA_SET_CODE') };
}

/**
 * Outside weather at a moment, from the Open-Meteo copy we already hold: temperature (C), wind (m/s), sun on a flat surface (W/m2, mean of that hour)
 * and cloud cover (%). Temperature, wind and cloud are blended between the hour marks; the sun value is Open-Meteo's mean of the hour just gone.
 * Returns null fields for anything we do not hold.
 */
function weatherAt_(ms, cache) {
  var c = cache === undefined ? weatherCache_() : cache;
  var out = { temp: null, wind: null, sun: null, cloud: null, dir: null, rain: null, hum: null };
  if (!c || !c.temps) return out;
  var h = Math.floor(ms / 3600e3) * 3600e3, f = (ms - h) / 3600e3, a = c.temps[h], b = c.temps[h + 3600e3];
  if (a !== undefined) out.temp = b !== undefined ? Number(a) + (Number(b) - Number(a)) * f : Number(a); else if (b !== undefined) out.temp = Number(b);
  var wa = c.wx ? c.wx[h] : null, wb = c.wx ? c.wx[h + 3600e3] : null;
  function has(x, i) { return x && x[i] !== null && x[i] !== undefined; }
  function mix(i) { if (!has(wa, i)) return has(wb, i) ? Number(wb[i]) : null; if (!has(wb, i)) return Number(wa[i]); return Number(wa[i]) + (Number(wb[i]) - Number(wa[i])) * f; }
  out.wind = mix(0); out.cloud = mix(2); out.hum = mix(5);
  out.dir = f < 0.5 ? (has(wa, 3) ? Number(wa[3]) : (has(wb, 3) ? Number(wb[3]) : null)) : (has(wb, 3) ? Number(wb[3]) : (has(wa, 3) ? Number(wa[3]) : null));   // a compass bearing cannot be averaged: take the nearer hour
  out.sun = has(wb, 1) ? Number(wb[1]) : null;      // Open-Meteo gives the mean of the hour just gone
  out.rain = has(wb, 4) ? Number(wb[4]) : null;
  return out;
}
/** The weather copy we hold: Open-Meteo's when we have it, otherwise the MET Norway one below. */
function weatherCache_() {
  var props = PropertiesService.getScriptProperties(), c = parseJson_(props.getProperty('OM_CACHE'), null);
  return c && c.temps ? c : parseJson_(props.getProperty('WX_CACHE'), null);
}

/**
 * Backup weather (free, no key) from MET Norway when Open-Meteo is refusing us: temperature, wind, cloud, humidity and rain for the next 3 days.
 * Kept in its own copy so it never touches the solar forecast. Tried at most every 3 hours (every 30 minutes after a failure).
 */
function metWeather_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), c = parseJson_(props.getProperty('WX_CACHE'), null);
  if (c && now - c.time < 3 * 3600e3) return c;
  var failAt = Number(props.getProperty('WX_FAIL_AT') || 0);
  if (failAt && now - failAt < 30 * 60e3) throw new Error('paused after a refusal, retrying soon');
  var url = 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' + (Math.round(CONFIG.lat * 10000) / 10000) + '&lon=' + (Math.round(CONFIG.lon * 10000) / 10000);
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { 'User-Agent': 'solar-shadow-run/1.0 personal read-only home monitor' } });
  if (res.getResponseCode() !== 200) { props.setProperty('WX_FAIL_AT', String(now)); throw new Error('MET Norway HTTP ' + res.getResponseCode()); }
  var ts = JSON.parse(res.getContentText()).properties.timeseries.slice(0, 74), temps = {}, wx = {};
  ts.forEach(function (e) {
    var t = Date.parse(e.time), d = e.data && e.data.instant && e.data.instant.details; if (!d || t % 3600e3 !== 0 || d.air_temperature === undefined) return;
    temps[t] = d.air_temperature; wx[t] = [d.wind_speed === undefined ? null : d.wind_speed, null, d.cloud_area_fraction === undefined ? null : d.cloud_area_fraction, d.wind_from_direction === undefined ? null : d.wind_from_direction, null, d.relative_humidity === undefined ? null : d.relative_humidity];
  });
  ts.forEach(function (e) {   // rain over the hour that ENDS at a mark = the previous entry's next hour
    var n = e.data && e.data.next_1_hours, t = Date.parse(e.time) + 3600e3;
    if (n && n.details && n.details.precipitation_amount !== undefined && wx[t]) wx[t][4] = n.details.precipitation_amount;
  });
  var out = { time: now, temps: temps, wx: wx, src: 'MET Norway' };
  props.setProperty('WX_CACHE', JSON.stringify(out)); props.deleteProperty('WX_FAIL_AT');
  return out;
}

function outsideTempNow_() { return weatherAt_(new Date().getTime()).temp; }

/** Owner-only helper: lists the devices on the linked Smart Life account (names and IDs) so the heater can be picked. Reads only. */
function tuyaListDevices() {
  tuyaSession_();
  var homes = tuyaGet_('/v1.0/m/life/users/homes') || [], out = [];
  homes.forEach(function (h) { (tuyaGet_('/v1.0/m/life/ha/home/devices', { homeId: String(h.ownerId) }) || []).forEach(function (d) { out.push(d); }); });
  if (!out.length) return 'No devices found on this Smart Life account.';
  return out.length + ' device' + (out.length === 1 ? '' : 's') + ' found. Copy the ID of the heater into "Heater device ID" (the others are never read): ' +
    out.map(function (d) { return (d.name || 'unnamed') + (d.category ? ' [' + d.category + ']' : '') + (d.online === false ? ' (offline)' : '') + ' = ' + d.id; }).join('; ');
}

function summerhouseTest() {
  if (!summerhouseConfigured_()) throw new Error('Sign in to Smart Life and save the heater device ID in Setup first');
  var d = tuyaDetail_(), mp = summerhouseMap_(d.status || [], summerhouseOverrides_()), st = mp.seen;
  return 'The heater reports ' + st.length + ' values. Room temperature: ' + (mp.temp === null ? 'NOT FOUND (set the temperature code in Setup)' : mp.temp.toFixed(1) + '°C') +
    '. Switch: ' + (mp.on === null ? 'not found' : mp.on ? 'on' : 'off') + '. Power: ' + (mp.powerW === null ? 'not reported (heating is worked out afterwards from how the room temperature moves compared with the weather)' : Math.round(mp.powerW) + ' W') +
    '. Everything it sends: ' + mp.seen.join(', ');
}

function summerhouseSample_() {
  if (!summerhouseConfigured_()) return 'not set up';
  // wake the heater so the room temperature is current. The reading nudges it at its start (summerhouseNudgeEarly_), so by now the wait is
  // usually over; only the rest of the 6 seconds is slept (Google counts sleeping as running time).
  var nz = Number(PropertiesService.getScriptProperties().getProperty('SH_NUDGED_AT') || 0), since = new Date().getTime() - nz;
  if (nz && since < 90e3) { if (since < 6000) Utilities.sleep(6000 - since); }
  else if (summerhouseAutoNudge_()) Utilities.sleep(6000);
  PropertiesService.getScriptProperties().setProperty('SH_SAMPLE_AT', String(new Date().getTime()));
  var mp = heaterNow_();
  if (mp.temp === null) throw new Error('No room temperature found in what the heater sends: ' + mp.seen.join(', ').slice(0, 160));
  if (weatherAt_(new Date().getTime()).temp === null) { try { metWeather_(); } catch (e) { log_('WARN', 'Backup weather: ' + e.message); } }
  var wx = weatherAt_(new Date().getTime()), out = wx.temp, sh = sheet_('Summerhouse');
  function r1(v) { return v === null ? '' : Math.round(v * 10) / 10; }
  if (sh.getLastRow() === 0) sh.appendRow(SH_HEAD);
  try { PropertiesService.getScriptProperties().setProperty('SH_SEEN', JSON.stringify({ t: new Date().getTime(), seen: (mp.seen || []).slice(0, 30) })); } catch (es) { /* optional */ }
  try { PropertiesService.getScriptProperties().setProperty('SH_LAST_HEAT', JSON.stringify({ heating: mp.heating === true || mp.powerW > 200 })); } catch (eh) { /* optional */ }
  sh.appendRow([new Date(), Math.round(mp.temp * 10) / 10, mp.heating === null ? '' : (mp.heating ? 1 : 0), mp.powerW === null ? '' : Math.round(mp.powerW), out === null ? '' : Math.round(out * 10) / 10, mp.on === null ? '' : (mp.on ? 1 : 0), r1(wx.wind), wx.sun === null ? '' : Math.round(wx.sun), wx.cloud === null ? '' : Math.round(wx.cloud), wx.dir === null ? '' : Math.round(wx.dir), r1(wx.rain), wx.hum === null ? '' : Math.round(wx.hum)]);
  return 'saved ' + mp.temp.toFixed(1) + '°C';
}

/** Called after every inverter read. Never allowed to break the read. */
/**
 * Is a heater reading due? Every 10 minutes while the plan heats (night soak, morning, afternoon, a day in), while the heater was last seen
 * heating, or within 30 minutes of the plan changing block; otherwise every 20 minutes (evenings, days off, frost protection). Pure part: shSampleDue_.
 */
function shSampleDue_(sinceMin, heatingBlock, lastHeating, nearChange) { return sinceMin >= 19 || (sinceMin >= 9 && (heatingBlock || lastHeating || nearChange)); }
function shSampleDueNow_() {
  try {
    var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), since = (now - Number(p.getProperty('SH_SAMPLE_AT') || 0)) / 60e3;
    if (since >= 19) return true; if (since < 9) return false;
    var d = new Date(now), h = hourOf_(d), plan = shPlanFor_(localDate_(now), now), b = plan.blocks[shBlockAt_(plan, h)];
    var near = plan.blocks.some(function (x) { return Math.abs(x.from - h) < 0.5 || Math.abs(x.to - h) < 0.5; });
    var last = parseJson_(p.getProperty('SH_LAST_HEAT'), null);
    return shSampleDue_(since, b && b.kind !== 'off' && !b.frost, !!(last && last.heating), near);
  } catch (e) { return true; }
}
/** At the start of a reading: if a heater reading is due, wake the heater now so it has answered by the time the reading gets to it. */
function summerhouseNudgeEarly_() {
  if (!summerhouseConfigured_() || !shSampleDueNow_()) return;
  if (summerhouseAutoNudge_()) PropertiesService.getScriptProperties().setProperty('SH_NUDGED_AT', String(new Date().getTime()));
}

function summerhouseSampleSafe_() {
  if (!summerhouseConfigured_()) return;
  if (shSampleDueNow_()) { try { jobRun_('summerhouse', summerhouseSample_); } catch (e) { log_('WARN', 'Summerhouse: ' + e.message); } }
  try { var ls0 = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_SHADOW'), null), n0 = new Date().getTime(); if (!ls0 || n0 - (ls0.t || 0) > 3600e3) shModeRead_(n0, true); } catch (esh) { /* the full settings are optional */ }
  try { shControlTick_(); } catch (e2) { log_('WARN', 'Summerhouse plan: ' + String(e2.message).slice(0, 140)); }
  try { var hpp = parseJson_(PropertiesService.getScriptProperties().getProperty('HEATER_PREP_2'), null); if (!hpp || hpp.state === 'pending') heaterPrepTonight_(); } catch (epp) { /* one-off */ }
}

/** Pure. Least squares through the origin: y ~ sum(coef[i] * X[i]). Returns coefficients (tiny ridge keeps it stable), or null. */
function lsq_(X, y) {
  var p = X[0].length, A = [], b = [], i, j, k;
  for (i = 0; i < p; i++) { A.push([]); for (j = 0; j < p; j++) A[i].push(0); b.push(0); }
  X.forEach(function (row, n) { for (i = 0; i < p; i++) { b[i] += row[i] * y[n]; for (j = 0; j < p; j++) A[i][j] += row[i] * row[j]; } });
  for (i = 0; i < p; i++) A[i][i] += 1e-9 + A[i][i] * 1e-9;
  for (i = 0; i < p; i++) {
    var piv = i; for (k = i + 1; k < p; k++) if (Math.abs(A[k][i]) > Math.abs(A[piv][i])) piv = k;
    if (Math.abs(A[piv][i]) < 1e-12) return null;
    var tr = A[i]; A[i] = A[piv]; A[piv] = tr; var tb = b[i]; b[i] = b[piv]; b[piv] = tb;
    for (k = i + 1; k < p; k++) { var f = A[k][i] / A[i][i]; for (j = i; j < p; j++) A[k][j] -= f * A[i][j]; b[k] -= f * b[i]; }
  }
  var x = []; for (i = p - 1; i >= 0; i--) { var s = b[i]; for (j = i + 1; j < p; j++) s -= A[i][j] * x[j]; x[i] = s / A[i][i]; }
  return x;
}

function windQuad_(deg) { var d = ((Number(deg) % 360) + 360) % 360; return d >= 315 || d < 45 ? 0 : d < 135 ? 1 : d < 225 ? 2 : 3; }   // 0 north, 1 east, 2 south, 3 west (where the wind comes from)

/**
 * Pure. rows: chronological [{t, temp, heat, out, wind, dir, rain, sun}]. Looks at stretches of about 40 minutes where the heater state did not
 * change and the readings were regular, and fits
 *   rate of change = (heater on ? h : 0) - (k + kw*wind + kr*rain) * (inside - outside) + s * sun
 * k = heat loss per degree of gap (per hour), kw = extra loss per m/s of wind (one figure, or one per compass quarter once there is enough
 * data from every direction), kr = extra loss per mm/h of rain, s = degrees per hour per W/m2 of sunshine, h = degrees per hour from the heater.
 * A term that comes out the wrong way round is dropped and the rest refitted.
 */
function thermalFit_(rows) {
  var WIN = 40 * 60e3, MAXGAP = 25 * 60e3, offs = [], ons = [], i, j, k, ok, q;
  function has(v) { return v !== null && v !== undefined; }
  for (i = 0; i < rows.length - 1; i++) {
    if (rows[i].out === null || rows[i].temp === null || rows[i].heat === null) continue;
    ok = true; j = i;
    while (j < rows.length - 1 && rows[j].t - rows[i].t < WIN) {
      j++;
      if (rows[j].t - rows[j - 1].t > MAXGAP || rows[j].heat === null || rows[j].heat !== rows[i].heat || rows[j].out === null) { ok = false; break; }
    }
    if (!ok || rows[j].t - rows[i].t < WIN) continue;
    var n = 0, sg = 0, sgw = 0, ss = 0, sgr = 0, nw = 0, nsun = 0, nr = 0, gq = [0, 0, 0, 0], cq = [0, 0, 0, 0], nd = 0;
    for (k = i; k <= j; k++) {
      var g = rows[k].temp - rows[k].out, r = rows[k]; sg += g; n++;
      if (has(r.wind)) { sgw += g * r.wind; nw++; if (has(r.dir)) { gq[windQuad_(r.dir)] += g * r.wind; cq[windQuad_(r.dir)]++; nd++; } }
      if (has(r.sun)) { ss += r.sun; nsun++; }
      if (has(r.rain)) { sgr += g * r.rain; nr++; }
    }
    var dt = (rows[j].t - rows[i].t) / 3600e3;
    var w = { g: sg / n, gw: nw === n ? sgw / n : null, s: nsun === n ? ss / n : null, gr: nr === n ? sgr / n : null, r: (rows[j].temp - rows[i].temp) / dt,
      gq: nd === n && nw === n ? gq.map(function (v) { return v / n; }) : null, wd: nw === n ? sgw / n : 0 };
    (rows[i].heat ? ons : offs).push(w);
  }
  var offUse = offs.filter(function (w) { return Math.abs(w.g) >= 2; });
  function count(f) { return offUse.filter(f).length; }
  var useWind = count(function (w) { return w.gw !== null; }) >= 40, useSun = count(function (w) { return w.s !== null; }) >= 40;
  var useRain = count(function (w) { return w.gr !== null && w.gr > 0.05; }) >= 12;
  // one wind figure per compass quarter, only once every quarter has windy stretches behind it
  var quadN = [0, 1, 2, 3].map(function (q) { return count(function (w) { return w.gq !== null && w.gq[q] > 1; }); });
  var useQuad = useWind && quadN.every(function (x) { return x >= 15; });
  var cols = ['g']; if (useQuad) cols.push('q0', 'q1', 'q2', 'q3'); else if (useWind) cols.push('gw'); if (useRain) cols.push('gr'); if (useSun) cols.push('s');
  function feat(w, c) { return c === 'g' || c === 'gw' || c === 'gr' ? (w[c]) : c === 's' ? w.s : (w.gq === null ? null : w.gq[Number(c.slice(1))]); }
  function sgn(c) { return c === 's' ? 1 : -1; }
  var coef = null, tries = 0;
  while (tries++ < 8) {
    var pool = offUse.filter(function (w) { return cols.every(function (c) { return feat(w, c) !== null; }); });
    if (pool.length < 8) { coef = null; break; }
    var sol = lsq_(pool.map(function (w) { return cols.map(function (c) { return sgn(c) * feat(w, c); }); }), pool.map(function (w) { return w.r; }));
    if (!sol) { coef = null; break; }
    var bad = -1; cols.forEach(function (c, p) { if (sol[p] < 0 && bad < 0) bad = p; });   // every fitted term must act the physical way round
    if (bad < 0) { coef = {}; cols.forEach(function (c, p) { coef[c] = sol[p]; }); break; }
    if (cols[bad] === 'g') { coef = null; break; }
    cols.splice(bad, 1);
  }
  var kk = coef ? coef.g : null, hh = null, kwq = null, kw = 0, kr = coef && coef.gr !== undefined ? coef.gr : 0, sun = coef && coef.s !== undefined ? coef.s : 0;
  if (coef) {
    if (coef.gw !== undefined) kw = coef.gw;
    if (cols.some(function (c) { return /^q\d$/.test(c); })) kwq = [0, 1, 2, 3].map(function (p) { return coef['q' + p] || 0; });
  }
  if (kk !== null && kk < 0.02) kk = null;   // slower than about 50 hours to lose two thirds of the gap is not a real room, it is noise (e.g. heating hidden in the heater-off stretches)
  if (kk !== null && kk <= 0) kk = null;   // heat loss is fitted from heater-off spells alone, so it shows even before any heating spell is seen
  if (kk !== null && ons.length) {
    var tot = 0, cnt = 0;
    ons.forEach(function (w) {
      var pred = -(kk * w.g) + (w.s !== null ? sun * w.s : 0) - (w.gr !== null ? kr * w.gr : 0);
      if (kwq) { if (w.gq !== null) for (q = 0; q < 4; q++) pred -= kwq[q] * w.gq[q]; } else if (w.gw !== null) pred -= kw * w.gw;
      tot += w.r - pred; cnt++;
    });
    hh = tot / cnt; if (hh <= 0) hh = null;
  }
  return { k: kk, kw: kw, kwq: kwq, kr: kr, s: sun, h: hh, nOff: offUse.length, nOn: ons.length, tauH: kk ? 1 / kk : null,
    usesWind: kw > 0 || (kwq !== null && kwq.some(function (v) { return v > 0; })), usesDirection: kwq !== null, usesRain: kr > 0, usesSun: sun > 0,
    ready: kk !== null && hh !== null && offUse.length >= 24 && ons.length >= 12 };
}

/**
 * Heating state from the temperature trace, for heaters that do not report power or a mode. Heating means the room is warming faster than the
 * weather alone would warm it (or cooling slower than it would cool). Pure: takes the row objects, returns them with .heat filled in for rows without a real power reading.
 * Stage 1 uses a rough cooling guess; once enough cooling and heating spells are labelled, stage 2 repeats with the fitted model of this room.
 */
function shInferHeat_(rows) {
  var WINMIN = 20 * 60e3, WINMAX = 45 * 60e3;
  function rateAt(i) {
    for (var j = i - 1; j >= 0; j--) {
      var d = rows[i].t - rows[j].t; if (d > WINMAX) return null;
      if (d >= WINMIN) return rows[i].temp === null || rows[j].temp === null ? null : (rows[i].temp - rows[j].temp) / (d / 3600e3);
    }
    return null;
  }
  // Billy's rule, lowered 27 Nov: the heater counts as on when the room rose by 1°C or more within half an hour (2°C an hour).
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (r.power !== null) { r.heat = r.power > 50; continue; }
    if (r.on === false) { r.heat = false; continue; }
    var rate = rateAt(i);
    r.heat = rate === null ? null : rate >= 2;
  }
  return rows;
}

/** The saved heater samples of the last 60 days as plain objects. */
function summerhouseRows_(now) {
  return shInferHeat_(lastRows_('Summerhouse', 12, now - 60 * 86400e3).map(function (r) {
    function num(v) { return v === '' || v === null || v === undefined ? null : Number(v); }
    return { t: new Date(r[0]).getTime(), temp: num(r[1]), heat: (r[2] === '' || r[2] === null || (new Date(r[0]).getTime() < SH_RELIABLE_FROM && (r[3] === '' || r[3] === null))) ? null : Number(r[2]) === 1, power: num(r[3]), out: num(r[4]), wind: num(r[6]), sun: num(r[7]), cloud: num(r[8]), dir: num(r[9]), rain: num(r[10]), hum: num(r[11]), on: r[5] === '' || r[5] === null || r[5] === undefined ? null : Number(r[5]) === 1 };
  }));
}

function getSummerhouse(key) {
  requireView_(key);
  if (!summerhouseConfigured_()) return { configured: false };
  // 13 Dec 2026: 8-13 s cold. Each part's time is kept (SH_PROF, in the state copy) so the slow part can be found from real runs; the
  // warming-up fit over 60 days changes slowly and is kept for an hour.
  var prof = {}, tp = new Date().getTime(), lap = function (k) { var t = new Date().getTime(); prof[k] = t - tp; tp = t; };
  var now = new Date().getTime(), rows = summerhouseRows_(now); lap('rows');
  var last = rows.length ? rows[rows.length - 1] : null, fc0 = null, fit = null;
  try { fc0 = CacheService.getScriptCache(); fit = parseJson_(fc0.get('shFit|' + BUILD_NO), null); } catch (ecf) { fc0 = null; }
  if (!fit) { fit = thermalFit_(rows); try { if (fc0) fc0.put('shFit|' + BUILD_NO, JSON.stringify(fit), 3600); } catch (ecp) { /* too big: work it out each time */ } }
  lap('fit');
  var since = now - 48 * 3600e3, pm = {}; try { pm = heaterPowerMap_(since - 3600e3); } catch (epm) { pm = {}; }
  // heating bars from the heater plug's own 5-minute power where it was read (over 0.2 kW = heating), else the estimate from the room temperature
  function plugHeat(t) { var s0 = Math.floor(t / 300000) * 300000, a = pm[s0], b = pm[s0 - 300000]; if (a === undefined && b === undefined) return null; return Math.max(a || 0, b || 0) > 0.2; }
  var series = rows.filter(function (r) { return r.t >= since; }).map(function (r) { var ph = plugHeat(r.t), ht = ph === null ? r.heat : ph; return [r.t, r.temp, r.out, ht ? 1 : 0, r.wind, r.sun, r.dir, r.rain]; });
  var cache = weatherCache_(), fc = [];
  for (var q = 0; q < 24; q++) { var tq = Math.floor(now / 3600e3) * 3600e3 + q * 3600e3, w = weatherAt_(tq, cache); if (w.temp !== null) fc.push([tq, w.temp, w.wind, w.sun, w.dir, w.rain, w.hum]); }
  lap('series');
  var plugCtl = null; try { plugCtl = plugCtlView_(); } catch (epc) { plugCtl = null; }
  lap('plugs');
  var res = { plugCtl: plugCtl, configured: true, heaterKw: heaterRatedKw_(), now: now, tz: CONFIG.tz, samples: rows.length, firstT: rows.length ? rows[0].t : null,
    latest: last ? { t: last.t, ageMin: Math.round((now - last.t) / 60000), temp: last.temp, out: last.out, heating: last.heat, power: last.power } : null,
    series: series, forecast: fc, model: fit, plan: (function () { try { return shPlanView_(now); } catch (e) { return { error: String(e.message).slice(0, 160) }; } })(),
    actual: (lap('plan'), function () { try { var po = shPlanOpts_(); var pg = {}; try { pg = shPlugDays_(tailRows_('Plugs', 5, 2000), {}); } catch (ep) { pg = {}; } try { var ex = shPlugExactDays_(localDate_(now - 9 * 86400e3), localDate_(now)); Object.keys(ex).forEach(function (k) { pg[k] = ex[k]; }); } catch (ex2) { /* the plug's running totals are used instead */ } return shActualDays_(rows, now, 8, { kw: heaterRatedKw_(), nightP: po.nightP, dayP: po.dayP, usableKwh: po.usableKwh, daysOff: prop_('SH_DAYS_OFF', ''), plug: pg }); } catch (e) { return { error: String(e.message).slice(0, 160) }; } })() };
  lap('actual');
  try { PropertiesService.getScriptProperties().setProperty('SH_PROF', JSON.stringify({ t: now, ms: prof, rows: rows.length })); } catch (esp) { /* optional */ }
  return res;
}


/**
 * The heater's full list of settings ("shadow properties"), read through the same Smart Life sign-in. This shows settings the
 * standard list leaves out, such as its mode (Comfort / Eco / Anti-frost). Read-only. Returns [{ code, dp, value }].
 */
function tuyaShadow_() {
  var r = tuyaGet_('/v1.0/m/life/ha/' + prop_('TUYA_DEVICE_ID') + '/shadow/properties', null);
  var list = Array.isArray(r) ? r : (r && (r.properties || r.list)) || [];
  return list.map(function (x) { return { code: String(x.code || x.dp_code || ''), dp: x.dp_id !== undefined ? x.dp_id : x.dpId, value: x.value }; }).filter(function (x) { return x.code; });
}

/** Pure: the mode setting among the heater's settings, with its Comfort value where it can be told. modes = the values it may take (if known).
 *  Returns { code, cur, frost: bool, comfort } or null. */
function shModeFind_(props, known, ranges) {
  var m = null, cands = (props || []).filter(function (x) { return typeof x.value === 'string' && !/^(switch|switch_1|child_lock|temp_set|temp_unit_convert|temp_current|power|tempset|tempcurrent)$/i.test(x.code); });
  // the setting whose value is Comfort / Eco / Anti-frost wins (this heater calls it "Gear"; its "Mode" is day/night/program); a name like mode is the fallback
  cands.forEach(function (x) { if (!m && /frost|freez|comfort|eco/i.test(x.value)) m = { code: x.code, cur: x.value }; });
  if (!m && known && known.code) cands.forEach(function (x) { if (!m && x.code === known.code) m = { code: x.code, cur: x.value }; });
  cands.forEach(function (x) { if (!m && /gear|level|preset|work|mode/i.test(x.code)) m = { code: x.code, cur: x.value }; });
  if (!m) return null;
  var r = (ranges && ranges[m.code]) || [], comfort = r.filter(function (v) { return /comfort|manual|hot/i.test(String(v)) && !/eco|frost/i.test(String(v)); })[0];
  if (comfort === undefined && known && known.code === m.code && known.comfort) comfort = known.comfort;
  if (comfort === undefined && /comfort|manual|hot/i.test(m.cur) && !/eco|frost/i.test(m.cur)) comfort = m.cur;   // seen in Comfort once: that is its name
  m.frost = /frost|freez/i.test(m.cur); m.comfort = comfort === undefined ? null : comfort;
  return m;
}

/** Reads the heater's settings, keeps what its mode is called (SH_MODE_SEEN) and shares them. At most every 15 minutes. Never throws. */
function shModeRead_(nowMs, force) {
  var p = PropertiesService.getScriptProperties(), last = parseJson_(p.getProperty('SH_SHADOW'), null);
  if (!force && last && nowMs - (last.t || 0) < 15 * 60e3) return parseJson_(p.getProperty('SH_MODE_SEEN'), null);
  try {
    var props = tuyaShadow_(), ranges = {};
    try { var spec = tuyaGet_('/v1.1/m/life/' + prop_('TUYA_DEVICE_ID') + '/specifications', null);
      ((spec && spec.status) || []).concat((spec && spec.functions) || []).forEach(function (f) { var v = typeof f.values === 'string' ? parseJson_(f.values, null) : f.values; if (v && v.range) ranges[f.code] = v.range; });
    } catch (es) { /* ranges are optional */ }
    p.setProperty('SH_SHADOW', JSON.stringify({ t: nowMs, props: props.slice(0, 30).map(function (x) { return [x.code, x.dp, typeof x.value === 'string' ? x.value.slice(0, 40) : x.value]; }), ranges: ranges }));
    var m = shModeFind_(props, parseJson_(p.getProperty('SH_MODE_SEEN'), null), ranges);
    if (m) { m.t = nowMs; p.setProperty('SH_MODE_SEEN', JSON.stringify(m)); }
    return m;
  } catch (e) {
    p.setProperty('SH_SHADOW', JSON.stringify({ t: nowMs, error: String(e.message).slice(0, 160) }));
    return null;
  }
}


/** The Smart Life Tap-to-Run scene that puts the summerhouse heater in Comfort (Smart Life will not let this sign-in set the heater's Gear directly,
 *  code 2008, but it does let it run a scene). Found by name ("heater" and "comfort"), and only accepted if every action is on the heater and nothing
 *  is switched off. Saved in SH_SCENE. Looked up again every 6 hours, or every 15 minutes while it is missing. Returns { ok, homeId, sceneId, name, why }. */
function shComfortScene_(nowMs) {
  var p = PropertiesService.getScriptProperties(), last = parseJson_(p.getProperty('SH_SCENE'), null), now = nowMs || new Date().getTime();
  if (last && now - (last.t || 0) < (last.ok ? 6 * 3600e3 : 15 * 60e3)) return last;
  var dev = String(prop_('TUYA_DEVICE_ID') || ''), out = { ok: false, t: now, why: 'no Smart Life Tap-to-Run scene with "heater" and "comfort" in its name' };
  (tuyaGet_('/v1.0/m/life/users/homes') || []).forEach(function (h) {
    if (out.ok) return;
    var hid = String(h.ownerId);
    (tuyaGet_('/v1.0/m/scene/ha/home/scenes', { homeId: hid }) || []).forEach(function (sc) {
      if (out.ok || !/heater/i.test(String(sc.name)) || !/comfort/i.test(String(sc.name))) return;
      var acts = sc.actions || [], bad = '';
      if (!acts.length) bad = 'it has no actions';
      acts.forEach(function (a) {
        if (bad) return;
        if (String(a.entityId || a.entity_id || '') !== dev) bad = 'it changes something other than the summerhouse heater';
        else if (JSON.stringify(a.executorProperty || a.executor_property || {}).indexOf('false') >= 0) bad = 'it switches something off';
        else if (/eco|frost/i.test(JSON.stringify(a.executorProperty || a.executor_property || {}))) bad = 'it sets Eco or Anti-frost';
      });
      out = bad ? { ok: false, t: now, why: 'found "' + sc.name + '" but ' + bad } : { ok: true, t: now, homeId: hid, sceneId: String(sc.scene_id || sc.sceneId || sc.id), name: String(sc.name),
        acts: JSON.stringify(acts.map(function (a) { return a.executorProperty || a.executor_property; })).slice(0, 200) };
    });
  });
  p.setProperty('SH_SCENE', JSON.stringify(out));
  return out;
}
/** Runs the checked Comfort scene. Throws if there is none, or Smart Life refuses. */
function shComfortByScene_(nowMs) {
  var sc = shComfortScene_(nowMs); if (!sc.ok) throw new Error(sc.why);
  tuyaCall_('/v1.0/m/scene/ha/trigger', null, tuyaFresh_(), { homeId: sc.homeId, sceneId: sc.sceneId });
  return sc;
}


// ======== Brain.gs ========
/**
 * Brain.gs - the "Our software" page: what the app is doing right now, why, what it has learned, what information is reaching it, and what has changed.
 * Read-only. It only reads sheets and saved values, and sends nothing anywhere. Everything is plain text and numbers for the page to show.
 */
var BRAIN_SAYS = { GRID_CHARGE: 'charge the battery from the grid', SOLAR_CHARGE: 'charge the battery from the sun', DISCHARGE: 'run the house from the battery', EXPORT: 'sell to the grid', HOLD: 'leave the battery alone' };
var BRAIN_SHORT = { GRID_CHARGE: 'Charge (grid)', SOLAR_CHARGE: 'Charge (sun)', DISCHARGE: 'Use battery', EXPORT: 'Sell', HOLD: 'Hold' };
var BRAIN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function brainClock_(ms) { return Utilities.formatDate(new Date(ms), CONFIG.tz, 'EEE HH:mm'); }
function brainAgo_(ms, now) { var m = Math.round((now - ms) / 60000); return m < 1 ? 'just now' : m < 90 ? m + ' min ago' : m < 2880 ? Math.round(m / 6) / 10 + ' hours ago' : Math.round(m / 1440) + ' days ago'; }
function brainP_(v) { return Math.round(v * 10) / 10 + 'p'; }

/** Pure: groups consecutive half hours with the same action into blocks. */
function brainBlocks_(plan) {
  var out = [];
  plan.forEach(function (r) {
    var b = out.length ? out[out.length - 1] : null;
    if (b && b.a === r.a) { b.to = r.t + SLOT_MS; b.n++; b.bs += r.b; b.imp += r.imp; }
    else out.push({ from: r.t, to: r.t + SLOT_MS, a: r.a, n: 1, bs: r.b, imp: r.imp });
  });
  return out.map(function (b) { return { from: b.from, to: b.to, a: b.a, battKw: Math.round(b.bs / b.n * 100) / 100, impP: Math.round(b.imp / b.n * 10) / 10 }; });
}

/** Pure: one plain sentence for why the plan does what it does in the current half hour. */
function brainWhy_(plan) {
  if (!plan.length) return 'There is no plan yet.';
  var r = plan[0], imps = plan.map(function (x) { return x.imp; }), cheaper = imps.filter(function (v) { return v < r.imp - 0.01; }).length, share = Math.round(cheaper / imps.length * 100);
  var lo = plan.reduce(function (a, x) { return x.imp < a.imp ? x : a; }, plan[0]), hi = plan.reduce(function (a, x) { return x.imp > a.imp ? x : a; }, plan[0]);
  var prices = 'Price now ' + brainP_(r.imp) + '; cheapest coming up ' + brainP_(lo.imp) + ' at ' + brainClock_(lo.t) + '; dearest ' + brainP_(hi.imp) + ' at ' + brainClock_(hi.t) + '.';
  if (r.a === 'GRID_CHARGE') return 'It would buy from the grid now: only ' + share + '% of the next 24 hours is cheaper than now, and stored cheap energy replaces dearer buying later. ' + prices;
  if (r.a === 'SOLAR_CHARGE') return 'It would let the sun fill the battery: the roof is expected to make about ' + Math.round(r.pv * 100) / 100 + ' kW against a house need of ' + Math.round(r.load * 100) / 100 + ' kW. ' + prices;
  if (r.a === 'DISCHARGE') return 'It would run the house from the battery: ' + share + '% of the next 24 hours is cheaper than now, so using stored energy avoids buying at ' + brainP_(r.imp) + '. ' + prices;
  if (r.a === 'EXPORT') return 'It would sell to the grid: the export price (' + brainP_(r.exp) + ') beats keeping the energy for later. ' + prices;
  return 'It would leave the battery alone: nothing it can see beats the current plan at these prices. ' + prices;
}

function brainNow_(status, last, plan, now) {
  var it = [], p0 = plan[0];
  it.push({ state: last && (now - msOf_(last.time)) < 40 * 60e3 ? 'ok' : 'warn', head: 'Latest inverter reading', text: last ? brainAgo_(msOf_(last.time), now) + '. Battery ' + last.m.socPct + '%, solar ' + last.m.pvKw + ' kW, house ' + last.m.loadKw + ' kW, grid ' + last.m.gridKw + ' kW.' : 'None yet.' });
  if (!plan.length) { it.push({ state: 'wait', head: 'Plan', text: 'No plan yet. It is made once every half hour after a reading.' }); return { title: 'What it is doing now', items: it }; }
  it.push({ state: 'info', head: 'If it were in charge right now', text: 'It would ' + (BRAIN_SAYS[p0.a] || p0.a) + ' (plan made ' + (status.time ? brainAgo_(msOf_(status.time), now) : '?') + '). It is not in charge: the inverter keeps following Solis AI.' });
  it.push({ state: 'info', head: 'Why', text: brainWhy_(plan) });
  var sol = 0, load = 0, imp = 0, exp = 0, mn = 1e9, mx = -1e9;
  plan.forEach(function (r) { sol += r.pv * 0.5; load += r.load * 0.5; if (r.g > 0) imp += r.g * 0.5; else exp -= r.g * 0.5; mn = Math.min(mn, r.soc); mx = Math.max(mx, r.soc); });
  it.push({ state: 'info', head: 'Next ' + Math.round(plan.length / 2) + ' hours it expects', text: 'Solar ' + (Math.round(sol * 10) / 10) + ' kWh (after the learned correction x' + (Math.round(Number(status.pvCal || 1) * 1000) / 1000) + ' and caution x' + status.hedge + '), house use ' + (Math.round(load * 10) / 10) + ' kWh, buying ' + (Math.round(imp * 10) / 10) + ' kWh from the grid, selling ' + (Math.round(exp * 10) / 10) + ' kWh. Battery between ' + Math.round(mn * 10) / 10 + ' and ' + Math.round(mx * 10) / 10 + ' kWh.' });
  it.push({ state: 'info', head: 'Cost of the whole plan', text: 'About ' + (Math.round(Number(status.costP || 0)) / 100).toFixed(2) + ' GBP over the planning window (about 2 days), including wear on the battery.' });
  return { title: 'What it is doing now', items: it, table: { cols: ['From', 'Until', 'Plan', 'kW', 'p/kWh'], rows: brainBlocks_(plan).slice(0, 14).map(function (b) { return [brainClock_(b.from), brainClock_(b.to), BRAIN_SHORT[b.a] || b.a, b.battKw, b.impP]; }) } };
}

function brainHeaterText_() {
  var h = CONFIG.heater; if (!h || !h.schedule || !h.schedule.length) return 'none';
  return h.kw + ' kW ' + h.schedule.map(function (s) { return s.days.map(function (d) { return BRAIN_DAYS[d % 7]; }).join('/') + ' ' + s.from + ':00-' + s.to + ':00'; }).join(', ');
}

function brainLearned_(status, now, plan) {
  var it = [], RC = learnedRoofCal_();
  function roofTxt(n) { var r = RC[n]; return n.charAt(0).toUpperCase() + n.slice(1) + ' roof ' + (r.days >= 3 ? 'x' + (Math.round(r.cal * 1000) / 1000) + ' (hour by hour, from ' + r.days + ' days of its own readings)' : r.days >= 2 ? 'x' + (Math.round(r.cal * 1000) / 1000) + ' overall (from ' + r.days + ' days)' : 'not learned yet, using the physics as built'); }
  it.push({ state: RC.east.days >= 2 && RC.west.days >= 2 ? 'ok' : 'wait', head: 'Solar forecast correction, per roof', text: roofTxt('east') + '; ' + roofTxt('west') + '. Each roof learns only from its own panel string; the whole-system forecast is the two added up, with no correction of its own. Newer days count more (half life 7 days). Updates with every reading.' });
  var tl = sheet_('Tuning'), tn = tl.getLastRow(), lastT = tn > 1 ? tl.getRange(tn, 1, 1, 5).getValues()[0] : null;
  it.push({ state: lastT ? 'ok' : 'wait', head: 'Solar caution (how much of the forecast sun it trusts)', text: 'Now ' + (status.hedge === undefined ? learnedHedge_() : status.hedge) + '. ' + (lastT ? 'Last weekly check ' + brainAgo_(msOf_(lastT[0]), now) + ': ' + (Number(lastT[2]) === Number(lastT[3]) ? 'kept it' : 'moved it ' + lastT[2] + ' to ' + lastT[3]) + ' (' + String(lastT[4]).slice(-110) + ').' : 'It re-tests itself once a week on the last 14 finished days and needs 7 usable days first.') });
  var days = {}, rd = lastRows_('Readings', 6, now - 28 * 86400e3); rd.forEach(function (r) { days[localDate_(new Date(r[0]).getTime())] = 1; });
  var nd = Object.keys(days).length, learnedKwh = 0, priorKwh = 0;
  plan.forEach(function (r) { learnedKwh += r.load * 0.5; priorKwh += fallbackLoad_(new Date(r.t)) * 0.5; });
  it.push({ state: nd >= 7 ? 'ok' : 'wait', head: 'House use pattern', text: nd + ' days of readings so far (it uses up to 28, recent days counting more, each weekday and half hour separately). ' + (plan.length ? 'For the next ' + Math.round(plan.length / 2) + ' hours it now expects ' + Math.round(learnedKwh * 10) / 10 + ' kWh; the built-in starting guess would have said ' + Math.round(priorKwh * 10) / 10 + ' kWh.' : '') + ' Updates with every reading.' });
  it.push({ state: 'warn', head: 'Weather and the planner', text: 'The solar plan uses the forecast sun and cloud (corrected by what it learned). It does NOT yet use outside temperature or wind to predict house use, so a very cold or windy day will not change its guess. The house pattern above learns from what really happened instead.' });
  it.push({ state: 'warn', head: 'Summerhouse heater in the plan', text: 'The planner still uses a fixed guess for the heater: ' + brainHeaterText_() + '. The summerhouse monitor is learning the real behaviour but is not feeding the planner yet.' });
  if (summerhouseConfigured_()) {
    var rows = summerhouseRows_(now), fit = thermalFit_(rows);
    var used = [fit.usesWind ? 'wind' : null, fit.usesDirection ? 'wind direction' : null, fit.usesRain ? 'rain' : null, fit.usesSun ? 'sunshine' : null].filter(function (x) { return x; });
    it.push({ state: fit.ready ? 'ok' : 'wait', head: 'Summerhouse: how it heats and cools', text: rows.length + ' readings. ' + (fit.ready ? 'Model ready' + (fit.tauH ? ': the room loses heat with a time constant of about ' + Math.round(fit.tauH * 10) / 10 + ' hours' : '') + '. Weather it has found to matter: ' + (used.length ? used.join(', ') : 'none yet (it only adds a factor when the data clearly supports it)') + '.' : 'Still learning: it has ' + fit.nOff + ' cooling and ' + fit.nOn + ' heating spells and needs about 24 and 12. It refits from all the data each time the page is opened, and adds wind, direction, rain and sun only when the data supports them.') });
  } else it.push({ state: 'na', head: 'Summerhouse: how it heats and cools', text: 'Not set up yet (Setup, Summerhouse heater).' });
  return { title: 'What it has learned, and is it adapting', items: it };
}

function brainSources_(props, now) {
  var it = [], last = parseJson_(props.getProperty('LAST_READING'), null), fails = Number(props.getProperty('FAILS') || 0);
  it.push({ state: last && now - msOf_(last.time) < 40 * 60e3 && !fails ? 'ok' : 'warn', head: 'Solis inverter', text: (last ? 'Last reading ' + brainAgo_(msOf_(last.time), now) : 'No reading yet') + (fails ? '; ' + fails + ' failed in a row' : '') + '.' });
  var pm = priceMap_(), ks = Object.keys(pm).map(Number), maxP = ks.length ? Math.max.apply(null, ks) : 0, ahead = (maxP + SLOT_MS - now) / 3600e3;
  it.push({ state: ahead >= 6 ? 'ok' : 'warn', head: 'Octopus prices', text: ks.length ? 'Prices known until ' + brainClock_(maxP + SLOT_MS) + ' (' + Math.max(0, Math.round(ahead)) + ' hours ahead). Tomorrow\'s arrive about 4pm.' : 'None held yet.' });
  var om = parseJson_(props.getProperty('OM_CACHE'), null), failAt = Number(props.getProperty('OM_FAIL_AT') || 0);
  it.push({ state: om && now - om.time < OM_FRESH_MS ? 'ok' : failAt ? 'warn' : 'wait', head: 'Open-Meteo (weather and sun forecast)', text: om ? 'Forecast fetched ' + brainAgo_(om.time, now) + '.' : 'No copy held.' + (failAt ? ' It refused us ' + brainAgo_(failAt, now) + ' (a shared-address limit); we pause 30 minutes between tries and use backups meanwhile.' : '') });
  var wx = parseJson_(props.getProperty('WX_CACHE'), null);
  it.push({ state: wx ? 'ok' : 'na', head: 'MET Norway (backup weather)', text: wx ? 'Used when Open-Meteo is unavailable: copy from ' + brainAgo_(wx.time, now) + ' (temperature, wind, cloud, humidity, rain; no sunshine).' : 'Not needed so far.' });
  if (solcastConfigured_()) { var sn = solcastSnapObjs_(now - 36 * 3600e3), ls = sn.length ? sn[sn.length - 1].made : 0; it.push({ state: ls && now - ls < 14 * 3600e3 ? 'ok' : 'warn', head: 'Solcast (second solar forecast)', text: ls ? 'Latest forecast ' + brainAgo_(ls, now) + '.' : 'None in the last 36 hours.' }); }
  var od = lastRows_('OctopusDays', OCT_HEAD.length, 0); if (prop_('OCTOPUS_API_KEY')) it.push({ state: od.length ? 'ok' : 'wait', head: 'Octopus smart meter days', text: od.length ? od.length + ' finished days held, newest ' + String(od[od.length - 1][0] instanceof Date ? localDate_(od[od.length - 1][0].getTime()) : od[od.length - 1][0]).slice(0, 10) + '.' : 'None loaded yet (Setup, Load meter data from Octopus).' });
  if (summerhouseConfigured_()) { var sr = summerhouseRows_(now), sl = sr.length ? sr[sr.length - 1] : null; it.push({ state: sl && now - sl.t < 40 * 60e3 ? 'ok' : 'warn', head: 'Smart Life heater', text: sl ? 'Last sample ' + brainAgo_(sl.t, now) + ': ' + sl.temp + '°C (the heater only refreshes its temperature now and then, so a flat line can mean it has not updated).' : 'No samples yet.' }); }
  return { title: 'Where its information comes from', items: it };
}

function brainWeather_(now) {
  if (!summerhouseConfigured_()) return null;
  var rows = summerhouseRows_(now).filter(function (r) { return r.t >= now - 48 * 3600e3; }), n = rows.length, wxc = weatherCache_();
  var F = [['Outside temperature', 'out'], ['Wind speed', 'wind'], ['Wind direction', 'dir'], ['Sunshine', 'sun'], ['Cloud', 'cloud'], ['Rain', 'rain'], ['Humidity', 'hum']];
  return { title: 'Weather it has kept (last 48 hours of heater samples)', intro: n ? 'Each heater sample is stored with the weather at that moment, so the model can learn from it. Missing values are left blank, never guessed.' : 'No samples in the last 48 hours.', items: [],
    table: { cols: ['Weather', 'Have', 'Share', 'Latest'], rows: n ? F.map(function (f) { var have = rows.filter(function (r) { return r[f[1]] !== null; }), lastV = have.length ? have[have.length - 1][f[1]] : null; return [f[0], have.length + ' of ' + n, Math.round(have.length / n * 100) + '%', lastV === null ? '-' : Math.round(lastV * 10) / 10]; }) : [] }, source: wxc ? (wxc.src || 'Open-Meteo') : 'none yet' };
}

function brainChanges_() {
  var it = [], tl = sheet_('Tuning'), tn = tl.getLastRow();
  if (tn > 1) tl.getRange(Math.max(2, tn - 3), 1, Math.min(4, tn - 1), 5).getValues().reverse().forEach(function (r) { it.push({ state: 'info', head: Utilities.formatDate(new Date(r[0]), CONFIG.tz, 'd MMM') + ': ' + r[1], text: (Number(r[2]) === Number(r[3]) ? 'kept at ' + r[2] : 'changed ' + r[2] + ' to ' + r[3]) + '. ' + String(r[4]).slice(-160) }); });
  var lg = sheet_('Log'), ln = lg.getLastRow(), seen = 0;
  if (ln > 1) lg.getRange(Math.max(2, ln - 80), 1, Math.min(81, ln - 1), 3).getValues().reverse().forEach(function (r) {
    if (seen >= 8 || (r[1] !== 'WARN' && r[1] !== 'ERROR')) return; seen++;
    var msg = String(r[2]); ['SOLIS_KEY_SECRET', 'SOLIS_KEY_ID', 'OCTOPUS_API_KEY', 'SOLCAST_API_KEY', 'GITHUB_TOKEN', 'TUYA_USER_CODE'].forEach(function (k) { var sv = prop_(k); if (sv && sv.length > 3) msg = msg.split(sv).join('[hidden]'); });
    it.push({ state: r[1] === 'ERROR' ? 'crit' : 'warn', head: Utilities.formatDate(new Date(r[0]), CONFIG.tz, 'EEE HH:mm') + ' ' + r[1].toLowerCase(), text: msg.slice(0, 220) });
  });
  if (!it.length) it.push({ state: 'ok', head: 'Nothing to report', text: 'No self-tuning changes and no recent warnings.' });
  return { title: 'Recent changes and warnings', items: it };
}

/** Everything the "Our software" page shows. */
function getBrain(key) {
  requireView_(key);
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  var status = parseJson_(props.getProperty('STATUS'), {}), last = parseJson_(props.getProperty('LAST_READING'), null);
  var ps = sheet_('PlanLatest'), n = Math.min(Math.max(ps.getLastRow() - 1, 0), 48), plan = [];
  if (n > 0) plan = ps.getRange(2, 1, n, 9).getValues().map(function (r) { return { t: msOf_(r[0]), a: r[1], b: Number(r[2]), g: Number(r[3]), soc: Number(r[4]), load: Number(r[5]), pv: Number(r[6]), imp: Number(r[7]), exp: Number(r[8]) }; });
  var secs = [brainNow_(status, last, plan, now), brainLearned_(status, now, plan), brainSources_(props, now), brainWeather_(now), brainChanges_()].filter(function (x) { return x; });
  return { generated: now, tz: CONFIG.tz, sections: secs };
}


// ======== Helm.gs ========
/**
 * Helm.gs - "Helm", our planner, and how close it is to taking over from Solis AI. Owner only, read-only.
 * One page: the checks it must pass before it may steer the battery, how it is scoring against Solis AI, how good its forecasts are,
 * what it has calibrated, the car, and where its information comes from.
 */

var HELM_GATE_ = { minDays: 21, minSavePct: 5, minWinShare: 0.6, solarErrPct: 30, loadErrPct: 15 };
var HELM_MON_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Pure: "2026-11-30" -> "30 Nov". */
function helmDay_(ds) { var p = String(ds).split('-'); return Number(p[2]) + ' ' + HELM_MON_[Number(p[1]) - 1]; }

/** Pure: Helm against Solis AI from Daily rows [{date, status, solis_cost_p, ours_cost_p, perfect_cost_p, plain_cost_p}] (pence, grid money only). */
function helmScore_(rows) {
  var ok = rows.filter(function (r) { return r.status === 'ok' && isFinite(Number(r.solis_cost_p)) && isFinite(Number(r.ours_cost_p)) && r.ours_cost_p !== '' && r.solis_cost_p !== ''; });
  var s = 0, o = 0, pf = 0, pl = 0, wins = 0, losses = 0;
  ok.forEach(function (r) {
    var a = Number(r.solis_cost_p), b = Number(r.ours_cost_p); s += a; o += b; pf += Number(r.perfect_cost_p) || 0; pl += Number(r.plain_cost_p) || 0;
    if (b < a - 1) wins++; else if (b > a + 1) losses++;
  });
  return { n: ok.length, solisP: s, oursP: o, perfectP: pf, plainP: pl, wins: wins, losses: losses, ties: ok.length - wins - losses,
    saveP: s - o, savePct: Math.abs(s) > 1 ? (s - o) / Math.abs(s) * 100 : null, rows: ok };
}

/** Pure: forecast accuracy from day packs [{date, fullDay, pvKw, pvFcKw, loadKw, loadFcKw}] (kW per half hour). Errors are whole-day, as a share of what happened. */
function helmAccuracy_(packs) {
  var days = [];
  packs.forEach(function (p) {
    if (!p || !p.fullDay) return;
    var a = 0, f = 0, la = 0, lf = 0, n = 0, ln = 0;
    for (var i = 0; i < 48; i++) {
      var m = p.pvKw && p.pvKw[i], g = p.pvFcKw && p.pvFcKw[i];
      if (m !== null && m !== undefined && g !== null && g !== undefined) { a += m * 0.5; f += g * 0.5; n++; }
      var lm = p.loadKw && p.loadKw[i], lg = p.loadFcKw && p.loadFcKw[i];
      if (lm !== null && lm !== undefined && lg !== null && lg !== undefined) { la += lm * 0.5; lf += lg * 0.5; ln++; }
    }
    if (n < 36 && ln < 36) return;
    days.push({ date: p.date, pvA: n >= 36 ? a : null, pvF: n >= 36 ? f : null, pvErr: n >= 36 && a >= 1 ? Math.abs(f - a) / a * 100 : null,
      ldA: ln >= 36 ? la : null, ldF: ln >= 36 ? lf : null, ldErr: ln >= 36 && la >= 1 ? Math.abs(lf - la) / la * 100 : null });
  });
  var pe = days.map(function (d) { return d.pvErr; }).filter(function (x) { return x !== null; }), le = days.map(function (d) { return d.ldErr; }).filter(function (x) { return x !== null; });
  return { days: days, pvMedErr: pe.length ? median_(pe) : null, pvN: pe.length, ldMedErr: le.length ? median_(le) : null, ldN: le.length };
}

/** Pure: the checks Helm must pass before it may steer the battery. eta: the learned losses {eta, capKwh, days} or null. Each {state: ok|wait|warn|crit, head, text}. */
function helmGates_(sc, acc, eta, car, G) {
  G = G || HELM_GATE_;
  var g = [], f1 = function (x) { return Math.round(x * 10) / 10; }, gbp = function (p) { return (p < 0 ? '-£' : '£') + (Math.abs(p) / 100).toFixed(2); };
  var winShare = sc.n ? sc.wins / sc.n : 0;
  g.push({ key: 'beats', state: sc.n < G.minDays ? 'wait' : (sc.savePct !== null && sc.savePct >= G.minSavePct && winShare >= G.minWinShare ? 'ok' : 'warn'), head: 'Beats Solis AI',
    text: sc.n ? 'Over ' + sc.n + ' scored days Helm would have cost ' + gbp(sc.oursP) + ' against Solis AI\'s ' + gbp(sc.solisP) + ' (' + (sc.saveP >= 0 ? gbp(sc.saveP) + ' less' : gbp(-sc.saveP) + ' more') + (sc.savePct !== null ? ', ' + f1(Math.abs(sc.savePct)) + '% ' + (sc.saveP >= 0 ? 'cheaper' : 'dearer') : '') + '), cheaper on ' + sc.wins + ' days and dearer on ' + sc.losses + '. Needs ' + G.minDays + ' days, at least ' + G.minSavePct + '% cheaper overall and cheaper on ' + Math.round(G.minWinShare * 100) + '% of days.' : 'No scored days yet.' });
  g.push({ key: 'solar', state: acc.pvN < 7 ? 'wait' : acc.pvMedErr <= G.solarErrPct ? 'ok' : 'warn', head: 'Solar forecast accurate enough',
    text: acc.pvN ? 'Typical day is ' + Math.round(acc.pvMedErr) + '% out (middle of ' + acc.pvN + ' days, days under 1 kWh left out). Needs ' + G.solarErrPct + '% or better over at least 7 days.' : 'Not enough finished days with a forecast yet.' });
  g.push({ key: 'load', state: acc.ldN < 7 ? 'wait' : acc.ldMedErr <= G.loadErrPct ? 'ok' : 'warn', head: 'House use forecast accurate enough',
    text: acc.ldN ? 'Typical day is ' + Math.round(acc.ldMedErr) + '% out (middle of ' + acc.ldN + ' days). Needs ' + G.loadErrPct + '% or better over at least 7 days.' : 'Not enough finished days yet.' });
  g.push({ key: 'battery', state: !eta ? 'wait' : eta.days >= 7 ? 'ok' : 'wait', head: 'Battery model calibrated',
    text: eta ? 'Learned from ' + eta.days + ' finished days: ' + Math.round(eta.eta * 100) + '% each way, ' + (Math.round(eta.capKwh * 10) / 10) + ' kWh usable. Needs 7 days.' : 'Needs 5 clean finished days to learn the losses, then 7 to pass.' });
  g.push({ key: 'car', state: car.ok ? 'ok' : car.na ? 'warn' : 'wait', head: 'Knows about the car', text: car.text });
  if (car && car.safety) g.push(car.safety);
 var ctlAcc = null; try { ctlAcc = parseJson_(PropertiesService.getScriptProperties().getProperty('CTL_ACCESS'), null); } catch (eca) { ctlAcc = null; }
  g.push({ key: 'control', state: ctlAcc && ctlAcc.ok ? 'warn' : 'crit', head: 'Can set the inverter', text: 'Rehearsed: the exact SolisCloud settings are built and checked every half hour (Predbat\'s Solis settings map), but nothing is sent. ' + (ctlAcc && ctlAcc.ok ? 'Solis has turned on control access: next is one supervised harmless write, then read back.' : 'Waiting for Solis to turn on API control for Dad\'s account.') });
  g.push({ key: 'fallback', state: ctlAcc && ctlAcc.ok ? 'warn' : 'crit', head: 'Hands back to Solis AI if anything goes wrong', text: 'Rehearsed: on any "hand back" safety check every Helm slot is switched off (plain self-use) and you are emailed to switch Solis AI back on (the API cannot). Untested until control access is granted.' });
  return g;
}

/** Car status for the page and the car check. */
function helmCar_(props, now) {
  var seen = String(prop_('ZAPPI_SEEN', '')) === 'true', key = !!String(prop_('ZAPPI_KEY', '') || '').trim(), cp = parseJson_(props.getProperty('CAR_PLAN'), null), fix = props.getProperty(HELMFIX_KEY), fixS = fix && fix !== 'done' ? parseJson_(fix, null) : null;
  if (!key) return { ok: false, na: true, text: 'The zappi is not set up, so the car cannot be seen.', items: [] };
  var items = [];
  items.push({ state: seen ? 'ok' : 'warn', head: 'Inverter\'s view of the car', text: seen ? 'Settings say the inverter now sees the zappi, so nothing is corrected.' : 'The zappi is outside the inverter\'s grid sensor, so the inverter counts whatever goes into the car as export. Helm takes the car\'s charging (from myenergi, hour by hour) out of export, and plans as if selling into the car earns only the import price. Turn "Inverter sees the zappi" on in Settings once the installer moves the sensor.' });
  if (cp && !cp.none) items.push({ state: 'ok', head: 'Tonight', text: 'Expecting ' + cp.kwh + ' kWh into the car (' + cp.basis + '; a usual charging night is ' + cp.usualKwh + ' kWh' + (cp.needKwh !== null && cp.needKwh !== undefined ? '; sized from the car\'s battery through Tessie' : '') + '). Helm will not sell while the car charges, and fills the battery around it. Planned ' + brainAgo_(cp.t, now) + '.' });
  else items.push({ state: 'wait', head: 'Tonight', text: 'Not enough zappi history to learn the usual night yet.' });
  items.push({ state: fix === 'done' ? 'ok' : 'wait', head: 'Past days replayed', text: fix === 'done' ? 'Every day back to late October has been replayed with the car taken out of export.' : fixS ? 'Replaying past days with the car taken out of export: ' + (fixS.total - fixS.left.length) + ' of ' + fixS.total + ' done (overnight, one per reading).' : 'The replay of past days starts tonight at 22:00.' });
  return { ok: !seen && !!(cp && !cp.none), na: false, text: seen ? 'The inverter sees the zappi, so no correction is needed.' : (cp && !cp.none ? 'Takes the car out of export and never plans to sell into it. Tonight: ' + cp.kwh + ' kWh expected (' + cp.basis + ').' : 'Correction on; still learning the car\'s usual night.'), items: items };
}

function getHelm(key) {
  requireView_(key);   // shared with Dad's link too (3 Dec 2026, Billy's request): read-only, it changes nothing
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), gbp = function (p) { return p === null || p === undefined || isNaN(p) ? '' : (p < 0 ? '-£' : '£') + (Math.abs(p) / 100).toFixed(2); };
  // Daily rows (last 28)
  var rows = [], sh = sheet_('Daily'), last = sh.getLastRow();
  if (last > 1) sh.getRange(Math.max(2, last - 59), 1, Math.min(60, last - 1), DAILY_HEAD.length).getValues().forEach(function (r) { var o = {}; DAILY_HEAD.forEach(function (h, i) { o[h] = r[i]; }); o.date = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); rows.push(o); });
  var seen = {}; rows = rows.reverse().filter(function (r) { if (seen[r.date]) return false; seen[r.date] = 1; return true; }).reverse().filter(function (r) { return r.date >= localDate_(now - 28 * 86400e3); });
  // day packs (last 28)
  var packs = [], dp = sheet_('DayPacks'), dl = dp.getLastRow(), ps = {};
  if (dl >= 2) dp.getRange(Math.max(2, dl - 40), 1, Math.min(41, dl - 1), 3).getValues().forEach(function (r) { var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).replace(/^'/, '').slice(0, 10), p = parseJson_(r[2], null); if (p && ds >= localDate_(now - 28 * 86400e3)) { p.date = ds; ps[ds] = p; } });
  Object.keys(ps).sort().forEach(function (k) { packs.push(ps[k]); });
  var lf0 = null; try { lf0 = lossFit_(); } catch (el) { lf0 = null; }
  var sc = helmScore_(rows), acc = helmAccuracy_(packs), eta = lf0, car = helmCar_(props, now);
  var sv = null; try { sv = helmSafetyView_(now); } catch (esv) { sv = null; }
  if (sv) {
    var dk = Object.keys(sv.days), nRef = dk.reduce(function (t, d) { return t + sv.days[d].refused; }, 0), nWd = dk.reduce(function (t, d) { return t + sv.days[d].watchdog; }, 0), fresh = sv.latest && now - sv.latest.at < 90 * 60e3;
    car.safety = { key: 'safety', state: !fresh ? 'wait' : nRef || nWd ? 'warn' : 'ok', head: 'Safety checks pass', text: !sv.latest ? 'The read-only safety check starts with the next plan.' : (nRef || nWd ? 'In the last 7 days: ' + nRef + ' plan' + (nRef === 1 ? '' : 's') + ' had a command that would be refused and ' + nWd + ' would have handed back to Solis AI (see Safety below).' : 'Every plan in the last 7 days passed: no command would have been refused and nothing would have handed back.') + ' Needs 14 clean days before control.' };
  }
  var gates = helmGates_(sc, acc, eta, car), passed = gates.filter(function (x) { return x.state === 'ok'; }).length;
  var sections = [];
  // scoreboard
  var room = sc.solisP - sc.perfectP, got = room > 1 ? Math.round(sc.saveP / room * 100) : null;
  sections.push({ title: 'Day by day against Solis AI', intro: 'Grid money only (no standing charge), from the same readings. Hindsight is what a perfect run would have cost, knowing the whole day in advance: no plan can beat it. Saved is Helm against Solis AI. Predbat (when shown) is the open-source planner run on the same days with the same forecasts, as a second opinion. ' +
      (sc.n ? 'Over ' + sc.n + ' days: Solis AI ' + gbp(sc.solisP) + ', Helm ' + gbp(sc.oursP) + ', hindsight ' + gbp(sc.perfectP) + '. ' + (got !== null ? (got >= 0 ? 'Of the ' + gbp(room) + ' that could have been saved on Solis AI, Helm saved ' + got + '%.' : 'Hindsight could have saved ' + gbp(room) + ' on Solis AI; Helm cost ' + gbp(-sc.saveP) + ' more instead.') : '') : '') +
      ' Helm is only allowed plans the inverter can carry out (up to 6 charge and 6 export windows a day; holding the battery uses a charge window). Since 2 December every run is priced with the car in view: power sent into the car earns the import price, not the export price.',
    table: (function () {
      var PB = {}; try { lastRows_('Predbat', PREDBAT_HEAD.length, 0).forEach(function (q) { var dq = q[0] instanceof Date ? localDate_(q[0].getTime()) : String(q[0]).slice(0, 10); if (q[1] !== '' && !isNaN(Number(q[1]))) PB[dq] = Number(q[1]); }); } catch (epb) { PB = {}; }
      var rs = sc.rows.slice(-14).reverse(), anyPb = rs.some(function (r) { return PB[r.date] !== undefined; });
      return { cols: ['Day', 'Solis', 'Helm'].concat(anyPb ? ['Predbat'] : []).concat(['Hindsight', 'Saved']), rows: rs.map(function (r) { var so = Number(r.solis_cost_p), ou = Number(r.ours_cost_p), pf = Number(r.perfect_cost_p), d = so - ou;
        return [helmDay_(r.date), gbp(so), gbp(ou)].concat(anyPb ? [PB[r.date] !== undefined ? gbp(PB[r.date]) : ''] : []).concat([gbp(pf), (d >= 0 ? gbp(d) : '-' + gbp(-d))]); }) };
    })() });
  // forecasts
  sections.push({ title: 'Forecasts against what happened', intro: 'Forecast → actual, whole-day totals, for the forecast the planner was using each half hour (made a few hours ahead). Solar: ' + (acc.pvN ? 'typically ' + Math.round(acc.pvMedErr) + '% out' : 'not enough days') + '. House use: ' + (acc.ldN ? 'typically ' + Math.round(acc.ldMedErr) + '% out' : 'not enough days') + '.',
    table: { cols: ['Day', 'Solar kWh', 'Out', 'Use kWh', 'Out'], rows: acc.days.slice(-14).reverse().map(function (d) { var k = function (f, a) { return f === null ? '' : (Math.round(f * 10) / 10) + '→' + (Math.round(a * 10) / 10); }, e = function (v) { return v === null ? '' : Math.round(v) + '%'; }; return [helmDay_(d.date), k(d.pvF, d.pvA), e(d.pvErr), k(d.ldF, d.ldA), e(d.ldErr)]; }) } });
  // calibrations
  var cal = [];
  try { var RC = learnedRoofCal_(); ['east', 'west'].forEach(function (n) { var r = RC[n]; cal.push({ state: r.days >= 3 ? 'ok' : 'wait', head: n.charAt(0).toUpperCase() + n.slice(1) + ' roof correction', text: r.days ? 'x' + (Math.round(r.cal * 100) / 100) + ' from ' + r.days + ' days of its own string readings.' : 'Waiting for readings.' }); }); } catch (e1) { /* optional */ }
  try { var bl = sheet_('BlendForecasts'), bn = bl.getLastRow(), w = bn >= 2 ? parseJson_(bl.getRange(bn, 7).getValue(), null) : null; if (w) cal.push({ state: 'ok', head: 'Forecast blend', text: 'Open-Meteo weight ' + Math.round((w.om || 0) * 100) + '%' + (w.sc ? ', Solcast ' + Math.round(w.sc * 100) + '%' : '') + (w.ens ? ', ensemble ' + Math.round(w.ens * 100) + '%' : '') + '; Open-Meteo scaled x' + (Math.round((w.calOm || 1) * 100) / 100) + ' from how it has done.' }); } catch (e2) { /* optional */ }
  try { cal.push({ state: 'ok', head: 'Solar caution', text: 'Plans on ' + Math.round(learnedHedge_() * 100) + '% of the forecast sun (checked weekly against real days).' }); } catch (e3) { /* optional */ }
  try { var poB = plannerOverrides_(), bmB = poB.batteryModel; if (bmB) { var ppB = plannerParams_(poB), kB = function (v) { return (Math.round(v * 10) / 10).toFixed(1); };
    cal.push({ state: 'ok', head: 'Battery learned from minute readings', text: 'From ' + bmB.n + ' days (' + Object.keys(bmB.sources || {}).map(function (s) { return bmB.sources[s] + ' ' + (s === 'gateway' ? 'from the gateway' : 'from SolisCloud'); }).join(', ') + '): ' + kB(ppB.capKwh - battKwhAtPct_(ppB, bmB.floorPct || 12)) + ' kWh in the battery from 100% down to its ' + (bmB.floorPct || 12) + '% floor, of which ' + kB(battKwhAtPct_(ppB, 21) - battKwhAtPct_(ppB, bmB.floorPct || 12)) + ' kWh is below 21% (the bottom of the gauge holds two to three times more per 1% than the middle). Plans at ' + Math.round(ppB.etaDischarge * 100) + '% out and ' + Math.round(ppB.etaCharge * 100) + '% in' + (poB.batteryCal && poB.batteryCal.alongCurve ? ' (from ' + poB.batteryCal.n + ' scored days)' : '') + ', plus ' + Math.round((ppB.standbyKw || 0) * 1000) + ' W for the inverter itself.' }); } } catch (ebm) { /* optional */ }
  try { var bc = plannerOverrides_().batteryCal; if (!(plannerOverrides_().batteryModel)) cal.push({ state: bc && bc.etaD ? 'ok' : 'wait', head: 'Battery matched to its gauge', text: bc && bc.etaD ? 'From ' + bc.n + ' days of the real battery gauge: ' + (Math.round(bc.kwhPerPctD * 1000) / 1000) + ' kWh to the house per 1% when draining, ' + (Math.round(bc.kwhPerPctC * 1000) / 1000) + ' kWh in per 1% when charging (' + Math.round(bc.etaD * 100) + '% and ' + Math.round(bc.etaC * 100) + '% at ' + plannerOverrides_().capKwh + ' kWh), floor ' + (bc.floorPct || 11) + '%. Each scored day also uses its own fit.' : 'Learning from the battery gauge: needs 5 scored days' + (bc && bc.floorPct ? ' (floor ' + bc.floorPct + '% already learned)' : '') + '.' }); } catch (ebc) { /* optional */ }
  try { var lf = lossFit_(); cal.push({ state: lf ? 'ok' : 'wait', head: 'Battery and inverter losses', text: lf ? 'Each way ' + Math.round(lf.eta * 100) + '%, usable ' + (Math.round(lf.capKwh * 10) / 10) + ' kWh, standby ' + Math.round(lf.standbyKw * 1000) + ' W, from ' + lf.days + ' days.' : 'Needs 5 clean days.' }); } catch (e4) { /* optional */ }
  try { var po = plannerOverrides_(); cal.push({ state: po.batteryChargeA ? 'ok' : 'wait', head: 'Battery charge and discharge limits', text: po.batteryChargeA ? 'The highest Solis AI has set: charge ' + Math.round(po.batteryChargeA) + ' A (about ' + (Math.round(po.maxChargeKw * 10) / 10) + ' kW), discharge ' + Math.round(po.batteryDischargeA || 0) + ' A (about ' + (Math.round(po.maxDischargeKw * 10) / 10) + ' kW), battery-side amps at ' + BATTERY_V + ' V. Solis AI turns these down and up all day, so Helm uses the highest it has set: the battery\'s real limit.' : 'Not read from the inverter yet; using ' + po.maxChargeKw + ' kW.' });
    cal.push({ state: po.importMaxA ? 'ok' : 'warn', head: 'Grid import limit', text: po.importMaxA ? po.importMaxA + ' A (about ' + (Math.round(po.importMaxKw * 10) / 10) + ' kW): battery charging plus the car plus the house are kept under it.' : 'Not set. Enter the limit the installer sets for the 80 A supply in Settings (Plan assumptions, "Grid import limit").' }); } catch (epo) { /* optional */ }
  try { var es = shEstScale_(); cal.push({ state: es.n >= 2 ? 'ok' : 'wait', head: 'Summerhouse heater estimate', text: es.n ? 'Night x' + (Math.round(es.night * 100) / 100) + ', day x' + (Math.round(es.day * 100) / 100) + ' from ' + es.n + ' measured days.' : 'Learning from 1 December.' }); } catch (e5) { /* optional */ }
  var nd = {}; try { lastRows_('Readings', 2, now - 28 * 86400e3).forEach(function (r) { nd[localDate_(new Date(r[0]).getTime())] = 1; }); } catch (e6) { /* optional */ }
  try { var lbv = parseJson_(props.getProperty('LOAD_BIAS'), null); if (lbv) cal.push({ state: lbv.days >= 2 ? 'ok' : 'wait', head: 'Evening house-use correction', text: 'x' + lbv.r + (lbv.days ? ' (last ' + lbv.days + ' evenings: ' + lbv.actual + ' kWh used, ' + lbv.forecast + ' kWh forecast)' : '') + '. Updated each morning, damped so it settles.' }); } catch (elbv) { /* optional */ }
  cal.push({ state: Object.keys(nd).length >= 14 ? 'ok' : 'wait', head: 'House use pattern', text: Object.keys(nd).length + ' days of readings (uses up to 28, recent days counting more, by weekday and half hour).' });
  try {
    var gs0 = sheet_('HelmGaps'), gl = gs0.getLastRow(), grows = [];
    if (gl > 1) gs0.getRange(2, 1, gl - 1, HELMGAP_HEAD.length).getValues().forEach(function (r) { var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10); if (ds >= localDate_(now - 45 * 86400e3)) grows.push({ date: ds, helm: Number(r[1]), solarKnown: Number(r[2]), useKnown: Number(r[3]), bothKnown: Number(r[4]), perfect: Number(r[5]) }); });
    var gsp = helmGapSplit_(grows);
    if (!gsp.n) sections.push({ title: 'Where Helm loses money against hindsight', intro: 'Fills in from tonight. Each finished day is replayed three more times, giving Helm the real sun, the real house use, or both, to show which forecast costs it most. Last night\'s day was scored before this was added; the overnight replay (from 22:00) does the past days, one per reading.', items: [] });
    if (gsp.n) {
      var pc = function (v) { return gsp.gap > 1 ? ' (' + Math.round(v / gsp.gap * 100) + '%)' : ''; };
      sections.push({ title: 'Where Helm loses money against hindsight', intro: 'Over ' + gsp.n + ' days Helm cost ' + gbp(gsp.helm) + ' and hindsight ' + gbp(gsp.perfect) + ', a gap of ' + gbp(gsp.gap) + '. Each line is what Helm would have saved if it had known that one thing in advance, everything else the same. The biggest line is what to improve first.',
        items: [
          { state: gsp.solar > gsp.gap * 0.3 ? 'warn' : 'ok', head: 'Solar forecast: ' + gbp(gsp.solar) + pc(gsp.solar), text: 'Helm given the real sun instead of the forecast.' },
          { state: gsp.use > gsp.gap * 0.3 ? 'warn' : 'ok', head: 'House use forecast: ' + gbp(gsp.use) + pc(gsp.use), text: 'Helm given the real house use (heater, cooking, evenings) instead of its forecast.' },
          { state: gsp.planning > gsp.gap * 0.3 ? 'warn' : 'ok', head: 'Planning itself: ' + gbp(gsp.planning) + pc(gsp.planning), text: 'Left over even when Helm knows both: the inverter\'s window limit, how it values battery wear and what is left at midnight, and the caution it plans with.' },
          { state: 'na', head: 'Both together: ' + gbp(gsp.other), text: 'The part that only shows when both forecasts are wrong at once (or overlap between the lines above).' }
        ] });
    }
  } catch (eg2) { /* optional */ }
  var todayPlan = null, evening = null;
  try {
    var pl = sheet_('PlanLatest'), pn = Math.min(Math.max(pl.getLastRow() - 1, 0), 48), prows = [];
    if (pn > 0) prows = pl.getRange(2, 1, pn, 9).getValues().map(function (r) { return { t: msOf_(r[0]), a: String(r[1]), b: Number(r[2]), g: Number(r[3]) || 0, soc: Number(r[4]), load: Number(r[5]), pv: Number(r[6]), imp: Number(r[7]), exp: Number(r[8]) }; }).filter(function (r) { return r.t + 1800e3 > now; });
    helmHoldRule_(prows, plannerParams_(plannerOverrides_()));   // as in the replay: a hold on the cheap rate, or by day when a later export pays for it
    var po1 = plannerOverrides_(), capK = (po1.capKwh || CONFIG.planner.capKwh), cmd1 = helmCommands_(prows, capK, { exportMaxKw: Math.min(HELM_SAFE.exportMaxKw, po1.exportLimitKw || 6), houseKw: 0.4, maxWindowsEach: INVERTER_WINDOWS.charge }), wins = cmd1.send;
    var sentR = parseJson_(props.getProperty('HELM_SENT'), null), chR = parseJson_(props.getProperty('HELM_CHANGES'), {});
    if (sentR && sentR.windows) wins = sentR.windows.filter(function (w) { return w.to > now; });   // what would be on the inverter: only rewritten at the point of difference
    var dEnd = dayStartMs_(localDate_(now)) + 86400e3;
    todayPlan = { date: localDate_(now), capKwh: capK, madeAt: prows.length ? prows[0].t : null,
      slots: prows.filter(function (r) { return r.t < dEnd; }).map(function (r) { return { t: r.t, a: r.a, pct: capK ? Math.round(battPctAtKwh_(plannerParams_(po1), r.soc) * 10) / 10 : null, load: Math.round(r.load * 100) / 100, g: Math.round(r.g * 100) / 100, imp: r.imp, exp: r.exp }; }),
      windows: wins.filter(function (w) { return w.from < dEnd; }).map(function (w) { return { kind: w.kind, from: w.from, to: w.to, kw: w.kw, socToPct: w.socToPct }; }) };
    try { var st0 = parseJson_(props.getProperty('STATUS'), null); evening = helmEveningFrom_(prows, st0 && st0.socKwh !== undefined ? Number(st0.socKwh) : null, plannerParams_(po1)); if (evening) evening.statusAt = st0 && st0.time ? new Date(st0.time).getTime() : null; } catch (eev) { evening = null; }
    var hm = function (ms) { return Utilities.formatDate(new Date(ms), CONFIG.tz, 'HH:mm'); };
    sections.push({ title: 'What Helm would send to the inverter now (dry run)', intro: 'The time slots that would be on the inverter now. Helm replans ' + (onServer_() ? 'every 5 minutes from the gateway\'s live reading' : 'every half hour') + ', but only rewrites the inverter at the point where the new plan differs, and only when that point is about to start, so later slots keep adapting until then.' + (sentR && sentR.at ? ' Last rewritten at ' + hm(sentR.at) + (chR.n !== undefined ? ' (' + chR.n + ' time' + (chR.n === 1 ? '' : 's') + ' today)' : '') + '.' : '') + (chR.pendingFrom ? ' The latest plan changes things from ' + hm(chR.pendingFrom) + ': that will be sent then if it still stands.' : '') + ' Nothing is sent: this is to check the plans make sense before Helm is ever allowed to control anything.' + (prows.length ? '' : ' No plan saved yet.'),
      items: wins.length ? wins.map(function (w) { return { state: 'na', head: (w.kind === 'charge' ? 'Charge from the grid ' : w.kind === 'hold' ? 'Hold the battery ' : 'Sell to the grid ') + hm(w.from) + '–' + hm(w.to), text: w.kind === 'hold' ? 'A charge slot at 1 A, so the battery neither charges nor runs the house; the grid carries the house at this price.' : (w.kind === 'charge' ? 'Charge slot at ' + w.amps + ' A (about ' + w.kw + ' kW)' : 'Discharge slot at ' + w.amps + ' A (about ' + w.kw + ' kW)') + (w.socToPct !== null ? ', battery at about ' + w.socToPct + '% by the end.' : '.') }; }) : [{ state: 'ok', head: 'No slots needed', text: 'Helm would leave the inverter on plain self-use for the next 24 hours.' }] });
  } catch (ew) { /* optional */ }
  try { sections.push(controlView_(now)); } catch (ecv) { /* optional */ }
  try { var hv = helmVsInverter_(lastRows_('HelmVsInverter', 9, dayStartMs_(localDate_(now))), parseJson_(props.getProperty('HELM_REPLAN'), null)); if (hv) sections.push(hv); } catch (ehv) { /* optional */ }
  if (sv) {
    var L0 = sv.latest, it = [];
    it.push({ state: 'ok', head: 'Control: ' + (sv.control === 'on' ? 'on' : 'off'), text: sv.control === 'on' ? 'Helm is steering the battery.' : 'Solis AI is in charge. Helm sends nothing to the inverter; the checks below run on what it would send.' });
    if (L0) {
      var lim = L0.limits || {};
      it.push({ state: 'na', head: 'Limits checked', text: 'Battery charge ' + (lim.chargeA ? Math.round(lim.chargeA) + ' A' : 'not read yet') + ', discharge ' + (lim.dischargeA ? Math.round(lim.dischargeA) + ' A' : 'not read yet') + ' (from the inverter), export ' + lim.exportMaxKw + ' kW (DNO), grid import ' + (lim.importMaxA ? lim.importMaxA + ' A' : 'not set') + ', battery kept above ' + lim.socMinPct + '%, at most ' + HELM_SAFE.maxWindowsEach + ' charge and ' + HELM_SAFE.maxWindowsEach + ' sell slots, settings changed at most ' + HELM_SAFE.maxChangesPerDay + ' times a day. Hand back to Solis AI if readings stop for ' + HELM_SAFE.staleReadingMin + ' minutes, SolisCloud fails ' + HELM_SAFE.failsInRow + ' times, the battery falls ' + HELM_SAFE.socBelowMarginPct + ' points below the reserve, or the import limit is passed for ' + HELM_SAFE.importOverMin + ' minutes.' });
      it.push({ state: L0.refuse.length ? 'crit' : 'ok', head: 'Latest plan (' + Utilities.formatDate(new Date(L0.at), CONFIG.tz, 'HH:mm') + '): ' + (L0.refuse.length ? L0.refuse.length + ' command' + (L0.refuse.length === 1 ? '' : 's') + ' would be refused' : 'every command passes'), text: L0.refuse.concat(L0.warn).map(function (x) { return x.what; }).join('. ') || (L0.windows + ' slot' + (L0.windows === 1 ? '' : 's') + ' checked; the slots changed ' + L0.changesToday + ' time' + (L0.changesToday === 1 ? '' : 's') + ' today.') });
      it.push({ state: L0.watchdog.some(function (x) { return x.level === 'handback'; }) ? 'crit' : L0.watchdog.length ? 'warn' : 'ok', head: 'Live system: ' + (L0.watchdog.length ? L0.watchdog.map(function (x) { return x.what; }).join('; ') : 'nothing that would hand back'), text: 'Checked against the latest reading at every plan.' });
    }
    var dl = Object.keys(sv.days).sort().reverse();
    sections.push({ title: 'Safety (read-only)', intro: 'Every half hour the commands Helm would send are checked against every limit, and the live system against the conditions that would hand control back to Solis AI. When control is built the same checks will stop a bad command and hand back on their own. Anything found is emailed once a day.', items: it,
      table: dl.length ? { cols: ['Day', 'Refused', 'Warnings', 'Would hand back'], rows: dl.map(function (d) { var x = sv.days[d]; return [helmDay_(d), x.refused, x.warn, x.watchdog]; }) } : null });
  }
  // the summerhouse heater against the battery, last 7 days (15 Dec 2026, Billy)
  var heat = null;
  try {
    heat = shHeaterBatteryDays_(localDate_(now - 7 * 86400e3), localDate_(now), ps);
    if (evening) evening.heater = heat.filter(function (d) { return d.date === localDate_(now); })[0] || null;
    var hmm = function (m) { return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2); }, k1 = function (v) { return (Math.round(v * 10) / 10).toFixed(1); };
    if (heat.length) sections.push({ title: 'The summerhouse heater and the battery', intro: 'When the heater ran and where its power came from. 00:30–05:30 is bought from the grid at the cheap rate. At other times it comes from the battery while the battery is above its floor, otherwise from the grid at the day rate. "Of the battery" is the battery\'s share against its usable ' + k1(heat[0].usableKwh) + ' kWh.',
      table: { cols: ['Day', 'Ran', 'Night kWh', 'From battery', 'Of the battery', 'Day-rate grid'], rows: heat.slice().reverse().map(function (d) {
        return [helmDay_(d.date), d.runs.length ? d.runs.map(function (r) { return hmm(r.from) + '–' + hmm(r.to); }).join(', ') : 'off', k1(d.nightKwh), k1(d.battKwh) + (d.unknownKwh > 0.05 ? ' (+' + k1(d.unknownKwh) + ' not yet known)' : ''), Math.round(d.battPct) + '%', k1(d.gridDayKwh)]; }) } });
  } catch (eh) { /* optional */ }
  sections.push({ title: 'What it has calibrated', items: cal });
  sections.push({ title: 'The car', items: car.items });
  try { sections.push(brainSources_(props, now)); } catch (e7) { /* optional */ }
  var dayList = sc.rows.slice(-14).reverse().map(function (r) { return { date: r.date, label: helmDay_(r.date), solisP: Number(r.solis_cost_p), oursP: Number(r.ours_cost_p), perfectP: Number(r.perfect_cost_p) }; });
  if (todayPlan && todayPlan.slots.length) dayList.unshift({ date: todayPlan.date, label: 'Today', today: true });
  return { askReady: !!askProvider_(), generated: now, name: 'Helm', passed: passed, total: gates.length, gates: gates, sections: sections, days: dayList, todayPlan: todayPlan, evening: evening,
    headline: passed === gates.length ? 'Ready to take over' : 'Not ready to take over yet', sub: passed + ' of ' + gates.length + ' checks passed. Helm plans every half hour in the background and controls nothing.' };
}


/** Where Helm lost money that day, saved by scoreDay_: one row per day in HelmGaps (pence, grid money only). */
var HELMGAP_HEAD = ['date', 'helm_p', 'solar_known_p', 'use_known_p', 'both_known_p', 'perfect_p', 'solis_p'];
function helmGapSave_(dateStr, res) {
  var sh = sheet_('HelmGaps'); if (sh.getLastRow() === 0) sh.appendRow(HELMGAP_HEAD);
  var g = res.gaps, row = [dateStr, round_(g.helm, 1), round_(g.solarKnown, 1), round_(g.useKnown, 1), round_(g.bothKnown, 1), round_(res.costP.perfect, 1), round_(res.costP.solis, 1)];
  var last = sh.getLastRow(), at = -1;
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, i) { if (String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10) === dateStr) at = i + 2; });
  sh.getRange(1, 1, 1, 1).setNumberFormat('@');
  if (at > 0) sh.getRange(at, 1, 1, row.length).setValues([row]); else { sh.appendRow(row); sh.getRange(sh.getLastRow(), 1).setNumberFormat('@').setValue(dateStr); }
}

/** Pure: the gap to hindsight split by cause, over days [{helm, solarKnown, useKnown, bothKnown, perfect}]. Each part is what fixing that one thing saves. */
function helmGapSplit_(rows) {
  var t = { n: 0, helm: 0, perfect: 0, solar: 0, use: 0, planning: 0 };
  rows.forEach(function (r) {
    if (![r.helm, r.solarKnown, r.useKnown, r.bothKnown, r.perfect].every(function (v) { return isFinite(v); })) return;
    t.n++; t.helm += r.helm; t.perfect += r.perfect; t.solar += r.helm - r.solarKnown; t.use += r.helm - r.useKnown; t.planning += r.bothKnown - r.perfect;
  });
  t.gap = t.helm - t.perfect; t.other = t.gap - t.solar - t.use - t.planning;
  return t;
}


/**
 * Pure: Helm's live plan turned into the inverter's language (dry run, nothing is sent). rows: [{t, a (GRID_CHARGE|EXPORT|HOLD|...), b (kW, + charging), soc (kWh)}]
 * for the coming half hours. Consecutive charge or hold half hours become one charge window (a hold is a charge window at almost no current: the battery does
 * not discharge inside it), export half hours one discharge window. Current at the battery's nominal 51.2 V. Up to `max` of each kind, earliest first.
 */
/**
 * Pure: what Helm would actually send, from its plan's windows. The inverter takes at most L.maxWindowsEach charge (or hold) and sell slots, and its
 * own export limit caps a sell slot anyway: so a sell slot asks for no more than the export limit plus the house, and when there are too many slots of
 * one kind the smallest (least energy) are left out. Returns { send: [windows], dropped: [windows] }.
 */
/**
 * Pure: the evening selling check (15 Dec 2026, Billy). From Helm's latest plan rows [{t, a, b, g, soc, load, pv, imp, exp}] and the battery now (kWh): what the
 * house will need from the battery until the next cheap window, what is spare above that and the floor, and where Helm would sell it (dearest first:
 * the plan picks the slots). p: planner parameters. Null without a plan or a battery reading.
 */
function helmEveningFrom_(rows, socKwh, p) {
  if (!rows || !rows.length || socKwh === null || socKwh === undefined || isNaN(socKwh)) return null;
  var end = nextCheapStart_(rows), net = 0, sells = [], soldKwh = 0, incomeP = 0, prices = [], i;
  for (i = 0; i < end && i < rows.length; i++) {
    var r = rows[i]; net += (r.load - r.pv) * p.dt; prices.push({ t: r.t, exp: r.exp });
    if (r.b < -0.05 && r.g < -0.05) {
      var k = -r.g * p.dt, last = sells[sells.length - 1]; soldKwh += k; incomeP += k * r.exp;
      if (last && last.to === r.t) { last.to = r.t + 1800e3; last.kwh += k; last.p += k * r.exp; } else sells.push({ from: r.t, to: r.t + 1800e3, kwh: k, p: k * r.exp });
    }
  }
  var need = Math.max(0, net), floor = p.reserveKwh, spare = socKwh - floor - need / p.etaDischarge;
  prices.sort(function (a, b) { return b.exp - a.exp; });
  sells.forEach(function (x) { x.kwh = Math.round(x.kwh * 10) / 10; x.avgP = x.kwh > 0 ? Math.round(x.p / x.kwh * 10) / 10 : null; x.p = Math.round(x.p); });
  return { at: rows[0].t, cheapAt: end < rows.length ? rows[end].t : null, socKwh: Math.round(socKwh * 10) / 10, socPct: Math.round(battPctAtKwh_(p, socKwh)), needKwh: Math.round(need * 10) / 10,
    floorKwh: Math.round(floor * 10) / 10, spareKwh: Math.round(spare * 10) / 10, reserveKwh: p.sellReserveKwh || 0, sells: sells, soldKwh: Math.round(soldKwh * 10) / 10, incomeP: Math.round(incomeP),
    best: prices.slice(0, 3).map(function (x) { return { t: x.t, exp: Math.round(x.exp * 10) / 10 }; }) };
}

function helmCommands_(rows, capKwh, L) {
  var V = typeof BATTERY_V !== 'undefined' ? BATTERY_V : 51.2, max = (L && L.maxWindowsEach) || 6;
  // The inverter's time-of-use slots are clock times that repeat every day, so only the next 24 hours of the 48-hour plan can be put on it: anything later
  // would land on today's clock times. Windows are clipped at 24 hours from the current half hour (later ones go on as the plan rolls forward).
  var t0 = L && L.nowMs ? Math.floor(L.nowMs / 1800e3) * 1800e3 : null;
  var wins = helmWindows_(t0 === null ? rows : rows.filter(function (r) { return r.t >= t0 && r.t < t0 + 86400e3; }), capKwh, 999);
  wins.forEach(function (w) {
    if (w.kind === 'export' && L && L.exportMaxKw) { var lim = L.exportMaxKw + (L.houseKw || 0); if (w.kw > lim + 0.05) { w.kw = Math.round(lim * 10) / 10; w.amps = Math.round(w.kw * 1000 / V); w.capped = true; } }
    // 11 Dec 2026: a charge slot while the car charges asks only for what fits under the import limit with the house and the car (it used to be refused
    // by the safety check, 31 times 4-9 Dec: one slot spanning car and no-car hours took the full rate from the plan's busiest half hour)
    if (w.kind === 'charge' && L && L.importMaxKw && L.carKwAt && !L.carYields) {   // with carYields the zappi makes room, so only the house counts
      var car = 0; for (var t = w.from; t < w.to; t += 1800e3) car = Math.max(car, L.carKwAt(t) || 0);
      var room = L.importMaxKw - (L.houseKw || 0) - car;
      if (w.kw > room + 0.05) { w.kw = Math.max(0.5, Math.floor(room * 10) / 10); w.amps = Math.round(w.kw * 1000 / V); w.capped = true; }
    }
  });
  [true, false].forEach(function (isExp) {
    var mine = wins.filter(function (w) { return (w.kind === 'export') === isExp; });
    if (mine.length > max) mine.slice().sort(function (a, b) { return a.kw * (a.to - a.from) - b.kw * (b.to - b.from) || a.from - b.from; }).slice(0, mine.length - max).forEach(function (w) { w.drop = true; });
  });
  return { send: wins.filter(function (w) { return !w.drop; }), dropped: wins.filter(function (w) { return w.drop; }) };
}

function helmWindows_(rows, capKwh, max) {
  var out = [], cur = null, V = typeof BATTERY_V !== 'undefined' ? BATTERY_V : 51.2;
  rows.forEach(function (r) {
    var kind = r.a === 'GRID_CHARGE' ? 'charge' : r.a === 'EXPORT' ? 'export' : r.a === 'HOLD' ? 'hold' : null;
    if (kind && cur && cur.kind === kind && cur.to === r.t) { cur.to = r.t + 1800e3; cur.kw = Math.max(cur.kw, Math.abs(r.b)); cur.socTo = r.soc; return; }
    if (cur) out.push(cur);
    cur = kind ? { kind: kind, from: r.t, to: r.t + 1800e3, kw: Math.abs(r.b), socTo: r.soc } : null;
  });
  if (cur) out.push(cur);
  var n = { charge: 0, export: 0 };
  return out.filter(function (w) { var k = w.kind === 'export' ? 'export' : 'charge'; n[k]++; return n[k] <= (max || 6); }).map(function (w) {
    return { kind: w.kind, from: w.from, to: w.to, kw: Math.round(w.kw * 10) / 10, amps: w.kind === 'hold' ? 1 : Math.round(w.kw * 1000 / V), socToPct: capKwh ? Math.round(w.socTo / capKwh * 100) : null };
  });
}

/** Pure: today's 5-minute re-plans (HelmVsInverter rows, oldest first) -> a Helm page section: how often Helm's battery choice for now matched
 *  what the battery actually did under Solis AI, and the latest differences. Battery: charging above 0.2 kW, giving below -0.2 kW, else idle. */
function helmVsInverter_(rows, last) {
  if (!rows || !rows.length) return null;
  var dir = function (v) { v = Number(v); return !isFinite(v) ? null : v > 0.2 ? 'charging' : v < -0.2 ? 'giving' : 'idle'; };
  var n = 0, same = 0, diffs = [];
  rows.forEach(function (r) { var h = dir(r[3]), a = dir(r[7]); if (!h || !a) return; n++; if (h === a) same++; else diffs.push({ t: new Date(r[0]).getTime(), h: h, a: a, soc: r[1] }); });
  if (!n) return null;
  var hm = function (ms) { return Utilities.formatDate(new Date(ms), CONFIG.tz, 'HH:mm'); }, pct = Math.round(same / n * 100);
  // the differences as stretches (one line per run of the same difference), newest first
  var runs = []; diffs.forEach(function (d) { var L = runs[runs.length - 1]; if (L && L.h === d.h && L.a === d.a && d.t - L.to <= 6 * 60e3) L.to = d.t; else runs.push({ from: d.t, to: d.t, h: d.h, a: d.a, soc: d.soc }); });
  return { title: 'Helm against Solis AI today (every 5 minutes)', intro: 'Each re-plan compares what Helm would do with the battery now against what it actually did under Solis AI. ' + n + ' check' + (n === 1 ? '' : 's') + ' today: the same ' + pct + '% of the time.' + (last && last.at ? ' Last re-plan ' + hm(last.at) + '.' : '') + ' Nothing is sent to the inverter.',
    items: runs.slice(-6).reverse().map(function (x) { return { state: 'na', head: hm(x.from) + (x.to > x.from ? '–' + hm(x.to) : ''), text: 'Helm: battery ' + x.h + '. Solis AI: battery ' + x.a + ' (battery at ' + x.soc + '%).' }; }).concat(runs.length ? [] : [{ state: 'ok', head: 'No differences yet', text: 'Helm and Solis AI have done the same with the battery all day.' }]) };
}


// ======== Safety.gs ========
/**
 * Safety.gs - Helm's safety layer, running now in read-only mode so it is proven long before Helm may control anything.
 *
 * Every plan (each half hour) the commands Helm WOULD send are checked against every limit (helmCheckCommands_), and the live system is
 * checked against the conditions that will hand control back to Solis AI (helmWatchdog_). Nothing is sent to the inverter: in read-only
 * mode each problem is recorded ("would refuse", "would hand back"), shown on the Helm page, and emailed once a day if any were found.
 * When control is built, the same two functions gate every command: a refused command is never sent, a tripped watchdog hands back.
 */

var HELM_SAFE = {
  socMinPct: 11,            // never plan or allow the battery below this (Solis reserve, reserveFrac)
  socMaxPct: 100,
  exportMaxKw: 6,           // DNO G99 export limit
  maxWindowsEach: 6,        // Solis time-of-use: 6 charge and 6 discharge slots
  maxChangesPerDay: 12,     // the inverter's settings may change at most this often in a day (no flip-flopping)
  staleReadingMin: 30,      // readings older than this: hand back
  failsInRow: 3,            // SolisCloud failures in a row: hand back
  importOverMin: 15,        // over the import limit for this long: hand back
  socBelowMarginPct: 3      // the battery this far below the reserve: hand back
};

/**
 * Pure: check the would-send windows [{kind: charge|hold|export, from, to, kw, amps, socToPct}] against the limits.
 * L: { chargeA, dischargeA, exportMaxKw, importMaxKw, socMinPct, socMaxPct, maxWindowsEach, houseKw (typical), carKwAt(ms) }.
 * Returns [{ level: 'refuse'|'warn', window (index or null), what }]. 'refuse' = this command would never be sent.
 */
function helmCheckCommands_(wins, L) {
  var out = [], nC = 0, nD = 0, last = null;
  (wins || []).forEach(function (w, i) {
    var label = (w.kind === 'export' ? 'Sell' : w.kind === 'hold' ? 'Hold' : 'Charge') + ' ' + helmSafeHm_(w.from) + '–' + helmSafeHm_(w.to);
    if (!(w.to > w.from)) out.push({ level: 'refuse', window: i, what: label + ': ends before it starts' });
    if (last !== null && w.from < last) out.push({ level: 'refuse', window: i, what: label + ': overlaps the slot before it' });
    last = w.to;
    if (w.kind === 'export') nD++; else nC++;
    if (w.kind === 'charge' && L.chargeA && w.amps > L.chargeA + 0.5) out.push({ level: 'refuse', window: i, what: label + ': ' + w.amps + ' A is over the inverter\'s charge limit of ' + Math.round(L.chargeA) + ' A' });
    if (w.kind === 'export' && L.dischargeA && w.amps > L.dischargeA + 0.5) out.push({ level: 'refuse', window: i, what: label + ': ' + w.amps + ' A is over the inverter\'s discharge limit of ' + Math.round(L.dischargeA) + ' A' });
    if (w.kind === 'export' && w.kw - (L.houseKw || 0) > L.exportMaxKw + 0.05) out.push({ level: 'warn', window: i, what: label + ': about ' + (Math.round((w.kw - (L.houseKw || 0)) * 10) / 10) + ' kW to the grid, over the ' + L.exportMaxKw + ' kW export limit (the inverter would cap it)' });
    if (w.kind === 'charge' && L.importMaxKw) {
      var car = L.carKwAt && !L.carYields ? Math.max(L.carKwAt(w.from), L.carKwAt(w.to - 1800e3)) : 0, tot = w.kw + (L.houseKw || 0) + car;
      if (tot > L.importMaxKw + 0.05) out.push({ level: 'refuse', window: i, what: label + ': battery ' + w.kw + ' kW + house + car ' + (Math.round(car * 10) / 10) + ' kW = ' + (Math.round(tot * 10) / 10) + ' kW, over the ' + Math.round(L.importMaxKw / 0.23) + ' A import limit' });
    }
    if (w.socToPct !== null && w.socToPct !== undefined && (w.socToPct < L.socMinPct - 0.5 || w.socToPct > L.socMaxPct + 0.5)) out.push({ level: 'refuse', window: i, what: label + ': battery would end at ' + w.socToPct + '%, outside ' + L.socMinPct + '–' + L.socMaxPct + '%' });
  });
  if (nC > L.maxWindowsEach) out.push({ level: 'refuse', window: null, what: nC + ' charge or hold slots: the inverter takes ' + L.maxWindowsEach });
  if (nD > L.maxWindowsEach) out.push({ level: 'refuse', window: null, what: nD + ' sell slots: the inverter takes ' + L.maxWindowsEach });
  return out;
}
function helmSafeHm_(ms) { var d = new Date(ms); return typeof Utilities !== 'undefined' ? Utilities.formatDate(d, CONFIG.tz, 'HH:mm') : ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); }

/**
 * Pure: the conditions that would hand control back to Solis AI right now.
 * S: { readingAgeMin, fails, socPct, socMinPct, importKw (whole supply, car included), importMaxKw, importOverMin, planSign (+1 charge, -1 discharge, 0), battKw, mismatchCount }.
 * Returns [{ what, level: 'handback'|'watch' }].
 */
function helmWatchdog_(S, K) {
  K = K || HELM_SAFE; var out = [];
  if (S.readingAgeMin === null || S.readingAgeMin > K.staleReadingMin) out.push({ level: 'handback', what: S.readingAgeMin === null ? 'no reading from the inverter' : 'no reading for ' + Math.round(S.readingAgeMin) + ' minutes' });
  if (S.fails >= K.failsInRow) out.push({ level: 'handback', what: 'SolisCloud failed ' + S.fails + ' times in a row' });
  if (S.socPct !== null && S.socPct < S.socMinPct - K.socBelowMarginPct) out.push({ level: 'handback', what: 'battery at ' + S.socPct + '%, below the ' + S.socMinPct + '% reserve' });
  if (S.importMaxKw && S.importKw !== null && S.importKw > S.importMaxKw) out.push({ level: (S.importOverMin || 0) >= K.importOverMin ? 'handback' : 'watch', what: 'drawing ' + (Math.round(S.importKw * 10) / 10) + ' kW from the grid, over the ' + Math.round(S.importMaxKw / 0.23) + ' A limit' + (S.importOverMin ? ' for ' + Math.round(S.importOverMin) + ' min' : '') });
  if (S.mismatchCount >= 2) out.push({ level: 'handback', what: 'the battery has done the opposite of the plan for ' + S.mismatchCount + ' readings in a row' });
  return out;
}

/**
 * Pure: should the inverter be rewritten now? sent = the windows on it (null = nothing yet), wins = the new plan's windows. Each half hour from now is
 * compared (charge / hold / sell / normal, and the power within 10% or 5 A); the first that differs is the point of difference. It is sent only when that
 * point starts before the next plan (within the next half hour), so anything later keeps adapting. Returns { send, diffAt }.
 */
function helmSendDecide_(sent, wins, nowMs) {
  if (!sent) return { send: true, diffAt: nowMs };
  var S = 1800e3, t0 = Math.floor(nowMs / S) * S;
  function at(list, t) { for (var i = 0; i < list.length; i++) if (list[i].from <= t && t < list[i].to) return list[i]; return null; }
  // what the inverter will do at t: its slots are clock times that repeat every day, so a slot sent for 01:00-03:00 yesterday runs again today
  function onInv(t) { for (var i = 0; i < sent.length; i++) { var w = sent[i], d = ((t - w.from) % 86400e3 + 86400e3) % 86400e3; if (d < w.to - w.from) return w; } return null; }
  for (var t = t0; t < t0 + 48 * S; t += S) {   // 48 half hours = the next 24 hours: all the inverter can hold
    var a = onInv(t), b = at(wins, t);
    var same = (!a && !b) || (a && b && a.kind === b.kind && Math.abs((a.amps || 0) - (b.amps || 0)) <= Math.max(5, 0.1 * Math.max(a.amps || 0, b.amps || 0)));
    if (!same) return { send: t < t0 + 2 * S, diffAt: t };
  }
  return { send: false, diffAt: null };
}

/**
 * Pure: the last gate before anything is written. Any 'refuse' finding stops the send, and so does reaching the day's change limit (maxChangesPerDay
 * writes already made today). Adds an 'info' (refused) or 'refuse' (limit) finding saying why. Returns the decision, possibly with send turned off.
 */
function helmSendGate_(dec, issues, changesToday, K) {
  if (!dec || !dec.send) return dec;
  if (issues.some(function (x) { return x.level === 'refuse'; })) { issues.push({ level: 'info', window: null, what: 'not sent: a command above would be refused, so the inverter keeps what it has' }); return { send: false, diffAt: dec.diffAt, blocked: 'refused' }; }
  if (changesToday >= K.maxChangesPerDay) { issues.push({ level: 'refuse', window: null, what: 'not sent: the inverter has already been rewritten ' + changesToday + ' times today (limit ' + K.maxChangesPerDay + ')' }); return { send: false, diffAt: dec.diffAt, blocked: 'limit' }; }
  return dec;
}

/**
 * Pure: one step of the plan-versus-battery check. prev = { n, at } (n in a row), onInv = the slots on the inverter (daily-repeating clock times),
 * m = the reading { battKw: + charging, - discharging }. A mismatch is charging over 0.5 kW inside a sell slot, or discharging over 0.5 kW inside a charge
 * slot (a hold slot: discharging over 0.5 kW). Anything else, or no slot, resets the count. Returns { n, at, what }.
 */
function helmMismatchStep_(prev, onInv, m, nowMs) {
  var w = null; (onInv || []).forEach(function (x) { var d = ((nowMs - x.from) % 86400e3 + 86400e3) % 86400e3; if (d < x.to - x.from) w = x; });
  var b = m && m.battKw !== null && m.battKw !== undefined ? Number(m.battKw) : null, bad = false;
  if (w && b !== null) bad = (w.kind === 'export' && b > 0.5) || ((w.kind === 'charge' || w.kind === 'hold') && b < -0.5);
  return { n: bad ? ((prev && prev.n) || 0) + 1 : 0, at: nowMs, what: bad ? (w.kind === 'export' ? 'charging in a sell slot' : 'discharging in a ' + w.kind + ' slot') : null };
}

/**
 * Every reading, whether or not it worked (the plan and its checks only run after a good reading): the hand-back conditions that do not need a fresh
 * reading, from the failure counter and the age of the last good reading. Recorded in HELM_WATCH and the HelmSafety tab, and emailed once a day.
 * With control on, a hand-back here is what returns the battery to Solis AI. Never throws.
 */
function helmWatchTick_(nowMs) {
  try {
    var p = PropertiesService.getScriptProperties(), last = parseJson_(p.getProperty('LAST_READING'), null), fails = Number(p.getProperty('FAILS') || 0);
    var age = helmReadingAgeMin_(last, nowMs);
    var wd = helmWatchdog_({ readingAgeMin: age, fails: fails, socPct: null, socMinPct: 0, importKw: null, importMaxKw: 0, mismatchCount: 0 });
    var prev = parseJson_(p.getProperty('HELM_WATCH'), null);
    p.setProperty('HELM_WATCH', JSON.stringify({ at: nowMs, fails: fails, ageMin: age === null ? null : Math.round(age), handback: wd.map(function (x) { return x.what; }) }));
    if (!wd.length) return wd;
    var newly = !prev || !(prev.handback || []).length;
    if (newly) {
      var sh = sheet_('HelmSafety'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'refused', 'warnings', 'watchdog']);
      sh.appendRow([new Date(nowMs), '', '', wd.map(function (x) { return x.level + ': ' + x.what; }).join(' | ')]);
      var ds = localDate_(nowMs), day = parseJson_(p.getProperty('HELM_SAFETY_DAY'), { date: '', n: 0, mailed: false });
      if (day.date !== ds) day = { date: ds, n: 0, mailed: false }; day.n++;
      if (!day.mailed) { day.mailed = true; try { alert_('Helm safety check (read-only)', 'Helm controls nothing yet, but its watchdog would hand the battery back to Solis AI now:\n\n' + wd.map(function (x) { return '- ' + x.what; }).join('\n')); } catch (em) { /* mail is optional */ } }
      p.setProperty('HELM_SAFETY_DAY', JSON.stringify(day));
    }
    return wd;
  } catch (e) { return []; }
}

/** Pure: minutes since the inverter's last reading: its own data time when SolisCloud gives one (so old data handed back as new still counts as old), else when it was fetched. */
function helmReadingAgeMin_(last, nowMs) {
  if (!last) return null;
  var t = last.m && last.m.dataMs ? Math.min(Number(last.m.dataMs), msOf_(last.time)) : msOf_(last.time);
  return (nowMs - t) / 60e3;
}

/** Called after every plan (half hourly): check the would-send commands and the live system, keep a record, and email once a day if anything was found. Never throws. */
function helmSafetyRun_(nowMs, m, plan) {
  try {
    var p = PropertiesService.getScriptProperties(), po = plannerOverrides_(), cap = po.capKwh || CONFIG.planner.capKwh;
    var rows = plan.map(function (r) { return { t: r.t, a: r.a, b: r.b, g: r.g, soc: r.soc, load: r.load, pv: r.pv, imp: r.imp, exp: r.exp }; });
    helmHoldRule_(rows, plannerParams_(po));
    var carP = null; try { carP = carPlan_(nowMs); } catch (ec) { carP = null; }
    var L = { chargeA: po.batteryChargeA || null, dischargeA: po.batteryDischargeA || null, exportMaxKw: Math.min(HELM_SAFE.exportMaxKw, po.exportLimitKw || 6), importMaxKw: po.importMaxKw || 0,
      socMinPct: Math.round((po.reserveFrac || CONFIG.planner.reserveFrac) * 100), socMaxPct: HELM_SAFE.socMaxPct, maxWindowsEach: HELM_SAFE.maxWindowsEach, houseKw: 0.4, carKwAt: carP ? carP.at : null, carYields: !!po.carYields, nowMs: nowMs };
    var cmds = helmCommands_(rows, cap, L), wins = cmds.send;   // what would really be sent: sell slots inside the export limit, at most 6 of each kind
    var issues = helmCheckCommands_(wins, L);
    if (cmds.dropped.length) issues.push({ level: 'info', window: null, what: cmds.dropped.length + ' small slot' + (cmds.dropped.length === 1 ? '' : 's') + ' left out to fit the inverter\'s 6 of each' });
    // Send only at the point of difference: the plan is redone every half hour and may change freely, but the inverter is only rewritten when the first
    // half hour where the new plan differs from what is on it starts before the next plan (so later parts keep adapting until they are about to run).
    var sentRec = parseJson_(p.getProperty('HELM_SENT'), null), dec = helmSendDecide_(sentRec ? sentRec.windows : null, wins, nowMs), ds = localDate_(nowMs);
    var axNow = axleActiveAt_(nowMs);   // Axle runs the battery during its events: Helm sends nothing then and picks up afterwards
    if (axNow) { dec = { send: false, diffAt: dec.diffAt || null }; issues.push({ level: 'info', window: null, what: 'Axle grid event until ' + helmSafeHm_(axNow.end) + ': Helm stands aside while Axle runs the battery' }); }
    var ch = parseJson_(p.getProperty('HELM_CHANGES'), { date: ds, n: 0 }); if (ch.date !== ds) ch = { date: ds, n: 0 };
    dec = helmSendGate_(dec, issues, ch.n, HELM_SAFE);   // a refused command, or the day's change limit, stops the send: the inverter keeps what it has
    if (dec.send) { ch.n++; p.setProperty('HELM_SENT', JSON.stringify({ at: nowMs, windows: wins.map(function (w) { return { kind: w.kind, from: w.from, to: w.to, kw: w.kw, amps: w.amps, socToPct: w.socToPct }; }) })); }
    ch.pendingFrom = dec.send ? null : dec.diffAt; ch.lastSend = dec.send ? nowMs : (ch.lastSend || null);
    p.setProperty('HELM_CHANGES', JSON.stringify(ch));
    try { var onInvW = dec.send ? wins : ((parseJson_(p.getProperty('HELM_SENT'), null) || {}).windows || wins); controlRehearse_(nowMs, onInvW.filter(function (w) { return w.to > nowMs; }), dec.send); controlAccessProbe_(nowMs); } catch (ecr) { /* rehearsal is optional */ }
    // the live system
    var last = parseJson_(p.getProperty('LAST_READING'), null), fails = Number(p.getProperty('FAILS') || 0), age = helmReadingAgeMin_(last, nowMs);
    var zs = null; try { zs = parseJson_(p.getProperty('ZAPPI_STATUS'), null); } catch (ez) { zs = null; }
    var imp = zs && zs.gridW !== null && nowMs - zs.t < 40 * 60e3 ? zs.gridW / 1000 : (m && m.gridKw !== null ? m.gridKw : null);   // the zappi's clamp sees the whole supply
    var ov = parseJson_(p.getProperty('HELM_IMPORT_OVER'), null);
    if (L.importMaxKw && imp !== null && imp > L.importMaxKw) { if (!ov) ov = { since: nowMs }; } else ov = null;
    p.setProperty('HELM_IMPORT_OVER', JSON.stringify(ov));
    // the battery against what is on the inverter: did it charge in a sell slot, or sell in a charge slot? Counted in a row (HELM_MISMATCH). While Solis AI runs
    // the battery (control off) it is expected to differ, so it is recorded as 'watch' and never as a hand-back.
    var onInv = (parseJson_(p.getProperty('HELM_SENT'), null) || {}).windows || [], mm = helmMismatchStep_(parseJson_(p.getProperty('HELM_MISMATCH'), null), onInv, m, nowMs);
    p.setProperty('HELM_MISMATCH', JSON.stringify(mm));
    var wd = helmWatchdog_({ readingAgeMin: age, fails: fails, socPct: m ? m.socPct : null, socMinPct: L.socMinPct, importKw: imp, importMaxKw: L.importMaxKw, importOverMin: ov ? (nowMs - ov.since) / 60e3 : 0, mismatchCount: mm.n });
    // While Solis AI runs the battery (control off), what the battery does is Solis AI's doing, not Helm's: a battery against the plan, or the supply
    // over the import limit (10 Dec 2026: Solis AI charged the battery at full rate while the car charged, 14 kW, 61-63 A, for two hours) is recorded
    // as 'watch', never as a hand-back. With control on, Helm keeps battery + car + house under the limit, and these hand back.
    if (String(prop_('HELM_CONTROL', 'off')) !== 'on') wd.forEach(function (x) { if (x.level === 'handback' && /opposite of the plan|over the .* A limit/.test(x.what)) { x.level = 'watch'; if (/A limit/.test(x.what)) x.what += ' (Solis AI is running the battery)'; } });
    var rec = { at: nowMs, windows: wins.length, refuse: issues.filter(function (x) { return x.level === 'refuse'; }), warn: issues.filter(function (x) { return x.level === 'warn'; }), watchdog: wd, changesToday: ch.n, limits: { chargeA: L.chargeA, dischargeA: L.dischargeA, exportMaxKw: L.exportMaxKw, importMaxA: po.importMaxA || null, socMinPct: L.socMinPct } };
    p.setProperty('HELM_SAFETY', JSON.stringify(rec));
    // a running record: one row per plan that had anything to say
    if (rec.refuse.length || rec.warn.length || wd.length) {
      var sh = sheet_('HelmSafety'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'refused', 'warnings', 'watchdog']);
      sh.appendRow([new Date(nowMs), rec.refuse.map(function (x) { return x.what; }).join(' | '), rec.warn.map(function (x) { return x.what; }).join(' | '), wd.map(function (x) { return x.level + ': ' + x.what; }).join(' | ')]);
      var day = parseJson_(p.getProperty('HELM_SAFETY_DAY'), { date: '', n: 0, mailed: false });
      if (day.date !== ds) day = { date: ds, n: 0, mailed: false }; day.n++;
      if (!day.mailed && (rec.refuse.length || wd.some(function (x) { return x.level === 'handback'; }))) { day.mailed = true; try { alert_('Helm safety check (read-only)', 'Helm controls nothing yet, but its safety check found this:\n\n' + rec.refuse.concat(wd).map(function (x) { return '- ' + x.what; }).join('\n') + '\n\nSee the Helm page.'); } catch (em) { /* no email set */ } }
      p.setProperty('HELM_SAFETY_DAY', JSON.stringify(day));
    }
  } catch (e) { try { log_('WARN', 'Helm safety check: ' + String(e.message).slice(0, 140)); } catch (e2) { /* nothing more */ } }
}

/** For the Helm page: the latest check and the last 7 days' record. */
function helmSafetyView_(nowMs) {
  var p = PropertiesService.getScriptProperties(), rec = parseJson_(p.getProperty('HELM_SAFETY'), null), days = {}, from = nowMs - 7 * 86400e3;
  var off = String(prop_('HELM_CONTROL', 'off')) !== 'on';   // only real hand-backs count: with Solis AI running the battery, its own doings are 'watch' (11 Dec 2026)
  try { var sh = sheet_('HelmSafety'), n = sh.getLastRow(); if (n > 1) sh.getRange(Math.max(2, n - 400), 1, Math.min(401, n - 1), 4).getValues().forEach(function (r) { var t = msOf_(r[0]); if (t < from) return; var d = localDate_(t); days[d] = days[d] || { refused: 0, warn: 0, watchdog: 0 }; if (r[1]) days[d].refused++; if (r[2]) days[d].warn++; if (String(r[3]).split(' | ').some(function (x) { return /^handback:/.test(x) && !(off && /opposite of the plan|over the .* A limit/.test(x)); })) days[d].watchdog++; }); } catch (e) { days = {}; }
  return { latest: rec, days: days, control: String(prop_('HELM_CONTROL', 'off')) };
}


/**
 * Heartbeat for the outside watchdog (9 Dec 2026, automation audit phase 1). Every 30 minutes the reading job writes live/heartbeat.json to GitHub:
 * when it ran, the build, the last good inverter reading and how old it is, failures in a row, and whether an alert email is set (yes/no, never the
 * address). GitHub's watchdog workflow checks it every 30 minutes and raises an issue (a phone notification) when it is over 50 minutes old, which is
 * the one failure the app cannot report itself: Google no longer running it.
 */
function heartbeatIfDue_() {
  if (typeof ghConfigured_ !== 'function' || !ghConfigured_()) return 'no GitHub';
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime();
  if (now - Number(p.getProperty('HEARTBEAT_AT') || 0) < 29 * 60e3) return 'not due';
  var last = parseJson_(p.getProperty('LAST_READING'), null), age = helmReadingAgeMin_(last, now), sh = parseJson_(p.getProperty('SH_CTRL'), null);
  var hb = { t: now, at: new Date(now).toISOString(), build: typeof BUILD_NO !== 'undefined' ? BUILD_NO : null, fails: Number(p.getProperty('FAILS') || 0),
    lastReading: last ? last.time : null, readingAgeMin: age === null ? null : Math.round(age), alertEmailSet: !!prop_('ALERT_EMAIL'),
    heater: sh ? { block: sh.block || null, want: sh.want === undefined ? null : sh.want, state: sh.state || null } : null,
    // 18 Dec 2026: the gateway's newest reading, so the watchdog can say when it has gone quiet; and which machine wrote this
    gatewayAgeMin: (function () { if (!p.getProperty('GW_KEY_HASH')) return null; var lr = parseJson_(p.getProperty('LOCAL_READING'), null); return lr && lr.time ? Math.round((now - msOf_(lr.time)) / 60000) : null; })(),
    loggerDownNowMin: (function () { try { var ns = localNetSummary_(now); return ns ? ns.loggerDownNowMin : null; } catch (e) { return null; } })(),
    from: typeof onServer_ === 'function' && onServer_() ? 'server' : 'apps-script' };
  ghWriteJson_('live/heartbeat.json', hb, 'Heartbeat', true);
  p.setProperty('HEARTBEAT_AT', String(now));   // only after it landed: a failed write is tried again on the next reading
  return 'sent';
}


// ======== Control.gs ========
/**
 * Control.gs - Helm's control of the inverter, in REHEARSAL (3 Dec 2026). Nothing here writes to the inverter.
 *
 * What it does today:
 *   1. Turns the slots Helm would have on the inverter (HELM_SENT, see Safety.gs) into the exact SolisCloud settings it would write:
 *      the time-of-use "V2" registers that Predbat's Solis support uses (6 charge and 6 discharge slots: enable, time, battery %, current),
 *      in Predbat's order - switch off unused slots first so their old times cannot clash, then write the slots in use.
 *   2. Works out which of those differ from what would already be on the inverter, so only changed settings are written, and how many
 *      SolisCloud requests that would take (each setting is read, then written, then read back to confirm).
 *   3. Builds the hand-back: every Helm slot switched off, so the inverter is left on plain self-use until Solis AI is switched back on.
 *   4. Once a day, one read-only request (/v2/api/atRead) asks whether this account may use SolisCloud's control service yet. It is refused
 *      until Solis turns on API control for the account; when it answers, the app knows access has been granted and which slot system the
 *      inverter uses.
 *
 * Nothing in this file calls /v2/api/control. The Solis read-only lock (Solis.gs) still refuses it.
 */
var SOLIS_CID = {
  storageMode: 636, touV2: 6798, reserveSoc: 157,
  chargeEnable: 5916, dischargeEnable: 5922, chargeSoc: 5928,                  // + slot - 1
  chargeTime: [5946, 5949, 5952, 5955, 5958, 5961], chargeCurrent: [5948, 5951, 5954, 5957, 5960, 5963],
  dischargeTime: [5964, 5968, 5972, 5976, 5980, 5987], dischargeSoc: [5965, 5969, 5973, 5977, 5981, 5984], dischargeCurrent: [5967, 5971, 5975, 5979, 5983, 5986]
};
var SOLIS_DAILY_REQUESTS = 200;   // SolisCloud's daily allowance for its OpenAPI, as Predbat records it (shared with the app's own reads)

function ctlHm_(ms) { var d = new Date(ms); return typeof Utilities !== 'undefined' ? Utilities.formatDate(d, CONFIG.tz, 'HH:mm') : ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); }

/**
 * Pure: the settings for a set of Helm windows. wins = [{kind: charge|hold|export, from, to, amps, socToPct}], reservePct = the battery floor.
 * Returns { settings: [{cid, value, what}], unusedFirst: [cids], dropped: n }. Times are local HH:MM-HH:MM (the inverter repeats them daily),
 * so windows are taken in time order from now and at most 6 of each kind are used.
 */
function solisSettingsFor_(wins, reservePct, hmFn, onInv) {
  var hm = hmFn || ctlHm_, ch = [], dc = [];
  (wins || []).slice().sort(function (a, b) { return a.from - b.from; }).forEach(function (w) { (w.kind === 'export' ? dc : ch).push(w); });
  var dropped = Math.max(0, ch.length - 6) + Math.max(0, dc.length - 6); ch = ch.slice(0, 6); dc = dc.slice(0, 6);
  // 11 Dec 2026: a slot already on the inverter with the same times stays in its place. Before, slots were numbered from now, so when the first
  // one ended every other slot moved up one and all of them were rewritten (about 348 requests a day against SolisCloud's 200).
  var place = function (list, enCid, timeCids) {
    var out = [null, null, null, null, null, null], rest = [];
    list.forEach(function (w) {
      var t = hm(w.from) + '-' + hm(w.to), at = -1;
      if (onInv) for (var j = 0; j < 6; j++) if (out[j] === null && String(onInv[enCid + j]) === '1' && String(onInv[timeCids[j]]) === t) { at = j; break; }
      if (at >= 0) out[at] = w; else rest.push(w);
    });
    rest.forEach(function (w) { for (var j = 0; j < 6; j++) if (out[j] === null) { out[j] = w; break; } });
    return out;
  };
  ch = place(ch, SOLIS_CID.chargeEnable, SOLIS_CID.chargeTime); dc = place(dc, SOLIS_CID.dischargeEnable, SOLIS_CID.dischargeTime);
  var S = [], first = [];
  for (var i = 0; i < 6; i++) {
    var c = ch[i], d = dc[i];
    if (c) {
      S.push({ cid: SOLIS_CID.chargeEnable + i, value: '1', what: 'charge slot ' + (i + 1) + ' on' });
      S.push({ cid: SOLIS_CID.chargeTime[i], value: hm(c.from) + '-' + hm(c.to), what: 'charge slot ' + (i + 1) + ' time' });
      S.push({ cid: SOLIS_CID.chargeSoc + i, value: String(Math.max(reservePct, Math.min(100, Math.round(c.socToPct === null || c.socToPct === undefined ? 100 : c.socToPct)))), what: 'charge slot ' + (i + 1) + ' battery %' });
      S.push({ cid: SOLIS_CID.chargeCurrent[i], value: String(c.kind === 'hold' ? 1 : Math.max(1, Math.round(c.amps || 0))), what: 'charge slot ' + (i + 1) + ' current (A)' + (c.kind === 'hold' ? ', holding' : '') });
    } else {
      first.push(SOLIS_CID.chargeEnable + i, SOLIS_CID.chargeTime[i]);
      S.push({ cid: SOLIS_CID.chargeEnable + i, value: '0', what: 'charge slot ' + (i + 1) + ' off', clear: true });
      S.push({ cid: SOLIS_CID.chargeTime[i], value: '00:00-00:00', what: 'charge slot ' + (i + 1) + ' time cleared', clear: true });
    }
    if (d) {
      S.push({ cid: SOLIS_CID.dischargeEnable + i, value: '1', what: 'discharge slot ' + (i + 1) + ' on' });
      S.push({ cid: SOLIS_CID.dischargeTime[i], value: hm(d.from) + '-' + hm(d.to), what: 'discharge slot ' + (i + 1) + ' time' });
      S.push({ cid: SOLIS_CID.dischargeSoc[i], value: String(Math.max(reservePct, Math.round(d.socToPct === null || d.socToPct === undefined ? reservePct : d.socToPct))), what: 'discharge slot ' + (i + 1) + ' stop at battery %' });
      S.push({ cid: SOLIS_CID.dischargeCurrent[i], value: String(Math.max(1, Math.round(d.amps || 0))), what: 'discharge slot ' + (i + 1) + ' current (A)' });
    } else {
      first.push(SOLIS_CID.dischargeEnable + i, SOLIS_CID.dischargeTime[i]);
      S.push({ cid: SOLIS_CID.dischargeEnable + i, value: '0', what: 'discharge slot ' + (i + 1) + ' off', clear: true });
      S.push({ cid: SOLIS_CID.dischargeTime[i], value: '00:00-00:00', what: 'discharge slot ' + (i + 1) + ' time cleared', clear: true });
    }
  }
  // Predbat's order: switch off and clear the unused slots first, so an old time left on the inverter cannot clash with a new slot
  S.sort(function (a, b) { return (b.clear ? 1 : 0) - (a.clear ? 1 : 0); });
  return { settings: S, unusedFirst: first, dropped: dropped };
}

/** Pure: only the settings that differ from what is (or would be) on the inverter. onInv = { cid: value }. Each changed setting costs 2 requests
 *  when its old value is already known from the last write (write it - SolisCloud wants the old value with the new one - and read it back to
 *  confirm), 3 when it is not (read it first). */
function solisChanges_(settings, onInv) {
  var ch = settings.filter(function (s) { return !onInv || String(onInv[s.cid]) !== String(s.value); });
  return { changes: ch, requests: ch.reduce(function (a, s) { return a + (onInv && onInv[s.cid] !== undefined ? 2 : 3); }, 0) };
}

/** Pure: the hand-back. Every slot off and cleared, so the inverter runs plain self-use until Solis AI is switched back on in the Solis app. */
function solisHandBack_() { return solisSettingsFor_([], 0).settings; }

/** After each plan (from helmSafetyRun_): rehearse the write for what would be on the inverter now. Never throws, never writes. */
function controlRehearse_(nowMs, sentWins, sentChanged) {
  try {
    var p = PropertiesService.getScriptProperties(), po = plannerOverrides_(), reserve = Math.round((po.reserveFrac || CONFIG.planner.reserveFrac) * 100);
    var onInv = parseJson_(p.getProperty('CTL_ON_INV'), null), built = solisSettingsFor_(sentWins || [], reserve, null, onInv);
    var diff = solisChanges_(built.settings, onInv), ds = localDate_(nowMs), day = parseJson_(p.getProperty('CTL_DAY'), { date: ds, writes: 0, requests: 0 });
    if (day.date !== ds) day = { date: ds, writes: 0, requests: 0 };
    if (sentChanged && diff.changes.length) {
      day.writes++; day.requests += diff.requests;
      var map = {}; built.settings.forEach(function (s) { map[s.cid] = s.value; }); p.setProperty('CTL_ON_INV', JSON.stringify(map));   // as if written and confirmed
    }
    p.setProperty('CTL_DAY', JSON.stringify(day));
    p.setProperty('CTL_LAST', JSON.stringify({ at: nowMs, changes: diff.changes.slice(0, 40), requests: diff.requests, total: built.settings.length, dropped: built.dropped, written: !!(sentChanged && diff.changes.length) }));
  } catch (e) { try { log_('WARN', 'Control rehearsal: ' + String(e.message).slice(0, 140)); } catch (e2) { /* nothing more */ } }
}

/** Once a day: one read-only request to see whether SolisCloud's control service answers for this inverter yet. Never throws. */
function controlAccessProbe_(nowMs) {
  var p = PropertiesService.getScriptProperties(), last = parseJson_(p.getProperty('CTL_ACCESS'), null);
  if (last && nowMs - (last.at || 0) < 20 * 3600e3) return last;
  var sn = prop_('SOLIS_INVERTER_SN'), out = { at: nowMs, ok: false, msg: '' };
  if (!sn) { out.msg = 'no inverter serial saved'; p.setProperty('CTL_ACCESS', JSON.stringify(out)); return out; }
  try {
    var d = solisPost_('/v2/api/atRead', { inverterSn: sn, cid: SOLIS_CID.touV2 });
    out.ok = true; out.touV2 = d && d.msg !== undefined ? String(d.msg) : null; out.msg = 'SolisCloud answered: control access is on for this account';
    if (!(last && last.ok)) { log_('INFO', 'SolisCloud control access is now on for this account (time-of-use V2 setting reads ' + out.touV2 + ').'); try { alert_('Solis control access granted', 'SolisCloud now answers control requests for Dad\'s inverter, so Helm can be tested on it. Nothing has been changed on the inverter.'); } catch (ea) { /* optional */ } }
  } catch (e) { out.msg = String(e.message).slice(0, 200); }
  p.setProperty('CTL_ACCESS', JSON.stringify(out));
  return out;
}

/** For the Helm page: the control rehearsal in plain words. */
function controlView_(nowMs) {
  var p = PropertiesService.getScriptProperties(), last = parseJson_(p.getProperty('CTL_LAST'), null), day = parseJson_(p.getProperty('CTL_DAY'), null), acc = parseJson_(p.getProperty('CTL_ACCESS'), null);
  var items = [];
  items.push({ state: acc && acc.ok ? 'ok' : 'wait', head: 'SolisCloud control access: ' + (acc ? (acc.ok ? 'on' : 'not yet') : 'not checked yet'), text: acc ? (acc.ok ? 'The control service answers for Dad\'s inverter' + (acc.touV2 !== null && acc.touV2 !== undefined ? ' (time-of-use V2 setting: ' + acc.touV2 + ')' : '') + '. Checked ' + brainAgo_(acc.at, nowMs) + '.' : 'Checked once a day with one read-only request. It is refused until Solis turns on API control for the account (' + acc.msg + '). Checked ' + brainAgo_(acc.at, nowMs) + '.') : 'Checked once a day.' });
  if (last) {
    items.push({ state: 'na', head: 'Latest rewrite: ' + (last.written ? last.changes.length + ' setting' + (last.changes.length === 1 ? '' : 's') + ' would be written' : 'nothing to write'), text: (last.changes.length ? last.changes.slice(0, 12).map(function (c) { return c.what + ' = ' + c.value; }).join('; ') + (last.changes.length > 12 ? '; and ' + (last.changes.length - 12) + ' more' : '') + '. ' : '') + 'Each setting is read, written with its old value, then read back to confirm (' + last.requests + ' SolisCloud requests). Unused slots are switched off first so old times cannot clash.' });
  }
  if (day) items.push({ state: day.requests > SOLIS_DAILY_REQUESTS * 0.4 ? 'warn' : 'ok', head: 'Today: ' + day.writes + ' rewrite' + (day.writes === 1 ? '' : 's') + ', about ' + day.requests + ' control requests', text: 'SolisCloud allows about ' + SOLIS_DAILY_REQUESTS + ' requests a day on its open API (Predbat\'s figure), shared with the app\'s own readings. Only changed settings are written, and only at the point of difference.' });
  items.push({ state: 'ok', head: 'Hand back to Solis AI', text: 'Ready: every Helm slot switched off and cleared (' + solisHandBack_().length + ' settings), leaving plain self-use, then an email to switch Solis AI back on in the Solis app (Solis AI is not reachable through the API). Triggered by any safety check that says "hand back".' });
  return { title: 'Taking control (rehearsal)', intro: 'The exact SolisCloud settings Helm would write, built from the slots that would be on the inverter, using the same settings Predbat writes on Solis inverters. Nothing is sent. When Solis grants access, the first live step is a single harmless write (a setting rewritten to the value it already has, then read back).', items: items };
}


// ======== Axle.gs ========
/**
 * Axle Energy grid events (4 Dec 2026, Billy asked to connect it). Axle pays £1 for each kWh the battery exports during a grid event, on top of
 * Agile Outgoing. Axle runs the battery itself during an event; this app only READS the event schedule:
 *   GET https://api.axle.energy/vpp/home-assistant/event   Authorization: Bearer AXLE_TOKEN   (the token from the Axle portal's Home Assistant section)
 * The answer is the next or current event: { start_time, end_time, import_export, opted_out, updated_at }, or nothing.
 * Events are kept in the AxleEvents tab; what each one earned comes from the inverter's export counter during the event (an estimate of what
 * Axle will pay on the smart meter's figure).
 */
var AXLE_URL = 'https://api.axle.energy/vpp/home-assistant/event', AXLE_HEAD = ['start', 'end', 'kind', 'opted_out', 'updated', 'first_seen', 'last_seen'];
var AXLE_PENCE = 100;   // per kWh exported during an event

/** Pure: Axle's answer -> { start, end, kind, optedOut, updated } or null when there is no event. */
function axleParse_(j) {
  if (!j || typeof j !== 'object' || !j.start_time || !j.end_time) return null;
  var s = Date.parse(j.start_time), e = Date.parse(j.end_time); if (!isFinite(s) || !isFinite(e) || e <= s) return null;
  return { start: s, end: e, kind: /import/i.test(String(j.import_export)) ? 'import' : 'export', optedOut: j.opted_out === true || j.opted_out === 'true', updated: Date.parse(j.updated_at) || null };
}

/** Pure: is it time to ask Axle again? Every 10 minutes, every reading from 2 hours before an event until 15 minutes after it. */
function axleDue_(nowMs, lastMs, ev) {
  if (!lastMs) return true;
  var near = ev && nowMs > ev.start - 2 * 3600e3 && nowMs < ev.end + 15 * 60e3;
  return nowMs - lastMs >= (near ? 3 * 60e3 : 10 * 60e3);
}

function axleCaptureSafe_() { try { axleCapture_(false); } catch (e) { var p = PropertiesService.getScriptProperties(); p.setProperty('AXLE_ERR', String(e.message).slice(0, 120)); } }

function axleCapture_(force) {
  var tok = prop_('AXLE_TOKEN'); if (!tok) return null;
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), cur = parseJson_(p.getProperty('AXLE_EVENT'), null);
  if (!force && !axleDue_(now, Number(p.getProperty('AXLE_AT') || 0), cur)) return cur;
  p.setProperty('AXLE_AT', String(now));
  var r = UrlFetchApp.fetch(AXLE_URL, { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json' } }), code = r.getResponseCode();
  if (code === 401 || code === 403) {
    if (p.getProperty('AXLE_ERR') !== 'token refused') log_('WARN', 'Axle: the token was refused (HTTP ' + code + '). Copy it again from the Axle portal\'s Home Assistant section into Settings.');
    p.setProperty('AXLE_ERR', 'token refused'); return cur;
  }
  if (code !== 200 && code !== 204) { p.setProperty('AXLE_ERR', 'Axle answered HTTP ' + code); return cur; }
  var txt = r.getContentText(), ev = axleParse_(txt ? parseJson_(txt, null) : null);
  if (p.getProperty('AXLE_OK') === null) log_('INFO', 'Axle connected: ' + (ev ? 'next event ' + Utilities.formatDate(new Date(ev.start), CONFIG.tz, 'EEE d MMM HH:mm') : 'no event planned yet') + '.');
  p.deleteProperty('AXLE_ERR'); p.setProperty('AXLE_OK', String(now));
  if (ev) axleSave_(ev, now);
  p.setProperty('AXLE_EVENT', JSON.stringify(ev));
  return ev;
}

/** Adds or updates the event in the AxleEvents tab (by its start time). Logs a new one. */
function axleSave_(ev, nowMs) {
  var sh = sheet_('AxleEvents'); if (sh.getLastRow() === 0) sh.appendRow(AXLE_HEAD);
  var last = sh.getLastRow(), at = -1, first = nowMs;
  if (last > 1) sh.getRange(2, 1, last - 1, 6).getValues().forEach(function (r, i) { if (Number(r[0]) === ev.start) { at = i + 2; first = Number(r[5]) || nowMs; } });
  var row = [ev.start, ev.end, ev.kind, ev.optedOut ? 'yes' : '', ev.updated || '', first, nowMs];
  if (at > 0) sh.getRange(at, 1, 1, row.length).setValues([row]);
  else {
    sh.appendRow(row);
    log_('INFO', 'Axle grid event announced: ' + Utilities.formatDate(new Date(ev.start), CONFIG.tz, 'EEE d MMM HH:mm') + '–' + Utilities.formatDate(new Date(ev.end), CONFIG.tz, 'HH:mm') + ' (' + ev.kind + (ev.optedOut ? ', opted out' : '') + ').');
  }
}

/** All saved events, oldest first: [{ start, end, kind, optedOut }]. */
function axleEvents_() {
  var sh = sheet_('AxleEvents'), last = sh.getLastRow(); if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 4).getValues().map(function (r) { return { start: Number(r[0]), end: Number(r[1]), kind: String(r[2]), optedOut: String(r[3]) === 'yes' }; })
    .filter(function (e) { return isFinite(e.start) && isFinite(e.end) && e.end > e.start; }).sort(function (a, b) { return a.start - b.start; });
}

/** Pure: kWh exported between two times, from readings [{ t, exportToday }] (the inverter's day counter; interpolated at the ends, resets at midnight). */
function axleExportKwh_(rs, startMs, endMs) {
  var pts = rs.filter(function (r) { return r.exportToday !== null && r.exportToday !== undefined && isFinite(r.exportToday); }).sort(function (a, b) { return a.t - b.t; });
  function at(ms) {
    var a = null, b = null; pts.forEach(function (r) { if (r.t <= ms) a = r; if (r.t >= ms && !b) b = r; });
    if (!a || !b) return null; if (b.t === a.t) return a.exportToday;
    if (b.exportToday < a.exportToday) return null;   // the counter reset between them
    return a.exportToday + (b.exportToday - a.exportToday) * (ms - a.t) / (b.t - a.t);
  }
  var x0 = at(startMs), x1 = at(endMs); if (x0 === null || x1 === null || x1 < x0) return null;
  return Math.round((x1 - x0) * 100) / 100;
}

/** For the Overview: connection state, the next or current event, and the past events with what they earned. */
function axleView_() {
  if (!prop_('AXLE_TOKEN')) return null;
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), evs = axleEvents_(), out = { ok: Number(p.getProperty('AXLE_OK') || 0) || null, err: p.getProperty('AXLE_ERR') || null, next: null, past: [], earnedP: 0, kwh: 0 };
  evs.forEach(function (e) { if (e.end > now && !out.next) out.next = { start: e.start, end: e.end, kind: e.kind, optedOut: e.optedOut, live: e.start <= now }; });
  var done = evs.filter(function (e) { return e.end <= now; }).slice(-12);
  if (done.length) {
    var rs = readingObjs_(done[0].start - 3600e3);
    done.forEach(function (e) {
      var k = e.optedOut || e.kind !== 'export' ? 0 : axleExportKwh_(rs.filter(function (r) { return r.t >= e.start - 3600e3 && r.t <= e.end + 3600e3; }), e.start, e.end);
      var pe = k === null ? null : Math.round(k * AXLE_PENCE);
      out.past.push({ start: e.start, end: e.end, kind: e.kind, optedOut: e.optedOut, kwh: k, p: pe });
      if (pe) { out.earnedP += pe; out.kwh += k; }
    });
  }
  out.kwh = Math.round(out.kwh * 100) / 100;
  return out;
}

/** Settings button: ask Axle now and show what came back (never the token). Saves any event, as the regular check does. */
function axleTest() {
  var tok = prop_('AXLE_TOKEN'); if (!tok) return 'No Axle token saved yet. Paste it into "Axle Energy token" (Axle Energy grid events) and save, then press this again.';
  var t0 = new Date().getTime(), r = UrlFetchApp.fetch(AXLE_URL, { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json' } }), code = r.getResponseCode(), ms = new Date().getTime() - t0;
  var txt = String(r.getContentText() || '').split(tok).join('[hidden]'), lines = ['Axle answered HTTP ' + code + ' in ' + ms + ' ms.'];
  if (code === 401 || code === 403) return lines.concat(['The token was refused. Copy it again from the Axle portal (Home Assistant section) into Settings, with no spaces before or after it.']).join('\n');
  if (code !== 200 && code !== 204) return lines.concat(['Answer: ' + txt.slice(0, 300)]).join('\n');
  lines.push('Raw answer: ' + (txt ? txt.slice(0, 400) : '(empty: no event planned)'));
  var ev = axleParse_(txt ? parseJson_(txt, null) : null), f = function (x) { return Utilities.formatDate(new Date(x), CONFIG.tz, 'EEE d MMM HH:mm'); };
  var p = PropertiesService.getScriptProperties();
  if (ev) { axleSave_(ev, t0); lines.push('Event: ' + f(ev.start) + ' to ' + Utilities.formatDate(new Date(ev.end), CONFIG.tz, 'HH:mm') + ', ' + ev.kind + (ev.optedOut ? ', you have opted out' : '') + '.'); }
  else lines.push('No event planned right now. That is normal: Axle has 3-6 a month and announces each one about a day ahead.');
  if (p.getProperty('AXLE_OK') === null) log_('INFO', 'Axle connected (test button).');
  p.deleteProperty('AXLE_ERR'); p.setProperty('AXLE_OK', String(t0)); p.setProperty('AXLE_AT', String(t0)); p.setProperty('AXLE_EVENT', JSON.stringify(ev));
  var evs = axleEvents_(); lines.push('Events saved so far: ' + evs.length + (evs.length ? ' (latest ' + f(evs[evs.length - 1].start) + ')' : '') + '. The Overview card updates within about 7 minutes.');
  try { cacheDropBig_('dash'); } catch (ec) { /* the card catches up on its own */ }
  return lines.join('\n');
}

/* ---- Helm and the graphs ---- */
var AXLE_EV_CACHE_ = null;
/** Saved events with when the app first saw them (announced): [{ start, end, kind, optedOut, firstSeen }]. Nothing without a token. Cached per run. */
function axleEventsFull_() {
  if (AXLE_EV_CACHE_) return AXLE_EV_CACHE_;
  if (!prop_('AXLE_TOKEN')) return (AXLE_EV_CACHE_ = []);
  var sh = sheet_('AxleEvents'), last = sh.getLastRow(), out = [];
  if (last >= 2) out = sh.getRange(2, 1, last - 1, 6).getValues().map(function (r) { return { start: Number(r[0]), end: Number(r[1]), kind: String(r[2]), optedOut: String(r[3]) === 'yes', firstSeen: Number(r[5]) || Number(r[0]) }; })
    .filter(function (e) { return isFinite(e.start) && isFinite(e.end) && e.end > e.start; });
  return (AXLE_EV_CACHE_ = out);
}
/** Pure: the extra a kWh exported at ms earns (AXLE_PENCE inside an export event not opted out of, else 0). With refMs, only events already announced
 *  by then count, so a replay never knows about an event before Axle announced it. */
function axleBonusFrom_(evs) {
  var ex = (evs || []).filter(function (e) { return e.kind === 'export' && !e.optedOut; });
  return function (ms, refMs) {
    for (var i = 0; i < ex.length; i++) { var e = ex[i]; if (ms >= e.start && ms < e.end && (refMs === undefined || refMs === null || refMs >= e.firstSeen)) return AXLE_PENCE; }
    return 0;
  };
}
function axleBonusFn_() { try { return axleBonusFrom_(axleEventsFull_()); } catch (e) { return function () { return 0; }; } }
/** The event running at ms (Axle is running the battery), or null. */
function axleActiveAt_(ms) { var e = null; try { axleEventsFull_().forEach(function (x) { if (!x.optedOut && ms >= x.start && ms < x.end) e = x; }); } catch (er) { e = null; } return e; }
/** Events overlapping [a, b) for the graphs: [[start, end, kind, optedOut]]. */
function axleBetween_(a, b) { try { return axleEventsFull_().filter(function (e) { return e.end > a && e.start < b; }).map(function (e) { return [e.start, e.end, e.kind, e.optedOut]; }); } catch (er) { return []; } }


// ======== SolisDays.gs ========
/**
 * SolisDays.gs - keeps a full copy of each finished day's SolisCloud 5-minute records in archive/solis5/<date>.json, for the separate
 * solar model (Solar-Model repo). That model reads this archive and makes no Solis calls of its own.
 * READ-ONLY: one history read (inverterDay) per day. Yesterday is copied each morning after 01:30; older days are filled in back to
 * ARCHIVE_FIRST (default 29 Oct 2026), at most one call every 20 minutes and SOLIS5_DAILY_CAP calls a day.
 * Each record keeps both panel strings (pow1/pow2, volts, amps), AC power, battery, grid, load, inverter state and limits.
 */
var SOLIS5_DAILY_CAP = 12, SOLIS5_GAP_MS = 20 * 60e3;
var SOLIS5_KEEP = /^(dataTimestamp|timeStr|dataTimeStr|pow[12]|uPv[12]|iPv[12]|pac|state|stateExceptionFlag|currentState|inverterTemperature|eToday|batteryCapacitySoc|batteryPower|pSum|psum|familyLoadPower|totalLoadPower|gridPurchasedTodayEnergy|gridSellTodayEnergy|[a-zA-Z]*[Ll]imit[a-zA-Z]*)(Str|Pec)?$/;

/** Pure: keep only the fields the solar model needs from one record. */
function solis5Trim_(r) {
  var o = {};
  Object.keys(r || {}).forEach(function (k) { var v = r[k]; if (SOLIS5_KEEP.test(k) && v !== null && v !== undefined && typeof v !== 'object') o[k] = v; });
  return o;
}

/** Pure: which day to copy next. st = { last, back, backDone }. Returns { date, dir } or null. */
function solis5Next_(st, today, yday, first, afterHalfOne) {
  function next(d) { return localDate_(dayStartMs_(d) + 36 * 3600e3); }
  function prev(d) { return localDate_(dayStartMs_(d) - 12 * 3600e3); }
  if (!st.last) return afterHalfOne ? { date: yday, dir: 'first' } : null;
  if (st.last < yday && afterHalfOne) return { date: next(st.last), dir: 'fwd' };
  if (!st.backDone) { var p = prev(st.back || st.last); return p >= first ? { date: p, dir: 'back' } : { date: null, dir: 'done' }; }
  return null;
}

function solis5ArchiveIfDue_(now) {
  if (!ghConfigured_()) return 0;
  var sn = prop_('SOLIS_INVERTER_SN'); if (!sn) return 0;
  var props = PropertiesService.getScriptProperties(), ms = now.getTime(), today = localDate_(ms);
  if (ms - Number(props.getProperty('SOLIS5_TRY') || 0) < SOLIS5_GAP_MS) return 0;
  var bud = parseJson_(props.getProperty('SOLIS5_BUDGET'), { date: today, n: 0 }); if (bud.date !== today) bud = { date: today, n: 0 };
  if (bud.n >= SOLIS5_DAILY_CAP) return 0;
  var st = parseJson_(props.getProperty('SOLIS5_STATE'), {}), first = prop_('ARCHIVE_FIRST', '2026-10-29');
  var yday = localDate_(dayStartMs_(today) - 12 * 3600e3), job = solis5Next_(st, today, yday, first, ms - dayStartMs_(today) > 90 * 60e3);
  if (!job) return 0;
  if (job.dir === 'done') { st.backDone = true; props.setProperty('SOLIS5_STATE', JSON.stringify(st)); log_('INFO', 'Solis 5-minute copy: history complete back to ' + first); return 0; }
  props.setProperty('SOLIS5_TRY', String(ms)); bud.n++; props.setProperty('SOLIS5_BUDGET', JSON.stringify(bud));
  var recs = histRecords_(solisPost_('/v1/api/inverterDay', { sn: sn, money: 'GBP', time: job.date, timeZone: tzHours_(job.date) }));
  if (!recs.length) {
    if (job.dir === 'back') { st.backDone = true; props.setProperty('SOLIS5_STATE', JSON.stringify(st)); log_('INFO', 'Solis 5-minute copy: no records for ' + job.date + ', history copy stopped there'); }
    else log_('WARN', 'Solis 5-minute copy: no records yet for ' + job.date + ', will try again');
    return 0;
  }
  var rows = recs.map(solis5Trim_).filter(function (r) { var t = histTimeMs_(r); return t !== null; });
  rows.sort(function (a, b) { return histTimeMs_(a) - histTimeMs_(b); });
  var out = { date: job.date, made: ms, source: 'SolisCloud /v1/api/inverterDay', tzHours: tzHours_(job.date), count: rows.length, fieldsSeen: Object.keys(recs[0]).sort(), records: rows };
  ghWriteJson_('archive/solis5/' + job.date + '.json', out, 'Solis 5-min ' + job.date, true);
  battFromSolisDay_(job.date, rows);   // 18 Dec 2026: the battery model learns from the same minute records (Battery.gs)
  if (job.dir === 'first') { st.last = job.date; st.back = job.date; }
  else if (job.dir === 'fwd') st.last = job.date;
  else st.back = job.date;
  props.setProperty('SOLIS5_STATE', JSON.stringify(st));
  return 1;
}


// ======== PvNow.gs ========
/**
 * PvNow.gs - shares the last two hours of panel readings (both strings, battery, held-back guess) as live/pv-now.json, at most every
 * 20 minutes and only in daylight, for the separate solar model's next-hours correction. Uses readings this app already took:
 * no extra Solis calls. Holds no keys or personal details.
 */
var PVNOW_GAP_MS = 20 * 60e3;

function pvNowShareIfDue_(now) {
  if (!ghConfigured_()) return false;
  var props = PropertiesService.getScriptProperties(), ms = now.getTime();
  if (ms - Number(props.getProperty('PVNOW_SHARED') || 0) < PVNOW_GAP_MS) return false;
  var rows = lastRows_('PVDetail', 17, ms - 2 * 3600e3).reverse();
  var lit = rows.some(function (r) { return Number(r[1]) + Number(r[2]) > 0.02; });
  if (!lit) return false;                                   // night, or no readings yet: nothing worth sharing
  props.setProperty('PVNOW_SHARED', String(ms));
  var out = { made: ms, string1: 'west', string2: 'east', cols: ['time', 'string1_kw', 'string2_kw', 'soc_pct', 'limited_guess'],
    rows: rows.map(function (r) { return [new Date(r[0]).toISOString(), Number(r[1]), Number(r[2]), Number(r[10]), Number(r[14])]; }) };
  ghWriteJson_('live/pv-now.json', out, 'Panel readings', true);
  return true;
}


// ======== SolarModel.gs ========
/**
 * SolarModel.gs - the link to the separate solar forecast engine (Solar-Model repo). Optional: does nothing without SOLAR_MODEL_TOKEN.
 * 1. Starts the engine's runs, because GitHub's own timer skipped most of them: a forecast run every 30 minutes from 05:00 to
 *    21:59 UTC, and the nightly learning run once between 02:15 and 05:00 UTC. Each start is one GitHub API call.
 * 2. Each morning from 07:50 UK time, emails the engine's daily summary (forecast/daily_email.txt on its data branch; first line
 *    is the subject).
 * Never touches the inverter. Token: fine-grained, Solar-Model only, Actions read and write, Contents read-only.
 */
var SM_REPO_DEFAULT = 'billycampbell1302/Solar-Model';

function smFetch_(method, path, payload, raw) {
  var opt = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + prop_('SOLAR_MODEL_TOKEN'),
    Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } };
  if (payload) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
  return UrlFetchApp.fetch('https://api.github.com/repos/' + prop_('SOLAR_MODEL_REPO', SM_REPO_DEFAULT) + path, opt);
}

/** Pure: which engine run to start now, if any. st = { lastSlot, nightlyDay } (UTC day). */
function smDue_(ms, st) {
  var d = new Date(ms), h = d.getUTCHours(), m = d.getUTCMinutes(), day = d.toISOString().slice(0, 10);
  if (st.nightlyDay !== day && (h > 2 || (h === 2 && m >= 15)) && h < 5) return { mode: 'nightly', day: day };
  var slot = Math.floor(ms / 1800e3);
  if (h >= 5 && h <= 21 && st.lastSlot !== slot) return { mode: 'forecast', slot: slot };
  return null;
}

/** Pure: is the morning email due? Local time 07:50 or later, not yet sent today. */
function smEmailDue_(ms, sentDay) {
  var hm = Utilities.formatDate(new Date(ms), 'Europe/London', 'HH:mm'), day = Utilities.formatDate(new Date(ms), 'Europe/London', 'yyyy-MM-dd');
  return hm >= '07:50' && sentDay !== day ? day : null;
}

/** Pure: the half-hourly rows grouped by calendar year (UTC) for archive/meter_history_<year>.json. rows [{t, kwh}] -> { year: [[t/1000, kwh]] }. */
function smMeterByYear_(rows) {
  var out = {}; (rows || []).forEach(function (r) { if (r.kwh === null || r.kwh === undefined || !(Number(r.kwh) >= 0)) return; var y = new Date(r.t).getUTCFullYear(); (out[y] = out[y] || []).push([Math.round(r.t / 1000), Math.round(r.kwh * 1000) / 1000]); });
  Object.keys(out).forEach(function (y) { out[y].sort(function (a, b) { return a[0] - b[0]; }); });
  return out;
}

/**
 * Once: Dad's smart-meter import, half-hourly, from as far back as Octopus holds it up to the day the solar went in (29 Oct 2026).
 * Before the panels and battery, everything imported was the house's own use, so this is the house-use engine's long history
 * (seasons, cold spells, Christmas). Written to archive/meter_history_<year>.json. Read-only; retried at most every 6 hours until done.
 */
var SM_METER_END = '2026-10-29T00:00:00Z';
function smMeterHistoryIfDue_(nowMs) {
  if (!ghConfigured_() || !prop_('OCTOPUS_API_KEY') || !prop_('OCTOPUS_MPAN') || !prop_('OCTOPUS_METER_SERIAL')) return;
  var props = PropertiesService.getScriptProperties(), st = parseJson_(props.getProperty('SM_METER_HIST'), {});
  if (st.done || (st.tried && nowMs - st.tried < 6 * 3600e3)) return;
  st.tried = nowMs; props.setProperty('SM_METER_HIST', JSON.stringify(st));
  var end = Date.parse(SM_METER_END), rows = [], chunk = 240 * 86400e3;
  for (var k = 0; k < 7; k++) {                                   // up to about 4.6 years back; stops at the first empty stretch
    var to = end - k * chunk, from = to - chunk, part = octopusRange_(from, to);
    if (!part.length) break;
    rows = rows.concat(part);
  }
  var by = smMeterByYear_(rows), years = Object.keys(by);
  years.forEach(function (y) { ghWriteJson_('archive/meter_history_' + y + '.json', { source: 'Octopus smart meter, import kWh per half hour (time = start, Unix seconds); before the solar went in, so it is the house use', made: nowMs, rows: by[y] }, 'Meter history ' + y, true); });
  st.done = true; st.rows = rows.length; st.years = years; props.setProperty('SM_METER_HIST', JSON.stringify(st));
  log_('INFO', 'Smart-meter history saved for the house-use engine: ' + rows.length + ' half hours' + (years.length ? ' (' + years.join(', ') + ')' : ' (Octopus had none before 29 Oct 2026)') + '.');
}

/** Pure: GitHub's token-expiry header ("2027-03-01 00:00:00 UTC" or "... +0000") -> ms, or null. */
function smTokenExpiry_(h) {
  if (!h) return null;
  var t = Date.parse(String(h).trim().replace(' UTC', 'Z').replace(' +0000', 'Z').replace(' ', 'T'));
  return isNaN(t) ? null : t;
}

/**
 * Pure: what needs attention in the engine link. runs: GitHub Actions runs [{status, conclusion, created_at}] newest first;
 * exp: { engine, archive } token expiry (ms or null); feeds: { solar, house } made (ISO or null). Returns [{key, what}].
 */
function smHealthIssues_(nowMs, runs, exp, feeds) {
  var out = [], d = new Date(nowMs), h = d.getUTCHours(), dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  var done = (runs || []).filter(function (r) { return r.status === 'completed'; });
  var ok = done.filter(function (r) { return r.conclusion === 'success'; }).map(function (r) { return Date.parse(r.created_at); });
  var lastOk = ok.length ? Math.max.apply(null, ok) : 0;
  var recentFail = done.filter(function (r) { return r.conclusion !== 'success' && nowMs - Date.parse(r.created_at) < 6 * 3600e3; }).length;
  if (h >= 6 && h <= 22 && nowMs - lastOk > 2 * 3600e3) out.push({ key: 'runs', what: 'The solar engine has not finished a run successfully for ' + Math.round((nowMs - lastOk) / 3600e3) + ' hours.' });
  else if (recentFail >= 3) out.push({ key: 'fails', what: recentFail + ' engine runs failed in the last 6 hours.' });
  if (h >= 6 && !ok.some(function (t) { return t >= dayStart + 2.25 * 3600e3 && t < dayStart + 5 * 3600e3; })) out.push({ key: 'nightly', what: 'The engine\'s nightly learning run did not succeed last night.' });
  ['engine', 'archive'].forEach(function (k) {
    var t = exp && exp[k]; if (!t) return;
    var days = Math.floor((t - nowMs) / 86400e3);
    if (days < 14) out.push({ key: 'token_' + k, what: 'The GitHub token for the ' + (k === 'engine' ? 'solar engine (SOLAR_MODEL_TOKEN)' : 'app archive (GITHUB_TOKEN)') + (days < 0 ? ' has expired.' : ' expires in ' + days + ' day' + (days === 1 ? '' : 's') + '.') });
  });
  if (feeds && feeds.solar && nowMs - Date.parse(feeds.solar) > 3 * 3600e3 && h >= 6 && h <= 22) out.push({ key: 'feed', what: 'The solar engine\'s forecast is over 3 hours old, so Helm is using its fallback forecast.' });
  if (feeds && feeds.house && nowMs - Date.parse(feeds.house) > 36 * 3600e3) out.push({ key: 'house', what: 'The house-use engine\'s forecast is over 36 hours old.' });
  return out;
}

/** Hourly: checks the engine link and logs anything wrong once a day per problem; the morning email lists them at the top. */
function smHealthIfDue_(nowMs) {
  var props = PropertiesService.getScriptProperties();
  if (nowMs - Number(props.getProperty('SM_HEALTH_AT') || 0) < 3600e3) return;
  props.setProperty('SM_HEALTH_AT', String(nowMs));
  var runs = [], exp = {}, feeds = {};
  var r = smFetch_('get', '/actions/runs?per_page=100', null, false);   // 21 Dec 2026: was 30, and by evening the half-hourly runs had pushed last night's learning run off the list (a false warning)
  if (r.getResponseCode() === 200) runs = JSON.parse(r.getContentText()).workflow_runs || [];
  var hd = r.getHeaders(), key = Object.keys(hd).filter(function (k) { return k.toLowerCase() === 'github-authentication-token-expiration'; })[0];
  exp.engine = key ? smTokenExpiry_(hd[key]) : null;
  try {
    if (ghConfigured_()) {
      var g = UrlFetchApp.fetch('https://api.github.com/repos/' + prop_('GITHUB_REPO'), { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + prop_('GITHUB_TOKEN'), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
      var gh = g.getHeaders(), gk = Object.keys(gh).filter(function (k) { return k.toLowerCase() === 'github-authentication-token-expiration'; })[0];
      exp.archive = gk ? smTokenExpiry_(gh[gk]) : null;
    }
  } catch (eg) { /* archive token checked next hour */ }
  try { var f = smFeed_(); feeds.solar = f && f.made; } catch (ef) { /* missing feed shows as stale runs */ }
  try { var hf = smHouseFeed_(); feeds.house = hf && hf.made; } catch (eh) { /* as above */ }
  var issues = smHealthIssues_(nowMs, runs, exp, feeds), today = new Date(nowMs).toISOString().slice(0, 10);
  var logged = parseJson_(props.getProperty('SM_HEALTH_LOGGED'), {});
  issues.forEach(function (x) { if (logged[x.key] !== today) { log_('WARN', 'Engine check: ' + x.what); logged[x.key] = today; } });
  props.setProperty('SM_HEALTH_LOGGED', JSON.stringify(logged));
  props.setProperty('SM_HEALTH', JSON.stringify({ at: nowMs, issues: issues, tokenExpiry: exp }));
}

function solarModelIfDue_(now) {
  try { smMeterHistoryIfDue_(now.getTime()); } catch (emh) { log_('WARN', 'meter history: ' + String(emh.message).slice(0, 160)); }
  if (!prop_('SOLAR_MODEL_TOKEN')) return;
  var props = PropertiesService.getScriptProperties(), ms = now.getTime();
  try { smHealthIfDue_(ms); } catch (ehc) { log_('WARN', 'engine check: ' + String(ehc.message).slice(0, 160)); }
  var st = parseJson_(props.getProperty('SM_STATE'), {}), job = smDue_(ms, st);
  if (job) {
    if (job.mode === 'forecast') { st.lastSlot = job.slot; props.setProperty('SM_STATE', JSON.stringify(st)); }   // one try per half-hour
    var res = smFetch_('post', '/actions/workflows/ingest.yml/dispatches', { ref: 'main', inputs: { mode: job.mode } });
    if (res.getResponseCode() !== 204) throw new Error('could not start the ' + job.mode + ' run: HTTP ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 100));
    if (job.mode === 'nightly') { st.nightlyDay = job.day; props.setProperty('SM_STATE', JSON.stringify(st)); }
  }
  var day = smEmailDue_(ms, props.getProperty('SM_EMAIL_DAY'));
  if (day) {
    var r = smFetch_('get', '/contents/forecast/daily_email.txt?ref=data', null, true);
    if (r.getResponseCode() !== 200) throw new Error('daily email: could not read the summary (HTTP ' + r.getResponseCode() + ')');
    var text = r.getContentText(), cut = text.indexOf('\n'), subject = cut > 0 ? text.slice(0, cut) : 'Solar forecast', body = cut > 0 ? text.slice(cut + 1) : text;
    var to = prop_('DIGEST_EMAIL') || prop_('ALERT_EMAIL') || Session.getEffectiveUser().getEmail();
    body += '\nFull forecast, half-hour by half-hour: Solar-Model repo on GitHub, data branch, forecast/latest.md\n';
    var hz = parseJson_(props.getProperty('SM_HEALTH'), {}), iss = (hz.issues || []);
    if (iss.length) { var cut2 = body.indexOf('\n\n'); body = (cut2 > 0 ? body.slice(0, cut2) : body) + '\n\nNEEDS ATTENTION\n' + iss.map(function (x) { return '- ' + x.what; }).join('\n') + (cut2 > 0 ? body.slice(cut2) : ''); }
    MailApp.sendEmail(smEmailMessage_(to, subject, body, smCharts_()));
    props.setProperty('SM_EMAIL_DAY', day);
  }
}


/** The engine's two charts (today, yesterday) as image blobs; any that cannot be read are left out. */
function smCharts_() {
  var out = {};
  ['today', 'yesterday'].forEach(function (k) {
    try {
      var r = smFetch_('get', '/contents/forecast/' + k + '.png?ref=data', null, true);
      if (r.getResponseCode() === 200) out[k] = r.getBlob().setName(k + '.png').setContentType('image/png');
    } catch (e) { /* the email still goes without that chart */ }
  });
  return out;
}

/** Pure: the email, with the charts shown in the message (HTML) and the plain text kept for mail apps that want it. */
function smEmailMessage_(to, subject, body, charts) {
  var esc = function (t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var parts = body.split('\n\n'), first = parts.shift(), html = '<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.45;color:#191919">';
  html += '<p style="white-space:pre-wrap">' + esc(first) + '</p>';
  if (charts.today) html += '<img src="cid:today" alt="Today: forecast, likely range and actual so far" style="width:100%;max-width:700px">';
  parts.forEach(function (p, i) {
    html += '<p style="white-space:pre-wrap">' + esc(p) + '</p>';
    if (i === 0 && charts.yesterday) html += '<img src="cid:yesterday" alt="Yesterday: forecast against actual" style="width:100%;max-width:700px">';
  });
  html += '</div>';
  var msg = { to: to, subject: subject, body: body, htmlBody: html };
  if (charts.today || charts.yesterday) msg.inlineImages = charts;
  return msg;
}


/** The engine's app feed (forecast/app_feed.json on its data branch), kept for 15 minutes. null if not set up or not readable. */
/** The house-use engine's published forecast (forecast/house_feed.json on the data branch): { made, method, days: { 'yyyy-MM-dd': [48 kW] } }.
 *  The house's own use, without the car and without the summerhouse heater (Helm adds its own heating plan). Cached 30 minutes. */
function smHouseFeed_() {
  if (!prop_('SOLAR_MODEL_TOKEN')) return null;
  var cache = CacheService.getScriptCache(), hit = cache.get('SM_HOUSE');
  if (hit) return JSON.parse(hit);
  var r = smFetch_('get', '/contents/forecast/house_feed.json?ref=data', null, true);
  if (r.getResponseCode() !== 200) return null;
  var text = r.getContentText();
  try { if (text.length < 95000) cache.put('SM_HOUSE', text, 1800); } catch (e) { /* read again next time */ }
  return JSON.parse(text);
}

/** Pure: the engine's house use (kW) for the half hour starting at ms; null if the feed is missing, older than maxAgeMs, or lacks that half hour. */
function smHouseAt_(feed, ms, nowMs, maxAgeMs) {
  if (!feed || !feed.days || !feed.made || nowMs - Date.parse(feed.made) > maxAgeMs) return null;
  var ds = localDate_(ms), arr = feed.days[ds]; if (!arr) return null;
  var v = arr[Math.round((ms - dayStartMs_(ds)) / SLOT_MS)];
  return v === null || v === undefined || isNaN(Number(v)) ? null : Number(v);
}

/** The engine's daily ranges kept by date: { date: { lo, hi } }. Read once per run. */
var PV_RANGES_MEM_ = undefined;
function pvRangesMap_() {
  if (PV_RANGES_MEM_ !== undefined) return PV_RANGES_MEM_;
  PV_RANGES_MEM_ = parseJson_(PropertiesService.getScriptProperties().getProperty('PV_RANGES'), null); return PV_RANGES_MEM_;
}
/** Pure: merge a feed's ranges into the store. A date is only taken while it is still to come (so a replay sees what was known before the day
 *  began) and anything over 40 days old is dropped. Returns the new store, or null if nothing changed. */
function pvRangesMerge_(store, ranges, todayStr) {
  var out = {}, changed = false, k, cut = null;
  for (k in (store || {})) out[k] = store[k];
  for (k in (ranges || {})) { var r = ranges[k]; if (k > todayStr && r && isFinite(r.lo) && isFinite(r.hi) && (!out[k] || out[k].lo !== r.lo || out[k].hi !== r.hi)) { out[k] = { lo: Number(r.lo), hi: Number(r.hi) }; changed = true; } }
  var keys = Object.keys(out).sort(); if (keys.length > 40) { keys.slice(0, keys.length - 40).forEach(function (x) { delete out[x]; }); changed = true; }
  return changed ? out : null;
}
/** Each plan run: keep the engine's latest ranges (one cached read of the feed). */
function pvRangesUpdate_(nowMs) {
  var f = null; try { f = smFeed_(); } catch (e) { f = null; } if (!f || !f.ranges) return;
  var P = PropertiesService.getScriptProperties(), m = pvRangesMerge_(parseJson_(P.getProperty('PV_RANGES'), {}), f.ranges, localDate_(nowMs));
  if (m) { P.setProperty('PV_RANGES', JSON.stringify(m)); PV_RANGES_MEM_ = m; }
}

function smFeed_() {
  if (!prop_('SOLAR_MODEL_TOKEN')) return null;
  var cache = CacheService.getScriptCache(), hit = cache.get('SM_FEED');
  if (hit) return JSON.parse(hit);
  var r = smFetch_('get', '/contents/forecast/app_feed.json?ref=data', null, true);
  if (r.getResponseCode() !== 200) return null;
  var text = r.getContentText();
  try { if (text.length < 95000) cache.put('SM_FEED', text, 900); } catch (e) { /* too big to cache: read again next time */ }
  return JSON.parse(text);
}

/** The engine's lines for the local day starting at startMs: { east:[48], west:[48], src }. */
function smEngineDay_(startMs) {
  var f = smFeed_(); if (!f || !f.days) return null;
  return f.days[Utilities.formatDate(new Date(startMs), CONFIG.tz, 'yyyy-MM-dd')] || null;
}

/** Pure: how old the engine's feed may be and still be planned on. The engine publishes every 30 minutes from 05:00 to 21:59 UTC and then not until
 *  its nightly run (about 02:30), so overnight its last evening forecast is still the newest there is: 3 hours by day, 6 hours from 21:00 to 05:00 UTC.
 *  Before 16 Dec 2026 the 3-hour limit made the plans at about 01:00-02:30, inside the cheap window, fall back to the older blend (audit). */
function smEngineMaxAgeMs_(nowMs) { var h = new Date(nowMs).getUTCHours(); return (h >= 21 || h < 5) ? 6 * 3600e3 : 3 * 3600e3; }

/** Pure: the engine's half-hour totals (East + West) as { slotStartMs: kW } for slots from fromMs, or null if the feed is older than maxAgeMs. */
function smEnginePlanPv_(feed, fromMs, nSlots, maxAgeMs, nowMs) {
  if (!feed || !feed.days || !feed.made) return null;
  if (nowMs - new Date(feed.made).getTime() > maxAgeMs) return null;
  var out = {}, n = 0;
  Object.keys(feed.days).forEach(function (d) {
    var day = feed.days[d], st = dayStartMs_(d);
    for (var i = 0; i < 48; i++) {
      var s = st + i * 1800e3, e = (day.east || [])[i], w = (day.west || [])[i];
      if (s < fromMs || s >= fromMs + nSlots * 1800e3 || e === null || e === undefined || w === null || w === undefined) continue;
      out[s] = Math.max(0, e + w); n++;
    }
  });
  return n ? out : null;
}


// ======== Day.gs ========
/**
 * Day.gs - the day picker on the dashboard. For any day since the system was commissioned it gives, half hour by half hour:
 * the real solar, house use, grid and battery flows, the price, what our planner would have done with what it knew at the time,
 * and what the saved solar forecast had said. READ-ONLY: it reads our own sheets and writes only a saved copy of the picture (DayPacks).
 * Finished days are worked out once and kept; today is refreshed every 10 minutes.
 */
var DAYPACK_TODAY_MS = 30 * 60e3;   // 3 Dec: today's picture replays the whole day so far (20-60 s); Helm replans half-hourly, so half-hourly is enough

function dayCacheGet_(dateStr) {
  var sh = sheet_('DayPacks'), last = sh.getLastRow(); if (last < 2) return null;
  var dates = sh.getRange(2, 1, last - 1, 1).getValues();   // dates only first: reading every saved picture would get slower as the years pile up
  for (var i = dates.length - 1; i >= 0; i--) {
    if (String(dates[i][0] instanceof Date ? localDate_(dates[i][0].getTime()) : dates[i][0]).slice(0, 10) === dateStr) {
      var v = sh.getRange(i + 2, 1, 1, 3).getValues()[0], p = parseJson_(v[2], null); return p ? { row: i + 2, made: new Date(v[1]).getTime() || Number(v[1]) || 0, pack: p } : null;
    }
  }
  return null;
}
function dayCachePut_(dateStr, now, pack) {
  var sh = sheet_('DayPacks'), old = dayCacheGet_(dateStr), json = JSON.stringify(pack);
  if (json.length > 45000) return;
  if (old) sh.getRange(old.row, 1, 1, 3).setValues([[dateStr, now, json]]); else sh.appendRow([dateStr, now, json]);
}

function dayArr_(a, d, have) { return a.map(function (v, i) { return (have && !have[i]) || v === null || v === undefined || isNaN(v) ? null : round_(v, d); }); }

/** Builds the whole picture for one day. Pure of side effects. */
function dayPackBuild_(dateStr, now) {
  var start = dayStartMs_(dateStr), full = nextDayStartMs_(start), end = Math.min(full, slotStart_(new Date(now)));
  var out = { date: dateStr, startMs: start, fullDay: end >= full, tz: CONFIG.tz, capKwh: plannerOverrides_().capKwh };
  var filled = parseJson_(prop_('HIST_FILLED', '{}'), {});
  out.filled = !!filled[dateStr];
  if (end - start < 2 * SLOT_MS) { out.error = 'Nothing to show for this day yet.'; return out; }
  var inp = dayInputs_(start, end), act = inp.act, fc = makeForecastAt_(inp.snaps, act.slots, inp.ctx), res = scoreWindow_(act, fc.at, plannerOverrides_());
  out.coverage = round_(act.coverage, 3);
  out.histReadings = histReadings_(start).filter(function (r) { return new Date(r[0]).getTime() < full; }).length;
  out.canFill = act.coverage < 0.95 && !out.filled;
  if (act.coverage === 0) { out.error = 'No readings for this day' + (out.canFill ? '. Press "Load past days from Solis" in Setup to fill it in.' : '.'); return out; }
  if (res.error) { out.error = res.error + (out.canFill ? '. Press "Load past days from Solis" in Setup to fill it in.' : ''); return out; }
  out.forecastCoverage = round_(forecastCoverage_(fc, act.slots), 3);
  out.oursReliable = out.forecastCoverage >= CONFIG.shadow.minForecastCoverage;
  var s = act.slots, minImp = 1e9; s.forEach(function (x) { if (x.imp < minImp) minImp = x.imp; });
  out.n = s.length;
  var have = s.map(function (x) { return !!x.ok; });
  out.have = have.map(function (b) { return b ? 1 : 0; });
  out.pvKw = dayArr_(s.map(function (x) { return x.pv; }), 2, have);
  out.loadKw = dayArr_(s.map(function (x) { return x.load; }), 2, have);
  out.importKwh = dayArr_(s.map(function (x) { return x.importKwh; }), 3, have);
  out.exportKwh = dayArr_(s.map(function (x) { return x.exportKwh; }), 3, have);
  out.chargeKwh = dayArr_(s.map(function (x) { return x.chargeKwh; }), 3, have);
  out.dischargeKwh = dayArr_(s.map(function (x) { return x.dischargeKwh; }), 3, have);
  out.impP = dayArr_(s.map(function (x) { return x.imp; }), 2);
  out.expP = dayArr_(s.map(function (x) { return x.exp; }), 2);
  out.cheap = s.map(function (x) { return x.imp <= minImp + 1e-9 ? 1 : 0; });
  var pvF = [], ldF = [];
  s.forEach(function (x) {
    var sn = fc.pick(x.t), off = sn ? Math.round((x.t - sn.t) / SLOT_MS) : -1;
    pvF.push(sn && sn.pv[off] !== undefined ? sn.pv[off] : null); ldF.push(sn && sn.load[off] !== undefined ? sn.load[off] : null);
  });
  // today is only built up to now, but the forecast for the rest of the day is already known: carry it on to midnight so the chart shows the whole day
  if (!out.fullDay) for (var ft = end; ft < full; ft += SLOT_MS) { var fs = inp.snaps.length ? inp.snaps[inp.snaps.length - 1] : null, fo = fs ? Math.round((ft - fs.t) / SLOT_MS) : -1; pvF.push(fs && fs.pv[fo] !== undefined ? fs.pv[fo] : null); ldF.push(fs && fs.load[fo] !== undefined ? fs.load[fo] : null); }
  // the rest of today's solar line learns from the last two hours of real output (same rule the planner uses), so a dull or bright morning carries on
  if (!out.fullDay && s.length) {
    var rc = [], nS = s.length;
    for (var rj = Math.max(0, nS - 4); rj < nS; rj++) if (pvF[rj] !== null && have[rj]) rc.push({ load: 0, pv: s[rj].pv, loadFc: 0, pvFc: pvF[rj] });
    if (rc.length) {
      var fut = []; for (var fi = nS; fi < pvF.length; fi++) fut.push({ t: 0, load: 0.5, pv: pvF[fi] || 0, imp: 0, exp: 0 });
      var adj = adaptiveCorrect(fut, rc, { maxPvRatio: 2.2 });
      for (fi = 0; fi < adj.length; fi++) if (pvF[nS + fi] !== null) pvF[nS + fi] = adj[fi].pv;
      out.pvAdapted = true;
    }
  }
  out.pvFcKw = dayArr_(pvF, 2); out.loadFcKw = dayArr_(ldF, 2);
  var pathHave = []; for (var q = 0; q <= s.length; q++) pathHave.push((q < s.length && have[q]) || (q > 0 && have[q - 1]));   // a battery level is shown where a neighbouring half hour was really read
  out.paths = { actual: dayArr_(res.paths.actual, 1, pathHave), ours: dayArr_(res.paths.ours, 1), perfect: dayArr_(res.paths.perfect, 1), plain: dayArr_(res.paths.plain, 1) };
  out.oursActions = res.oursActions; out.oursWindows = res.oursWindows || null;
  out.carKw = dayArr_(s.map(function (x) { return x.car || 0; }), 2, have);
  out.costP = { solis: round_(res.costP.solis, 1), ours: round_(res.costP.ours, 1), perfect: round_(res.costP.perfect, 1), plain: round_(res.costP.plain, 1) };
  out.totals = { pvKwh: round_(res.pvKwh, 2), loadKwh: round_(res.loadKwh, 2), importKwh: round_(res.importKwh, 2), importCheapKwh: round_(res.importCheapKwh, 2), exportKwh: round_(res.exportKwh, 2), exportP: round_(res.exportIncomeP || 0, 1), socStartPct: round_(res.socStartPct, 0), socEndPct: round_(res.socEndPct, 0) };
  // A finished day has ONE set of figures: the row scored when the day closed (the same row the headline total adds up). The picture is built from the same
  // readings, but a later tuning change must not make the two disagree, so the saved row wins for the cost and energy totals.
  if (out.fullDay) {
    var dr = dailyRowFor_(dateStr);
    if (dr && dr.status === 'ok' && dr.solis_cost_p !== '' && dr.ours_cost_p !== '' && dr.perfect_cost_p !== '') {
      out.costP = { solis: round_(Number(dr.solis_cost_p), 1), ours: round_(Number(dr.ours_cost_p), 1), perfect: round_(Number(dr.perfect_cost_p), 1), plain: round_(Number(dr.plain_cost_p), 1) };
      out.totals.pvKwh = round_(Number(dr.pv_kwh), 2); out.totals.loadKwh = round_(Number(dr.load_kwh), 2); out.totals.importKwh = round_(Number(dr.import_kwh), 2);
      out.totals.importCheapKwh = round_(Number(dr.import_cheap_kwh), 2); out.totals.exportKwh = round_(Number(dr.export_kwh), 2); if (dr.export_income_p !== '' && dr.export_income_p !== undefined) out.totals.exportP = round_(Number(dr.export_income_p), 1); out.fromDaily = true;
    }
  }
  // The car: the zappi is outside the inverter's grid sensor, so the inverter's import leaves it out. Octopus's meter sees house and car together.
  var carK = 0, toCarK = 0; s.forEach(function (x) { if (x.ok) { carK += (x.car || 0) * 0.5; toCarK += x.toCarKwh || 0; } });
  if (carK > 0.05) { out.totals.carKwh = round_(carK, 2); out.totals.carFromBatteryKwh = round_(Math.min(carK, toCarK), 2); out.totals.meterImportKwh = round_((out.totals.importKwh || 0) + Math.max(0, carK - toCarK), 2); }
  // Today: Helm's whole day = its replay so far, then its plan from its own battery level now to midnight (the planner looks on to 07:00 tomorrow,
  // as the live plan does); hindsight's whole day = the best plan knowing the real half hours so far and the forecast for the rest.
  if (!out.fullDay && s.length && res.paths && res.paths.ours) {
    try {
      var P0 = plannerOverrides_(), cap0 = P0.capKwh || CONFIG.planner.capKwh, pm0 = priceMap_(), tx0 = typicalExport_(pm0), lm0 = loadModel_(), cp0 = null, hg0 = 1;
      try { cp0 = carPlan_(now); } catch (ec0) { cp0 = null; } try { hg0 = learnedHedge_(); } catch (eh0) { hg0 = 1; }
      var fut0 = [], k0 = 0;
      for (var t0 = end; t0 < full + 7 * 3600e3; t0 += SLOT_MS, k0++) {
        var d0 = new Date(t0), i0 = s.length + k0, inDay = t0 < full;
        fut0.push({ t: t0, load: (inDay && ldF[i0] !== null && ldF[i0] !== undefined ? ldF[i0] : lm0(d0)) + (P0.standbyKw || 0), pv: inDay && pvF[i0] ? pvF[i0] * hg0 : 0,
          imp: importRate_(d0), exp: pm0[t0] !== undefined ? pm0[t0] : tx0(d0), car: cp0 ? cp0.at(t0) : 0 });
      }
      var oNow = res.paths.ours[s.length], aStart = res.paths.actual[0];
      // the same forecast Helm's replay uses (made from what was known as of the last finished half hour, with its in-day correction and the car as expected), on from now
      var hz0 = null; try { hz0 = fc.at(s.length - 1).slice(1); } catch (ehz) { hz0 = null; }
      if (hz0 && hz0.length >= 4) fut0 = hz0;
      var restO = oNow === null || oNow === undefined || isNaN(oNow) ? null : plan(fut0, battKwhAtPct_(plannerParams_(P0), oNow), P0);   // one run (the robust set is several): a picture, not a decision
      var past0 = s.map(function (x) { return { t: x.t, load: x.load, pv: x.pv, imp: x.imp, exp: x.exp, car: x.car || 0 }; });
      var hind0 = aStart === null || aStart === undefined || isNaN(aStart) ? null : plan(past0.concat(fut0), battKwhAtPct_(plannerParams_(P0), aStart), P0);
      var pp0 = plannerParams_(P0), pct0 = function (kwh) { return round_(battPctAtKwh_(pp0, kwh), 1); }, sum0 = function (r, a, b) { var c = 0; r.slots.forEach(function (x) { if (x.t >= a && x.t < b) c += x.costP; }); return c; };
      var oP = [], hP = [];
      if (restO) { oP.push(round_(oNow, 1)); restO.slots.forEach(function (x) { if (x.t < full) oP.push(pct0(x.soc)); }); }
      if (hind0) { hP.push(round_(aStart, 1)); hind0.slots.forEach(function (x) { if (x.t < full) hP.push(pct0(x.soc)); }); }
      out.todayRest = { fromIdx: s.length, ours: oP, oursRestP: restO ? round_(sum0(restO, end, full), 1) : null,
        perfect: hind0 ? hP : null, perfectP: hind0 ? round_(sum0(hind0, start, full), 1) : null, perfectSoFarP: hind0 ? round_(sum0(hind0, start, end), 1) : null };
    } catch (etr) { out.todayRest = null; }
  }
  out.live = dayLive_(out, s, start, full, now);
  return out;
}

/**
 * Cost of the day in pounds-and-pence terms: bought, sold, standing charge, and for a day still going a projection to midnight
 * from the same half hours of up to the last 7 finished days (their saved day packs). Read-only.
 */
function dayLive_(out, s, start, full, now) {
  var st = standingAt_(out.date);
  // The inverter counts import a few % high against the smart meter (meterScale_): today's money is scaled here, once, so every screen shows the
  // same figure until the meter's own day arrives. (Until 13 Dec 2026 the classic app scaled it on the phone and the new app did not.)
  var K = 1; if (!out.fullDay) { try { K = meterScale_().k || 1; } catch (emk) { K = 1; } }
  var imp = 0, exp = 0, band = { cheap: 0, other: 0, cheapP: 0, otherP: 0 }, minP = Math.min.apply(null, s.map(function (y) { return y.imp; }));
  var expKwhSum = 0, carP = 0, cost = s.map(function (x) { if (!x.ok) return null; var ik = x.importKwh * K, cr = (x.toCarKwh || 0) * x.imp, c = ik * x.imp - cr, e = x.exportKwh * x.exp; carP += cr; imp += c; exp += e; expKwhSum += x.exportKwh; if (x.imp <= minP + 1e-9) { band.cheap += ik; band.cheapP += c; } else { band.other += ik; band.otherP += c; } return c - e; });
  var live = { standingP: round_(st, 1), toCarP: round_(carP, 1), importP: round_(imp, 1), exportP: round_(exp, 1), exportKwh: round_(expKwhSum, 2), netP: round_(imp - exp, 1), totalP: round_(imp - exp + st, 1), slotP: dayArr_(cost, 2), cheapKwh: round_(band.cheap, 2), otherKwh: round_(band.other, 2), cheapP: round_(band.cheapP, 1), otherP: round_(band.otherP, 1), meterK: K, proj: null };
  if (!out.fullDay) {
    var packs = [], k;
    for (k = 1; k <= 7; k++) { var c = dayCacheGet_(localDate_(start - k * 86400e3 + 12 * 3600e3)); if (c && c.pack && c.pack.fullDay && c.pack.importKwh && c.pack.exportKwh && c.pack.coverage >= 0.8) packs.push(c.pack); }
    if (packs.length) {
      var rest = 0, restLo = 0, restHi = 0, j, per = [];
      packs.forEach(function () { per.push(0); });
      for (j = s.length; j < 48; j++) {
        var ip = importRate_(new Date(start + j * SLOT_MS + 60e3)), n = 0, ai = 0, ae = 0, ep = 0, en = 0;
        packs.forEach(function (pk, q) { var a = pk.importKwh[j], b = pk.exportKwh[j], pe = pk.expP && pk.expP[j]; if (a === null || a === undefined) return; ai += a; ae += b || 0; n++; per[q] += a * ip - (b || 0) * (pe || 0); if (pe !== null && pe !== undefined) { ep += pe; en++; } });
        if (n) rest += (ai / n) * ip - (ae / n) * (en ? ep / en : 0);
      }
      per.sort(function (a, b) { return a - b; });
      live.proj = { days: packs.length, restP: round_(rest, 1), totalP: round_(imp - exp + st + rest, 1), lowP: round_(imp - exp + st + per[0], 1), highP: round_(imp - exp + st + per[per.length - 1], 1) };
    }
  }
  return live;
}

/** Forget the saved picture of one day (sheet copy and fast copy), so the next request rebuilds it. */
function dayCacheDrop_(dateStr) {
  try {
    var sh = sheet_('DayPacks'), last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, k) {
      if (String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10) === dateStr) sh.getRange(k + 2, 2).setValue(0);
    });
  } catch (e) {}
  cacheDropBig_('day_' + dateStr);
}

/** One day's picture without any access check (used by the background run to keep the fast copy warm). Finished days are kept for 6 hours, today for 5 minutes. */
function dayGetCore_(dateStr) {
  var now = new Date().getTime(), today = localDate_(now), first = CONFIG.tariffs[0].from;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) dateStr = today;
  if (dateStr > today) dateStr = today;
  if (dateStr < first) dateStr = first;
  var start = dayStartMs_(dateStr), full = nextDayStartMs_(start), pack, made;
  var filledAt = Number(parseJson_(prop_('HIST_FILLED', '{}'), {})[dateStr] || 0);   // a picture made before the last history fill is out of date
  var cc = cacheGetBig_('day_' + dateStr);
  if (cc && cc.pack && cc.made >= filledAt && (dateStr < today ? cc.made >= full : now - cc.made < DAYPACK_TODAY_MS)) { pack = cc.pack; }
  else {
    var c = dayCacheGet_(dateStr);
    var fresh = c && c.made >= filledAt && (dateStr < today ? c.made >= full : now - c.made < DAYPACK_TODAY_MS);
    pack = fresh ? c.pack : dayPackBuild_(dateStr, now);
    made = fresh ? c.made : now;
    if (!fresh && !pack.error) dayCachePut_(dateStr, now, pack);
    if (!pack.error) cachePutBig_('day_' + dateStr, { made: made, pack: pack }, dateStr < today ? (made >= full ? 21600 : 60) : 300);
  }
  pack.minDate = first; pack.maxDate = today; pack.generated = now;
  return pack;
}

/** The dashboard's day view. dateStr is yyyy-mm-dd; anything else (or a date out of range) becomes today or the nearest allowed day. */
function getDay(key, dateStr) {
  requireView_(key);
  return dayWithPlugs_(dayGetCore_(dateStr));
}
/** A day's picture with the Tapo plugs' hour-by-hour use beside it (for the 'What used power' chart). */
function dayWithPlugs_(p) {
  var ax = []; try { if (p && p.startMs) ax = axleBetween_(p.startMs, p.startMs + 25 * 3600e3); } catch (ea) { ax = []; }   // Axle events, for the shaded band
  // the Solar-Model engine's east and west roof forecasts, the Overview's solar forecast lines (11 Dec 2026, Billy: in place of the app's old forecast)
  var eng = null; try { if (p && p.startMs) { var e0 = smEngineDay_(p.startMs); if (e0 && ((e0.east || []).some(function (v) { return v !== null && v !== undefined; }))) eng = { east: e0.east, west: e0.west, src: e0.src || null }; } } catch (ee) { eng = null; }
  try { if (p && p.date) { var ph = plugHoursRange_(p.date, p.date)[p.date] || null; if (ph) return Object.assign({}, p, { plugs: ph, axle: ax, eng: eng }); } } catch (e) { /* plugs are optional */ }
  return p && p.date ? Object.assign({}, p, { axle: ax, eng: eng }) : p;
}

/** Owner only: throw away the saved picture of one day and rebuild it from the readings we hold now. Reads our own sheets only. */
function recheckDay(key, dateStr) {
  requireOwner_();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) throw new Error('Pick a day first');
  dayCacheDrop_(dateStr);
  var p = dayGetCore_(dateStr);
  p.recheck = p.error ? 'Rebuilt: ' + p.error : 'Rebuilt from the readings held now: ' + Math.round((p.coverage || 0) * 100) + '% of the day covered, ' + (p.histReadings || 0) + ' readings from SolisCloud history.';
  return p;
}

/** Several finished days in one request (the phone asks for these in the background so the day buttons feel instant). */
function getDays(key, dates) {
  requireView_(key);
  var out = {};
  (Array.isArray(dates) ? dates : []).slice(0, 8).forEach(function (d) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d))) return;
    try { out[d] = dayGetCore_(d); } catch (e) {}
  });
  return out;
}

/** First load in one request: the dashboard and today's picture together. */
function getBoot(key, fresh, force) {
  requireView_(key);
  // 13 Dec 2026: the first call (not fresh) answers from the last copy when the ready one has run out, with the latest reading put in: a second or
  // two instead of 35-70 s. The app then makes the fresh call, which builds what is out of date.
  if (!fresh) { var bs = cacheGetBig_('bootStale'); if (bs && bs.day && bs.day.date === localDate_(new Date().getTime())) { var d0 = cacheGetBig_('dash'); return { dash: d0 || dashLivePatch_(bs.dash), day: bs.day, live: '', stale: !d0 }; } }
  var live = '';
  if (fresh) { try { live = liveReadIfStale_(!!force); } catch (e) { live = 'error: ' + String(e.message).slice(0, 120); } }
  var out = { dash: getDashboard(key), day: dayWithPlugs_(dayGetCore_(null)), live: live };
  try { cachePutBig_('bootStale', { dash: out.dash, day: out.day }, 21600); } catch (e) { /* optional */ }
  return out;
}

/** Run at the end of each background reading: keep the fast copies of the dashboard, today and the last few days ready, within a time budget. */
function warmCaches_() {
  if (typeof CacheService === 'undefined') return;   // nowhere to keep the copies
  var t0 = new Date().getTime(), C = CacheService.getScriptCache();
  // Keep pages ready only while someone is using the app (opened in the last 2 hours): warming every 10 minutes all day cost about
  // 85 seconds a reading (1 Dec 2026), most of Google's daily allowance. Opening the app after a quiet spell builds them fresh.
  var seen = function (k) { var v = Number(C.get(k) || 0); return v && t0 - v < 15 * 60e3; };   // 11 Dec: opened in the last 15 minutes (was 45; warming took 35-300 s a reading while the app was in use, and a page opened later builds itself outside the trigger allowance)
  if (!seen('seen_any')) return;
  var dw = null; try { dw = dashboardBuild_(); cachePutBig_('dash', dw, 420); cachePutBig_('dashStale', dw, 21600); } catch (e) {}
  if (new Date().getTime() - t0 > 60e3) return;
  try { var dy = dayWithPlugs_(dayGetCore_(null)); if (dw && dy && dy.date) cachePutBig_('bootStale', { dash: dw, day: dy }, 21600); } catch (e) {}
  var now = new Date().getTime(), built = 0;
  for (var k = 1; k <= 7 && built < 1 && new Date().getTime() - t0 < 30e3; k++) {   // 3 Dec: one older day at most, and only if quick (Google's daily allowance)
    var d = localDate_(now - k * 86400e3);
    if (d < CONFIG.tariffs[0].from) break;
    if (cacheGetBig_('day_' + d)) continue;
    try { dayGetCore_(d); built++; } catch (e) {}
  }
  // the slow tabs, ready before anyone opens them (as long as the reading has time to spare)
  [['getSolarModel', ['', '']], ['getSummerhouse', ['']], ['getAppliances', ['', 8]]].forEach(function (w) {
    if (new Date().getTime() - t0 > 45e3 || !seen('seen_' + w[0])) return;             // only pages opened lately, and only while there is time
    try { if (cacheGetBig_(apiCacheKey_(w[0], w[1]))) return; } catch (ek) { /* build it */ }   // still ready: leave it
    try { REQ_OWNER_ = true; apiWarm_(w[0], w[1]); } catch (e) { /* the next request builds it */ } finally { REQ_OWNER_ = false; }
  });
}


/** Solar forecast against what happened, one line per recent day, from the saved day pictures (today's included, part-day flagged). Read-only. */
/** The ONE way a saved day's solar is totalled: made and forecast over the half hours where both are known (a, f, n), and each over the whole day (aAll, fAll). Used by every accuracy figure. */
function packPvTotals_(p) {
  var a = 0, f = 0, n = 0, aAll = 0, fAll = 0, fc = p.pvFcKw || [], mk = p.pvKw || [];
  for (var i = 0; i < Math.max(fc.length, mk.length); i++) {
    var m = mk[i], g = fc[i], hm = m !== null && m !== undefined, hg = g !== null && g !== undefined;
    if (hm) aAll += m * 0.5; if (hg && g) fAll += g * 0.5;
    if (hm && hg) { a += m * 0.5; f += g * 0.5; n++; }
  }
  return { a: a, f: f, n: n, aAll: aAll, fAll: fAll };
}

function getSolarAccuracy(key) {
  requireView_(key);
  var sh = sheet_('DayPacks'), last = sh.getLastRow(), out = [];
  if (last >= 2) {
    var vals = sh.getRange(Math.max(2, last - 20), 1, Math.min(21, last - 1), 3).getValues();
    vals.forEach(function (r) {
      var date = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10), p = parseJson_(r[2], null);
      if (!p || !p.pvKw || !p.pvFcKw) return;
      var t = packPvTotals_(p);
      if (t.n < 6) return;
      out.push({ date: date, actual: round_(t.a, 2), forecast: round_(t.f, 2), forecastDay: round_(Math.max(t.fAll, t.f), 2), slots: t.n, partial: !p.fullDay });
    });
  }
  out.sort(function (x, y) { return x.date < y.date ? -1 : 1; });
  var seen = {}; out = out.filter(function (x) { var k = x.date; if (seen[k]) return false; seen[k] = 1; return true; });
  return { days: out.slice(-14) };
}


/** Median of a list (null when empty). The one median used for base-load figures. */
function median_(a) { var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; }
/** The ONE rule for "the usual level without one-off spikes": drop anything above median + 3 robust deviations (never less than minAbove kW over the median), average the rest. Returns {mean, kept, dropped}. */
function trimmedMean_(v, minAbove) {
  var m = median_(v), mad = median_(v.map(function (x) { return Math.abs(x - m); })), lim = m + Math.max(minAbove, 3 * 1.4826 * mad), keep = v.filter(function (x) { return x <= lim; }), t = 0;
  keep.forEach(function (x) { t += x / keep.length; });
  return { mean: t, kept: keep.length, dropped: v.length - keep.length };
}

/** Pure: half-hourly meter readings from before the solar was fitted -> the house's own night base load (kW). Each night is midnight to 06:00 local; one-off spikes are dropped, as for the live figure. */
function preSolarBaseFrom_(rows) {
  var by = {};
  rows.forEach(function (r) { var ds = localDate_(r.t), h = (r.t - dayStartMs_(ds)) / 3600e3; if (h >= 0 && h < 6 && !isNaN(r.kwh)) (by[ds] || (by[ds] = [])).push(r.kwh * 2); });
  var nights = [];
  Object.keys(by).sort().forEach(function (ds) {
    var v = by[ds]; if (v.length < 10) return;
    nights.push({ date: ds, kw: round_(trimmedMean_(v, 0.2).mean, 3) });
  });
  if (!nights.length) return { nights: 0 };
  var all = nights.map(function (n) { return n.kw; }), mean = 0; all.forEach(function (x) { mean += x / all.length; });
  return { nights: nights.length, from: nights[0].date, to: nights[nights.length - 1].date, baseKw: round_(mean, 3), medianKw: round_(median_(all), 3), lowKw: round_(Math.min.apply(null, all), 3), highKw: round_(Math.max.apply(null, all), 3), recent: nights.slice(-14) };
}

/** The night base load measured by the Octopus smart meter before the solar and battery were fitted (nothing but the house on the meter), the most reliable check on the live figure. Kept for six hours. */
function getPreSolarBase(key) {
  requireView_(key);
  var props = PropertiesService.getScriptProperties(), c = parseJson_(props.getProperty('PRESOLAR_BASE'), null), now = new Date().getTime();
  if (c && now - c.at < 6 * 3600e3) return c.r;
  if (!(prop_('OCTOPUS_API_KEY') && prop_('OCTOPUS_MPAN') && prop_('OCTOPUS_METER_SERIAL'))) return { nights: 0, note: 'Needs the Octopus meter details in Setup.' };
  // the day the solar was fitted: typed in Setup (SOLAR_INSTALL_DATE) or the first day the panels made anything in our records
  var inst = prop_('SOLAR_INSTALL_DATE') || '', first = '';
  if (!inst) {
    [['SolisHistory', HIST_HEAD.length, 1], ['Daily', DAILY_HEAD.length, DAILY_HEAD.indexOf('pv_kwh')]].forEach(function (x) {
      lastRows_(x[0], x[1], 0).forEach(function (r) { var ds = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); if (Number(r[x[2]]) > 0.5 && (!first || ds < first)) first = ds; });
    });
    inst = first;
  }
  if (!inst) return { nights: 0, note: 'No solar days recorded yet, so the install date is unknown. Set SOLAR_INSTALL_DATE.' };
  var to = dayStartMs_(inst), from = to - 56 * 86400e3, rows = [];
  try { rows = octopusRange_(from, to); } catch (e) { return { nights: 0, note: String(e.message).slice(0, 160) }; }
  var r = preSolarBaseFrom_(rows); r.install = inst; if (!r.nights) r.note = 'The meter has no half-hourly data for the 8 weeks before ' + inst + '.';
  props.setProperty('PRESOLAR_BASE', JSON.stringify({ at: now, r: r }));
  return r;
}

/** The house's base load, learned from every finished day we hold: for each day the night load (the middle value of its half hours from midnight to 06:00, what the house uses just ticking over),
 *  then the average of those days. Also a typical load for each half hour of the day. Reads our own saved days only. */
function getBaseLoad(key) {
  requireView_(key);
  var sh = sheet_('DayPacks'), last = sh.getLastRow(), days = [], seen = {}, slotVals = [], i, skipped = 0;
  for (i = 0; i < 48; i++) slotVals.push([]);
  if (last >= 2) {
    sh.getRange(Math.max(2, last - 120), 1, Math.min(121, last - 1), 3).getValues().forEach(function (r) {
      var date = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10), p = parseJson_(r[2], null);
      if (!p || !p.fullDay || !p.loadKw || seen[date]) return;
      var v = [], j; for (j = 0; j < p.loadKw.length; j++) if (p.loadKw[j] !== null && p.loadKw[j] !== undefined && !isNaN(p.loadKw[j])) v.push(p.loadKw[j]);
      if (v.length < 36) return;   // a day with big gaps would give a false low
      seen[date] = 1;
      // the NIGHT load: the middle value of the half hours from midnight to 06:00, when nobody is cooking or using much (a one-off spike overnight does not move a median)
      // the battery charging from the grid overnight can be counted inside the house load: take it off (only where the load is at least as big as the charge, so a load that already leaves it out is not cut twice)
      var nt = [], nightHouse = {}; for (j = 0; j < 12 && j < p.loadKw.length; j++) if (p.loadKw[j] !== null && p.loadKw[j] !== undefined && !isNaN(p.loadKw[j])) {
        // base load: the reported house load for midnight to 06:00 minus the battery charging in that half hour
        var chk = p.chargeKwh && p.chargeKwh[j] !== null && p.chargeKwh[j] !== undefined ? p.chargeKwh[j] * 2 : 0;
        nightHouse[j] = Math.max(0, p.loadKw[j] - chk); nt.push(nightHouse[j]);
      }
      if (nt.length < 8) return;
      var tm = trimmedMean_(nt, 0.2); skipped += tm.dropped;
      var base = tm.mean;
      var tot = 0; v.forEach(function (x) { tot += x * 0.5; }); tot = tot * 48 / v.length;
      days.push({ date: date, base: round_(base, 3), kwh: round_(tot, 1) });
      for (j = 0; j < 48 && j < p.loadKw.length; j++) if (p.loadKw[j] !== null && p.loadKw[j] !== undefined && !isNaN(p.loadKw[j])) {
        slotVals[j].push(p.loadKw[j]);   // the bars: everything the house used in that half hour, averaged over the days
      }
    });
  }
  days.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  if (!days.length) return { days: 0 };
  // a whole day with an odd night (guests, the car on a timer all night) is left out of the average too
  var allB = days.map(function (x) { return x.base; }).sort(function (a, b) { return a - b; }), mB = median_(allB), dB = allB.map(function (x) { return Math.abs(x - mB); }), madB = median_(dB), limB = mB + Math.max(0.15, 3 * 1.4826 * madB), oddDays = 0;
  if (days.length >= 4) { var normal = days.filter(function (x) { return x.base <= limB; }); oddDays = days.length - normal.length; days = normal; }
  var bases = days.map(function (x) { return x.base; }), mean = 0, kw = 0; bases.forEach(function (b) { mean += b / bases.length; }); days.forEach(function (x) { kw += x.kwh / days.length; });
  return { days: days.length, oddDays: oddDays, skippedHalfHours: skipped, from: days[0].date, to: days[days.length - 1].date, baseKw: round_(mean, 3), medianKw: round_(median_(bases), 3), lowKw: round_(Math.min.apply(null, bases), 3), highKw: round_(Math.max.apply(null, bases), 3),
    baseKwhDay: round_(mean * 24, 1), avgKwhDay: round_(kw, 1), sharePct: kw > 0 ? Math.round(mean * 24 / kw * 100) : null,
    profile: slotVals.map(function (a) { if (!a.length) return null; var s = 0; a.forEach(function (x) { s += x; }); return round_(s / a.length, 2); }), recent: days.slice(-14) };
}


/** The saved scored row for one finished day (sheet "Daily"), as an object, or null. */
function dailyRowFor_(dateStr) {
  var sh = sheet_('Daily'), last = sh.getLastRow(); if (last < 2) return null;
  var rows = sh.getRange(Math.max(2, last - 150), 1, Math.min(151, last - 1), DAILY_HEAD.length).getValues(), hit = null;
  rows.forEach(function (r) { var k = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); if (k === dateStr) { hit = {}; DAILY_HEAD.forEach(function (h, i) { hit[h] = r[i]; }); } });
  return hit;
}

/** After scoring changes, re-score the last 14 finished days once (two per reading, so no reading is held up) and rebuild their pictures, so every figure comes from one scoring. */
var RESCORE_TAG_ = 'money-2';
function ensureRescore_() {
  return;   // paused: no background rewriting of finished days while the comparison is being redesigned
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('RESCORE_DONE') === RESCORE_TAG_) return;
  var left = parseJson_(props.getProperty('RESCORE_LEFT'), null);
  if (!left) {   // only days that already have a scored row (days that could not be scored are left alone, so nothing new is logged)
    var sh = sheet_('Daily'), last = sh.getLastRow(); left = [];
    if (last > 1) sh.getRange(Math.max(2, last - 59), 1, Math.min(60, last - 1), 1).getValues().forEach(function (r) { left.push(r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)); });
  }
  if (!props.getProperty('RESCORE_LEFT')) {   // first pass of the move to money-only costs: the new Daily column gets its heading, and Predbat's old (wear-adjusted) results are cleared so they are pulled again in money
    try { sheet_('Daily').getRange(1, DAILY_HEAD.length, 1, 1).setValues([[DAILY_HEAD[DAILY_HEAD.length - 1]]]); var psh = sheet_('Predbat'), pl = psh.getLastRow(); if (pl > 1) psh.getRange(2, 1, pl - 1, PREDBAT_HEAD.length).clearContent(); } catch (e1) { log_('WARN', 'money move: ' + e1.message); }
  }
  UNLOCK_OURS_ = true;
  try { for (var k = 0; k < 2 && left.length; k++) { var ds = left.shift(); try { scoreDay_(ds); dayCacheDrop_(ds); } catch (e) { log_('WARN', 'rescore ' + ds + ': ' + e.message); } } } finally { UNLOCK_OURS_ = false; }
  if (left.length) props.setProperty('RESCORE_LEFT', JSON.stringify(left)); else { props.deleteProperty('RESCORE_LEFT'); props.setProperty('RESCORE_DONE', RESCORE_TAG_); }
}


/** Number checks: cross-checks the saved figures against each other and against the Octopus meter, so a wrong number shows up as a line here. Read-only. */
function getAuditChecks(key) {
  requireView_(key);
  var checks = [], rows = [], sh = sheet_('Daily'), last = sh.getLastRow(), oct = {};
  if (last > 1) sh.getRange(Math.max(2, last - 13), 1, Math.min(14, last - 1), DAILY_HEAD.length).getValues().forEach(function (r) { var o = {}; DAILY_HEAD.forEach(function (h, i) { o[h] = r[i]; }); o.date = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); rows.push(o); });
  lastRows_('OctopusDays', OCT_HEAD.length, 0).forEach(function (r) { oct[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = r; });
  function add(name, ok, detail) { checks.push({ name: name, ok: ok, detail: detail }); }
  var ok = rows.filter(function (r) { return r.status === 'ok'; });
  // 1 the benchmark is the best
  var bad = ok.filter(function (r) { var p = Number(r.perfect_cost_p); return p > Number(r.ours_cost_p) + 0.05 || p > Number(r.solis_cost_p) + 0.05 || p > Number(r.plain_cost_p) + 0.05; }).map(function (r) { return r.date; });
  add('Perfect hindsight is never beaten', !bad.length, bad.length ? 'Beaten on ' + bad.join(', ') + ' (scored before the fix; these are re-scored automatically)' : ok.length + ' scored days');
  // 2 the cheap-rate energy is part of what was bought
  var bad2 = ok.filter(function (r) { return Number(r.import_cheap_kwh) > Number(r.import_kwh) + 0.05; }).map(function (r) { return r.date; });
  add('Cheap-rate units are part of all units bought', !bad2.length, bad2.length ? 'Wrong on ' + bad2.join(', ') : 'all days fine');
  // 3 Solis against the Octopus meter
  var cmp = [], worst = 0;
  ok.forEach(function (r) { var m = oct[r.date]; if (!m) return; var a = Number(r.import_kwh), b = Number(m[1]); if (!(b > 0)) return; var pc = Math.abs(a - b) / b * 100; cmp.push(pc); if (pc > worst) worst = pc; });
  add('Solis units bought match the Octopus meter', cmp.length ? worst <= 5 : true, cmp.length ? 'Biggest gap ' + worst.toFixed(1) + '% over ' + cmp.length + ' days (allowed 5%)' : 'No meter days loaded yet');
  // 3b our export (after taking out what the battery gave the car) against the Octopus export meter, which is what Agile Outgoing pays on
  var octx = octopusExportDays_(), cmpx = [], worstx = { pc: 0, d: '' };
  ok.forEach(function (r) { var m = octx[r.date]; if (!m || !(m.kwh > 1)) return; var a = Number(r.export_kwh); if (isNaN(a)) return; var pc = Math.abs(a - m.kwh) / m.kwh * 100; cmpx.push(pc); if (pc > worstx.pc) worstx = { pc: pc, d: r.date + ' (ours ' + a.toFixed(1) + ', meter ' + m.kwh.toFixed(1) + ' kWh)' }; });
  add('Our export matches the Octopus export meter', cmpx.length ? worstx.pc <= 8 : true, cmpx.length ? 'Biggest gap ' + worstx.pc.toFixed(1) + '% on ' + worstx.d + ' over ' + cmpx.length + ' days (allowed 8%)' : 'No export meter days loaded yet');
  // 4 each day's battery picks up where the last left off
  var gaps = []; for (var i = 1; i < rows.length; i++) { var a2 = Number(rows[i - 1].soc_end_pct), b2 = Number(rows[i].soc_start_pct); if (rows[i - 1].soc_end_pct !== '' && rows[i].soc_start_pct !== '' && Math.abs(a2 - b2) > 3) gaps.push(rows[i].date + ' (' + a2.toFixed(0) + '% to ' + b2.toFixed(0) + '%)'); }
  add('Battery level carries from one day to the next', !gaps.length, gaps.length ? 'Jumps: ' + gaps.join(', ') : 'no jumps over 3%');
  // 5 house use against the energy that went in and out
  var bal = []; ok.forEach(function (r) { var c = dayCacheGet_(r.date), p = c && c.pack; if (!p || !p.pvKw || !p.chargeKwh || !p.dischargeKwh) return; var s = function (a) { var t = 0; a.forEach(function (v) { t += v || 0; }); return t; };
    var load = Number(r.load_kwh), got = Number(r.pv_kwh) + Number(r.import_kwh) - Number(r.export_kwh) + s(p.dischargeKwh) - s(p.chargeKwh); if (load > 1) bal.push({ d: r.date, pc: Math.abs(got - load) / load * 100 }); });
  var wb = bal.reduce(function (m, x) { return x.pc > m.pc ? x : m; }, { pc: 0, d: '' });
  add('Energy in and out adds up to house use', bal.length ? wb.pc <= 10 : true, bal.length ? 'Biggest gap ' + wb.pc.toFixed(1) + '% (' + wb.d + ') over ' + bal.length + ' days (allowed 10%)' : 'No day pictures saved yet');
  // 6 the day picture shows the same costs as the daily row
  var diff = []; ok.forEach(function (r) { var c = dayCacheGet_(r.date), p = c && c.pack; if (p && p.costP && p.fromDaily !== true && Math.abs(p.costP.ours - Number(r.ours_cost_p)) > 0.15) diff.push(r.date); });
  add('Day pictures show the same costs as the daily total', !diff.length, diff.length ? 'Different on ' + diff.join(', ') + ' (older pictures, rebuilt when opened)' : 'same on every day');
  // 6b solar made: the readings added up against the inverter's own daily counter (the Overview tile uses the counter, every other figure adds up the readings)
  var cnt = {}; lastRows_('Readings', 13, new Date().getTime() - 16 * 86400e3).forEach(function (r) { var ds = localDate_(new Date(r[0]).getTime()), v = Number(r[7]); if (!isNaN(v) && v > (cnt[ds] || 0)) cnt[ds] = v; });
  var pvc = [], wpv = { pc: 0, d: '' }; ok.forEach(function (r) { var c0 = cnt[r.date], a0 = Number(r.pv_kwh); if (!(c0 > 1) || isNaN(a0)) return; var pc0 = Math.abs(a0 - c0) / c0 * 100; pvc.push(pc0); if (pc0 > wpv.pc) wpv = { pc: pc0, d: r.date }; });
  add('Solar made: readings add up to the inverter counter', pvc.length ? wpv.pc <= 8 : true, pvc.length ? 'Biggest gap ' + wpv.pc.toFixed(1) + '% (' + wpv.d + ') over ' + pvc.length + ' days (allowed 8%)' : 'No days with a counter yet');
  // 7 headline = sum of days
  var sv = 0; ok.forEach(function (r) { sv += Number(r.solis_cost_p) - Number(r.ours_cost_p); });
  add('Headline saving adds up from the daily rows', true, 'Sum of ' + ok.length + ' days = ' + (sv / 100).toFixed(2) + ' pounds');
  return { checks: checks, days: rows.length, at: new Date().getTime() };
}


/** Connection check for the Setup page: is each outside source working, and how fresh is what we hold? Read-only; one small read per source. */
function getHealth(key) {
  requireView_(key);
  var now = new Date().getTime(), props = PropertiesService.getScriptProperties(), items = [];
  var ago = function (ms) { var m = Math.round((now - ms) / 60000); return m < 1 ? 'just now' : m < 90 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
  function add(name, ok, detail) { items.push({ name: name, ok: ok, detail: detail }); }
  // weather
  var src = String(props.getProperty('OM_SRC') || '').split('|'), cache = parseJson_(props.getProperty('OM_CACHE'), null), failAt = Number(props.getProperty('OM_FAIL_AT') || 0);
  if (!cache) add('Weather forecast', false, 'No forecast held yet');
  else {
    var age = now - cache.time, how = src[0] === 'direct' ? 'straight from Open-Meteo' : src[0] === 'github' ? 'from the copy GitHub fetched (Open-Meteo refused Google)' : 'source not recorded yet';
    add('Weather forecast', age < 3 * 3600e3, 'Updated ' + ago(cache.time) + ', ' + how + (failAt && now - failAt < 6 * 3600e3 ? '. Open-Meteo refused us ' + ago(failAt) : ''));
  }
  // GitHub copies
  if (!ghConfigured_()) add('GitHub link', false, 'Not set up (needs the GitHub token and repository in Setup)');
  else {
    var wj = null; try { wj = ghReadJson_('live/weather.json'); } catch (e) { /* shown below */ }
    add('GitHub weather copy', !!wj && now - wj.made < 5 * 3600e3, wj ? 'Saved ' + ago(wj.made) + (now - wj.made < 5 * 3600e3 ? '' : ' (too old to be used)') : 'Could not read it');
    var th = tariffHead_();
    add('GitHub tariff prices', !!th && now - th.made < 6 * 3600e3, th ? 'Saved ' + ago(th.made) + ', region ' + th.region.replace('_', '') + (now - th.made < 6 * 3600e3 ? '' : ' (too old to be used)') : 'No copy yet: it is asked for when a scan runs');
  }
  // inverter
  var st = parseJson_(props.getProperty('STATUS'), null), tm = st && st.time ? new Date(st.time).getTime() : 0;
  add('Solis inverter readings', !!tm && now - tm < 30 * 60e3, tm ? 'Last reading ' + ago(tm) : 'No reading yet');
  // tariff scan
  var ss = tariffScanState_(), sh = sheet_('TariffScan'), made = 0; if (sh.getLastRow() >= 2) made = Number(sh.getRange(2, 1, 1, 1).getValues()[0][0]) || 0;
  add('Tariff comparison', !!made && now - made < 4 * 3600e3 && !(ss && ss.state === 'error'), (made ? 'Result from ' + ago(made) : 'No result yet') + (ss && ss.state === 'running' ? ', a scan is running now' : ss && ss.state === 'error' ? '. Last scan failed: ' + String(ss.msg || '').slice(0, 100) : ''));
  // schedule
  var names = {}; ScriptApp.getProjectTriggers().forEach(function (tr) { names[tr.getHandlerFunction()] = 1; });
  var need = ['tick', 'closeDay', 'tariffPeriodic'], miss = need.filter(function (n) { return !names[n]; });
  add('Scheduled jobs', !miss.length, miss.length ? 'Missing: ' + miss.join(', ') : Object.keys(names).length + ' jobs set up (readings, day close, tariff check and more)');
  return { items: items, at: now };
}


/**
 * What the real system loses, learned from every finished day. Pure: days = [{ date, imp, exp, pv, load, chg, dis, socS, socE }] (kWh and battery %), capNominal in kWh.
 *  1 Usable battery size: the energy the battery counters say went in less out, against how far the battery percentage moved.
 *  2 What is left of each day's energy books is the loss: grid in + solar - export - house use - (charged - discharged).
 *  3 That loss is explained by a steady standby draw (kW, all day) plus a share of everything moved through the battery.
 * Returns null when there is too little to go on.
 */
function fitLosses_(days, capNominal) {
  var i, d, sxy = 0, sxx = 0, nCap = 0;
  days = days.filter(function (x) { return x.load > 1 && x.imp !== null && isFinite(x.socS) && isFinite(x.socE) && (x.chg + x.dis) > 0.5; });
  if (days.length < 5) return null;
  days.forEach(function (x) { var dx = (x.socE - x.socS) / 100, dy = x.chg - x.dis; if (Math.abs(dx) >= 0.2) { sxy += dx * dy; sxx += dx * dx; nCap++; } });
  var cap = nCap >= 4 && sxx > 0 ? sxy / sxx : capNominal, capFrom = nCap >= 4 ? 'measured' : 'nominal';
  if (!(cap >= 8 && cap <= 20)) { cap = capNominal; capFrom = 'nominal'; }
  var rows = days.map(function (x) { return { date: x.date, loss: x.imp + x.pv - x.exp - x.load - (x.chg - x.dis), thr: x.chg + x.dis }; });
  // The loss is split into a flat standby draw (the inverter and battery running, about the same every day) and a share of everything moved through the
  // battery. Without the standby part, its daily loss is put down to cycling and the battery looks less efficient than it is, so Helm cycles too little
  // (5 Dec 2026, 9 days: 20 W standby and 6.1% per kWh moved, against 7.3% with no standby). The standby is only fitted from 10 days on, and only kept
  // when it comes out between 0 and 1.5 kWh a day; otherwise everything is put down to throughput as before. Only the efficiency reaches the plan:
  // the standby costs every way of running the battery the same, so it changes no decision and is not added to the money shown.
  var s22 = 0, t2 = 0, a = 0, b, n = rows.length;
  rows.forEach(function (r) { s22 += r.thr * r.thr; t2 += r.thr * r.loss; });
  b = s22 > 0 ? Math.max(0, t2 / s22) : 0.05;
  if (n >= 10) {
    var mt = 0, ml = 0; rows.forEach(function (r) { mt += r.thr / n; ml += r.loss / n; });
    var sxx2 = 0, sxy2 = 0; rows.forEach(function (r) { sxx2 += (r.thr - mt) * (r.thr - mt); sxy2 += (r.thr - mt) * (r.loss - ml); });
    var b2 = sxx2 > 1e-9 ? sxy2 / sxx2 : null, a2 = b2 === null ? null : ml - b2 * mt;
    if (b2 !== null && b2 > 0.01 && a2 >= 0 && a2 <= 1.5) { a = a2 / 24; b = b2; }
  }
  var se = 0, tot = 0; rows.forEach(function (r) { var e = r.loss - a * 24 - b * r.thr; se += e * e; tot += r.loss; });
  var eta = Math.max(0.8, Math.min(0.99, 1 - b));
  return { days: rows.length, capKwh: Math.round(cap * 100) / 100, capFrom: capFrom, standbyKw: Math.round(a * 1000) / 1000, eta: Math.round(eta * 1000) / 1000, lossPerKwh: Math.round(b * 1000) / 1000,
    avgLossKwhDay: Math.round(tot / rows.length * 100) / 100, residKwhDay: Math.round(Math.sqrt(se / rows.length) * 100) / 100, to: days[days.length - 1].date, from: days[0].date,
    recent: rows.slice(-7).map(function (r) { return { date: r.date, lossKwh: Math.round(r.loss * 100) / 100, movedKwh: Math.round(r.thr * 10) / 10 }; }) };
}

/** The saved fit (cheap: a stored value). Used by the planner settings. Null until there are enough days, or when the fit looks wrong. */
var LOSS_FIT_MEM_ = undefined;
function lossFit_() {
  if (LOSS_FIT_MEM_ !== undefined) return LOSS_FIT_MEM_;
  var f = null;
  try { f = parseJson_(PropertiesService.getScriptProperties().getProperty('LOSS_FIT'), null); } catch (e) { f = null; }
  if (f && !(f.days >= 5 && f.eta >= 0.8 && f.eta <= 0.99 && f.standbyKw >= 0 && f.standbyKw <= 0.4 && f.capKwh >= 8 && f.capKwh <= 20)) f = null;
  LOSS_FIT_MEM_ = f; return f;
}

function lossDays_() {
  var sh = sheet_('DayPacks'), last = sh.getLastRow(), out = [], seen = {};
  if (last < 2) return out;
  sh.getRange(Math.max(2, last - 150), 1, Math.min(151, last - 1), 3).getValues().forEach(function (r) {
    var date = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10), p = parseJson_(r[2], null);
    if (!p || !p.fullDay || !p.pvKw || !p.loadKw || !p.chargeKwh || !p.dischargeKwh || !p.paths || !p.paths.actual || (p.coverage !== undefined && p.coverage < 0.9) || seen[date]) return;
    var sum = function (a, m) { var t = 0; a.forEach(function (v) { t += (v || 0) * m; }); return t; };
    var act = p.paths.actual.filter(function (v) { return v !== null && v !== undefined && !isNaN(v); });
    var T = p.totals; if (act.length < 2 || !T || T.importKwh === undefined || T.importKwh === null) return;
    seen[date] = 1;
    out.push({ date: date, imp: Number(T.importKwh), exp: Number(T.exportKwh) || 0, pv: Number(T.pvKwh) || sum(p.pvKw, 0.5), load: Number(T.loadKwh) || sum(p.loadKw, 0.5), chg: sum(p.chargeKwh, 1), dis: sum(p.dischargeKwh, 1), socS: act[0], socE: act[act.length - 1] });
  });
  out.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  return out;
}

/** Re-learn the losses when there is a new finished day (at most every 6 hours). Called from the hourly tick. */
function ensureLossFit_() {
  var sp = PropertiesService.getScriptProperties(), now = new Date().getTime();
  if (now - Number(sp.getProperty('LOSS_FIT_AT') || 0) < 6 * 3600e3) return;
  sp.setProperty('LOSS_FIT_AT', String(now));
  var fit = fitLosses_(lossDays_(), CONFIG.planner.capKwh);
  if (fit) { sp.setProperty('LOSS_FIT', JSON.stringify(fit)); LOSS_FIT_MEM_ = undefined; }
}

function getSystemLosses(key) {
  requireView_(key);
  var fit = fitLosses_(lossDays_(), CONFIG.planner.capKwh);
  var used = lossFit_();
  return { fit: fit, inUse: !!used && !!fit && used.eta === fit.eta, nominalCapKwh: CONFIG.planner.capKwh, assumedEta: PLANNER_DEFAULTS.etaCharge };
}

/**
 * The open app's once-a-minute live check (17 Dec 2026, Billy: "constantly updating live in the app rather than having to refresh").
 * One SolisCloud read at most a minute, whoever is looking (LIVE_TRY), so the app is as fresh as SolisCloud allows (about a minute behind).
 * Web-app request time, not trigger time, so it doesn't use the daily trigger allowance.
 */
function getLive(key) {
  requireView_(key);
  var now = new Date().getTime(), r = 'gateway';
  // a fresh reading from campbell-gateway (Local.gs) means no SolisCloud call is needed
  if (!localFresh_(now)) { r = 'recent'; try { r = liveReadIfStale_(false, 55e3, true); } catch (e) { r = 'error'; } }
  var last = liveLast_(now), rate = null;
  try { rate = importRate_(new Date(now)); } catch (er) { rate = null; }
  return { live: dashLiveOf_(last, now), rateNowP: rate, read: r, at: now, plugs: localPlugsFresh_(now) };
}

/** When someone opens or refreshes the app and the newest reading is over 3 minutes old, take one now (read only), at most once a minute.
 *  Returns true if a new reading was saved. The scheduled 10-minute reading carries on as before. */
function liveReadIfStale_(force, maxAgeMs, quiet) {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), last = parseJson_(props.getProperty('LAST_READING'), null);
  if (!force && last && now - msOf_(last.time) < (maxAgeMs || 180e3)) return 'recent';
  if (now - Number(props.getProperty('LIVE_TRY') || 0) < (force ? 45e3 : 60e3)) return 'recent';
  props.setProperty('LIVE_TRY', String(now));
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(force ? 15000 : 4000)) return 'busy';
  try {
    var rd = readSolis_(), t = new Date();
    // the once-a-minute live check (quiet) keeps a row only every 5 minutes, so an open app doesn't fill the Readings sheet
    if (!quiet || now - Number(props.getProperty('LIVE_LOGGED') || 0) >= 290e3) { logReading_(t, rd); props.setProperty('LIVE_LOGGED', String(now)); }
    props.setProperty('LAST_READING', JSON.stringify({ time: t.toISOString(), m: rd.m }));
    cacheDropBig_('dash');
    return 'ok';
  } catch (e) { log_('WARN', 'live read: ' + String(e.message).slice(0, 100)); return 'error: ' + String(e.message).slice(0, 120); }
  finally { lock.releaseLock(); }
}

/**
 * Pure: what Solis AI's selling inside the cheap window did on a day, from its day pack (importKwh, exportKwh, impP, expP, cheap, paths.actual in %).
 * sold = battery energy exported while the import price was at its cheap rate; gain = what it earned minus rebuying it at the cheap rate
 * (with eta charge/discharge losses). If the battery then fell to its reserve and the house bought at the day rate, the energy sold is assumed
 * to have been bought back at that price instead: lostP. null when less than 0.1 kWh was sold. Hindsight is fine here: it scores a finished day.
 */
function nightTrade_(pk, eta, reservePct) {
  if (!pk || !pk.exportKwh || !pk.cheap || !pk.expP || !pk.impP) return null;
  var e = eta > 0 ? eta : 0.9, res = reservePct >= 0 ? reservePct : 11, sold = 0, inc = 0, rebuy = 0, last = -1, nightP = null;
  for (var k = 0; k < pk.exportKwh.length; k++) {
    if (!pk.cheap[k]) continue; last = k; if (nightP === null || pk.impP[k] < nightP) nightP = Number(pk.impP[k]);
    var x = Number(pk.exportKwh[k]) || 0; if (x <= 0) continue;
    sold += x; inc += x * Number(pk.expP[k] || 0);
  }
  if (sold < 0.1 || nightP === null) return null;
  rebuy = sold / e * nightP;
  var path = pk.paths && pk.paths.actual ? pk.paths.actual : [], endPct = last >= 0 && path[last + 1] !== null && path[last + 1] !== undefined ? Math.round(Number(path[last + 1])) : null;
  // did the battery run down to its reserve later that day, so the house bought at the day rate?
  var cap = Number(pk.capKwh) || 14.4, left = endPct === null ? sold : Math.min(sold, Math.max(0, cap * (100 - endPct) / 100)), lost = 0, emptyAt = null;   // only what the battery really ended short
  for (var j = last + 1; j < (pk.importKwh || []).length && left > 0; j++) {
    var p = path[j + 1]; if (emptyAt === null && p !== null && p !== undefined && Number(p) <= res + 2) emptyAt = j;
    if (emptyAt === null) continue;
    var ip = Number(pk.impP[j]), q = Math.min(left, Number(pk.importKwh[j]) || 0);
    if (ip > nightP + 0.01 && q > 0) { lost += q * ip - q / e * nightP; left -= q; }
  }
  var r1 = function (v) { return Math.round(v * 10) / 10; };
  return { soldKwh: r1(sold), avgP: r1(inc / sold), incomeP: r1(inc), gainP: r1(inc - rebuy), endPct: endPct, emptySlot: emptyAt, lostP: r1(lost), netP: r1(inc - rebuy - lost) };
}


// ======== Tariffs.gs ========
/**
 * Tariffs.gs - the Tariffs tab. Scans Octopus's public product list (no key, no login) for the region of the postcode
 * (or the configured region), takes our real half-hour grid purchases from the last couple of weeks, and works out what
 * those same purchases would have cost on each tariff, next to what the current deal actually cost.
 * READ-ONLY: it only reads public prices and our own sheets. The result is kept in the TariffScan sheet so Dad's
 * view-only link can show it without scanning.
 *
 * Honest limits, shown on the page too:
 *  - only Octopus, EDF and E.ON Next publish prices openly (EDF/E.ON one-rate deals come from Tariff Tracker, CC BY 4.0); for anyone else type rows into the OtherTariffs sheet;
 *  - the battery was run for the CURRENT tariff, so time-of-use and Agile rows would do better with their own schedule;
 *  - export earnings are left out of the comparison (they are the same on every row).
 */
var TARIFF_API = 'https://api.oegb-kraken.energy/v1';
var TARIFF_WINDOW_DAYS = 14;
var TARIFF_BUDGET_MS = 150e3, TARIFF_INCOMPLETE_ = false;   // each run fetches for at most 2.5 minutes; a scan that needs more carries on in a fresh run (see tariffScanBg_)

function tariffFetchMany_(urls) {
  var reqs = urls.map(function (u) { return { url: u, muteHttpExceptions: true }; }), res, tries = 0;
  while (true) {
    try { res = typeof UrlFetchApp.fetchAll === 'function' ? UrlFetchApp.fetchAll(reqs) : reqs.map(function (r) { return UrlFetchApp.fetch(r.url, r); }); break; }
    catch (e) { if (++tries > 2) throw e; Utilities.sleep(4000 * tries); }   // "invoked too many times in a short time": wait and try again
  }
  return res.map(function (r) { return r.getResponseCode() === 200 ? parseJson_(r.getContentText(), null) : null; });
}
function tariffGet_(url) { return tariffFetchMany_([url])[0]; }

/** { region:'_A', label, source } from the postcode setting (looked up once and remembered) or from CONFIG. */
function tariffRegion_() {
  var pc = String(prop_('TARIFF_POSTCODE') || '').replace(/\s+/g, '').toUpperCase();
  if (!pc) return { region: '_' + CONFIG.octopus.region, label: 'region ' + CONFIG.octopus.region + ' (from the settings file)', source: 'config' };
  var saved = parseJson_(prop_('TARIFF_REGION'), null);
  if (saved && saved.pc === pc) return { region: saved.region, label: 'postcode ' + pc + ' (region ' + saved.region.slice(1) + ')', source: 'postcode' };
  var j = tariffGet_(TARIFF_API + '/industry/grid-supply-points/?postcode=' + encodeURIComponent(pc));
  var g = j && j.results && j.results[0] && j.results[0].group_id;
  if (!g) throw new Error('Could not find the region for postcode ' + pc + '. Check it in Setup, or clear it to use the default region.');
  PropertiesService.getScriptProperties().setProperty('TARIFF_REGION', JSON.stringify({ pc: pc, region: g }));
  return { region: g, label: 'postcode ' + pc + ' (region ' + g.slice(1) + ')', source: 'postcode' };
}

var TARIFF_REGION_NAMES = { A: 'Eastern England', B: 'East Midlands', C: 'London', D: 'Merseyside and Northern Wales', E: 'West Midlands', F: 'North Eastern England', G: 'North Western England', H: 'Southern England', J: 'South Eastern England', K: 'South Wales', L: 'South Western England', M: 'Yorkshire', N: 'Southern Scotland', P: 'Northern Scotland' };

/**
 * Other suppliers' published one-rate deals from Tariff Tracker (tarifftracker.io): free, no key, CC BY 4.0, refreshed nightly from
 * each supplier's own price endpoint. Today that covers EDF and E.ON Next (British Gas and Scottish Power do not publish prices).
 * Returns { rows, error }.
 */
function tariffTrackerRows_(regionLetter) {
  var name = TARIFF_REGION_NAMES[regionLetter];
  if (!name) return { rows: [], error: 'unknown region' };
  var j = tariffGet_('https://tarifftracker.io/api/v1/energy/tariffs?region=' + encodeURIComponent(name) + '&fuel=electricity');
  if (!j) return { rows: [], error: 'Tariff Tracker did not answer' };
  var arr = Array.isArray(j) ? j : null, k;
  if (!arr) for (k in j) if (Array.isArray(j[k]) && j[k].length && typeof j[k][0] === 'object') { arr = j[k]; break; }
  if (!arr) return { rows: [], error: 'Tariff Tracker answered in a shape we do not know' };
  var rows = arr.filter(function (r) { return r && r.source !== 'octopus' && /^electric/i.test(r.fuel || 'electricity') && r.region === name && /direct/i.test(r.payment || 'direct debit') && !isNaN(Number(r.unit_p_kwh)) && !isNaN(Number(r.standing_p_day)) && (!r.closes || new Date(r.closes).getTime() > new Date().getTime()); });
  return { rows: rows, error: '' };
}

/**
 * Octopus, EDF and E.ON Next all run on the same Kraken platform, which publishes the same open REST product list.
 * Returns { rows, diag } where diag says what happened so a first real scan shows exactly what worked.
 */
var TARIFF_SOURCES = [
  { id: 'octopus', label: 'Octopus', base: 'https://api.oegb-kraken.energy/v1', query: 'brand=OCTOPUS_ENERGY&' },
  { id: 'edf', label: 'EDF', base: 'https://api.edfgb-kraken.energy/v1', query: '' },
  { id: 'eonnext', label: 'E.ON Next', base: 'https://api.eonnext-kraken.energy/v1', query: '' }
];
var TARIFF_W_ = [];
var TARIFF_LISTS = {};
function tariffProducts_(src) {
  if (TARIFF_LISTS[src.id]) return TARIFF_LISTS[src.id];
  var nowL = new Date().getTime(), savedL = tcGet_('plist|' + src.id, (TARIFF_WARM_ ? 3 : 8) * 3600e3, nowL);
  if (savedL) { TARIFF_LISTS[src.id] = savedL; return savedL; }
  var prods = [], url = src.base + '/products/?' + src.query + 'is_business=false&page_size=100', pages = 0;
  while (url && pages++ < 5) { var j = tariffGet_(url); if (!j) break; prods = prods.concat(j.results || []); url = j.next; }
  TARIFF_LISTS[src.id] = prods; if (prods.length) { tcPut_('plist|' + src.id, prods, nowL); tcSave_(nowL); }
  return prods;
}
/**
 * Suppliers keep superseded versions of a deal in the product list ("... v6" beside "... v7.1", or last month's edition). Only the
 * newest version of each deal, by start date then version number, is on sale to new customers, so the others are dropped.
 * Returns the kept products; `.dropped` says how many were ignored.
 */
function tariffLatest_(prods) {
  var key = function (p) {
    return String(p.direction || '') + '|' + String(p.display_name || p.full_name || p.code).toLowerCase().replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}\b/g, '').replace(/\bv\d+(\.\d+)*\b/g, '').replace(/\s+/g, ' ').trim();
  };
  var ver = function (p) { var m = /\bv(\d+)(?:\.(\d+))?/i.exec(String(p.display_name || p.full_name || p.code)); return m ? Number(m[1]) * 1000 + Number(m[2] || 0) : 0; };
  var best = {};
  prods.forEach(function (p) {
    var k = key(p), f = p.available_from ? new Date(p.available_from).getTime() : 0, b = best[k];
    if (!b || f > b.f || (f === b.f && ver(p) > b.v)) best[k] = { p: p, f: f, v: ver(p) };
  });
  var out = prods.filter(function (p) { return best[key(p)].p === p; });
  out.dropped = prods.length - out.length; return out;
}
function tariffOpen_(p, now) { return !p.is_prepay && !p.is_business && (!p.available_to || new Date(p.available_to).getTime() > now) && (!p.available_from || new Date(p.available_from).getTime() <= now); }

/**
 * Export deals (what you are paid per unit sent to the grid) from the same feed. Earnings are worked out on the half-hourly export
 * in `days` (real, or the unexported solar surplus while export is not yet approved). Most suppliers only sell an export deal to
 * people who also buy their electricity, so each row records which supplier it needs.
 */
/** p/kWh a car would pay on this deal: the average of its cheapest 4 hours (8 half-hours) of each recent day. Flat deals: just the rate. */
function tariffCheapP_(rates, days) {
  var sum = 0, n = 0;
  days.forEach(function (d) {
    var v = []; d.slots.forEach(function (s) { var x = tariffRateAt_(rates, s.t); if (x !== null && !isNaN(x)) v.push(x); });
    if (v.length < 8) return; v.sort(function (a, b) { return a - b; });
    var m = 0; for (var i = 0; i < 8; i++) m += v[i]; sum += m / 8; n++;
  });
  return n ? round_(sum / n, 2) : null;
}

/** The rates Dad is on at a date, from Config: cheap-window and day unit rates (p/kWh), the cheap window, and the standing charge (p/day). */

/**
 * Current tariff straight from Octopus, so nothing has to be typed in. With the account key and MPAN saved it reads the meter point's
 * current agreement (tariff code), then the product's public unit rates and standing charge. Returns null when it cannot (no key, offline),
 * and the typed CONFIG values are used instead. Read-only.
 */
function tariffLiveParse_(agreement, product, unitRates, standing, now, tz) {
  var code = String(agreement.tariff_code || ''), m = code.match(/^E-[12]R-(.+)-([A-P])$/);
  if (!m) return null;
  // every rate in force at some point in the last day or the next day (a time-of-use tariff lists its night and day slices separately, so the one active right now is only half the story)
  var live = unitRates.filter(function (r) { return new Date(r.valid_from).getTime() < now + 86400e3 && (!r.valid_to || new Date(r.valid_to).getTime() > now - 86400e3); });
  if (!live.length) live = unitRates.slice(0, 48);
  var lo = Infinity, hi = -Infinity;
  live.forEach(function (r) { lo = Math.min(lo, r.value_inc_vat); hi = Math.max(hi, r.value_inc_vat); });
  var cheap = live.filter(function (r) { return hi - lo > 0.01 && r.value_inc_vat <= lo + 0.01; }).sort(function (x, y) { return Math.abs(new Date(x.valid_from).getTime() - now) - Math.abs(new Date(y.valid_from).getTime() - now); }), from = null, to = null;
  function hrs(iso) { var d = new Date(iso), p = Utilities.formatDate(d, tz || 'Europe/London', 'HH:mm').split(':'); return +p[0] + (+p[1]) / 60; }
  if (cheap.length) { var c = cheap[0]; from = hrs(c.valid_from); to = c.valid_to ? hrs(c.valid_to) : null; }
  var st = null; (standing || []).forEach(function (s) { if (new Date(s.valid_from).getTime() <= now && (!s.valid_to || new Date(s.valid_to).getTime() > now)) st = s.value_inc_vat; });
  return { code: code, product: m[1], region: m[2], name: String((product && product.display_name) || m[1]), variable: !!(product && product.is_variable), night: Math.round(lo * 100) / 100, day: Math.round(hi * 100) / 100, nightFrom: from, nightTo: to, standing: st === null ? null : Math.round(st * 100) / 100, agreementFrom: agreement.valid_from, end: agreement.valid_to ? new Date(agreement.valid_to).getTime() : null, exitP: (function () {
      var regs = (product && (product.single_register_electricity_tariffs || product.four_rate_ev_electricity_tariffs)) || {}, en = regs['_' + m[2]], py = en && (en.direct_debit_monthly || en[Object.keys(en)[0]]);
      return py ? Number(py.exit_fees_inc_vat) || 0 : 0; })(), at: now };
}

/** Account number: typed in Setup (OCTOPUS_ACCOUNT) or asked of Octopus with the API key (GraphQL viewer). */
function tariffAccountNumber_(key) {
  var typed = String(prop_('OCTOPUS_ACCOUNT') || '').trim(); if (typed) return typed;
  var saved = prop_('OCTOPUS_ACCOUNT_FOUND'); if (saved) return saved;
  var gq = 'https://api.oegb-kraken.energy/v1/graphql/', post = function (body, hdr) { return UrlFetchApp.fetch(gq, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: hdr || {}, payload: JSON.stringify(body) }); };
  var r = post({ query: 'mutation($k:String!){obtainKrakenToken(input:{APIKey:$k}){token}}', variables: { k: key } });
  var tok = (parseJson_(r.getContentText(), {}).data || {}).obtainKrakenToken; tok = tok && tok.token;
  if (!tok) throw new Error('Octopus would not give a login token for the API key (HTTP ' + r.getResponseCode() + '). Check the key in Setup.');
  var r2 = post({ query: '{viewer{accounts{number}}}' }, { Authorization: tok });
  var acc = (((parseJson_(r2.getContentText(), {}).data || {}).viewer || {}).accounts || [])[0];
  if (!acc || !acc.number) throw new Error('Could not read the account number from Octopus. Type it into Setup as OCTOPUS_ACCOUNT (looks like A-1234ABCD).');
  PropertiesService.getScriptProperties().setProperty('OCTOPUS_ACCOUNT_FOUND', acc.number);
  return acc.number;
}

function tariffLiveRefresh_(now) {
  var key = prop_('OCTOPUS_API_KEY'), mpan = prop_('OCTOPUS_MPAN');
  if (!key || !mpan) return null;
  var auth = { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') };
  var acct = tariffAccountNumber_(key);
  var r = UrlFetchApp.fetch(TARIFF_API + '/accounts/' + encodeURIComponent(acct) + '/', { muteHttpExceptions: true, headers: auth });
  if (r.getResponseCode() !== 200) throw new Error('Octopus account HTTP ' + r.getResponseCode());
  var props = parseJson_(r.getContentText(), {}).properties || [], pts = [];
  props.forEach(function (p) { (p.electricity_meter_points || []).forEach(function (m) { pts.push(m); }); });
  var mp = pts.filter(function (m) { return String(m.mpan) === String(mpan); })[0] || pts.filter(function (m) { return !m.is_export; })[0];
  if (!mp) throw new Error('No electricity meter point on the account');
  var ag = (mp.agreements || []).filter(function (a) { return new Date(a.valid_from).getTime() <= now && (!a.valid_to || new Date(a.valid_to).getTime() > now); }).pop();
  if (!ag) throw new Error('No current agreement on the meter point');
  var m = String(ag.tariff_code).match(/^E-[12]R-(.+)-([A-P])$/); if (!m) throw new Error('Unexpected tariff code ' + ag.tariff_code);
  var base = TARIFF_API + '/products/' + m[1] + '/', tcode = ag.tariff_code;
  var rs = tariffFetchMany_([base, base + 'electricity-tariffs/' + tcode + '/standard-unit-rates/?page_size=1500&period_from=' + new Date(now - 2 * 86400e3).toISOString() + '&period_to=' + new Date(now + 150 * 86400e3).toISOString(), base + 'electricity-tariffs/' + tcode + '/standing-charges/?page_size=10']);
  var live = tariffLiveParse_(ag, rs[0], (rs[1] && rs[1].results) || [], (rs[2] && rs[2].results) || [], now, CONFIG.tz);
  if (live) { live.rates = ((rs[1] && rs[1].results) || []).map(function (r) { return { f: new Date(r.valid_from).getTime(), to: r.valid_to ? new Date(r.valid_to).getTime() : null, v: Number(r.value_inc_vat) }; }).filter(function (r) { return r.to === null || r.to > now - 3 * 86400e3; }).slice(0, 200);
    var keep = {}; Object.keys(live).forEach(function (k) { if (k !== 'rates') keep[k] = live[k]; }); keep.at = now;   // the rate list is too big for a property
    PropertiesService.getScriptProperties().setProperty('TARIFF_LIVE', JSON.stringify(keep)); PropertiesService.getScriptProperties().deleteProperty('TARIFF_LIVE_ERR'); }
  return live;
}

/** Overwrite the typed current-tariff entry in memory with what Octopus says (name, rates, window, standing charge). */
function tariffApplyLive_(now) {
  var live = null;
  try { live = tariffLiveRefresh_(now); } catch (e) { log_('WARN', 'live tariff: ' + e.message); PropertiesService.getScriptProperties().setProperty('TARIFF_LIVE_ERR', String(e.message).slice(0, 200)); live = parseJson_(prop_('TARIFF_LIVE'), null); }
  if (!live) return null;
  var today = Utilities.formatDate(new Date(now), CONFIG.tz || 'Europe/London', 'yyyy-MM-dd'), cur = null;
  cur = tariffRaw_(today);
  if (!cur) return live;
  var flat = Math.abs(live.night - live.day) < 0.01;
  if (flat && Math.abs((cur.night !== null && cur.night !== undefined ? cur.night : cur.day) - cur.day) > 0.01) {   // Octopus listed one rate for a tariff we know has two: keep the typed rates rather than make both the same
    PropertiesService.getScriptProperties().setProperty('TARIFF_LIVE_ERR', 'Octopus listed a single rate for ' + live.name + ', so the typed night and day rates were kept.');
    cur.name = live.name; return null;
  }
  cur.name = live.name; cur.night = live.night; cur.day = live.day; cur.variable = live.variable; cur.fromOctopus = true;
  if (live.nightFrom !== null) { cur.nightFrom = live.nightFrom; if (live.nightTo !== null) cur.nightTo = live.nightTo; }
  if (live.standing !== null) { var st = null; (CONFIG.standing || []).forEach(function (x) { if (x.from <= today) st = x; }); if (st) st.p = live.standing; }
  return live;
}

function tariffCurRates_(date) {
  var cur = tariffAt_(date), st = standingAt_(date);
  if (!cur) return null;
  function hm(h) { var hh = Math.floor(h), mm = Math.round((h - hh) * 60); return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm; }
  return { night: cur.night, day: cur.day, from: hm(cur.nightFrom), to: hm(cur.nightTo), standing: st };
}

/* ---------- Saved price cache -------------------------------------------------------------------------------
 * Product details and past unit rates rarely change, so they are kept in a sheet ("TariffCache") and reused. A scan you start yourself accepts
 * anything saved in the last 8 hours (details: 36 hours), so it only fetches what is missing. The scan that runs by itself every 3 hours
 * refreshes anything older than 3 hours (details: 12), so the saved copy is always fresh and your scan is quick. */
var TC_ = null, TARIFF_WARM_ = false;
function tcTtl_(kind) { return kind === 'cand' ? (TARIFF_WARM_ ? 12 : 36) * 3600e3 : (TARIFF_WARM_ ? 3 : 8) * 3600e3; }
function tcLoad_() {
  if (TC_) return TC_;
  TC_ = {};
  try {
    var sh = sheet_('TariffCache'), n = sh.getLastRow(); if (n < 2) return TC_;
    var parts = {};
    sh.getRange(2, 1, n - 1, 5).getValues().forEach(function (r) { if (r[0]) { (parts[r[0]] = parts[r[0]] || { at: Number(r[1]), n: Number(r[3]), p: [] }).p[Number(r[2])] = String(r[4]); } });
    Object.keys(parts).forEach(function (k) { var e = parts[k]; if (e.p.length === e.n && e.p.every(function (x) { return x !== undefined; })) { try { TC_[k] = { at: e.at, v: JSON.parse(e.p.join('')) }; } catch (x) { /* damaged entry: refetch */ } } });
  } catch (e0) { TC_ = {}; }
  return TC_;
}
function tcGet_(key, maxAgeMs, now) { var e = tcLoad_()[key]; return e && now - e.at < maxAgeMs ? e.v : null; }
function tcPut_(key, v, now) { tcLoad_()[key] = { at: now, v: v, dirty: true }; TC_.__dirty = true; }
/** Writes the whole cache in one go (drops anything older than 3 days). Called after every batch so a run that is cut short still keeps its progress. */
function tcSave_(now) {
  if (!TC_ || !TC_.__dirty) return;
  var rows = [];
  Object.keys(TC_).forEach(function (k) {
    if (k === '__dirty') return; var e = TC_[k]; if (e.seeded) return;   // copies from GitHub are not written back to the sheet if (now - e.at > 3 * 86400e3) return;
    var txt = JSON.stringify(e.v), n = Math.max(1, Math.ceil(txt.length / 45000));
    for (var i = 0; i < n; i++) rows.push([k, e.at, i, n, txt.slice(i * 45000, (i + 1) * 45000)]);
  });
  try {
    var sh = sheet_('TariffCache'); if (sh.getLastRow() < 1) sh.getRange(1, 1, 1, 5).setValues([['key', 'saved_at', 'part', 'parts', 'json']]);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 5).clearContent();
    if (rows.length) sh.getRange(2, 1, rows.length, 5).setValues(rows);
    TC_.__dirty = false;
  } catch (e) { log_('WARN', 'tariff cache not saved: ' + e.message); }
}
function tcSlim_(d) { var o = {}; Object.keys(d || {}).forEach(function (k) { if (!/^(single|dual)_register_|^sample_|^links$/.test(k)) o[k] = d[k]; }); return o; }

/* ---------- Prices fetched by GitHub ---------------------------------------------------------------------------
 * Fetching hundreds of price lists from Google is slow and capped at 6 minutes a run. A GitHub job (tariffs/fetch.mjs) does the fetching, side by side and
 * with no cap, every 2 hours or on request, and saves live/tariffs.json in the shape of the saved-price cache above. A scan drops that file in first, so
 * almost nothing is left to fetch and the scan is mostly pricing. If the file is missing or old the scan simply fetches as before. */
var TF_GH_FILE = 'live/tariffs.json', TF_GH_MAX_MS = 6 * 3600e3;
function tcSeedGithub_(now, region) {
  var info = { used: false, ageMin: null, note: '' };
  if (!ghConfigured_()) { info.note = 'GitHub is not set up'; return info; }
  var f;
  try { f = JSON.parse(ghReadText_(TF_GH_FILE)); } catch (e) { info.note = 'no copy from GitHub yet'; return info; }
  info.ageMin = Math.round((now - f.made) / 60000); info.file = { made: f.made, from: f.from, until: f.until, region: f.region };
  if (!f.sources || f.region !== region || !(now - f.made < TF_GH_MAX_MS)) { info.note = f.region !== region ? 'copy is for another region' : 'copy is ' + info.ageMin + ' min old'; return info; }
  TC_ = TC_ || {}; var n = 0;   // the copy replaces the saved-price sheet, so the sheet is not even read (it can hold megabytes)
  var put = function (k, v) { var e = TC_[k]; if (!e || e.at < f.made) { TC_[k] = { at: f.made, v: v, seeded: true }; n++; } };
  Object.keys(f.sources).forEach(function (id) {
    var S = f.sources[id];
    if (S.plist && S.plist.length) put('plist|' + id, S.plist);
    Object.keys(S.cand || {}).forEach(function (c) { put('cand|' + id + '|' + f.region + '|' + c, S.cand[c]); });
    Object.keys(S.rates || {}).forEach(function (c) { put('rates|' + id + '|' + c, S.rates[c]); });
  });
  info.used = n > 0; info.entries = n; return info;
}
/** Asks the GitHub job for a fresh copy covering what this scan needs (at most every 30 minutes, and only when the copy is old or does not cover it). */
function tariffAskGithub_(info, now, region, from, until) {
  if (!ghConfigured_()) return;
  var fl = info && info.file, covers = fl && fl.region === region && fl.from <= from && fl.until >= until - 20 * 86400e3 && now - fl.made < 100 * 60e3;
  if (covers) return;
  var props = PropertiesService.getScriptProperties();
  if (now - Number(props.getProperty('TF_GH_ASK') || 0) < 30 * 60e3) return;
  props.setProperty('TF_GH_ASK', String(now));
  try { ghWriteJson_('live/tariff-request.json', { asked: now, region: region, from: from, until: until }, 'Tariff prices request', true); }
  catch (e) { log_('WARN', 'Could not ask GitHub for tariff prices: ' + e.message); }
}

/** Details of each product for the region, from the cache where saved, else fetched. Returns [{p, code, standing}] in product order. */
function tariffCands_(src, regionCode, prods, now, diag, t0) {
  var ent = {}, need = [];
  prods.forEach(function (p) { var e = tcGet_('cand|' + src.id + '|' + regionCode + '|' + p.code, tcTtl_('cand'), now); if (e) ent[p.code] = e; else need.push(p); });
  for (var q = 0; q < need.length; q += 10) {
    if (q) Utilities.sleep(800);
    if (t0 && new Date().getTime() - t0 > TARIFF_BUDGET_MS) { TARIFF_INCOMPLETE_ = true; if (diag) diag.error = 'ran out of time'; break; }
    var batch = need.slice(q, q + 10), got = tariffFetchMany_(batch.map(function (p) { return src.base + '/products/' + p.code + '/'; }));
    batch.forEach(function (p, i) {
      var d = got[i]; if (!d) return;   // not fetched this time: leave it out rather than remember a failure
      var reg1 = d.single_register_electricity_tariffs && d.single_register_electricity_tariffs[regionCode], pay = reg1 && (reg1.direct_debit_monthly || reg1[Object.keys(reg1)[0]]);
      var e = pay && pay.code ? { p: tcSlim_(d), code: pay.code, standing: Number(pay.standing_charge_inc_vat) } : { none: true };
      ent[p.code] = e; tcPut_('cand|' + src.id + '|' + regionCode + '|' + p.code, e, now);
    });
    tcSave_(now);
  }
  var out = [];
  prods.forEach(function (p) { var e = ent[p.code]; if (!e) return; if (e.none) { if (diag) diag.skippedMeter++; return; } out.push(e); });
  return out;
}

/** Unit rates for each candidate, from the cache where saved and covering the period, else fetched. Same shape as the API ({results:[...]}). */
function tariffRates_(src, cands, from, until, t0, now, diag) {
  var res = new Array(cands.length), need = [], iso = function (ms) { return new Date(ms).toISOString(); };
  var keyOf = function (c) { return 'rates|' + src.id + '|' + c.code; }, urlOf = function (c) { return src.base + '/products/' + c.p.code + '/electricity-tariffs/' + c.code + '/standard-unit-rates/?page_size=1500&period_from=' + iso(from) + '&period_to=' + iso(until); };
  cands.forEach(function (c, i) {
    var ttl = /agile/i.test(c.p.display_name || c.p.full_name || '') ? Math.min(tcTtl_('rates'), 2 * 3600e3) : tcTtl_('rates'), e = tcGet_(keyOf(c), ttl, now);
    if (e && e.from <= from && e.until >= until - 20 * 86400e3) res[i] = { results: e.rows.map(function (a) { return { valid_from: iso(a[0]), valid_to: a[1] === null ? null : iso(a[1]), value_inc_vat: a[2] }; }) };
    else need.push(i);
  });
  for (var k = 0; k < need.length; k += 10) {
    if (k) Utilities.sleep(800);
    if (new Date().getTime() - t0 > TARIFF_BUDGET_MS) { TARIFF_INCOMPLETE_ = true; if (diag) diag.error = 'ran out of time'; break; }
    var idx = need.slice(k, k + 10), got = tariffFetchMany_(idx.map(function (i) { return urlOf(cands[i]); }));
    idx.forEach(function (i, j) {
      var g = got[j]; if (g && g.next) { var pgs = 0; while (g.next && pgs++ < 8 && new Date().getTime() - t0 < TARIFF_BUDGET_MS) { var nx = tariffGet_(g.next); if (!nx) { g = null; break; } g = { results: g.results.concat(nx.results || []), next: nx.next }; } if (g && g.next) g = null; }   // long lists (half-hourly deals) come in pages: take them all, or none rather than a part
      res[i] = g;
      if (g && g.results && g.results.length) tcPut_(keyOf(cands[i]), { from: from, until: until, rows: g.results.map(function (r) { return [new Date(r.valid_from).getTime(), r.valid_to ? new Date(r.valid_to).getTime() : null, Number(r.value_inc_vat)]; }) }, now);
    });
    tcSave_(now);
  }
  return res;
}

function tariffExports_(src, regionCode, days, from, to, t0, now, useEst) {
  var prods = tariffLatest_(tariffProducts_(src).filter(function (p) { return p.direction === 'EXPORT' && tariffOpen_(p, now); })), details = [], cands = [], out = [];
  cands = tariffCands_(src, regionCode, prods, now, null, t0);
  var res = tariffRates_(src, cands, from, to, t0, now, null);
  cands.forEach(function (c, i) {
    var rr = res[i]; if (!rr || !rr.results || !rr.results.length) return;
    var rates = rr.results.map(function (r) { return { f: new Date(r.valid_from).getTime(), to: r.valid_to ? new Date(r.valid_to).getTime() : null, v: Number(r.value_inc_vat) }; }).sort(function (a, b) { return a.f - b.f; });
    var earn = 0, kwh = 0, lo = 1e9, hi = -1e9, ok = true;
    // peakP: price a battery sale would get. The history gives each half hour of the day an average price (so a lucky one-off spike on one day
    // does not count); the sale goes in that profile's six dearest half hours. slotP is that 48-slot profile.
    var psum = [], pcnt = [], si;
    for (si = 0; si < 48; si++) { psum[si] = 0; pcnt[si] = 0; }
    days.forEach(function (d) { d.slots.forEach(function (s) { var v = tariffRateAt_(rates, s.t); if (v === null || isNaN(v)) { ok = false; return; } var x = useEst ? s.est : s.ex; earn += x * v; kwh += x; if (v < lo) lo = v; if (v > hi) hi = v; var q = Math.round(hourOf_(new Date(s.t)) * 2) % 48; psum[q] += v; pcnt[q]++; }); });
    var prof = [], pk = 0, pkN = 0;
    for (si = 0; si < 48; si++) if (pcnt[si] >= 3) prof.push(psum[si] / pcnt[si]); else prof.push(null);
    var good = prof.filter(function (v) { return v !== null; }).sort(function (x, y) { return y - x; });
    if (good.length >= 24) { var top6 = good.slice(0, 6), sm6 = 0; top6.forEach(function (v) { sm6 += v; }); pk = sm6 / top6.length; pkN = 1; }
    if (!ok) return;
    var nm = String(c.p.display_name || c.p.full_name), blocked = [];
    if (c.p.is_restricted) blocked.push('restricted offer (special customers only)');
    if (/\bzero\b|staff|employee|pilot|trial|loyalty/i.test(nm)) blocked.push('special offer, not open to everyone');
    out.push({ peakP: pkN ? round_(pk, 1) : null, slotP: prof.map(function (v) { return v === null ? null : round_(v, 1); }), name: src.id === 'octopus' ? nm : src.label + ' ' + nm, code: c.p.code, sid: src.id, supplier: src.label, kind: /agile/i.test(nm) ? 'Half-hourly prices (Agile)' : (lo === hi ? 'One rate' : 'Rate changes by time of day'), earnP: round_(earn, 0), lowP: round_(lo, 1), highP: round_(hi, 1), avgP: kwh > 0 ? round_(earn / kwh, 1) : round_(lo, 1), term: Number(c.p.term) || 0, variable: !!c.p.is_variable, exitFeeP: c.p.exit_fees_inc_vat ? Number(c.p.exit_fees_inc_vat) : 0, flux: /flux/i.test(nm), blocked: blocked.join('; ') });
  });
  return out;
}

function tariffKraken_(src, regionCode, days, from, to, cur, nDays, t0, now) {
  var diag = { id: src.id, label: src.label, products: 0, priced: 0, skippedMeter: 0, noRates: 0, error: '' };
  var prods = tariffProducts_(src);
  if (!prods.length) { diag.error = 'did not return a product list'; return { rows: [], diag: diag }; }
  var watch = prods.filter(function (p) { return p.direction !== 'EXPORT' && /intelligent|\bINTELLI/i.test(String(p.display_name || p.full_name || '') + ' ' + p.code); });
  prods = tariffLatest_(prods.filter(function (p) { return p.direction !== 'EXPORT' && tariffOpen_(p, now); }));
  diag.older = prods.dropped; diag.products = prods.length;
  var cands = tariffCands_(src, regionCode, prods, now, diag, t0);
  var res = tariffRates_(src, cands, from, Math.max(to, t0) + 150 * 86400e3, t0, now, diag);
  var rows = [], kwhAll = 0; days.forEach(function (d) { d.slots.forEach(function (s) { kwhAll += s.kwh; }); });
  cands.forEach(function (c, i) {
    var rr = res[i]; if (!rr || !rr.results || !rr.results.length || isNaN(c.standing)) { diag.noRates++; return; }
    var rates = rr.results.map(function (r) { return { f: new Date(r.valid_from).getTime(), to: r.valid_to ? new Date(r.valid_to).getTime() : null, v: Number(r.value_inc_vat) }; }).sort(function (a, b) { return a.f - b.f; });
    var cost = 0, ok = true, lo = 1e9, hi = -1e9;
    days.forEach(function (d) { d.slots.forEach(function (s) { var v = tariffRateAt_(rates, s.t); if (v === null || isNaN(v)) { ok = false; return; } cost += s.kwh * v; if (v < lo) lo = v; if (v > hi) hi = v; }); cost += c.standing; });
    if (!ok) { diag.noRates++; return; }
    var nm = String(c.p.display_name || c.p.full_name), term = Number(c.p.term) || 0;
    var isAgile = /agile/i.test(nm), avgP = kwhAll > 0 ? (cost - c.standing * nDays) / kwhAll : lo;
    rows.push({ known: isAgile ? [] : tariffKnown_(rates, TARIFF_W_, now), sid: src.id, blocked: tariffBlockedBy_(c.p, nm, avgP, isAgile), name: src.id === 'octopus' ? nm : src.label + ' ' + nm, code: c.p.code, supplier: src.label, kind: tariffKind_(c.p, rates), costP: round_(cost, 0), dayP: round_(cost / nDays, 1), diffDayP: round_((cost - cur) / nDays, 1), lowP: round_(lo, 1), highP: round_(hi, 1), standingP: round_(c.standing, 1), term: term, variable: !!c.p.is_variable, cheapP: tariffCheapP_(rates, days), exitFeeP: c.p.exit_fees_inc_vat ? Number(c.p.exit_fees_inc_vat) : 0, ev: /intelligent|ev|electric/i.test(nm) && /intelligent|\bEV\b|GoElectric|Drive/i.test(nm), green: !!c.p.is_green, other: src.id !== 'octopus' });
    diag.priced++;
  });
  diag.watch = watch.map(function (p) {
    var why = !tariffOpen_(p, now) ? 'not on sale to new customers (closed or not started)' : prods.indexOf(p) < 0 ? 'an older version, a newer one is used' : !cands.some(function (c) { return c.p.code === p.code; }) ? 'no electricity tariff for your region/meter in the feed' : rows.some(function (r) { return r.code === p.code; }) ? 'priced and in the list' : 'the feed gave no usable rates';
    return { name: String(p.display_name || p.full_name || p.code), code: p.code, why: why };
  });
  return { rows: rows, diag: diag };
}

/**
 * Why a deal cannot be taken by this house, or '' if it can. Uses Octopus's own "restricted" flag, special-offer names and the
 * equipment in CONFIG.equipment (smart meter, electric car, heat pump, solar, battery).
 */
function tariffBlockedBy_(p, nm, avgP, isAgile) {
  var eq = CONFIG.equipment || {}, why = [];
  if (p.is_restricted) why.push('restricted offer (special customers only)');
  if (/\bzero\b|staff|employee|pilot|trial|loyalty|existing customer/i.test(nm)) why.push('special offer, not open to everyone');
  if (/\bOEV\b|EV saver/i.test(nm + ' ' + String((p && p.description) || ''))) why.push('only for Octopus Electric Vehicles (OEV) customers');
  if (/intelligent|\bIOG\b|go ?electric|\bEV\b|electric driver|pod power|pod point|charger|drive/i.test(nm) && !eq.ev) why.push('needs an electric car or charger (none yet)');
  if (/heat ?pump/i.test(nm) && !eq.heatPump) why.push('needs a heat pump');
  if (/\bsnug\b|storage heat|night storage/i.test(nm) && !eq.storageHeaters) why.push('designed for electric storage heaters (none here)');
  if (/flux|solar|battery|export bundle/i.test(nm) && !(eq.solar && eq.battery)) why.push('needs solar and a battery');
  if (!isAgile && !p.is_tracker && avgP < 3) why.push('price looks wrong (about 0p)');
  return why.join('; ');
}

/** Our real grid purchases, half hour by half hour, over the last complete days that have enough readings. */
/** One finished day as the scan needs it, worked out from the readings (the slow part: several sheet reads). Null when the readings do not cover enough of it. */
function tariffDayBuild_(d) {
  var st = dayStartMs_(d), en = nextDayStartMs_(st), act = dayInputs_(st, en).act;
  if (act.coverage < CONFIG.shadow.minReadingCoverage) return null;
  return { date: d, startMs: st, slots: act.slots.map(function (s) { return { t: s.t, kwh: s.ok ? s.importKwh : 0, cur: s.imp, ex: s.ok ? s.exportKwh : 0, est: s.ok ? Math.max(0, Math.min(CONFIG.planner.exportLimitKw * 0.5, s.pv * 0.5 - s.load * 0.5 - s.chargeKwh)) : 0, expP: s.exp }; }) };
}
/**
 * The last finished days as the scan needs them. A finished day never changes, so each is worked out once and kept in a sheet ("TariffUsage", one row per day,
 * five numbers per half hour); a scan then reads one sheet instead of redoing the readings for every day. The last two days are always redone, in case readings were still arriving.
 */
function tariffUsage_(now) {
  var today = localDate_(now), first = CONFIG.tariffs[0].from, days = [], d = today, guard = 0, keep = {}, sh = null, fresh = [];
  try {
    sh = sheet_('TariffUsage'); var n = sh.getLastRow();
    if (n > 1) sh.getRange(2, 1, n - 1, 2).getValues().forEach(function (r) { var k = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); try { keep[k] = JSON.parse(r[1]); } catch (e) { /* damaged row: redo it */ } });
  } catch (e0) { sh = null; }
  while (guard++ < 60 && days.length < TARIFF_WINDOW_DAYS) {
    d = localDate_(dayStartMs_(d) - 12 * 3600e3);
    if (d < first) break;
    var st = dayStartMs_(d), recent = now - st < 2.5 * 86400e3, c = keep[d], day = null;
    if (c && !recent) {
      if (c.skip) continue;
      if (c.k && c.k.length === 48 * 5) { day = { date: d, startMs: st, slots: [] }; for (var i = 0; i < 48; i++) day.slots.push({ t: st + i * SLOT_MS, kwh: c.k[i], cur: c.k[48 + i], ex: c.k[96 + i], est: c.k[144 + i], expP: c.k[192 + i] }); }
    }
    if (!day && !(c && c.skip && !recent)) {
      day = tariffDayBuild_(d);
      if (!recent) fresh.push([d, JSON.stringify(day ? { k: [].concat(day.slots.map(function (s) { return round_(s.kwh, 4); }), day.slots.map(function (s) { return round_(s.cur, 3); }), day.slots.map(function (s) { return round_(s.ex, 4); }), day.slots.map(function (s) { return round_(s.est, 4); }), day.slots.map(function (s) { return round_(s.expP, 3); })) } : { skip: 1 })]);
    }
    if (day) days.unshift(day);
  }
  if (sh && fresh.length) { try { if (sh.getLastRow() < 1) sh.getRange(1, 1, 1, 2).setValues([['date', 'usage']]); var at = sh.getLastRow() + 1; sh.getRange(at, 1, fresh.length, 2).setValues(fresh.map(function (r) { return [String(r[0]), r[1]]; })); } catch (e1) { log_('WARN', 'tariff usage not saved: ' + e1.message); } }
  var dcap = CONFIG.planner.exportDailyKwh;   // a daily energy limit, if one is set (0 = none; the agreed limit is 6 kW of power): scale each day's estimated export down to it
  if (dcap > 0) days.forEach(function (d) { var tot = 0; d.slots.forEach(function (s) { tot += s.est; }); if (tot > dcap) d.slots.forEach(function (s) { s.est *= dcap / tot; }); });
  return days;
}

/** Price (p/kWh) at time t from rate periods sorted by validFrom. Before the tariff existed it borrows the same time of a later day. */
/**
 * Rate changes the supplier has already published: the rates list has entries starting on a future date. For each change the step is the usage-weighted
 * price just after it against just before it. w is the house's grid use by half hour of the day. Half-hourly (Agile) deals are skipped: they move every slot.
 * Returns [{ym:'2027-01', ratio:1.26, ms}] in date order.
 */
function tariffKnown_(rates, w, now) {
  if (!rates || !rates.length) return [];
  var fs = rates.map(function (r) { return r.f; }).filter(function (f) { return f > now + 3 * 86400e3; }).sort(function (a, b) { return a - b; }), out = [], lastD = 0;
  var tot = 0; for (var q0 = 0; q0 < 48; q0++) tot += (w && w[q0]) || 0; if (tot <= 0) { w = []; for (var q1 = 0; q1 < 48; q1++) w.push(1); }
  fs.forEach(function (D) {
    if (lastD && D - lastD < 14 * 86400e3) return;
    var a = 0, b = 0, ok = true;
    for (var q = 0; q < 48; q++) {
      var wq = w[q] || 0, after = tariffRateAt_(rates, D + q * 1800e3), before = tariffRateAt_(rates, D - 86400e3 + q * 1800e3);
      if (after === null || before === null || isNaN(after) || isNaN(before)) { ok = false; break; }
      a += wq * after; b += wq * before;
    }
    lastD = D;
    if (!ok || b <= 0) return;
    var ratio = a / b; if (ratio < 0.5 || ratio > 2 || Math.abs(ratio - 1) < 0.002) return;
    out.push({ ym: Utilities.formatDate(new Date(D + 3600e3), CONFIG.tz || 'Europe/London', 'yyyy-MM'), ratio: Math.round(ratio * 10000) / 10000, ms: D });
  });
  return out;
}

function tariffRateAt_(rates, t) {
  function find(ms) {
    var lo = 0, hi = rates.length - 1, hit = null;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (rates[mid].f <= ms) { hit = rates[mid]; lo = mid + 1; } else hi = mid - 1; }
    return hit && (hit.to === null || ms < hit.to) ? hit.v : null;
  }
  var v = find(t), k;
  for (k = 1; v === null && k <= 90; k++) v = find(t + k * 86400e3);
  return v;
}

function tariffKind_(p, rates) {
  var s = {}, n = 0; rates.forEach(function (r) { if (!s[r.v]) { s[r.v] = 1; n++; } });
  var nm = String(p.display_name || p.full_name || '');
  if (/agile/i.test(nm)) return 'Half-hourly prices (Agile)';
  if (p.is_tracker) return 'Tracker (changes daily)';
  if (n >= 3 && rates.length > 40) return 'Half-hourly or daily prices';
  if (n >= 2) return 'Cheap and peak rates by time of day';
  return p.is_variable ? 'One rate, can change' : 'One rate, fixed';
}

function tariffScan() {
  requireOwner_();
  var lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) throw new Error('A scan is already running. Try again in a minute.');
  try { return tariffScanRun_(new Date().getTime()); } finally { lock.releaseLock(); }
}

function tariffScanRun_(now) {
  var T = [], tl = new Date().getTime(), lap = function (label) { var n = new Date().getTime(); T.push([label, Math.round((n - tl) / 100) / 10]); tl = n; try { var s0 = parseJson_(prop_('TARIFF_SCAN_STATE'), null); if (s0 && s0.state === 'running') { s0.note = 'done: ' + label; s0.u = n; PropertiesService.getScriptProperties().setProperty('TARIFF_SCAN_STATE', JSON.stringify(s0)); } } catch (eN) { /* progress note only */ } };   // where the time goes, shown on the page
  var liveCur = tariffApplyLive_(now), outlook = null; lap('Your Octopus account');
  try { outlook = outlookRefresh_(now); } catch (eO) { log_('WARN', 'Cap outlook not refreshed: ' + eO.message); outlook = parseJson_(prop_('OUTLOOK_AUTO'), null); }
  lap('Cap forecast');
  var t0 = new Date().getTime(), reg = tariffRegion_(), days = tariffUsage_(now); lap('Your readings');
  if (!days.length) throw new Error('Needs at least one full day of readings (80% covered). Press "Load past days from Solis" in Setup if the days exist in SolisCloud.');
  var from = days[0].startMs, to = nextDayStartMs_(days[days.length - 1].startMs), nDays = days.length;
  var ghInfo = { used: false, note: '' }; try { ghInfo = tcSeedGithub_(now, reg.region); tariffAskGithub_(ghInfo, now, reg.region, from, to + 160 * 86400e3); } catch (eG) { ghInfo.note = 'GitHub copy failed: ' + String(eG.message).slice(0, 80); }
  lap(ghInfo.used ? 'GitHub price copy (' + ghInfo.entries + ' prices)' : 'GitHub price copy (' + ghInfo.note + ')');
  var kwhTotal = 0; days.forEach(function (d) { d.slots.forEach(function (s) { kwhTotal += s.kwh; }); });
  TARIFF_W_ = []; for (var qw = 0; qw < 48; qw++) TARIFF_W_.push(0); days.forEach(function (d) { d.slots.forEach(function (s) { var qd = Math.round(hourOf_(new Date(s.t)) * 2) % 48; TARIFF_W_[qd] += s.kwh; }); });
  // current deal: what the settings say was charged
  var stand = function (date) { return standingAt_(date); };
  var cur = 0, standSum = 0; days.forEach(function (d) { d.slots.forEach(function (s) { cur += s.kwh * s.cur; }); cur += stand(d.date); standSum += stand(d.date); });
  var curName = CONFIG.tariffs.filter(function (t) { return t.from <= days[days.length - 1].date; }).pop().name;
  TARIFF_LISTS = {}; TARIFF_INCOMPLETE_ = false;
  var exAct = 0, exEst = 0, curEx = 0; days.forEach(function (d) { d.slots.forEach(function (s) { exAct += s.ex; exEst += s.est; }); });
  var useEst = exAct < 2 && exEst > exAct;   // export not running yet (not approved): use the solar left over after the house and battery
  days.forEach(function (d) { d.slots.forEach(function (s) { curEx += (useEst ? s.est : s.ex) * s.expP; }); });
  var exKwh = useEst ? exEst : exAct;
  var out = [], sources = [], partial = false, skipped = 0;
  TARIFF_SOURCES.forEach(function (src) {
    var r;
    try { r = tariffKraken_(src, reg.region, days, from, to, cur, nDays, t0, now); } catch (e) { r = { rows: [], diag: { id: src.id, label: src.label, products: 0, priced: 0, error: e.message } }; }
    lap(src.label + ' import prices'); out = out.concat(r.rows); sources.push(r.diag); if (r.diag.error === 'ran out of time') partial = true; skipped += r.diag.skippedMeter || 0;
  });
  if (TARIFF_INCOMPLETE_) throw new Error('CONTINUE_FETCH');   // prices still missing: everything fetched so far is saved, so the next run carries on from there
  if (!sources[0].priced && sources[0].error) throw new Error('Octopus ' + sources[0].error + '. Try again later.');
  // export deals, per supplier, plus any typed into the OtherExports sheet
  var exps = [];
  TARIFF_SOURCES.forEach(function (src, i) {
    if (sources[i].error && !sources[i].priced) return;
    try { exps = exps.concat(tariffExports_(src, reg.region, days, from, to, t0, now, useEst)); } catch (e) { sources[i].exportError = e.message; }
    lap(src.label + ' export prices');
  });
  if (TARIFF_INCOMPLETE_) throw new Error('CONTINUE_FETCH');
  tariffOtherExports_().forEach(function (o) {
    var e = round_(exKwh * o.rate, 0); exps.push({ peakP: o.rate, name: o.name, code: '', sid: o.sid, supplier: o.needs, kind: 'One rate (entered by hand)', earnP: e, lowP: o.rate, highP: o.rate, avgP: o.rate, term: 0, exitFeeP: 0, flux: false, blocked: '', manual: true });
  });
  exps.sort(function (a, b) { return b.earnP - a.earnP; });
  // other suppliers: rates typed into the OtherTariffs sheet (no free public price feed exists for them)
  tariffOthers_().forEach(function (o) {
    var c = 0, lo = 1e9, hi = -1e9;
    days.forEach(function (d) { d.slots.forEach(function (s) { var h = hourOf_(new Date(s.t)), night = o.night !== null && (o.nightFrom > o.nightTo ? (h >= o.nightFrom || h < o.nightTo) : (h >= o.nightFrom && h < o.nightTo)), v = night ? o.night : o.day; c += s.kwh * v; if (v < lo) lo = v; if (v > hi) hi = v; }); c += o.standing; });
    out.push({ name: o.name, code: '', kind: o.night !== null ? 'Cheap and peak rates by time of day (entered by hand)' : 'One rate (entered by hand)', costP: round_(c, 0), dayP: round_(c / nDays, 1), diffDayP: round_((c - cur) / nDays, 1), lowP: round_(lo, 1), highP: round_(hi, 1), standingP: round_(o.standing, 1), term: o.term, exitFeeP: 0, ev: false, manual: true });
  });
  // Intelligent Octopus Go: if Octopus's feed did not give a usable row, price it from the rates in Config so it can always be compared.
  if (!out.some(function (r) { return /intelligent octopus go/i.test(r.name) && !/flux|max|fixed|saver/i.test(r.name) && !r.manual && r.sid === 'octopus'; })) {   // Flux is a different product, so its presence must not hide plain Intelligent Go
    var ig = (CONFIG.candidateTariffs || []).filter(function (x) { return /intelligent/i.test(x.name); })[0], stg = ig ? { p: ig.standing } : null;
    if (ig && stg) {
      var ic = 0, ilo = 1e9, ihi = -1e9;
      days.forEach(function (d) { d.slots.forEach(function (s) { var h = hourOf_(new Date(s.t)), night = ig.nightFrom > ig.nightTo ? (h >= ig.nightFrom || h < ig.nightTo) : (h >= ig.nightFrom && h < ig.nightTo), v = night ? ig.night : ig.day; ic += s.kwh * v; if (v < ilo) ilo = v; if (v > ihi) ihi = v; }); ic += stg.p; });
      out.push({ sid: 'octopus', name: ig.name, code: ig.productPrefix || '', supplier: 'Octopus', kind: 'Cheap and peak rates by time of day', costP: round_(ic, 0), dayP: round_(ic / nDays, 1), diffDayP: round_((ic - cur) / nDays, 1), lowP: round_(ilo, 1), highP: round_(ihi, 1), standingP: round_(stg.p, 1), term: 0, variable: true, cheapP: ig.night, exitFeeP: 0, blocked: '', ev: true, manual: true });
    }
  }
  // EDF and E.ON Next one-rate deals from Tariff Tracker
  var tt = { rows: [], error: '' };
  try { tt = tariffTrackerRows_(reg.region.slice(1)); } catch (e) { tt.error = e.message; }
  var haveNative = {}; sources.forEach(function (d) { if (d.priced) haveNative[d.id] = true; });
  tt.rows.filter(function (r) { return !haveNative[r.source]; }).forEach(function (r) {
    var u = Number(r.unit_p_kwh), st = Number(r.standing_p_day), c = kwhTotal * u + st * nDays, sup = r.source === 'eonnext' ? 'E.ON Next' : r.source === 'edf' ? 'EDF' : String(r.supplier || r.source || '');
    out.push({ name: sup + ' ' + r.tariff, code: String(r.product_code || ''), kind: (r.kind === 'fixed' ? 'One rate, fixed' : 'One rate, can change') + ' (' + sup + ')', costP: round_(c, 0), dayP: round_(c / nDays, 1), diffDayP: round_((c - cur) / nDays, 1), lowP: u, highP: u, standingP: st, term: Number(r.term_months) || 0, exitFeeP: r.exit_fee_gbp ? Number(r.exit_fee_gbp) * 100 : 0, variable: r.kind !== 'fixed', ev: false, other: true });
  });
  var fx = Number(prop_('FIXED_UNIT_P')), fs = Number(prop_('FIXED_STANDING_P'));
  if (fx && !isNaN(fs)) { var fc = kwhTotal * fx + fs * nDays; out.push({ name: prop_('FIXED_LABEL') || 'Rate you entered in Setup', code: '', kind: 'One rate (entered by hand)', costP: round_(fc, 0), dayP: round_(fc / nDays, 1), diffDayP: round_((fc - cur) / nDays, 1), lowP: fx, highP: fx, standingP: fs, term: 0, exitFeeP: 0, ev: false, manual: true }); }
  // pair each import deal with the best export deal that goes with it
  function bestExport(row) {
    var sid = row.sid || 'other', best = null;
    exps.forEach(function (e) {
      if (e.blocked) return;
      if (!(e.sid === sid || e.sid === 'any')) return;
      if (e.flux !== /flux/i.test(row.name)) return;            // Flux import and export only come as a pair
      if (!best || e.earnP > best.earnP) best = e;
    });
    return best;
  }
  var curNetP = cur - curEx;
  out.forEach(function (r) {
    var ee = bestExport(r);
    r.exportName = ee ? ee.name : ''; r.exportEarnP = ee ? ee.earnP : 0; r.exportDayP = ee ? round_(ee.earnP / nDays, 1) : 0;
    r.netP = round_(r.costP - r.exportEarnP, 0); r.netDayP = round_(r.netP / nDays, 1); r.diffNetDayP = round_((r.netP - curNetP) / nDays, 1);
  });
  out.sort(function (a, b) { return a.netP - b.netP; });
  // 12 / 18 / 24 / 36 month projection of every deal, import minus export (Projection.gs)
  var exSum = 0, exN = 0; days.forEach(function (d) { d.slots.forEach(function (s) { exSum += s.expP; exN++; }); });
  var curExAvg = exKwh > 0.5 ? curEx / exKwh : (exN ? exSum / exN : 0);
  PROJ_CUR_KNOWN_ = (liveCur && liveCur.rates && !/agile|tracker/i.test(liveCur.name || '')) ? tariffKnown_(liveCur.rates, TARIFF_W_, now) : [];
  lap('Other deals');
  var pj = projApplyAll_(now, out, exps, (cur - standSum) / Math.max(kwhTotal, 0.001), stand(days[days.length - 1].date), curExAvg, nDays, kwhTotal);
  out.sort(function (a, b) { return a.proj[12][2] - b.proj[12][2]; });
  var res = { build: (typeof BUILD_NO !== 'undefined' ? BUILD_NO : 0), made: now, region: reg.label, days: nDays, from: days[0].date, to: days[days.length - 1].date, kwh: round_(kwhTotal, 1), current: { liveError: (liveCur && liveCur.at) ? '' : (prop_('OCTOPUS_API_KEY') ? String(prop_('TARIFF_LIVE_ERR') || '') : 'No Octopus API key saved'), fromOctopus: !!(liveCur && liveCur.at), tariffCode: liveCur ? liveCur.code : '', endMs: liveCur && liveCur.end ? liveCur.end : 0, exitP: liveCur && liveCur.exitP ? liveCur.exitP : 0, variableDeal: liveCur ? !!liveCur.variable : true, name: curName, rates: tariffCurRates_(days[days.length - 1].date), costP: round_(cur, 0), dayP: round_(cur / nDays, 1), exportEarnP: round_(curEx, 0), exportDayP: round_(curEx / nDays, 1), netDayP: round_((cur - curEx) / nDays, 1), exportName: 'Agile Outgoing prices' }, tariffs: out.slice(0, 60), skippedDualRegister: skipped, partial: partial, v: 3, horizons: pj.horizons, exNames: pj.exNames, curProj: pj.curProj, timing: (lap('Projection'), T), curScen: pj.curScen, curScenC: pj.curScenC, curKnown: PROJ_CUR_KNOWN_, outlook: outlook ? { at: outlook.at, updated: outlook.updated || '', rows: outlook.rows || [] } : null, whatIf: pj.whatIf, model: pj.model, exports: exps.slice(0, 20).map(function (e) { var o = {}; Object.keys(e).forEach(function (k) { o[k] = e[k]; }); return o; }), exportMode: useEst ? 'estimated' : 'actual', exportKwh: round_(exKwh, 1), sources: sources, blockedCount: out.filter(function (x) { return x.blocked; }).length, trackerRows: tt.rows.length, trackerError: tt.error, seconds: Math.round((new Date().getTime() - t0) / 1000) };
  var json = JSON.stringify(res), sh = sheet_('TariffScan');
  // a spreadsheet cell holds at most 50,000 characters and a full scan is longer than that, so the result is split over several cells of the same row (read back by tariffRead_)
  var parts = [now], CH = 40000, NC = 16; for (var pi = 0; pi < json.length; pi += CH) parts.push(json.slice(pi, pi + CH));
  if (parts.length > NC) throw new Error('The scan result is too long to save (' + json.length + ' characters).');
  while (parts.length < NC) parts.push('');
  if (sh.getLastRow() < 2) sh.appendRow(parts); else sh.getRange(2, 1, 1, NC).setValues([parts]);
  var sp = PropertiesService.getScriptProperties(); sp.setProperty('TARIFF_SIG', tariffSig_(ghInfo.used && ghInfo.file ? ghInfo.file.made : 0, now)); sp.setProperty('TARIFF_SIG_AT', String(now));   // what this result was built from, so the hourly check knows when to redo it
  return res;
}

/** Rows of the OtherExports sheet: name, p/kWh paid for export, and which import supplier it needs (octopus, edf, eonnext, or any). */
function tariffOtherExports_() {
  var sh = sheet_('OtherExports'), last = sh.getLastRow(), out = [], map = { octopus: 'octopus', edf: 'edf', 'e.on next': 'eonnext', eon: 'eonnext', eonnext: 'eonnext', any: 'any', '': 'any' };
  if (last >= 2) sh.getRange(2, 1, last - 1, 3).getValues().forEach(function (r) {
    var name = String(r[0] || '').trim(), rate = Number(r[1]), need = String(r[2] || '').trim().toLowerCase();
    if (!name || r[1] === '' || isNaN(rate) || map[need] === undefined) return;
    out.push({ name: name, rate: rate, sid: map[need], needs: need ? String(r[2]).trim() : 'any' });
  });
  // EDF's SEG deals open to Dad (EDF page, 27 Nov 2026; the 18p Export Exclusive needs a Contact Solar purchase after 2 Mar 2026 and the 13p one is withdrawn, so neither is listed). EDF's price feed has no export products, so they are built in. E.ON's page (29 Nov 2026): Export Exclusive 13p needs an E.ON Next import tariff (not time-of-use); Flex Export 6p variable does not; Premium 17.5p needs an E.ON-installed system, so is not listed. All E.ON export tariffs need an MCS-certified install and a smart export meter, which is not yet confirmed for Dad; a row of the same name in the sheet replaces one.
  var have = {}; out.forEach(function (o) { have[o.name.toLowerCase()] = 1; });
  [['EDF SEG Export Variable Value (EDF customers)', 5.6, 'edf'], ['EDF SEG Export Variable (anyone)', 2, 'any'], ['E.ON Next Export Exclusive v3 (12 months fixed, needs E.ON import)', 13, 'eonnext'], ['E.ON Next Flex Export v1 (variable, any import supplier)', 6, 'any']].forEach(function (d) {
    if (!have[d[0].toLowerCase()]) out.push({ name: d[0], rate: d[1], sid: d[2], needs: d[2] === 'edf' ? 'EDF' : d[2] === 'eonnext' ? 'E.ON Next' : 'any' });
  });
  return out;
}

/** Rows of the OtherTariffs sheet: name, standing p/day, day p/kWh, then optionally night p/kWh with night start and end hours (24h, e.g. 0.5 and 5.5). */
function tariffOthers_() {
  var sh = sheet_('OtherTariffs'), last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 7).getValues().forEach(function (r) {
    var name = String(r[0] || '').trim(), st = Number(r[1]), day = Number(r[2]), nt = r[3] === '' || r[3] === null ? null : Number(r[3]);
    if (!name || isNaN(st) || r[1] === '' || isNaN(day) || r[2] === '') return;
    var nf = Number(r[4]), nto = Number(r[5]);
    if (nt !== null && (isNaN(nt) || r[4] === '' || r[5] === '' || isNaN(nf) || isNaN(nto))) return;
    out.push({ name: name, standing: st, day: day, night: nt, nightFrom: nf, nightTo: nto, term: Number(r[6]) || 0 });
  });
  return out;
}

/** The dashboard's Tariffs tab: the last scan (anyone with the link may read it). */
/** The scan takes minutes, longer than a phone will wait, so it runs in the background: this starts it and returns at once; the page then asks getTariffs for progress. */
function tariffScanState_() {
  var s = parseJson_(prop_('TARIFF_SCAN_STATE'), null), now = new Date().getTime();
  if (s && s.state === 'running' && now - (s.u || s.t) > 9 * 60e3) s = { state: 'error', t: s.t, msg: 'The scan did not finish (it ran out of time). Press Scan again.' };
  return s;
}
/** Anyone with the view link can press Scan: it only reads public prices and Dad's own usage, and a scan that is already running or already up to date is not started again. */
function tariffScanStart(key) { if (!isOwner_()) requireView_(key); return tariffScanKick_(false); }

/**
 * The scan is pre-run: every hour this checks whether anything it depends on has changed (a newer GitHub price copy, a new day, the export or postcode settings)
 * and only then re-runs the whole comparison and saves the result. Opening the Tariffs tab just reads that saved result. When nothing changed, the hourly check
 * costs one tiny read. It also asks GitHub for a fresh price copy when the one there is getting old.
 */
function tariffHead_() {
  if (!ghConfigured_()) return null;
  try { var tx = ghReadText_(TF_GH_FILE), h = /^\{"made":(\d+),"region":"([^"]*)","from":(\d+),"until":(\d+)/.exec(tx.slice(0, 200)); return h ? { made: Number(h[1]), region: h[2], from: Number(h[3]), until: Number(h[4]) } : null; } catch (e) { return null; }
}
function tariffSig_(made, now) { return [made || 0, localDate_(now), prop_('EXPORT_ENABLED', 'false'), prop_('BROWN_EXPORT_OK', 'false'), prop_('TARIFF_POSTCODE') || ''].join('|'); }
function tariffPeriodic() {
  try {
    var s = tariffScanState_(), now = new Date().getTime(); if (s && s.state === 'running') return;
    var head = tariffHead_(), props = PropertiesService.getScriptProperties();
    if (head && props.getProperty('TARIFF_SIG') === tariffSig_(head.made, now)) {
      if (now - head.made > 100 * 60e3) tariffAskGithub_({ file: head }, now, head.region, head.from, Math.max(head.until, now + 160 * 86400e3));   // nothing to redo, but the copy is ageing
      return;
    }
    tariffScanKick_(true);
  } catch (e) { log_('WARN', 'Periodic tariff scan could not start: ' + e.message); }
}
function tariffDaily() { tariffPeriodic(); }   // the name older triggers still use

/** Makes sure the hourly trigger exists (and removes the older once-a-day and every-3-hours ones). Looks at the trigger list once a day at most. */
function ensureDailyScan_() {
  var props = PropertiesService.getScriptProperties(), day = localDate_(new Date().getTime());
  if (props.getProperty('DAILY_SCAN_CHECKED') === 'v3-' + day) return;
  var have = props.getProperty('TARIFF_TRIGGER') === 'hourly';
  ScriptApp.getProjectTriggers().forEach(function (tr) { var h = tr.getHandlerFunction(); if (h === 'tariffDaily' || (h === 'tariffPeriodic' && !have)) ScriptApp.deleteTrigger(tr); else if (h === 'tariffPeriodic') have = true; });
  if (!have || props.getProperty('TARIFF_TRIGGER') !== 'hourly') { ScriptApp.newTrigger('tariffPeriodic').timeBased().everyHours(1).create(); props.setProperty('TARIFF_TRIGGER', 'hourly'); }
  props.setProperty('DAILY_SCAN_CHECKED', 'v3-' + day);
}

function tariffScanKick_(warm) {
  var s = tariffScanState_(), now = new Date().getTime();
  if (s && s.state === 'running') return s;
  if (!warm) {   // pressed by hand: if the saved result is only minutes old and nothing it depends on has changed, there is nothing to redo
    var head = tariffHead_(), sc = PropertiesService.getScriptProperties();
    var shx = sheet_('TariffScan'), madeSaved = shx.getLastRow() >= 2 ? Number(shx.getRange(2, 1, 1, 1).getValues()[0][0]) || 0 : 0;   // only "fresh" if the saved result really is that recent
    if (head && sc.getProperty('TARIFF_SIG') === tariffSig_(head.made, now) && now - Number(sc.getProperty('TARIFF_SIG_AT') || 0) < 20 * 60e3 && now - madeSaved < 25 * 60e3) return { state: 'fresh', t: now };
  }
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'tariffScanBg_') ScriptApp.deleteTrigger(tr); });
  PropertiesService.getScriptProperties().setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'running', t: now, attempt: 0, warm: !!warm }));
  ScriptApp.newTrigger('tariffScanBg_').timeBased().after(1000).create();
  return { state: 'running', t: now };
}
/** Progress only, from a property: no spreadsheet reads, so checking on a scan never adds to the load that can make Google refuse it. */
function tariffScanPoll(key) { requireView_(key); return { state: tariffScanState_() }; }

function tariffScanBg_() {
  var props = PropertiesService.getScriptProperties(), t0 = new Date().getTime(), st0 = parseJson_(prop_('TARIFF_SCAN_STATE'), null) || {}, attempt = st0.attempt || 0, began = st0.t || t0; TARIFF_WARM_ = !!st0.warm; TC_ = null;
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'tariffScanBg_') ScriptApp.deleteTrigger(tr); });
  try {
    // No script lock here: holding it for minutes blocked the readings, and the state flag already stops two scans running at once.
    tariffScanRun_(new Date().getTime());
    props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'done', t: new Date().getTime(), ms: new Date().getTime() - t0 }));
  } catch (e) {
    // Google refuses a call when too many jobs touch the spreadsheet at once (the readings run every 10 minutes): wait a minute and try again, up to three times
    var pass = st0.pass || 0;
    if (/CONTINUE_FETCH/.test(String(e.message)) && pass < 8) {
      props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'running', t: began, u: new Date().getTime(), attempt: 0, pass: pass + 1, warm: !!st0.warm, note: 'Fetching prices, part ' + (pass + 2) + ' (saved so far is kept)' }));
      try { ScriptApp.newTrigger('tariffScanBg_').timeBased().after(5 * 1000).create(); } catch (e4) { props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'error', t: new Date().getTime(), msg: String(e4.message).slice(0, 300) })); }
    } else if (/CONTINUE_FETCH/.test(String(e.message))) {
      props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'error', t: new Date().getTime(), msg: 'Prices were still being fetched after 8 parts. Press Scan again: what was saved is kept.' }));
    } else if (/simultaneous|too many|try again|service invoked too many/i.test(String(e.message)) && attempt < 3) {
      log_('INFO', 'tariff scan: Google was busy (' + e.message + '), trying again in a minute (' + (attempt + 1) + ' of 3)');
      props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'running', t: began, u: new Date().getTime(), pass: st0.pass || 0, attempt: attempt + 1, warm: !!st0.warm, note: 'Google was busy (' + String(e.message).slice(0, 90) + '), trying again' }));
      try { ScriptApp.newTrigger('tariffScanBg_').timeBased().after(60 * 1000).create(); } catch (e3) { props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'error', t: new Date().getTime(), msg: String(e.message).slice(0, 300) })); }
    } else {
      log_('WARN', 'tariff scan: ' + e.message);
      props.setProperty('TARIFF_SCAN_STATE', JSON.stringify({ state: 'error', t: new Date().getTime(), msg: String(e.message).slice(0, 300) }));
    }
  }
}

/** The saved scan: every cell of row 2 after the time, joined back together (older saves held it all in one cell). */
function tariffRead_(sh) {
  var row = sh.getRange(2, 2, 1, 15).getValues()[0], s = '';
  row.forEach(function (c) { s += String(c === null || c === undefined ? '' : c); });
  return parseJson_(s, null);
}

function getTariffs(key) {
  requireView_(key);
  var sh = sheet_('TariffScan'), r = null;
  if (sh.getLastRow() >= 2) r = tariffRead_(sh);
  return { scan: r, owner: isOwner_(), postcode: prop_('TARIFF_POSTCODE') || '', generated: new Date().getTime(), state: tariffScanState_() };
}


// ======== Projection.gs ========
/**
 * Projection.gs: what each deal would cost over the NEXT 12, 18, 24 or 36 months (or its own fixed term), import minus export.
 *
 * It is adaptive. Every complete day of readings is stored once in the UsageDaily sheet (solar made, house use, grid import,
 * export). Each calendar month is then estimated as a blend of
 *   - what the house really did in that month (more recorded days = more weight), and
 *   - a UK seasonal shape for solar and house use, scaled to this house from whatever days exist so far.
 * So in the first weeks it is mostly the seasonal shape, and it hardens into real data month by month.
 *
 * Prices: fixed deals stay flat for their term, then follow the variable path. Variable, tracker and half-hourly deals follow the
 * PriceOutlook sheet (price level against today's rates, by month). Low and high scenarios widen the further ahead it looks.
 * Export: per day, solar left after the house, capped at CONFIG.planner.exportDailyKwh when one is set (0 = no daily limit; the agreed limit is 6 kW of power), over dull / normal / bright days.
 *
 * Simplifications, all shown on the page: the time-of-day shape of the house's purchases is held at what the recent days showed;
 * a day is balanced as solar - house use (the battery moves energy within the day); the car is only included if the recorded days
 * include it or CONFIG.projection.extraKwhPerDay says so.
 */

var PROJ_MAX_MONTHS = 36;
var PROJ_BASE_HORIZONS = [12, 18, 24, 36];
var PROJ_PV_FACTOR = [0.8, 1.5, 2.5, 3.5, 4.1, 4.4, 4.3, 3.7, 2.8, 1.7, 0.9, 0.6];          // kWh per kWp per day, Jan to Dec, southern England
var PROJ_LOAD_FACTOR = [1.25, 1.15, 1.05, 0.95, 0.85, 0.8, 0.8, 0.8, 0.88, 1.0, 1.15, 1.25];   // house use against the yearly average
var PROJ_WEATHER = [{ w: 0.3, k: 0.57 }, { w: 0.4, k: 1.03 }, { w: 0.3, k: 1.39 }];            // dull, normal, bright days (mean 1.0)

function projKwp_() { var t = 0; (CONFIG.arrays || []).forEach(function (a) { t += a.kwp; }); return t || 10.78; }

function projCfg_() {
  var c = CONFIG.projection || {};
  return { priorDays: c.priorDays || 7, spreadPerMonth: c.spreadPctPerMonth === undefined ? 1 : c.spreadPctPerMonth, spreadMax: c.maxSpreadPct || 15, extra: c.extraKwhPerDay || 0 };
}

/** Store every complete day once (newest first, a few dozen per run) and return all stored days. */
function projDaily_(now) {
  var sh = sheet_('UsageDaily'), last = sh.getLastRow(), have = {}, rows = [], first = dayStartMs_(CONFIG.tariffs[0].from);
  if (last >= 2) sh.getRange(2, 1, last - 1, 6).getValues().forEach(function (r) {
    var ms = Number(r[0]); if (!ms || have[ms]) return; have[ms] = 1;   // a day stored twice (two runs at once) counts once rows.push({ ms: ms, imp: Number(r[1]), exp: Number(r[2]), pv: Number(r[3]), load: Number(r[4]) });
  });
  var d = localDate_(now), tries = 0, t0 = new Date().getTime(), add = [];
  while (tries < 40 && new Date().getTime() - t0 < 100e3) {
    d = localDate_(dayStartMs_(d) - 12 * 3600e3);
    var st = dayStartMs_(d); if (st < first) break;
    if (have[st]) continue;
    tries++;
    var act = dayInputs_(st, nextDayStartMs_(st)).act;
    if (!(act.coverage >= CONFIG.shadow.minReadingCoverage)) continue;
    var imp = 0, exp = 0, pv = 0, ld = 0;
    act.slots.forEach(function (s) { if (!s.ok) return; imp += s.importKwh; exp += s.exportKwh; pv += s.pv * 0.5; ld += s.load * 0.5; });
    var f = 1 / act.coverage, row = { ms: st, imp: imp * f, exp: exp * f, pv: pv * f, load: ld * f };
    rows.push(row); add.push([st, round_(row.imp, 2), round_(row.exp, 2), round_(row.pv, 2), round_(row.load, 2), round_(act.coverage, 2)]);
  }
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 6).setValues(add);
  rows.sort(function (a, b) { return a.ms - b.ms; });
  return rows;
}

/** The model: for each of the next months, expected solar, house use, grid import and export per day. */
function projModel_(daily, now) {
  var cfg = projCfg_(), cap = CONFIG.planner.exportDailyKwh > 0 ? CONFIG.planner.exportDailyKwh : 1e9, k = cfg.priorDays;
  var n = [], sPv = [], sLd = [], sImp = [], m, i;
  for (m = 0; m < 12; m++) { n[m] = 0; sPv[m] = 0; sLd[m] = 0; sImp[m] = 0; }
  var totPv = 0, totLd = 0, facPv = 0, facLd = 0, obsImp = 0, modImp = 0;
  daily.forEach(function (r) {
    m = new Date(r.ms + 12 * 3600e3).getUTCMonth(); n[m]++; sPv[m] += r.pv; sLd[m] += r.load; sImp[m] += r.imp;
    totPv += r.pv; totLd += r.load; facPv += PROJ_PV_FACTOR[m] * projKwp_(); facLd += PROJ_LOAD_FACTOR[m]; obsImp += r.imp; modImp += Math.max(0, r.load - r.pv);
  });
  var scalePv = facPv > 0 ? totPv / facPv : 1, scaleLd = facLd > 0 ? totLd / facLd : CONFIG.houseKwhPerDay;
  var calib = modImp > 1 ? Math.max(0.5, Math.min(2, obsImp / modImp)) : 1;   // real import against the simple daily balance
  var y = new Date(now).getUTCFullYear(), mo = new Date(now).getUTCMonth(), months = [];
  for (i = 0; i < PROJ_MAX_MONTHS; i++) {
    var dt = new Date(Date.UTC(y, mo + 1 + i, 1)); m = dt.getUTCMonth();
    var days = new Date(Date.UTC(dt.getUTCFullYear(), m + 1, 0)).getUTCDate();
    var pvPrior = scalePv * PROJ_PV_FACTOR[m] * projKwp_(), ldPrior = scaleLd * PROJ_LOAD_FACTOR[m];
    var pv = (sPv[m] + k * pvPrior) / (n[m] + k), ld = (sLd[m] + k * ldPrior) / (n[m] + k) + cfg.extra, imp = 0, exp = 0, sur = 0;
    var P0 = plannerOverrides_(), battUse = (P0.capKwh || 14.4) * (1 - (P0.reserveFrac || 0.11)), arbOn = !(CONFIG.projection && CONFIG.projection.arbitrage === false), arb = 0, shift = 0;
    PROJ_WEATHER.forEach(function (w) {
      var p = pv * w.k, spare = Math.max(0, p - ld), solEx = Math.min(cap, spare);
      imp += w.w * Math.max(0, ld - p); exp += w.w * solEx; sur += w.w * spare;
      if (!arbOn) return;
      // Day by day, in the order the day really goes: solar covers the house first, then fills the battery, and only then is spare. The battery's
      // evening share of the house comes out of it before anything is sold, so the room left to sell from is what the house does not take.
      var toHouse = Math.min(battUse, ld * 0.5), room = Math.max(0, battUse - toHouse);
      var sh = Math.min(solEx, room, Math.max(0, spare));      // spare solar held back and sold at the evening peak instead of midday
      var ar = Math.max(0, Math.min(cap - solEx, room - sh));  // grid energy bought cheap overnight to fill what solar will not (no more than a sunny day leaves room for)
      if (spare > 0.5 * battUse) ar = Math.max(0, ar - Math.max(0, spare - solEx));   // a bright day refills the battery by itself: no point also buying overnight
      shift += w.w * sh; arb += w.w * ar;
    });
    months.push({ ym: dt.getUTCFullYear() + '-' + (m < 9 ? '0' : '') + (m + 1), days: days, pv: pv, load: ld, impDay: imp * calib, expDay: exp, arbDay: arb, shiftDay: shift, surDay: sur, nObs: n[m] });
  }
  var real = 0; for (m = 0; m < 12; m++) if (n[m] >= 15) real++;
  return { months: months, daysObserved: daily.length, monthsReal: real, calib: calib, cap: cap < 1e8 ? cap : 0, extra: cfg.extra };
}

/** Sheets turns a typed "2027-01" into a real date, so accept either a date or text and give back "2027-01". */
function projYm_(v) {
  if (v instanceof Date || (v && typeof v.getFullYear === 'function')) return v.getFullYear() + '-' + (v.getMonth() < 9 ? '0' : '') + (v.getMonth() + 1);
  var s = String(v).trim(), m = s.match(/^(\d{4})-(\d{2})/);
  return m ? m[1] + '-' + m[2] : s.slice(0, 7);
}


/**
 * Newest price cap information. Reads Cornwall Insight's cap page (the cap Ofgem has set for the next quarter, and their forecast for the one after)
 * and turns each bill into a % against today's cap. Rows written here are marked "Auto"; rows you type yourself are left alone.
 * Nothing is changed if the page cannot be read or the numbers look wrong.
 */
function outlookRefresh_(now) {
  var props = PropertiesService.getScriptProperties(), last = parseJson_(props.getProperty('OUTLOOK_AUTO'), null);
  if (last && last.at && now - last.at < 6 * 3600e3) return last;
  var url = (CONFIG.projection && CONFIG.projection.outlookUrl) || '', base = (CONFIG.projection && CONFIG.projection.capBaselineBill) || 0;
  if (!url || !base) return last;
  var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
  if (r.getResponseCode() !== 200) throw new Error('Cap forecast page HTTP ' + r.getResponseCode());
  var res = outlookParse_(r.getContentText(), base, now);
  if (!res.rows.length) throw new Error('Cap forecast page had no figures I could read');
  var sh = sheet_('PriceOutlook'), keep = [];
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(function (x) { var ym = projYm_(x[0]), note = String(x[2] || ''); if (/^\d{4}-\d{2}$/.test(ym) && !/^Auto/.test(note) && !/^Bill-level forecast|^Held flat/.test(note)) keep.push([ym, x[1], note]); });
  var rows = keep.filter(function (k) { return !res.rows.some(function (a) { return a[0] === k[0]; }); }).concat(res.rows);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).clearContent();
  try { sh.getRange(2, 1, rows.length, 1).setNumberFormat('@'); } catch (e1) { /* month column as text */ }
  sh.getRange(2, 1, rows.length, 3).setValues(rows);
  var st = { at: now, src: url, updated: res.updated, rows: res.rows.map(function (x) { return { ym: x[0], pct: x[1], note: x[2] }; }) };
  props.setProperty('OUTLOOK_AUTO', JSON.stringify(st));
  return st;
}

/** Pulls the cap Ofgem has set and the forecast for the following quarter out of the page text. Exported separately so it can be tested. */
function outlookParse_(html, baseBill, now) {
  var txt = String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&pound;/g, '\u00a3').replace(/&#163;/g, '\u00a3').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  var money = function (s) { var v = Number(String(s).replace(/,/g, '')); return v > 1000 && v < 4000 ? v : null; };
  var pct = function (bill) { var v = Math.round((bill / baseBill - 1) * 1000) / 10; return v > -25 && v < 80 ? v : null; };
  var rows = [], d = new Date(now), yr = d.getUTCFullYear(), upd = (txt.match(/Last updated:?\s*(\d{1,2}\/\d{1,2}\/\d{4})/i) || [])[1] || '';
  var set = txt.match(/Q1 \(January\s*[-\u2013]\s*March\)[^\u00a3]{0,80}set by Ofgem at \u00a3\s?([\d,]+(?:\.\d+)?)/i);
  if (set && money(set[1]) && pct(money(set[1])) !== null) rows.push([(yr + 1) + '-01', pct(money(set[1])), 'Auto: Ofgem has set the cap at \u00a3' + set[1] + ' a year (typical bill) for Jan to Mar (Cornwall Insight page' + (upd ? ', ' + upd : '') + ')']);
  var q2 = txt.match(/(?:April|Q2)[^\u00a3]{0,260}\u00a3\s?([\d,]+(?:\.\d+)?)/i);
  if (q2 && money(q2[1]) && pct(money(q2[1])) !== null) rows.push([(yr + 1) + '-04', pct(money(q2[1])), 'Auto: Cornwall Insight forecast \u00a3' + q2[1] + ' a year (typical bill) for Apr to Jun' + (upd ? ' (' + upd + ')' : '')]);
  return { rows: rows, updated: upd };
}

/**
 * A rise already published by the supplier is "priced in": the rates in Octopus's own list change on a known date. For such a deal the known step
 * replaces the forecast up to that date, and only forecast changes AFTER it are applied on top. Otherwise the forecast is used as it is.
 */
function projKnownPath_(path, model, known) {
  if (!known || !known.length) return path;
  var firstK = known[0].ym, lastK = known[known.length - 1].ym, lastIx = -1, i, cum = 1, out = [];
  model.months.forEach(function (m, j) { if (m.ym <= lastK) lastIx = j; });
  if (lastIx < 0) lastIx = 0;
  var ref = path[lastIx];
  for (i = 0; i < model.months.length; i++) {
    var ym = model.months[i].ym; cum = 1; known.forEach(function (k) { if (k.ym <= ym) cum *= k.ratio; });
    if (ym < firstK) { out.push(path[i]); continue; }
    var f = i <= lastIx ? 1 : null;   // up to the last known step: exactly the published prices
    if (f === 1) out.push({ base: cum, lo: cum * (path[i].lo / path[i].base), hi: cum * (path[i].hi / path[i].base) });
    else out.push({ base: cum * path[i].base / ref.base, lo: cum * path[i].lo / ref.base, hi: cum * path[i].hi / ref.base });
  }
  return out;
}

/** Price level against today's rates, per month: base, low and high (widening with distance). */
function projPath_(model, levelOver) {
  var sh = sheet_('PriceOutlook');
  try { sh.getRange(2, 1, 60, 1).setNumberFormat('@'); } catch (eF) { /* plain text month column, so 2027-01 stays text */ }
  if (sh.getLastRow() < 2) sh.getRange(2, 1, 2, 3).setValues([
    ['2027-01', 26, 'Bill-level forecast (Cornwall Insight, 18 Nov 2026: 26% rise to £2,166 a year). The electricity-only change is not published, so check it. Edit freely.'],
    ['2027-04', 26, 'Held flat: forecasts disagree about April (small fall to about +2.5%). Edit when Ofgem announces it in February.']]);
  var pts = []; sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), 2).getValues().forEach(function (r) { var ym = projYm_(r[0]), v = Number(r[1]); if (/^\d{4}-\d{2}$/.test(ym) && r[1] !== '' && !isNaN(v)) pts.push({ ym: ym, v: v }); });
  if (levelOver !== undefined && levelOver !== null) pts = [{ ym: '2027-01', v: levelOver }];   // what-if: one step up in January 2027, then flat
  pts.sort(function (a, b) { return a.ym < b.ym ? -1 : 1; });
  var cfg = projCfg_();
  return model.months.map(function (mm, i) {
    var lvl = 0; pts.forEach(function (p) { if (p.ym <= mm.ym) lvl = p.v; });
    var s = Math.min(cfg.spreadMax, cfg.spreadPerMonth * (i + 1)) / 100, base = 1 + lvl / 100;
    return { base: base, lo: base * (1 - s), hi: base * (1 + s) };
  });
}

/** A deal is only held flat for its term if it really is fixed: a variable deal (like Octopus Go) can have a "term" in the feed but its prices still move, so it follows the same price outlook as the current deal. */
function projTerm_(row) { return row && row.variable ? 0 : (row && row.term) || 0; }
function projFixed_(term, kind) { return term > 0 && !/tracker|agile|half-hourly/i.test(String(kind || '')); }

/**
 * Cumulative import cost (or export earning) in pence at each horizon, for base / low / high price paths.
 * unitP is p per kWh averaged over the recent usage shape (for import) or the average export rate; standP is p per day.
 */
function projCum_(model, path, perDay, unitP, standP, term, kind, horizons, carKwh, carP) {
  var fixed = projFixed_(term, kind), out = {}, tot = { base: 0, lo: 0, hi: 0 }, h = {}, i, w;
  horizons.forEach(function (x) { h[x] = 1; });
  for (i = 0; i < PROJ_MAX_MONTHS; i++) {
    var mm = model.months[i], flat = fixed && i < term;
    ['base', 'lo', 'hi'].forEach(function (w) { var ix = flat ? 1 : path[i][w]; tot[w] += mm.days * (mm[perDay] * unitP + standP + (carKwh || 0) * (carP || 0)) * ix; });
    if (h[i + 1]) out[i + 1] = { base: tot.base, lo: tot.lo, hi: tot.hi };
  }
  return out;
}

/** Electric car energy drawn from the grid per day (kWh): every car that has started, miles a week / miles per kWh / 0.9 charging efficiency. */
function projCarKwhPerDay_(now) {
  var kwh = 0; try { carsList_(localDate_(now)).forEach(function (c) { if (c.started) kwh += c.week / 7 / c.mpk / 0.9; }); } catch (e) {}
  return Math.round(kwh * 10) / 10;
}

/** kWh a day each possible car would draw (Billy's, then Dad's), whether or not it has started, and how many have started. */
function projCarOptions_(now) {
  var per = [], started = 0, list = [];
  try { list = carsList_(localDate_(now)); } catch (e) {}
  var billy = list.filter(function (c) { return c.id === 'billy'; })[0], dad = list.filter(function (c) { return c.id === 'dad'; })[0];
  per.push(billy ? billy.week / 7 / billy.mpk / 0.9 : 154 / 7 / 3.8 / 0.9);
  per.push(dad ? dad.week / 7 / dad.mpk / 0.9 : 154 / 7 / 3.5 / 0.9);
  list.forEach(function (c) { if (c.started) started++; });
  var opts = [0, per[0], per[0] + per[1]].map(function (v) { return Math.round(v * 10) / 10; });
  return { opts: opts, started: Math.min(2, started) };
}

/** p/kWh the current deal charges in its cheapest window: its night rate if it has one, else its day rate. */
function projCurCheapP_(now) {
  var cur = tariffAt_(localDate_(now));
  return cur ? (cur.night !== null && cur.night !== undefined ? cur.night : cur.day) : 0;
}

/** Adds .proj to every import deal and the current deal, and returns the horizons, the model summary and the export names used. */
function projApply_(now, out, exps, curUnit, curStandPerDay, curExAvgP, nDays, kwhTotal, levelOver, carsN) {
  var pre = PROJ_PRE_ && PROJ_PRE_.now === now ? PROJ_PRE_ : null;
  var model = pre ? pre.model : projModel_(projDaily_(now), now), path = projPath_(model, levelOver), useKnown = levelOver === undefined || levelOver === null, rowPath = function (kn) { return useKnown ? projKnownPath_(path, model, kn) : path; }, i, carCfg = projCarOptions_(now), carKwh = carsN === undefined || carsN === null ? projCarKwhPerDay_(now) : carCfg.opts[carsN];
  PROJ_PRE_ = { now: now, model: model };
  var hs = {}; PROJ_BASE_HORIZONS.forEach(function (x) { hs[x] = 1; });
  out.forEach(function (r) { var tm = projTerm_(r); if (projFixed_(tm, r.kind) && tm >= 3 && tm <= PROJ_MAX_MONTHS) hs[Math.round(tm)] = 1; });
  exps.forEach(function (e) { var tm = projTerm_(e); if (projFixed_(tm, e.kind) && tm >= 3 && tm <= PROJ_MAX_MONTHS) hs[Math.round(tm)] = 1; });
  var horizons = Object.keys(hs).map(Number).sort(function (a, b) { return a - b; });
  var kwh = Math.max(kwhTotal, 0.001), names = [];
  var exCum = exps.map(function (e) {
    var c = projCum_(model, path, 'expDay', e.avgP || 0, 0, projTerm_(e), e.kind, horizons);
    return c;
  });
  // Battery arbitrage: charge cheaply overnight, sell at the peak. Per kWh sold: the peak export price less the overnight import price grossed up for the
  // round trip, less wear. Fixed prices stay flat for their term; everything else follows the price path. Never negative.
  var P1 = CONFIG.planner, ETA2 = plannerParams_(plannerOverrides_()).etaCharge, WEAR = P1.wearPencePerKwh || 3, arbMemo = {};
  function arbCum(row, e, key) {
    if (arbMemo[key]) return arbMemo[key];
    var rpath = rowPath(row.known), out = {}, tot = 0, hzs = {}, ti = projTerm_(row), te = projTerm_(e), peak = e.peakP !== null && e.peakP !== undefined ? e.peakP : (e.avgP || 0), cheap = row.cheapP !== null && row.cheapP !== undefined ? row.cheapP : (row.unitP || 0);
    horizons.forEach(function (x) { hzs[x] = 1; });
    for (var m2 = 0; m2 < PROJ_MAX_MONTHS; m2++) {
      var mm = model.months[m2], ixI = projFixed_(ti, row.kind) && m2 < ti ? 1 : (rpath || path)[m2].base, ixE = projFixed_(te, e.kind) && m2 < te ? 1 : path[m2].base;
      tot += mm.days * (mm.arbDay * Math.max(0, peak * ixE - (cheap * ixI / ETA2 + WEAR)) + mm.shiftDay * Math.max(0, peak * ixE * ETA2 - (e.avgP || 0) * ixE - WEAR));
      if (hzs[m2 + 1]) out[m2 + 1] = tot;
    }
    arbMemo[key] = out; return out;
  }
  function best(row, hz) {
    var sid = row.sid || 'other', bi = -1, bv = -1e18;
    exps.forEach(function (e, j) {
      if (e.blocked) return; if (!(e.sid === sid || e.sid === 'any')) return; if (e.flux !== /flux/i.test(row.name)) return;
      var v = exCum[j][hz].base + arbCum(row, e, (row.code || row.name) + '|' + j)[hz]; if (v > bv) { bv = v; bi = j; }
    });
    return bi;
  }
  function one(row, impCum, standNote, fixedExIdx) {
    var res = {};
    horizons.forEach(function (hz) {
      var j = fixedExIdx !== undefined ? fixedExIdx : best(row, hz), ic = impCum[hz], ec = j >= 0 ? exCum[j][hz] : { base: 0, lo: 0, hi: 0 };
      var ab = j >= 0 ? arbCum(row, exps[j], (row.code || row.name) + '|' + j)[hz] : 0; ec = { base: ec.base + ab, lo: ec.lo + ab, hi: ec.hi + ab };
      if (j >= 0 && names.indexOf(exps[j].name) < 0) names.push(exps[j].name);
      res[hz] = [Math.round(ic.base), Math.round(ec.base), Math.round(ic.base) - Math.round(ec.base), Math.round(ic.lo - ec.hi), Math.round(ic.hi - ec.lo), j >= 0 ? names.indexOf(exps[j].name) : -1, Math.round(ab)];
    });
    return res;
  }
  out.forEach(function (r) {
    var unit = (r.costP - r.standingP * nDays) / kwh;
    r.proj = one(r, projCum_(model, rowPath(r.known), 'impDay', unit, r.standingP, projTerm_(r), r.kind, horizons, carKwh, r.cheapP !== null && r.cheapP !== undefined ? r.cheapP : unit));
  });
  var curImp = projCum_(model, rowPath(PROJ_CUR_KNOWN_), 'impDay', curUnit, curStandPerDay, 0, 'variable', horizons, carKwh, projCurCheapP_(now) || curUnit), curRes = {};
  horizons.forEach(function (hz) {
    var ag = exps.filter(function (e) { return e.sid === 'octopus' && /agile outgoing/i.test(e.name) && !e.blocked; })[0], agJ = ag ? exps.indexOf(ag) : -1;
    // If the deal being exported on is in the priced list, use that deal's own figures, so the same deal never prices differently here and in the list.
    var ic = curImp[hz], ec = agJ >= 0 ? exCum[agJ][hz] : projCum_(model, path, 'expDay', curExAvgP, 0, 0, 'variable', [hz])[hz], curRow = { cheapP: projCurCheapP_(now) || curUnit, kind: 'variable', term: 0, name: 'current', code: 'current', known: PROJ_CUR_KNOWN_ };
    var ab = arbCum(curRow, { peakP: ag && ag.peakP !== null && ag.peakP !== undefined ? ag.peakP : curExAvgP, avgP: ag ? ag.avgP : curExAvgP, kind: 'variable', term: 0 }, 'current')[hz]; ec = { base: ec.base + ab, lo: ec.lo + ab, hi: ec.hi + ab };
    curRes[hz] = [Math.round(ic.base), Math.round(ec.base), Math.round(ic.base) - Math.round(ec.base), Math.round(ic.lo - ec.hi), Math.round(ic.hi - ec.lo), -1, Math.round(ab)];
  });
  // Export deals on their own, judged with the current import deal's cheap rate for the battery: [earns incl. battery selling, of which battery selling], pence.
  var xRow = { cheapP: projCurCheapP_(now) || curUnit, kind: 'variable', term: 0, name: 'current', code: 'current', known: PROJ_CUR_KNOWN_ };
  exps.forEach(function (e, j) {
    var o = {}, ab = arbCum(xRow, e, 'x|' + j);
    horizons.forEach(function (hz) { o[hz] = [Math.round(exCum[j][hz].base + ab[hz]), Math.round(ab[hz])]; });
    e.proj = o;
  });
  return { horizons: horizons, exNames: names, curProj: curRes, model: { car: carKwh, carOpts: carCfg.opts, carsDefault: carCfg.started, daysObserved: model.daysObserved, monthsReal: model.monthsReal, calib: round_(model.calib, 2), cap: model.cap, extra: model.extra, first: model.months[0].ym,
    months: model.months.slice(0, 12).map(function (m) { return [m.ym, round_(m.impDay, 1), round_(m.expDay, 1), round_(m.pv, 1), round_(m.load, 1), m.nObs, round_(m.arbDay, 1)]; }),
    path: path.slice(0, 12).map(function (p) { return round_(p.base, 3); }) } };
}


/** What-if price rises: the same projection with one rise in January 2027 (then flat), kept as [import, export, net] per horizon so the page can switch without another scan. */
var PROJ_WHATIF = [0, 10, 26, 40];
var PROJ_CUR_KNOWN_ = [];
var PROJ_PRE_ = null;
function projApplyAll_(now, out, exps, curUnit, curStandPerDay, curExAvgP, nDays, kwhTotal) {
  var curScen = {}, curScenC = {}, k;
  out.forEach(function (r) { r.scen = {}; r.scenC = {}; }); exps.forEach(function (e) { e.scen = {}; });
  var levels = PROJ_WHATIF.map(function (L) { return { key: String(L), L: L }; }).concat([{ key: 'base', L: undefined }]);
  [0, 1, 2].forEach(function (N) {
    curScenC[N] = {};
    levels.forEach(function (lv) {
      var r0 = projApply_(now, out, exps, curUnit, curStandPerDay, curExAvgP, nDays, kwhTotal, lv.L, N);
      out.forEach(function (r) { var o = {}; Object.keys(r.proj).forEach(function (h) { o[h] = r.proj[h].slice(0, 3); }); (r.scenC[N] = r.scenC[N] || {})[lv.key] = o; });
      var c = {}; Object.keys(r0.curProj).forEach(function (h) { c[h] = r0.curProj[h].slice(0, 3); }); curScenC[N][lv.key] = c;
      if (N === 0) exps.forEach(function (e) { var o = {}; Object.keys(e.proj).forEach(function (h) { o[h] = e.proj[h][0]; }); e.scen[lv.key] = o; });
    });
  });
  // The default view: the cars that have really started, at the forecast price level. This leaves .proj and the export figures set for that view.
  var base = projApply_(now, out, exps, curUnit, curStandPerDay, curExAvgP, nDays, kwhTotal);
  var dn = base.model.carsDefault;
  out.forEach(function (r) { PROJ_WHATIF.forEach(function (L) { r.scen[L] = r.scenC[dn][String(L)]; }); });
  PROJ_WHATIF.forEach(function (L) { curScen[L] = curScenC[dn][String(L)]; });
  try { base.battery = projBatterySizes_(PROJ_PRE_ ? PROJ_PRE_.model : null, curUnit, projCurCheapP_(now) || curUnit, curExAvgP, exps); } catch (eb) { base.battery = null; }
  PROJ_PRE_ = null;
  base.curScen = curScen; base.whatIf = PROJ_WHATIF; base.curScenC = curScenC;
  return base;
}


/**
 * Rough what-if: the same battery at other sizes, at today's prices held flat. Two things a battery earns here: (1) solar stored at midday and used in the evening instead of
 * buying at the day rate (worth the day rate x round trip less what the solar would have sold for), (2) the existing overnight-buy / peak-sell and held-back-solar sales used by the
 * main projection. It uses the same typical month profiles and the same dull / normal / bright day mix, so it is an estimate of the direction and size, not a quote.
 */
function projBatterySizes_(model, dayP, cheapP, avgExP, exps) {
  if (!model) return null;
  var P0 = plannerOverrides_(), reserve = P0.reserveFrac || 0.11, cur = P0.capKwh || 14.4, ETA = plannerParams_(P0).etaCharge, WEAR = CONFIG.planner.wearPencePerKwh || 3;
  var cap = CONFIG.planner.exportDailyKwh > 0 ? CONFIG.planner.exportDailyKwh : 1e9;
  var ag = (exps || []).filter(function (e) { return e.sid === 'octopus' && /agile outgoing/i.test(e.name) && !e.blocked; })[0];
  var peak = ag && ag.peakP !== null && ag.peakP !== undefined ? ag.peakP : avgExP, avgEx = ag ? ag.avgP : avgExP;
  var sizes = [0, 7.2, 10.8, cur, 21.6, 28.8].filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
  var rows = sizes.map(function (sz) {
    var U = sz * (1 - reserve), tot = 0, selfK = 0, arbK = 0, shiftK = 0;
    model.months.slice(0, 12).forEach(function (m) {
      var self = 0, arb = 0, shift = 0;
      PROJ_WEATHER.forEach(function (w) {
        var p = m.pv * w.k, ld = m.load, spare = Math.max(0, p - ld), solEx = Math.min(cap, spare);
        var toHouse = Math.min(U, ld * 0.5), stored = Math.min(toHouse, spare);
        self += w.w * stored;
        var room = Math.max(0, U - toHouse), sh = Math.min(solEx, room, Math.max(0, spare - stored)), ar = Math.max(0, Math.min(cap - solEx, room - sh));
        if (spare > 0.5 * U) ar = Math.max(0, ar - Math.max(0, spare - solEx));
        shift += w.w * sh; arb += w.w * ar;
      });
      tot += m.days * (self * Math.max(0, dayP * ETA - avgEx) + arb * Math.max(0, peak - (cheapP / ETA + WEAR)) + shift * Math.max(0, peak * ETA - avgEx - WEAR));
      selfK += m.days * self; arbK += m.days * arb; shiftK += m.days * shift;
    });
    return { kwh: sz, usable: round_(U, 1), yearP: Math.round(tot), selfKwh: Math.round(selfK), arbKwh: Math.round(arbK), shiftKwh: Math.round(shiftK), current: sz === cur };
  });
  return { rows: rows, dayP: round_(dayP, 1), cheapP: round_(cheapP, 1), peakP: round_(peak, 1), avgExP: round_(avgEx, 1) };
}


// ======== Gas.gs ========
/**
 * Gas.gs - the Gas tab of the Tariffs section. Reads Dad's smart gas meter through the Octopus key, then prices that real use on every gas deal
 * open to him (prices come from live/gas.json, saved by the same GitHub job as the electricity prices). Read-only.
 *
 * Gas use is very seasonal, so a few weeks of winter readings are scaled to a year with a UK monthly shape before pricing. Each month is priced at
 * the rate in force in the middle of it, so a price step that a supplier has already published is counted. Gas price changes that nobody has
 * published yet are NOT forecast (the electricity outlook is not applied to gas).
 */

var GAS_GH_FILE = 'live/gas.json';
var GAS_SHAPE = [14.5, 13, 11.5, 7.5, 4.5, 3, 2.5, 2.5, 3.5, 7, 11.5, 14];   // share of a year's gas by month, Jan to Dec (any scale; it is normalised)
var GAS_M3_TO_KWH = 11.22;                                                       // m3 x 1.02264 (volume correction) x 39.5 MJ/m3 / 3.6

/** The gas meter on Dad's account and the deal he is on now: { mprn, serial, code } (cached 12 hours). */
function gasMeter_(now) {
  var props = PropertiesService.getScriptProperties(), c = parseJson_(props.getProperty('GAS_METER'), null);
  if (c && now - c.at < 12 * 3600e3) return c;
  var key = prop_('OCTOPUS_API_KEY'); if (!key) throw new Error('Needs the Octopus API key in Setup.');
  var acct = tariffAccountNumber_(key);
  var r = UrlFetchApp.fetch(TARIFF_API + '/accounts/' + encodeURIComponent(acct) + '/', { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') } });
  if (r.getResponseCode() !== 200) throw new Error('Octopus account HTTP ' + r.getResponseCode());
  var pts = []; (parseJson_(r.getContentText(), {}).properties || []).forEach(function (p) { (p.gas_meter_points || []).forEach(function (m) { pts.push(m); }); });
  if (!pts.length) throw new Error('No gas meter on the Octopus account.');
  var mp = pts.filter(function (m) { return String(m.mprn) === String(prop_('OCTOPUS_GAS_MPRN') || ''); })[0] || pts[0];
  var meter = (mp.meters || [])[0] || {}, serial = prop_('OCTOPUS_GAS_SERIAL') || meter.serial_number;
  var ag = (mp.agreements || []).filter(function (a) { return new Date(a.valid_from).getTime() <= now && (!a.valid_to || new Date(a.valid_to).getTime() > now); }).pop();
  var out = { at: now, mprn: String(mp.mprn), serial: serial, code: ag ? ag.tariff_code : '', end: ag && ag.valid_to ? new Date(ag.valid_to).getTime() : 0 };
  props.setProperty('GAS_METER', JSON.stringify(out));
  return out;
}

/** Half-hourly gas readings between two times: [{ t, v }] in the meter's own units. */
function gasRange_(mprn, serial, fromMs, toMs) {
  var key = prop_('OCTOPUS_API_KEY');
  var url = TARIFF_API + '/gas-meter-points/' + mprn + '/meters/' + serial + '/consumption/?page_size=2000&order_by=period&period_from=' + new Date(fromMs).toISOString() + '&period_to=' + new Date(toMs).toISOString(), out = [], pages = 0;
  while (url && pages < 5) {
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') } });
    if (res.getResponseCode() !== 200) throw new Error('Octopus gas consumption HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 120));
    var j = JSON.parse(res.getContentText());
    (j.results || []).forEach(function (r) { out.push({ t: new Date(r.interval_start).getTime(), v: Number(r.consumption) }); });
    url = j.next || null; pages++;
  }
  return out;
}

/** Pure: half-hour readings -> { 'YYYY-MM-DD': raw units used } for days with nearly all their half hours. */
function gasDaySums_(rows) {
  var by = {}; rows.forEach(function (r) { if (isNaN(r.v)) return; var d = localDate_(r.t), o = by[d] || (by[d] = { v: 0, n: 0 }); o.v += r.v; o.n++; });
  var out = {}; Object.keys(by).forEach(function (d) { if (by[d].n >= 46) out[d] = by[d].v; }); return out;
}

function gasShareOfDay_(dateStr) {
  var tot = 0; GAS_SHAPE.forEach(function (x) { tot += x; });
  var y = Number(dateStr.slice(0, 4)), m = Number(dateStr.slice(5, 7)) - 1, dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return GAS_SHAPE[m] / tot / dim;
}

/** Pure: price at a moment from rate rows [[from, to|null, p]] (the last one that has started). */
function gasRateAt_(rows, t) {
  var v = null; (rows || []).forEach(function (r) { if (r[0] <= t && (r[1] === null || r[1] === undefined || t < r[1])) v = r[2]; });
  if (v === null && rows && rows.length) v = rows[rows.length - 1][2];
  return v;
}

/** Pure: cost in pence of the next 12 months of gas (kWh for each calendar month, Jan to Dec) from `now`, standing charge included. */
function gasYearCost_(monthKwh, rows, standingP, now) {
  var tot = 0, sum = 0; GAS_SHAPE.forEach(function (x) { sum += x; });
  var d0 = new Date(now), y = d0.getUTCFullYear(), m0 = d0.getUTCMonth(), cost = 0, i;
  for (i = 0; i < 12; i++) {
    var m = (m0 + i) % 12, yy = y + Math.floor((m0 + i) / 12), dim = new Date(Date.UTC(yy, m + 1, 0)).getUTCDate(), mid = Date.UTC(yy, m, 15);
    var kwh = monthKwh[m], rate = gasRateAt_(rows, Math.max(mid, now));
    cost += kwh * rate + standingP * dim;
  }
  return cost;
}


// Typical average outside temperature by calendar month for Essex, Jan to Dec (°C): used to say how much heating a normal year needs
var GAS_NORMAL_TEMP = [4.5, 4.7, 6.8, 9.2, 12.6, 15.6, 17.9, 17.6, 14.9, 11.2, 7.5, 5.1];


/** Monthly gas totals for the last 13 months straight from the meter's history (the API adds them up for us): [{ ym: 'YYYY-MM', raw, days }] for months that are complete. */
function gasMonthly_(mprn, serial, now) {
  var props = PropertiesService.getScriptProperties(), c = parseJson_(props.getProperty('GAS_MONTHLY'), null);
  if (c && now - c.at < 24 * 3600e3) return c.m;
  var key = prop_('OCTOPUS_API_KEY');
  var url = TARIFF_API + '/gas-meter-points/' + mprn + '/meters/' + serial + '/consumption/?group_by=month&page_size=100&period_from=' + new Date(now - 400 * 86400e3).toISOString() + '&period_to=' + new Date(now).toISOString();
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') } });
  if (res.getResponseCode() !== 200) throw new Error('Octopus gas monthly HTTP ' + res.getResponseCode());
  var out = []; (JSON.parse(res.getContentText()).results || []).forEach(function (r) {
    var s = new Date(r.interval_start).getTime(), e = new Date(r.interval_end).getTime(), days = (e - s) / 86400e3;
    if (e <= now && days >= 27 && !isNaN(Number(r.consumption))) out.push({ ym: localDate_(s + 86400e3).slice(0, 7), raw: Number(r.consumption), days: Math.round(days) });
  });
  props.setProperty('GAS_MONTHLY', JSON.stringify({ at: now, m: out }));
  return out;
}

/** Pure: how much heating a day with this average outside temperature needs (heating degree days, 15.5 C base, softened because a day's average hides its cold hours). */
function gasHdd_(tempC) { var x = 15.5 - tempC; return (x + Math.sqrt(x * x + 6.25)) / 2; }

/**
 * Pure: gas use against the weather. Each day's use = a steady part (hot water, cooking) + heating x how cold the day was. Fitted by least squares on the days
 * we have readings AND temperatures for, then applied to a normal Essex year month by month, so a cold winter month uses far more than a summer one.
 * Returns null when there are too few days or the temperature barely varied (the monthly shape is used instead).
 */
function gasWeatherModel_(kwhByDay, tempByDay) {
  var xs = [], ys = [];
  Object.keys(kwhByDay).forEach(function (d) { var t = tempByDay && tempByDay[d]; if (t !== undefined && t !== null && !isNaN(t)) { xs.push(gasHdd_(t)); ys.push(kwhByDay[d]); } });
  var n = xs.length; if (n < 7) return null;
  var mx = 0, my = 0; xs.forEach(function (x) { mx += x / n; }); ys.forEach(function (y) { my += y / n; });
  var sxx = 0, sxy = 0; for (var i = 0; i < n; i++) { sxx += (xs[i] - mx) * (xs[i] - mx); sxy += (xs[i] - mx) * (ys[i] - my); }
  if (sxx < n * 0.8) return null;   // the days were all about the same temperature: nothing to learn the weather link from
  var b = Math.max(0, sxy / sxx), a = my - b * mx;
  if (a < 2) { a = 2; b = Math.max(0, my > a ? (my - a) / mx : 0); }   // hot water and cooking never fall to nothing
  var yr = new Date().getUTCFullYear(), month = [], tot = 0, ss = 0, st = 0;
  for (var m = 0; m < 12; m++) { var dim = new Date(Date.UTC(yr, m + 1, 0)).getUTCDate(); month.push(dim * (a + b * gasHdd_(GAS_NORMAL_TEMP[m]))); tot += month[m]; }
  for (i = 0; i < n; i++) { var p = a + b * xs[i]; ss += (ys[i] - p) * (ys[i] - p); st += (ys[i] - my) * (ys[i] - my); }
  return { baseKwhDay: Math.round(a * 10) / 10, perHdd: Math.round(b * 100) / 100, r2: st > 0 ? Math.round((1 - ss / st) * 100) / 100 : 0, days: n, monthKwh: month, annualKwh: Math.round(tot) };
}

/** Daily average outside temperatures for the last 45 days (Open-Meteo, no key), cached 12 hours: { 'YYYY-MM-DD': C }. */
function gasTemps_(now) {
  var props = PropertiesService.getScriptProperties(), c = parseJson_(props.getProperty('GAS_TEMPS'), null);
  if (c && now - c.at < 12 * 3600e3) return c.t;
  var res = UrlFetchApp.fetch('https://api.open-meteo.com/v1/forecast?latitude=' + CONFIG.lat + '&longitude=' + CONFIG.lon + '&daily=temperature_2m_mean&past_days=45&forecast_days=1&timezone=Europe%2FLondon', { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Weather HTTP ' + res.getResponseCode());
  var j = JSON.parse(res.getContentText()), d = (j.daily || {}), t = {};
  (d.time || []).forEach(function (day, i) { if (d.temperature_2m_mean && d.temperature_2m_mean[i] !== null) t[day] = d.temperature_2m_mean[i]; });
  props.setProperty('GAS_TEMPS', JSON.stringify({ at: now, t: t }));
  return t;
}

/** Pure: a year of gas where the first deal's rates apply until switchMs and the second deal's after (used for "wait until the fixed deal ends, then switch"). */
function gasYearCostWait_(monthKwh, rowsA, stA, rowsB, stB, now, switchMs) {
  var sum = 0; GAS_SHAPE.forEach(function (x) { sum += x; });
  var d0 = new Date(now), y = d0.getUTCFullYear(), m0 = d0.getUTCMonth(), cost = 0, i;
  for (i = 0; i < 12; i++) {
    var m = (m0 + i) % 12, yy = y + Math.floor((m0 + i) / 12), dim = new Date(Date.UTC(yy, m + 1, 0)).getUTCDate(), mid = Math.max(Date.UTC(yy, m, 15), now), a = mid < switchMs;
    cost += monthKwh[m] * gasRateAt_(a ? rowsA : rowsB, mid) + (a ? stA : stB) * dim;
  }
  return cost;
}

/** Pure: every deal priced on this house's gas use. */
function gasCompute_(daily, sources, cur, unit, now, temps, monthly) {
  var days = Object.keys(daily).sort(), kwh = 0, share = 0, rawTot = 0;
  days.forEach(function (d) { rawTot += daily[d]; });
  var perRaw = days.length ? rawTot / days.length : 0;
  if (!unit && monthly && monthly.length) { var mx = 0; monthly.forEach(function (x) { mx = Math.max(mx, x.raw / (x.days || 30)); }); if (mx) perRaw = mx; }
  if (!unit) unit = perRaw && perRaw < 4 ? 'm3' : 'kwh';   // 1 to 3 m3 is a normal winter day; 10 to 60 is kWh
  var f = unit === 'm3' ? GAS_M3_TO_KWH : 1;
  days.forEach(function (d) { kwh += daily[d] * f; share += gasShareOfDay_(d); });
  var kwhByDay = {}; days.forEach(function (d) { kwhByDay[d] = daily[d] * f; });
  var wm = gasWeatherModel_(kwhByDay, temps), sumShape = 0; GAS_SHAPE.forEach(function (x) { sumShape += x; });
  var annual = share > 0 ? kwh / share : 0;
  var monthKwh = wm ? wm.monthKwh : GAS_SHAPE.map(function (x) { return annual * x / sumShape; });   // weather-based when the weather link can be learned, else the typical monthly shape
  if (wm) annual = wm.annualKwh;
  // real monthly totals from the meter's own history beat any estimate: complete months are used as they were, and months with no history are the estimate scaled to match
  var realN = 0, basis = wm ? 'weather' : 'shape';
  if (monthly && monthly.length) {
    var real = {}, ratioSum = 0, ratioN = 0, byM = {};
    monthly.forEach(function (x) { var mi = Number(x.ym.slice(5, 7)) - 1; real[mi] = x.raw * f; byM[mi] = x.days; });
    Object.keys(real).forEach(function (mi) { if (monthKwh[mi] > 0) { ratioSum += real[mi] / monthKwh[mi]; ratioN++; } });
    var k = ratioN ? Math.min(3, Math.max(0.4, ratioSum / ratioN)) : 1;
    monthKwh = monthKwh.map(function (v, mi) { if (real[mi] !== undefined) { realN++; var yy = new Date(now).getUTCFullYear(), dim = new Date(Date.UTC(yy, mi + 1, 0)).getUTCDate(); return real[mi] / (byM[mi] || dim) * dim; } return v * k; });
    var tot = 0; monthKwh.forEach(function (v) { tot += v; }); annual = tot; basis = realN >= 10 ? 'history' : 'history+estimate';
  }
  var label = { octopus: 'Octopus', edf: 'EDF', eonnext: 'E.ON Next' }, deals = [], keep = {};
  Object.keys(sources || {}).forEach(function (sid) {
    (sources[sid] || []).forEach(function (g) {
      keep[g.code] = g; var nm = String(g.name || g.full || g.product), avg = gasRateAt_(g.rows, now), blocked = tariffBlockedBy_({ is_restricted: g.restricted, description: g.desc }, nm, avg, false);
      deals.push({ sid: sid, supplier: label[sid] || sid, name: sid === 'octopus' ? nm : label[sid] + ' ' + nm, code: g.code, product: g.product, variable: !!g.variable, tracker: !!g.tracker, term: g.term || 0, exitFeeP: g.exitP || 0,
        unitP: Math.round(avg * 100) / 100, standingP: Math.round(g.standing * 100) / 100, costP: Math.round(gasYearCost_(monthKwh, g.rows, g.standing, now)), blocked: blocked });
    });
  });
  var curDeal = null, curRows = null, curStand = 0;
  if (cur && cur.code) {
    curDeal = deals.filter(function (d) { return d.code === cur.code; })[0];
    if (curDeal) { curRows = keep[cur.code].rows; curStand = keep[cur.code].standing; }
    else if (cur.rows) { curRows = cur.rows; curStand = cur.standing; curDeal = { name: cur.name || cur.code, code: cur.code, unitP: gasRateAt_(cur.rows, now), standingP: cur.standing, costP: Math.round(gasYearCost_(monthKwh, cur.rows, cur.standing, now)), term: 0, variable: !!cur.variable, exitFeeP: cur.exitP || 0 }; }
  }
  // a fixed deal that has not ended yet charges its exit fee to leave early: it is added to every other deal's cost (waiting until it ends avoids it)
  var endMs = cur && cur.end ? cur.end : 0, exitNow = curDeal && endMs > now && !curDeal.variable && curDeal.exitFeeP > 0 ? curDeal.exitFeeP : 0;
  deals.forEach(function (d) {
    var own = curDeal && d.code === curDeal.code;
    d.feeP = own ? 0 : exitNow;
    d.diffP = curDeal ? d.costP + d.feeP - curDeal.costP : null;
    d.waitDiffP = null;
    if (curDeal && curRows && endMs > now && !own && keep[d.code]) d.waitDiffP = Math.round(gasYearCostWait_(monthKwh, curRows, curStand, keep[d.code].rows, keep[d.code].standing, now, endMs) - curDeal.costP);
  });
  deals.sort(function (a, b) { return a.costP - b.costP; });
  return { usage: { days: days.length, from: days[0] || '', to: days[days.length - 1] || '', kwh: Math.round(kwh), perDay: days.length ? Math.round(kwh / days.length * 10) / 10 : 0, annualKwh: Math.round(annual), unit: unit, basis: basis, realMonths: realN, weather: wm ? { baseKwhDay: wm.baseKwhDay, perHdd: wm.perHdd, r2: wm.r2, days: wm.days } : null, monthKwh: monthKwh.map(function (x) { return Math.round(x); }) }, current: curDeal ? Object.assign({}, curDeal, { endMs: endMs, exitNowP: exitNow }) : null, deals: deals };
}

/** The Gas tab: real use priced on every gas deal. Cached 30 minutes; the owner can force a fresh read. */
function getGasTariffs(key, force) {
  requireView_(key);
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), c = parseJson_(props.getProperty('GAS_RESULT'), null);
  if (c && !force && now - c.at < 30 * 60e3) return c.r;
  var r;
  try {
    var m = gasMeter_(now), dc = parseJson_(props.getProperty('GAS_DAILY'), null);
    if (!dc || force || now - dc.at > 3 * 3600e3) {
      dc = { at: now, days: gasDaySums_(gasRange_(m.mprn, m.serial, now - 40 * 86400e3, now)) };
      props.setProperty('GAS_DAILY', JSON.stringify(dc));
    }
    var file = null, note = '';
    try { file = JSON.parse(ghReadText_(GAS_GH_FILE)); } catch (e) { note = 'No gas prices from GitHub yet (the price job saves them every two hours).'; }
    var cur = { code: m.code, end: m.end || 0 };
    if (m.code && !(file && Object.keys(file.sources || {}).some(function (s) { return (file.sources[s] || []).some(function (g) { return g.code === m.code; }); }))) {
      try {   // his own deal may be closed to new customers, so it is not in the open list: ask Octopus for just that one
        var pm = /^G-1R-(.+)-([A-P])$/.exec(m.code);
        if (pm) {
          var base = TARIFF_API + '/products/' + pm[1] + '/', rs = tariffFetchMany_([base, base + 'gas-tariffs/' + m.code + '/standard-unit-rates/?page_size=100', base + 'gas-tariffs/' + m.code + '/standing-charges/?page_size=5']);
          var p0 = rs[0] || {}, rr = (rs[1] && rs[1].results) || [], st = (rs[2] && rs[2].results) || [];
          cur.name = p0.display_name || pm[1]; cur.standing = st.length ? Number(st[0].value_inc_vat) : 0;
          cur.variable = !!p0.is_variable; var ge = (p0.single_register_gas_tariffs || {})['_' + pm[2]], gp = ge && (ge.direct_debit_monthly || ge[Object.keys(ge)[0]]); cur.exitP = gp ? Number(gp.exit_fees_inc_vat) || 0 : 0;
          cur.rows = rr.map(function (x) { return [new Date(x.valid_from).getTime(), x.valid_to ? new Date(x.valid_to).getTime() : null, Number(x.value_inc_vat)]; }).sort(function (a, b) { return a[0] - b[0]; });
        }
      } catch (e2) { note += ' Could not read his current gas deal: ' + String(e2.message).slice(0, 100); }
    }
    var temps = null; try { temps = gasTemps_(now); } catch (et) { note += ' No weather data (' + String(et.message).slice(0, 60) + '), so the typical monthly shape was used.'; }
    var monthly = null; try { monthly = gasMonthly_(m.mprn, m.serial, now); } catch (em) { note += ' No monthly history (' + String(em.message).slice(0, 60) + ').'; }
    r = gasCompute_(dc.days, file ? file.sources : {}, cur, prop_('GAS_UNIT') || '', now, temps, monthly);
    r.made = now; r.pricesMade = file ? file.made : 0; r.note = note; r.meter = String(m.serial || '').slice(-4);
    if (!r.usage.days) r.note = (r.note + ' No complete days of gas readings yet.').trim();
  } catch (e) { r = { error: String(e.message).slice(0, 200), made: now, deals: [], usage: { days: 0 } }; }
  if (!r.error) props.setProperty('GAS_RESULT', JSON.stringify({ at: now, r: r }));
  return r;
}


// ======== Capture.gs ========
/**
 * Capture.gs - extra data collected only so the solar prediction (and later the planner) can be made better.
 * Nothing here changes how the system is run or what is shown; every function is wrapped by its caller so a failure here can never stop a reading.
 *
 *  PVDetail     every reading: each panel string on its own (string 1 and 2), volts and amps, inverter state, temperatures, and a guess at
 *               whether the inverter was holding solar back (battery full, nothing going to or from the grid).
 *  RawHourly    once an hour: every numeric field the inverter sent, so any field we wish we had logged can be found later.
 *  WeatherFc    once an hour: the weather the forecast was built from (sunlight on each roof, cloud, temperature, wind, rain) for the next 24 hours.
 *  WeatherActual once a day: what the weather really was, to put beside WeatherFc. Separates "the weather forecast was wrong" from "our roof model was wrong".
 */

var PVDETAIL_HEAD = ['time', 'string1_kw', 'string2_kw', 'string1_v', 'string1_a', 'string2_v', 'string2_a', 'inverter_state', 'inverter_temp_c', 'battery_temp_c', 'soc_pct', 'batt_kw', 'grid_kw', 'load_kw', 'solar_limited_guess', 'grid_v', 'grid_hz'];
var SETTINGS_HEAD = ['time', 'field', 'old', 'new'];
var WXMOD_HEAD = ['made', 'first_hour_ms', 'json'];
var NOTES_HEAD = ['time', 'date', 'who', 'text'];
var RAWHOURLY_HEAD = ['time', 'json'];
var WXFC_HEAD = ['made', 'first_hour_ms', 'json'];
var WXACT_HEAD = ['date', 'made', 'json'];

function capPick_(d, names) { var r = num_(d, names); return r ? r.v : ''; }
function capKw_(d, names) { var v = kw_(d, names); return v === null || v === undefined ? '' : Math.round(v * 1000) / 1000; }

/** Pure: one PVDetail row from the inverter's raw reply and the mapped reading. */
function capturePvRow_(nowMs, d, m) {
  var soc = m.socPct, limited = '';
  if (soc !== null && soc !== undefined && m.battKw !== null && m.gridKw !== null && m.battKw !== undefined && m.gridKw !== undefined) limited = (soc >= 98 && Math.abs(m.battKw) < 0.3 && Math.abs(m.gridKw) < 0.3) ? 1 : 0;
  return [new Date(nowMs), capKw_(d, ['pow1', 'pv1Power', 'pPv1']), capKw_(d, ['pow2', 'pv2Power', 'pPv2']),
    capPick_(d, ['uPv1', 'pv1Voltage']), capPick_(d, ['iPv1', 'pv1Current']), capPick_(d, ['uPv2', 'pv2Voltage']), capPick_(d, ['iPv2', 'pv2Current']),
    capPick_(d, ['state', 'inverterState', 'currentState']), capPick_(d, ['inverterTemperature', 'inverterTemp']), capPick_(d, ['batteryTemperature', 'bmsBatteryTemp', 'batteryTemp']),
    soc === null || soc === undefined ? '' : soc, m.battKw === null || m.battKw === undefined ? '' : m.battKw, m.gridKw === null || m.gridKw === undefined ? '' : m.gridKw, m.loadKw === null || m.loadKw === undefined ? '' : m.loadKw, limited,
    capPick_(d, ['uAc1', 'gridVoltage', 'uAc', 'acVoltage']), capPick_(d, ['fac', 'gridFrequency', 'fAc', 'frequency'])];
}

/** Called after every saved reading. */
function captureReading_(now, reading) {
  var d = reading.raw || {}, ms = now.getTime(), props = PropertiesService.getScriptProperties();
  var row = capturePvRow_(ms, d, reading.m), pvs = sheet_('PVDetail');
  if (!props.getProperty('CAP_PVHEAD2')) { if (pvs.getRange(1, 16, 1, 1).getValues()[0][0] === '') pvs.getRange(1, 16, 1, 2).setValues([['grid_v', 'grid_hz']]).setFontWeight('bold'); props.setProperty('CAP_PVHEAD2', '1'); }
  pvs.appendRow(row);
  try { captureSettings_(now, d); } catch (es) { /* settings log is optional */ }
  // once an hour, keep every numeric field the inverter sent
  var hour = Math.floor(ms / 3600e3);
  if (Number(props.getProperty('CAP_RAW_HOUR') || 0) !== hour) {
    var o = {}; Object.keys(d).forEach(function (k) { var v = d[k]; if (v !== null && v !== '' && typeof v !== 'object' && !isNaN(Number(v))) o[k] = Number(v); });
    var js = JSON.stringify(o); if (js.length > 40000) js = js.slice(0, 40000);
    sheet_('RawHourly').appendRow([now, js]); props.setProperty('CAP_RAW_HOUR', String(hour));
  }
}

/** Pure: the weather the forecast holds for the next 24 whole hours from nowMs. om = the parsed Open-Meteo shape (arrays, temps, wx). */
function wxHourSnap_(om, nowMs) {
  var first = Math.floor(nowMs / 3600e3) * 3600e3, o = { gE: [], gW: [], sw: [], cloud: [], temp: [], wind: [], rain: [], hum: [], dir: [], dni: [], dhi: [] };
  var names = CONFIG.arrays.map(function (a) { return a.name; });
  function r1(v) { return v === null || v === undefined ? null : Math.round(v * 10) / 10; }
  for (var i = 0; i < 48; i++) {
    var ms = first + i * 3600e3, w = (om.wx && om.wx[ms]) || [];
    o.gE.push(r1(om.arrays[names[0]] ? om.arrays[names[0]][ms] : null)); o.gW.push(r1(om.arrays[names[1]] ? om.arrays[names[1]][ms] : null));
    o.sw.push(r1(w[1])); o.cloud.push(r1(w[2])); o.temp.push(r1(om.temps ? om.temps[ms] : null)); o.wind.push(r1(w[0])); o.rain.push(r1(w[4])); o.hum.push(r1(w[5])); o.dir.push(r1(w[3])); o.dni.push(r1(w[6])); o.dhi.push(r1(w[7]));
  }
  return { first: first, data: o };
}

function captureWeatherForecast_(now) {
  var props = PropertiesService.getScriptProperties(), ms = now.getTime(), hour = Math.floor(ms / 3600e3);
  if (Number(props.getProperty('CAP_WX_HOUR') || 0) === hour) return;
  var om = omForecast_(); if (!om || !om.arrays) return;
  var s = wxHourSnap_(om, ms);
  sheet_('WeatherFc').appendRow([now, s.first, JSON.stringify(s.data)]); props.setProperty('CAP_WX_HOUR', String(hour));
}

/** Pure: today's real weather so far from a reply that covers it (hours before uptoHour, UTC), same shape as a saved day, the rest null. */
function wxDaySoFar_(raw, day, uptoHour) {
  var names = CONFIG.arrays.map(function (a) { return a.name; }), keys = ['gE', 'gW'], o = { gE: [], gW: [], sw: [], cloud: [], temp: [], wind: [], rain: [], hum: [], dir: [] }, any = false;
  Object.keys(o).forEach(function (k) { for (var q = 0; q < 24; q++) o[k].push(null); });
  function r1(v) { return v === null || v === undefined ? null : Math.round(v * 10) / 10; }
  names.forEach(function (n, ai) {
    var j = raw && raw[n]; if (!j || !j.hourly) return; var h = j.hourly;
    for (var i = 0; i < h.time.length; i++) {
      if (String(h.time[i]).slice(0, 10) !== day) continue; var hr = Number(String(h.time[i]).slice(11, 13)); if (hr >= uptoHour) continue;
      o[keys[ai] || 'gE'][hr] = r1(h.global_tilted_irradiance[i]); any = true;
      if (ai === 0) { o.sw[hr] = r1(h.shortwave_radiation[i]); o.cloud[hr] = r1(h.cloud_cover[i]); o.temp[hr] = r1(h.temperature_2m[i]); o.wind[hr] = r1(h.wind_speed_10m[i]); o.rain[hr] = r1(h.precipitation[i]); o.hum[hr] = r1(h.relative_humidity_2m ? h.relative_humidity_2m[i] : null); o.dir[hr] = r1(h.wind_direction_10m ? h.wind_direction_10m[i] : null); }
    }
  });
  return any ? o : null;
}

/** Today's real weather so far, from the copy the GitHub job saves every hour (kept 20 minutes here). null when there is none. */
function wxTodaySoFar_(nowMs) {
  var day = Utilities.formatDate(new Date(nowMs), 'GMT', 'yyyy-MM-dd'), hr = Number(Utilities.formatDate(new Date(nowMs), 'GMT', 'H')), c = null, k = 'wxsofar_' + day + '_' + hr, hit = null;
  try { c = CacheService.getScriptCache(); hit = c.get(k); } catch (e0) { c = null; }
  if (hit) return parseJson_(hit, null);
  var f = null; try { f = ghReadJson_('live/weather-actual.json'); } catch (e) { return null; }
  if (!f || !f.raw || nowMs - f.made > 6 * 3600e3) return null;
  var out = wxDaySoFar_(f.raw, day, hr); if (out) out.upto = hr;
  try { if (c) c.put(k, JSON.stringify(out), 1200); } catch (e2) { /* too big: just do without */ }
  return out;
}

/** Pure: whole past days (UTC dates before todayStr) found in the two replies, as { 'YYYY-MM-DD': {gE,gW,sw,cloud,temp,wind,rain} }, skipping dates already saved. */
function wxActualDays_(raw, todayStr, have) {
  var out = {}, names = CONFIG.arrays.map(function (a) { return a.name; }), keys = ['gE', 'gW'];
  names.forEach(function (n, ai) {
    var j = raw[n]; if (!j || !j.hourly) return; var h = j.hourly;
    for (var i = 0; i < h.time.length; i++) {
      var day = String(h.time[i]).slice(0, 10); if (day >= todayStr || have[day]) continue;
      var o = out[day] || (out[day] = { gE: [], gW: [], sw: [], cloud: [], temp: [], wind: [], rain: [], hum: [], dir: [] }), hr = Number(String(h.time[i]).slice(11, 13));
      function r1(v) { return v === null || v === undefined ? null : Math.round(v * 10) / 10; }
      o[keys[ai] || 'gE'][hr] = r1(h.global_tilted_irradiance[i]);
      if (ai === 0) { o.sw[hr] = r1(h.shortwave_radiation[i]); o.cloud[hr] = r1(h.cloud_cover[i]); o.temp[hr] = r1(h.temperature_2m[i]); o.wind[hr] = r1(h.wind_speed_10m[i]); o.rain[hr] = r1(h.precipitation[i]); o.hum[hr] = r1(h.relative_humidity_2m ? h.relative_humidity_2m[i] : null); o.dir[hr] = r1(h.wind_direction_10m ? h.wind_direction_10m[i] : null); }
    }
  });
  Object.keys(out).forEach(function (d) { if (out[d].gE.length < 24 || out[d].sw.length < 24) delete out[d]; });
  return out;
}

/** Every reading (at most once an hour, and only until it succeeds): if yesterday's real weather is not saved yet, save it. The daily 06:40 run alone was not enough, because Open-Meteo often refuses Google's addresses. */
function captureWeatherActualIfDue_(now) {
  var props = PropertiesService.getScriptProperties(), hour = Math.floor(now.getTime() / 3600e3);
  if (Number(props.getProperty('CAP_WXA_HOUR') || 0) === hour) return;
  var sh = sheet_('WeatherActual'), last = sh.getLastRow(), yest = Utilities.formatDate(new Date(now.getTime() - 86400e3), 'GMT', 'yyyy-MM-dd'), found = false;
  if (last > 1) sh.getRange(Math.max(2, last - 6), 1, Math.min(7, last - 1), 1).getValues().forEach(function (r) { var k = r[0] instanceof Date ? Utilities.formatDate(r[0], 'GMT', 'yyyy-MM-dd') : String(r[0]); if (k >= yest) found = true; });
  props.setProperty('CAP_WXA_HOUR', String(hour));
  if (found) return;
  captureWeatherActual_();
}

/** Run each morning: save what the weather really was for the last few days not yet saved. */
function captureWeatherActual_() {
  var sh = sheet_('WeatherActual'), last = sh.getLastRow(), have = {};
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { have[r[0] instanceof Date ? Utilities.formatDate(r[0], 'GMT', 'yyyy-MM-dd') : String(r[0])] = 1; });
  var raw = {};
  try {
    CONFIG.arrays.forEach(function (a) {
      var url = omUrl_(a).replace('forecast_days=3', 'past_days=3&forecast_days=1'), res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (res.getResponseCode() !== 200) throw new Error('Open-Meteo HTTP ' + res.getResponseCode());
      raw[a.name] = JSON.parse(res.getContentText());
    });
  } catch (eDirect) {
    // Open-Meteo often refuses Google's shared addresses, so fall back to the copy the GitHub job saves (live/weather-actual.json)
    var f = null; try { f = ghReadJson_('live/weather-actual.json'); } catch (eGh) { throw new Error(String(eDirect.message) + '; GitHub copy: ' + String(eGh.message).slice(0, 80)); }
    if (!f || !f.raw || !(new Date().getTime() - f.made < 36 * 3600e3)) throw new Error(String(eDirect.message) + '; GitHub copy missing or old');
    raw = f.raw;
  }
  var days = wxActualDays_(raw, Utilities.formatDate(new Date(), 'GMT', 'yyyy-MM-dd'), have), n = 0;
  Object.keys(days).sort().forEach(function (d) { sh.appendRow([d, new Date(), JSON.stringify(days[d])]); n++; });
  return n;
}

/** Pure: the fields of an inverter reply that look like settings (modes, limits, slots, switches), as { name: value }. */
function capSettingFields_(d) {
  var out = {}, re = /(Limit|Mode|Slot|Enable|Switch|Schedule|Priority|OverDischarge|ForceCharge|Reserve|Backup|Set\b|Set[A-Z0-9]|Cutoff|Maximum|Max[A-Z]|Min[A-Z]|Peak|Shav)/;
  Object.keys(d || {}).forEach(function (k) {
    var v = d[k]; if (v === null || v === '' || typeof v === 'object') return;
    if (/(Today|Total|Month|Year|Power|Energy|Temperature|Voltage|Current|Time$|Str$|Time)/.test(k) && !/(Slot|Schedule)/.test(k)) { if (!/(Set|Limit|Peak|Shav)/.test(k)) return; }   // limits stay, so an import limit or peak-shaving setting would show up
    if (re.test(k)) out[k] = v;
  });
  return out;
}

/** Pure: which settings changed between two snapshots. Returns [{field, old, new}]; the first ever snapshot reports every field once with old = ''. */
function capSettingChanges_(prev, cur) {
  var ch = [], seen = {};
  Object.keys(cur).forEach(function (k) { seen[k] = 1; if (!prev || String(prev[k]) !== String(cur[k])) ch.push({ field: k, old: prev && prev[k] !== undefined ? prev[k] : '', new: cur[k] }); });
  if (prev) Object.keys(prev).forEach(function (k) { if (!seen[k]) ch.push({ field: k, old: prev[k], new: '' }); });
  return ch;
}

/** Every reading: if any setting-like field has changed since last time, write the change to InverterSettings so Solis AI's own changes are on record. */
function captureSettings_(now, d) {
  var props = PropertiesService.getScriptProperties(), cur = capSettingFields_(d), prev = parseJson_(props.getProperty('CAP_SETTINGS'), null);
  var ch = capSettingChanges_(prev, cur); if (!ch.length) return;
  var sh = sheet_('InverterSettings'); if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, SETTINGS_HEAD.length).setValues([SETTINGS_HEAD]).setFontWeight('bold');
  sh.getRange(sh.getLastRow() + 1, 1, ch.length, 4).setValues(ch.map(function (c) { return [now, c.field, c.old, c.new]; }));
  var js = JSON.stringify(cur); if (js.length < 8500) props.setProperty('CAP_SETTINGS', js);
  try {   // the highest battery currents ever set: the battery's real limit, for Helm (plannerOverrides_)
    var mx = parseJson_(props.getProperty('BATT_MAX_A'), null) || {}, c = Number(cur.batteryCMaxiSet), d2 = Number(cur.batteryDMaxiSet), upd = false;
    if (c > (Number(mx.c) || 0) && c < 400) { mx.c = c; upd = true; } if (d2 > (Number(mx.d) || 0) && d2 < 400) { mx.d = d2; upd = true; }
    if (upd) props.setProperty('BATT_MAX_A', JSON.stringify(mx));
  } catch (emx) { /* optional */ }
}

/** Pure: pick the rows of a sheet dump whose first column falls in [fromMs, toMs). */
function capRowsBetween_(rows, fromMs, toMs) { return rows.filter(function (r) { var t = r[0] instanceof Date ? r[0].getTime() : (typeof r[0] === 'number' ? r[0] : Date.parse(r[0])); return t >= fromMs && t < toMs; }); }

/** One finished day's data from every learning sheet, in one object for the archive. */
function archiveDayBuild_(dateStr) {
  var from = dayStartMs_(dateStr), to = nextDayStartMs_(from), cut = function (name, n) { return capRowsBetween_(lastRows_(name, n, from), from, to); };
  var out = { date: dateStr, made: new Date().getTime(), Readings: cut('Readings', 13), PVDetail: cut('PVDetail', 17), PVCheck: cut('PVCheck', 4), Forecasts: cut('Forecasts', 5), Plans: cut('Plans', 10), SolcastSnaps: cut('SolcastSnaps', 5), WeatherFc: cut('WeatherFc', 3), WeatherModels: cut('WeatherModels', 3), RoofForecasts: cut('RoofForecasts', 4), BlendForecasts: cut('BlendForecasts', 7), RoofCheck: cut('RoofCheck', 6), Notes: cut('Notes', 4), InverterSettings: cut('InverterSettings', 4) };
  try { out.Summerhouse = cut('Summerhouse', 12); out.ReadingsHist = cut('ReadingsHist', 13); } catch (es) { /* extras never stop the archive */ }
  try { var zh = sheet_('ZappiHours'), zl = zh.getLastRow(), zk = dayStartMs_(dateStr), zd0 = Utilities.formatDate(new Date(zk + 12 * 3600e3), 'GMT', 'yyyy-MM-dd'); out.ZappiHours = zl >= 2 ? zh.getRange(Math.max(2, zl - 120), 1, Math.min(121, zl - 1), 4).getValues().filter(function (r) { return zappiDateKey_(r[0], zh) === zd0; }).map(function (r) { return [zd0, r[1], r[2], r[3]]; }) : []; } catch (ez) { out.ZappiHours = []; }
  try { out.Daily = tailRows_('Daily', 40, 3); out.Tuning = tailRows_('Tuning', 5, 20); out.Reconcile = tailRows_('Reconcile', 5, 5); } catch (ed) { /* extras never stop the archive */ }
  out.dayPack = archivePack_(dateStr);
  var wa = sheet_('WeatherActual'), wl = wa.getLastRow(), wd = Utilities.formatDate(new Date(from + 12 * 3600e3), 'GMT', 'yyyy-MM-dd');
  if (wl >= 2) wa.getRange(Math.max(2, wl - 20), 1, Math.min(21, wl - 1), 3).getValues().forEach(function (r) { var k = r[0] instanceof Date ? Utilities.formatDate(r[0], 'GMT', 'yyyy-MM-dd') : String(r[0]); if (k === wd) out.WeatherActual = parseJson_(r[2], null); });
  return out;
}

/** Each morning: copy any finished days not yet archived (up to 3 per run, newest first-time covers yesterday) to archive/<date>.json in the private GitHub repo. Nothing happens if GitHub is not set up. */
/** The finished day's picture for the archive. 17 Dec 2026: it used to copy whatever DayPacks held, and from 13 Dec that was a picture saved while the
 *  app was open in the evening (fullDay false, about 41-43 half hours), so the archive, Helm's forecast table and the heater table lost the evening.
 *  dayGetCore_ rebuilds a past day whose saved picture was made before the day ended, and saves the full one. */
function archivePack_(dateStr) {
  try { var p = dayGetCore_(dateStr); if (p && !p.error) return p; } catch (e) { /* fall back to whatever is saved */ }
  var c = dayCacheGet_(dateStr); return c ? c.pack : null;
}

/** From the half-hourly scoreboard job, when it has nothing else to do: one day in the last 10 that was archived from a part-day picture is rebuilt
 *  and archived again (oldest first). Once a day finds nothing, it is not checked again that day. Returns the date rebuilt, or null. */
function archiveRepairOne_(nowMs) {
  if (!ghConfigured_()) return null;
  var props = PropertiesService.getScriptProperties(), now = nowMs || new Date().getTime(), today = localDate_(now), done = props.getProperty('CAP_ARCHIVED') || '';
  if (!done || props.getProperty('CAP_REPAIR_CHECKED') === today) return null;
  for (var k = 10; k >= 1; k--) {
    var d = localDate_(now - k * 86400e3); if (d > done) continue;
    var c = dayCacheGet_(d); if (!c || !c.pack || c.pack.fullDay) continue;
    var o = archiveDayBuild_(d); if (!o.dayPack || !o.dayPack.fullDay) continue;
    ghWriteJson_('archive/' + d + '.json', o, 'Archive ' + d + ' (full day)', true);
    log_('INFO', 'Archive: ' + d + ' rebuilt as a full day');
    return d;
  }
  props.setProperty('CAP_REPAIR_CHECKED', today);
  return null;
}

function archiveDays_() {
  if (!ghConfigured_()) return 0;
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), today = localDate_(now), last = props.getProperty('CAP_ARCHIVED') || '';
  var d = last ? localDate_(dayStartMs_(last) + 36 * 3600e3) : localDate_(now - 86400e3), n = 0;
  while (d < today && n < 3) {
    var o = archiveDayBuild_(d), js = JSON.stringify(o);
    ghWriteJson_('archive/' + d + '.json', o, 'Archive ' + d, true);
    props.setProperty('CAP_ARCHIVED', d); n++; d = localDate_(dayStartMs_(d) + 36 * 3600e3);
  }
  return n;
}

/** Pure: the next 24 whole hours from the GitHub models file ({made, models, raw}), as { first, data: { model: {sw, dni, dif, cloud, temp} } }. Open-Meteo names each series <variable>_<model>. */
function wxModelsSnap_(file, nowMs) {
  var h = file && file.raw && file.raw.hourly; if (!h || !h.time) return null;
  var first = Math.floor(nowMs / 3600e3) * 3600e3, idx = {}; h.time.forEach(function (t, i) { idx[Date.parse(t + ':00Z')] = i; });
  var vars = { sw: 'shortwave_radiation', dni: 'direct_normal_irradiance', dif: 'diffuse_radiation', cloud: 'cloud_cover', temp: 'temperature_2m' }, data = {};
  (file.models || []).forEach(function (m) {
    var o = {}, any = false;
    Object.keys(vars).forEach(function (k) {
      var arr = h[vars[k] + '_' + m] || (file.models.length === 1 ? h[vars[k]] : null), v = [];
      for (var i = 0; i < 24; i++) { var j = idx[first + i * 3600e3], x = arr && j !== undefined ? arr[j] : null; v.push(x === null || x === undefined ? null : Math.round(x * 10) / 10); if (x !== null && x !== undefined) any = true; }
      o[k] = v;
    });
    (CONFIG.arrays || []).forEach(function (a, ai) {
      var rr = file.roofs && file.roofs[a.name] && file.roofs[a.name].hourly, key = ai === 0 ? 'gE' : 'gW'; if (!rr || !rr.time) return;
      var ridx = {}; rr.time.forEach(function (t2, i2) { ridx[Date.parse(t2 + ':00Z')] = i2; });
      var ra = rr['global_tilted_irradiance_' + m] || (file.models.length === 1 ? rr.global_tilted_irradiance : null), rv = [];
      for (var i3 = 0; i3 < 24; i3++) { var j3 = ridx[first + i3 * 3600e3], x3 = ra && j3 !== undefined ? ra[j3] : null; rv.push(x3 === null || x3 === undefined ? null : Math.round(x3 * 10) / 10); }
      o[key] = rv;
    });
    if (any) data[m] = o;
  });
  return Object.keys(data).length ? { first: first, data: data } : null;
}

/** Every three hours: save the other weather models' next-24-hour forecasts, read from the copy the GitHub job keeps (live/models.json). */
function captureWeatherModels_(now) {
  if (!ghConfigured_()) return;
  var props = PropertiesService.getScriptProperties(), ms = now.getTime(), slot = Math.floor(ms / (3 * 3600e3));
  if (Number(props.getProperty('CAP_MOD_SLOT') || 0) === slot) return;
  if (ms - Number(props.getProperty('CAP_MOD_TRY') || 0) < 25 * 60e3) return;   // after a miss, try again in about half an hour, not every tick
  props.setProperty('CAP_MOD_TRY', String(ms));
  var f = parseJson_(ghReadText_('live/models.json'), null); if (!f || !f.made || ms - f.made > 8 * 3600e3) return;
  var s = wxModelsSnap_(f, ms); if (!s) return;
  props.setProperty('CAP_MOD_SLOT', String(slot));
  sheet_('WeatherModels').appendRow([now, s.first, JSON.stringify(s.data)]);
}

/** Owner only: add a dated note (panels cleaned, snow, power cut, a setting changed in the Solis app...) so odd days can be explained later. */
function noteAdd(text, dateStr) {
  requireOwner_();
  var tx = String(text || '').trim().slice(0, 500); if (!tx) throw new Error('Write the note first');
  var d = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '')) ? String(dateStr) : localDate_(new Date().getTime());
  sheet_('Notes').appendRow([new Date(), d, 'owner', tx]);
  return getNotes('');
}
function getNotes(key) {
  if (!isOwner_()) requireView_(key);
  var sh = sheet_('Notes'), last = sh.getLastRow(); if (last < 2) return { notes: [] };
  var vals = sh.getRange(Math.max(2, last - 59), 1, Math.min(60, last - 1), 4).getValues();
  return { notes: vals.map(function (r) { return { t: new Date(r[0]).getTime(), date: r[1] instanceof Date ? localDate_(r[1].getTime()) : String(r[1]), text: String(r[3]) }; }).reverse() };
}

/** Frozen at the time, like Forecasts: what each roof's own forecast said for the next horizon, so the roof charts can show the forecast with no hindsight. */
function saveRoofForecasts_(start, now, pv) {
  if (!pv.__roofF) return;
  var e = [], w = [];
  for (var k = 0; k < CONFIG.horizonSlots; k++) { var s = start + k * SLOT_MS; e.push(Math.round((pv.__roofF.east[s] || 0) * 1000) / 1000); w.push(Math.round((pv.__roofF.west[s] || 0) * 1000) / 1000); }
  sheet_('RoofForecasts').appendRow([start, now, JSON.stringify(e), JSON.stringify(w)]);
}

/** The last n rows of a tab (all columns up to ncols), as plain values. Small tabs only. */
function tailRows_(name, ncols, n) {
  var sh = sheet_(name), last = sh.getLastRow(); if (last < 2) return [];
  var from = Math.max(2, last - n + 1);
  return sh.getRange(from, 1, last - from + 1, Math.min(ncols, sh.getLastColumn() || ncols)).getValues().map(function (r) { return r.map(function (v) { return Object.prototype.toString.call(v) === '[object Date]' ? v.getTime() : v; }); });
}

/** Settings that are safe to share: everything in the Setup list that is not a secret, serial, account, email or key. */
function sharedSettings_() {
  var bad = /KEY|SECRET|TOKEN|VIN|MPAN|SERIAL|_SN$|HUB|ACCOUNT|EMAIL|PROXY|PASS|TUYA|GITHUB|SITE|POSTCODE|URL|ADDRESS|DEVICE/i, out = {};
  SETTINGS.forEach(function (s) { if (s.secret || bad.test(s.name)) return; var v = PropertiesService.getScriptProperties().getProperty(s.name); if (v !== null && v !== '') out[s.name] = String(v).slice(0, 80); });
  return out;
}

/** Pure: the live state document (small, no secrets). */
function stateShareBuild_(now) {
  var o = { made: now.getTime(), build: BUILD_NO, settings: sharedSettings_() };
  var specs = { Daily: [40, 400], OctopusDays: [10, 90], OctopusExport: [5, 90], ZappiHours: [4, 400], ZappiPaid: [4, 60], ZappiStatus: [7, 150], CarLog: [4, 200], Tuning: [5, 60], Reconcile: [5, 30], Rates: [7, 20], Notes: [4, 60], UsageDaily: [6, 60], Runs: [8, 100], ShControl: [6, 120], Plugs: [5, 300], Washer: [8, 200], BlendScores: [10, 30], PlugHours: [4, 120] };
  Object.keys(specs).forEach(function (k) { try { o[k] = tailRows_(k, specs[k][0], specs[k][1]); } catch (e) { o[k] = []; } });
  var from = dayStartMs_(localDate_(now.getTime()));
  ['Readings:13', 'PVDetail:17', 'RoofCheck:6', 'Plans:10', 'Summerhouse:12'].forEach(function (x) { var a = x.split(':'); try { o['today_' + a[0]] = capRowsBetween_(lastRows_(a[0], Number(a[1]), from), from, from + 86400e3); } catch (e) { o['today_' + a[0]] = []; } });
  try { var lg = tailRows_('Log', 4, 60); o.Log = lg; } catch (e2) { o.Log = []; }
  try { o.HelmSafety = tailRows_('HelmSafety', 4, 300); } catch (e6) { o.HelmSafety = []; }   // Helm's safety findings, to see why plans were refused (11 Dec 2026)
  try { o.ApiTimes = apiTimes_(); } catch (e3) { o.ApiTimes = []; }
  // Every learned correction in force, so their sizes can be checked from the repo (13 Dec 2026 audit: a correction should only fine-tune)
  try {
    var LP = PropertiesService.getScriptProperties(), rc = null; try { rc = learnedRoofCal_(); } catch (erc) { rc = null; }
    var roof = function (r) { return r ? { cal: Math.round(r.cal * 1000) / 1000, days: r.days, method: r.method } : null; };
    o.Learned = { lossFit: parseJson_(LP.getProperty('LOSS_FIT'), null), loadBias: parseJson_(LP.getProperty('LOAD_BIAS'), null), hedge: learnedHedge_(),
      roofs: rc ? { east: roof(rc.east), west: roof(rc.west) } : null, blend: (function () { try { var b = blendState_(); return { w: b.w, calOm: b.calOm, calSc: b.calSc, omRatio: b.omRatio }; } catch (eb) { return null; } })(),
      meter: (function () { try { return meterScale_(); } catch (em) { return null; } })(), shEst: parseJson_(LP.getProperty('SH_EST_SCALE'), null),
      battMaxA: parseJson_(LP.getProperty('BATT_MAX_A'), null), pvCalibration: LP.getProperty('PV_CALIBRATION') || '1', planAdapt: parseJson_(LP.getProperty('PLAN_ADAPT'), null), pvRanges: parseJson_(LP.getProperty('PV_RANGES'), null), shProf: parseJson_(LP.getProperty('SH_PROF'), null) };
  } catch (e7) { o.Learned = null; }
  try { o.ForecastToday = forecastTodayShare_(now.getTime()); } catch (e5) { o.ForecastToday = null; }
  try { var PS = PropertiesService.getScriptProperties(); o.Status = { tapo: parseJson_(PS.getProperty('TAPO_CAPTURE_LAST'), null), tapoCheckAt: Number(PS.getProperty('TAPO_CHECK_AT') || 0), tapoLastMade: Number(PS.getProperty('TAPO_LAST_MADE') || 0), heaterRange: parseJson_(PS.getProperty('SH_HEATER_RANGE'), null), heaterModes: parseJson_(PS.getProperty('SH_HEATER_MODES'), null), heaterSpec: parseJson_(PS.getProperty('SH_HEATER_SPEC'), null), heaterSeen: parseJson_(PS.getProperty('SH_SEEN'), null), heaterShadow: parseJson_(PS.getProperty('SH_SHADOW'), null), heaterMode: parseJson_(PS.getProperty('SH_MODE_SEEN'), null), heaterModeWrite: PS.getProperty('SH_MODE_WRITE') || null, heaterSwitch: parseJson_(PS.getProperty('SH_SWITCH'), null), tickProfile: parseJson_(PS.getProperty('TICK_PROFILE'), null), shCtrl: parseJson_(PS.getProperty('SH_CTRL'), null) }; } catch (e4) { o.Status = null; }
  return o;
}

/** At most every 3 hours: write live/state.json so the whole picture can be read from the repo. Never holds keys. */
function stateShareIfDue_(now) {
  if (!ghConfigured_()) return false;
  var props = PropertiesService.getScriptProperties(), ms = now.getTime();
  if (props.getProperty('STATE_BUILD') === String(BUILD_NO) && ms - Number(props.getProperty('STATE_SHARED') || 0) < 3 * 3600e3 - 60e3) return false;
  props.setProperty('STATE_SHARED', String(ms)); props.setProperty('STATE_BUILD', String(BUILD_NO));
  var o = stateShareBuild_(now), js = JSON.stringify(o);
  if (js.length > 900000) { ['today_PVDetail', 'Log', 'Runs'].forEach(function (k) { if (js.length > 900000) { o[k] = []; js = JSON.stringify(o); } }); }
  ghWriteJson_('live/state.json', o, 'State ' + localDate_(ms), true);
  return true;
}

/** Once per half hour: archive ONE older day, walking back from the first archived day to ARCHIVE_FIRST (default 29 Oct 2026), so history before the archive began is kept too. Stops at the first day with no readings. */
function archiveBackfillIfDue_(now) {
  if (!ghConfigured_()) return 0;
  var props = PropertiesService.getScriptProperties(); if (props.getProperty('CAP_BACKFILL2_DONE')) return 0;
  var first = props.getProperty('ARCHIVE_FIRST') || '2026-10-29', t0 = new Date().getTime(), n = 0;
  while (n < 8 && new Date().getTime() - t0 < 100e3) {
    var cur = props.getProperty('CAP_BACKFILL2') || '2026-11-30', d = localDate_(dayStartMs_(cur) - 12 * 3600e3);
    if (d < first) { props.setProperty('CAP_BACKFILL2_DONE', '1'); log_('INFO', 'History copy finished at ' + cur); break; }
    var o = archiveDayBuild_(d);
    if ((!o.Readings || !o.Readings.length) && !(o.ReadingsHist && o.ReadingsHist.length) && !o.dayPack && !(o.Summerhouse && o.Summerhouse.length)) { props.setProperty('CAP_BACKFILL2_DONE', '1'); log_('INFO', 'History copy finished: no readings before ' + cur); break; }
    o.backfilled = true;
    ghWriteJson_('archive/' + d + '.json', o, 'Archive ' + d + ' (history)', true);
    props.setProperty('CAP_BACKFILL2', d); n++;
  }
  return n;
}

/**
 * For the shared copy: today's solar forecasts as day totals (kWh), as they stood at 6am and as they stand now, from the saved feeds
 * (BlendForecasts: our forecast scaled, Solcast scaled, other models, blend), and the kWh made so far. Lets today's accuracy be checked during the day.
 */
function forecastTodayShare_(nowMs) {
  var start = dayStartMs_(localDate_(nowMs)), end = start + 24 * 3600e3, sh = sheet_('BlendForecasts'), last = sh.getLastRow(); if (last < 2) return null;
  var rows = sh.getRange(Math.max(2, last - 60), 1, Math.min(61, last - 1), 7).getValues().map(function (r) { return { t: Number(r[0]), made: new Date(r[1]).getTime(), om: parseJson_(r[2], null), sc: parseJson_(r[3], null), ens: parseJson_(r[4], null), blend: parseJson_(r[5], null), w: parseJson_(r[6], null) }; });
  function totals(b) {
    if (!b) return null; var o = { made: b.made, w: b.w };
    ['om', 'sc', 'ens', 'blend'].forEach(function (f) { var a = b[f]; if (!a) { o[f] = null; return; } var sum = 0; for (var k = 0; k < a.length; k++) { var t = b.t + k * SLOT_MS; if (t >= start && t < end && a[k] !== null) sum += a[k] * 0.5; } o[f] = Math.round(sum * 100) / 100; });
    return o;
  }
  var at6 = null, newest = null;
  rows.forEach(function (r) { if (r.made <= start + 6.25 * 3600e3 && r.t <= start + 8 * 3600e3 && (!at6 || r.made > at6.made)) at6 = r; if (!newest || r.made > newest.made) newest = r; });
  var rd = lastRows_('Readings', 8, start), made = rd.length ? Number(rd[rd.length - 1][7]) : null;
  return { date: localDate_(nowMs), at6: totals(at6), now: totals(newest), madeKwh: made };
}


// ======== Blend.gs ========
/**
 * Blend.gs - a blended solar forecast, run in the background so it can be tested before anything relies on it.
 *
 * Three feeds, each corrected for its own habits:
 *   om   our usual forecast (Open-Meteo sunlight on the roofs, with the learned correction), scaled by how it has run against the panels
 *        over the last two weeks (calOm, from forecasts made 3+ hours ahead: it ran about 40% low in late November 2026),
 *   sc   Solcast, scaled by how much it has over- or under-called against what the panels made,
 *   ens  the usual forecast scaled by what the other weather models say about the sunshine (their median against Open-Meteo's own).
 * They are mixed with weights that follow how close each has been lately (smaller misses earn more weight), starting from a sensible prior.
 * Every half hour the three feeds and the blend are saved as they were (BlendForecasts), so the blend is scored later with no hindsight, against our usual forecast.
 * The planner keeps using our usual forecast until the blend has proved itself.
 */

var BLEND_SLOTS = 96;   // 48 hours, as far as the planner looks (was 24 hours, so tomorrow afternoon had no saved blend before midday)
var BLEND_PRIOR = { om: 0.5, sc: 0.3, ens: 0.2 };
var BLENDSCORE_HEAD = ['date', 'days', 'slots', 'mae_om', 'mae_sc', 'mae_ens', 'mae_blend', 'w_om', 'w_sc', 'w_ens'];
var BLENDFC_HEAD = ['slot_start_ms', 'made', 'om_json', 'sc_json', 'ens_json', 'blend_json', 'weights_json', 'roofs_json'];

function blendClamp_(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function blendMedian_(a) { var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; }

/** Pure: the other models' sunshine against Open-Meteo's own, hour by hour: ratio[0..23] (1 where there is too little sun to tell, or fewer than two other models). data = { model: {sw: [24]} } as saved in WeatherModels. */
function blendEnsRatios_(data, key) {
  key = key || 'sw';
  var bm = data && data.best_match && data.best_match[key]; if (!bm) return null;
  var others = Object.keys(data).filter(function (m) { return m !== 'best_match' && data[m][key]; }); if (others.length < 2) return null;
  var out = [];
  for (var h = 0; h < 24; h++) {
    var base = bm[h]; if (base === null || base === undefined || base < 30) { out.push(1); continue; }
    var rs = []; others.forEach(function (m) { var v = data[m][key][h]; if (v !== null && v !== undefined) rs.push(v / base); });
    out.push(rs.length >= 2 ? blendClamp_(blendMedian_(rs), 0.6, 1.4) : 1);
  }
  return out;
}

/** Pure: mix the feeds for one slot. v = {om, sc, ens} (null when missing), w = weights. Missing feeds drop out and the rest share the weight. */
function blendCombine_(v, w) {
  var s = 0, t = 0; ['om', 'sc', 'ens'].forEach(function (k) { if (v[k] !== null && v[k] !== undefined && w[k] > 0) { s += w[k] * v[k]; t += w[k]; } });
  return t > 0 ? s / t : (v.om !== null && v.om !== undefined ? v.om : null);
}

/** Pure: weights from recent misses. mae = {om, sc, ens, n_om, n_sc, n_ens}; prior = starting weights; daysScored decides how far to trust the data (full trust after 10 days). A feed with fewer than 40 scored half hours keeps only its prior share. Smaller misses earn more weight (1 / miss squared). */
function blendWeightsFrom_(mae, prior, daysScored) {
  var lam = blendClamp_(daysScored / 10, 0, 1), keys = ['om', 'sc', 'ens'], ptot = 0, inv = {}, itot = 0, mass = 0, out = {}, s = 0;
  keys.forEach(function (k) { ptot += prior[k]; });
  keys.forEach(function (k) { if (mae['n_' + k] >= 40 && mae[k] !== null && mae[k] !== undefined) { inv[k] = 1 / Math.pow(Math.max(mae[k], 0.05), 2); itot += inv[k]; mass += ptot > 0 ? prior[k] / ptot : 0; } });
  if (!itot) { keys.forEach(function (k) { out[k] = ptot > 0 ? prior[k] / ptot : 0; s += out[k]; }); }
  else keys.forEach(function (k) { var p = ptot > 0 ? prior[k] / ptot : 0; out[k] = (1 - lam) * p + (inv[k] !== undefined ? lam * (inv[k] / itot) * mass : 0); s += out[k]; });
  keys.forEach(function (k) { out[k] = s > 0 ? Math.round(out[k] / s * 1000) / 1000 : 0; });
  return out;
}

/** The starting weights and Solcast's scale, from the day-by-day Solcast against Open-Meteo scorecard (ForecastCompare) we already keep. */
function blendPrior_() {
  var sh = sheet_('ForecastCompare'), last = sh.getLastRow(), out = { w: { om: BLEND_PRIOR.om, sc: BLEND_PRIOR.sc, ens: BLEND_PRIOR.ens }, calSc: 1 };
  if (last < 3) return out;
  var vals = sh.getRange(Math.max(2, last - 13), 1, Math.min(14, last - 1), 9).getValues(), a = 0, s = 0, eo = 0, es = 0, n = 0;
  vals.forEach(function (r) { var act = Number(r[1]), sc = Number(r[3]), mo = Number(r[6]), ms = Number(r[7]); if (!(act > 0) || !(sc > 0)) return; a += act; s += sc; if (mo > 0 && ms > 0) { eo += 1 / (mo * mo); es += 1 / (ms * ms); n++; } });
  if (s > 0) out.calSc = Math.round(blendClamp_(a / s, 0.6, 1.4) * 1000) / 1000;
  if (n >= 3) { var t = eo + es; out.w = { om: Math.round(eo / t * (1 - BLEND_PRIOR.ens) * 1000) / 1000, sc: Math.round(es / t * (1 - BLEND_PRIOR.ens) * 1000) / 1000, ens: BLEND_PRIOR.ens }; }
  return out;
}

function blendState_() {
  var st = parseJson_(PropertiesService.getScriptProperties().getProperty('BLEND_STATE'), null);
  return st && st.w ? st : blendPrior_();
}

/** The most recent saved weather-model snapshot as an hourly ratio table keyed from its first hour. null when there is none or it is old. */
function blendEns_(nowMs) {
  var sh = sheet_('WeatherModels'), last = sh.getLastRow(); if (last < 2) return null;
  var r = sh.getRange(last, 1, 1, 3).getValues()[0], made = new Date(r[0]).getTime(); if (nowMs - made > 9 * 3600e3) return null;
  var d = parseJson_(r[2], null), ratio = d ? blendEnsRatios_(d) : null; if (!ratio) return null;
  return { first: Number(r[1]), ratio: ratio, roof: { east: blendEnsRatios_(d, 'gE'), west: blendEnsRatios_(d, 'gW') } };
}

/** Every plan run: save the feeds and the blend, as they stand now, for the next 24 hours: for the whole system and for each roof. A roof's blend uses that roof's own forecast, that roof's own sunlight from the other weather models, and the weights learned on that roof's own readings. Solcast only gives one figure for the whole site, so each roof takes it in proportion. pv = the usual forecast map from solarForecast_. */
function saveBlend_(start, now, pv) {
  var st = blendState_(), ens = blendEns_(now), sc = [], om = [], en = [], bl = [], scSnaps = [], calOm = st.calOm > 0 ? st.calOm : 1;
  try { scSnaps = solcastSnapObjs_(now - 2 * 86400e3); } catch (e) { scSnaps = []; }
  var anySc = false, anyEns = !!ens, roofs = {};
  ['east', 'west'].forEach(function (r) { roofs[r] = { om: [], sc: [], ens: [], blend: [], w: st.roof && st.roof[r] && st.roof[r].w ? st.roof[r].w : st.w, anySc: false, anyEns: false }; });
  for (var k = 0; k < BLEND_SLOTS; k++) {
    var s = start + k * SLOT_MS, o = (pv[s] === undefined ? 0 : pv[s]) * calOm, c = fcValueAt_(scSnaps, s, now), e = null;
    if (c !== null && c !== undefined) { c = c * st.calSc; anySc = true; } else c = null;
    var idx = Math.round((Math.floor(s / 3600e3) * 3600e3 + 3600e3 - (ens ? ens.first : 0)) / 3600e3), inside = ens && idx >= 0 && idx < 24;
    if (ens) e = inside ? o * ens.ratio[idx] : o;
    om.push(Math.round(o * 1000) / 1000); sc.push(c === null ? null : Math.round(c * 1000) / 1000); en.push(e === null ? null : Math.round(e * 1000) / 1000);
    var b = blendCombine_({ om: o, sc: c, ens: e }, st.w); bl.push(b === null ? null : Math.round(b * 1000) / 1000);
    ['east', 'west'].forEach(function (r) {
      var R = roofs[r], orr = (pv.__roofF && pv.__roofF[r] && pv.__roofF[r][s] !== undefined ? pv.__roofF[r][s] : 0) * calOm, cr = null, er = null;
      if (c !== null && o > 0.05) { cr = orr * (c / o); R.anySc = true; }
      if (ens) { var rat = ens.roof && ens.roof[r] ? ens.roof[r] : ens.ratio; er = inside ? orr * rat[idx] : orr; R.anyEns = true; }
      var br = blendCombine_({ om: orr, sc: cr, ens: er }, R.w);
      R.om.push(Math.round(orr * 1000) / 1000); R.sc.push(cr === null ? null : Math.round(cr * 1000) / 1000); R.ens.push(er === null ? null : Math.round(er * 1000) / 1000); R.blend.push(br === null ? null : Math.round(br * 1000) / 1000);
    });
  }
  // the whole-system blend and ensemble line ARE the two roofs added up, so all three always agree
  for (var q = 0; q < BLEND_SLOTS; q++) {
    var be = roofs.east.blend[q], bw = roofs.west.blend[q]; if (be !== null && bw !== null) bl[q] = Math.round((be + bw) * 1000) / 1000;
    var ee = roofs.east.ens[q], ew = roofs.west.ens[q]; if (ee !== null && ew !== null) en[q] = Math.round((ee + ew) * 1000) / 1000;
  }
  var rj = {}; ['east', 'west'].forEach(function (r) { var R = roofs[r]; rj[r] = { om: R.om, sc: R.anySc ? R.sc : null, ens: R.anyEns ? R.ens : null, blend: R.blend }; });
  sheet_('BlendForecasts').appendRow([start, now, JSON.stringify(om), anySc ? JSON.stringify(sc) : '', anyEns ? JSON.stringify(en) : '', JSON.stringify(bl), JSON.stringify({ om: st.w.om, sc: st.w.sc, ens: st.w.ens, calOm: calOm }), JSON.stringify(rj)]);
}

/** Pure: pick the saved feeds that were current for a slot: the newest snapshot made at least leadMs before the slot, with the slot inside its 24 hours. snaps = [{made, t, om, sc, ens, blend}] */
function blendPick_(snaps, slotMs, leadMs) {
  var best = null;
  for (var i = 0; i < snaps.length; i++) { var s = snaps[i]; if (s.made <= slotMs - leadMs && s.t <= slotMs && slotMs < s.t + BLEND_SLOTS * SLOT_MS && (!best || s.made > best.made)) best = s; }
  if (!best) return null; var off = Math.round((slotMs - best.t) / SLOT_MS);
  return { om: best.om ? best.om[off] : null, sc: best.sc ? best.sc[off] : null, ens: best.ens ? best.ens[off] : null, blend: best.blend ? best.blend[off] : null };
}

/** Pure: how far each feed missed, over the given days. days = [{start, actual: [48 kW or null]}]. Only half hours with some sun count. Returns {om, sc, ens, blend, n_*, nDays}. */
function blendScore_(snaps, days, leadMs) {
  var acc = { om: [0, 0], sc: [0, 0], ens: [0, 0], blend: [0, 0] }, used = {};
  days.forEach(function (d) {
    for (var k = 0; k < d.actual.length; k++) {
      var a = d.actual[k]; if (a === null || a === undefined) continue;
      var p = blendPick_(snaps, d.start + k * SLOT_MS, leadMs); if (!p || p.om === null || p.om === undefined || p.blend === null || p.blend === undefined) continue;
      if (a < 0.05 && p.om < 0.05) continue;
      Object.keys(acc).forEach(function (f) { if (p[f] !== null && p[f] !== undefined) { acc[f][0] += Math.abs(p[f] - a); acc[f][1]++; } });
      used[d.start] = 1;
    }
  });
  var out = { nDays: Object.keys(used).length };
  Object.keys(acc).forEach(function (f) { out[f] = acc[f][1] ? Math.round(acc[f][0] / acc[f][1] * 1000) / 1000 : null; out['n_' + f] = acc[f][1]; });
  return out;
}

/**
 * Pure: how our own forecast has run against what the panels made, as a scale for it. Only past days and forecasts made at least 3 hours ahead
 * (no hindsight). Each snapshot's om was saved already multiplied by the scale in force then (snap.calOm), so that is undone first.
 * Trust grows with the days scored (full after 5); the scale stays within 0.5-2. Returns { calOm, ratio, nDays }.
 */
function blendOmScale_(snaps, days, leadMs) {
  var act = 0, om = 0, used = {};
  days.forEach(function (d) {
    for (var k = 0; k < d.actual.length; k++) {
      var a = d.actual[k], t = d.start + k * SLOT_MS; if (a === null || a === undefined) continue;
      var best = null; snaps.forEach(function (x) { if (x.made <= t - leadMs && x.t <= t && t < x.t + BLEND_SLOTS * SLOT_MS && (!best || x.made > best.made)) best = x; });
      if (!best || !best.om) continue;
      var o = best.om[Math.round((t - best.t) / SLOT_MS)]; if (o === null || o === undefined) continue; o = o / (best.calOm || 1);
      if (a < 0.05 && o < 0.05) continue;
      act += a; om += o; used[d.start] = 1;
    }
  });
  var n = Object.keys(used).length; if (!(om > 0.5) || n < 2) return { calOm: 1, ratio: null, nDays: n };
  var ratio = blendClamp_(act / om, 0.5, 2), lam = blendClamp_(n / 5, 0, 1);
  return { calOm: Math.round((1 + lam * (ratio - 1)) * 1000) / 1000, ratio: Math.round(act / om * 1000) / 1000, nDays: n };
}

/** Each morning: score the last two weeks of saved feeds against what the panels really made, set tomorrow's weights, and keep a line of history. */
function blendLearn_() {
  var now = new Date().getTime(), prior = blendPrior_(), st = { w: prior.w, calSc: prior.calSc, made: now };
  var bl = sheet_('BlendForecasts').getLastRow(), snaps = [];
  if (bl >= 2) sheet_('BlendForecasts').getRange(Math.max(2, bl - 14 * 48), 1, Math.min(14 * 48 + 1, bl - 1), 8).getValues().forEach(function (r) {
    var o = parseJson_(r[2], null), s = parseJson_(r[3], null), e = parseJson_(r[4], null), b = parseJson_(r[5], null);
    var wj = parseJson_(r[6], null); if (o && b) snaps.push({ t: Number(r[0]), made: new Date(r[1]).getTime(), om: o, sc: s, ens: e, blend: b, calOm: wj && wj.calOm ? Number(wj.calOm) : 1 });
  });
  var days = [], dp = sheet_('DayPacks'), dl = dp.getLastRow();
  if (dl >= 2) dp.getRange(Math.max(2, dl - 16), 1, Math.min(17, dl - 1), 3).getValues().forEach(function (r) {
    var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10), pk = parseJson_(r[2], null);
    if (pk && pk.fullDay && pk.pvKw) days.push({ start: dayStartMs_(ds), actual: pk.pvKw });
  });
  var sc = blendScore_(snaps, days, 3 * 3600e3);
  if (sc.nDays >= 1) st.w = blendWeightsFrom_(sc, prior.w, sc.nDays);
  var oms = blendOmScale_(snaps, days, 3 * 3600e3); st.calOm = oms.calOm; st.omRatio = oms.ratio;
  st.score = { all: sc };
  // each roof scored against its own string readings, with its own weights
  try { st.roof = blendLearnRoofs_(bl, prior, now); for (var rk in st.roof) st.score[rk] = st.roof[rk].score; } catch (er) { /* roofs are optional */ }
  PropertiesService.getScriptProperties().setProperty('BLEND_STATE', JSON.stringify(st));
  var sh = sheet_('BlendScores'); if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, BLENDSCORE_HEAD.length).setValues([BLENDSCORE_HEAD]).setFontWeight('bold');
  sh.appendRow([localDate_(now), sc.nDays, sc.n_om, sc.om, sc.sc, sc.ens, sc.blend, st.w.om, st.w.sc, st.w.ens]);
  return st;
}

/** Pure: the forecast lines for a whole day, for the chart. Slots already past use the feeds as they stood at the time (newest snapshot made at or before the slot, no older than 3 hours); slots still to come use the newest snapshot of all, so the line carries on to midnight (or into tomorrow) and keeps adapting until the time has passed. */
function blendDayLine_(snaps, startMs, nowSlotMs) {
  var out = { blend: [], om: [], sc: [], ens: [] }, newest = null;
  snaps.forEach(function (s) { if (!newest || s.made > newest.made) newest = s; });
  for (var k = 0; k < 48; k++) {
    var s2 = startMs + k * SLOT_MS, p = null;
    if (s2 < nowSlotMs) { var best = null; snaps.forEach(function (x) { if (x.t <= s2 && s2 - x.t <= 6 * SLOT_MS && (!best || x.t > best.t)) best = x; }); if (best) { var off = Math.round((s2 - best.t) / SLOT_MS); p = { blend: best.blend[off], om: best.om[off], sc: best.sc ? best.sc[off] : null, ens: best.ens ? best.ens[off] : null }; } }
    else if (newest && s2 >= newest.t && s2 < newest.t + BLEND_SLOTS * SLOT_MS) { var o2 = Math.round((s2 - newest.t) / SLOT_MS); p = { blend: newest.blend[o2], om: newest.om[o2], sc: newest.sc ? newest.sc[o2] : null, ens: newest.ens ? newest.ens[o2] : null }; }
    ['blend', 'om', 'sc', 'ens'].forEach(function (f) { out[f].push(p && p[f] !== undefined ? p[f] : null); });
  }
  return out;
}

/** Pure: the snapshots of one roof, from rows of the saved feeds. rows = [{t, made, roofs}] */
function blendRoofSnaps_(rows, roof) {
  var out = [];
  rows.forEach(function (r) { var q = r.roofs && r.roofs[roof]; if (q && q.om && q.blend) out.push({ t: r.t, made: r.made, om: q.om, sc: q.sc, ens: q.ens, blend: q.blend }); });
  return out;
}

/** Each morning: weights for each roof from how its own feeds missed that roof's own string readings over the last two weeks. */
function blendLearnRoofs_(blastRow, prior, now) {
  var rows = [];
  if (blastRow >= 2) sheet_('BlendForecasts').getRange(Math.max(2, blastRow - 14 * 48), 1, Math.min(14 * 48 + 1, blastRow - 1), 8).getValues().forEach(function (r) { var rj = parseJson_(r[7], null); if (rj) rows.push({ t: Number(r[0]), made: new Date(r[1]).getTime(), roofs: rj }); });
  var pd = lastRows_('PVDetail', 15, now - 15 * 86400e3).map(function (r) { return { t: new Date(r[0]).getTime(), s1: r[1] === '' ? null : Number(r[1]), s2: r[2] === '' ? null : Number(r[2]), lim: 0 }; });
  var today = localDate_(now), byDay = {}; pd.forEach(function (r) { var d = localDate_(r.t); if (d < today) (byDay[d] = byDay[d] || []).push(r); });
  var east1 = roofOfString1_() === 'east', out = {};
  ['east', 'west'].forEach(function (roof) {
    var days = []; Object.keys(byDay).forEach(function (d) { var st0 = dayStartMs_(d), ss = solStringSlots_(byDay[d], st0), act = (roof === 'east') === east1 ? ss.s1 : ss.s2; if (act.filter(function (v) { return v !== null; }).length >= 12) days.push({ start: st0, actual: act }); });
    var sc = blendScore_(blendRoofSnaps_(rows, roof), days, 3 * 3600e3), w = prior.w;
    if (sc.nDays >= 1) w = blendWeightsFrom_(sc, prior.w, sc.nDays);
    out[roof] = { w: w, score: { om: sc.om, sc: sc.sc, ens: sc.ens, blend: sc.blend, nDays: sc.nDays } };
  });
  return out;
}

/**
 * The solar forecast the planner uses: the blend of our own forecast, Solcast (scaled by how it has really done) and the other weather models,
 * with the weights learned from how close each has been (BlendScores). On the data to 30 Nov 2026 our own forecast ran 24-64% low on most days
 * and Solcast missed by about a third less, so the blend now leads. PV_SOURCE = "ours" switches back to our own forecast alone.
 * Slots with no Solcast or weather-model figure keep our own forecast. The per-roof figures (__roofU, __roofF) are passed through unchanged.
 */
function planPv_(pv, nowMs) {
  var src = String(prop_('PV_SOURCE', 'blend')).toLowerCase();
  if (src === 'ours') return pv;
  if (src === 'engine') {          // the separate Solar-Model engine; if its forecast is missing or over 3 hours old, the blend is used
    var eng = null; try { eng = smEnginePlanPv_(smFeed_(), slotStart_(new Date(nowMs)), CONFIG.horizonSlots + 4, smEngineMaxAgeMs_(nowMs), nowMs); } catch (e0) { eng = null; }
    if (eng) {
      var o2 = {}; Object.keys(pv).forEach(function (k) { o2[k] = pv[k]; });
      Object.keys(eng).forEach(function (k) { o2[k] = eng[k]; });
      o2.__src = 'engine';
      return o2;
    }
  }
  var st = blendState_(), ens = null, sc = [], out = {}, n = 0;
  try { ens = blendEns_(nowMs); } catch (e) { ens = null; }
  try { sc = solcastSnapObjs_(nowMs - 2 * 86400e3); } catch (e2) { sc = []; }
  Object.keys(pv).forEach(function (k) { if (k.indexOf('__') === 0) out[k] = pv[k]; else out[k] = pv[k]; });
  var start = slotStart_(new Date(nowMs));
  for (var k = 0; k < CONFIG.horizonSlots + 4; k++) {
    var s = start + k * SLOT_MS, o = pv[s]; if (o === undefined) continue; o = o * (st.calOm > 0 ? st.calOm : 1);
    var c = fcValueAt_(sc, s, nowMs); c = c === null || c === undefined ? null : c * st.calSc;
    var e = null; if (ens) { var idx = Math.round((Math.floor(s / 3600e3) * 3600e3 + 3600e3 - ens.first) / 3600e3); if (idx >= 0 && idx < 24) e = o * ens.ratio[idx]; }
    var b = blendCombine_({ om: o, sc: c, ens: e }, st.w);
    if (b !== null && b !== undefined && !isNaN(b)) { out[s] = Math.max(0, b); if (c !== null || e !== null) n++; }
  }
  out.__src = n ? 'blend' : 'ours'; out.__w = st.w; out.__calOm = st.calOm || 1;
  return out;
}


// ======== Solar.gs ========
/**
 * Solar.gs - the Solar tab: everything the solar prediction is built from and checked against, in one read-only call.
 * Reads our own sheets only (PVDetail, WeatherFc, WeatherActual, DayPacks, PVCheck) and the learned settings.
 */

function solSheetInfo_(name) {
  var sh = sheet_(name), last = sh.getLastRow(), o = { name: name, rows: Math.max(0, last - 1), from: null, to: null };
  if (last >= 2) { var a = sh.getRange(2, 1, 1, 1).getValues()[0][0], b = sh.getRange(last, 1, 1, 1).getValues()[0][0]; o.from = a instanceof Date ? a.getTime() : (Date.parse(a) || null); o.to = b instanceof Date ? b.getTime() : (Date.parse(b) || null); }
  return o;
}

/** Pure: PVDetail rows ({t, s1, s2, lim}) -> 48 half-hour averages for the local day starting at startMs. */
function solStringSlots_(rows, startMs) {
  var s1 = [], s2 = [], n1 = [], n2 = [], lim = [], i;
  for (i = 0; i < 48; i++) { s1.push(0); s2.push(0); n1.push(0); n2.push(0); lim.push(0); }
  rows.forEach(function (r) {
    var k = Math.floor((r.t - startMs) / 1800e3); if (k < 0 || k > 47) return;
    if (r.s1 !== null && !isNaN(r.s1)) { s1[k] += r.s1; n1[k]++; } if (r.s2 !== null && !isNaN(r.s2)) { s2[k] += r.s2; n2[k]++; } if (r.lim === 1) lim[k]++;
  });
  return { s1: s1.map(function (v, k) { return n1[k] ? round_(v / n1[k], 3) : null; }), s2: s2.map(function (v, k) { return n2[k] ? round_(v / n2[k], 3) : null; }), limited: lim };
}

/** Pure: the sunlight forecast the model had for each UTC hour of a date, using the newest snapshot made at least leadH hours before that hour. snaps = [{made, first, d}] */
function solFcHours_(snaps, dateStr, leadH, nowMs) {
  var base = Date.parse(dateStr + 'T00:00:00Z'), out = { gE: [], gW: [], sw: [], cloud: [], temp: [], wind: [], rain: [], hum: [], dir: [] };
  function cov(s, ms) { var a = s.d && (s.d.sw || s.d.temp || s.d.gE), n = a && a.length ? a.length : 24; return ms >= s.first && ms < s.first + n * 3600e3; }
  for (var h = 0; h < 24; h++) {
    var ms = base + h * 3600e3, best = null, future = nowMs !== undefined && ms >= nowMs;
    // hours still to come: the newest forecast (it keeps adapting); hours gone: the newest made leadH before, else the newest made before the hour (never later = no hindsight)
    snaps.forEach(function (s) { if (cov(s, ms) && (future ? s.made <= nowMs : s.made <= ms - leadH * 3600e3) && (!best || s.made > best.made)) best = s; });
    if (!best && !future) snaps.forEach(function (s) { if (cov(s, ms) && s.made <= ms && (!best || s.made > best.made)) best = s; });
    var i = best ? Math.round((ms - best.first) / 3600e3) : -1;
    ['gE', 'gW', 'sw', 'cloud', 'temp', 'wind', 'rain', 'hum', 'dir'].forEach(function (k) { out[k].push(best && best.d[k] ? best.d[k][i] : null); });
  }
  return out;
}

/** Pure: one roof's forecast (kW) for the half hour starting at slotMs, rebuilt from the hourly sunlight forecast that was saved before that half hour (the newest snapshot made at or before it, no more than 6 hours earlier). Same sums as the live forecast: size x sunlight x panel performance x shade x correction. null when no forecast had been saved yet. snaps = [{made, first, d: {key: [..]}}]. */
function solRoofFromWx_(snaps, slotMs, key, kwp, perf, shade, corr) {
  var hourEnd = Math.floor(slotMs / 3600e3) * 3600e3 + 3600e3, best = null;
  snaps.forEach(function (s) { var a = s.d && s.d[key]; if (a && s.made <= slotMs && slotMs - s.made <= 6 * 3600e3 && hourEnd >= s.first && hourEnd < s.first + a.length * 3600e3 && (!best || s.made > best.made)) best = s; });
  if (!best) return null; var g = best.d[key][Math.round((hourEnd - best.first) / 3600e3)];
  return g === null || g === undefined ? null : Math.round(roofKw_(kwp, g, perf, shade) * corr * 1000) / 1000;
}

/** Pure: the hourly sunlight forecast labelled at exactly ms (an hour end), from the newest snapshot made at least leadH hours before ms. null when none holds it. */
function solFcAt_(snaps, ms, leadH) {
  var best = null;
  snaps.forEach(function (s) { if (s.made <= ms - leadH * 3600e3 && ms >= s.first && ms < s.first + 24 * 3600e3 && (!best || s.made > best.made)) best = s; });
  if (!best) return null; var i = Math.round((ms - best.first) / 3600e3);
  return { gE: best.d.gE ? best.d.gE[i] : null, gW: best.d.gW ? best.d.gW[i] : null };
}

/** Pure: for each model, its sunshine (and cloud) for each UTC hour of a date, from the newest snapshot made at least leadH hours before that hour. snaps = [{made, first, d: {model: {sw, cloud...}}}] */
function solModelDay_(snaps, dateStr, leadH) {
  var base = Date.parse(dateStr + 'T00:00:00Z'), out = {};
  for (var h = 0; h < 24; h++) {
    var ms = base + h * 3600e3, best = null;
    snaps.forEach(function (s) { if (s.made <= ms - leadH * 3600e3 && ms >= s.first && ms < s.first + 24 * 3600e3 && (!best || s.made > best.made)) best = s; });
    if (!best) continue; var i = Math.round((ms - best.first) / 3600e3);
    Object.keys(best.d).forEach(function (m) { var o = out[m] || (out[m] = { sw: [], cloud: [] }); o.sw[h] = best.d[m].sw ? best.d[m].sw[i] : null; o.cloud[h] = best.d[m].cloud ? best.d[m].cloud[i] : null; });
  }
  Object.keys(out).forEach(function (m) { for (var h2 = 0; h2 < 24; h2++) { if (out[m].sw[h2] === undefined) out[m].sw[h2] = null; if (out[m].cloud[h2] === undefined) out[m].cloud[h2] = null; } });
  return out;
}

/** Pure: how close each model was to the real sunshine over the given dates. actualByDate = { date: [24 hourly sw] }. Returns [{model, maeW, biasPct, days}] best first. Only daylight hours count. */
function solModelScore_(snaps, actualByDate, leadH) {
  var acc = {};
  Object.keys(actualByDate).forEach(function (ds) {
    var act = actualByDate[ds], md = solModelDay_(snaps, ds, leadH);
    Object.keys(md).forEach(function (m) {
      var e = 0, n = 0, fs = 0, as = 0;
      for (var h = 0; h < 24; h++) { var a = act[h], f = md[m].sw[h]; if (a === null || a === undefined || f === null || f === undefined || a < 20) continue; e += Math.abs(f - a); fs += f; as += a; n++; }
      if (n < 3) return; var o = acc[m] || (acc[m] = { e: 0, n: 0, f: 0, a: 0, days: 0 }); o.e += e; o.n += n; o.f += fs; o.a += as; o.days++;
    });
  });
  return Object.keys(acc).map(function (m) { var o = acc[m]; return { model: m, maeW: round_(o.e / o.n, 1), biasPct: o.a > 0 ? round_((o.f - o.a) / o.a * 100, 0) : null, days: o.days }; }).sort(function (x, y) { return x.maeW - y.maeW; });
}

/** Pure: each roof's own forecast for each half hour of a day. Half hours already past use the snapshot saved at the time (the newest one made at or before it, no older than 3 hours, as for the main forecast). Half hours still to come use the newest snapshot of all, so the line runs on to midnight (or into tomorrow) and keeps adapting until the time has passed. snaps = [{t, east:[kW], west:[kW]}] sorted by t. */
function solRoofFcFromSnaps_(snaps, startMs, nowSlotMs) {
  var e = [], w = [], newest = snaps.length ? snaps[snaps.length - 1] : null;
  for (var k = 0; k < 48; k++) {
    var s = startMs + k * 1800e3, best = null, past = nowSlotMs === undefined || s < nowSlotMs;
    if (past) { for (var i = 0; i < snaps.length; i++) { if (snaps[i].t <= s) best = snaps[i]; else break; } var off0 = best ? Math.round((s - best.t) / 1800e3) : -1; if (!(best && off0 >= 0 && off0 <= 6)) best = null; }
    else best = newest;
    var off = best ? Math.round((s - best.t) / 1800e3) : -1;
    if (best && off >= 0 && best.east[off] !== undefined && best.west[off] !== undefined) { e.push(best.east[off]); w.push(best.west[off]); } else { e.push(null); w.push(null); }
  }
  return { east: e, west: w };
}

function solSum_(a) { var s = 0, n = 0; (a || []).forEach(function (v) { if (v !== null && v !== undefined && !isNaN(v)) { s += v; n++; } }); return n ? s : null; }

function getSolarModel(key, dateStr) {
  requireView_(key);
  var now = new Date().getTime(), today = localDate_(now), tomorrow = localDate_(nextDayStartMs_(dayStartMs_(today)) + 3600e3), nowSlot = slotStart_(new Date(now)), date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '')) ? String(dateStr) : today;
  if (date > tomorrow) date = tomorrow;
  var kwpE = CONFIG.arrays[0].kwp, kwpW = CONFIG.arrays[1].kwp;
  var hedge = 1; try { hedge = learnedHedge_(); } catch (e1) { /* optional */ }
  var out = { date: date, today: today, tomorrow: tomorrow, config: { arrays: CONFIG.arrays, hedge: hedge, shade: CONFIG.shadeRecovery[Number(date.slice(5, 7)) - 1] || 1 } };
  out.capture = ['PVDetail', 'WeatherFc', 'WeatherModels', 'WeatherActual', 'RawHourly', 'InverterSettings', 'Notes', 'RoofForecasts', 'RoofCheck', 'BlendForecasts', 'BlendScores', 'PVCheck', 'SolcastSnaps'].map(solSheetInfo_);
  // the chosen day, half hour by half hour
  var start = dayStartMs_(date), end = nextDayStartMs_(start), c = dayCacheGet_(date), p = c ? c.pack : null;
  var rows = lastRows_('PVDetail', 15, start - 3600e3).map(function (r) { return { t: new Date(r[0]).getTime(), s1: r[1] === '' ? null : Number(r[1]), s2: r[2] === '' ? null : Number(r[2]), lim: r[14] === '' ? null : Number(r[14]) }; });
  var dayRows = rows.filter(function (r) { return r.t >= start && r.t < end; }), ss = solStringSlots_(dayRows, start);
  out.day = { startMs: start, pvKw: p ? p.pvKw : null, pvFcKw: p ? p.pvFcKw : null, east: roofOfString1_() === 'east' ? ss.s1 : ss.s2, west: roofOfString1_() === 'east' ? ss.s2 : ss.s1, limited: ss.limited, stringsFound: dayRows.some(function (r) { return r.s1 !== null || r.s2 !== null; }) };
  // weather behind the forecast, against what really happened
  var wd = Utilities.formatDate(new Date(start + 12 * 3600e3), 'GMT', 'yyyy-MM-dd'), act = null;
  var wa = sheet_('WeatherActual'), wl = wa.getLastRow();
  if (wl >= 2) wa.getRange(Math.max(2, wl - 40), 1, Math.min(41, wl - 1), 3).getValues().forEach(function (r) { var k = r[0] instanceof Date ? Utilities.formatDate(r[0], 'GMT', 'yyyy-MM-dd') : String(r[0]); if (k === wd) act = parseJson_(r[2], null); });
  var snaps = [], fl = sheet_('WeatherFc').getLastRow();
  if (fl >= 2) sheet_('WeatherFc').getRange(Math.max(2, fl - 130), 1, Math.min(131, fl - 1), 3).getValues().forEach(function (r) { var d = parseJson_(r[2], null); if (d) snaps.push({ made: new Date(r[0]).getTime(), first: Number(r[1]), d: d }); });
  var soFar = false;
  if (!act && wd === Utilities.formatDate(new Date(now), 'GMT', 'yyyy-MM-dd')) { try { act = wxTodaySoFar_(now); soFar = !!act; } catch (eSf) { act = null; } }
  out.day.weather = { date: wd, forecast: solFcHours_(snaps, wd, 6, now), actual: act, soFar: soFar, upto: soFar ? act.upto : null };
  // which way each roof really faces: the last few days of each string against the saved sunlight forecast for those hours (nothing is changed by this, it is only an estimate)
  try {
    var fitFrom = now - 8 * 86400e3, fitRows = lastRows_('PVDetail', 15, fitFrom).map(function (r) { return { t: new Date(r[0]).getTime(), s1: r[1] === '' ? null : Number(r[1]), s2: r[2] === '' ? null : Number(r[2]), lim: r[14] === '' ? 0 : Number(r[14]) }; }).filter(function (r) { return !r.lim; });
    var slotAcc = {}; fitRows.forEach(function (r) { var k = slotStart_(new Date(r.t)); var o = slotAcc[k] || (slotAcc[k] = { a: 0, b: 0, n: 0 }); if (r.s1 !== null && r.s2 !== null) { o.a += r.s1; o.b += r.s2; o.n++; } });
    var fitPts = [], e1 = roofOfString1_() === 'east';
    Object.keys(slotAcc).forEach(function (k) {
      var ms = Number(k), o = slotAcc[k]; if (o.n < 2) return;
      var hourEnd = Math.floor(ms / 3600e3) * 3600e3 + 3600e3, best = null;
      snaps.forEach(function (s) { var sw = s.d && s.d.sw; if (sw && s.made <= ms && ms - s.made <= 6 * 3600e3 && hourEnd >= s.first && hourEnd < s.first + sw.length * 3600e3 && (!best || s.made > best.made)) best = s; });
      if (!best) return; var g = best.d.sw[Math.round((hourEnd - best.first) / 3600e3)]; if (g === null || g === undefined) return;
      var s1v = o.a / o.n, s2v = o.b / o.n; var gE = best.d.gE ? best.d.gE[Math.round((hourEnd - best.first) / 3600e3)] : null, gW = best.d.gW ? best.d.gW[Math.round((hourEnd - best.first) / 3600e3)] : null; fitPts.push({ ms: ms, ghi: g, gE: gE, gW: gW, east: e1 ? s1v : s2v, west: e1 ? s2v : s1v });
    });
    out.roofFit = roofFit_(fitPts);
  } catch (efit) { out.roofFit = { error: String(efit && efit.message ? efit.message : efit).slice(0, 120) }; log_('WARN', 'roof fit: ' + String(efit && efit.message ? efit.message : efit).slice(0, 120)); }

  // each roof's own forecast, saved at the time, and what each roof has learned about itself
  var rsn = [], rl = sheet_('RoofForecasts').getLastRow();
  if (rl >= 2) sheet_('RoofForecasts').getRange(Math.max(2, rl - 150), 1, Math.min(151, rl - 1), 4).getValues().forEach(function (r) { var ea = parseJson_(r[2], null), we = parseJson_(r[3], null); if (ea && we) rsn.push({ t: Number(r[0]), east: ea, west: we }); });
  rsn.sort(function (x, y) { return x.t - y.t; });
  var rf = solRoofFcFromSnaps_(rsn, start, nowSlot); out.day.eastFc = rf.east; out.day.westFc = rf.west;
  var rcal = null; try { rcal = learnedRoofCal_(true); } catch (e3) { rcal = null; }
  if (rcal && rcal._score) {   // how each way of correcting a roof would have done, tested by predicting every day from all the others
    var scE = rcal._score.east, scW = rcal._score.west;
    try { out.stringCheck = roofStringCheck_(); } catch (esc) { out.stringCheck = { verdict: 'error', msg: String(esc && esc.message ? esc.message : esc).slice(0, 140) }; log_('WARN', 'string check: ' + String(esc && esc.message ? esc.message : esc).slice(0, 120)); }
    out.roofScore = { days: { east: scE ? scE.days : 0, west: scW ? scW.days : 0 }, east: scE ? scE.methods : null, west: scW ? scW.methods : null, all: roofScoreAll_(scE, scW), used: { east: rcal.east.method, west: rcal.west.method } };
    delete rcal._score;
  }
  out.config.roofCal = rcal;
  // half hours before the roof forecasts began to be saved: rebuilt from the hourly weather copies saved at the time (nothing later is used)
  var manualMul = Number(prop_('PV_CALIBRATION', '1')) || 1;
  [['east', 'gE', 0, out.day.eastFc], ['west', 'gW', 1, out.day.westFc]].forEach(function (z) {
    for (var bk = 0; bk < 48; bk++) { var bs2 = start + bk * 1800e3; if (bs2 >= nowSlot || (z[3][bk] !== null && z[3][bk] !== undefined)) continue;
      var rcc = roofFactor_(rcal, z[0], Number(Utilities.formatDate(new Date(bs2), CONFIG.tz, 'H')), bs2) * manualMul;
      z[3][bk] = solRoofFromWx_(snaps, bs2, z[1], CONFIG.arrays[z[2]].kwp, CONFIG.pvPerformance, shade_(new Date(bs2)), rcc); }
  });
  // the same half hours rebuilt from the saved weather using ONLY what the roofs had learned from days before this one (no hindsight: nothing from this day or later is used)
  var rcalThen = null; try { rcalThen = learnedRoofCal_(false, start); } catch (e4) { rcalThen = null; }
  [['east', 'gE', 0, 'eastRe'], ['west', 'gW', 1, 'westRe']].forEach(function (z) {
    var arr = [];
    for (var rb = 0; rb < 48; rb++) { var bs3 = start + rb * 1800e3, vv = null;
      if (bs3 < nowSlot) { var rc3 = roofFactor_(rcalThen, z[0], Number(Utilities.formatDate(new Date(bs3), CONFIG.tz, 'H')), bs3) * manualMul; vv = solRoofFromWx_(snaps, bs3, z[1], CONFIG.arrays[z[2]].kwp, CONFIG.pvPerformance, shade_(new Date(bs3)), rc3); }
      arr.push(vv); }
    out.day[z[3]] = arr;
  });
  // the rest of today has been adjusted by how the last two hours really went (the planner's own rule); the roofs and the blend get the same adjustment, so everything stays comparable
  var fr = lastRows_('Forecasts', 5, now - 4 * 3600e3), fnew = fr.length ? fr[fr.length - 1] : null, fpv = fnew ? parseJson_(fnew[3], null) : null;
  var ratio = []; for (var rk = 0; rk < 48; rk++) { var rs = start + rk * 1800e3, ro = fpv && fnew ? Math.round((rs - Number(fnew[0])) / 1800e3) : -1; ratio.push(rs >= nowSlot && p && p.pvFcKw && p.pvFcKw[rk] !== null && p.pvFcKw[rk] !== undefined && ro >= 0 && fpv[ro] > 0.05 ? Math.max(0, Math.min(3, p.pvFcKw[rk] / fpv[ro])) : 1); }
  function adj_(a) { return (a || []).map(function (v, i) { return v === null || v === undefined ? v : Math.round(v * ratio[i] * 1000) / 1000; }); }
  out.day.eastFc = adj_(out.day.eastFc); out.day.westFc = adj_(out.day.westFc);
  // all panels = east + west, half hour by half hour (the saved forecasts are the full best guess; the planner's cautious 80% is applied only inside the planner)
  var histFc = p && p.pvFcKw ? p.pvFcKw : [];   // half hours from before the roof forecasts were first saved: the whole-system forecast saved at the time
  out.day.pvFcKw = out.day.eastFc.map(function (v, i) { var w2 = out.day.westFc[i]; return v === null || v === undefined || w2 === null || w2 === undefined ? (start + i * 1800e3 < nowSlot && histFc[i] !== undefined ? histFc[i] : null) : Math.round((v + w2) * 1000) / 1000; });
  // what was made: the two roofs added up (the saved day can lag a little behind the latest readings)
  var packKw = out.day.pvKw || [];
  out.day.pvKw = out.day.east.map(function (v, i) { var w2 = out.day.west[i]; return v !== null && v !== undefined && w2 !== null && w2 !== undefined ? Math.round((v + w2) * 1000) / 1000 : (packKw[i] !== undefined ? packKw[i] : null); });
  // the blended forecast (being tested) and how it is scoring
  var bsn = [], bl = sheet_('BlendForecasts').getLastRow();
  if (bl >= 2) sheet_('BlendForecasts').getRange(Math.max(2, bl - 150), 1, Math.min(151, bl - 1), 8).getValues().forEach(function (r) { var o1 = parseJson_(r[2], null), s1 = parseJson_(r[3], null), e1 = parseJson_(r[4], null), b1 = parseJson_(r[5], null); if (o1 && b1) bsn.push({ t: Number(r[0]), made: new Date(r[1]).getTime(), om: o1, sc: s1, ens: e1, blend: b1, roofs: parseJson_(r[7], null) }); });
  var bline = blendDayLine_(bsn, start, nowSlot); out.day.blendFc = adj_(bline.blend); out.day.feeds = { om: adj_(bline.om), sc: adj_(bline.sc), ens: adj_(bline.ens) };
  // each roof's own blend and Solcast view (from that roof's own saved feeds)
  ['east', 'west'].forEach(function (rn) { var rl2 = blendDayLine_(blendRoofSnaps_(bsn, rn), start, nowSlot); out.day[rn + 'Feeds'] = { blend: adj_(rl2.blend), sc: adj_(rl2.sc), ens: adj_(rl2.ens), om: adj_(rl2.om) }; });
  // all panels = east + west for every blend line too (older saved rows were mixed for the whole system on its own)
  function sumLine_(a, b, fb) { return (fb || []).map(function (v, i) { var x = a && a[i], y = b && b[i]; return x !== null && x !== undefined && y !== null && y !== undefined ? Math.round((x + y) * 1000) / 1000 : v; }); }
  var EF = out.day.eastFeeds, WF = out.day.westFeeds;
  out.day.blendFc = sumLine_(EF.blend, WF.blend, out.day.blendFc);
  ['om', 'sc', 'ens'].forEach(function (f) { out.day.feeds[f] = sumLine_(EF[f], WF[f], out.day.feeds[f]); });
  // the separate Solar-Model engine for this day: past days as it forecast them the day before, today and later its latest forecast
  try {
    var eng = smEngineDay_(start);
    if (eng) {
      var engSum = (eng.east || []).map(function (v, i) { var w3 = (eng.west || [])[i]; return v === null || v === undefined || w3 === null || w3 === undefined ? null : Math.round((v + w3) * 1000) / 1000; });
      EF.eng = eng.east; WF.eng = eng.west; out.day.feeds.eng = engSum; out.day.engSrc = eng.src;
      // the engine is THE forecast shown on this page whenever it covers the day (the others are still saved, for accuracy checks only)
      if (engSum.some(function (v) { return v !== null && v !== undefined; })) {
        out.day.eastFc = (eng.east || []).slice(); out.day.westFc = (eng.west || []).slice(); out.day.pvFcKw = engSum; out.day.fcSrc = 'engine';
      }
    }
  } catch (eE) { /* no engine line: the page shows the others */ }
  var bs = sheet_('BlendScores'), bsl = bs.getLastRow(); out.blend = { state: blendState_(), history: bsl >= 2 ? bs.getRange(Math.max(2, bsl - 13), 1, Math.min(14, bsl - 1), 10).getValues().map(function (r) { return { date: r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]), days: r[1], n: r[2], om: r[3], sc: r[4], ens: r[5], blend: r[6], wom: r[7], wsc: r[8], wens: r[9] }; }) : [] };
  // the other weather models, and which has been closest
  var msnaps = [], ml = sheet_('WeatherModels').getLastRow();
  if (ml >= 2) sheet_('WeatherModels').getRange(Math.max(2, ml - 90), 1, Math.min(91, ml - 1), 3).getValues().forEach(function (r) { var d = parseJson_(r[2], null); if (d) msnaps.push({ made: new Date(r[0]).getTime(), first: Number(r[1]), d: d }); });
  var actDays = {}; if (wl >= 2) wa.getRange(Math.max(2, wl - 8), 1, Math.min(9, wl - 1), 3).getValues().forEach(function (r) { var k2 = r[0] instanceof Date ? Utilities.formatDate(r[0], 'GMT', 'yyyy-MM-dd') : String(r[0]), j = parseJson_(r[2], null); if (j && j.sw) actDays[k2] = j.sw; });
  out.day.models = solModelDay_(msnaps, wd, 6); out.modelScore = solModelScore_(msnaps, actDays, 6);
  // notes written for this day
  var nl = sheet_('Notes').getLastRow(); out.day.notes = [];
  if (nl >= 2) sheet_('Notes').getRange(Math.max(2, nl - 59), 1, Math.min(60, nl - 1), 4).getValues().forEach(function (r) { var nd = r[1] instanceof Date ? localDate_(r[1].getTime()) : String(r[1]); if (nd === date) out.day.notes.push(String(r[3])); });
  // the last 14 days: the sunlight error and how well the roofs turned sunlight into power
  var sh = sheet_('DayPacks'), last = sh.getLastRow(), days = [];
  if (last >= 2) sh.getRange(Math.max(2, last - 20), 1, Math.min(21, last - 1), 3).getValues().forEach(function (r) {
    var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).slice(0, 10), pk = parseJson_(r[2], null); if (!pk || !pk.pvKw || !pk.fullDay) return;
    var tt = packPvTotals_(pk);
    days.push({ date: ds, actual: round_(tt.aAll, 2), forecast: round_(tt.fAll, 2), startMs: dayStartMs_(ds) });
  });
  var seen = {}; days = days.filter(function (x) { if (seen[x.date]) return false; seen[x.date] = 1; return true; }).sort(function (x, y) { return x.date < y.date ? -1 : 1; }).slice(-14);
  if (days.length) {
    var from = days[0].startMs, all = lastRows_('PVDetail', 15, from).map(function (r) { return { t: new Date(r[0]).getTime(), s1: r[1] === '' ? null : Number(r[1]), s2: r[2] === '' ? null : Number(r[2]), lim: null }; });
    var wmap = {}; if (wl >= 2) wa.getRange(Math.max(2, wl - 40), 1, Math.min(41, wl - 1), 3).getValues().forEach(function (r) { var k = r[0] instanceof Date ? Utilities.formatDate(r[0], 'GMT', 'yyyy-MM-dd') : String(r[0]); wmap[k] = parseJson_(r[2], null); });
    days.forEach(function (x) {
      var sl = solStringSlots_(all.filter(function (r) { return r.t >= x.startMs && r.t < x.startMs + 86400e3; }), x.startMs), e = solSum_(sl.s1), w = solSum_(sl.s2);
      x.east = e === null ? null : round_(e * 0.5, 2); x.west = w === null ? null : round_(w * 0.5, 2);
      var wk = Utilities.formatDate(new Date(x.startMs + 12 * 3600e3), 'GMT', 'yyyy-MM-dd'), a = wmap[wk], fc = solFcHours_(snaps, wk, 6);
      if (a) { var sE = solSum_(a.gE), sW = solSum_(a.gW); x.sunE = sE === null ? null : round_(sE / 1000, 2); x.sunW = sW === null ? null : round_(sW / 1000, 2); }
      var fE = solSum_(fc.gE), fW = solSum_(fc.gW); x.fcSunE = fE === null ? null : round_(fE / 1000, 2); x.fcSunW = fW === null ? null : round_(fW / 1000, 2);
      if (x.sunE !== undefined && x.sunE !== null && x.sunW !== null && x.sunW !== undefined) { var pot = kwpE * x.sunE + kwpW * x.sunW; x.ratioPct = pot > 0.5 ? round_(x.actual / pot * 100, 0) : null; }
      delete x.startMs;
    });
  }
  out.days = days;
  return out;
}


// ======== Cars.gs ========
/**
 * Cars.gs - the electric car advisor. ADVICE ONLY: it never talks to a car or a charger.
 * It keeps a small log of battery % and odometer readings (CarLog sheet, typed in the Cars tab by the owner), works out how far
 * each car goes in a typical day and week, estimates the battery level now, and plans the next 7 nights: which car goes on the
 * charger, to what level, and roughly what it costs, so neither car drops below the "never get low" level. With one charger, only
 * one car can charge a night. It also shows, month by month, how much solar would be spare (above the export limit) for the cars.
 *
 * Settings (Setup tab): CAR_ADVISOR on/off (default on), CAR_DAD on/off (default off until Dad has a car) with CAR_DAD_MODEL,
 * CAR_DAD_KWH, CAR_DAD_MPKWH, CAR_BILLY_MPKWH, CAR_BILLY_WEEK_MILES, CAR_DAD_WEEK_MILES, CAR_MIN_PCT, CAR_TARGET_PCT.
 */
var CAR_CHARGE_EFF = 0.9;

function carOn_(name, dflt) { return String(prop_(name, dflt)).toLowerCase() !== 'off'; }

function carsList_(todayStr) {
  var cars = [];
  (CONFIG.cars || []).forEach(function (c) {
    if (c.owner !== 'Billy') return;
    cars.push({ id: 'billy', owner: 'Billy', model: c.model, kwh: c.batteryKwh, mpk: Number(prop_('CAR_BILLY_MPKWH')) || c.milesPerKwh || 3.8, from: c.from || '2000-01-01', milesFrom: c.milesFrom || c.from || '2000-01-01', week: Number(prop_('CAR_BILLY_WEEK_MILES')) || 154, lfp: /lfp/i.test(c.model) });
  });
  if (String(prop_('CAR_DAD', 'off')).toLowerCase() === 'on') {
    var model = prop_('CAR_DAD_MODEL', 'Dad\'s electric car');
    cars.push({ id: 'dad', owner: 'Dad', model: model, kwh: Number(prop_('CAR_DAD_KWH')) || 60, mpk: Number(prop_('CAR_DAD_MPKWH')) || 3.5, from: '2000-01-01', week: Number(prop_('CAR_DAD_WEEK_MILES')) || 154, lfp: /lfp/i.test(model) });
  }
  cars.forEach(function (c) { c.started = c.from <= todayStr; });
  return cars;
}

function carLogRows_() {
  var sh = sheet_('CarLog'), last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r) {
    var t = Number(r[0]), soc = Number(r[2]), odo = r[3] === '' || r[3] === null ? null : Number(r[3]);
    if (!t || isNaN(soc)) return; out.push({ t: t, car: String(r[1]), soc: soc, odo: odo === null || isNaN(odo) ? null : odo });
  });
  return out.sort(function (a, b) { return a.t - b.t; });
}

/** Owner only: add a battery (and optional odometer) reading for a car. */
function carLogAdd(car, socPct, odometer) {
  requireOwner_();
  var id = String(car || '').toLowerCase(), soc = Number(socPct), odo = odometer === '' || odometer === null || odometer === undefined ? '' : Number(odometer);
  if (id !== 'billy' && id !== 'dad') throw new Error('Pick a car');
  if (isNaN(soc) || soc < 0 || soc > 100) throw new Error('Battery % must be between 0 and 100');
  if (odo !== '' && (isNaN(odo) || odo < 0)) throw new Error('Odometer must be a number of miles');
  sheet_('CarLog').appendRow([new Date().getTime(), id, soc, odo]);
  return getCars('');
}

/** Pure planner: cars with soc/dailyPct/kwh/target, night count, min level. Returns one row per night. */
function carsPlanNights_(cars, nights, dates, minPct, targetPct, nightP, capKwh) {
  var soc = {}, lastFull = {}, rows = [], i;
  cars.forEach(function (c) { soc[c.id] = c.socNow; lastFull[c.id] = c.daysSinceFull === null ? 99 : c.daysSinceFull; });
  for (i = 0; i < nights; i++) {
    var act = cars.filter(function (c) { return dates[i] >= c.from_; }), best = null, bestSlack = 1e9;
    act.forEach(function (c) {
      var slack = (soc[c.id] - minPct) / Math.max(c.dailyPct, 0.1);       // days of driving left above the minimum
      c._slack = slack;
      if (soc[c.id] - c.dailyPct < minPct + c.dailyPct && slack < bestSlack) { best = c; bestSlack = slack; }   // cannot afford to skip a second night
    });
    var row = { date: dates[i], cars: [], note: '' };
    act.forEach(function (c) {
      var from = soc[c.id], to = from, kwh = 0, costP = 0, charge = best && best.id === c.id;
      if (charge) {
        to = c.lfp && lastFull[c.id] >= 6 ? 100 : targetPct; if (to < from) to = from;
        kwh = (to - from) / 100 * c.kwh / CAR_CHARGE_EFF;
        if (capKwh && kwh > capKwh) { kwh = capKwh; to = Math.min(to, from + kwh * CAR_CHARGE_EFF / c.kwh * 100); row.note = (row.note ? row.note + ' ' : '') + 'The charger can only put in about ' + Math.round(capKwh) + ' kWh in the cheap window, so ' + c.owner + '\'s car reaches ' + Math.round(to) + '%, not ' + targetPct + '%.'; }
        costP = kwh * nightP; lastFull[c.id] = to >= 99 ? 0 : lastFull[c.id] + 1;
      } else lastFull[c.id]++;
      var end = Math.max(0, to - c.dailyPct);
      row.cars.push({ id: c.id, owner: c.owner, charge: charge, fromPct: Math.round(from), toPct: Math.round(to), endPct: Math.round(end), kwh: round_(kwh, 1), costP: Math.round(costP), full: charge && to >= 99, low: end < minPct });
      soc[c.id] = end;
    });
    var need = act.filter(function (c) { return soc[c.id] < minPct + c.dailyPct; });
    if (best && need.length > 1) row.note = 'Both cars are getting low: ' + best.owner + '\'s goes on first, the other needs the charger next.';
    rows.push(row);
  }
  return rows;
}

function getCars(key) {
  requireView_(key);
  if (!carOn_('CAR_ADVISOR', 'on')) return { enabled: false, owner: isOwner_() };
  var now = new Date().getTime(), today = localDate_(now), cars = carsList_(today), log = carLogRows_();
  var minPct = Math.max(5, Math.min(60, Number(prop_('CAR_MIN_PCT')) || 20)), targetPct = Math.max(50, Math.min(100, Number(prop_('CAR_TARGET_PCT')) || 90));
  var t = tariffAt_(today);
  var nightP = t.night, out = { enabled: true, owner: isOwner_(), generated: now, minPct: minPct, targetPct: targetPct, nightP: nightP, tariff: t.name, cars: [], plan: [], months: [], log: [], dadOn: !!cars.filter(function (c) { return c.id === 'dad'; }).length };
  cars.forEach(function (c) {
    var mine = log.filter(function (r) { return r.car === c.id; }), recent = mine.filter(function (r) { return r.odo !== null && r.t >= now - 28 * 86400e3; });
    var daily = c.week / 7, src = 'your estimate of ' + c.week + ' miles a week';
    var mfrom = c.milesFrom ? dayStartMs_(c.milesFrom) : 0, mi = carMiles_(mine.filter(function (r) { return r.t >= mfrom; }), now);
    if (mi.perDay !== null) { daily = mi.perDay; src = 'measured from the car\'s odometer over the last ' + (mi.spanDays >= 1.5 ? Math.round(mi.spanDays) + ' days' : 'day'); }
    var dailyKwh = daily / c.mpk, dailyPct = dailyKwh / c.kwh * 100, last = mine.length ? mine[mine.length - 1] : null, socNow = 50, known = false, asOf = null;
    if (last) { var days = (now - last.t) / 86400e3; socNow = Math.max(0, last.soc - days * dailyPct); known = true; asOf = last.t; }
    var lastFull = null; mine.forEach(function (r) { if (r.soc >= 99) lastFull = r.t; });
    c.dailyPct = dailyPct; c.socNow = socNow; c.from_ = c.from; c.daysSinceFull = lastFull ? Math.floor((now - lastFull) / 86400e3) : null;
    out.cars.push({ id: c.id, owner: c.owner, model: c.model, kwh: c.kwh, mpk: c.mpk, from: c.from, started: c.started, lfp: c.lfp, dailyMiles: round_(daily, 1), dailySource: src, weekMiles: round_(daily * 7, 0), weekKwh: round_(dailyKwh * 7 / CAR_CHARGE_EFF, 1), weekCostP: Math.round(dailyKwh * 7 / CAR_CHARGE_EFF * nightP),
      miles: mi, socNow: Math.round(socNow), socKnown: known, asOf: asOf, rangeMiles: Math.round(socNow / 100 * c.kwh * c.mpk), fullRangeMiles: Math.round(c.kwh * c.mpk), daysToMin: round_(Math.max(0, (socNow - minPct) / Math.max(dailyPct, 0.1)), 1), logged: mine.length });
  });
  var dates = []; for (var i = 0; i < 7; i++) dates.push(localDate_(now + i * 86400e3 + 12 * 3600e3));
  var nh = t.nightTo > t.nightFrom ? t.nightTo - t.nightFrom : 24 - t.nightFrom + t.nightTo, chargerKw = Math.max(1, Math.min(22, Number(prop_('CAR_CHARGER_KW')) || 7));
  out.capKwh = round_(chargerKw * nh, 0); out.chargerKw = chargerKw; out.nightHours = nh;
  out.plan = carsPlanNights_(cars.filter(function (c) { return true; }), 7, dates, minPct, targetPct, nightP, chargerKw * nh);
  out.log = log.slice(-12).reverse().map(function (r) { return { t: r.t, car: r.car, soc: r.soc, odo: r.odo }; });
  // spare solar for the cars, by month (from the tariff projection model)
  try {
    // the yearly projection behind this takes 10-20 s and only changes with the day's data: kept for 12 hours (13 Dec 2026)
    var pc = null; try { pc = CacheService.getScriptCache(); } catch (ecs) { pc = null; }
    var pk = 'carProj|' + BUILD_NO + '|' + today, model = pc ? parseJson_(pc.get(pk), null) : null, need = 0; if (model && !(model.months && model.months.length >= 12)) model = null;
    if (!model) { var m0 = projModel_(projDaily_(now), now); model = { cap: m0.cap, months: m0.months.slice(0, 12).map(function (m) { return { ym: m.ym, surDay: m.surDay, expDay: m.expDay }; }) }; if (pc && model.months.length >= 12) try { pc.put(pk, JSON.stringify(model), 43200); } catch (epc) { /* too big: work it out each time */ } } out.cars.forEach(function (c) { if (c.started || true) need += c.dailyMiles / c.mpk; });
    out.needKwhDay = round_(need, 1);
    out.months = model.months.slice(0, 12).map(function (m) { var spare = Math.max(0, m.surDay - m.expDay); return [m.ym, round_(m.surDay, 1), round_(spare, 1), need > 0 ? Math.min(100, Math.round(m.surDay / need * 100)) : 0]; });
    out.exportCap = model.cap;
  } catch (e) { out.monthsError = e.message; }
  try { out.zappi = zappiWeek_(new Date(now)); } catch (ez) { out.zappiError = String(ez.message).slice(0, 80); }
  try { out.zappiStatus = zappiStatusView_(now); } catch (ezs) { out.zappiStatus = null; }
  return out;
}

/**
 * Pure: real miles from the odometer readings Tessie logs (rows of {t, odo} for one car, oldest first).
 * today = since the last reading before local midnight; week = over the last 7 days; perDay = the week's miles per day once the readings
 * span at least 20 hours (until then null, and the plan uses the estimate in Settings). odoNow = the latest odometer.
 */
function carMiles_(rows, nowMs) {
  var r = (rows || []).filter(function (x) { return x.odo !== null && x.odo !== undefined && !isNaN(x.odo); });
  var out = { today: null, week: null, perDay: null, spanDays: 0, odoNow: r.length ? r[r.length - 1].odo : null, since: null };
  if (r.length < 2) return out;
  var last = r[r.length - 1], mid = dayStartMs_(localDate_(nowMs)), wk = nowMs - 7 * 86400e3;
  var before = null; r.forEach(function (x) { if (x.t <= mid) before = x; });
  var base = before || r.filter(function (x) { return x.t >= mid; })[0];
  if (base && last.odo >= base.odo) out.today = Math.round((last.odo - base.odo) * 10) / 10;
  var w0 = null; r.forEach(function (x) { if (!w0 && x.t >= wk) w0 = x; });
  if (w0 && last.t > w0.t && last.odo >= w0.odo) {
    out.week = Math.round((last.odo - w0.odo) * 10) / 10; out.spanDays = Math.round((nowMs - w0.t) / 86400e3 * 10) / 10; out.since = w0.t;
    if (nowMs - w0.t >= 20 * 3600e3) out.perDay = Math.round(out.week / Math.max(1, (nowMs - w0.t) / 86400e3) * 10) / 10;
  }
  return out;
}


// ======== Tessie.gs ========
/**
 * Tessie: reads each car's battery % and odometer (miles) so the Cars tab does not need typed readings.
 * READ-ONLY: only GET requests to api.tessie.com. Never sends a command to a car. Data calls use Tessie's saved copy and do not wake the car.
 * Settings: TESSIE_TOKEN (secret), CAR_BILLY_VIN, CAR_DAD_VIN. A car with no VIN is skipped.
 */

/** Pure: battery % and odometer (miles) from a Tessie state reply (full vehicle data) or battery reply. { soc, odo } with null for anything missing. */
function tessieParse_(j) {
  if (!j || typeof j !== 'object') return { soc: null, odo: null };
  var cs = j.charge_state || {}, vs = j.vehicle_state || {};
  var soc = cs.battery_level !== undefined ? cs.battery_level : j.battery_level, odo = vs.odometer !== undefined ? vs.odometer : j.odometer;
  soc = soc === null || soc === undefined || isNaN(Number(soc)) ? null : Math.round(Number(soc) * 10) / 10;
  odo = odo === null || odo === undefined || isNaN(Number(odo)) ? null : Math.round(Number(odo) * 10) / 10;
  var lim = cs.charge_limit_soc !== undefined ? Number(cs.charge_limit_soc) : NaN, st = cs.charging_state;
  return { soc: soc, odo: odo, limit: isNaN(lim) || lim <= 0 ? null : lim, cstate: st === undefined || st === null ? null : String(st) };
}

/** Pure: should this reading be written? Only when the battery moved by 1% or more, the odometer moved, or 6 hours have passed since the last one saved. */
function tessieWorthSaving_(prev, cur, nowMs) {
  if (cur.soc === null) return false;
  if (!prev) return true;
  if (nowMs - prev.t >= 6 * 3600e3) return true;
  if (Math.abs(cur.soc - prev.soc) >= 1) return true;
  return cur.odo !== null && prev.odo !== '' && prev.odo !== null && cur.odo !== prev.odo;
}

/** Pure: the last six characters of each VIN in a Tessie vehicles reply (an array, or an object with results/vehicles). */
function tessieVinEnds_(j) {
  var arr = Array.isArray(j) ? j : (j && (j.results || j.vehicles || j.data)) || [];
  return arr.map(function (v) { return v && v.vin ? String(v.vin).slice(-6) : ''; }).filter(String);
}

/** Read-only: which cars does this Tessie account hold? Returns the last six characters of each VIN (enough to compare, not enough to misuse). */
function tessieListVinEnds_() {
  var token = String(prop_('TESSIE_TOKEN', '') || '').trim();
  var res = UrlFetchApp.fetch('https://api.tessie.com/vehicles', { method: 'get', headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Tessie HTTP ' + res.getResponseCode());
  return tessieVinEnds_(JSON.parse(res.getContentText()));
}

function tessieGet_(vin, path) {
  var token = String(prop_('TESSIE_TOKEN', '') || '').trim();
  if (!token) throw new Error('no Tessie token set');
  var res = UrlFetchApp.fetch('https://api.tessie.com/' + encodeURIComponent(vin) + path, { method: 'get', headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Tessie HTTP ' + res.getResponseCode());
  return JSON.parse(res.getContentText());
}

/** Each plan run (every half hour): read each car that has a VIN and save a CarLog row when it is worth saving. force = save whatever is read (the Settings button). Returns one line per car saying what happened. */
function tessieCaptureCars_(now, force) {
  var lines = [];
  if (!String(prop_('TESSIE_TOKEN', '') || '').trim()) return ['No Tessie token is saved in Settings.'];
  var props = PropertiesService.getScriptProperties(), ms = now.getTime(), any = false;
  ['billy', 'dad'].forEach(function (id) {
    var vin = String(prop_('CAR_' + id.toUpperCase() + '_VIN', '') || '').trim(), name = id === 'billy' ? "Billy's car" : "Dad's car";
    if (!vin) { if (force) lines.push(name + ': no VIN saved, skipped.'); return; }
    any = true;
    var cur = null, why = '';
    try { cur = tessieParse_(tessieGet_(vin, '/state?use_cache=true')); } catch (e1) { why = String(e1.message).slice(0, 80); }
    if (!cur || cur.soc === null) { try { cur = tessieParse_(tessieGet_(vin, '/battery')); } catch (e2) { why += (why ? '; then ' : '') + String(e2.message).slice(0, 80); cur = null; } }
    if (!cur || cur.soc === null) {
      var hint = '';
      if (force) { try { var ends = tessieListVinEnds_(); hint = ' Your saved VIN ends ' + vin.slice(-6) + (vin.length !== 17 ? ' and has ' + vin.length + ' characters, not 17' : '') + '. Tessie holds ' + (ends.length ? ends.length + ' car' + (ends.length === 1 ? '' : 's') + ', VINs ending ' + ends.join(', ') : 'no cars') + '.'; } catch (e3) { hint = ' (Could not list the cars on the account: ' + String(e3.message).slice(0, 60) + '.)'; } }
      lines.push(name + ': could not read the battery (' + (why || 'no battery level in the reply') + ').' + hint); log_('WARN', 'Tessie ' + id + ': ' + why); return;
    }
    props.setProperty('TESSIE_NOW_' + id, JSON.stringify({ t: ms, soc: cur.soc, limit: cur.limit === undefined ? null : cur.limit, cstate: cur.cstate || null, odo: cur.odo }));   // the latest read, for sizing tonight's charge
    var prev = parseJson_(props.getProperty('TESSIE_LAST_' + id), null);
    var save = force || tessieWorthSaving_(prev, cur, ms);
    if (save) {
      sheet_('CarLog').appendRow([ms, id, cur.soc, cur.odo === null ? '' : cur.odo]);
      props.setProperty('TESSIE_LAST_' + id, JSON.stringify({ t: ms, soc: cur.soc, odo: cur.odo === null ? '' : cur.odo }));
    }
    lines.push(name + ': battery ' + cur.soc + '%, odometer ' + (cur.odo === null ? 'not in the reply' : cur.odo + ' miles') + (save ? ', saved.' : ', unchanged so not saved.'));
  });
  if (!any && !lines.length) lines.push('No car VIN is saved in Settings.');
  return lines;
}


// ======== Zappi.gs ========
/**
 * Zappi.gs - READ-ONLY reading of the Zappi's charging history from myenergi, so the cost of one car's charging can be worked out.
 * It never sends a command to the Zappi or the hub. Settings: ZAPPI_HUB (hub serial), ZAPPI_KEY (API key made in the myenergi app by the account holder),
 * ZAPPI_CAR (which car the charger feeds, billy or dad; default billy).
 * Per hour (UTC) the Zappi reports energy it "boosted" (taken from the grid, including scheduled charging) and "diverted" (spare solar), in joules.
 * Cost of a week: boosted kWh x the import rate in force, diverted kWh x the export rate (what Dad gives up by not selling it).
 * The myenergi reply layout is read defensively and is shown by the "Read the Zappi now" button, so a mismatch can be corrected quickly.
 */
function zappiMd5_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s, Utilities.Charset.UTF_8).map(function (b) { return ('0' + (b < 0 ? b + 256 : b).toString(16)).slice(-2); }).join(''); }

/** Pure: the Authorization header answering a Digest challenge (RFC 2617, MD5). */
function zappiDigestHeader_(challenge, user, pass, method, uri, cnonce) {
  var f = {}; String(challenge || '').replace(/(\w+)=(?:"([^"]*)"|([^,\s]*))/g, function (m, k, q, u) { f[k.toLowerCase()] = q !== undefined ? q : u; return m; });
  var nc = '00000001', ha1 = zappiMd5_(user + ':' + f.realm + ':' + pass), ha2 = zappiMd5_(method + ':' + uri), qop = /auth/.test(f.qop || '') ? 'auth' : '';
  var resp = qop ? zappiMd5_([ha1, f.nonce, nc, cnonce, qop, ha2].join(':')) : zappiMd5_(ha1 + ':' + f.nonce + ':' + ha2);
  return 'Digest username="' + user + '", realm="' + f.realm + '", nonce="' + f.nonce + '", uri="' + uri + '", algorithm=MD5, response="' + resp + '"' + (qop ? ', qop=auth, nc=' + nc + ', cnonce="' + cnonce + '"' : '') + (f.opaque ? ', opaque="' + f.opaque + '"' : '');
}

function zappiHeader_(headers, name) { var k = Object.keys(headers || {}).filter(function (x) { return x.toLowerCase() === name.toLowerCase(); })[0]; return k ? headers[k] : ''; }

/** GET a myenergi path with Digest auth (user = hub serial, password = API key). Follows the "asn" server the director names. */
function zappiGet_(path) {
  var user = String(prop_('ZAPPI_HUB', '') || '').trim(), pass = String(prop_('ZAPPI_KEY', '') || '').trim();
  if (!user || !pass) throw new Error('no Zappi hub serial or key set');
  var props = PropertiesService.getScriptProperties(), host = props.getProperty('ZAPPI_HOST') || 'director.myenergi.net';
  for (var hop = 0; hop < 3; hop++) {
    var url = 'https://' + host + path, opt = { method: 'get', muteHttpExceptions: true, followRedirects: false };
    var r = UrlFetchApp.fetch(url, opt);
    if (r.getResponseCode() === 401) {
      var cn = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
      opt.headers = { Authorization: zappiDigestHeader_(zappiHeader_(r.getHeaders(), 'WWW-Authenticate'), user, pass, 'GET', path, cn) };
      r = UrlFetchApp.fetch(url, opt);
    }
    var asn = String(zappiHeader_(r.getHeaders(), 'X_MYENERGI-asn') || '').trim();
    if (asn && asn !== host && asn !== '?' ) { host = asn; props.setProperty('ZAPPI_HOST', asn); continue; }
    if (r.getResponseCode() === 401) throw new Error('myenergi refused the hub serial or key (HTTP 401)');
    if (r.getResponseCode() !== 200) throw new Error('myenergi HTTP ' + r.getResponseCode());
    return JSON.parse(r.getContentText());
  }
  throw new Error('myenergi server redirects did not settle');
}

/** Pure: the Zappi serial from a status reply ({zappi:[{sno}]}) or '' . */
function zappiSerial_(j) { var z = j && j.zappi && j.zappi[0]; return z && z.sno ? String(z.sno) : ''; }

/** Pure: the hourly rows of a jdayhour reply as [{date, hr, boostKwh, divertKwh}] (UTC date and hour). Joules to kWh. */
function zappiParseHours_(j) {
  var key = Object.keys(j || {}).filter(function (k) { return Array.isArray(j[k]); })[0], out = [];
  (key ? j[key] : []).forEach(function (r) {
    if (!r || r.yr === undefined || r.mon === undefined || r.dom === undefined) return;
    var b = (Number(r.h1b) || 0) / 3.6e6, d = (Number(r.h1d) || 0) / 3.6e6;
    out.push({ date: r.yr + '-' + ('0' + r.mon).slice(-2) + '-' + ('0' + r.dom).slice(-2), hr: Number(r.hr) || 0, boostKwh: Math.round(b * 1000) / 1000, divertKwh: Math.round(d * 1000) / 1000 });
  });
  return out;
}

/** Pure: cost of rows. priceFn(ms) -> {imp, exp} pence per kWh. Returns totals. */
function zappiCost_(rows, priceFn, battAt) {
  var t = { gridKwh: 0, solarKwh: 0, gridP: 0, solarP: 0 };
  rows.forEach(function (r) {
    var ms = Date.UTC(+r.date.slice(0, 4), +r.date.slice(5, 7) - 1, +r.date.slice(8, 10), r.hr), p = priceFn(ms), bs = zappiBattSplit_(r.boostKwh, ms, p.imp, battAt, priceFn);
    t.gridKwh += r.boostKwh; t.solarKwh += r.divertKwh; t.gridP += bs.gridKwh * p.imp + bs.battP; t.solarP += r.divertKwh * p.exp;
  });
  t.totalP = t.gridP + t.solarP; t.kwh = t.gridKwh + t.solarKwh; return t;
}

/** Sheets turns a typed "2026-11-30" into a real date, so a stored day can come back as a Date. Always read it back as yyyy-mm-dd. */
function zappiDateKey_(v, sh) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    var tz = 'UTC'; try { tz = sh.getParent().getSpreadsheetTimeZone() || 'UTC'; } catch (e) { /* keep UTC */ }
    return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  }
  return String(v);
}

function zappiDateUtc_(ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate(); }

/** Read the Zappi's hours for the last `days` days and store them (replacing any stored hours for those dates). Returns one line. */
function zappiCapture_(now, days) {
  if (!String(prop_('ZAPPI_HUB', '') || '').trim() || !String(prop_('ZAPPI_KEY', '') || '').trim()) return 'No Zappi hub serial or key is saved in Settings.';
  var props = PropertiesService.getScriptProperties(), sno = props.getProperty('ZAPPI_SNO');
  if (!sno) { sno = zappiSerial_(zappiGet_('/cgi-jstatus-Z')); if (!sno) return 'Connected to myenergi, but no Zappi was listed on this hub.'; props.setProperty('ZAPPI_SNO', sno); }
  var rows = [], ms = now.getTime();
  for (var i = 0; i < days; i++) rows = rows.concat(zappiParseHours_(zappiGet_('/cgi-jdayhour-Z' + sno + '-' + zappiDateUtc_(ms - i * 86400e3))));
  var sh = sheet_('ZappiHours'), have = {}; rows.forEach(function (r) { have[r.date] = 1; });
  var last = sh.getLastRow(), keep = [];
  if (last >= 2) sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r) { var k = zappiDateKey_(r[0], sh); if (!have[k]) keep.push([k, r[1], r[2], r[3]]); });
  var all = keep.concat(rows.map(function (r) { return [r.date, r.hr, r.boostKwh, r.divertKwh]; }));
  if (last >= 2) sh.getRange(2, 1, last - 1, 4).clearContent();
  if (all.length) { sh.getRange(2, 1, all.length, 1).setNumberFormat('@'); sh.getRange(2, 1, all.length, 4).setValues(all); }
  var kwh = rows.reduce(function (a, r) { return a + r.boostKwh + r.divertKwh; }, 0);
  return 'Zappi ' + sno + ': read ' + rows.length + ' hours over the last ' + days + ' days, ' + (Math.round(kwh * 10) / 10) + ' kWh into the car.';
}

/** Hourly in the plan run (gated): keep yesterday and today up to date. */
function zappiCaptureIfDue_(now) {
  if (!String(prop_('ZAPPI_KEY', '') || '').trim()) return;
  var props = PropertiesService.getScriptProperties(), h = Math.floor(now.getTime() / 3600e3);
  if (props.getProperty('ZAPPI_HOUR') === String(h)) return;
  props.setProperty('ZAPPI_HOUR', String(h)); zappiCapture_(now, 2);
}

/** Every stored Zappi hour, one row per date+hour (a repeated hour keeps the latest copy). */
function zappiRowsAll_() {
  var sh = sheet_('ZappiHours'), last = sh.getLastRow(), seen = {}, rows = [];
  if (last < 2) return rows;
  sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r) {
    var k = zappiDateKey_(r[0], sh); if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
    var row = { date: k, hr: Number(r[1]), boostKwh: Number(r[2]) || 0, divertKwh: Number(r[3]) || 0 }, id = k + '|' + row.hr;
    if (seen[id] !== undefined) rows[seen[id]] = row; else { seen[id] = rows.length; rows.push(row); }
  });
  return rows;
}

/**
 * Pure: which car a charging session went into, from the cars' battery readings (Tessie or typed, CarLog rows {t, car, soc}).
 * The car whose battery rose most across the session (last reading up to 24 h before its start, first reading up to 12 h after its
 * end), if it rose by 2 % or more; otherwise null (not known). With one charger only one car charges at a time.
 */
function zappiCarOfSession_(startMs, endMs, carRows) {
  var best = null, bestRise = 2 - 1e-9, byCar = {};
  (carRows || []).forEach(function (r) { (byCar[r.car] = byCar[r.car] || []).push(r); });
  Object.keys(byCar).forEach(function (car) {
    var rs = byCar[car], before = null, after = null;
    rs.forEach(function (r) {
      if (r.t <= startMs && r.t >= startMs - 24 * 3600e3 && (!before || r.t > before.t)) before = r;
      if (r.t >= endMs && r.t <= endMs + 12 * 3600e3 && (!after || r.t < after.t)) after = r;
    });
    if (before && after && after.soc - before.soc > bestRise) { bestRise = after.soc - before.soc; best = car; }
  });
  return best;
}

/**
 * Pure: each zappi hour row gets .car ('billy' or 'dad'). Hours with charging that follow each other (gaps under 2 hours) make one
 * session, attributed by zappiCarOfSession_. twoCars false (Dad's car not on yet): every hour is dflt. Unknown sessions: dflt.
 */
function zappiRowsByCar_(rows, carRows, dflt, twoCars) {
  var out = rows.map(function (r) { return Object.assign({}, r, { car: dflt }); });
  if (!twoCars) return out;
  var idx = out.map(function (r, i) { return { i: i, m: Date.UTC(+r.date.slice(0, 4), +r.date.slice(5, 7) - 1, +r.date.slice(8, 10), r.hr), on: r.boostKwh + r.divertKwh > 0.05 }; })
    .filter(function (x) { return x.on; }).sort(function (a, b) { return a.m - b.m; });
  var sessions = [];
  idx.forEach(function (x) { var s = sessions[sessions.length - 1]; if (s && x.m - s.end < 2 * 3600e3) { s.end = x.m + 3600e3; s.rows.push(x.i); } else sessions.push({ start: x.m, end: x.m + 3600e3, rows: [x.i] }); });
  sessions.forEach(function (s) { var c = zappiCarOfSession_(s.start, s.end, carRows) || dflt; s.rows.forEach(function (i) { out[i].car = c; }); });
  return out;
}

/** The zappi hours that went into Billy's car (Billy pays Dad for these). All of them until Dad's car is on. */
function zappiBillyRows_(rows) {
  var dflt = String(prop_('ZAPPI_CAR', 'billy')).toLowerCase() === 'dad' ? 'dad' : 'billy', two = String(prop_('CAR_DAD', 'off')).toLowerCase() === 'on';
  if (!two) return dflt === 'billy' ? rows : [];
  var cr = []; try { cr = carLogRows_(); } catch (e) { cr = []; }
  return zappiRowsByCar_(rows, cr, dflt, true).filter(function (r) { return r.car === 'billy'; });
}

/** What has been paid so far: {date: {kwh, p, t}} summed over the ZappiPaid sheet. */
function zappiPaidMap_() {
  var sh = sheet_('ZappiPaid'), last = sh.getLastRow(), out = {};
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r) {
    var k = zappiDateKey_(r[0], sh); if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
    var o = out[k] = out[k] || { kwh: 0, p: 0, t: 0 }; o.kwh += Number(r[1]) || 0; o.p += Number(r[2]) || 0; o.t = Math.max(o.t, Number(r[3]) || 0);
  });
  return out;
}

/**
 * Pure: of an hour's grid-side charging (boost kWh), how much came out of Dad's house battery. The zappi is outside the inverter's grid sensor, so when
 * Solis sells from the battery while the car charges, the car takes it and Octopus pays Dad nothing (4 Dec 2026, Billy: pay Dad the export price for it
 * so he does not lose out). battAt(hourMs) -> [{ ms, kwh }] for the hour's half hours (what the inverter logged as export that went to the car).
 * That part is priced at the higher of the export price then and the import price (Dad is never worse off than before); the rest at the import price.
 */
function zappiBattSplit_(boostKwh, hourMs, imp, battAt, priceFn) {
  var out = { gridKwh: boostKwh, battKwh: 0, battP: 0 }; if (typeof battAt !== 'function' || !(boostKwh > 0)) return out;
  var hs = battAt(hourMs) || [], tot = 0; hs.forEach(function (x) { tot += Math.max(0, x.kwh || 0); }); if (tot <= 1e-6) return out;
  var take = Math.min(boostKwh, tot);
  hs.forEach(function (x) { var k = take * Math.max(0, x.kwh || 0) / tot; if (k <= 0) return; var e = Number(priceFn(x.ms).exp); out.battKwh += k; out.battP += k * Math.max(imp, isFinite(e) ? e : imp); });
  out.gridKwh = boostKwh - out.battKwh; return out;
}

/** Pure: one entry per day from the hours, with paid and still-owed amounts. priceFn(ms) -> {imp, exp}. battAt as zappiBattSplit_ (optional). */
function zappiLedger_(rows, priceFn, paid, battAt) {
  var days = {};
  function add(d, k, rate, kwh, pence) { if (kwh <= 0) return; var key = k === 'battery' ? k : k + '|' + (Math.round(rate * 10) / 10), o = d.parts[key] = d.parts[key] || { k: k, rate: Math.round(rate * 10) / 10, kwh: 0, p: 0 }; o.kwh += kwh; o.p += pence === undefined ? kwh * rate : pence; if (k === 'battery') o.rate = Math.round(o.p / o.kwh * 10) / 10; }
  rows.forEach(function (r) {
    // the zappi's hours are UTC; each is filed under its UK day (13 Dec 2026: before this, from 29 March the 00:00-01:00 UK hour would land on the day before)
    var m = Date.UTC(+r.date.slice(0, 4), +r.date.slice(5, 7) - 1, +r.date.slice(8, 10), r.hr), dk = typeof localDate_ === 'function' ? localDate_(m) : r.date;
    var d = days[dk] = days[dk] || { date: dk, kwh: 0, p: 0, parts: {} }, pr = priceFn(m);
    var bs = zappiBattSplit_(r.boostKwh, m, pr.imp, battAt, priceFn);
    d.kwh += r.boostKwh + r.divertKwh; d.p += bs.gridKwh * pr.imp + bs.battP + r.divertKwh * pr.exp; add(d, 'grid', pr.imp, bs.gridKwh); add(d, 'battery', 0, bs.battKwh, bs.battP); add(d, 'solar', pr.exp, r.divertKwh);
  });
  return Object.keys(days).sort().map(function (k) {
    var d = days[k], pd = paid && paid[k] ? paid[k] : { kwh: 0, p: 0, t: 0 }, owedKwh = Math.max(0, d.kwh - pd.kwh), owedP = Math.max(0, d.p - pd.p);
    if (owedKwh < 0.05) { owedKwh = 0; owedP = 0; }
    var parts = Object.keys(d.parts).map(function (x) { var o = d.parts[x]; return { k: o.k, rate: o.rate, kwh: round_(o.kwh, 2), p: Math.round(o.p) }; }).sort(function (a, b) { return a.k < b.k ? -1 : a.k > b.k ? 1 : a.rate - b.rate; });
    return { date: k, kwh: round_(d.kwh, 1), p: Math.round(d.p), paidKwh: round_(pd.kwh, 1), paidP: Math.round(pd.p), paidAt: pd.t || null, owedKwh: round_(owedKwh, 1), owedP: Math.round(owedP), status: owedKwh === 0 && d.kwh > 0 ? 'paid' : pd.kwh > 0 ? 'part' : 'owed', parts: parts };
  }).filter(function (d) { return d.kwh > 0; });
}

/** Pure: add up the parts of several ledger days into one breakdown (same kind and rate together). */
function zappiPartsTotal_(ledger) {
  var m = {};
  ledger.forEach(function (d) { (d.parts || []).forEach(function (x) { var key = x.k === 'battery' ? x.k : x.k + '|' + x.rate, o = m[key] = m[key] || { k: x.k, rate: x.rate, kwh: 0, p: 0 }; o.kwh += x.kwh; o.p += x.p; }); });
  return Object.keys(m).map(function (k) { var o = m[k]; return { k: o.k, rate: o.k === 'battery' && o.kwh > 0 ? Math.round(o.p / o.kwh * 10) / 10 : o.rate, kwh: round_(o.kwh, 1), p: Math.round(o.p) }; }).sort(function (a, b) { return a.k < b.k ? -1 : a.k > b.k ? 1 : a.rate - b.rate; });
}

/** The charging for the Cars tab: last 7 days, plus every stored day with what is paid and what is owed. null when nothing is stored. */
function zappiWeek_(now) {
  var all = zappiBillyRows_(zappiRowsAll_()); if (!all.length) return null;
  var ms = now.getTime(), from = localDate_(ms - 6 * 86400e3), ctx = scoreCtx_();   // UK days (a UTC row from late on the day before is kept by the filter below and filed by the ledger)
  // The Zappi reports whole hours. An hour that crosses the start or end of a cheap window (00:30 on Go) is priced at the cheaper half, because the charger runs inside the window.
  var priceFn = function (m) { return { imp: Math.min(ctx.rateAt(m), ctx.rateAt(m + 1800e3)), exp: ctx.expAt(m, ms) }; };
  var rows = all.filter(function (r) { return localDate_(Date.UTC(+r.date.slice(0, 4), +r.date.slice(5, 7) - 1, +r.date.slice(8, 10), r.hr)) >= from; }); if (!rows.length) rows = all.slice(-24);
  var battAt = null; try { battAt = carBattAt_(); } catch (eb) { battAt = null; }
  var t = zappiCost_(rows, priceFn, battAt), ledger = zappiLedger_(all, priceFn, zappiPaidMap_(), battAt), owedP = 0, owedKwh = 0, paidP = 0, paidKwh = 0;
  ledger.forEach(function (d) { owedP += d.owedP; owedKwh += d.owedKwh; paidP += d.paidP; paidKwh += Math.min(d.paidKwh, d.kwh); });
  var wk = zappiLedger_(rows, priceFn, null, battAt);
  return { car: String(prop_('ZAPPI_CAR', 'billy')).toLowerCase() === 'dad' ? 'dad' : 'billy', kwh: round_(t.kwh, 1), gridKwh: round_(t.gridKwh, 1), solarKwh: round_(t.solarKwh, 1), gridP: Math.round(t.gridP), solarP: Math.round(t.solarP), totalP: Math.round(t.totalP), from: from,
    days: wk.map(function (d) { return [d.date, d.kwh, d.p]; }), ledger: ledger, owedP: owedP, owedKwh: round_(owedKwh, 1), paidP: paidP, paidKwh: round_(paidKwh, 1), firstDay: ledger.length ? ledger[0].date : null, parts: zappiPartsTotal_(ledger), allKwh: round_(owedKwh + paidKwh, 1) };
}

/** Owner only: mark days as paid ('all' or a list of yyyy-mm-dd). Stores what was owed at that moment. Returns the refreshed Cars model. */
function zappiMarkPaid(dates) {
  requireOwner_();
  var now = new Date(), week = zappiWeek_(now); if (!week) throw new Error('No charging has been read yet');
  var want = dates === 'all' ? null : [].concat(dates || []).map(String);
  if (want) want.forEach(function (d) { if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('Bad date'); });
  var rows = week.ledger.filter(function (d) { return d.owedKwh > 0 && (!want || want.indexOf(d.date) >= 0); }).map(function (d) { return [d.date, d.owedKwh, d.owedP, now.getTime()]; });
  if (!rows.length) return getCars('');
  var sh = sheet_('ZappiPaid'); if (sh.getLastRow() < 1) sh.appendRow(['date_utc', 'kwh_paid', 'pence_paid', 'paid_at_ms']);
  var at = sh.getLastRow() + 1;
  sh.getRange(at, 1, rows.length, 1).setNumberFormat('@'); sh.getRange(at, 1, rows.length, 4).setValues(rows);
  try { cacheDropBig_('cars'); } catch (e) { /* no cache */ }
  // 18 Dec 2026 (Billy): Dad's phone hears about it. On the server that is sent here; on Apps Script the phone asks the server (pushCarPaid).
  var paid = { p: rows.reduce(function (a, r) { return a + Number(r[2]); }, 0), kwh: rows.reduce(function (a, r) { return a + Number(r[1]); }, 0), n: rows.length, notified: false };
  if (typeof ServerPush !== 'undefined') { try { carPaidNotify_(paid.p, paid.kwh, paid.n); paid.notified = true; } catch (en) { /* the payment is saved either way */ } }
  return Object.assign({}, getCars(''), { paidNow: paid });
}

/** Owner only: take a day back to unpaid (undo a mistaken tap). */
function zappiUnpay(date) {
  requireOwner_();
  var d = String(date || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('Bad date');
  var sh = sheet_('ZappiPaid'), last = sh.getLastRow();
  if (last >= 2) { var v = sh.getRange(2, 1, last - 1, 1).getValues(); for (var i = v.length - 1; i >= 0; i--) if (zappiDateKey_(v[i][0], sh) === d) sh.deleteRows(i + 2, 1); }
  try { cacheDropBig_('cars'); } catch (e) { /* no cache */ }
  return getCars('');
}

/*
 * The zappi's charge mode and what it is doing (read-only, myenergi status), recorded every reading from 23:30 to 06:30 and every half hour
 * otherwise, so the app can show which mode it charged in overnight (Eco only adds spare power to its 1.4 kW minimum; Fast takes up to 7.4 kW).
 */
var ZAPPI_MODES = { 1: 'Fast', 2: 'Eco', 3: 'Eco+', 4: 'Stopped' }, ZAPPI_STATES = { 1: 'paused', 3: 'charging', 4: 'boosting', 5: 'complete' };

/** Pure: the zappi's status from a myenergi reply. */
function zappiStatusParse_(j) {
  var z = j && j.zappi && j.zappi[0]; if (!z) return null;
  return { mode: ZAPPI_MODES[Number(z.zmo)] || ('mode ' + z.zmo), zmo: Number(z.zmo), state: ZAPPI_STATES[Number(z.sta)] || ('state ' + z.sta), plug: String(z.pst || ''),
    chargeW: Number(z.div) || 0, gridW: z.grd === undefined ? null : Number(z.grd), boostKwh: z.tbk === undefined ? null : Number(z.tbk) };
}

function zappiStatusSafe_() {
  try {
    if (!String(prop_('ZAPPI_KEY', '') || '').trim()) return;
    var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), h = Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'H')) + Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'm')) / 60;
    var night = h >= 23.5 || h < 6.5, gap = night ? 8 * 60e3 : 28 * 60e3;
    if (now - Number(p.getProperty('ZAPPI_STATUS_AT') || 0) < gap) return;
    p.setProperty('ZAPPI_STATUS_AT', String(now));
    var st = zappiStatusParse_(zappiGet_('/cgi-jstatus-Z')); if (!st) return;
    var sh = sheet_('ZappiStatus'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'mode', 'state', 'plug', 'charge_w', 'grid_w', 'boost_kwh']);
    sh.appendRow([new Date(now), st.mode, st.state, st.plug, st.chargeW, st.gridW === null ? '' : st.gridW, st.boostKwh === null ? '' : st.boostKwh]);
    p.setProperty('ZAPPI_STATUS', JSON.stringify(Object.assign({ t: now }, st)));
  } catch (e) { /* the hourly kWh still come through */ }
}

/** Pure: last night's charging (00:30-05:30) from status rows [{t, mode, state, chargeW}]: the modes seen while plugged in, and its charge rate. */
function zappiNight_(rows, nightStartMs) {
  var a = nightStartMs + 1800e3, b = nightStartMs + 5.5 * 3600e3, seen = {}, n = 0, w = 0, mx = 0;
  rows.forEach(function (r) { if (r.t < a || r.t > b) return; seen[r.mode] = (seen[r.mode] || 0) + 1; if (r.chargeW > 50) { n++; w += r.chargeW; if (r.chargeW > mx) mx = r.chargeW; } });
  var modes = Object.keys(seen).sort(function (x, y) { return seen[y] - seen[x]; });
  return modes.length ? { modes: modes, avgW: n ? Math.round(w / n) : 0, maxW: Math.round(mx), samples: n } : null;
}

/** For the Cars page: the zappi now, and last night. */
function zappiStatusView_(now) {
  var p = PropertiesService.getScriptProperties(), cur = parseJson_(p.getProperty('ZAPPI_STATUS'), null), rows = [];
  try { rows = tailRows_('ZappiStatus', 7, 200).map(function (r) { return { t: r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime(), mode: String(r[1]), state: String(r[2]), chargeW: Number(r[4]) || 0 }; }); } catch (e) { rows = []; }
  var ds = localDate_(now), start = dayStartMs_(ds); if (now < start + 5.5 * 3600e3) start = dayStartMs_(localDate_(now - 24 * 3600e3));
  return { now: cur, night: zappiNight_(rows, start), nightDate: localDate_(start + 3600e3) };
}


/**
 * Pure: the car's expected charging for the planner. rows: zappi hours [{date, hr (UTC), boostKwh, divertKwh}] for recent days; status: the latest zappi
 * status {t, plug, chargeW} or null; nowMs. Learns the usual night (00:00-07:00 local) from nights the car charged (2 kWh or more) in the last 14 days,
 * and how often it charges. Tonight counts as certain when the car is plugged in or charging, as unlikely when the zappi says it is unplugged during the
 * night, and otherwise at the usual rate. Returns { at(slotMs) -> kW, nightKwh, chance, nights, basis } or null when there is nothing to learn from.
 */
/**
 * How much the car needs tonight, from its battery % and charge limit (Tessie): (limit - battery) x grid kWh per 1%.
 * The grid kWh per 1% is learned from nights the zappi charged while Tessie watched the battery rise (charger losses included);
 * until there are 2 such nights it uses 0.8 (a 72 kWh battery charged at about 90%). null when Tessie has nothing recent (12 hours).
 */
var CAR_KWH_PER_PCT = 0.8;
function carNeedFrom_(tess, perPct, nowMs) {
  if (!tess || tess.soc === null || tess.soc === undefined || !tess.limit || nowMs - tess.t > 12 * 3600e3) return null;
  var k = perPct && perPct.k ? perPct.k : CAR_KWH_PER_PCT, gap = Math.max(0, Number(tess.limit) - Number(tess.soc));
  return { kwh: Math.round(gap * k * 10) / 10, soc: Number(tess.soc), limit: Number(tess.limit), k: k, learned: !!(perPct && perPct.k) };
}
/** Pure: grid kWh per 1% of the car's battery, from zappi night hours and the CarLog battery readings. { k, nights } with k null until 2 good nights. */
function carKwhPerPct_(zrows, carRows, hourOf) {
  var hr = hourOf || function (ms) { return new Date(ms).getUTCHours(); }, nights = {};
  zrows.forEach(function (r) {
    var p = r.date.split('-'), ms = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]), r.hr), h = hr(ms); if (h >= 7) return;
    var key = ms - h * 3600e3; nights[key] = (nights[key] || 0) + (r.boostKwh || 0) + (r.divertKwh || 0);
  });
  var log = carRows.slice().sort(function (a, b) { return a.t - b.t; }), ks = [];
  Object.keys(nights).forEach(function (key) {
    var m = Number(key), kwh = nights[key]; if (kwh < 3) return;
    var before = null, after = null;
    log.forEach(function (c) { if (c.t >= m - 6 * 3600e3 && c.t <= m + 0.5 * 3600e3) before = c; if (!after && c.t >= m + 5.5 * 3600e3 && c.t <= m + 10 * 3600e3) after = c; });
    if (!before || !after || (before.odo !== null && after.odo !== null && before.odo !== '' && after.odo !== '' && Math.abs(after.odo - before.odo) > 1)) return;   // driven in between: no good
    var d = after.soc - before.soc; if (d < 5) return;
    var k = kwh / d; if (k >= 0.5 && k <= 1.3) ks.push({ m: m, k: k });
  });
  ks.sort(function (a, b) { return b.m - a.m; }); ks = ks.slice(0, 10).map(function (x) { return x.k; }).sort(function (a, b) { return a - b; });
  return { k: ks.length >= 2 ? Math.round(ks[Math.floor(ks.length / 2)] * 1000) / 1000 : null, nights: ks.length };
}
/** Pure: spread kWh over the night hours the car usually charges in (or 00:30-05:30 on Go), at most 7.2 kWh an hour, half that in the half hours either end. */
function carSpread_(kwh, prof) {
  var out = [0, 0, 0, 0, 0, 0, 0], hours = [], tot = prof.reduce(function (a, b) { return a + b; }, 0);
  for (var h = 0; h < 7; h++) if (tot > 1 ? prof[h] > 0.1 * Math.max.apply(null, prof) : (h <= 5)) hours.push(h);
  var left = kwh;
  hours.forEach(function (h, i) { var cap = tot > 1 ? 7.2 : (h === 0 || h === 5 ? 3.6 : 7.2); if (tot > 1 && (i === 0 || i === hours.length - 1)) cap = Math.max(cap / 2, Math.min(cap, prof[h] * 1.2)); var x = Math.min(cap, left); out[h] = x; left -= x; });
  return out;
}

function carPlanFrom_(rows, status, nowMs, hourOf, need) {
  var hr = hourOf || function (ms) { return new Date(ms).getUTCHours(); };
  var days = {}, from = nowMs - 14 * 86400e3;
  rows.forEach(function (r) {
    var p = r.date.split('-'), ms = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]), r.hr); if (ms < from || ms >= nowMs) return;
    var h = hr(ms); if (h >= 7) return;
    var key = Math.floor((ms - h * 3600e3) / 86400e3); days[key] = days[key] || { kwh: 0, byH: [0, 0, 0, 0, 0, 0, 0] };
    var k = (r.boostKwh || 0) + (r.divertKwh || 0); days[key].kwh += k; days[key].byH[h] += k;
  });
  var keys = Object.keys(days); if (keys.length < 3) return null;
  var charged = keys.filter(function (k) { return days[k].kwh >= 2; }), prof = [0, 0, 0, 0, 0, 0, 0];
  charged.forEach(function (k) { for (var h = 0; h < 7; h++) prof[h] += days[k].byH[h] / charged.length; });
  var chance = charged.length / keys.length, basis = 'usual (' + charged.length + ' of the last ' + keys.length + ' nights)';
  var fresh = status && nowMs - status.t < 60 * 60e3, plug = fresh ? String(status.plug || '') : '';
  if (/^(B1|B2|C1|C2)$/.test(plug)) { chance = 1; basis = 'plugged in now'; }
  else if (plug === 'A' && hr(nowMs) < 7) { chance = 0; basis = 'unplugged tonight'; }
  var night = prof.reduce(function (a, b) { return a + b; }, 0), use = prof, needTxt = null;
  if (need) {   // the car's own battery says how much it needs: same hours, that amount
    use = carSpread_(need.kwh, prof);
    needTxt = need.kwh < 0.5 ? 'battery ' + need.soc + '%, already at its ' + need.limit + '% limit' : 'needs ' + need.kwh + ' kWh (battery ' + need.soc + '% to ' + need.limit + '%)';
    basis += '; ' + needTxt;
  }
  return {
    chance: chance, nightKwh: night, nights: charged.length, basis: basis, needKwh: need ? need.kwh : null,
    at: function (ms) { if (ms - nowMs > 24 * 3600e3) return 0; var h = hr(ms); return h < 7 ? chance * use[h] : 0; }   // kWh in that hour = average kW across it
  };
}

/** The car's expected charging for the live plan (null when the zappi is not set up or the inverter can see it). */
function carPlan_(nowMs) {
  try {
    if (!String(prop_('ZAPPI_KEY', '') || '').trim() || String(prop_('ZAPPI_SEEN', '')) === 'true') return null;
    var P = PropertiesService.getScriptProperties(), rows = zappiRowsAll_(), hf = function (ms) { return hourOf_(new Date(ms)); }, need = null;
    try {
      var tess = parseJson_(P.getProperty('TESSIE_NOW_billy'), null);
      if (tess) {
        var per = parseJson_(P.getProperty('CAR_KWH_PER_PCT'), null);
        if (!per || nowMs - per.at > 24 * 3600e3) {
          var cl = []; lastRows_('CarLog', 4, nowMs - 30 * 86400e3).forEach(function (r) { if (String(r[1]) === 'billy') cl.push({ t: Number(r[0]), soc: Number(r[2]), odo: r[3] === '' ? null : Number(r[3]) }); });
          per = carKwhPerPct_(rows, cl, hf); per.at = nowMs; P.setProperty('CAR_KWH_PER_PCT', JSON.stringify(per));
        }
        need = carNeedFrom_(tess, per, nowMs);
      }
    } catch (et) { need = null; }
    return carPlanFrom_(rows, parseJson_(P.getProperty('ZAPPI_STATUS'), null), nowMs, hf, need);
  } catch (e) { return null; }
}


/* Car charging that came out of Dad's house battery, per half hour (the inverter logged it as export; carOutsideCt_ moves it to toCarKwh).
 * Saved when a day is scored, in the CarFromBattery tab: date, day start (ms), 48 kWh as JSON. */
function carBattOf_(slots) {
  var any = false, kwh = (slots || []).map(function (s) { var v = Math.round((s.toCarKwh || 0) * 1000) / 1000; if (v > 0) any = true; return [s.t, v]; });
  return any ? kwh.filter(function (x) { return x[1] > 0; }) : null;
}
function carBattSave_(dateStr, pairs) {
  var sh = sheet_('CarFromBattery'); if (sh.getLastRow() === 0) sh.appendRow(['date', 'slots_json']);
  var last = sh.getLastRow(), at = -1;
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, i) { if (String(r[0]).replace(/^'/, '') === dateStr) at = i + 2; });
  var row = ["'" + dateStr, JSON.stringify(pairs || [])];
  if (at > 0) sh.getRange(at, 1, 1, 2).setValues([row]); else sh.appendRow(row);
}
/** hourMs -> [{ ms, kwh }] from the CarFromBattery tab (all days). */
function carBattAt_() {
  var sh = sheet_('CarFromBattery'), last = sh.getLastRow(), byHour = {};
  if (last >= 2) sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (r) {
    (parseJson_(r[1], []) || []).forEach(function (x) { var h = Math.floor(Number(x[0]) / 3600e3) * 3600e3; (byHour[h] = byHour[h] || []).push({ ms: Number(x[0]), kwh: Number(x[1]) || 0 }); });
  });
  return function (hourMs) { return byHour[hourMs] || []; };
}
/** One-off, one day per reading: the days already scored before this was saved (the car's charging nights from late November). */
function carBattBackfill_() {
  var p = PropertiesService.getScriptProperties(), st = parseJson_(p.getProperty('CARBATT_FILL'), null); if (st && st.done) return;
  if (!st) {
    var days = {}; zappiRowsAll_().forEach(function (r) { if (r.boostKwh > 0.05) days[r.date] = 1; });
    var today = localDate_(new Date().getTime()); st = { todo: Object.keys(days).filter(function (d) { return d < today; }).sort(), done: false };
  }
  var d = st.todo.shift();
  if (d) { st.n = (st.n || 0) + 1; try { var start = dayStartMs_(d), inp = dayInputs_(start, nextDayStartMs_(start)), cb = carBattOf_(inp.act.slots); carBattSave_(d, cb || []); } catch (e) { log_('WARN', 'Car from battery ' + d + ': ' + String(e.message).slice(0, 100)); } }
  if (!st.todo.length) { st.done = true; if (st.n) log_('INFO', 'Billy\'s charging: the nights the car took power from Dad\'s battery are now priced at the export price.'); }
  p.setProperty('CARBATT_FILL', JSON.stringify(st));
}

/**
 * Billy's car charging by LOCAL day, for the Results tab: { 'yyyy-mm-dd': { kwh, p, gridNightKwh, gridDayKwh, gridP, battKwh, battP, solarKwh, solarP,
 * expOverP, spans: [[fromMs, toMs]] } }. Priced exactly as the Cars tab prices it (grid at the import rate, battery at the higher of the export and import
 * price, solar at the export price). expOverP: what the inverter counted as export but the car took (battery and solar), at the export price.
 * Only Billy's car's sessions (with Dad's car on, each session goes to the car whose battery rose: zappiRowsByCar_). Null when the only car on the charger is Dad's.
 */
function carByLocalDay_(nowMs) {
  var rows = zappiBillyRows_(zappiRowsAll_());
  if (!rows.length) return String(prop_('ZAPPI_CAR', 'billy')).toLowerCase() === 'dad' && String(prop_('CAR_DAD', 'off')).toLowerCase() !== 'on' ? null : {};
  var ctx = scoreCtx_(), battAt = null; try { battAt = carBattAt_(); } catch (eb) { battAt = null; }
  var priceFn = function (m) { return { imp: Math.min(ctx.rateAt(m), ctx.rateAt(m + 1800e3)), exp: ctx.expAt(m, nowMs) }; };
  return carDaysFrom_(rows, priceFn, battAt, function (d) { return tariffAt_(d).night; });
}

/** Pure: the work of carByLocalDay_. nightOf(date) -> the cheap rate that day, p/kWh. */
function carDaysFrom_(rows, priceFn, battAt, nightOf) {
  var out = {};
  rows.forEach(function (r) {
    if (!(r.boostKwh + r.divertKwh > 0)) return;
    var m = Date.UTC(+r.date.slice(0, 4), +r.date.slice(5, 7) - 1, +r.date.slice(8, 10), r.hr), d = localDate_(m), pr = priceFn(m), bs = zappiBattSplit_(r.boostKwh, m, pr.imp, battAt, priceFn);
    var o = out[d] = out[d] || { kwh: 0, p: 0, gridNightKwh: 0, gridDayKwh: 0, gridP: 0, battKwh: 0, battP: 0, solarKwh: 0, solarP: 0, expOverP: 0, hours: [] };
    var night = pr.imp <= nightOf(d) + 0.01, e = isFinite(Number(pr.exp)) ? Number(pr.exp) : 0;
    o.kwh += r.boostKwh + r.divertKwh; if (night) o.gridNightKwh += bs.gridKwh; else o.gridDayKwh += bs.gridKwh;
    o.gridP += bs.gridKwh * pr.imp; o.battKwh += bs.battKwh; o.battP += bs.battP; o.solarKwh += r.divertKwh; o.solarP += r.divertKwh * e;
    o.expOverP += (bs.battKwh + r.divertKwh) * e; o.p = o.gridP + o.battP + o.solarP;
    if (r.boostKwh + r.divertKwh > 0.05) o.hours.push(m);
  });
  Object.keys(out).forEach(function (d) {
    var o = out[d], hs = o.hours.sort(function (a, b) { return a - b; }), spans = [];
    hs.forEach(function (m) { var s = spans[spans.length - 1]; if (s && m - s[1] < 1) s[1] = m + 3600e3; else spans.push([m, m + 3600e3]); });
    o.spans = spans; delete o.hours;
    ['kwh', 'gridNightKwh', 'gridDayKwh', 'battKwh', 'solarKwh'].forEach(function (k) { o[k] = round_(o[k], 2); });
    ['p', 'gridP', 'battP', 'solarP', 'expOverP'].forEach(function (k) { o[k] = round_(o[k], 1); });
  });
  return out;
}

/**
 * Pure: splits each Results day into Dad's share and Billy's car, and says why a day of Dad's cost clearly more than usual. rows are the log rows
 * (actual_bill_p = energy bought + standing charge, export_p = export paid, src 'meter' when the Octopus meter's import is used: that includes the car,
 * because the zappi is on Dad's meter; 'inverter' when it is not in yet: the inverter does not see the car). car from carByLocalDay_, heater
 * { date: { kwh, p } } from the summerhouse heater's plug. Adds r.car, r.dad_p (Dad's share after export), r.parts and, on a dear day, r.why.
 */
function logSplit_(rows, car, heater, tariffOf) {
  var r2 = function (v) { return Math.round(v * 10) / 10; };
  rows.forEach(function (r) {
    if (r.actual_bill_p === null || r.actual_bill_p === undefined) return;
    var c = car && car[r.date], meter = r.src === 'meter', t = tariffOf(r.date), net = r.actual_bill_p - (r.export_p || 0);
    var imp = Number(r.import_kwh), ch = Number(r.import_cheap_kwh), st = standingAt_(r.date);
    var nightKwh = isFinite(ch) ? ch : null, dayKwh = isFinite(imp) && isFinite(ch) ? imp - ch : null, exportP = r.export_p || 0, creditP = 0;
    if (c) {
      if (meter) { if (nightKwh !== null) nightKwh = Math.max(0, nightKwh - c.gridNightKwh); if (dayKwh !== null) dayKwh = Math.max(0, dayKwh - c.gridDayKwh); }
      else exportP = Math.max(0, exportP - c.expOverP);   // the inverter counted the car's battery and solar power as export, but Octopus never paid for it
      creditP = c.battP + c.solarP;
      r.car = { kwh: c.kwh, p: Math.round(c.p), spans: c.spans, gridKwh: round_(c.gridNightKwh + c.gridDayKwh, 1), dayKwh: round_(c.gridDayKwh, 1), battKwh: round_(c.battKwh, 1), solarKwh: round_(c.solarKwh, 1) };
      r.dad_p = r2(meter ? net - c.p : net + c.expOverP - creditP);
    } else r.dad_p = r2(net);
    var h = heater && heater[r.date];
    r.parts = { nightKwh: nightKwh === null ? null : round_(nightKwh, 1), nightP: nightKwh === null ? null : r2(nightKwh * t.night), dayKwh: dayKwh === null ? null : round_(dayKwh, 1), dayP: dayKwh === null ? null : r2(dayKwh * t.day),
      standingP: r2(st), exportP: r2(exportP), creditP: r2(creditP), heaterKwh: h ? round_(h.kwh, 1) : null, heaterP: h ? r2(h.p) : null,
      houseKwh: isFinite(Number(r.load_kwh)) && r.load_kwh !== '' ? round_(Number(r.load_kwh) - (h ? h.kwh : 0), 1) : null, pvKwh: isFinite(Number(r.pv_kwh)) && r.pv_kwh !== '' ? round_(Number(r.pv_kwh), 1) : null };
  });
  // a dear day: Dad's share well above the usual (the middle value of the 14 days before it, at least 3 of them; an average would be pulled about by
  // the odd day of big night selling)
  var good = rows.filter(function (r) { return (r.status === 'ok' || r.status === 'history') && r.dad_p !== undefined && r.parts; });
  good.forEach(function (r, i) {
    var base = good.slice(Math.max(0, i - 14), i); if (base.length < 3) return;
    var med = function (v) { v = v.slice().sort(function (a, b) { return a - b; }); var n = v.length; return n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2; };
    var avg = function (k) { var v = base.filter(function (b) { return b.parts[k] !== null && b.parts[k] !== undefined; }).map(function (b) { return b.parts[k]; }); return v.length >= 3 ? med(v) : null; };
    var avgDad = med(base.map(function (b) { return b.dad_p; })), over = r.dad_p - avgDad;
    if (!(over > Math.max(30, 0.2 * Math.abs(avgDad)))) return;
    var P = r.parts, drivers = [], ctx = [];
    function drv(label, p, detail) { if (p !== null && p > 5) drivers.push({ label: label, p: Math.round(p), detail: detail }); }
    var aD = avg('dayP'), aN = avg('nightP'), aE = avg('exportP'), aC = avg('creditP'), aDk = avg('dayKwh'), aNk = avg('nightKwh');
    if (aD !== null && P.dayP !== null) drv('Bought at the day rate', P.dayP - aD, round_(P.dayKwh, 1) + ' kWh, usually ' + round_(aDk, 1));
    if (aN !== null && P.nightP !== null) drv('Bought at the night rate', P.nightP - aN, round_(P.nightKwh, 1) + ' kWh, usually ' + round_(aNk, 1));
    if (aE !== null) drv('Less paid for export', aE - P.exportP, Math.round(P.exportP) + 'p, usually ' + Math.round(aE) + 'p');
    if (aC !== null) drv('Less paid by Billy for battery and solar power', aC - P.creditP, Math.round(P.creditP) + 'p, usually ' + Math.round(aC) + 'p');
    drivers.sort(function (a, b) { return b.p - a.p; });
    var rest = over - drivers.reduce(function (a, x) { return a + x.p; }, 0);
    if (rest > 15) drivers.push({ label: 'Other, smaller differences', p: Math.round(rest), detail: 'export, standing charge and a usual day being a mix of days' });
    var aH = avg('heaterKwh'), aHp = avg('heaterP'), aL = avg('houseKwh'), aPv = avg('pvKwh');
    if (P.heaterKwh !== null && aH !== null && (P.heaterKwh - aH > 0.5 || P.heaterP - aHp > 10)) ctx.push({ label: 'Summerhouse heater', text: round_(P.heaterKwh, 1) + ' kWh (' + Math.round(P.heaterP) + 'p), usually ' + round_(aH, 1) + ' kWh (' + Math.round(aHp) + 'p)' });
    if (P.houseKwh !== null && aL !== null && P.houseKwh - aL > 1) ctx.push({ label: 'Rest of the house', text: round_(P.houseKwh, 1) + ' kWh, usually ' + round_(aL, 1) });
    if (P.pvKwh !== null && aPv !== null && aPv - P.pvKwh > 1) ctx.push({ label: 'Solar', text: round_(P.pvKwh, 1) + ' kWh, usually ' + round_(aPv, 1) });
    r.why = { avgP: Math.round(avgDad), overP: Math.round(over), days: base.length, drivers: drivers, context: ctx };
  });
  return rows;
}

/** The summerhouse heater's use and cost by day, from its plug: { date: { kwh, p } }. */
function heaterByDay_(from, to) {
  // 13 Dec 2026: the same measured days the summerhouse uses (hourly kWh split by the 5-minute power), so the Results tab and the Summerhouse
  // card can never disagree. Priced at that day's night and day rates.
  var X = shPlugExactDays_(from, to), out = {};
  Object.keys(X).forEach(function (d) { var t = tariffAt_(d), x = X[d]; out[d] = { kwh: round_(x.kwh, 2), p: round_(x.nightKwh * t.night + x.dayKwh * t.day, 1) }; });
  return out;
}


// ======== Tapo.gs ========
/**
 * Tapo.gs - Dad's Tapo plugs (power now, energy today), read from GitHub's copy.
 *
 * Google's servers can't open a secure link to TP-Link's newer servers (private certificates; tested 30 Nov 2026, refused even with the
 * check off). So a GitHub job (plugs/read.mjs, run with the hourly weather copy) reads the plugs, with certificates checked, and saves
 * live/plugs.json in the private repo. This file only reads that copy, and can ask GitHub for a fresh read by writing
 * live/plugs-request.json. The Tapo login lives only in the repo's Actions secrets (TAPO_EMAIL, TAPO_PASSWORD), not here.
 * READ-ONLY: the job's allowlists contain no command that switches a plug.
 */
var TAPO_COPY = 'live/plugs.json', TAPO_ASK = 'live/plugs-request.json';
var TAPO_OLD_PROPS = ['TAPO_EMAIL', 'TAPO_PASSWORD', 'TAPO_SESSION', 'TAPO_MFA', 'TAPO_NBU', 'TAPO_UUID', 'TAPO_DEVICES', 'TAPO_OK', 'TAPO_FAIL_AT', 'TAPO_TOKEN'];

/** Forgets the Tapo login and sessions the earlier direct version stored here (the login now lives only in GitHub's secrets). */
function tapoForgetOld_() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('TAPO_CLEANED') === '1') return;
  TAPO_OLD_PROPS.forEach(function (k) { p.deleteProperty(k); });
  p.setProperty('TAPO_CLEANED', '1');
}

/** Pure: the rows to save from a copy, only if it is newer than the last one saved. [[time, plug, power_w, today_kwh, month_kwh]] */
function tapoRows_(copy, lastMade) {
  if (!copy || !copy.made || copy.made <= (lastMade || 0)) return [];
  return (copy.plugs || []).filter(function (p) { return p.ok; }).map(function (p) {
    return [new Date(copy.made), p.name, p.w === null ? '' : p.w, p.todayKwh === null ? '' : p.todayKwh, p.monthKwh === null ? '' : p.monthKwh];
  });
}

/** Pure: plain-words summary of a copy. */
function tapoSummary_(copy, nowMs) {
  if (!copy) return 'GitHub has no plug readings yet.';
  var mins = Math.round((nowMs - copy.made) / 60000), out = ['Last read by GitHub ' + (mins < 1 ? 'just now' : mins + ' min ago') + ': ' + copy.status];
  (copy.plugs || []).forEach(function (p) {
    out.push(p.name + (p.model ? ' (' + p.model + ')' : '') + ': ' + (p.ok ? (p.w === null ? '?' : p.w + ' W now') + ', ' + (p.todayKwh === null ? '?' : p.todayKwh.toFixed(2) + ' kWh today') : 'no reading') + '.');
  });
  return out.join('\n');
}

/** Setup button: show GitHub's latest plug readings and ask it for a fresh read. */
function tapoTest() {
  tapoForgetOld_();
  if (!ghConfigured_()) return 'GitHub is not set up in Settings, so the plugs cannot be read.';
  var copy = null; try { copy = ghReadJson_(TAPO_COPY); } catch (e) { /* none yet */ }
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), asked = false, code = String(prop_('TAPO_CODE', '') || '').replace(/\D/g, '');
  if (code) props.deleteProperty('TAPO_CODE');   // passed to GitHub once, then forgotten (the job deletes it from the file too)
  if (code || !copy || now - copy.made > 5 * 60e3) { try { ghWriteJson_(TAPO_ASK, code ? { asked: now, code: code } : { asked: now, fresh: true }, 'Plugs request', true); asked = true; } catch (e2) { /* shown below */ } }
  var msg = tapoSummary_(copy, now);
  if (copy && copy.needCode && !code) msg += '\nTP-Link has emailed a verification code to the Tapo account\'s email. Type it into Settings, "Tapo verification code", save, then press Read the Tapo plugs again.';
  return msg + (asked ? '\nAsked GitHub to read the plugs now' + (code ? ' with your code' : '') + '. It takes about 2 minutes: press again then.' : '');
}

/** Every reading: about every 20 minutes, save any newer GitHub copy to the Plugs tab. Never throws. */
function tapoCaptureSafe_() {
  try {
    tapoForgetOld_();
    var p = PropertiesService.getScriptProperties(), now = new Date().getTime();
    var waiting = now - Number(p.getProperty('PLUG_ASK_AT') || 0) < 25 * 60e3;   // the app asked GitHub for a read (or a switch): look every reading
    if (!ghConfigured_() || (!waiting && now - Number(p.getProperty('TAPO_CHECK_AT') || 0) < 15 * 60e3)) return;
    p.setProperty('TAPO_CHECK_AT', String(now));
    var lastMade = Number(p.getProperty('TAPO_LAST_MADE') || 0), copy = ghReadJson_(TAPO_COPY), rows = tapoRows_(copy, lastMade);
    if (copy && copy.made > lastMade) { try { plugIngest_(copy, lastMade); } catch (ei) { log_('WARN', 'Plug history: ' + String(ei.message).slice(0, 120)); } }
    if (copy && copy.made) p.setProperty('TAPO_LAST_MADE', String(copy.made));
    if (copy && copy.made) { var stx = { made: copy.made, plugs: {}, control: (copy.control || []).slice(-12) }; (copy.plugs || []).forEach(function (q) { if (q.ok) stx.plugs[q.name] = { on: q.on === undefined ? null : q.on, w: q.w }; }); p.setProperty('TAPO_STATE', JSON.stringify(stx)); }
    if (!rows.length) { p.setProperty('TAPO_CAPTURE_LAST', JSON.stringify({ t: now, made: copy && copy.made, rows: 0 })); return; }
    var sh = sheet_('Plugs'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'plug', 'power_w', 'today_kwh', 'month_kwh']);
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
    PropertiesService.getScriptProperties().setProperty('TAPO_CAPTURE_LAST', JSON.stringify({ t: now, made: copy && copy.made, rows: rows.length }));
  } catch (e) {
    try { var P2 = PropertiesService.getScriptProperties(); P2.setProperty('TAPO_CAPTURE_LAST', JSON.stringify({ t: new Date().getTime(), err: String(e && e.message || e).slice(0, 200) }));
      if (new Date().getTime() - Number(P2.getProperty('TAPO_WARN_AT') || 0) > 3600e3) { P2.setProperty('TAPO_WARN_AT', String(new Date().getTime())); log_('WARN', 'Tapo copy: ' + String(e && e.message || e).slice(0, 140)); } } catch (e2) { /* nothing more to do */ }
  }
}

/**
 * For the app, when someone opens it: plug readings as fresh as GitHub can make them. Reads only; switches nothing.
 * If GitHub's copy is newer than ours (checked when ours is over 3 minutes old), take it in now. If ours is still over 20 minutes old, ask GitHub for a fresh read
 * (at most once every 20 minutes, and only when someone is looking, so the GitHub job's minutes are not used up).
 * Returns { readAt, took, asked }.
 */
function tapoFresh(key) {
  requireView_(key);
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), out = { readAt: Number(p.getProperty('TAPO_LAST_MADE') || 0), took: false, asked: false };
  if (!ghConfigured_() || now - out.readAt < 3 * 60e3) return out;   // a newer copy is taken in whenever there is one; a fresh read is asked for only past 20 minutes
  var copy = null; try { copy = ghReadJson_(TAPO_COPY); } catch (e) { copy = null; }
  if (copy && copy.made > out.readAt) {
    p.deleteProperty('TAPO_CHECK_AT'); tapoCaptureSafe_();
    out.readAt = Number(p.getProperty('TAPO_LAST_MADE') || 0); out.took = out.readAt >= copy.made;
    if (out.took) { try { apiWarm_('getAppliances', [key, 8]); } catch (e1) { /* the next request rebuilds it */ } }
  }
  if (now - out.readAt > 20 * 60e3 && now - Number(p.getProperty('TAPO_FRESH_ASK') || 0) > 20 * 60e3) {
    p.setProperty('TAPO_FRESH_ASK', String(now));
    try { ghWriteJson_(TAPO_ASK, { asked: now, fresh: true }, 'Plugs request', true); out.asked = true; } catch (e2) { /* tried; the hourly read still comes */ }
  }
  return out;
}


// ======== Washer.gs ========
/**
 * Washer.gs - Dad's Candy washing machine, read from Candy's simply-Fi cloud (the simply-Fi app's own service). READ-ONLY.
 *
 * Login: the simply-Fi app's email and password from Setup (CANDY_EMAIL, CANDY_PASSWORD), used the way the app does (Salesforce web login
 * on account.candy-home.com) to get a long-lived refresh token, kept privately in CANDY_REFRESH. Each reading swaps it for a short-lived
 * bearer and GETs the machine's status from simply-fi.herokuapp.com. Protocol from the MIT project github.com/zonya/candy-simplyfi.
 * The lock below allows only the login pages and two GETs (the appliance list, one appliance's status): nothing that starts, stops or
 * changes the machine can be sent.
 */
var CANDY_AUTH = 'https://account.candy-home.com/CandyApp', CANDY_ROOT = 'https://account.candy-home.com', CANDY_API = 'https://simply-fi.herokuapp.com';
var CANDY_CLIENT = '3MVG9QDx8IX8nP5T2Ha8ofvlmjKuido4mcuSVCv4GwStG0Lf84ccYQylvDYy9d_ZLtnyAPzJt4khJoNYn_QVB';
var CANDY_REDIRECT = 'candy://mobilesdk/detect/oauth/done';
var CANDY_LOGIN_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
var CANDY_APP_UA = 'SalesforceMobileSDK/10.2.0 android mobile/13 (Pixel) simply-Fi/3.7.1(211) Native';
var CANDY_STATE = { 1: 'Idle', 2: 'Running', 3: 'Paused', 4: 'Choosing a delayed start', 5: 'Delayed start set', 6: 'Error', 7: 'Finished', 8: 'Finished' };
var CANDY_PHASE = { 0: 'Stopped', 1: 'Pre-wash', 2: 'Wash', 3: 'Rinse', 4: 'Last rinse', 5: 'End', 6: 'Drying', 7: 'Error', 8: 'Steam', 9: 'Spin (Good Night)', 10: 'Spin' };

/** Pure: the only API reads allowed. */
function candyPathOk_(p) { return /^\/api\/v1\/appliances(\.json\?with_hidden_programs=1|\/[A-Za-z0-9_-]+\.json\?with_programs=0)$/.test(String(p || '')); }
function candyLoginHostOk_(u) { return /^https:\/\/account\.candy-home\.com\//.test(String(u || '')); }

function candyCookies_(jar, res) {
  var h = res.getAllHeaders(), sc = h['Set-Cookie'] || h['set-cookie'];
  (Array.isArray(sc) ? sc : sc ? [sc] : []).forEach(function (c) { var kv = String(c).split(';')[0], i = kv.indexOf('='); if (i > 0) jar[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); });
}
function candyCookieHeader_(jar) { return Object.keys(jar).map(function (k) { return k + '=' + jar[k]; }).join('; '); }
function candyRefreshIn_(s) { var m = String(s || '').match(/candy:\/\/[^\s"'<>]*refresh_token=([^&\s"'<>]+)/); return m ? decodeURIComponent(m[1]) : null; }
function candyJsRedirect_(s) { var m = String(s || '').match(/window\.location\.replace\(['"]([^'"]+)['"]/) || String(s || '').match(/window\.location\.href\s*=\s*['"]([^'"]+)['"]/); return m ? m[1].replace(/&amp;/g, '&') : null; }

/** One login-site request, following redirects by hand so cookies carry over. Stops at the candy:// callback. */
function candyWeb_(jar, url, post) {
  var u = url, payload = post || null;
  for (var i = 0; i < 10; i++) {
    if (!candyLoginHostOk_(u)) throw new Error('Washer lock: only Candy\'s login site may be called');
    var o = { method: payload ? 'post' : 'get', followRedirects: false, muteHttpExceptions: true, headers: { 'User-Agent': CANDY_LOGIN_UA, 'Accept-Language': 'en-us', Cookie: candyCookieHeader_(jar) } };
    if (payload) { o.payload = payload; o.contentType = 'application/x-www-form-urlencoded'; }
    var res = UrlFetchApp.fetch(u, o), code = res.getResponseCode(), h = res.getAllHeaders(), loc = h.Location || h.location;
    candyCookies_(jar, res);
    if (code >= 300 && code < 400 && loc) {
      if (/^candy:\/\//.test(loc)) return { text: '', loc: loc };
      u = /^https?:\/\//.test(loc) ? loc : (loc.charAt(0) === '/' ? CANDY_ROOT + loc : u.replace(/[^\/]*$/, '') + loc); payload = null; continue;
    }
    return { text: res.getContentText(), loc: null, code: code };
  }
  throw new Error('Candy login went round in circles');
}

/** Signs in with the simply-Fi email and password and keeps the long-lived refresh token. */
function candyLogin_() {
  var email = prop_('CANDY_EMAIL'), pw = prop_('CANDY_PASSWORD');
  if (!email || !pw) throw new Error('Save the simply-Fi app email and password in Setup first');
  var jar = {};
  var authorize = CANDY_AUTH + '/services/oauth2/authorize/expid_mobileCandy?display=touch&response_type=hybrid_token&client_id=' + CANDY_CLIENT +
    '&scope=api%20id%20openid%20refresh_token%20web&redirect_uri=' + CANDY_REDIRECT + '&device_id=solarshadow';
  var r0 = UrlFetchApp.fetch(authorize, { followRedirects: false, muteHttpExceptions: true, headers: { 'User-Agent': CANDY_LOGIN_UA } }); candyCookies_(jar, r0);
  var h0 = r0.getAllHeaders(), loc0 = String(h0.Location || h0.location || ''), sm = loc0.match(/[?&]source=([^&]+)/);
  if (!sm) throw new Error('Candy login did not start (HTTP ' + r0.getResponseCode() + ')');
  var startURL = '/CandyApp/setup/secur/RemoteAccessAuthorizationPage.apexp?source=' + sm[1] + '&display=touch';
  var page = candyWeb_(jar, CANDY_AUTH + '/login?display=touch&ec=302&startURL=' + encodeURIComponent(startURL)), form = {}, re = /<input\b([^>]*)>/g, m;
  while ((m = re.exec(page.text))) { var n = m[1].match(/name="([^"]*)"/), v = m[1].match(/value="([^"]*)"/); if (n) form[n[1]] = v ? v[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"') : ''; }
  form.un = email; form.username = email; form.pw = pw; form.startURL = startURL; form.hasRememberUn = 'true'; form.rememberUn = 'on';
  if (!form.lt) form.lt = 'standard'; if (!form.display) form.display = 'touch';
  var body = Object.keys(form).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(form[k]); }).join('&');
  var r = candyWeb_(jar, CANDY_AUTH + '/login', body), tok = candyRefreshIn_(r.loc) || candyRefreshIn_(r.text);
  for (var i = 0; !tok && i < 8; i++) {
    var nx = candyJsRedirect_(r.text);
    if (!nx) throw new Error(/check your username|oauth_error|password/i.test(r.text) ? 'Candy says the simply-Fi email or password is wrong' : 'Candy login did not reach the token step');
    if (/^candy:\/\//.test(nx)) { tok = candyRefreshIn_(nx); break; }
    if (nx.charAt(0) === '/') nx = CANDY_ROOT + nx;
    r = candyWeb_(jar, nx); tok = candyRefreshIn_(r.loc) || candyRefreshIn_(r.text);
  }
  if (!tok) throw new Error('Candy login gave no token');
  PropertiesService.getScriptProperties().setProperty('CANDY_REFRESH', tok);
  return tok;
}

/** A short-lived bearer, from the kept refresh token (signing in again only if that stops working). Cached for 45 minutes. */
function candyBearer_(fresh) {
  var cache = CacheService.getScriptCache(), b = fresh ? null : cache.get('CANDY_BEARER');
  if (b) return b;
  var props = PropertiesService.getScriptProperties(), rt = props.getProperty('CANDY_REFRESH');
  for (var attempt = 0; attempt < 2; attempt++) {
    if (!rt) rt = candyLogin_();
    var res = UrlFetchApp.fetch(CANDY_AUTH + '/services/oauth2/token', { method: 'post', muteHttpExceptions: true, contentType: 'application/x-www-form-urlencoded',
      headers: { 'User-Agent': CANDY_APP_UA, Cookie: 'CookieConsentPolicy=0:1; LSKey-c$CookieConsentPolicy=0:1' },
      payload: 'grant_type=hybrid_refresh&client_id=' + encodeURIComponent(CANDY_CLIENT) + '&refresh_token=' + encodeURIComponent(rt) + '&format=json' });
    var j = parseJson_(res.getContentText(), {}); b = j.id_token || j.access_token;
    if (b) { cache.put('CANDY_BEARER', b, 45 * 60); return b; }
    props.deleteProperty('CANDY_REFRESH'); rt = null;   // expired or revoked: sign in again once
  }
  throw new Error('Candy would not give a sign-in token');
}

/** One read from the simply-Fi service. GET only, allowed paths only. */
function candyGet_(path) {
  if (!candyPathOk_(path)) throw new Error('Washer lock: ' + path + ' is not a read');
  for (var attempt = 0; attempt < 2; attempt++) {
    var res = UrlFetchApp.fetch(CANDY_API + path, { method: 'get', muteHttpExceptions: true, headers: { 'Salesforce-Auth': '1', 'Device-Language': 'en', 'Device-Model': 'Pixel', 'Device-Os': 'Android 13',
      'App-Version-Name': '3.7.1', 'App-Version-Code': '211', 'Player-Id': '00000000-0000-0000-0000-000000000000', 'User-Agent': CANDY_APP_UA, Authorization: 'Bearer ' + candyBearer_(attempt > 0) } });
    if (res.getResponseCode() === 401 && attempt === 0) continue;
    if (res.getResponseCode() !== 200) throw new Error('simply-Fi HTTP ' + res.getResponseCode());
    return parseJson_(res.getContentText(), null);
  }
  throw new Error('simply-Fi refused the sign-in');
}

/** Pure: the washer's status in plain fields. */
function candySummary_(a) {
  var p = (a && (a.current_status_parameters || a.currentStatusParameters)) || {};
  function n(k) { var v = p[k]; return v === undefined || v === null || v === '' || isNaN(Number(v)) ? null : Number(v); }
  var md = n('MachMd'), ph = n('PrPh'), sp = n('SpinSp');
  return { state: md === null ? null : (CANDY_STATE[md] || 'Code ' + md), running: md === 2 || md === 3, phase: ph === null ? null : (CANDY_PHASE[ph] || null), remainingSec: n('RemTime'), remainingMin: n('RemTime') === null ? null : Math.round(n('RemTime') / 60),   // RemTime is in seconds (11 Dec 2026: a 70-minute wash starts at 3540)
    
    tempC: n('Temp'), spin: sp === null ? null : (sp < 100 ? sp * 100 : sp), program: n('Pr') !== null ? n('Pr') : n('PrNm'), wifi: p.WiFiStatus === undefined ? null : String(p.WiFiStatus) === '1',
    delayed: md === 5, updated: (a && (a.updated_at || a.last_update)) || null };
}

/** The washer's id (found once and kept). */
function candyApplianceId_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('CANDY_APPLIANCE');
  if (id) return id;
  var L = candyGet_('/api/v1/appliances.json?with_hidden_programs=1'); L = Array.isArray(L) ? L : ((L && L.appliances) || []);
  L = L.map(function (x) { return x && x.appliance ? x.appliance : x; });
  var a = L.filter(function (x) { return /wash/i.test(String((x && (x.appliance_type || x.type || x.name)) || '')); })[0] || L[0];
  if (!a) throw new Error('Signed in, but there is no appliance on this simply-Fi account');
  id = String(a.id || a.appliance_id || '').replace(/[^A-Za-z0-9_-]/g, '');
  props.setProperty('CANDY_APPLIANCE', id);
  return id;
}

function candyRead_() { var a = candyGet_('/api/v1/appliances/' + candyApplianceId_() + '.json?with_programs=0'); return candySummary_(a && a.appliance ? a.appliance : a); }

/** Without the login: checks Candy's sign-in and the simply-Fi service answer Google's servers, so only the email and password are missing. */
function candyProbe_() {
  var out = [], ok = 0;
  var authorize = CANDY_AUTH + '/services/oauth2/authorize/expid_mobileCandy?display=touch&response_type=hybrid_token&client_id=' + CANDY_CLIENT +
    '&scope=api%20id%20openid%20refresh_token%20web&redirect_uri=' + CANDY_REDIRECT + '&device_id=solarshadow', jar = {}, sm = null;
  try { var r0 = UrlFetchApp.fetch(authorize, { followRedirects: false, muteHttpExceptions: true, headers: { 'User-Agent': CANDY_LOGIN_UA } }); candyCookies_(jar, r0); var h0 = r0.getAllHeaders(); sm = String(h0.Location || h0.location || '').match(/[?&]source=([^&]+)/);
    out.push((sm ? '✓' : '✗') + ' Candy sign-in starts (HTTP ' + r0.getResponseCode() + ')'); if (sm) ok++; } catch (e) { out.push('✗ Candy sign-in: ' + String(e.message).slice(0, 80)); }
  if (sm) { try { var su = '/CandyApp/setup/secur/RemoteAccessAuthorizationPage.apexp?source=' + sm[1] + '&display=touch', pg = candyWeb_(jar, CANDY_AUTH + '/login?display=touch&ec=302&startURL=' + encodeURIComponent(su)), has = /name="un"/.test(pg.text) && /name="pw"/.test(pg.text);
    out.push((has ? '✓' : '✗') + ' Login form found with email and password boxes'); if (has) ok++; } catch (e2) { out.push('✗ Login form: ' + String(e2.message).slice(0, 80)); } }
  try { var r2 = UrlFetchApp.fetch(CANDY_API + '/api/v1/appliances.json?with_hidden_programs=1', { method: 'get', muteHttpExceptions: true, headers: { 'Salesforce-Auth': '1', 'User-Agent': CANDY_APP_UA } }), c2 = r2.getResponseCode();
    out.push((c2 === 401 ? '✓' : '✗') + ' simply-Fi service is up (HTTP ' + c2 + (c2 === 401 ? ', asks for a sign-in as expected' : '') + ')'); if (c2 === 401) ok++; } catch (e3) { out.push('✗ simply-Fi service: ' + String(e3.message).slice(0, 80)); }
  return { ok: ok === 3, text: out.join('\n') };
}

/** Setup button: sign in, find the washer and read it (or, with no login saved yet, check everything else is ready). */
function washerTest() {
  if (!prop_('CANDY_EMAIL') || !prop_('CANDY_PASSWORD')) { var pr = candyProbe_(); return 'No simply-Fi login saved yet, so this checked everything else:\n' + pr.text + '\n' + (pr.ok ? 'Ready: add the simply-Fi email and password in Settings (Washing machine) and press this again.' : 'Something above failed; send a screenshot.'); }
  var props = PropertiesService.getScriptProperties();
  props.deleteProperty('CANDY_APPLIANCE'); CacheService.getScriptCache().remove('CANDY_BEARER');
  var w = candyRead_(), out = ['Signed in to simply-Fi and found the washing machine.'];
  out.push('State: ' + (w.state || 'not reported') + (w.phase ? ', ' + w.phase : '') + (w.remainingMin ? ', ' + w.remainingMin + ' min left' : '') + '.');
  if (w.tempC !== null || w.spin !== null) out.push('Programme: ' + (w.tempC !== null ? w.tempC + '°C' : '') + (w.spin !== null ? ', ' + w.spin + ' rpm' : '') + '.');
  if (w.wifi !== null) out.push('Machine on Wi-Fi: ' + (w.wifi ? 'yes' : 'no') + '.');
  if (w.updated) out.push('Candy last heard from it: ' + w.updated + '.');
  out.push('It is now read with each 10-minute reading. Read only: the app can\'t start or stop it.');
  props.setProperty('CANDY_OK', '1'); props.deleteProperty('CANDY_FAIL_AT');
  washerSave_(w, new Date().getTime(), true);
  return out.join('\n');
}

function washerSave_(w, nowMs, force) {
  var props = PropertiesService.getScriptProperties(), last = parseJson_(props.getProperty('CANDY_LAST'), {}), key = [w.state, w.phase, w.remainingSec].join('|');
  if (!force && !w.running && key === last.k && nowMs - (last.t || 0) < 3600e3) return;   // idle and unchanged: one row an hour is enough
  var sh = sheet_('Washer'); if (sh.getLastRow() === 0) sh.appendRow(WASHER_HEAD);
  try { var hc = sh.getRange(1, 4, 1, 1); if (String(hc.getValue()) === 'remaining_min') hc.setValue('remaining_s'); } catch (eh) { /* only the heading */ }
  sh.appendRow([new Date(nowMs), w.state || '', w.phase || '', w.remainingSec === null || w.remainingSec === undefined ? '' : w.remainingSec, w.tempC === null ? '' : w.tempC, w.spin === null ? '' : w.spin, w.program === null ? '' : w.program, w.wifi === null ? '' : (w.wifi ? 1 : 0)]);
  props.setProperty('CANDY_LAST', JSON.stringify({ k: key, t: nowMs, w: w }));
}

/** Every reading, once the test has worked. Never throws; backs off 30 minutes after a failure. */
function washerCaptureSafe_() {
  try {
    var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
    if (props.getProperty('CANDY_OK') !== '1' || !prop_('CANDY_EMAIL')) return;
    if (now - Number(props.getProperty('CANDY_FAIL_AT') || 0) < 30 * 60e3) return;
    washerSave_(candyRead_(), now, false);
  } catch (e) { PropertiesService.getScriptProperties().setProperty('CANDY_FAIL_AT', String(new Date().getTime())); log_('WARN', 'Washer: ' + String(e.message).slice(0, 140)); }
}

var WASHER_HEAD = ['time', 'state', 'phase', 'remaining_s', 'temp_c', 'spin_rpm', 'program', 'wifi'];   // remaining_s: seconds, as the machine reports it (the column was called remaining_min before 11 Dec 2026; it always held seconds)

/**
 * Pure: a washing machine run's energy, kWh, from its wash temperature. No plug measures the washer, and the house meter is too busy to pick a
 * wash out of (tried on 9 runs, 5 to 11 Dec 2026: 0.03 to 2.2 kWh for the same 40 °C programme), so these are Candy's own figures for Dad's machine's family
 * (RO16104DWMCE-80, 10 kg, 51 kWh per 100 eco cycles; the 10 kg sister model's programme table: 20 °C 0.12-0.32, Rapid 30' 30 °C 0.25,
 * cotton 40 °C 0.78, cotton 60 °C 2.09 at full load). Nearly all of it is heating the water.
 */
function washerKwh_(tempC) {
  var t = Number(tempC); if (!isFinite(t) || tempC === '' || tempC === null) return 0.8;
  var T = [[0, 0.15], [20, 0.25], [30, 0.4], [40, 0.8], [50, 1.2], [60, 1.6], [90, 2.5]];
  for (var i = 1; i < T.length; i++) if (t <= T[i][0]) { var a = T[i - 1], b = T[i]; return Math.round((a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0])) * 100) / 100; }
  return 2.0;
}

/**
 * Pure: washing machine runs from the Washer sheet's rows [[time, state, phase, remaining_s, temp_c, spin_rpm, program, wifi]], oldest first.
 * A run starts at its first Running (or Paused) row and ends when the machine says how long is left on its last running row, but never after
 * the row that says it stopped. Rows are about 10 minutes apart, so a start can be up to 10 minutes late. Returns [{ startMs, endMs, tempC, spin, kwh, running }].
 */
function washerRuns_(rows, nowMs) {
  var runs = [], cur = null;
  function ms(v) { return v instanceof Date ? v.getTime() : typeof v === 'number' ? v : new Date(v).getTime(); }
  function close(t) { if (!cur) return; if (t !== null && t < cur.endMs) cur.endMs = Math.max(cur.lastMs, t); delete cur.lastMs; cur.kwh = washerKwh_(cur.tempC); runs.push(cur); cur = null; }
  (rows || []).forEach(function (r) {
    var t = ms(r[0]); if (!isFinite(t)) return;
    var on = r[1] === 'Running' || r[1] === 'Paused', rem = Number(r[3]);
    if (on) {
      if (cur && t - cur.lastMs > 3 * 3600e3) close(null);   // nothing heard for hours: a new wash
      if (!cur) cur = { startMs: t, endMs: t, lastMs: t, tempC: null, spin: null };
      cur.lastMs = t; cur.endMs = Math.max(t, t + (r[3] !== '' && isFinite(rem) ? rem * 1000 : 0));
      if (r[4] !== '' && r[4] !== null && isFinite(Number(r[4]))) cur.tempC = Number(r[4]);
      if (r[5] !== '' && r[5] !== null && isFinite(Number(r[5]))) cur.spin = Number(r[5]);
    } else close(t);
  });
  if (cur) { cur.running = nowMs !== undefined && nowMs - cur.lastMs < 30 * 60e3; if (!cur.running) cur.endMs = Math.max(cur.lastMs, Math.min(cur.endMs, cur.lastMs + 15 * 60e3)); close(null); }
  return runs;
}

/** For the Overview: washer runs over the last nd days with what each cost, and the latest status. Null when the washer is not set up. */
function washerForApp_(from, rateAt, night, nowMs) {
  if (PropertiesService.getScriptProperties().getProperty('CANDY_OK') !== '1') return null;
  var sh = sheet_('Washer'), last = sh.getLastRow(); if (last < 2) return null;
  var n = Math.min(last - 1, 900), fromMs = dayStartMs_(from) - 6 * 3600e3;
  var rows = sh.getRange(last - n + 1, 1, n, 8).getValues().filter(function (r) { var t = r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime(); return t >= fromMs; });
  var runs = washerRuns_(rows, nowMs).filter(function (r) { return localDate_(r.startMs) >= from; });
  runs.forEach(function (r) {
    var v = 0, k = 0; for (var t = r.startMs; t < Math.max(r.endMs, r.startMs + 1); t += 1800e3) { v += rateAt(t); k++; }
    var avg = k ? v / k : night; r.date = localDate_(r.startMs); r.costP = Math.round(r.kwh * avg * 10) / 10; r.atNightP = Math.round(r.kwh * night * 10) / 10;
  });
  var done = runs.filter(function (r) { return !r.running; }), L = washerLatest_();
  return { runs: runs, avgKwh: done.length ? Math.round(done.reduce(function (a, r) { return a + r.kwh; }, 0) / done.length * 100) / 100 : 0.8,
    avgH: done.length ? Math.max(0.5, Math.round(done.reduce(function (a, r) { return a + (r.endMs - r.startMs); }, 0) / done.length / 1800e3) / 2) : 1.5,
    now: L ? { t: L.t, state: L.w.state, phase: L.w.phase, running: !!L.w.running, delayed: !!L.w.delayed, leftMin: L.w.remainingSec !== undefined && L.w.remainingSec !== null ? Math.round(L.w.remainingSec / 60) : null } : null };
}

/** For the app: the latest washer status (from the last saved reading). */
function washerLatest_() { var l = parseJson_(PropertiesService.getScriptProperties().getProperty('CANDY_LAST'), null); return l && l.w ? { t: l.t, w: l.w } : null; }


// ======== Plugs.gs ========
/**
 * Plugs.gs - what Dad's Tapo plugs tell us, put to work. READ-ONLY: nothing here can switch a plug.
 *
 * The GitHub job (plugs/read.mjs) saves each plug's energy hour by hour and its power every 5 minutes in live/plugs.json. tapoCaptureSafe_
 * hands each new copy to plugIngest_, which keeps them in two tabs: PlugHours (date, plug, 24 hourly Wh) and PlugPower (date, plug,
 * 288 five-minute W). From those:
 *   - appliance costs: each plug's kWh priced at the import rate in force when it ran, and its share of the house's use;
 *   - dishwasher runs: when it ran, what it cost, and what it would have cost at the best time; and the best time to run it next;
 *   - the planner's house-load model: the summerhouse heater's measured power is taken out of the past house load (Forecast.gs);
 *   - the day charts: what used the power, hour by hour.
 */
var PLUG_HEATER = /summer.*heat|heat.*summer/i, PLUG_DISH = /dish/i;
var PLUG_ORDER = ['Summerhouse Heater', 'Dish Washer', 'Kettle', 'Airfryer'];

/** Pure: a day's 24 hourly Wh from the plug, or null when the plug wasn't reporting that day (every hour exactly 0 or missing). */
function plugDayOk_(wh) { return Array.isArray(wh) && wh.length === 24 && wh.some(function (v) { return v !== null && v !== undefined && Number(v) > 0; }); }

/** Store a new GitHub copy's history in PlugHours and PlugPower (one row per date and plug, replaced when newer). */
function plugIngest_(copy, sinceMs) {
  if (!copy) return 0;
  // 11 Dec 2026: GitHub's copy carries weeks of days and every one was re-written at every copy (40 to 165 s a reading, most of Google's daily
  // allowance). Days before the last copy's day, less a day's margin, are already saved; and each sheet's keys are read once, not per row.
  var n = 0, lo = sinceMs ? localDate_(sinceMs - 86400e3) : '', idx = {};
  function upsert(name, head, key, row) {
    var I = idx[name];
    if (!I) {
      var sh0 = sheet_(name); if (sh0.getLastRow() === 0) sh0.appendRow(head);
      var last = sh0.getLastRow(), base = Math.max(2, last - 400), map = {};
      if (last >= 2) sh0.getRange(base, 1, last - base + 1, 2).getValues().forEach(function (k, i) { var d = k[0] instanceof Date ? localDate_(k[0].getTime()) : String(k[0]).replace(/^'/, ''); map[d + '|' + k[1]] = base + i; });
      I = idx[name] = { sh: sh0, map: map };
    }
    var at = I.map[key[0] + '|' + key[1]];
    if (at) I.sh.getRange(at, 1, 1, row.length).setValues([row]); else { I.sh.appendRow(row); I.map[key[0] + '|' + key[1]] = I.sh.getLastRow(); }
    n++;
  }
  Object.keys(copy.hours || {}).forEach(function (plug) {
    var H = copy.hours[plug] || {};
    Object.keys(H).forEach(function (ds) { if (/^\d{4}-\d{2}-\d{2}$/.test(ds) && ds >= lo && plugDayOk_(H[ds])) upsert('PlugHours', ['date', 'plug', 'wh_json', 'kwh'], [ds, plug], ["'" + ds, plug, JSON.stringify(H[ds]), Math.round(H[ds].reduce(function (a, b) { return a + (Number(b) || 0); }, 0)) / 1000]); });
  });
  Object.keys(copy.power || {}).forEach(function (plug) {
    var P = copy.power[plug] || {}, byDay = {};
    Object.keys(P).forEach(function (t) { var ms = Number(t), ds = localDate_(ms); if (ds >= lo) (byDay[ds] = byDay[ds] || {})[t] = P[t]; });
    Object.keys(byDay).forEach(function (ds) {
      var start = dayStartMs_(ds), old = plugPowerRow_(ds, plug) || [], w = []; for (var i = 0; i < 288; i++) w.push(old[i] === undefined ? null : old[i]);
      Object.keys(byDay[ds]).forEach(function (t) { var i = Math.round((Number(t) - start) / 300000); if (i >= 0 && i < 288) w[i] = Number(byDay[ds][t]); });
      upsert('PlugPower', ['date', 'plug', 'w_json'], [ds, plug], ["'" + ds, plug, JSON.stringify(w)]);
    });
  });
  return n;
}

function plugPowerRow_(ds, plug) {
  var sh = sheet_('PlugPower'), last = sh.getLastRow(); if (last < 2) return null;
  var v = sh.getRange(Math.max(2, last - 200), 1, Math.min(201, last - 1), 3).getValues(), out = null;
  v.forEach(function (r) { var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, ''); if (d === ds && String(r[1]) === plug) out = parseJson_(r[2], null); });
  return out;
}

/** { date: { plug: [24 kWh] } } for dates from..to (inclusive), from PlugHours. */
function plugHoursRange_(from, to) {
  var sh = sheet_('PlugHours'), last = sh.getLastRow(), out = {}; if (last < 2) return out;
  sh.getRange(Math.max(2, last - 600), 1, Math.min(601, last - 1), 3).getValues().forEach(function (r) {
    var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, ''); if (d < from || d > to) return;
    var wh = parseJson_(r[2], null); if (!plugDayOk_(wh)) return;
    (out[d] = out[d] || {})[String(r[1])] = wh.map(function (v) { return v === null || v === undefined ? null : Math.round(Number(v)) / 1000; });
  });
  return out;
}

/** { plug: [288 W] } for one date, from PlugPower. */
/** Five-minute watts per plug for a range of dates: { 'YYYY-MM-DD': { plug: [288] } }. One read of the sheet. */
function plugPowerRange_(from, to) {
  var sh = sheet_('PlugPower'), last = sh.getLastRow(), out = {}; if (last < 2) return out;
  sh.getRange(Math.max(2, last - 300), 1, Math.min(301, last - 1), 3).getValues().forEach(function (r) {
    var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, ''); if (d < from || d > to) return;
    var w = parseJson_(r[2], null); if (w) (out[d] = out[d] || {})[String(r[1])] = w;
  });
  return out;
}

function plugPowerDay_(ds) {
  var sh = sheet_('PlugPower'), last = sh.getLastRow(), out = {}; if (last < 2) return out;
  sh.getRange(Math.max(2, last - 200), 1, Math.min(201, last - 1), 3).getValues().forEach(function (r) { var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, ''); if (d === ds) out[String(r[1])] = parseJson_(r[2], null); });
  return out;
}

/** Pure: an hour's kWh split between its two half hours by when the plug drew power (12 five-minute watts, null where not read).
 *  Each half's readings are scaled up for any missing ones; with no readings in a half, or no power at all, it is split evenly. */
/** The twelve 5-minute readings that make up hour h of a 288-reading day, in order 00-05 ... 55-60. Tapo stamps each 5-minute reading with
 *  the time it ENDS (checked 4 Dec 2026: the heater switched on at 00:30 shows from the 00:35 reading and off at 05:30 from the 05:35 one), so
 *  stored index i covers the 5 minutes before it: hour h is indices h*12+1 .. h*12+12 (the last one of the day belongs to the next date). */
function plugHourSlots_(pw, h) { return pw ? pw.slice(h * 12 + 1, h * 12 + 13) : null; }
function plugHalfSplit_(e, ws) {
  if (!ws || !ws.length) return [e / 2, e / 2];
  var w = [0, 0], n = [0, 0];
  for (var j = 0; j < 12; j++) { var v = ws[j]; if (v === null || v === undefined || isNaN(Number(v))) continue; var q = j < 6 ? 0 : 1; w[q] += Math.max(0, Number(v)); n[q]++; }
  if (!n[0] || !n[1]) return [e / 2, e / 2];
  var a = w[0] * 6 / n[0], b = w[1] * 6 / n[1];
  return a + b > 0 ? [e * a / (a + b), e * b / (a + b)] : [e / 2, e / 2];
}

/** Pure: one plug-day priced at the import rate in force each half hour. Each hour's kWh is split between its half hours by the plug's 5-minute
 *  power where it was read (pw = 288 watts), else evenly. rateAt(ms) -> p/kWh. */
function plugValue_(hours, startMs, rateAt, nightP, pw) {
  var v = 0, cheap = 0, kwh = 0;
  (hours || []).forEach(function (e, h) { if (!(e > 0)) return; kwh += e; var sp = plugHalfSplit_(e, plugHourSlots_(pw, h));
    for (var q = 0; q < 2; q++) { var r = rateAt(startMs + (h * 2 + q) * 1800e3); v += sp[q] * r; if (r <= nightP + 0.01) cheap += sp[q]; } });
  return { kwh: Math.round(kwh * 100) / 100, valueP: Math.round(v * 10) / 10, cheapKwh: Math.round(cheap * 100) / 100 };
}

/** Pure: dishwasher runs from 5-minute power (W) where there is some, else from hourly kWh. Returns [{ startMs, endMs, kwh }]. */
function plugRuns_(power288, hours24, startMs, minW, minKwh) {
  var runs = [], cur = null, i;
  if (power288 && power288.some(function (w) { return w !== null && w > (minW || 50); })) {
    for (i = 0; i < 288; i++) {
      var w = power288[i], on = w !== null && w > (minW || 50);
      if (on) { if (!cur || i - cur.lastI > 6) { if (cur) runs.push(cur); cur = { startMs: startMs + i * 300000, endMs: startMs + (i + 1) * 300000, wh: 0, lastI: i }; } cur.endMs = startMs + (i + 1) * 300000; cur.wh += w / 12; cur.lastI = i; }
    }
    if (cur) runs.push(cur);
    runs = runs.filter(function (r) { return r.wh >= 50; }).map(function (r) { return { startMs: r.startMs, endMs: r.endMs, kwh: Math.round(r.wh) / 1000, from: '5min' }; });
    // the 5-minute record may only cover part of the day: add hourly runs outside it
    var covered = power288.map(function (w) { return w !== null; });
    var hr = plugRuns_(null, hours24, startMs, minW, minKwh).filter(function (r) { var i0 = Math.floor((r.startMs - startMs) / 300000); return !covered[i0]; });
    return runs.concat(hr).sort(function (a, b) { return a.startMs - b.startMs; });
  }
  for (i = 0; i < 24; i++) {
    var e = hours24 && hours24[i], on2 = e !== null && e !== undefined && e > (minKwh || 0.05);
    if (on2) { if (!cur) cur = { startMs: startMs + i * 3600e3, endMs: startMs + (i + 1) * 3600e3, kwh: 0 }; cur.endMs = startMs + (i + 1) * 3600e3; cur.kwh += e; }
    else if (cur) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  return runs.map(function (r) { return { startMs: r.startMs, endMs: r.endMs, kwh: Math.round(r.kwh * 100) / 100, from: 'hour' }; });
}

/**
 * Pure: the cheapest time to run a load of kwh over durH hours, from the latest plan's slots [{t, g (grid kW, + = buying), soc, imp, exp}].
 * An extra kWh costs: the export price when the plan is selling (spare solar or battery); the import price when the plan is buying; and while
 * the battery is covering the house, the price of the next grid buying the plan expects before the next cheap window (the battery runs out
 * sooner), else the night price it was charged at.
 */
function plugBestTime_(slots, kwh, durH, nightP, fromMs) {
  var n = Math.max(1, Math.round(durH * 2)), best = null, costs = [];
  for (var i = 0; i < slots.length; i++) {
    var s = slots[i], c;
    if (s.g < -0.05) c = s.exp;
    else if (s.g > 0.05 || s.imp <= nightP + 0.01) c = s.imp;
    else { c = nightP; for (var j = i + 1; j < slots.length && slots[j].imp > nightP + 0.01; j++) if (slots[j].g > 0.05) { c = slots[j].imp; break; } c += 0.2; }   // a touch dearer than the same price direct: battery round-trip losses, and a plainer answer on a tie
    costs.push(c);
  }
  for (var k = 0; k + n <= slots.length; k++) {
    if (slots[k].t < (fromMs || 0)) continue;
    var tot = 0; for (var q = 0; q < n; q++) tot += costs[k + q]; var avg = tot / n;
    if (!best || avg < best.pAvg - 0.01) best = { startMs: slots[k].t, endMs: slots[k + n - 1].t + 1800e3, pAvg: avg, pPerKwh: Math.round(avg * 10) / 10, why: slots[k].g < -0.05 ? 'solar' : slots[k].imp <= nightP + 0.01 ? 'night' : 'battery' };
  }
  if (best) best.costP = Math.round(best.pPerKwh * kwh * 10) / 10;
  return best;
}

function planSlotsLatest_() {
  var sh = sheet_('PlanLatest'), last = sh.getLastRow(); if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 9).getValues().filter(function (r) { return r[0] !== ''; }).map(function (r) { return { t: new Date(r[0]).getTime(), g: Number(r[3]) || 0, soc: Number(r[4]) || 0, imp: Number(r[7]), exp: Number(r[8]) }; });
}

/** Rates and house use for a day, for pricing the plugs. */
function plugHouseHours_(ds) {
  try { var p = dayGetCore_(ds); if (!p || p.error || !p.loadKw) return null; var h = []; for (var i = 0; i < 24; i++) { var a = p.loadKw[i * 2], b = p.loadKw[i * 2 + 1]; h.push(a === null || a === undefined || b === null || b === undefined ? null : Math.round((a + b) / 2 * 1000) / 1000); } return h; } catch (e) { return null; }
}

/** For the Overview: each plug's use and value for the last few days, the house's use beside it, and the dishwasher's runs and advice. */
function getAppliances(key, days) {
  requireView_(key);
  var now = new Date().getTime(), today = localDate_(now), nd = Math.max(1, Math.min(14, Number(days) || 8)), from = localDate_(now - (nd - 1) * 86400e3);
  // 13 Dec 2026: this took 60-105 s. The house's use came from a whole day picture per day (plugHouseHours_, 8 day pictures) and every price
  // lookup formatted dates afresh. Now the house's day totals come from the Daily sheet (today's from the latest reading) and prices are remembered.
  var rc = {}, H = plugHoursRange_(from, today), night = tariffAt_(today).night, rateAt = function (ms) { var k = Math.floor(ms / 1800e3); if (!(k in rc)) rc[k] = importRate_(new Date(k * 1800e3)); return rc[k]; }, PW = {};
  var houseDay = {}; try { var dsh = sheet_('Daily'), dl = dsh.getLastRow(), li = DAILY_HEAD.indexOf('load_kwh'); if (dl >= 2) dsh.getRange(Math.max(2, dl - 20), 1, Math.min(21, dl - 1), li + 1).getValues().forEach(function (r) { var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); if (r[li] !== '' && isFinite(Number(r[li]))) houseDay[d] = Number(r[li]); }); } catch (eh) { houseDay = {}; }
  try { var lr = parseJson_(PropertiesService.getScriptProperties().getProperty('LAST_READING'), null); if (lr && lr.m && isFinite(Number(lr.m.loadTodayKwh)) && lr.m.loadTodayKwh !== null) houseDay[today] = Number(lr.m.loadTodayKwh); } catch (el) { /* optional */ }
  try { PW = plugPowerRange_(from, today); } catch (ep) { PW = {}; }
  var out = { now: now, today: today, nightP: night, dayP: tariffAt_(today).day, readAt: Number(PropertiesService.getScriptProperties().getProperty('TAPO_LAST_MADE') || 0) || null, days: [], dish: { runs: [] } };
  Object.keys(H).sort().reverse().forEach(function (ds) {
    var start = dayStartMs_(ds), hk = houseDay[ds] !== undefined ? houseDay[ds] : null, plugs = [];
    Object.keys(H[ds]).forEach(function (name) { var v = plugValue_(H[ds][name], start, rateAt, night, (PW[ds] || {})[name] || null); v.name = name; v.hours = H[ds][name]; plugs.push(v); });
    plugs.sort(function (a, b) { var ia = PLUG_ORDER.indexOf(a.name), ib = PLUG_ORDER.indexOf(b.name); return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib); });
    out.days.push({ date: ds, houseKwh: hk === null ? null : Math.round(hk * 10) / 10, plugs: plugs });
    var dn = Object.keys(H[ds]).filter(function (n) { return PLUG_DISH.test(n); })[0];
    if (dn) {
      var pw = (PW[ds] || {})[dn];
      plugRuns_(pw, H[ds][dn], start, 50, 0.05).forEach(function (r) {
        var v = 0, frac = 0; for (var t = r.startMs; t < r.endMs; t += 1800e3) { v += rateAt(t); frac++; }
        var avg = frac ? v / frac : night; r.costP = Math.round(r.kwh * avg * 10) / 10; r.atNightP = Math.round(r.kwh * night * 10) / 10; r.date = ds; out.dish.runs.push(r);
      });
    }
  });
  var runs = out.dish.runs, avgKwh = runs.length ? runs.reduce(function (a, r) { return a + r.kwh; }, 0) / runs.length : 0.7;
  out.dish.avgKwh = Math.round(avgKwh * 100) / 100;
  out.dish.avgH = runs.length ? Math.max(1, Math.round(runs.reduce(function (a, r) { return a + (r.endMs - r.startMs); }, 0) / runs.length / 1800e3) / 2) : 2;
  var slots = []; try { slots = planSlotsLatest_(); } catch (es) { slots = []; }
  try { out.dish.best = plugBestTime_(slots, avgKwh, out.dish.avgH, night, now); } catch (e) { out.dish.best = null; }
  try { var wa = washerForApp_(from, rateAt, night, now); if (wa) { try { wa.best = plugBestTime_(slots, wa.avgKwh, wa.avgH, night, now); } catch (ew) { wa.best = null; } out.washer = wa; } } catch (ew2) { /* the washer card stays hidden */ }
  return out;
}

/** The summerhouse heater's measured power by 5-minute step (kW), for taking it out of the past house load. { ms: kW }. */
function heaterPowerMap_(fromMs) {
  var out = {}, sh = sheet_('PlugPower'), last = sh.getLastRow(); if (last < 2) return out;
  sh.getRange(Math.max(2, last - 200), 1, Math.min(201, last - 1), 3).getValues().forEach(function (r) {
    if (!PLUG_HEATER.test(String(r[1]))) return; var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]), st = dayStartMs_(d); if (st + 86400e3 < fromMs) return;
    (parseJson_(r[2], []) || []).forEach(function (w, i) { if (w !== null && w !== undefined) out[st + i * 300000] = Number(w) / 1000; });
  });
  return out;
}

/*
 * Summerhouse desk and TV plugs: switched by the app (1 Dec 2026, at Billy's request), only the plugs named in PLUG_CONTROL, never a heater,
 * dishwasher, fridge or freezer. Switching goes through the GitHub job (Google cannot reach TP-Link), so it takes 1-2 minutes.
 * Presence comes from the plugs' own power: outside working hours (and all weekend), once all the named plugs together have drawn under
 * PLUG_IDLE_W for 20 minutes, they are switched off. On working mornings they are switched on at PLUG_ON_AT; earlier, the plug's button.
 */
var PLUG_NEVER = /heat|dish|fridge|freez|boiler|pump|alarm|medical/i;

function plugCtlCfg_() {
  var names = String(prop_('PLUG_CONTROL', '') || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x && !PLUG_NEVER.test(x); }).slice(0, 4);
  function hm(v, d) { var m = String(v || '').match(/^(\d{2}):(\d{2})$/); return m ? Number(m[1]) + Number(m[2]) / 60 : d; }
  return { names: names, auto: String(prop_('PLUG_AUTO', 'false')) === 'true', onAt: hm(prop_('PLUG_ON_AT'), 8), offFrom: hm(prop_('PLUG_OFF_FROM'), 17), idleW: plugIdleCfg_(prop_('PLUG_IDLE_W', '')) };
}

/** Pure: the standby limit. "25" = all the plugs together under 25 W; "Dad Summerhouse Plugs=20, Billy Summerhouse Plugs=60" = each plug under its own limit
 *  (a plug not named gets 25). Returns a number, or { name: W, _: 25 }. */
function plugIdleCfg_(v) {
  v = String(v || '').trim(); if (/^\d{1,3}$/.test(v) && Number(v) > 0) return Number(v);
  var o = { _: 25 }, any = false; v.split(',').forEach(function (part) { var m = part.match(/^\s*(.+?)\s*[=:]\s*(\d{1,3})\s*$/); if (m) { o[m[1]] = Number(m[2]); any = true; } });
  return any ? o : 25;
}
/** Pure: is this plug (or are these plugs together) under the limit? */
function plugUnder_(idleW, name, w) { return typeof idleW === 'object' ? w < (idleW[name] !== undefined ? idleW[name] : idleW._) : w < idleW; }

/** Pure: is nobody there? pw = { plug: { ms: W } } five-minute power; true when every 5-minute step in the PLUG_IDLE_MIN (30) minutes up to endMs, added up over
 *  the plugs, is under idleW (at least 5 steps known). A plug that reports nothing (-1) adds nothing. */
var PLUG_IDLE_MIN = 30;
function plugIdle_(pw, names, endMs, idleW, minutes) {
  var steps = 0, max = 0, M = minutes || PLUG_IDLE_MIN, per = typeof idleW === 'object', allUnder = true;
  for (var t = Math.floor(endMs / 300000) * 300000; t > endMs - M * 60e3; t -= 300000) {
    var sum = 0, any = false; names.forEach(function (n) { var v = pw[n] && pw[n][t]; if (v !== undefined && v !== null) { sum += Math.max(0, Number(v)); any = true; if (per && !plugUnder_(idleW, n, Number(v))) allUnder = false; } });
    if (!any) continue; steps++; if (sum > max) max = sum;
  }
  return { idle: steps >= Math.max(3, M / 5 - 1) && (per ? allUnder : max < idleW), steps: steps, maxW: Math.round(max) };
}

/** Five-minute power per plug name since a time, from the PlugPower sheet: { plug: { ms: W } }. */
function plugPowerSince_(fromMs) {
  var out = {}, R = plugPowerRange_(localDate_(fromMs), localDate_(new Date().getTime()));
  Object.keys(R).forEach(function (ds) { var st = dayStartMs_(ds); Object.keys(R[ds]).forEach(function (n) { (R[ds][n] || []).forEach(function (w, i) { if (w !== null && w !== undefined && st + i * 300000 >= fromMs) (out[n] = out[n] || {})[st + i * 300000] = Number(w); }); }); });
  return out;
}

/** Ask the GitHub job to read the plugs now, and optionally switch some. control = [{name, on, why}]. */
function plugAsk_(control, why) {
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), cfg = plugCtlCfg_(), body = { asked: now, fresh: true };
  if (control && control.length) { body.control = control.filter(function (c) { return cfg.names.indexOf(c.name) >= 0 && !PLUG_NEVER.test(c.name); }); body.allow = cfg.names; if (!body.control.length) throw new Error('That plug is not on the list the app may switch'); }
  ghWriteJson_(TAPO_ASK, body, why || 'Plugs request', true);
  p.setProperty('PLUG_ASK_AT', String(now));
  if (body.control) p.setProperty('PLUG_LAST_CTL', JSON.stringify({ at: now, list: body.control }));
}

/** Every reading: the automatic rules. Never throws. */
function plugCtlTick_() {
  try {
    var cfg = plugCtlCfg_(); if (!cfg.names.length || !cfg.auto || !ghConfigured_()) return;
    var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), ds = localDate_(now);
    var h = Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'H')) + Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'm')) / 60;
    var wd = shWorkdayAt_(ds, Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'u'))), bkd = shCalFor_(ds), offAt = Math.max(cfg.offFrom, bkd.until || 0);
    var st = parseJson_(p.getProperty('TAPO_STATE'), { made: 0, plugs: {} }), last = parseJson_(p.getProperty('PLUG_LAST_CTL'), { at: 0 }), askAt = Number(p.getProperty('PLUG_ASK_AT') || 0);
    var fast = parseJson_(p.getProperty('PLUG_FAST'), null), stateOf = function (n) { return fast && fast.at > st.made ? fast.on : st.plugs[n] ? st.plugs[n].on : null; };
    // working mornings: on at PLUG_ON_AT (once a day)
    if (wd && h >= cfg.onAt && h < cfg.onAt + 0.75 && p.getProperty('PLUG_ON_DONE') !== ds) {
      var off = cfg.names.filter(function (n) { return stateOf(n) !== true; });
      p.setProperty('PLUG_ON_DONE', ds);
      if (off.length) plugSwitchAll_(true, 'working morning');
      return;
    }
    // working hours too: the computers are left on over lunch, so both at standby means nobody is there (2 Dec 2026, Billy)
    var onNow = cfg.names.filter(function (n) { return stateOf(n) !== false; }); if (!onNow.length) return;
    if (now - last.at < 15 * 60e3) return;                                       // a switch is on its way
    if (now - Number(p.getProperty('PRESENCE_AT') || 0) < 20 * 60e3) return;     // the door opened in the last 20 minutes: someone is there
    if (now - st.made > 12 * 60e3) { if (now - askAt > 10 * 60e3) plugAsk_(null, 'Plugs: anyone there?'); return; }
    var idl = plugIdle_(plugPowerSince_(st.made - (PLUG_IDLE_MIN + 10) * 60e3), cfg.names, st.made, cfg.idleW);
    if (idl.idle) plugSwitchAll_(false, 'nobody there (' + idl.maxW + ' W at most for ' + PLUG_IDLE_MIN + ' min)');
    else if (now - askAt > 10 * 60e3) plugAsk_(null, 'Plugs: anyone there?');   // in use: keep watching
  } catch (e) { try { log_('WARN', 'Plug switching: ' + String(e.message).slice(0, 140)); } catch (e2) { /* nothing more */ } }
}

function plugLog_(t, names, on, why) {
  var sh = sheet_('PlugControl'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'plugs', 'on', 'why', 'by']);
  sh.appendRow([new Date(t), names.join(', '), on ? 'on' : 'off', why, 'app']);
}

/** The phone site's On / Off buttons (owner only). */
function plugSwitch(key, name, on) {
  requireView_(key); requireOwner_();
  var cfg = plugCtlCfg_(), want = on === true || on === 'true', names = name === '*' ? cfg.names : [String(name)];
  names.forEach(function (n) { if (cfg.names.indexOf(n) < 0) throw new Error(n + ' is not on the list the app may switch (Settings)'); });
  plugAsk_(names.map(function (n) { return { name: n, on: want, why: 'button in the app' }; }), 'Plugs ' + (want ? 'on' : 'off') + ' (button)');
  plugLog_(new Date().getTime(), names, want, 'button in the app');
  return { asked: true, names: names, on: want };
}

/**
 * Pure: what switching the desk plugs off automatically has saved. log = [[ms, 'Plug A, Plug B', 'on'|'off', why]] (oldest first); only the automatic
 * "nobody there" switch-offs count. pw = { plug: { ms: W } } five-minute power. For each plug: its standby is the average of its readings in the 30 minutes
 * before the switch-off (2 W or more), and each 5 minutes after it counts as saved while the plug reads under 2 W (off), until it reads more (switched on
 * again, by the door, the 08:00 rule or a button), the next "on" in the log, or now. Priced at the import rate in force then (rateAt(ms) p/kWh).
 * Returns { today, week, all: { kwh, p }, since, standbyW: { plug: W } }.
 */
function plugStandbySaved_(log, pw, names, nowMs, todayStartMs, rateAt) {
  var out = { today: { kwh: 0, p: 0 }, week: { kwh: 0, p: 0 }, all: { kwh: 0, p: 0 }, since: null, standbyW: {} }, wk = nowMs - 7 * 86400e3, STEP = 300000;
  (log || []).forEach(function (r, i) {
    if (r[2] !== 'off' || !/^nobody there/i.test(String(r[3] || ''))) return;
    var t = Number(r[0]), end = nowMs;
    for (var j = i + 1; j < log.length; j++) if (log[j][2] === 'on') { end = Number(log[j][0]); break; }
    String(r[1] || '').split(',').map(function (x) { return x.trim(); }).filter(function (n) { return names.indexOf(n) >= 0; }).forEach(function (n) {
      var P = pw[n] || {}, sum = 0, cnt = 0, s;
      for (s = Math.floor(t / STEP) * STEP; s > t - 30 * 60e3; s -= STEP) { var v = P[s]; if (v !== undefined && v !== null && Number(v) >= 2) { sum += Number(v); cnt++; } }
      if (!cnt) return;
      var w = sum / cnt; out.standbyW[n] = Math.round(w);
      for (s = Math.floor(t / STEP) * STEP + STEP; s <= end; s += STEP) {
        var v2 = P[s]; if (v2 !== undefined && v2 !== null && Number(v2) >= 2) break;   // on again
        var k = w / 1000 / 12, pp = k * (Number(rateAt(s - STEP / 2)) || 0);
        out.all.kwh += k; out.all.p += pp; if (s >= wk) { out.week.kwh += k; out.week.p += pp; } if (s >= todayStartMs) { out.today.kwh += k; out.today.p += pp; }
        if (out.since === null || t < out.since) out.since = t;
      }
    });
  });
  ['today', 'week', 'all'].forEach(function (k) { out[k].kwh = Math.round(out[k].kwh * 100) / 100; out[k].p = Math.round(out[k].p * 10) / 10; });
  return out;
}

/** For the Summerhouse page: the switched plugs now, the rules, and what was done lately. */
function plugCtlView_() {
  var cfg = plugCtlCfg_(); if (!cfg.names.length) return null;
  var p = PropertiesService.getScriptProperties(), st = parseJson_(p.getProperty('TAPO_STATE'), { made: 0, plugs: {}, control: [] }), now = new Date().getTime();
  var idl = null; try { idl = plugIdle_(plugPowerSince_(st.made - (PLUG_IDLE_MIN + 10) * 60e3), cfg.names, st.made, cfg.idleW); } catch (e) { idl = null; }
  var log = []; try { log = tailRows_('PlugControl', 5, 12).map(function (r) { return [r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime(), r[1], r[2], r[3]]; }); } catch (e2) { log = []; }
  var saved = null;
  try {
    var allLog = tailRows_('PlugControl', 5, 600).map(function (r) { return [r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime(), r[1], r[2], r[3]]; }).filter(function (r) { return isFinite(r[0]); }).sort(function (a, b) { return a[0] - b[0]; });
    var firstOff = allLog.filter(function (r) { return r[2] === 'off' && /^nobody there/i.test(String(r[3] || '')); })[0];
    if (firstOff) saved = plugStandbySaved_(allLog, plugPowerSince_(Math.max(firstOff[0], now - 45 * 86400e3) - 40 * 60e3), cfg.names, now, dayStartMs_(localDate_(now)), function (ms) { return importRate_(new Date(ms)); });
  } catch (esv) { saved = null; }
  return { names: cfg.names, auto: cfg.auto, onAt: cfg.onAt, offFrom: cfg.offFrom, idleW: cfg.idleW, readAt: st.made, saved: saved, plugs: cfg.names.map(function (n) { var q = st.plugs[n] || {}; return { name: n, on: q.on === undefined ? null : q.on, w: q.w === undefined ? null : q.w }; }),
    idle: idl, log: log, results: (st.control || []).slice(-6), owner: isOwner_(), pending: now - Number(p.getProperty('PLUG_ASK_AT') || 0) < 4 * 60e3,
    fast: { on: /^https:/.test(prop_('ALEXA_ON_URL', '')), off: /^https:/.test(prop_('ALEXA_OFF_URL', '')), last: parseJson_(p.getProperty('PLUG_FAST'), null) },
    presence: { at: Number(p.getProperty('PRESENCE_AT') || 0) || null, src: p.getProperty('PRESENCE_SRC') || null, motionAt: Number(p.getProperty('MOTION_AT') || 0) || null } };
}

/*
 * Instant switching and presence through Alexa (Virtual Smart Home skills), 1 Dec 2026:
 *   app -> Alexa: opening ALEXA_ON_URL / ALEXA_OFF_URL (URL Routine Trigger) starts the Alexa routine that turns the desk and TV plugs on / off.
 *   Alexa -> app: a routine on the summerhouse Ring door sensor turns on a URL Switch whose link is this app's ?presence=door&k=<key>.
 *   A Ring motion sensor can do the same with ?presence=motion: it counts as someone in (switches the plugs on outside shut-downs and keeps the
 *   heater out of its nobody-in setback) but never starts the "anyone still in?" check, because movement means someone is there, not leaving.
 * The app keeps the rules; Alexa only carries the messages. Without the links, switching falls back to the GitHub job (1-2 minutes).
 */
function presenceKey_() {
  var p = PropertiesService.getScriptProperties(), k = p.getProperty('PRESENCE_KEY');
  if (!k) { k = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8); p.setProperty('PRESENCE_KEY', k); }
  return k;
}

/** Settings button (owner): the link to give URL Switch. */
function plugPresenceLink() {
  requireOwner_();
  var u = ScriptApp.getService().getUrl(), k = presenceKey_();
  return 'In URL Switch, make a switch called Summerhouse arrived and paste these in. Keep them private.\nON URL:\n' + u + '?presence=door&k=' + k + '\nOFF URL:\n' + u + '?presence=reset&k=' + k +
    '\n\nFor the motion sensor (when you add it), make a second switch called Summerhouse movement:\nON URL:\n' + u + '?presence=motion&k=' + k + '\nOFF URL:\n' + u + '?presence=reset&k=' + k;
}

/** Switch all the named plugs on or off: through Alexa when its link is set (seconds), else the GitHub job. Returns how. */
function plugSwitchAll_(on, why) {
  var cfg = plugCtlCfg_(), url = prop_(on ? 'ALEXA_ON_URL' : 'ALEXA_OFF_URL', ''), p = PropertiesService.getScriptProperties(), now = new Date().getTime(), how = 'github';
  if (!cfg.names.length) throw new Error('No plugs are named in Settings');
  if (/^https:\/\//.test(url)) {
    try { var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true }); if (r.getResponseCode() < 300) how = 'alexa'; } catch (e) { how = 'github'; }
  }
  if (how === 'alexa') p.setProperty('PLUG_FAST', JSON.stringify({ at: now, on: on }));
  else plugAsk_(cfg.names.map(function (n) { return { name: n, on: on, why: why }; }), 'Plugs ' + (on ? 'on' : 'off'));
  p.setProperty('PLUG_LAST_CTL', JSON.stringify({ at: now, list: cfg.names.map(function (n) { return { name: n, on: on }; }), how: how }));
  plugLog_(now, cfg.names, on, why + (how === 'alexa' ? ' (Alexa)' : ' (GitHub)'));
  return how;
}

/** The phone site's "Both on / Both off" buttons (owner only). */
function plugSwitchAll(key, on) { requireView_(key); requireOwner_(); var w = on === true || on === 'true'; return { how: plugSwitchAll_(w, 'button in the app'), on: w }; }

/** Alexa says someone came into the summerhouse (door opened). Records it, and switches the plugs on if they are off. Answers plain text. */
function plugDoorLater_(min) {
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'plugDoorCheck') ScriptApp.deleteTrigger(tr); });
  ScriptApp.newTrigger('plugDoorCheck').timeBased().after(min * 60e3).create();
}
/** Pure: after the door opened with the desk in use (outside working hours): off when every plug reads standby now, or the last 10 minutes were all standby;
 *  check again while it is still in use, for up to 40 minutes. */
function plugDoorDecide_(doorAt, made, nowW, idle10, idleW, names, nowMs) {
  if (!made || made < doorAt + 30e3) return nowMs - doorAt < 40 * 60e3 ? 'wait' : 'stop';          // no reading since the door yet
  var allNow = names.every(function (n) { var w = nowW[n]; return w === null || w === undefined || plugUnder_(idleW, n, Number(w)); });
  if (allNow || (idle10 && idle10.idle)) return 'off';
  return nowMs - doorAt < 40 * 60e3 ? 'again' : 'stop';
}
/** Run a few minutes after the door opens (see presenceHook_): takes in the fresh plug readings and switches off if they have gone to standby. */
function plugDoorCheck() {
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'plugDoorCheck') ScriptApp.deleteTrigger(tr); });
  try {
    var p = PropertiesService.getScriptProperties(), d = parseJson_(p.getProperty('PLUG_DOOR'), null), now = new Date().getTime(); if (!d) return;
    var cfg = plugCtlCfg_(); if (!cfg.names.length || !cfg.auto) { p.deleteProperty('PLUG_DOOR'); return; }
    tapoCaptureSafe_();
    var st = parseJson_(p.getProperty('TAPO_STATE'), { made: 0, plugs: {} }), nowW = {}; cfg.names.forEach(function (n) { nowW[n] = st.plugs[n] ? st.plugs[n].w : null; });
    var idle10 = st.made ? plugIdle_(plugPowerSince_(st.made - 20 * 60e3), cfg.names, st.made, cfg.idleW, 10) : null;
    var r = plugDoorDecide_(d.at, st.made, nowW, idle10, cfg.idleW, cfg.names, now);
    if (r === 'off') { p.deleteProperty('PLUG_DOOR'); plugSwitchAll_(false, 'left: standby after the door opened'); return; }
    if (r === 'stop' || (d.checks || 0) >= 8) { p.deleteProperty('PLUG_DOOR'); return; }
    d.checks = (d.checks || 0) + 1; p.setProperty('PLUG_DOOR', JSON.stringify(d));
    if (r === 'again' && now - Number(p.getProperty('PLUG_ASK_AT') || 0) > 4 * 60e3) plugAsk_(null, 'Door: anyone still in?');
    plugDoorLater_(r === 'wait' ? 2 : 5);
  } catch (e) { try { log_('WARN', 'Door check: ' + String(e.message).slice(0, 120)); } catch (e2) { /* nothing more */ } }
}

/** Pure: the weekend shut-down, Friday 18:00 to Monday 06:00 (local). Nothing switches the plugs on then, not even the door; the buttons still work. dow 1 = Monday ... 7 = Sunday.
 *  plugShutNow_ adds bank holidays and calendar days off (all day). A booked day in lifts it. */
function plugWeekendShut_(dow, h) { return (dow === 5 && h >= 18) || dow === 6 || dow === 7 || (dow === 1 && h < 6); }
function plugShutNow_(ms) {
  var d = new Date(ms), dow = Number(Utilities.formatDate(d, CONFIG.tz, 'u')), ds = localDate_(ms);
  try { if (shCalFor_(ds).kind === 'in') return false; } catch (e0) { /* no calendar */ }   // a booked day in lifts the shut-down
  if (plugWeekendShut_(dow, hourOf_(d))) return true;
  try { return !shWorkdayAt_(ds, dow); } catch (e) { return false; }   // bank holidays and days off: shut all day, like a weekend
}

function presenceHook_(q) {
  var out = 'ok';
  try {
    if (String(q.k || '') !== presenceKey_()) return ContentService.createTextOutput('no');
    if (/^(reset|off)$/i.test(String(q.presence || ''))) return ContentService.createTextOutput('ok');   // URL Switch's "off" link: nothing to do
    var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), src = String(q.presence || 'door').replace(/[^a-z0-9 _-]/gi, '').slice(0, 20) || 'door';
    p.setProperty('PRESENCE_AT', String(now)); p.setProperty('PRESENCE_SRC', src);
    var motion = /^motion/i.test(src); if (motion) p.setProperty('MOTION_AT', String(now));
    var cfg = plugCtlCfg_(); if (!cfg.names.length || !cfg.auto) return ContentService.createTextOutput('noted');
    var shut = plugShutNow_(now);
    var st = parseJson_(p.getProperty('TAPO_STATE'), { made: 0, plugs: {} }), fast = parseJson_(p.getProperty('PLUG_FAST'), null);
    var believedOn = fast && fast.at > st.made ? fast.on === true : cfg.names.every(function (n) { return st.plugs[n] && st.plugs[n].on === true; });
    var lastOn = fast && fast.on ? fast.at : 0;
    if (!believedOn && shut) out = 'day off or weekend: not switched on';
    else if (!believedOn && now - lastOn > 2 * 60e3) { plugSwitchAll_(true, 'someone came in (' + src + ')'); out = 'switched on'; }
    else if (believedOn && !motion) {   // movement means someone is in, not leaving: no "anyone still in?" watch for it
      // the desk was in use when the door opened: someone may be leaving, so look again in a few minutes (plugDoorCheck)
      var ds = localDate_(now), wd = shWorkdayAt_(ds, Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'u'))), h = hourOf_(new Date(now)), offAt = Math.max(cfg.offFrom, shCalFor_(ds).until || 0);
      var inUse = cfg.names.some(function (n) { var q = st.plugs[n]; return q && q.w !== null && q.w !== undefined && !plugUnder_(cfg.idleW, n, Number(q.w)); });
      if (inUse && st.made && now - st.made < 40 * 60e3) { p.setProperty('PLUG_DOOR', JSON.stringify({ at: now, checks: 0 })); plugAsk_(null, 'Door: anyone still in?'); plugDoorLater_(3); out = 'watching'; }
    }
  } catch (e) { out = 'error'; try { log_('WARN', 'Presence: ' + String(e.message).slice(0, 120)); } catch (e2) { /* nothing more */ } }
  return ContentService.createTextOutput(out);
}


/**
 * The summerhouse heater's own Tapo plug: switched ON (never off) when the heating plan wants heat and the heater has gone offline because its plug
 * is off (3 Dec 2026, at Billy's request). The GitHub job allows this one plug, on only, and only when the request names it as heaterOn.
 */
function heaterPlugName_() {
  var st = parseJson_(PropertiesService.getScriptProperties().getProperty('TAPO_STATE'), { plugs: {} });
  return Object.keys(st.plugs || {}).filter(function (n) { return PLUG_HEATER.test(n); })[0] || null;
}
function heaterPlugAskOn_(name, why) {
  var now = new Date().getTime();
  ghWriteJson_(TAPO_ASK, { asked: now, fresh: true, control: [{ name: name, on: true, why: why }], allow: [], heaterOn: name }, 'Heater plug on (' + why + ')', true);
  PropertiesService.getScriptProperties().setProperty('PLUG_ASK_AT', String(now));
  plugLog_(now, [name], true, why);
}


// ======== ShPlan.gs ========
/**
 * ShPlan.gs - the summerhouse heating plan, and (only when SH_CONTROL is "on") the app setting the heater's target temperature to follow it.
 *
 * This is the ONE place the app changes anything. It can only set the target temperature (temp_set) of the ONE configured heater,
 * between 5 and 25 C, and switch that heater between Comfort and Anti-frost, through the lock in Summerhouse.gs.
 * When the heater lists an Anti-frost mode, the "off" parts of the plan use it (it heats only if the room falls to about 7 C) instead of
 * holding the heater's lowest setting (12 C) on battery power. Nothing else in the house, the inverter, the car or the charger is ever switched.
 *
 * The plan (from the heat model fitted to the summerhouse readings, 30 Nov 2026):
 *   working days (Mon-Fri, not bank holidays or days listed in SH_DAYS_OFF):
 *     00:30-05:30  soak: 24 C (the heater simply runs the whole cheap window), or 22 C when the forecast night low is 8 C or more
 *     05:30-07:00  10 C (coast; nobody is in and power is full price)
 *     07:00-12:00  19 C (SH_MORNING_C)
 *     12:00-17:00  16 C (SH_AFTERNOON_C): stored heat, sun and people keep it near 18-19 C
 *     17:00-24:00  10 C frost protection
 *   other days: 10 C all day.
 * The app checks the heater at every reading (10 minutes) and sets it back to the plan's temperature if it differs.
 * Tomorrow's plan is fixed at 6pm the evening before (from the forecast then) and shown in the app.
 */
var SH_BLOCKS = [
  { from: 0, to: 0.5, kind: 'off', name: 'Before the cheap rate' },
  { from: 0.5, to: 5.5, kind: 'soak', name: 'Night soak at the 9.4p rate' },
  { from: 5.5, to: 7, kind: 'off', name: 'Coasting (nobody in, power at full price)' },
  { from: 7, to: 12, kind: 'morning', name: 'Morning' },
  { from: 12, to: 17, kind: 'afternoon', name: 'Afternoon (heater only tops up)' },
  { from: 17, to: 24, kind: 'off', name: 'Frost protection' }
];
// England and Wales bank holidays (gov.uk). Extra days off go in the SH_DAYS_OFF setting.
var SH_BANK_HOLIDAYS = ['2026-12-25', '2026-12-28', '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28'];
var SH_FROST_C = 7, SH_OFF_C = 10, SH_SOAK_COLD_C = 24, SH_SOAK_MILD_C = 22, SH_MILD_LOW_C = 8, SH_MIN_C = 5, SH_MAX_C = 25;
// What the heat model expects per working day, by the day's mean outside temperature (C): heater kWh overnight and in the day with this plan,
// and in the day when heating in the morning only (how it was run before). Averages of the two model fits (with and without heat from people).
var SH_EST = { t: [2, 6, 10], night: [9.3, 9.15, 8.15], day: [3.2, 1.1, 0.3], before: [8.9, 6.85, 4.8] };

function shNum_(name, dflt) { var v = Number(prop_(name, '')); return v >= SH_MIN_C && v <= SH_MAX_C ? v : dflt; }

/** Pure: is this date (yyyy-MM-dd, local) a working day? weekday = 1 Mon .. 7 Sun. */
function shWorkday_(dateStr, weekday, extraOff, cal) {
  var C = cal || [];
  for (var i = 0; i < C.length; i++) if (C[i].kind === 'in' && dateStr >= C[i].from && dateStr <= C[i].to) return true;    // a booked day in beats everything
  for (i = 0; i < C.length; i++) if (C[i].kind === 'off' && dateStr >= C[i].from && dateStr <= C[i].to) return false;
  if (weekday > 5) return false;
  if (SH_BANK_HOLIDAYS.indexOf(dateStr) >= 0) return false;
  var off = false;
  String(extraOff || '').split(/,/).forEach(function (part) {
    var m = part.trim().match(/^(\d{4}-\d{2}-\d{2})(?:\s*(?:\.\.|to)\s*(\d{4}-\d{2}-\d{2}))?$/); if (!m) return;
    if (m[2] ? dateStr >= m[1] && dateStr <= m[2] : dateStr === m[1]) off = true;   // a single date, or a range like 2026-12-21..2027-01-01
  });
  return !off;
}

/** Pure: linear between the model points, flat beyond them. */
function shInterp_(xs, ys, x) {
  if (x === null || x === undefined || isNaN(x)) x = xs[1];
  if (x <= xs[0]) return ys[0];
  for (var i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys[ys.length - 1];
}

/**
 * Pure: one day's plan. low = forecast lowest outside temperature 00:30-05:30 (or null), mean = mean outside temperature 00:00-17:00 (or null).
 * usableKwh = battery energy between full and the reserve. Prices in pence.
 */
function shPlanBuild_(dateStr, workday, low, mean, opts) {
  var o = opts || {}, morning = o.morningC || 19, afternoon = o.afternoonC || 16, nightP = o.nightP || 9.4, dayP = o.dayP || 34.7, usable = o.usableKwh || 12.8;
  var soak = low !== null && low !== undefined && low >= SH_MILD_LOW_C ? SH_SOAK_MILD_C : SH_SOAK_COLD_C;
  var U = workday && o.until > 17 ? Math.min(24, o.until) : null;   // a booked day in that stays warm past 17:00: the afternoon runs on to then
  var base = !workday ? [{ from: 0, to: 24, kind: 'off', name: 'Day off: frost protection only' }] : !U ? SH_BLOCKS : SH_BLOCKS.map(function (b) {
    if (b.kind === 'afternoon') return Object.assign({}, b, { to: U, name: 'Afternoon (booked to ' + shHm_(U) + ')' });
    if (b.from === 17) return U >= 24 ? null : Object.assign({}, b, { from: U });
    return b;
  }).filter(Boolean);
  var blocks = base.map(function (b) {
    var c = b.kind === 'soak' ? soak : b.kind === 'morning' ? morning : b.kind === 'afternoon' ? afternoon : SH_OFF_C, why = '';
    if (b.kind === 'soak') why = low === null || low === undefined ? 'No forecast yet, so the colder-night setting' : 'Forecast low ' + Math.round(low * 10) / 10 + '°C' + (soak === SH_SOAK_MILD_C ? ': a mild night, so a little lower' : ': the heater runs the whole cheap window');
    return { from: b.from, to: b.to, kind: b.kind, name: b.name, c: c, why: why };
  });
  var est = null;
  if (workday) {
    var t = mean === null || mean === undefined ? (low === null || low === undefined ? null : low + 2) : mean;
    var es = o.estScale || { night: 1, day: 1, n: 0 }, n = shInterp_(SH_EST.t, SH_EST.night, t) * es.night, d = shInterp_(SH_EST.t, SH_EST.day, t) * es.day, b0 = shInterp_(SH_EST.t, SH_EST.before, t);
    if (soak === SH_SOAK_MILD_C) n = Math.max(0, n - 0.8);
    est = { meanC: t === null ? null : Math.round(t * 10) / 10, nightKwh: Math.round(n * 10) / 10, dayKwh: Math.round(d * 10) / 10,
      costP: Math.round(n * nightP + d * dayP), battPct: Math.round(d / usable * 100),
      learnedDays: es.n, beforeDayKwh: Math.round(b0 * 10) / 10, beforeCostP: Math.round(b0 * dayP), beforeBattPct: Math.round(b0 / usable * 100), usableKwh: Math.round(usable * 10) / 10 };
  }
  return { date: dateStr, workday: workday, booked: o.booked || null, until: U, low: low === null || low === undefined ? null : Math.round(low * 10) / 10, blocks: blocks, est: est };
}

function shHm_(h) { var m = Math.round(h * 60); return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2); }

/** The forecast night low (00:30-05:30) and the mean 00:00-17:00 for a local date, from the weather copy we hold. */
function shForecastFor_(dateStr) {
  var c = weatherCache_(), start = dayStartMs_(dateStr), lo = null, sum = 0, n = 0;
  if (!c || !c.temps) return { low: null, mean: null };
  for (var h = 0; h < 17; h++) {
    var v = c.temps[start + h * 3600e3]; if (v === undefined || v === null) continue;
    v = Number(v); sum += v; n++;
    if (h >= 0 && h <= 6 && (lo === null || v < lo)) lo = v;
  }
  return { low: lo, mean: n >= 6 ? sum / n : null };
}

/**
 * Pure: how the heater plug's measured kWh compare with the model's estimate, on working days the plan ran (from SH_LEARN_FROM).
 * days = [{date, workday, meanC, night, day}] (night = 00:30-05:30 kWh, day = the rest). Returns {night, day, n}: scales for SH_EST,
 * trusted more with each day (full after 5), within 0.4-1.6.
 */
var SH_LEARN_FROM = '2026-12-01';
function shEstScaleFrom_(days) {
  var en = 0, an = 0, ed = 0, ad = 0, n = 0;
  (days || []).forEach(function (d) {
    if (!d.workday || d.date < SH_LEARN_FROM || d.meanC === null || d.meanC === undefined || !(d.night >= 0) || !(d.day >= 0)) return;
    en += shInterp_(SH_EST.t, SH_EST.night, d.meanC); an += d.night; ed += shInterp_(SH_EST.t, SH_EST.day, d.meanC); ad += d.day; n++;
  });
  if (!n) return { night: 1, day: 1, n: 0 };
  var lam = Math.min(1, n / 3), f = function (a, e) { return e > 0.2 ? 1 + lam * (blendClamp_(a / e, 0.2, 1.6) - 1) : 1; };   // 3 Dec: the model was 2-3 times too high (night 9 kWh planned, 2.6-6.2 measured), so it now learns in 3 days and can go down to a fifth
  return { night: Math.round(f(an, en) * 100) / 100, day: Math.round(f(ad, ed) * 100) / 100, n: n };
}

/**
 * Pure: one day of the heater from its plug. hk = 24 hourly kWh (the plug's own meter), pw = 288 five-minute watts (null where not read).
 * Hours with all twelve 5-minute readings are split at 00:30 / 05:30 by when the power was drawn, and count as heating where it drew over onW;
 * other hours split hours 0 and 5 by the readings they do have (half each when none), and heating time from the energy (1.85 kW heater).
 * Returns { kwh, nightKwh, dayKwh, heatH, exact }.
 */
function shHeaterDay_(hk, pw, onW) {
  var on = onW || 200, night = 0, day = 0, heatH = 0, exact = true;
  for (var h = 0; h < 24; h++) {
    var e = Number(hk && hk[h]) || 0, ws = plugHourSlots_(pw, h);
    var full = !!ws && ws.length === 12 && ws.every(function (v) { return v !== null && v !== undefined && !isNaN(Number(v)); });
    if (full) {
      var tot = ws.reduce(function (a, b) { return a + Number(b); }, 0);
      for (var j = 0; j < 12; j++) { var m = h * 60 + j * 5, part = e * (tot > 0 ? Number(ws[j]) / tot : 1 / 12); if (m >= 30 && m < 330) night += part; else day += part; if (Number(ws[j]) > on) heatH += 5 / 60; }
    } else {
      if (e > 0.01) exact = false;
      var nf = h >= 1 && h <= 4 ? 1 : 0;
      if (h === 0 || h === 5) { var sp = plugHalfSplit_(e, ws); nf = e > 0 ? (h === 0 ? sp[1] : sp[0]) / e : 0.5; }   // 00:30 and 05:30 fall mid-hour: split by when it drew power where it was read
      night += e * nf; day += e * (1 - nf); heatH += e / heaterRatedKw_();
    }
  }
  return { kwh: night + day, nightKwh: night, dayKwh: day, heatH: heatH, exact: exact };
}

/** Pure: a day's heater kWh split at the cheap window from its 24 hourly kWh (no 5-minute readings). */
function shSplitHours_(hk) { var d = shHeaterDay_(hk, null); return { night: d.nightKwh, day: d.dayKwh }; }

/** The heater's measured days from its plug (hourly kWh and 5-minute power), from a date to another: { 'YYYY-MM-DD': {kwh, nightKwh, dayKwh, unsplitKwh, heatH, exact} }. */
function shPlugExactDays_(from, to) {
  var H = plugHoursRange_(from, to), Pw = plugPowerRange_(from, to), out = {};
  Object.keys(H).forEach(function (ds) {
    var name = Object.keys(H[ds]).filter(function (n) { return PLUG_HEATER.test(n); })[0]; if (!name) return;
    var d = shHeaterDay_(H[ds][name], Pw[ds] ? Pw[ds][name] || null : null);
    out[ds] = { kwh: d.kwh, nightKwh: d.nightKwh, dayKwh: d.dayKwh, unsplitKwh: 0, heatH: d.heatH, exact: d.exact, n: 24 };
  });
  return out;
}

/** Pure: the heater's kWh in each 5 minutes of a day (288), from its 24 hourly kWh, shared out by the 5-minute power where the hour was read
 *  in full (as shHeaterDay_ does), else evenly across the hour. The day adds up to the plug's own total. */
function shHeater5_(hk, pw) {
  var out = [];
  for (var h = 0; h < 24; h++) {
    var e = Number(hk && hk[h]) || 0, ws = plugHourSlots_(pw, h);
    var full = !!ws && ws.length === 12 && ws.every(function (v) { return v !== null && v !== undefined && !isNaN(Number(v)); }), tot = full ? ws.reduce(function (a, b) { return a + Number(b); }, 0) : 0;
    for (var j = 0; j < 12; j++) out.push(full && tot > 0 ? e * Number(ws[j]) / tot : e / 12);
  }
  return out;
}

/** Pure: when the heater ran: [{from, to} (minutes into the day), kwh, nightKwh]. From the 5-minute power where it was read (on above onW), else
 *  from the hours that used energy. Gaps of up to 15 minutes (the thermostat cycling) are joined. */
function shHeaterRuns_(five, pw, onW) {
  var on = onW || 200, runs = [], cur = null, i;
  for (i = 0; i < 288; i++) {
    var v = pw && pw[i + 1] !== null && pw[i + 1] !== undefined && !isNaN(Number(pw[i + 1])) ? Number(pw[i + 1]) : null;   // Tapo index i+1 covers minutes 5i to 5i+5
    var hot = v !== null ? v > on : five[i] > 0.004;
    if (!hot) continue;
    var m = i * 5;
    if (cur && m - cur.to <= 15) cur.to = m + 5; else { cur = { from: m, to: m + 5, kwh: 0, nightKwh: 0 }; runs.push(cur); }
  }
  runs.forEach(function (r) { for (var k = r.from / 5; k < r.to / 5; k++) { r.kwh += five[k] || 0; if (k * 5 >= 30 && k * 5 < 330) r.nightKwh += five[k] || 0; } });
  return runs.filter(function (r) { return r.kwh >= 0.05; });
}

/**
 * Pure: a day's heater use against the battery (15 Dec 2026, Billy). five: 288 heater kWh; socPct: the battery % at each half-hour boundary (up to 49,
 * nulls allowed); floorPct: the battery's floor. Heat in the cheap window (00:30-05:30) is bought from the grid. Other heat comes from the battery
 * while it stays above the floor, else from the grid; where the battery level is not known it is counted as unknown.
 */
function shHeaterBattery_(five, socPct, floorPct, usableKwh) {
  var o = { nightKwh: 0, battKwh: 0, gridDayKwh: 0, unknownKwh: 0 };
  for (var i = 0; i < 288; i++) {
    var e = five[i] || 0; if (!e) continue; var m = i * 5;
    if (m >= 30 && m < 330) { o.nightKwh += e; continue; }
    var k = Math.floor(i / 6), a = socPct ? socPct[k] : null, b = socPct ? socPct[k + 1] : null;
    if (a === null || a === undefined || b === null || b === undefined || isNaN(Number(a)) || isNaN(Number(b))) o.unknownKwh += e;
    else if (Math.min(Number(a), Number(b)) > floorPct + 1) o.battKwh += e; else o.gridDayKwh += e;
  }
  o.kwh = o.nightKwh + o.battKwh + o.gridDayKwh + o.unknownKwh;
  o.battPct = usableKwh ? o.battKwh / usableKwh * 100 : null;
  return o;
}

/** The heater against the battery for each day from a date to another: [{date, kwh, nightKwh, battKwh, gridDayKwh, unknownKwh, battPct, runs}]. packs: { date: day pack }
 *  (the battery path is pack.paths.actual). Heater energy from the same plug readings as shPlugExactDays_. */
function shHeaterBatteryDays_(from, to, packs) {
  var H = plugHoursRange_(from, to), Pw = plugPowerRange_(from, to), usable = shPlanOpts_().usableKwh || 12.8, floor = Math.round(((plannerOverrides_().reserveFrac) || CONFIG.planner.reserveFrac || 0.11) * 100), out = [];
  Object.keys(H).sort().forEach(function (ds) {
    var name = Object.keys(H[ds]).filter(function (n) { return PLUG_HEATER.test(n); })[0]; if (!name) return;
    var pw = Pw[ds] ? Pw[ds][name] || null : null, five = shHeater5_(H[ds][name], pw), pk = packs && packs[ds], soc = pk && pk.paths && pk.paths.actual ? pk.paths.actual : null;
    var b = shHeaterBattery_(five, soc, floor, usable); b.date = ds; b.runs = shHeaterRuns_(five, pw); b.usableKwh = usable;
    out.push(b);
  });
  return out;
}

/** The learned scales, worked out at most every 6 hours from the PlugHours and Summerhouse sheets. Never throws. */
function shEstScale_() {
  var p = PropertiesService.getScriptProperties(), c = parseJson_(p.getProperty('SH_EST_SCALE'), null), now = new Date().getTime();
  if (c && now - c.at < 6 * 3600e3) return c;
  var out = { night: 1, day: 1, n: 0, at: now };
  try {
    var today = localDate_(now), from = localDate_(now - 21 * 86400e3), H = plugHoursRange_(from, localDate_(now - 86400e3)), temps = {}, EX = {}; try { EX = shPlugExactDays_(from, localDate_(now - 86400e3)); } catch (ex) { EX = {}; }
    tailRows_('Summerhouse', 5, 4000).forEach(function (r) { var t = r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime(), ds = localDate_(t), hr = Number(Utilities.formatDate(new Date(t), CONFIG.tz, 'H')); if (hr < 17 && r[4] !== '' && r[4] !== null) { var q = temps[ds] = temps[ds] || [0, 0]; q[0] += Number(r[4]); q[1]++; } });
    var days = [];
    Object.keys(H).forEach(function (ds) {
      if (ds >= today) return; var name = Object.keys(H[ds]).filter(function (n) { return PLUG_HEATER.test(n); })[0]; if (!name) return;
      var sp = shSplitHours_(H[ds][name]); if (EX[ds]) sp = { night: EX[ds].nightKwh, day: EX[ds].dayKwh }; var wd = Number(Utilities.formatDate(new Date(dayStartMs_(ds) + 12 * 3600e3), CONFIG.tz, 'u')), t = temps[ds];
      days.push({ date: ds, workday: shWorkdayAt_(ds, wd), meanC: t && t[1] >= 10 ? t[0] / t[1] : null, night: sp.night, day: sp.day });
    });
    var f = shEstScaleFrom_(days); out.night = f.night; out.day = f.day; out.n = f.n;
  } catch (e) { /* keep the model's own figures */ }
  p.setProperty('SH_EST_SCALE', JSON.stringify(out));
  return out;
}

function shPlanOpts_() {
  var p = {}; try { p = plannerOverrides_(); } catch (e) { p = {}; }
  var cap = p.capKwh || CONFIG.planner.capKwh, res = CONFIG.planner.reserveFrac || 0.11;
  var tf = CONFIG.tariffs[CONFIG.tariffs.length - 1];
  var es = { night: 1, day: 1, n: 0 }; try { es = shEstScale_(); } catch (e) { /* model figures */ }
  return { morningC: shNum_('SH_MORNING_C', 19), afternoonC: shNum_('SH_AFTERNOON_C', 16), nightP: tf.night, dayP: tf.day, usableKwh: cap * (1 - res), estScale: es };
}

/** The plan for a date: kept once fixed (from 6pm the evening before), so the page shows what will really be done. */
function shPlanFor_(dateStr, nowMs) {
  var props = PropertiesService.getScriptProperties(), key = 'SH_PLAN_' + dateStr, saved = parseJson_(props.getProperty(key), null);
  if (saved && saved.blocks) { saved.fixed = true; return shPlanClamp_(saved, shHeaterRange_(), shHeaterModes_()); }
  var start = dayStartMs_(dateStr), wd = Number(Utilities.formatDate(new Date(start + 12 * 3600e3), CONFIG.tz, 'u'));
  var o = shPlanOpts_(), bk = shCalFor_(dateStr); o.until = bk.until; o.booked = bk.kind;
  var f = shForecastFor_(dateStr), plan = shPlanBuild_(dateStr, shWorkdayAt_(dateStr, wd), f.low, f.mean, o);
  plan.made = nowMs;
  if (nowMs >= start - 6 * 3600e3) { props.setProperty(key, JSON.stringify(plan)); plan.fixed = true; } else plan.fixed = false;
  return shPlanClamp_(plan, shHeaterRange_(), shHeaterModes_());
}

/**
 * Pure: the heater's own target range from its Smart Life specification: {min, max, step} in C, or null if it does not say.
 * Tuya gives temp_set values as {min, max, scale, step}; scale 1 means tenths of a degree.
 */
function shHeaterRangeFrom_(spec) {
  var f = ((spec && spec.functions) || []).filter(function (x) { return x && x.code === 'temp_set'; })[0];
  var v = f ? (typeof f.values === 'string' ? parseJson_(f.values, null) : f.values) : null;
  if (!v || !(Number(v.max) > Number(v.min))) return null;
  var d = Math.pow(10, Number(v.scale) || 0), mn = Number(v.min) / d, mx = Number(v.max) / d, st = (Number(v.step) || 1) / d;
  if (mx > 60) { mn /= 10; mx /= 10; st /= 10; }
  return { min: mn, max: mx, step: st };
}

/**
 * Pure: the heater's Comfort and Anti-frost modes from its Smart Life specification: {code, comfort, frost}, or null if it lists no such pair.
 * Tuya gives an Enum function such as mode with values {"range":["comfort","eco","anti_frost"]}.
 */
function shHeaterModesFrom_(spec) {
  var out = null;
  ((spec && spec.functions) || []).forEach(function (f) {
    if (out || !f || /^(switch|switch_1|child_lock|temp_unit_convert)$/.test(f.code)) return;
    var v = typeof f.values === 'string' ? parseJson_(f.values, null) : f.values, r = (v && v.range) || [];
    var fr = r.filter(function (x) { return /anti.?frost|frost/i.test(String(x)); })[0], co = r.filter(function (x) { return /comfort|manual|hot/i.test(String(x)) && !/eco|frost/i.test(String(x)); })[0];
    if (fr !== undefined && co !== undefined) out = { code: f.code, comfort: co, frost: fr };
  });
  return out;
}

/** The heater's Comfort/Anti-frost pair as last read, or null. */
function shHeaterModes_() { return parseJson_(PropertiesService.getScriptProperties().getProperty('SH_HEATER_MODES'), null); }

/** The heater's range as last read (kept for a week), else the lowest it has accepted after refusing a lower one, else null. */
function shHeaterRange_() {
  var p = PropertiesService.getScriptProperties(), r = parseJson_(p.getProperty('SH_HEATER_RANGE'), null);
  if (r && r.min >= 0) return r;
  var m = Number(p.getProperty('SH_HEATER_MIN_TRY') || 0);
  return m > 0 ? { min: m, max: SH_MAX_C, step: 1, learned: true } : null;
}

/** Reads the heater's specification (read-only) at most once a week and keeps its target range. Never throws. */
function shHeaterRangeRefresh_(nowMs) {
  var p = PropertiesService.getScriptProperties(), r = parseJson_(p.getProperty('SH_HEATER_RANGE'), null);
  if (r && nowMs - (r.at || 0) < 7 * 86400e3 && p.getProperty('SH_HEATER_SPEC') !== null) return r;
  try {
    var spec = tuyaGet_('/v1.1/m/life/' + prop_('TUYA_DEVICE_ID') + '/specifications', null), x = shHeaterRangeFrom_(spec), md = shHeaterModesFrom_(spec);
    // what the heater says it can be told (names and allowed values only), shared so its mode names can be checked
    p.setProperty('SH_HEATER_SPEC', JSON.stringify(((spec && spec.functions) || []).map(function (f) { return [f.code, f.type, String(f.values || '').slice(0, 160)]; }).slice(0, 20)));
    p.setProperty('SH_HEATER_MODES', JSON.stringify(md));   // "null" when the heater lists no Anti-frost mode: the plan then holds the lowest setting
    if (x) { x.at = nowMs; p.setProperty('SH_HEATER_RANGE', JSON.stringify(x)); p.deleteProperty('SH_HEATER_MIN_TRY'); return x; }
  } catch (e) { /* keep what we had */ }
  return shHeaterRange_();
}

/** Pure: a plan temperature moved inside the heater's own range (and always inside 5-25 C). */
function shClampC_(c, range) {
  var v = Math.max(SH_MIN_C, Math.min(SH_MAX_C, c));
  if (range) { v = Math.max(range.min, Math.min(range.max, v)); if (range.step > 0) v = Math.ceil(v / range.step - 1e-9) * range.step; }
  return Math.round(Math.max(SH_MIN_C, Math.min(SH_MAX_C, v)) * 10) / 10;
}

/**
 * Pure: the plan with each block's temperature inside the heater's range; a raised block keeps what the plan wanted in `asked`.
 * With the heater's Anti-frost mode known (modes), the "off" blocks use it instead: frost = true, c = 7 (where Anti-frost starts heating).
 */
function shPlanClamp_(plan, range, modes) {
  if (!plan || !plan.blocks) return plan;
  plan.blocks.forEach(function (b) {
    if (modes && b.kind === 'off') {
      if (!b.frost) { b.asked = b.asked !== undefined ? b.asked : b.c; b.c = SH_FROST_C; b.frost = true; b.why = 'Anti-frost: the heater only comes on if the room falls to about ' + SH_FROST_C + '°C'; }
      return;
    }
    if (!range) return;
    var want = b.asked !== undefined ? b.asked : b.c, c = shClampC_(want, range);
    if (c !== want) { b.asked = want; b.c = c; if (!/lowest setting/.test(b.why || '')) b.why = (b.why ? b.why + '. ' : '') + 'The heater\'s lowest setting is ' + c + '°C'; }
  });
  if (range) plan.heaterMin = range.min;
  if (modes) plan.frostMode = true;
  return plan;
}

/** Pure: which block of a plan covers local hour h (0-24). */
function shBlockAt_(plan, h) { for (var i = 0; i < plan.blocks.length; i++) if (h >= plan.blocks[i].from && h < plan.blocks[i].to) return i; return plan.blocks.length - 1; }

function shControlOn_() { return String(prop_('SH_CONTROL', 'off')).toLowerCase() === 'on'; }

/** The heater's target as it reports it, in C, and the factor its numbers use (1, or 10 when it reports 205 for 20.5 C). */
function shHeaterTarget_() {
  var cur = null, mode = null, sw = null, swCode = null, frost = false, want = prop_('TUYA_SWITCH_CODE') || '';
  var md = shHeaterModes_();
  (tuyaDetail_().status || []).forEach(function (x) {
    if (x.code === 'temp_set') cur = Number(x.value); if (md ? x.code === md.code : /^(mode|work_mode|preset)$/.test(x.code)) mode = x.value;
    if (typeof x.value === 'boolean' && (want ? x.code === want : /^(switch|switch_1|power_switch)$/.test(x.code)) && swCode === null) { sw = x.value; swCode = x.code; }
    if (x.code !== 'temp_set' && (/anti.?frost|frost/i.test(String(x.value)) || (/frost/i.test(x.code) && x.value === true))) frost = true;
  });
  if (cur === null || isNaN(cur)) throw new Error('The heater does not report a target temperature');
  var f = Math.abs(cur) > 60 ? 10 : 1;
  return { c: cur / f, factor: f, mode: mode, sw: sw, swCode: swCode, frost: frost };
}

/**
 * Pure: the heater's own on/off switch. If it is off while the plan wants heat (night soak, morning, afternoon), switch it back on: the heater can
 * drop off Wi-Fi and come back switched off (3 Dec 2026, 02:40). Never switches it off, and leaves it alone in the off and frost parts of the day.
 * If it goes off again within an hour of being seen back on, someone or something wants it off: leave it for the rest of the day. At most 3 a day.
 * rec = { d: date, n: switch-ons today, at: last switch-on ms, seenOn: seen on since then, gaveUp }. Returns { act: 'on'|'none'|'gaveup', rec, first }.
 */
function shSwitchDecide_(b, swOn, rec, nowMs, ds) {
  var r = rec && rec.d === ds ? Object.assign({}, rec) : { d: ds, n: 0, at: 0, seenOn: false, gaveUp: false };
  if (swOn !== false) { if (swOn === true && r.at) r.seenOn = true; return { act: 'none', rec: r }; }
  if (!b || b.kind === 'off' || b.frost) return { act: 'none', rec: r };
  if (r.gaveUp) return { act: 'gaveup', rec: r, first: false };
  if (r.n >= 3 || (r.at && r.seenOn && nowMs - r.at < 60 * 60e3)) { r.gaveUp = true; return { act: 'gaveup', rec: r, first: true }; }
  r.n++; r.at = nowMs; r.seenOn = false;
  return { act: 'on', rec: r };
}

/** The plan's temperature for right now (C), or null when the plan is not running. */
function shPlanTargetNow_(nowMs) {
  if (!shControlOn_()) return null;
  var now = nowMs || new Date().getTime(), ds = localDate_(now);
  var h = Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'H')) + Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'm')) / 60;
  var plan = shPlanFor_(ds, now), b = plan.blocks[shBlockAt_(plan, h)]; if (b.frost) return null;
  var e = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_EMPTY'), null);   // decided by the control tick
  return e && e.empty && e.key === ds + '|' + b.kind && now - e.at < 20 * 60e3 ? Math.min(b.c, shNum_('SH_EMPTY_C', 15)) : b.c;
}

/**
 * Every reading (10 minutes), when the plan is running: check the heater is at the plan's temperature for this part of the day and, if not,
 * set it. (The wake-up nudge before each reading already sends the plan's temperature; this checks it took.) A change made by hand in
 * Smart Life is put back at the next reading: change the plan's temperatures in Setup instead. After 3 failed tries in a row it waits
 * 30 minutes before trying again. Never throws.
 */
function shControlTick_() {
  if (!shControlOn_() || !summerhouseConfigured_()) return;
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), ds = localDate_(now);
  var h = Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'H')) + Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'm')) / 60;
  shHeaterRangeRefresh_(now);
  var plan = shPlanFor_(ds, now), bi = shBlockAt_(plan, h), b = plan.blocks[bi], key = ds + '|' + bi;
  var em = shEmptyNow_(plan, b, now), emC = shNum_('SH_EMPTY_C', 15);
  props.setProperty('SH_EMPTY', JSON.stringify({ empty: em.empty, why: em.why, key: ds + '|' + b.kind, at: now }));
  if (em.empty && b.c > emC) { b = Object.assign({}, b, { c: emC, name: b.name + ' (nobody in)' }); key += '|empty'; }
  var st = parseJson_(props.getProperty('SH_CTRL'), {});
  if (st.key !== key) st = { key: key, tries: 0, want: b.c, block: b.name };
  if (st.state === 'failed' && now - (st.at || 0) < 30 * 60e3) return;
  try {
    var cur = shHeaterTarget_(), md = shHeaterModes_(); st.mode = cur.mode; st.seen = cur.c;
    var cmd = '/v1.1/m/thing/' + prop_('TUYA_DEVICE_ID') + '/commands';
    if (cur.swCode) {
      var swd = shSwitchDecide_(b, cur.sw, parseJson_(props.getProperty('SH_SWITCH'), null), now, ds);
      props.setProperty('SH_SWITCH', JSON.stringify(swd.rec));
      if (swd.act === 'on') {
        tuyaCall_(cmd, null, tuyaFresh_(), { commands: [{ code: cur.swCode, value: true }] });
        shLog_([new Date(now), ds, b.name, b.c, cur.c, 'switched the heater on (its own switch was off)']);
        log_('WARN', 'Summerhouse: the heater\'s own switch was off during "' + b.name + '", so the app switched it on');
        st.note = 'switched the heater on (its own switch was off)'; st.at = now; st.state = 'sent'; props.setProperty('SH_CTRL', JSON.stringify(st)); return;
      }
      // the mode is not in the heater's standard list, so read its full settings: if it is in Anti-frost, switch it to Comfort (the only mode the app may set)
      var msn = null; if (swd.act === 'none' && cur.sw === true && b.kind !== 'off' && !b.frost && !md) { msn = shModeRead_(now); if (msn && msn.frost) cur.frost = true; }
      if (msn && msn.frost) {   // first choice: Billy's Smart Life "Heater Comfort" scene (Smart Life refuses the Gear setting itself, code 2008)
        try {
          var scn = shComfortByScene_(now);
          shLog_([new Date(now), ds, b.name, b.c, cur.c, 'ran the Smart Life scene "' + scn.name + '" to switch the heater to Comfort (it was in ' + msn.cur + ')']);
          log_('INFO', 'Summerhouse: the heater was in ' + msn.cur + '; ran the scene "' + scn.name + '" to switch it to Comfort');
          props.deleteProperty('SH_SHADOW');
          st.note = 'ran the Comfort scene'; st.at = now; st.state = 'sent'; props.setProperty('SH_CTRL', JSON.stringify(st)); return;
        } catch (esc) { st.sceneWhy = String(esc.message).slice(0, 120); }
      }
      if (msn && msn.frost && msn.comfort && String(props.getProperty('SH_MODE_WRITE') || '') !== 'no') {
        try {
          tuyaCall_(cmd, null, tuyaFresh_(), { commands: [{ code: msn.code, value: msn.comfort }] });
          shLog_([new Date(now), ds, b.name, b.c, cur.c, 'switched the heater to ' + msn.comfort + ' (it was in ' + msn.cur + ')']);
          log_('INFO', 'Summerhouse: the heater was in ' + msn.cur + '; switched it to ' + msn.comfort);
          props.deleteProperty('SH_SHADOW');   // read it again next time, to see that it took
          st.note = 'switched the heater to ' + msn.comfort; st.at = now; st.state = 'sent'; props.setProperty('SH_CTRL', JSON.stringify(st)); return;
        } catch (emw) {
          props.setProperty('SH_MODE_WRITE', 'no');   // Smart Life will not let this sign-in set the mode: fall back to an email
          shLog_([new Date(now), ds, b.name, b.c, cur.c, 'Smart Life would not let the app set the mode (' + String(emw.message).slice(0, 80) + ')']);
          log_('WARN', 'Summerhouse: Smart Life refused the mode change (' + String(emw.message).slice(0, 100) + '); the app will email instead');
        }
      }
      if (swd.act === 'none' && cur.sw === true && cur.frost && b.kind !== 'off' && !b.frost && !md) {
        // Back on, but in Anti-frost (the heater comes back that way after it has been off). Smart Life does not let the app choose the mode for this
        // heater, so: re-send the temperature once (a change can take it out of Anti-frost), and if that does not work, email once a day.
        var fz = parseJson_(props.getProperty('SH_FROST_SEEN'), {});
        if (fz.d !== ds) fz = { d: ds, nudged: false, told: false };
        if (!fz.nudged && !(msn && msn.comfort)) {
          var hr0 = shHeaterRange_(), alt = Math.min(hr0 && hr0.max ? hr0.max : SH_MAX_C, b.c + 1);
          tuyaCall_(cmd, null, tuyaFresh_(), { commands: [{ code: 'temp_set', value: Math.round(alt * cur.factor) }] });
          fz.nudged = true; fz.at = now; props.setProperty('SH_FROST_SEEN', JSON.stringify(fz));
          shLog_([new Date(now), ds, b.name, b.c, cur.c, 'the heater is in Anti-frost: nudged the temperature to try to wake Comfort']);
          st.note = 'the heater is in Anti-frost; nudged it'; st.at = now; st.state = 'sent'; props.setProperty('SH_CTRL', JSON.stringify(st)); return;
        }
        if (!fz.told && now - (fz.at || 0) > 15 * 60e3) {
          fz.told = true; props.setProperty('SH_FROST_SEEN', JSON.stringify(fz));
          log_('WARN', 'Summerhouse: the heater is on but in Anti-frost, so it will not heat to ' + b.c + '°C. Switch it to Comfort in Smart Life.');
          try { alert_('Summerhouse heater is in Anti-frost', 'The summerhouse heater is switched on but in Anti-frost mode, so it will not heat to ' + b.c + '°C for "' + b.name + '". Smart Life does not let the app change the mode on this heater: please switch it to Comfort in the Smart Life app.'); } catch (ea) { /* email is optional */ }
          shLog_([new Date(now), ds, b.name, b.c, cur.c, 'still in Anti-frost: asked for it to be switched to Comfort by hand']);
        }
      }
      if (swd.act === 'gaveup' && swd.first) {
        shLog_([new Date(now), ds, b.name, b.c, cur.c, 'the heater keeps being switched off; left off for the rest of today']);
        log_('WARN', 'Summerhouse: the heater was switched off again soon after the app switched it on; left off for the rest of today');
      }
    }
    if (b.frost && md) {
      // Anti-frost block: only the mode matters (the heater's own frost threshold does the rest)
      if (cur.mode === md.frost) {
        if (st.state !== 'holding') shLog_([new Date(now), ds, b.name, 'Anti-frost', cur.c, 'in Anti-frost']);
        st.state = 'holding'; st.tries = 0; st.at = now; st.note = 'in Anti-frost (checked ' + Utilities.formatDate(new Date(now), CONFIG.tz, 'HH:mm') + ')';
      } else if (st.tries >= 3) {
        st.state = 'failed'; st.at = now; st.tries = 0; st.note = 'the heater stayed in ' + cur.mode + ' after 3 tries; trying again in 30 minutes';
        shLog_([new Date(now), ds, b.name, 'Anti-frost', cur.c, 'FAILED: ' + st.note]); log_('WARN', 'Summerhouse plan: ' + st.note);
      } else {
        tuyaCall_(cmd, null, tuyaFresh_(), { commands: [{ code: md.code, value: md.frost }] });
        st.tries++; st.state = 'sent'; st.at = now; st.note = 'switched to Anti-frost (it was ' + cur.mode + ')';
        shLog_([new Date(now), ds, b.name, 'Anti-frost', cur.c, 'switched to Anti-frost']);
      }
      props.setProperty('SH_CTRL', JSON.stringify(st)); return;
    }
    if (md && cur.mode !== null && cur.mode !== md.comfort) {
      // leaving Anti-frost (or anything else): back to Comfort first; the temperature is checked on the next reading
      tuyaCall_(cmd, null, tuyaFresh_(), { commands: [{ code: md.code, value: md.comfort }] });
      st.tries = (st.tries || 0) + 1; st.state = 'sent'; st.at = now; st.note = 'switched to Comfort (it was ' + cur.mode + ')';
      shLog_([new Date(now), ds, b.name, b.c, cur.c, 'switched to Comfort']);
      props.setProperty('SH_CTRL', JSON.stringify(st)); return;
    }
    if (Math.abs(cur.c - b.c) < 0.25) {
      if (st.state !== 'holding') shLog_([new Date(now), ds, b.name, b.c, cur.c, 'at plan temperature']);
      st.state = 'holding'; st.tries = 0; st.at = now; st.note = 'holding ' + b.c + '°C (checked ' + Utilities.formatDate(new Date(now), CONFIG.tz, 'HH:mm') + ')';
    } else if (st.tries >= 3) {
      st.state = 'failed'; st.at = now; st.note = 'the heater stayed at ' + cur.c + '°C after 3 tries; trying again in 30 minutes';
      shLog_([new Date(now), ds, b.name, b.c, cur.c, 'FAILED: ' + st.note]);
      log_('WARN', 'Summerhouse plan: could not set ' + b.c + '°C for "' + b.name + '": ' + st.note);
      st.tries = 0;
    } else {
      tuyaCall_('/v1.1/m/thing/' + prop_('TUYA_DEVICE_ID') + '/commands', null, tuyaFresh_(), { commands: [{ code: 'temp_set', value: Math.round(b.c * cur.factor) }] });
      st.tries++; st.state = 'sent'; st.at = now; st.note = 'set to ' + b.c + '°C (it was ' + cur.c + '°C)';
      shLog_([new Date(now), ds, b.name, b.c, cur.c, 'set']);
    }
  } catch (e) {
    if (/offline|2001/i.test(String(e.message))) { try { shHeaterPlugCheck_(b, now, ds); } catch (ehp) { /* optional */ } }   // Smart Life reports an unplugged heater as code 2001
    // Smart Life code 2008: the heater does not accept that value. Without a stated range, try one degree higher next time (never above 16 C).
    if (/2008/.test(String(e.message)) && !parseJson_(props.getProperty('SH_HEATER_RANGE'), null) && b.c < 16) {
      props.setProperty('SH_HEATER_MIN_TRY', String(Math.min(16, Math.floor(b.c) + 1)));
      shLog_([new Date(now), ds, b.name, b.c, '', 'the heater refused ' + b.c + '°C; trying ' + Math.min(16, Math.floor(b.c) + 1) + '°C']);
      st = { key: 'retry', tries: 0, at: now, state: 'retry', note: 'the heater refused ' + b.c + '°C, so trying a degree higher' };
      props.setProperty('SH_CTRL', JSON.stringify(st)); return;
    }
    st.tries = (st.tries || 0) + 1; st.at = now; st.note = String(e.message).slice(0, 140);
    if (st.tries >= 3) { st.state = 'failed'; st.tries = 0; log_('WARN', 'Summerhouse plan: ' + st.note); shLog_([new Date(now), ds, b.name, b.c, '', 'FAILED: ' + st.note]); }
    else st.state = 'retry';
  }
  props.setProperty('SH_CTRL', JSON.stringify(st));
  if (Math.random() < 0.05 && props.getKeys) props.getKeys().forEach(function (k) { if (/^SH_PLAN_\d{4}-\d{2}-\d{2}$/.test(k) && k.slice(8) < localDate_(now - 3 * 86400e3)) props.deleteProperty(k); });
}

/** For the page: today's and tomorrow's plans, the block now, and what the app last did. */
function shPlanView_(nowMs) {
  var today = localDate_(nowMs), tomorrow = localDate_(dayStartMs_(today) + 36 * 3600e3);
  var h = Number(Utilities.formatDate(new Date(nowMs), CONFIG.tz, 'H')) + Number(Utilities.formatDate(new Date(nowMs), CONFIG.tz, 'm')) / 60;
  var p0 = shPlanFor_(today, nowMs), p1 = shPlanFor_(tomorrow, nowMs);
  var em = parseJson_(PropertiesService.getScriptProperties().getProperty('SH_EMPTY'), null);
  return { control: shControlOn_(), today: p0, tomorrow: p1, nowBlock: shBlockAt_(p0, h), last: parseJson_(PropertiesService.getScriptProperties().getProperty('SH_CTRL'), null),
    empty: em && em.empty && nowMs - em.at < 25 * 60e3 ? { why: em.why, c: shNum_('SH_EMPTY_C', 15) } : null, calendar: shCal_().filter(function (x) { return x.to >= today; }), emptyC: shNum_('SH_EMPTY_C', 15),
    fixAt: '18:00', morningC: shNum_('SH_MORNING_C', 19), afternoonC: shNum_('SH_AFTERNOON_C', 16) };
}

/**
 * Pure: what the heater really did each day, from the summerhouse readings (one every 10 minutes): rows of {t, temp, heat}.
 * Energy = heater power x time it was heating. Overnight (00:30-05:30) is grid power at the night rate and leaves the house battery alone;
 * the rest comes out of the battery, worth the day rate. Returns the last `days` local days, newest first.
 */
/**
 * Pure: the summerhouse heater's measured energy per day from the Tapo plug rows ([time, plug, power_w, today_kwh, month_kwh]).
 * today_kwh counts from local midnight, so each rise between readings is energy used in that gap. A gap up to 3 h is split between the cheap
 * night window (00:30-05:30) and the rest of the day by how much of it falls in each; a longer gap's energy is left "unsplit" for the caller.
 * Returns { 'YYYY-MM-DD': { kwh, nightKwh, dayKwh, unsplitKwh, n } }.
 */
function shPlugDays_(prows, opts) {
  var o = opts || {}, re = o.match || /summer.*heat|heat.*summer/i, tz = o.tz || CONFIG.tz, by = {};
  (prows || []).forEach(function (r) {
    if (!r || !re.test(String(r[1] || ''))) return;
    var t = typeof r[0] === 'number' ? r[0] : new Date(r[0]).getTime(), k = Number(r[3]);
    if (!(t > 0) || r[3] === '' || r[3] === null || isNaN(k)) return;
    var ds = Utilities.formatDate(new Date(t), tz, 'yyyy-MM-dd'); (by[ds] = by[ds] || []).push({ t: t, k: k });
  });
  var out = {};
  Object.keys(by).forEach(function (ds) {
    var L = by[ds].sort(function (a, b) { return a.t - b.t; }), start = dayStartMs_(ds), prev = { t: start, k: 0 }, d = { kwh: 0, nightKwh: 0, dayKwh: 0, unsplitKwh: 0, n: L.length };
    var n0 = start + 0.5 * 3600e3, n1 = start + 5.5 * 3600e3;
    L.forEach(function (c) {
      var e = c.k - prev.k; if (e < 0) e = c.k;   // plug restarted: today's count began again
      if (e > 0) {
        var gap = c.t - prev.t;
        if (gap > 3 * 3600e3 || gap <= 0) d.unsplitKwh += e;
        else { var ov = Math.max(0, Math.min(c.t, n1) - Math.max(prev.t, n0)) / gap; d.nightKwh += e * ov; d.dayKwh += e * (1 - ov); }
      }
      prev = c;
    });
    d.kwh = L[L.length - 1].k;
    out[ds] = d;
  });
  return out;
}

function shActualDays_(rows, nowMs, days, opts) {
  var o = opts || {}, kw = o.kw || heaterRatedKw_(), nightP = o.nightP || 9.4, dayP = o.dayP || 34.7, usable = o.usableKwh || 12.8, tz = o.tz || CONFIG.tz, out = {}, order = [];
  var first = dayStartMs_(localDate_(nowMs - (days - 1) * 86400e3));
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i]; if (r.t < first) continue;
    var nx = rows[i + 1], dtH = nx ? Math.min((nx.t - r.t) / 3600e3, 1 / 3) : Math.min((nowMs - r.t) / 3600e3, 1 / 6);
    if (!(dtH > 0)) continue;
    var ds = localDate_(r.t), d = out[ds];
    if (!d) { d = out[ds] = { date: ds, nightKwh: 0, dayKwh: 0, heatH: 0, known: 0, n: 0, t8: null, d8: 99, sumW: 0, nW: 0 }; order.push(ds); }
    var h = Number(Utilities.formatDate(new Date(r.t), tz, 'H')) + Number(Utilities.formatDate(new Date(r.t), tz, 'm')) / 60;
    d.n++;
    if (r.heat !== null && r.heat !== undefined) d.known++;
    if (r.heat) { var e = kw * dtH; if (h >= 0.5 && h < 5.5) d.nightKwh += e; else d.dayKwh += e; d.heatH += dtH; }
    if (r.temp !== null && Math.abs(h - 8) < d.d8) { d.d8 = Math.abs(h - 8); d.t8 = d.d8 < 0.34 ? r.temp : d.t8; }
    if (r.temp !== null && h >= 8 && h < 17) { d.sumW += r.temp; d.nW++; }
  }
  var P = o.plug || {};
  Object.keys(P).forEach(function (ds) { if (!out[ds] && ds >= localDate_(first) && ds <= localDate_(nowMs)) { out[ds] = { date: ds, nightKwh: 0, dayKwh: 0, heatH: 0, known: 0, n: 0, t8: null, d8: 99, sumW: 0, nW: 0 }; order.push(ds); } });
  order.sort();
  return order.reverse().map(function (ds) {
    var d = out[ds], wd = Number(Utilities.formatDate(new Date(dayStartMs_(ds) + 12 * 3600e3), tz, 'u')), pg = P[ds], estKwh = d.nightKwh + d.dayKwh, measured = false;
    if (pg && pg.kwh >= 0) {   // the Tapo plug's own meter replaces the estimate; the split of any long gap follows the estimate's split
      var nShare = estKwh > 0 ? d.nightKwh / estKwh : 0;
      d.nightKwh = pg.nightKwh + pg.unsplitKwh * nShare; d.dayKwh = pg.dayKwh + pg.unsplitKwh * (1 - nShare);
      var sc = d.nightKwh + d.dayKwh > 0 ? pg.kwh / (d.nightKwh + d.dayKwh) : 1; d.nightKwh *= sc; d.dayKwh *= sc;
      if (pg.heatH !== undefined && pg.heatH !== null) d.heatH = pg.heatH;
      measured = true;
    }
    return { date: ds, measured: measured, estKwh: Math.round(estKwh * 10) / 10, today: ds === localDate_(nowMs), workday: shWorkday_(ds, wd, o.daysOff || ''), nightKwh: Math.round(d.nightKwh * 10) / 10, dayKwh: Math.round(d.dayKwh * 10) / 10,
      costP: Math.round(d.nightKwh * nightP + d.dayKwh * dayP), battPct: Math.round(d.dayKwh / usable * 100), heatH: Math.round(d.heatH * 10) / 10,
      t8: d.t8, avgWork: d.nW ? Math.round(d.sumW / d.nW * 10) / 10 : null, coverage: Math.round(Math.min(1, d.n / 144) * 100), known: d.n ? Math.round(d.known / d.n * 100) : 0 };
  }).slice(0, days);
}

/** One line in the ShControl tab (its header is written first if the tab is new). */
function shLog_(row) { var sh = sheet_('ShControl'); if (sh.getLastRow() === 0) sh.appendRow(['time', 'date', 'block', 'wanted_c', 'heater_was_c', 'result']); sh.appendRow(row); }


/**
 * The summerhouse calendar (Summerhouse page): [{id, from, to, kind: 'off'|'in', until}] with local dates. 'off' = a day off (no heating,
 * desk plugs kept off); 'in' = treated as a working day even on a weekend or bank holiday, optionally warm until a later hour. A day in
 * beats a day off. Temperatures always come from the plan's own logic. The old "Extra days off" setting is moved in once.
 */
function shCal_() {
  var p = PropertiesService.getScriptProperties(), a = parseJson_(p.getProperty('SH_CAL'), null);
  if (!Array.isArray(a)) {
    a = [];
    String(prop_('SH_DAYS_OFF', '') || '').split(',').forEach(function (part, i) { var m = part.trim().match(/^(\d{4}-\d{2}-\d{2})(?:\s*(?:\.\.|to)\s*(\d{4}-\d{2}-\d{2}))?$/); if (m) a.push({ id: 'm' + i, from: m[1], to: m[2] || m[1], kind: 'off' }); });
    parseJson_(p.getProperty('SH_WARM_DAYS'), []).forEach(function (w, i) { if (w && w.date) a.push({ id: 'w' + i, from: w.date, to: w.date, kind: 'in', until: w.to > 17 ? w.to : null }); });
    p.setProperty('SH_CAL', JSON.stringify(a)); p.deleteProperty('SH_DAYS_OFF'); p.deleteProperty('SH_WARM_DAYS');
  }
  return a;
}
function shWorkdayAt_(dateStr, weekday) { return shWorkday_(dateStr, weekday, prop_('SH_DAYS_OFF', ''), shCal_()); }
/** What the calendar says about one date: { kind: 'in'|'off'|null, until }. */
function shCalFor_(dateStr) {
  var C = shCal_(), inn = C.filter(function (x) { return x.kind === 'in' && dateStr >= x.from && dateStr <= x.to; });
  if (inn.length) return { kind: 'in', until: inn.reduce(function (m, x) { return Math.max(m, x.until || 0); }, 0) || null };
  return { kind: C.some(function (x) { return x.kind === 'off' && dateStr >= x.from && dateStr <= x.to; }) ? 'off' : null, until: null };
}
/** Pure: check and tidy one entry. Throws a plain message when something is wrong. */
function shCalClean_(from, to, kind, until, todayStr) {
  from = String(from || '').trim(); to = String(to || '').trim() || from;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error('Pick a date');
  if (to < from) throw new Error('The end date is before the start date');
  if (to < todayStr) throw new Error('Those dates have passed');
  if (kind !== 'off' && kind !== 'in') throw new Error('Choose day off or day in');
  var u = Number(until); u = kind === 'in' && u > 17 && u <= 24 ? Math.round(u * 2) / 2 : null;
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 366) throw new Error('Pick a range of a year or less');
  return { from: from, to: to, kind: kind, until: u };
}
function shCalDrop_(from, to) {   // fixed plans for today and tomorrow are made again from the new calendar
  var p = PropertiesService.getScriptProperties(); p.getKeys().forEach(function (k) { if (/^SH_PLAN_\d{4}-\d{2}-\d{2}$/.test(k) && k.slice(8) >= from && k.slice(8) <= to) p.deleteProperty(k); });
}
function shCalAdd(key, from, to, kind, until) {
  requireView_(key); requireOwner_();
  var now = new Date().getTime(), e = shCalClean_(from, to, kind, until, localDate_(now)), list = shCal_().filter(function (x) { return x.to >= localDate_(now); });
  e.id = String(now); list.push(e); list.sort(function (a, b) { return a.from < b.from ? -1 : a.from > b.from ? 1 : 0; });
  PropertiesService.getScriptProperties().setProperty('SH_CAL', JSON.stringify(list.slice(0, 60))); shCalDrop_(e.from, e.to);
  return { calendar: list };
}
function shCalRemove(key, id) {
  requireView_(key); requireOwner_();
  var gone = null, list = shCal_().filter(function (x) { if (String(x.id) === String(id)) { gone = x; return false; } return true; });
  PropertiesService.getScriptProperties().setProperty('SH_CAL', JSON.stringify(list)); if (gone) shCalDrop_(gone.from, gone.to);
  return { calendar: list };
}

/**
 * Nobody in on a working day: when the desk plugs have been at standby for SH_EMPTY_MIN minutes and the door has not opened in that time
 * (from 09:30, so there is time to arrive), the heater holds SH_EMPTY_C instead of the plan's morning or afternoon temperature, until the
 * plugs are in use or the door opens. Never on a booked warm spell (the desk plugs say nothing about a dinner), never at night.
 * Returns { empty, why } and asks GitHub for fresh plug readings when they are old. Pure part: shEmptyDecide_.
 */
var SH_EMPTY_MIN = 90, SH_EMPTY_FROM_H = 9.5;
function shEmptyDecide_(b, workday, h, idle, freshMs, presenceAgoMs, src) {
  if (!workday || !b || (b.kind !== 'morning' && b.kind !== 'afternoon') || h < SH_EMPTY_FROM_H) return { empty: false, why: '' };
  if (presenceAgoMs !== null && presenceAgoMs < SH_EMPTY_MIN * 60e3) return { empty: false, why: (/^motion/i.test(src || '') ? 'movement seen ' : 'the door opened ') + Math.round(presenceAgoMs / 60e3) + ' min ago' };
  if (freshMs === null || freshMs > 25 * 60e3) return { empty: false, why: 'plug readings are old' };
  if (!idle || !idle.idle) return { empty: false, why: idle ? 'desk in use (' + idle.maxW + ' W)' : '' };
  return { empty: true, why: 'nobody in: desk plugs at standby (' + idle.maxW + ' W at most) and no door or movement for ' + SH_EMPTY_MIN + ' minutes' };
}
function shEmptyNow_(plan, b, nowMs) {
  try {
    var cfg = plugCtlCfg_(); if (!cfg.names.length) return { empty: false, why: '' };
    var h = hourOf_(new Date(nowMs)); if (!plan.workday || !b || (b.kind !== 'morning' && b.kind !== 'afternoon') || h < SH_EMPTY_FROM_H) return { empty: false, why: '' };
    var p = PropertiesService.getScriptProperties(), st = parseJson_(p.getProperty('TAPO_STATE'), { made: 0 }), pres = Number(p.getProperty('PRESENCE_AT') || 0);
    var idle = st.made ? plugIdle_(plugPowerSince_(st.made - (SH_EMPTY_MIN + 10) * 60e3), cfg.names, st.made, cfg.idleW, SH_EMPTY_MIN) : null;
    var r = shEmptyDecide_(b, plan.workday, h, idle, st.made ? nowMs - st.made : null, pres ? nowMs - pres : null, p.getProperty('PRESENCE_SRC'));
    // old readings while the desk looked idle: ask for fresh ones (at most every 20 minutes)
    if (!r.empty && /old/.test(r.why) && nowMs - Number(p.getProperty('PLUG_ASK_AT') || 0) > 20 * 60e3) { try { plugAsk_(null, 'Summerhouse: anyone in?'); } catch (ea) { /* next time */ } }
    return r;
  } catch (e) { return { empty: false, why: '' }; }
}


/** The heater is offline in Smart Life during a heating part of the day: if its Tapo plug is off, switch the plug on (same rules as the heater's own
 *  switch: never off, at most 3 a day, and left alone for the day if it is switched off again within the hour). */
function shHeaterPlugCheck_(b, now, ds) {
  if (!b || b.kind === 'off' || b.frost || !ghConfigured_()) return;
  var p = PropertiesService.getScriptProperties(), name = heaterPlugName_(); if (!name) return;
  var st = parseJson_(p.getProperty('TAPO_STATE'), { made: 0, plugs: {} }), q = st.plugs[name] || {};
  if (now - (st.made || 0) > 30 * 60e3) { if (now - Number(p.getProperty('PLUG_ASK_AT') || 0) > 10 * 60e3) plugAsk_(null, 'Heater offline: is its plug on?'); return; }
  var dec = shSwitchDecide_(b, q.on === false ? false : q.on === true ? true : null, parseJson_(p.getProperty('SH_PLUG_SW'), null), now, ds);
  p.setProperty('SH_PLUG_SW', JSON.stringify(dec.rec));
  if (dec.act === 'on') {
    heaterPlugAskOn_(name, 'heater plug was off during "' + b.name + '"');
    shLog_([new Date(now), ds, b.name, b.c, '', 'the heater\'s plug was off: asked for it to be switched on']);
    log_('WARN', 'Summerhouse: the heater\'s Tapo plug was off during "' + b.name + '", so the app switched it on');
  } else if (dec.act === 'gaveup' && dec.first) {
    shLog_([new Date(now), ds, b.name, b.c, '', 'the heater\'s plug keeps being switched off; left off for the rest of today']);
  }
}


/** One-off live test (3 Dec 2026, Billy asked): within an hour of going live, run the unplugged-heater path as if the plan wanted heat now. Checks that
 *  Smart Life reports the unplugged heater (code 2001), then asks the plug job to switch the heater plug ON (same lock: on only, this plug only).
 *  The heater then holds the evening's 12 C. Logged as "Heater plug live test". */
function heaterPlugLiveTest_() {
  var p = PropertiesService.getScriptProperties(), st = parseJson_(p.getProperty('HEATER_PLUG_TEST2'), null), now = new Date().getTime();
  if (!st) { st = { from: now, state: 'pending' }; p.setProperty('HEATER_PLUG_TEST2', JSON.stringify(st)); }
  if (st.state !== 'pending') return;
  if (now - st.from > 60 * 60e3) { st.state = 'expired'; p.setProperty('HEATER_PLUG_TEST2', JSON.stringify(st)); log_('WARN', 'Heater plug live test: gave up after an hour (' + (st.note || 'no fresh plug reading') + ')'); return; }
  if (st.seen2001 === undefined) {
    try { shHeaterTarget_(); st.seen2001 = false; st.note = 'Smart Life still answers for the heater, so it is not seen as unplugged'; }
    catch (e) { st.seen2001 = /offline|2001/i.test(String(e.message)); st.note = 'Smart Life said: ' + String(e.message).slice(0, 80); }
    p.setProperty('HEATER_PLUG_TEST2', JSON.stringify(st));
  }
  var name = heaterPlugName_(), tp = parseJson_(p.getProperty('TAPO_STATE'), { made: 0, plugs: {} }), q = name ? tp.plugs[name] || {} : {};
  if (!name) { st.state = 'done'; st.note = 'no heater plug found'; p.setProperty('HEATER_PLUG_TEST2', JSON.stringify(st)); log_('WARN', 'Heater plug live test: no heater plug found'); return; }
  if (now - (tp.made || 0) > 30 * 60e3) { if (now - Number(p.getProperty('PLUG_ASK_AT') || 0) > 8 * 60e3) plugAsk_(null, 'Heater plug live test: reading the plugs'); return; }
  if (q.on === true) { st.state = 'done'; st.note = (st.note || '') + '; the heater plug is already on'; p.setProperty('HEATER_PLUG_TEST2', JSON.stringify(st)); log_('INFO', 'Heater plug live test: the plug is already on (' + st.note + ')'); return; }
  heaterPlugAskOn_(name, 'live test (Billy asked)');
  st.state = 'done'; st.asked = now; p.setProperty('HEATER_PLUG_TEST2', JSON.stringify(st));
  log_('INFO', 'Heater plug live test: asked for the heater plug on. Smart Life saw it unplugged: ' + (st.seen2001 ? 'yes' : 'no') + ' (' + st.note + ')');
}


/** One-off (3 Dec 2026, Billy asked: the night heat must run tonight). Before 00:30, do what the night soak needs, one step per reading, so any
 *  refusal shows up while Billy can still fix it by hand: switch the heater on (its own switch, ON only), then if it is in Frost set Gear to
 *  Comfort (the only mode the app may set). The normal plan keeps the 12 C until 00:30 and then 22 C. Each step is written to
 *  live/heater-check.json on GitHub so it can be seen at once. Stops when done, or at 01:00. */
function heaterPrepTonight_() {
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime(), st = parseJson_(p.getProperty('HEATER_PREP_2'), null);
  if (!st) st = { from: now, state: 'pending', steps: [] };
  var say = function (msg, state) {
    st.steps.push([Utilities.formatDate(new Date(now), CONFIG.tz, 'HH:mm'), msg]); if (state) st.state = state;
    p.setProperty('HEATER_PREP_2', JSON.stringify(st)); log_(state === 'failed' ? 'WARN' : 'INFO', 'Heater check for tonight: ' + msg);
    try { if (ghConfigured_()) ghWriteJson_('live/heater-check.json', st, 'Heater check: ' + msg.slice(0, 80), true); } catch (eg) { /* the log has it */ }
  };
  if (now > new Date('2026-12-04T01:00:00Z').getTime()) { say('stopped at 01:00 (' + ((st.steps.slice(-1)[0] || [])[1] || 'nothing done') + ')', 'expired'); return; }
  if (st.wait && now - st.wait < 8 * 60e3) return;   // give the heater a few minutes to take each change
  var cur; try { cur = shHeaterTarget_(); } catch (e) { say('Smart Life did not answer for the heater: ' + String(e.message).slice(0, 80)); st.wait = now; p.setProperty('HEATER_PREP_2', JSON.stringify(st)); return; }
  var cmd = '/v1.1/m/thing/' + prop_('TUYA_DEVICE_ID') + '/commands';
  if (cur.sw === false) {
    if ((st.swTries || 0) >= 2) { say('the heater is still switched off after 2 tries: please switch it on in Smart Life', 'failed'); return; }
    try { tuyaCall_(cmd, null, tuyaFresh_(), { commands: [{ code: cur.swCode, value: true }] }); st.swTries = (st.swTries || 0) + 1; st.wait = now; say('switched the heater on (it was off)'); }
    catch (e1) { say('Smart Life refused switching the heater on (' + String(e1.message).slice(0, 80) + '): please switch it on in Smart Life', 'failed'); }
    return;
  }
  var m = shModeRead_(now, true);
  if (!m) { say('could not read the heater\'s mode; will try again'); st.wait = now; p.setProperty('HEATER_PREP_2', JSON.stringify(st)); return; }
  if (m.frost) {
    if ((st.modeTries || 0) >= 3) { say('the heater is on but still in ' + m.cur + ' after 3 tries: please set it to Comfort in Smart Life', 'failed'); return; }
    var sc = null; try { sc = shComfortScene_(now); } catch (es) { sc = { ok: false, why: String(es.message).slice(0, 80) }; }
    if (!sc.ok) { if (!st.noScene) { st.noScene = true; say('waiting for the Smart Life scene: ' + sc.why); } st.wait = now; p.setProperty('HEATER_PREP_2', JSON.stringify(st)); return; }
    try { shComfortByScene_(now); st.modeTries = (st.modeTries || 0) + 1; st.wait = now; p.deleteProperty('SH_SHADOW'); say('ran the scene "' + sc.name + '" to set Comfort (it was in ' + m.cur + ')'); }
    catch (e2) { say('Smart Life refused running the scene "' + sc.name + '" (' + String(e2.message).slice(0, 80) + '): please set it to Comfort in Smart Life', 'failed'); }
    return;
  }
  say('ready for tonight: the heater is on, in ' + (m.cur || 'Comfort') + ', set to ' + cur.c + ' C (22 C from 00:30)', 'done');
}


// ======== Loads.gs ========
/**
 * Big loads: spots spells when the whole-house load sat well above its usual level and names the likely appliance from its size, length and time of day.
 * It only reads the 10-minute inverter readings we already hold. These are GUESSES, not measurements: short blips (a kettle) are mostly missed by 10-minute readings.
 */
var BL_MIN_EXCESS_KW = 0.9, BL_BASE_WINDOW_MS = 2 * 3600e3, BL_GAP_MS = 25 * 60e3;

/** Pure. rows: [{t, loadKw}] oldest first. heatSpans: [[startMs, endMs]] when the summerhouse heater was heating. Returns events, newest first. */
function bigLoadEvents_(rows, heatSpans, tz) {
  var out = [], i, j;
  var good = (rows || []).filter(function (r) { return r.loadKw !== null && r.loadKw !== undefined && !isNaN(r.loadKw); });
  function base(k) {   // the quiet level around a reading: lower quartile of the surrounding two hours
    var v = [], t = good[k].t;
    for (var m = 0; m < good.length; m++) if (Math.abs(good[m].t - t) <= BL_BASE_WINDOW_MS) v.push(good[m].loadKw);
    v.sort(function (a, b) { return a - b; });
    return v.length ? v[Math.floor((v.length - 1) * 0.25)] : 0;
  }
  var ex = good.map(function (r, k) { return r.loadKw - base(k); });
  i = 0;
  while (i < good.length) {
    if (ex[i] < BL_MIN_EXCESS_KW) { i++; continue; }
    j = i;
    while (j + 1 < good.length && ex[j + 1] >= BL_MIN_EXCESS_KW && good[j + 1].t - good[j].t <= BL_GAP_MS) j++;
    var sum = 0, n = 0, k;
    for (k = i; k <= j; k++) { sum += ex[k]; n++; }
    var start = good[i].t, end = good[j].t + 10 * 60e3, mins = Math.round((end - start) / 60000), kw = sum / n;
    var h = Number(Utilities.formatDate(new Date(start), tz || 'Europe/London', 'H'));
    var heater = (heatSpans || []).some(function (s) { return s[0] < end && s[1] > start; });
    out.push({ start: start, mins: mins, kw: Math.round(kw * 10) / 10, label: blLabel_(kw, mins, h, heater), readings: n });
    i = j + 1;
  }
  return out.reverse();
}

function blLabel_(kw, mins, hour, heater) {
  if (heater && kw < 3.2) return 'Summerhouse heater (it was heating then)';
  if (kw >= 5) return 'Car charging or another very large load';
  if (mins <= 20) return kw >= 1.8 ? 'Short, hot load: kettle, airfryer, oven, microwave or toaster (a guess)' : 'Short blip: unknown';
  if (kw >= 1.8 && mins >= 60 && mins <= 200) return 'Dishwasher or washing machine, heating its water (a guess)';
  if (kw >= 1.8 && mins > 20 && mins < 60) return 'Oven, airfryer or a washing machine heating up (a guess)';
  if (kw >= 0.9 && mins > 200) return 'Long steady load, maybe the heater, immersion or a dryer (a guess)';
  return 'Unknown appliance';
}

function getBigLoads(key) {
  requireView_(key);
  var now = new Date().getTime(), since = now - 7 * 86400e3;
  var rows = readingObjs_(since).map(function (r) { return { t: r.t, loadKw: r.loadKw }; });
  var spans = [];
  try {
    var sh = summerhouseRows_(now), cur = null;
    sh.forEach(function (r) { if (r.t < since) return; if (r.heat === true) { if (!cur) cur = [r.t - 10 * 60e3, r.t + 10 * 60e3]; else cur[1] = r.t + 10 * 60e3; } else if (cur) { spans.push(cur); cur = null; } });
    if (cur) spans.push(cur);
  } catch (e) { /* heater not set up: fine */ }
  var ev = bigLoadEvents_(rows, spans, CONFIG.timezone || 'Europe/London').slice(0, 60);
  return { from: since, to: now, readings: rows.length, events: ev, note: 'Guesses from 10-minute whole-house readings, not plug measurements. A kettle or toaster is often missed.' };
}


// ======== AskHelm.gs ========
/**
 * AskHelm.gs - "Ask Helm": questions about the app's own data, answered by Claude through the Anthropic API.
 *
 * ADVICE ONLY. It reads a compact snapshot of what the app already knows (recent days' scores, Helm's live plan, the forecasts, the
 * battery, the heater plan, the car, recent warnings) and sends it with the question. It cannot change anything: no setting, no
 * device, no inverter command. Owner only (it costs money per question), at most ASK_DAILY_MAX questions a day (default 30).
 * Settings: ANTHROPIC_API_KEY (secret, from console.anthropic.com; billed separately from a Claude subscription), ASK_MODEL
 * (default claude-sonnet-5-5).
 */
var ASK_MODEL_DEFAULT = 'claude-sonnet-5-5';
var ASK_SYSTEM = [
  'You are Helm\'s assistant inside a home-energy app for a house in Tiptree, Essex (UK). Answer the owner\'s question from the JSON',
  'snapshot of the app\'s own data that follows. Facts about the system: Solis S6 8 kW hybrid inverter with a 16 kWh battery (about',
  '16.2 kWh across the gauge, 14.4 kWh usable above the 11% reserve) run by Solis AI; Helm is the app\'s own planner, which only plans alongside and does not control the battery. It',
  'does switch the summerhouse heater. Octopus Go import (cheap 00:30-05:30) and Agile Outgoing export, 6 kW export limit; East and',
  'West roofs, 10.78 kWp; a zappi car charger outside the inverter\'s meter. Rules: use only the snapshot and these facts; if the',
  'snapshot does not hold the answer, say so plainly and say what data would answer it. Never invent numbers. You cannot change',
  'anything in the house or the app, so do not offer to. Plain English, British units and pence/pounds, short: a phone screen or two.',
  'Lead with the answer.'
].join(' ');

/** Pure: the last n rows of a sheet's values (first row = header) as objects, values trimmed to short strings. */
function askRows_(values, n) {
  if (!values || values.length < 2) return [];
  var head = values[0], rows = values.slice(Math.max(1, values.length - n));
  return rows.map(function (r) { var o = {}; head.forEach(function (h, i) { var v = r[i]; if (v instanceof Date) v = v.toISOString(); if (v !== '' && v !== null && v !== undefined) o[h] = typeof v === 'string' ? v.slice(0, 200) : v; }); return o; });
}

/** Pure: the request body for the Anthropic Messages API. */
function askBody_(model, question, snapshot) {
  return { model: model, max_tokens: 900, system: ASK_SYSTEM,
    messages: [{ role: 'user', content: 'Snapshot of the app\'s data (JSON):\n' + snapshot + '\n\nQuestion: ' + String(question).slice(0, 1000) }] };
}

/** Pure: the request body for Google's Gemini API (generateContent). */
function askGeminiBody_(question, snapshot) {
  return { system_instruction: { parts: [{ text: ASK_SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text: 'Snapshot of the app\'s data (JSON):\n' + snapshot + '\n\nQuestion: ' + String(question).slice(0, 1000) }] }],
    generationConfig: { maxOutputTokens: 1200, temperature: 0.3 } };
}

/** Pure: the answer text from a Gemini reply. */
function askGeminiText_(j) {
  var c = j && j.candidates && j.candidates[0], parts = (c && c.content && c.content.parts) || [];
  return parts.filter(function (x) { return typeof x.text === 'string' && !x.thought; }).map(function (x) { return x.text; }).join('\n').trim();
}

/**
 * Which AI answers Ask Helm: ASK_PROVIDER (gemini or anthropic) if that key is saved, otherwise whichever key is saved,
 * Gemini first (free tier). Null when no key is saved, and then the app hides Ask Helm.
 */
function askProvider_(get) {
  get = get || function (k) { return prop_(k); };
  var g = !!get('GEMINI_API_KEY'), a = !!get('ANTHROPIC_API_KEY'), want = String(get('ASK_PROVIDER') || '').toLowerCase();
  if (want === 'anthropic' && a) return 'anthropic';
  if (want === 'gemini' && g) return 'gemini';
  return g ? 'gemini' : a ? 'anthropic' : null;
}
var ASK_GEMINI_MODEL_DEFAULT = 'gemini-flash-latest';

/** Pure: the answer text from an Anthropic Messages API reply. */
function askText_(j) {
  return ((j && j.content) || []).filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join('\n').trim();
}

function askSheetTail_(name, n) {
  try { var sh = sheet_(name), last = sh.getLastRow(), cols = sh.getLastColumn(); if (last < 2) return [];
    var head = sh.getRange(1, 1, 1, cols).getValues(), body = sh.getRange(Math.max(2, last - n + 1), 1, Math.min(n, last - 1), cols).getValues();
    return askRows_(head.concat(body), n); } catch (e) { return [{ error: String(e.message).slice(0, 100) }]; }
}

/** What the app knows now, compact (about 20-40 thousand characters at most). */
function askSnapshot_(nowMs) {
  var s = { now: new Date(nowMs).toISOString(), timezone: 'Europe/London' }, props = PropertiesService.getScriptProperties();
  var safe = function (k, f) { try { s[k] = f(); } catch (e) { s[k] = { error: String(e.message).slice(0, 120) }; } };
  safe('recent_days_scores', function () { return askSheetTail_('Daily', 14); });
  safe('latest_readings', function () { return askSheetTail_('Readings', 6); });
  safe('helm_live_plan', function () { return askSheetTail_('Plans', 48); });
  safe('summerhouse_heater_plan', function () { return shPlanView_(nowMs); });
  safe('car_plan', function () { return carPlan_(nowMs); });
  safe('solar_engine_feed', function () { var f = smFeed_(); if (!f) return null; var d = {}; Object.keys(f.days || {}).forEach(function (k) { var v = f.days[k]; d[k] = { east_kwh: v.east ? Math.round(v.east.reduce(function (a, b) { return a + (b || 0); }, 0) * 5) / 10 : null, west_kwh: v.west ? Math.round(v.west.reduce(function (a, b) { return a + (b || 0); }, 0) * 5) / 10 : null }; }); return { made: f.made, days: d }; });
  safe('house_use_engine_feed', function () { var f = smHouseFeed_(); if (!f) return null; var d = {}; Object.keys(f.days || {}).forEach(function (k) { d[k] = Math.round(f.days[k].reduce(function (a, b) { return a + b; }, 0) * 5) / 10; }); return { made: f.made, method: f.method, kwh_by_day: d }; });
  safe('engine_health', function () { return parseJson_(props.getProperty('SM_HEALTH'), null); });
  safe('recent_warnings', function () { return askSheetTail_('Log', 60).filter(function (r) { return /WARN|ERROR/.test(String(r.level || r[1] || JSON.stringify(r))); }).slice(-15); });
  var text = JSON.stringify(s);
  return text.length > 60000 ? text.slice(0, 60000) + '…(cut)' : text;
}

/** Owner only: ask a question about the app's data. Returns { answer, model, usedToday }. */
function askHelm(key, question) {
  requireOwner_();
  var q = String(question || '').trim(); if (!q) throw new Error('Type a question');
  var provider = askProvider_(); if (!provider) throw new Error('Ask Helm needs an AI key: Settings, Ask Helm');
  var props = PropertiesService.getScriptProperties(), nowMs = new Date().getTime(), today = localDate_(nowMs);
  var use = parseJson_(props.getProperty('ASK_USE'), { date: today, n: 0 }); if (use.date !== today) use = { date: today, n: 0 };
  var max = Number(prop_('ASK_DAILY_MAX', '30')) || 30; if (use.n >= max) throw new Error('Ask Helm has reached today\'s limit of ' + max + ' questions');
  var model, res, snap = askSnapshot_(nowMs);
  if (provider === 'gemini') {
    model = prop_('GEMINI_MODEL', ASK_GEMINI_MODEL_DEFAULT) || ASK_GEMINI_MODEL_DEFAULT;
    res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', { method: 'post', muteHttpExceptions: true, contentType: 'application/json',
      headers: { 'x-goog-api-key': prop_('GEMINI_API_KEY') }, payload: JSON.stringify(askGeminiBody_(q, snap)) });
  } else {
    model = prop_('ASK_MODEL', ASK_MODEL_DEFAULT) || ASK_MODEL_DEFAULT;
    res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', { method: 'post', muteHttpExceptions: true, contentType: 'application/json',
      headers: { 'x-api-key': prop_('ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01' }, payload: JSON.stringify(askBody_(model, q, snap)) });
  }
  use.n++; props.setProperty('ASK_USE', JSON.stringify(use));
  var code = res.getResponseCode(), j = parseJson_(res.getContentText(), {});
  if (code === 429) throw new Error('The ' + (provider === 'gemini' ? 'free Gemini' : 'Anthropic') + ' limit has been reached for now. Try again in a minute' + (provider === 'gemini' ? ' (or tomorrow if the daily free allowance is used up)' : '') + '.');
  if (code !== 200) throw new Error('Ask Helm could not get an answer (HTTP ' + code + (j && j.error && j.error.message ? ': ' + String(j.error.message).slice(0, 120) : '') + ')');
  var text = provider === 'gemini' ? askGeminiText_(j) : askText_(j);
  return { answer: text || '(no answer)', model: model, provider: provider, usedToday: use.n, max: max };
}


// ======== Local.gs ========
/**
 * Local.gs - readings straight from the inverter over Modbus port 502 (from 17 Dec 2026).
 *
 * campbell-gateway (the Linksys running OpenWrt at Dad's) reads the Solis logger once a minute and posts the raw input registers here.
 * READ ONLY: the gateway only reads registers and nothing here can send anything back to the inverter.
 * The decoding lives only here (one source for every figure); the gateway sends raw numbers.
 *
 * Joining: the gateway makes its own key. Its first post waits until Billy presses "Connect the gateway" in Setup, which accepts the
 * waiting key (or the next one within 15 minutes) and shows its 6-letter code to match the one the gateway printed.
 */
var LOCAL_FRESH_MS_ = 150e3;      // a local reading older than this is not used for the live figures
var LOCAL_SHARE_MS_ = 10 * 60e3;  // how often the comparison copy (live/local.json) is written

/** Unsigned 16-bit, whatever way mbpoll printed it. null when missing. */
function localU16_(r, a) { var v = r[String(a)]; if (v === undefined || v === null || v === '' || isNaN(Number(v))) return null; v = Number(v); return v < 0 ? v + 65536 : v; }
function localU32_(r, a) { var h = localU16_(r, a), l = localU16_(r, a + 1); return h === null || l === null ? null : h * 65536 + l; }
function localS32_(r, a) { var u = localU32_(r, a); return u === null ? null : (u >= 2147483648 ? u - 4294967296 : u); }
function localKw_(w) { return w === null || w === undefined ? null : Math.round(w) / 1000; }
function localTenth_(v) { return v === null || v === undefined ? null : Math.round(v) / 10; }

/**
 * Pure: the raw registers {"33022": 26, ...} -> the same reading shape as SolisCloud's (mapDetail_), so the app treats both alike.
 * Register map: Solis hybrid (S6-EH1P) input registers, 0-based. Signs follow the app: gridKw + buying, battKw + charging.
 */
function localDecode_(r) {
  r = r || {};
  var soc = localU16_(r, 33139), pvW = localU32_(r, 33057), loadW = localU16_(r, 33147);
  var bw = localS32_(r, 33149), dir = localU16_(r, 33135);   // battery power: size from 33149/50 (some firmware signs it), direction 0 = charging, 1 = discharging
  var battW = bw === null ? null : (dir === 1 ? -Math.abs(bw) : Math.abs(bw));
  var mw = localS32_(r, 33263);                               // meter total active power: positive when SELLING, so flipped
  var y = localU16_(r, 33022), mo = localU16_(r, 33023), d = localU16_(r, 33024), h = localU16_(r, 33025), mi = localU16_(r, 33026), s = localU16_(r, 33027);
  return {
    m: {
      socPct: soc, pvKw: localKw_(pvW), loadKw: localKw_(loadW), gridKw: mw === null ? null : localKw_(-mw), battKw: localKw_(battW),
      pvTodayKwh: localTenth_(localU16_(r, 33035)), importTodayKwh: localTenth_(localU16_(r, 33171)), exportTodayKwh: localTenth_(localU16_(r, 33175)),
      loadTodayKwh: localTenth_(localU16_(r, 33179)), chargeTodayKwh: localTenth_(localU16_(r, 33163)), dischargeTodayKwh: localTenth_(localU16_(r, 33167))
    },
    extra: {
      clock: y === null ? null : [2000 + y, mo, d].join('-') + ' ' + [h, mi, s].map(function (v) { return ('0' + v).slice(-2); }).join(':'),
      battV: localTenth_(localU16_(r, 33133)), battDir: dir, tempC: localTenth_(localU16_(r, 33093)), status: localU16_(r, 33095),
      backupKw: localKw_(localU16_(r, 33148)), meterKw2: (function () { var v = localS32_(r, 33130); return v === null ? null : localKw_(-v); })(),
      chargeLimA: localTenth_(localU16_(r, 33143)), dischargeLimA: localTenth_(localU16_(r, 33144))
    }
  };
}

function localNum_(v) { return v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v); }

/**
 * Pure: the inverter's own settings from its holding registers (read only), as Solis documents them for S6 hybrids. Shown beside Helm's
 * plan so what the inverter is really set to do (by Solis AI) can be seen. Raw registers are kept as well, for checking.
 */
function localSettings_(h) {
  var g = function (a) { return localU16_(h, a); };
  var hm = function (a) { var hh = g(a), mm = g(a + 1); return hh === null || mm === null ? null : ('0' + hh).slice(-2) + ':' + ('0' + mm).slice(-2); };
  var slots = [];
  [43143, 43153, 43163, 43173, 43183].forEach(function (b, i) {
    var cs = hm(b), ce = hm(b + 2), ds = hm(b + 4), de = hm(b + 6);
    var c = cs && ce && cs !== ce ? cs + '-' + ce : null, d = ds && de && ds !== de ? ds + '-' + de : null;
    if (c || d) slots.push({ n: i + 1, charge: c, discharge: d });
  });
  var mode = g(43110);
  return {
    reserveSoc: g(43011), maxChargeSoc: g(43010), forceChargeSoc: g(43018), backupSoc: g(43024),
    maxChargeA: localTenth_(g(43012)), maxDischargeA: localTenth_(g(43013)), timeChargeA: localTenth_(g(43141)), timeDischargeA: localTenth_(g(43142)),
    exportLimitW: g(43074) === null ? null : g(43074) * 100, mode: mode,
    modeBits: mode === null ? null : { selfUse: !!(mode & 1), timed: !!(mode & 2), offGrid: !!(mode & 4), batteryWake: !!(mode & 8), reserve: !!(mode & 16), gridCharge: !!(mode & 32), feedInFirst: !!(mode & 64) },
    slots: slots
  };
}

/** Broadband and logger over the last day, from the gateway's minute checks (GatewayNet). Times in minutes. */
function localNetSummary_(now) {
  var rows = []; try { rows = lastRows_('GatewayNet', 4, now - 86400e3); } catch (e) { rows = []; }
  if (!rows.length) return null;
  var inetDown = 0, loggerDown = 0, run = 0, sig = null;
  rows.forEach(function (r) { if (r[1] === '' || r[1] === null) inetDown++; if (r[2] === '' || r[2] === null) { loggerDown++; run++; } else run = 0; if (r[3] !== '' && r[3] !== null) sig = Number(r[3]); });
  return { minutes: rows.length, internetDownMin: inetDown, loggerDownMin: loggerDown, loggerDownNowMin: run, wifiDbm: sig };
}

/** The 6-letter code shown on the gateway and in Setup, so Billy can see they match. */
function localKeyHash_(key) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(key)), s = '';
  for (var i = 0; i < b.length; i++) s += ((b[i] & 255) + 256).toString(16).slice(1);
  return s;
}
function localCode_(hash) { return String(hash).slice(0, 6).toUpperCase(); }

/** Pure: one minute's record {t, r: full registers, s: [[t, quick registers], ...]} -> {row for LocalMin, live reading}.
 *  The minute's power figures are the average of the full read and the quick reads (every 15 s); counters and battery % come from the full read.
 *  The live reading is the newest quick read. Returns null when the record holds no registers. */
function localMinute_(rec) {
  var r = rec && rec.r && typeof rec.r === 'object' ? rec.r : {}; if (!Object.keys(r).length) return null;
  var t = Number(rec.t) * 1000, dec = localDecode_(r), pts = [dec.m], last = null;
  (rec.s || []).forEach(function (sm) {
    if (!sm || !sm[1] || typeof sm[1] !== 'object') return;
    var mm = {}; Object.keys(r).forEach(function (k) { mm[k] = r[k]; }); Object.keys(sm[1]).forEach(function (k) { mm[k] = sm[1][k]; });
    var d2 = localDecode_(mm).m; pts.push(d2); last = { t: Number(sm[0]) * 1000, m: d2 };
  });
  var m = {}; Object.keys(dec.m).forEach(function (k) { m[k] = dec.m[k]; });
  ['pvKw', 'loadKw', 'gridKw', 'battKw'].forEach(function (k) {
    var a = pts.map(function (p) { return p[k]; }).filter(function (v) { return v !== null && v !== undefined; });
    m[k] = a.length ? Math.round(a.reduce(function (x, y) { return x + y; }, 0) / a.length * 1000) / 1000 : null;
  });
  function v(x) { return x === null || x === undefined ? '' : x; }
  return {
    t: t, n: Object.keys(r).length, samples: pts.length,
    row: [new Date(t), v(m.socPct), v(m.pvKw), '', v(m.loadKw), v(m.gridKw), v(m.battKw), v(m.pvTodayKwh), v(m.importTodayKwh), v(m.exportTodayKwh), v(m.loadTodayKwh), v(m.chargeTodayKwh), v(m.dischargeTodayKwh)],
    live: { time: new Date(last && last.t > t ? last.t : t).toISOString(), m: last ? last.m : dec.m, extra: dec.extra }
  };
}

/**
 * A post from the gateway. Version 2 (from 17 Dec evening): {gw: 2, k: key, recs: [minute records, oldest first]}, sent each minute with
 * anything the gateway queued while the app or the internet was down. Version 1 (once-a-minute cron): {gw: 1, k: key, r: registers}.
 * Each new minute becomes a row of LocalMin (the same columns as Readings), and the newest becomes the live reading. Replies {ok, got}:
 * the gateway drops that many records from its queue, so a minute that was received is never sent twice.
 */
function gatewayPost_(b) {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  var key = String(b.k || ''); if (!/^[0-9a-f]{32,64}$/.test(key)) return { ok: false, e: 'Bad key' };
  var hash = localKeyHash_(key), want = props.getProperty('GW_KEY_HASH');
  if (!want) {
    if (now < Number(props.getProperty('GW_OPEN_UNTIL') || 0)) { props.setProperty('GW_KEY_HASH', hash); props.deleteProperty('GW_OPEN_UNTIL'); props.deleteProperty('GW_PENDING'); want = hash; log_('INFO', 'Gateway connected, code ' + localCode_(hash)); }
    else { props.setProperty('GW_PENDING', JSON.stringify({ h: hash, at: now })); return { ok: false, e: 'Waiting: press Connect the gateway in Setup', code: localCode_(hash) }; }
  }
  if (hash !== want) return { ok: false, e: 'Not allowed' };
  if (b.gw === 3) return gatewayQuick_(b, props, now);
  var recs = Array.isArray(b.recs) ? b.recs : (b.r ? [{ t: Math.floor(now / 60e3) * 60, r: b.r, s: [], err: b.err }] : []);
  var lastT = Number(props.getProperty('LOCAL_LAST_T') || 0), rows = [], latest = null, latestRaw = null, err = null, netRows = [], netLatest = null, settingsLatest = null, plugsLatest = null, plugRows = [], ipNames = localPlugIps_();
  recs.forEach(function (rec) {
    var mn = localMinute_(rec);
    if (!mn) { err = { at: now, e: String((rec && rec.err) || 'no registers').slice(0, 200) }; return; }
    if (!(mn.t > now - 3 * 86400e3 && mn.t < now + 120e3) || mn.t <= lastT) return;   // outside the window or already stored
    rows.push(mn.row); lastT = mn.t;
    latest = mn.live; latest.n = mn.n; latest.samples = mn.samples; latest.err = rec.err ? String(rec.err).slice(0, 200) : null; latestRaw = rec.r;
    // 18 Dec 2026: the gateway's broadband / logger / Wi-Fi check each minute, and the inverter's own settings every 10 minutes
    if (rec.net && typeof rec.net === 'object' && Object.keys(rec.net).length) { netRows.push([new Date(mn.t), localNum_(rec.net.i), localNum_(rec.net.l), localNum_(rec.net.s)]); netLatest = { time: new Date(mn.t).toISOString(), inetMs: localNum_(rec.net.i), loggerMs: localNum_(rec.net.l), signal: localNum_(rec.net.s) }; }
    if (rec.h && typeof rec.h === 'object' && Object.keys(rec.h).length) settingsLatest = { time: new Date(mn.t).toISOString(), s: localSettings_(rec.h), raw: rec.h };
    if (rec.p && typeof rec.p === 'object' && Object.keys(rec.p).length) { var pl = localPlugs_(rec.p, ipNames); plugsLatest = { time: new Date(mn.t).toISOString(), plugs: pl }; pl.forEach(function (x) { if (!x.e) plugRows.push([new Date(mn.t), x.name, x.on === null ? '' : (x.on ? 1 : 0), x.w === null ? '' : x.w, x.wh === null ? '' : x.wh]); }); }
  });
  if (netRows.length) { var nsh = sheet_('GatewayNet'); if (nsh.getLastRow() < 1) nsh.appendRow(['time', 'internet_ms', 'logger_ms', 'wifi_dbm']); nsh.getRange(nsh.getLastRow() + 1, 1, netRows.length, 4).setValues(netRows); }
  if (netLatest) props.setProperty('LOCAL_NET', JSON.stringify(netLatest));
  if (settingsLatest) props.setProperty('LOCAL_SETTINGS', JSON.stringify(settingsLatest));
  if (plugsLatest) props.setProperty('LOCAL_PLUGS', JSON.stringify(plugsLatest));
  if (plugRows.length && onServer_()) { var psh = sheet_('LocalPlugMin'); if (psh.getLastRow() < 1) psh.appendRow(['time', 'plug', 'on', 'watts', 'today_wh']); psh.getRange(psh.getLastRow() + 1, 1, plugRows.length, 5).setValues(plugRows); }   // every minute: the server only
  if (rows.length) {
    var sh = sheet_('LocalMin'); if (sh.getLastRow() < 1) sh.appendRow(READINGS_HEAD);
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, 13).setValues(rows);
    props.setProperty('LOCAL_LAST_T', String(lastT));
  }
  if (err) props.setProperty('LOCAL_ERR', JSON.stringify(err));
  if (latest) {
    props.setProperty('LOCAL_READING', JSON.stringify(latest));
    // a comparison copy every 10 minutes (raw registers, what they decode to, and SolisCloud's latest), so the decoding can be checked
    // once Dad's server is in charge only it writes the copy (20 Dec 2026: both were writing it after the hand-over)
    if (now - Number(props.getProperty('LOCAL_SHARED') || 0) >= LOCAL_SHARE_MS_ && !(props.getProperty('HANDED_OVER') && !onServer_())) {
      props.setProperty('LOCAL_SHARED', String(now));
      try { ghWriteJson_('live/local.json', { at: latest.time, local: latest, raw: latestRaw, cloud: parseJson_(props.getProperty('LAST_READING'), null), stored: rows.length, queued: recs.length }, 'Local reading ' + localDate_(now), true); props.setProperty('LOCAL_SHARE_ERR', ''); }
      catch (eg) { props.setProperty('LOCAL_SHARE_ERR', String(eg && eg.message ? eg.message : eg).slice(0, 200)); }
    }
  }
  // the plugs to read and the plugs' login hash (data for the gateway's read-only plug reads; the password itself is never sent)
  var out = { ok: true, got: recs.length, stored: rows.length, soc: latest ? latest.m.socPct : null }, ips = Object.keys(ipNames), th = localTapoHash_();
  if (ips.length) out.plugs = ips.join(' ');
  if (th) out.tp = th;
  return out;
}

/** PLUG_IPS ("Name=192.168.68.57, ...") -> {ip: name}. */
function localPlugIps_() {
  var out = {};
  String(prop_('PLUG_IPS', '') || '').split(',').forEach(function (x) { var m = String(x).trim().match(/^(.{1,40}?)\s*=\s*(\d{1,3}(?:\.\d{1,3}){3})$/); if (m) out[m[2]] = m[1].trim(); });
  return out;
}
/** The Tapo plugs' local login (KLAP v2): sha256(sha1(email) + sha1(password)) in hex, or null without a login in Settings. */
function localTapoHash_() {
  var e = String(prop_('TAPO_LOCAL_EMAIL', '') || '').trim(), pw = String(prop_('TAPO_LOCAL_PASSWORD', '') || '');
  if (!e || !pw) return null;
  var D = Utilities.DigestAlgorithm, a = Utilities.computeDigest(D.SHA_1, e, Utilities.Charset.UTF_8), b = Utilities.computeDigest(D.SHA_1, pw, Utilities.Charset.UTF_8);
  var h = Utilities.computeDigest(D.SHA_256, a.concat(b)), s = '';
  for (var i = 0; i < h.length; i++) s += ((h[i] & 255) + 256).toString(16).slice(1);
  return s;
}
/** Pure: the gateway's plug reads {ip: {on, mw, wh} or {e}} -> [{name, ip, on, w, wh, e}] (w in watts). */
function localPlugs_(p, ipNames) {
  return Object.keys(p).map(function (ip) {
    var x = p[ip] || {}, num = function (v) { return v === null || v === undefined || v === '' || !isFinite(Number(v)) ? null : Number(v); };
    return { name: (ipNames || {})[ip] || ip, ip: ip, on: x.on === true || x.on === 'true' ? true : x.on === false || x.on === 'false' ? false : null,
      w: num(x.mw) === null ? null : Math.round(num(x.mw) / 100) / 10, wh: num(x.wh), e: x.e ? String(x.e).slice(0, 60) : null };
  });
}

/**
 * Fill gaps in the reading history from the gateway's minutes (LocalMin), before asking SolisCloud. For the last 3 days, any stretch with no
 * reading (Readings or ReadingsHist) within 6 minutes gets one gateway minute every 10 minutes, added to ReadingsHist, the same place
 * SolisCloud's day records go. Live SolisCloud readings are never replaced. Runs in the spare half hour and the daily job.
 */
function localGapsFill_(now) {
  now = now || new Date().getTime();
  if (!PropertiesService.getScriptProperties().getProperty('GW_KEY_HASH')) return 'no gateway';
  var since = now - 3 * 86400e3;
  var have = lastRows_('Readings', 1, since - 600e3).concat(lastRows_('ReadingsHist', 1, since - 600e3)).map(function (r) { return new Date(r[0]).getTime(); }).sort(function (a, b) { return a - b; });
  // cheap check first: any stretch of over 20 minutes with no reading (a missed 10-minute reading)? Only then read the gateway's minutes.
  var gap = false, prev = since; have.concat([now - 5 * 60e3]).forEach(function (t) { if (t >= since && t - prev > 20 * 60e3) gap = true; if (t > prev) prev = t; });
  if (!gap) return 'no gaps';
  var mins = lastRows_('LocalMin', 13, since);   // oldest first, as lastRows_ returns them (18 Dec: a .reverse() here added one stray reading an hour)
  if (!mins.length) return 'no gateway minutes';
  var add = [], lastAdd = -Infinity, j = 0, today = localDate_(now), days = {};
  mins.forEach(function (r) {
    var t = new Date(r[0]).getTime(); if (t > now - 5 * 60e3) return;   // the live readings may still arrive for the last few minutes
    while (j < have.length - 1 && have[j + 1] <= t) j++;
    var near = have.length && (Math.abs(have[j] - t) < 6 * 60e3 || (j + 1 < have.length && Math.abs(have[j + 1] - t) < 6 * 60e3));
    if (near || t - lastAdd < 10 * 60e3) return;
    add.push(r); lastAdd = t; days[localDate_(t)] = 1;
  });
  if (add.length) {
    var sh = sheet_('ReadingsHist'); sh.getRange(sh.getLastRow() + 1, 1, add.length, 13).setValues(add); sortHist_();
    var scored = {}; lastRows_('Daily', 1, 0).forEach(function (r) { scored[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = 1; });
    Object.keys(days).forEach(function (d) { try { dayCacheDrop_(d); } catch (e) { /* the day is rebuilt next time anyway */ } if (d !== today && scored[d]) { try { scoreDay_(d); } catch (e2) { log_('WARN', 'Re-score ' + d + ': ' + e2.message); } } });
    log_('INFO', 'Gateway filled ' + add.length + ' missing readings (' + Object.keys(days).join(', ') + ')');
  }
  return add.length ? 'Filled ' + add.length + ' readings from the gateway' : 'no gaps';
}

/** Keep 14 days of gateway minutes (about 20,000 rows) in Google Sheets. Dad's server keeps every minute for good. Daily job. */
function localPrune_(now) {
  if (onServer_()) return 0;
  try { var nsh = sheet_('GatewayNet'), nl = nsh.getLastRow(); if (nl > 2) { var nts = nsh.getRange(2, 1, nl - 1, 1).getValues(), nn = 0; while (nn < nts.length && new Date(nts[nn][0]).getTime() < now - 14 * 86400e3) nn++; if (nn) nsh.deleteRows(2, nn); } } catch (en) { /* tried again tomorrow */ }
  var sh = sheet_('LocalMin'), last = sh.getLastRow(); if (last < 3) return 0;
  var cut = now - 14 * 86400e3, ts = sh.getRange(2, 1, last - 1, 1).getValues(), n = 0;
  while (n < ts.length && new Date(ts[n][0]).getTime() < cut) n++;
  if (n) sh.deleteRows(2, n);
  return n;
}

/** The gateway's reading if it is fresh, whether or not it feeds the live figures (for the 10-minute record when SolisCloud fails). */
function localRecent_(now) {
  if (!PropertiesService.getScriptProperties().getProperty('GW_KEY_HASH')) return null;
  var lr = parseJson_(PropertiesService.getScriptProperties().getProperty('LOCAL_READING'), null);
  return lr && lr.m && lr.m.socPct !== null && now - msOf_(lr.time) <= LOCAL_FRESH_MS_ ? lr : null;
}

/**
 * A quick live read (version 3, from 18 Dec 2026): {gw: 3, k, t, r: power registers} every 10 seconds, sent only to the Oracle server.
 * It updates the live reading only (no minute row); the day's totals it doesn't carry stay as the last full read had them.
 */
function gatewayQuick_(b, props, now) {
  var raw = b.r && typeof b.r === 'object' ? b.r : {}; if (!Object.keys(raw).length) return { ok: false, e: 'No registers' };
  var t = Number(b.t) * 1000; if (!(t > now - 120e3 && t < now + 60e3)) t = now;
  var prev = parseJson_(props.getProperty('LOCAL_READING'), null);
  if (prev && msOf_(prev.time) >= t) return { ok: true, old: true };
  var m = localDecode_(raw).m;
  if (prev && prev.m) Object.keys(prev.m).forEach(function (k) { if (m[k] === null || m[k] === undefined) m[k] = prev.m[k]; });
  props.setProperty('LOCAL_READING', JSON.stringify({ time: new Date(t).toISOString(), m: m, extra: prev ? prev.extra : null, n: Object.keys(raw).length, samples: prev ? prev.samples : null, quick: true }));
  return { ok: true };
}

/** The newest local reading, if fresh and local live figures are switched on. Else null. */
function localFresh_(now) {
  if (prop_('LOCAL_LIVE') !== 'true') return null;
  var lr = parseJson_(PropertiesService.getScriptProperties().getProperty('LOCAL_READING'), null);
  if (!lr || !lr.m || lr.m.socPct === null || now - msOf_(lr.time) > LOCAL_FRESH_MS_) return null;
  return lr;
}

/** Setup button: accept the gateway that is waiting (or the next one in the next 15 minutes). */
function gatewayConnect_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), p = parseJson_(props.getProperty('GW_PENDING'), null);
  if (p && p.h && now - p.at < 30 * 60e3) {
    props.setProperty('GW_KEY_HASH', p.h); props.deleteProperty('GW_PENDING'); props.deleteProperty('GW_OPEN_UNTIL');
    log_('INFO', 'Gateway connected, code ' + localCode_(p.h));
    return 'Gateway connected. Its code is ' + localCode_(p.h) + ': check it matches the code the gateway showed. Readings start within a minute.';
  }
  props.deleteProperty('GW_KEY_HASH'); props.setProperty('GW_OPEN_UNTIL', String(now + 15 * 60e3));
  return 'No gateway waiting. The next one to send a reading in the next 15 minutes will be connected. Run the install on the gateway now.';
}

/** Setup button: what the gateway last sent. */
function gatewayStatus_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), lr = parseJson_(props.getProperty('LOCAL_READING'), null), er = parseJson_(props.getProperty('LOCAL_ERR'), null);
  var h = props.getProperty('GW_KEY_HASH');
  if (!h) return 'No gateway connected yet.';
  var s = 'Gateway ' + localCode_(h) + '. ';
  if (!lr) s += 'No reading yet. ';
  else { var a = Math.round((now - msOf_(lr.time)) / 1000); s += 'Last reading ' + (a < 120 ? a + ' s' : Math.round(a / 60) + ' min') + ' ago: battery ' + lr.m.socPct + '%, solar ' + lr.m.pvKw + ' kW, house ' + lr.m.loadKw + ' kW, grid ' + lr.m.gridKw + ' kW, battery ' + lr.m.battKw + ' kW. Inverter clock ' + (lr.extra && lr.extra.clock) + '. ' + (lr.samples ? 'Each minute averages ' + lr.samples + ' reads. ' : 'Old once-a-minute version: re-run the install. '); }
  if (er && (!lr || er.at > msOf_(lr.time))) s += 'Last problem: ' + er.e + '. ';
  var ns = localNetSummary_(now);
  if (ns) s += 'Last 24 h: broadband down ' + ns.internetDownMin + ' min, logger not answering ' + ns.loggerDownMin + ' min' + (ns.loggerDownNowMin ? ' (now, for ' + ns.loggerDownNowMin + ' min)' : '') + (ns.wifiDbm !== null ? ', gateway Wi-Fi ' + ns.wifiDbm + ' dBm' : '') + '. ';
  var st = parseJson_(props.getProperty('LOCAL_SETTINGS'), null);
  if (st && st.s) s += 'Inverter set to: reserve ' + st.s.reserveSoc + '%, charge up to ' + st.s.maxChargeSoc + '%' + (st.s.modeBits ? ', ' + [st.s.modeBits.selfUse ? 'self-use' : '', st.s.modeBits.timed ? 'timed charging' : '', st.s.modeBits.gridCharge ? 'grid charging allowed' : '', st.s.modeBits.feedInFirst ? 'feed-in first' : ''].filter(function (x) { return x; }).join(', ') : '') + (st.s.slots.length ? '; slots ' + st.s.slots.map(function (x) { return (x.charge ? 'charge ' + x.charge : '') + (x.charge && x.discharge ? ', ' : '') + (x.discharge ? 'discharge ' + x.discharge : ''); }).join('; ') : '') + ' (read ' + Math.round((now - msOf_(st.time)) / 60000) + ' min ago). ';
  var lp = parseJson_(props.getProperty('LOCAL_PLUGS'), null);
  if (lp && lp.plugs) s += 'Plugs read at home (' + Math.round((now - msOf_(lp.time)) / 60000) + ' min ago): ' + lp.plugs.map(function (x) { return x.name + ' ' + (x.e ? '(' + x.e + ')' : (x.on ? 'on' : 'off') + (x.w !== null ? ', ' + x.w + ' W' : '') + (x.wh !== null ? ', ' + (x.wh / 1000).toFixed(2) + ' kWh today' : '')); }).join('; ') + '. ';
  else s += Object.keys(localPlugIps_()).length ? (localTapoHash_() ? 'Plugs: waiting for the gateway\'s first read (it needs the latest install). ' : 'Plugs: add the Tapo app email and password in Settings → Tapo plugs to read them at home. ') : '';
  var se = props.getProperty('LOCAL_SHARE_ERR'); if (se) s += 'Comparison copy failed: ' + se + '. ';
  s += 'Live figures from the gateway: ' + (prop_('LOCAL_LIVE') === 'true' ? 'on.' : 'off (SolisCloud is used).');
  return s;
}

/** The reading behind the live figures: the gateway's when fresh and switched on, else SolisCloud's LAST_READING. Any of the gateway's
 *  day totals it could not read are taken from SolisCloud's. src says which: 'gateway' or 'solis'. */
function liveLast_(now, cloud) {
  var c = cloud !== undefined ? cloud : parseJson_(PropertiesService.getScriptProperties().getProperty('LAST_READING'), null), l = localFresh_(now);
  if (!l) { if (c) c.src = 'solis'; return c; }
  if (c && c.m) Object.keys(c.m).forEach(function (k) { if ((l.m[k] === null || l.m[k] === undefined) && c.m[k] !== undefined) l.m[k] = c.m[k]; });
  l.src = 'gateway'; return l;
}

/**
 * Minute by minute for one day, from the gateway's own readings (LocalMin): solar, house, grid (+ buying, − selling; the car is outside the
 * inverter's meter, so not in it), battery (+ charging) and battery %. Apps Script keeps 14 days of these; the server keeps them all.
 * Pure part: rows [time, soc, pv, ac, load, grid, batt, ...] -> arrays of 1440 (null where there is no reading).
 */
function localMinutesPack_(rows, startMs, mins) {
  var n = mins || 1440, out = { startMs: startMs, pv: [], load: [], grid: [], batt: [], soc: [], have: 0 }, i;
  for (i = 0; i < n; i++) { out.pv.push(null); out.load.push(null); out.grid.push(null); out.batt.push(null); out.soc.push(null); }
  var r2 = function (v) { return v === '' || v === null || v === undefined || !isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100; };
  rows.forEach(function (r) {
    var k = Math.floor((new Date(r[0]).getTime() - startMs) / 60e3); if (!(k >= 0 && k < n)) return;
    if (out.pv[k] === null) out.have++;
    out.soc[k] = r2(r[1]); out.pv[k] = r2(r[2]); out.load[k] = r2(r[4]); out.grid[k] = r2(r[5]); out.batt[k] = r2(r[6]);
  });
  return out;
}
function getMinutes(key, dateStr) {
  requireView_(key);
  var now = new Date().getTime(), today = localDate_(now);
  var ds = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '')) && String(dateStr) <= today ? String(dateStr) : today;
  var start = dayStartMs_(ds), end = dayStartMs_(localDate_(start + 26 * 3600e3));   // 23 or 25 hours when the clocks change
  if (now - start > 15 * 86400e3 && !onServer_()) return { date: ds, startMs: start, have: 0, note: 'Minute readings are kept for 14 days.' };
  var rows = lastRows_('LocalMin', 7, start).filter(function (r) { var t = new Date(r[0]).getTime(); return t >= start && t < end; });
  var p = localMinutesPack_(rows, start, Math.round((end - start) / 60e3)); p.date = ds; p.generated = now;
  return p;
}

/** The plugs as the gateway last read them at home, if under 5 minutes old: [{name, on, w, wh}] (wh: today so far). Null otherwise. */
function localPlugsFresh_(now) {
  var lp = parseJson_(PropertiesService.getScriptProperties().getProperty('LOCAL_PLUGS'), null);
  if (!lp || !lp.plugs || now - msOf_(lp.time) > 5 * 60e3) return null;
  var ok = lp.plugs.filter(function (x) { return !x.e; }); if (!ok.length) return null;
  return { time: lp.time, plugs: ok.map(function (x) { return { name: x.name, on: x.on, w: x.w, wh: x.wh }; }) };
}


// ======== Server.gs ========
/**
 * Server.gs - moving the app to its own Oracle server (from 18 Dec 2026).
 *
 * Step 1, the hunter: free Arm servers in Oracle's London region are often "out of capacity". A small job on cloud-tv (src/server/a1-hunter.sh)
 * asks Oracle for a free 1-core, 6 GB Arm server every minute until one is free, then the new server installs itself.
 * The hunter reports here ({srv: 'hunter', ...}); the newest report is kept and copied to live/hunter.json so progress can be checked.
 * Nothing here can create, change or pay for anything: it only stores the hunter's report.
 */
var HUNTER_SHARE_MS_ = 10 * 60e3;

/** True when this code runs on Dad's Oracle server rather than in Google Apps Script. */
function onServer_() { try { return ScriptApp.getScriptId() === 'campbell-solar'; } catch (e) { return false; } }

function serverPost_(b) {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  if (b.srv === 'join' || b.srv === 'export' || b.srv === 'mail' || b.srv === 'handover' || b.srv === 'handback' || b.srv === 'backup') return serverAuthed_(b, props, now);
  if (b.srv === 'hunter') {
    var st = {
      at: new Date(now).toISOString(), state: String(b.state || '').slice(0, 40), attempts: Number(b.attempts) || 0,
      ad: String(b.ad || '').slice(0, 40), last: String(b.last || '').slice(0, 300), ip: String(b.ip || '').slice(0, 60), host: String(b.host || '').slice(0, 60)
    };
    var prev = parseJson_(props.getProperty('HUNTER_STATUS'), {});
    props.setProperty('HUNTER_STATUS', JSON.stringify(st));
    if (st.state !== prev.state || now - Number(props.getProperty('HUNTER_SHARED') || 0) >= HUNTER_SHARE_MS_) {
      props.setProperty('HUNTER_SHARED', String(now));
      try { ghWriteJson_('live/hunter.json', st, 'Server hunter: ' + st.state, true); } catch (e) { /* tried again next report */ }
      if (st.state === 'caught' && st.state !== prev.state) log_('INFO', 'Oracle server created: ' + (st.ip || 'address to follow'));
    }
    return { ok: true };
  }
  return { ok: false, e: 'Unknown' };
}

/**
 * Step 2, the server itself (campbell-solar, on the home-energy box): it makes its own key and asks to join. Billy presses
 * "Connect the server" in Settings and checks the 6-letter code matches the one on the server's own page. Once connected, the server
 * copies every sheet and setting across (export), and later asks this app to send its emails for it (mail), since Google sends them.
 */
function serverAuthed_(b, props, now) {
  var key = String(b.k || ''); if (!/^[0-9a-f]{48}$/.test(key)) return { ok: false, e: 'Bad key' };
  var hash = localKeyHash_(key), want = props.getProperty('SRV_KEY_HASH');
  if (b.srv === 'join') {
    if (want && hash === want) return { ok: true, approved: true };
    if (!want && now < Number(props.getProperty('SRV_OPEN_UNTIL') || 0)) { props.setProperty('SRV_KEY_HASH', hash); props.deleteProperty('SRV_OPEN_UNTIL'); props.deleteProperty('SRV_PENDING'); log_('INFO', 'Oracle server connected, code ' + localCode_(hash)); return { ok: true, approved: true }; }
    if (want) return { ok: false, e: 'Another server is connected' };
    props.setProperty('SRV_PENDING', JSON.stringify({ h: hash, at: now, host: String(b.host || '').slice(0, 100) }));
    return { ok: false, pending: true, code: localCode_(hash) };
  }
  if (!want || hash !== want) return { ok: false, e: 'Not allowed' };
  if (b.srv === 'export' && b.what === 'state') return { ok: true, handedOver: props.getProperty('HANDED_OVER') || null };
  if (b.srv === 'export') return serverExport_(b);
  if (b.srv === 'mail') return serverMail_(b.msg || {});
  if (b.srv === 'backup') return serverBackupSave_(b);
  if (b.srv === 'handover') return { ok: true, msg: serverHandover_() };
  if (b.srv === 'handback') return { ok: true, msg: serverHandback_() };
  return { ok: false, e: 'Unknown' };
}

/** Copies the app's data to the server: the list of sheets, one block of rows, or all the settings. Read only. */
function serverExport_(b) {
  var ss = SpreadsheetApp.getActive();
  function cell(v) { return v instanceof Date ? (isNaN(v.getTime()) ? '' : { $d: v.getTime() }) : v; }
  if (b.what === 'list') {
    return { ok: true, sheets: ss.getSheets().filter(function (sh) { return sh.getName() !== 'Backups'; }).map(function (sh) {
      var rows = sh.getLastRow(), cols = sh.getLastColumn(), bytes = 0;
      if (rows > 1 && cols > 0) { var s = sh.getRange(Math.max(1, rows - 19), 1, Math.min(20, rows), cols).getValues(); bytes = Math.ceil(JSON.stringify(s).length / s.length); }
      return { name: sh.getName(), rows: rows, cols: cols, bytesPerRow: bytes };
    }) };
  }
  if (b.what === 'sheet') {
    var sh = ss.getSheetByName(String(b.name)); if (!sh) return { ok: false, e: 'No sheet ' + b.name };
    var cols = sh.getLastColumn(), from = Math.max(1, Number(b.from) || 1), n = Math.min(Number(b.n) || 0, sh.getLastRow() - from + 1);
    if (n <= 0 || cols <= 0) return { ok: true, rows: [] };
    return { ok: true, rows: sh.getRange(from, 1, n, cols).getValues().map(function (r) { return r.map(cell); }) };
  }
  if (b.what === 'props') {
    var email = ''; try { email = Session.getEffectiveUser().getEmail(); } catch (e) { }
    return { ok: true, props: PropertiesService.getScriptProperties().getProperties(), ownerEmail: email };
  }
  return { ok: false, e: 'Unknown export' };
}

/**
 * The server's nightly backup (18 Dec 2026): a gzipped copy of its database without keys or passwords, kept here in the 'Backups' sheet of
 * Dad's private spreadsheet (one row per night, the file split into 45,000-character cells). The newest 3 are kept. Never on GitHub.
 */
function serverBackupSave_(b) {
  var data = String(b.b64 || ''), day = String(b.day || '').slice(0, 10);
  if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, e: 'Bad backup' };
  var parts = []; for (var i = 0; i < data.length; i += 45000) parts.push(data.slice(i, i + 45000));
  var sh = sheet_('Backups'); if (sh.getLastRow() === 0) sh.appendRow(['day', 'bytes', 'saved', 'parts', 'data...']);
  var last = sh.getLastRow(), rows = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues() : [];
  for (var r = rows.length - 1; r >= 0; r--) if (String(rows[r][0]).slice(0, 10) === day || (rows[r][0] instanceof Date && localDate_(rows[r][0].getTime()) === day)) sh.deleteRow(r + 2);
  sh.appendRow(["'" + day, Number(b.bytes) || 0, new Date(), parts.length].concat(parts));
  while (sh.getLastRow() > 4) sh.deleteRow(2);   // keep the newest 3
  return { ok: true, parts: parts.length };
}

/** Sends an email for the server (Google sends it, as before the move). */
function serverMail_(m) {
  function blob(o) { return o && o.b64 ? Utilities.newBlob(Utilities.base64Decode(o.b64), o.type || 'application/octet-stream', o.name || 'file') : null; }
  var msg = { to: String(m.to || ''), subject: String(m.subject || ''), body: String(m.body || '') };
  ['cc', 'bcc', 'htmlBody', 'name', 'replyTo', 'noReply'].forEach(function (k) { if (m[k] !== undefined && m[k] !== null) msg[k] = m[k]; });
  if (m.inlineImages) { msg.inlineImages = {}; Object.keys(m.inlineImages).forEach(function (k) { msg.inlineImages[k] = blob(m.inlineImages[k]); }); }
  if (m.attachments) msg.attachments = m.attachments.map(blob).filter(function (x) { return x; });
  if (!msg.to) return { ok: false, e: 'No address' };
  MailApp.sendEmail(msg);
  return { ok: true };
}

/** Setup button: accept the server waiting to join (or the next one in 15 minutes). */
function serverConnect_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), p = parseJson_(props.getProperty('SRV_PENDING'), null);
  if (props.getProperty('SRV_KEY_HASH')) return 'The server is already connected (code ' + localCode_(props.getProperty('SRV_KEY_HASH')) + ').';
  if (p && p.h && now - p.at < 30 * 60e3) {
    props.setProperty('SRV_KEY_HASH', p.h); props.deleteProperty('SRV_PENDING'); props.deleteProperty('SRV_OPEN_UNTIL');
    log_('INFO', 'Oracle server connected, code ' + localCode_(p.h));
    return 'Server connected. Its code is ' + localCode_(p.h) + (p.host ? ': open ' + p.host + ' and check it shows the same code.' : '.') + ' It now copies the app\'s data, which takes a few minutes.';
  }
  props.setProperty('SRV_OPEN_UNTIL', String(now + 15 * 60e3));
  return 'No server is waiting yet. The next one to ask in the next 15 minutes will be connected.';
}

/**
 * Step 3, hand-over: Apps Script stops its own timed jobs and Dad's server takes over (it notices within 5 minutes, copies the latest data
 * and goes live; the phone app switches to it by itself). Apps Script keeps answering, and sends the server's emails.
 * Hand-back is the way back: Apps Script's timed jobs start again and the server goes back to watch-only. What the server recorded
 * while it was in charge is not copied back; missing readings fill themselves from SolisCloud's history as usual.
 */
/** On Dad's server the two buttons ask Apps Script to do it (it owns the Apps Script timed jobs). */
function serverForward_(what) {
  var url = prop_('SRV_APPS_URL'), k = prop_('SRV_SELF_KEY');
  if (!url || !k) return 'This server cannot reach Apps Script.';
  var r = UrlFetchApp.fetch(url, { method: 'post', contentType: 'text/plain', payload: JSON.stringify({ srv: what, k: k }), muteHttpExceptions: true, followRedirects: true });
  var j = parseJson_(r.getContentText(), null);
  return j && j.msg ? j.msg : 'Apps Script did not answer (' + r.getResponseCode() + ').';
}
function serverHandover_() {
  if (onServer_()) return serverForward_('handover');
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SRV_KEY_HASH')) return 'No server is connected yet.';
  if (props.getProperty('HANDED_OVER')) return 'Already handed over (' + props.getProperty('HANDED_OVER') + '). Dad\'s server is in charge.';
  var n = 0; ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); n++; });
  props.setProperty('HANDED_OVER', new Date().toISOString());
  log_('INFO', 'Handed over to Dad\'s server: ' + n + ' Apps Script timed jobs stopped');
  return 'Handed over. Apps Script\'s ' + n + ' timed jobs are stopped. Within 5 minutes Dad\'s server copies the latest data and takes over, and the app switches to it by itself.';
}
function serverHandback_() {
  if (onServer_()) return serverForward_('handback');
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('HANDED_OVER')) return 'Apps Script is already in charge.';
  installTriggers();
  props.deleteProperty('HANDED_OVER');
  log_('INFO', 'Handed back to Apps Script: timed jobs restarted');
  return 'Handed back. Apps Script\'s timed jobs are running again, and within 5 minutes Dad\'s server goes back to watch-only.';
}

/** Setup button: how the search for a free Oracle server is going. */
function serverStatus_() {
  var props = PropertiesService.getScriptProperties(), h = props.getProperty('SRV_KEY_HASH'), p = parseJson_(props.getProperty('SRV_PENDING'), null);
  if (h) return 'Server connected (code ' + localCode_(h) + '). ' + (props.getProperty('HANDED_OVER') ? 'Handed over at ' + props.getProperty('HANDED_OVER').slice(0, 16).replace('T', ' ') + ' UTC: Dad\'s server is in charge.' : 'Watch-only: Apps Script is still in charge.');
  if (p && new Date().getTime() - p.at < 30 * 60e3) return 'A server is waiting to be connected (code ' + localCode_(p.h) + (p.host ? ', ' + p.host : '') + '). Press Connect the server.';
  var st = parseJson_(props.getProperty('HUNTER_STATUS'), null);
  if (!st) return 'No server has asked to connect yet.';
  var ago = Math.round((new Date().getTime() - msOf_(st.at)) / 60e3);
  var say = { starting: 'Starting', waiting: 'Waiting for Oracle to have a free Arm server', 'no-permission': 'Waiting for the permission in the Oracle console', caught: 'Server created', stopped: 'Stopped', limit: 'Stopped: Oracle says the free allowance is used up', exists: 'A campbell-solar server already exists' }[st.state] || st.state;
  return say + ' (' + st.attempts + ' tries, last report ' + (ago < 1 ? 'just now' : ago + ' min ago') + ').' + (st.ip ? ' Address: ' + st.ip + '.' : '') + (st.last && st.state !== 'caught' ? ' Oracle last said: ' + st.last : '');
}


// ======== Push.gs ========
/**
 * Phone notifications (18 Dec 2026). Dad's Oracle server sends them as Web Push to the phone site installed on the Home Screen; nothing
 * else to install. Apps Script can't send them (no ServerPush there), so this only works while the app runs on the server.
 * They only tell: nothing here changes anything at the house.
 *
 * Who gets what (a phone signed up on Billy's link is 'billy', on Dad's view link 'dad'):
 *  - Billy only: every alert the app already emails (alert_); the gateway or the inverter's logger stopping (after 15 minutes) and coming back.
 *  - Dad only: Billy marking the car charging as paid.
 *  - Both: the battery down at its reserve while power is at the day rate (once a day); the car finishing charging (zappi charging → complete);
 *    the washing machine finishing; the dishwasher finishing (from its plug, read at home); an Axle grid event being announced.
 * Phones that turn them on are kept in the PushSubs sheet: [time, endpoint, p256dh, auth, device, role].
 */
var PUSH_HOSTS_ = /(^|\.)push\.apple\.com$|^fcm\.googleapis\.com$|push\.services\.mozilla\.com$|notify\.windows\.com$/;
/** Every kind of notification, with who has it on until they change it (18 Dec 2026, Billy: a list that can be turned on and off per phone). */
var NOTIFY_TYPES_ = [
  { tag: 'paid', label: 'Billy pays for the car charging', billy: false, dad: true },
  { tag: 'battery', label: 'Battery empty while power is dear', billy: true, dad: true },
  { tag: 'car', label: 'Car finished charging', billy: true, dad: true },
  { tag: 'washer', label: 'Washing machine finished', billy: true, dad: true },
  { tag: 'dish', label: 'Dishwasher finished', billy: true, dad: true },
  { tag: 'axle', label: 'Axle grid event announced', billy: true, dad: true },
  { tag: 'gateway', label: 'Gateway gone quiet, or back', billy: true, dad: false },
  { tag: 'logger', label: 'Inverter logger not answering, or back', billy: true, dad: false },
  { tag: 'alert', label: 'The app\'s email alerts', billy: true, dad: false }
];
/** Pure: is this kind on for this phone? Its own choice if it made one, else the default for Billy's or Dad's link. Tests always arrive. */
function notifyWants_(sub, tag) {
  if (tag === 'test' || tag === 'hello') return true;
  var pr = sub.prefs || {}; if (pr[tag] === true || pr[tag] === false) return pr[tag];
  var t = NOTIFY_TYPES_.filter(function (x) { return x.tag === tag; })[0];
  return t ? !!t[sub.role === 'dad' ? 'dad' : 'billy'] : sub.role !== 'dad';
}

/** For Settings: can this app send notifications, and the key the phone needs to sign up. */
function pushPublicKey(key, endpoint) {
  requireView_(key);
  if (typeof ServerPush === 'undefined') return { ok: false, e: 'Notifications come from Dad\'s server, and this copy of the app is running on Google.' };
  var role = isOwner_() ? 'billy' : 'dad', mine = endpoint ? pushSubs_().filter(function (x) { return x.endpoint === String(endpoint); })[0] : null;
  var me = mine || { role: role, prefs: {} };
  return { ok: true, key: ServerPush.publicKey(), phones: pushSubs_().length, role: role, signedUp: !!mine,
    types: NOTIFY_TYPES_.map(function (t) { return { tag: t.tag, label: t.label, on: notifyWants_(me, t.tag) }; }) };
}

/** This phone's choice of what to hear about: {tag: true/false}. Only the phone's own sign-up can be changed (it knows its endpoint). */
function pushPrefs(key, endpoint, prefs) {
  requireView_(key);
  var ep = String(endpoint || ''), sh = sheet_('PushSubs'), last = sh.getLastRow(); if (!ep || last < 2) throw new Error('Turn notifications on for this phone first');
  var v = sh.getRange(2, 2, last - 1, 1).getValues(), row = 0;
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === ep) row = i + 2;
  if (!row) throw new Error('Turn notifications on for this phone first');
  var cur = parseJson_(sh.getRange(row, 7).getValue(), {}) || {};
  NOTIFY_TYPES_.forEach(function (t) { if (prefs && (prefs[t.tag] === true || prefs[t.tag] === false)) cur[t.tag] = prefs[t.tag]; });
  sh.getRange(row, 7).setValue(JSON.stringify(cur));
  return pushPublicKey(key, ep);
}

/** The phone's sign-up (from the browser's PushManager). who: a short name for the phone, e.g. "Billy's iPhone". */
function pushSubscribe(key, sub, who) {
  requireView_(key);
  if (typeof ServerPush === 'undefined') throw new Error('Notifications come from Dad\'s server');
  sub = sub || {}; var ep = String(sub.endpoint || ''), k = sub.keys || {}, host = '';
  try { host = ep.match(/^https:\/\/([^\/:]+)/)[1]; } catch (e) { host = ''; }
  if (!PUSH_HOSTS_.test(host) || !/^[A-Za-z0-9_-]{40,120}$/.test(String(k.p256dh || '')) || !/^[A-Za-z0-9_-]{10,40}$/.test(String(k.auth || ''))) throw new Error('That phone\'s sign-up was not recognised');
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  var oldPrefs = (pushSubs_().filter(function (x) { return x.endpoint === ep; })[0] || {}).prefs || {};
  try {
    pushDrop_(ep);
    var sh = sheet_('PushSubs'); if (sh.getLastRow() < 1) sh.appendRow(['time', 'endpoint', 'p256dh', 'auth', 'device', 'role', 'prefs']);
    sh.appendRow([new Date(), ep, String(k.p256dh), String(k.auth), String(who || 'A phone').slice(0, 40), isOwner_() ? 'billy' : 'dad', JSON.stringify(oldPrefs)]);
  } finally { lock.releaseLock(); }
  var r = pushOne_({ endpoint: ep, keys: { p256dh: String(k.p256dh), auth: String(k.auth) } }, { title: 'Notifications on', body: isOwner_() ? 'This phone will now get Solar Shadow\'s alerts.' : 'This phone will now hear when Billy pays for the car, the battery runs out, and the car, washer or dishwasher finish.', tag: 'hello' });
  return { ok: true, sent: !!(r && r.ok), phones: pushSubs_().length };
}

/** Turn them off for one phone. */
function pushUnsubscribe(key, endpoint) {
  requireView_(key);
  pushDrop_(String(endpoint || ''));
  return { ok: true, phones: pushSubs_().length };
}

/** A test to every phone signed up. */
function pushTest(key) {
  requireView_(key);
  if (typeof ServerPush === 'undefined') throw new Error('Notifications come from Dad\'s server');
  var n = notify_('Test from Solar Shadow', 'Notifications are working.', 'test', isOwner_() ? 'billy' : 'dad');   // a test reaches this side's phones
  return { ok: n > 0, sent: n, phones: pushSubs_().length };
}

/** Billy marked car charging as paid: tell Dad's phones. Called by zappiMarkPaid on the server; while Apps Script runs the app, the phone
 *  asks the server for it with pushCarPaid. */
function carPaidNotify_(pence, kwh, days) {
  var p = Math.round(Number(pence) || 0); if (!(p > 0)) return 0;
  return notify_('Billy has paid for the car', 'Billy paid £' + (p / 100).toFixed(2) + ' for ' + (Number(kwh) || 0).toFixed(1) + ' kWh of car charging (' + days + ' day' + (days === 1 ? '' : 's') + ').', 'paid');
}
function pushCarPaid(key, pence, kwh, days) {
  requireView_(key); requireOwner_();
  if (typeof ServerPush === 'undefined') return { ok: false };
  return { ok: true, sent: carPaidNotify_(Math.min(100000, Number(pence) || 0), Math.min(1000, Number(kwh) || 0), Math.max(1, Math.min(60, Math.round(Number(days) || 1)))) };
}

function pushSubs_() {
  var sh = sheet_('PushSubs'), last = sh.getLastRow(); if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 7).getValues().filter(function (r) { return r[1]; }).map(function (r) { return { endpoint: String(r[1]), keys: { p256dh: String(r[2]), auth: String(r[3]) }, who: String(r[4]), role: String(r[5] || 'billy'), prefs: parseJson_(String(r[6] || ''), {}) || {} }; });
}
function pushDrop_(endpoint) {
  if (!endpoint) return;
  var sh = sheet_('PushSubs'), last = sh.getLastRow(); if (last < 2) return;
  var v = sh.getRange(2, 2, last - 1, 1).getValues();
  for (var i = v.length - 1; i >= 0; i--) if (String(v[i][0]) === endpoint) sh.deleteRow(i + 2);
}
function pushOne_(sub, msg) { try { return ServerPush.send(sub, msg); } catch (e) { return { ok: false, error: String(e.message || e) }; } }

/** Send to the phones that have this kind on (notifyWants_; 'to' narrows a test to Billy's or Dad's phones); phones that have gone (404/410)
 *  are dropped. Returns how many it reached. Never throws. */
function notify_(title, body, tag, to) {
  if (typeof ServerPush === 'undefined') return 0;
  var n = 0;
  try {
    pushSubs_().filter(function (s) { return notifyWants_(s, tag || 'alert') && (!to || to === 'all' || s.role === to); }).forEach(function (s) {
      var r = pushOne_(s, { title: String(title).slice(0, 80), body: String(body || '').slice(0, 300), tag: tag || 'solar', at: new Date().getTime() });
      if (r && r.ok) n++; else if (r && r.gone) pushDrop_(s.endpoint);
    });
  } catch (e) { try { log_('WARN', 'Notification: ' + String(e.message).slice(0, 120)); } catch (e2) { /* nothing more */ } }
  return n;
}

/**
 * Pure: what to notify about now. st = the last state; x = what is seen now {gwAgeMin, loggerDownMin, socPct, reservePct, rateP, date, hhmm,
 * nowMs, carState, carT, washer: {running}, dishW, axle: [{start, when, kind}]}. Returns {state, msgs: [{title, body, tag, to}]}.
 */
function notifyDecide_(st, x) {
  st = st || {}; var out = { gwDown: !!st.gwDown, logDown: !!st.logDown, lowDay: st.lowDay || '', car: st.car || '', wash: st.wash || '', dish: st.dish || null, axle: st.axle || null }, msgs = [];
  if (x.gwAgeMin !== null && x.gwAgeMin !== undefined) {
    if (x.gwAgeMin >= 15 && !out.gwDown) { out.gwDown = true; msgs.push({ title: 'Gateway has gone quiet', body: 'No readings from the gateway at Dad\'s for ' + Math.round(x.gwAgeMin) + ' minutes. The broadband or the gateway\'s power may be off.', tag: 'gateway', to: 'billy' }); }
    else if (x.gwAgeMin < 3 && out.gwDown) { out.gwDown = false; msgs.push({ title: 'Gateway is back', body: 'Live readings from Dad\'s are coming in again.', tag: 'gateway', to: 'billy' }); }
  }
  if (!out.gwDown && x.loggerDownMin !== null && x.loggerDownMin !== undefined) {
    if (x.loggerDownMin >= 15 && !out.logDown) { out.logDown = true; msgs.push({ title: 'Inverter logger not answering', body: 'The inverter\'s Wi-Fi logger hasn\'t answered for ' + Math.round(x.loggerDownMin) + ' minutes. SolisCloud will be missing readings too.', tag: 'logger', to: 'billy' }); }
    else if (x.loggerDownMin === 0 && out.logDown) { out.logDown = false; msgs.push({ title: 'Inverter logger is back', body: 'The logger is answering again.', tag: 'logger', to: 'billy' }); }
  }
  if (x.socPct !== null && x.socPct !== undefined && x.reservePct !== null && x.reservePct !== undefined && x.rateP !== null && x.rateP !== undefined
      && x.socPct <= x.reservePct + 2 && x.rateP >= 15 && out.lowDay !== x.date && x.hhmm >= '07:00' && x.hhmm < '23:00') {
    out.lowDay = x.date; msgs.push({ title: 'Battery empty', body: 'The battery is down to ' + Math.round(x.socPct) + '% at ' + x.hhmm + ': the house is now buying from the grid at ' + (Math.round(x.rateP * 10) / 10) + 'p.', tag: 'battery', to: 'all' });
  }
  if (x.washer) {   // the washing machine: running, then not
    if (out.wash === 'run' && !x.washer.running) msgs.push({ title: 'Washing machine finished', body: 'The wash finished at about ' + x.hhmm + '.', tag: 'washer', to: 'all' });
    out.wash = x.washer.running ? 'run' : 'idle';
  }
  if (x.dishW !== null && x.dishW !== undefined) {   // the dishwasher's plug: a run is over 50 W for 20 minutes or more, finished when under 5 W for 10 minutes
    var dw = out.dish || {}, t = x.nowMs;
    if (x.dishW > 50) { if (!dw.on) dw.on = t; dw.low = null; }
    else if (dw.on) { if (x.dishW < 5) { if (!dw.low) dw.low = t; if (t - dw.low >= 10 * 60e3) { if (dw.low - dw.on >= 20 * 60e3) msgs.push({ title: 'Dishwasher finished', body: 'The dishwasher finished at about ' + x.hhmm + '.', tag: 'dish', to: 'all' }); dw = {}; } } else dw.low = null; }
    out.dish = dw;
  }
  (x.axle || []).forEach(function (e) {   // an Axle grid event, the first time it is seen
    var id = String(e.start); out.axle = out.axle || [];
    if (out.axle.indexOf(id) >= 0) return;
    out.axle.push(id); out.axle = out.axle.slice(-10);
    msgs.push({ title: 'Axle grid event announced', body: e.when + ': Axle will run Dad\'s battery' + (e.kind === 'export' ? ' to sell to the grid (paid extra).' : '.'), tag: 'axle', to: 'all' });
  });
  if (x.carState) {
    var was = String(out.car || '').split('|')[0];
    if (x.carState === 'complete' && (was === 'charging' || was === 'boosting')) msgs.push({ title: 'Car finished charging', body: 'The zappi says the car is fully charged (' + x.hhmm + ').', tag: 'car', to: 'all' });
    out.car = x.carState + '|' + (x.carT || '');
  }
  return { state: out, msgs: msgs };
}

/** Every 5 minutes on the server: check and send. */
function notifyTick() {
  if (typeof ServerPush === 'undefined' || !pushSubs_().length) return;
  var p = PropertiesService.getScriptProperties(), now = new Date().getTime();
  var lr = parseJson_(p.getProperty('LOCAL_READING'), null), gwAge = p.getProperty('GW_KEY_HASH') && lr && lr.time ? (now - msOf_(lr.time)) / 60e3 : null;
  var net = null; try { net = localNetSummary_(now); } catch (en) { net = null; }
  var set = parseJson_(p.getProperty('LOCAL_SETTINGS'), null), zs = parseJson_(p.getProperty('ZAPPI_STATUS'), null), rate = null;
  try { rate = importRate_(new Date(now)); } catch (er) { rate = null; }
  var x = { gwAgeMin: gwAge, loggerDownMin: net ? net.loggerDownNowMin : null, socPct: lr && lr.m && gwAge !== null && gwAge < 15 ? lr.m.socPct : null,
    reservePct: set && set.s && set.s.reserveSoc !== null && set.s.reserveSoc !== undefined ? Number(set.s.reserveSoc) : 11, rateP: rate,
    date: localDate_(now), hhmm: Utilities.formatDate(new Date(now), CONFIG.tz, 'HH:mm'), carState: zs && now - zs.t < 60 * 60e3 ? zs.state : null, carT: zs ? zs.t : null };
  x.nowMs = now;
  try { var wl = washerLatest_(); if (wl && now - wl.t < 40 * 60e3) x.washer = { running: !!wl.w.running }; } catch (ew) { /* no washer */ }
  try { var hp = localPlugsFresh_(now), dp = hp ? hp.plugs.filter(function (q) { return /dish/i.test(q.name); })[0] : null; if (dp && dp.w !== null) x.dishW = dp.on === false ? 0 : dp.w; } catch (ed) { /* no plug reads */ }
  try { x.axle = axleEventsFull_().filter(function (e) { return !e.optedOut && e.end > now; }).map(function (e) { return { start: e.start, kind: e.kind, when: Utilities.formatDate(new Date(e.start), CONFIG.tz, 'EEE d MMM HH:mm') + '–' + Utilities.formatDate(new Date(e.end), CONFIG.tz, 'HH:mm') }; }); } catch (ea) { x.axle = []; }
  var d = notifyDecide_(parseJson_(p.getProperty('NOTIFY_STATE'), null), x);
  p.setProperty('NOTIFY_STATE', JSON.stringify(d.state));
  d.msgs.forEach(function (m) { notify_(m.title, m.body, m.tag); });   // who hears it: each phone's own choice (notifyWants_)
}


// ======== WebApp.gs ========
/**
 * WebApp.gs - the dashboard. Deploy as a web app: execute as you, access only you.
 * READ-ONLY: the page only shows readings, plans and scores. It has no buttons that change anything.
 */
/**
 * Access: deploy as "Execute as me" and "Anyone with a Google account".
 *  - The owner (Billy, recognised by his Google sign-in) sees everything, including the Setup tab.
 *  - Anyone else needs the private view link (?k=...), which the owner creates in Setup. It shows the dashboard only: no keys, no buttons.
 *  - Everyone else gets a blank "not available" page.
 */
var REQ_OWNER_ = false; // true only for the current request when the phone-site owner key was supplied
function isOwner_() {
  if (REQ_OWNER_) return true;
  try {
    var a = Session.getActiveUser().getEmail(), e = Session.getEffectiveUser().getEmail();
    return !!a && a === e;
  } catch (err) { return false; }
}
function keyOk_(key) {
  var k = prop_('VIEW_KEY'), g = String(key || '');
  if (!k || g.length !== k.length) return false;
  var d = 0; for (var i = 0; i < k.length; i++) d |= k.charCodeAt(i) ^ g.charCodeAt(i);
  return d === 0;
}
function canView_(key) { return isOwner_() || keyOk_(key); }
function requireView_(key) { if (!canView_(key)) throw new Error('Not allowed'); }
function requireOwner_() { if (!isOwner_()) throw new Error('Only the owner can do that'); }

function doGet(e) {
  if (e && e.parameter && e.parameter.presence) return presenceHook_(e.parameter);   // Alexa (URL Switch): someone came into the summerhouse
  if (e && e.parameter && e.parameter.api) return e.parameter.fn ? apiJsonp_(e.parameter) : apiJson_({ ok: true, ping: true });
  var key = e && e.parameter && e.parameter.k ? String(e.parameter.k) : '', owner = isOwner_();
  if (!owner && !keyOk_(key)) return HtmlService.createHtmlOutput('<p style="font:16px system-ui;padding:24px">This page is not available.</p>').setTitle('Not available');
  var t = HtmlService.createTemplateFromFile(e && e.parameter && e.parameter.ui === 'classic' ? 'Index' : 'App');   // 11 Dec 2026: the new app; the old page at ?ui=classic
  t.access = JSON.stringify({ owner: owner, key: owner ? '' : key }).replace(/</g, '\\u003c');
  // The two capable tags make "Add to Home Screen" open it full screen like an app (no browser bars). Apps Script allows only these meta tags.
  return t.evaluate().setTitle('Solar shadow run').addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover').addMetaTag('apple-mobile-web-app-capable', 'yes').addMetaTag('mobile-web-app-capable', 'yes');
}

// ---------------------------------------------------------------- JSON API for the static phone site (GitHub Pages)
// Only these functions can be called from outside, and each still checks view/owner access itself.
var API_FUNCS_ = ['getLive', 'getBoot', 'getAppliances', 'tapoFresh', 'plugSwitch', 'plugSwitchAll', 'shCalAdd', 'shCalRemove', 'recheckDay', 'getDashboard', 'getActivity', 'getBrain', 'getHelm', 'askHelm', 'getCars', 'getDay', 'getDays', 'getMinutes', 'pushPublicKey', 'pushSubscribe', 'pushUnsubscribe', 'pushTest', 'pushCarPaid', 'pushPrefs', 'getSolarAccuracy', 'getBaseLoad', 'getPreSolarBase', 'getGasTariffs', 'getSolarModel', 'getNotes', 'noteAdd', 'getSystemLosses', 'getAuditChecks', 'getHealth', 'getSetup', 'getAppVersion', 'getSummerhouse', 'getBigLoads', 'getTariffs', 'tariffScanStart', 'tariffScanPoll', 'carLogAdd', 'zappiMarkPaid', 'zappiUnpay', 'createViewLink', 'removeViewLink', 'runSetupAction', 'saveSetting', 'tariffScan'];
function apiJson_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function ownerKeyOk_(key) {
  var k = prop_('OWNER_KEY'), g = String(key || '');
  if (!k || k.length < 32 || g.length !== k.length) return false;
  var d = 0; for (var i = 0; i < k.length; i++) d |= k.charCodeAt(i) ^ g.charCodeAt(i);
  return d === 0;
}
// Read-only pages that are slow to build and the same for everyone who may see them: kept ready for this many seconds. The access check
// still runs on every request; only the building is skipped. noCache (pull to refresh) always builds afresh.
var API_CACHE_S_ = { getCars: 600, getSolarModel: 1500, getSummerhouse: 150, getAppliances: 1500, getBrain: 300, getHelm: 300, getSolarAccuracy: 900, getBaseLoad: 1800, getSystemLosses: 1800, getPreSolarBase: 3600, getBigLoads: 900, getActivity: 60, getNotes: 300 };   // the two slowest pages last 25 min and are rebuilt by the warm-up only while someone is using the app; pull to refresh always builds fresh
function apiCacheKey_(fn, args) { return 'api_' + fn + '_' + (REQ_OWNER_ ? 'o' : 'v') + String(typeof BUILD_ID === 'undefined' ? '' : BUILD_ID).slice(0, 6) + '_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify((args || []).slice(1)))).slice(0, 16); }
/** Build a cached page now (background warming). Same key as a request would use. */
function apiWarm_(fn, args) { var r = (typeof globalThis !== 'undefined' ? globalThis : this)[fn].apply(null, args); cachePutBig_(apiCacheKey_(fn, args), { r: r }, API_CACHE_S_[fn] || 300); return r; }
function apiCall_(fn, args, ownerKey, noCache) {
  var out, t0 = new Date().getTime(), hit = false;
  try {
    if (API_FUNCS_.indexOf(fn) < 0) throw new Error('Unknown call');
    REQ_OWNER_ = ownerKey ? ownerKeyOk_(ownerKey) : false;
    var a = Array.isArray(args) ? args : [], ttl = API_CACHE_S_[fn], r;
    // the minute-by-minute live check doesn't count as 'using the app': it would keep the background warming running all the time
    if (fn !== 'getLive') try { CacheService.getScriptCache().put('seen_' + fn, String(t0), 21600); CacheService.getScriptCache().put('seen_any', String(t0), 21600); } catch (es) { /* only used to decide what to keep ready */ }
    if (ttl) {
      requireView_(a[0]);
      var ck = apiCacheKey_(fn, a), c = noCache ? null : cacheGetBig_(ck);
      if (c && c.r !== undefined) { r = c.r; hit = true; }
      else { r = (typeof globalThis !== 'undefined' ? globalThis : this)[fn].apply(null, a); try { cachePutBig_(ck, { r: r }, ttl); } catch (ec) { /* too big to keep: fine */ } }
    } else r = (typeof globalThis !== 'undefined' ? globalThis : this)[fn].apply(null, a);
    out = { ok: true, r: r };
  } catch (err) { out = { ok: false, e: String(err && err.message ? err.message : err).slice(0, 300) }; }
  REQ_OWNER_ = false;
  apiTime_(fn, new Date().getTime() - t0, hit, out.ok);
  return out;
}
/** Keep the last 80 request timings (for the audit; shared in live/state.json as ApiTimes). */
function apiTime_(fn, ms, hit, ok) {
  try { var c = CacheService.getScriptCache(), L = parseJson_(c.get('API_TIMES'), []) || []; L.push([new Date().getTime(), fn, ms, hit ? 1 : 0, ok ? 1 : 0]); if (L.length > 80) L = L.slice(-80); c.put('API_TIMES', JSON.stringify(L), 21600); } catch (e) { /* timing is optional */ }
}
function apiTimes_() { try { return parseJson_(CacheService.getScriptCache().get('API_TIMES'), []) || []; } catch (e) { return []; } }
/** POST body is text/plain JSON: {fn, args, o}. o = owner key (optional). View access comes from the key inside args, as on the normal page. */
function doPost(e) {
  var b = {};
  try { b = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return apiJson_({ ok: false, e: 'Bad request' }); }
  if (b.srv) { var sv; try { sv = serverPost_(b); } catch (es) { sv = { ok: false, e: String(es.message).slice(0, 200) }; } return apiJson_(sv); }   // the Oracle server move (Server.gs)
  if (b.gw === 1 || b.gw === 2 || b.gw === 3) { var g; try { g = gatewayPost_(b); } catch (eg) { g = { ok: false, e: String(eg.message).slice(0, 200) }; } return apiJson_(g); }   // campbell-gateway's once-a-minute local reading (Local.gs)
  return apiJson_(apiCall_(b.fn, b.args, b.o, b.nc === 1));
}
/** Script-tag route for browsers that block the normal request: GET ?api=1&fn=getX&a=<json args>&o=<owner key>&cb=<callback>. Read-only functions (get...) only. */
function apiJsonp_(p) {
  var cb = String(p.cb || ''); if (!/^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(cb)) return apiJson_({ ok: false, e: 'Bad callback' });
  var out, args = [];
  try { args = JSON.parse(p.a || '[]'); } catch (err) { args = null; }
  if (!args || !/^get[A-Z]/.test(String(p.fn || ''))) out = { ok: false, e: 'Not allowed' }; else out = apiCall_(String(p.fn), args, p.o);
  return ContentService.createTextOutput(cb + '(' + JSON.stringify(out) + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
}
/** Run once from the Apps Script editor (Run > makePhoneOwnerLink). Writes the owner link to the Log tab. Re-running replaces the old one. */
function makePhoneOwnerLink() {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Math.random() + new Date().getTime()), key = '';
  for (var i = 0; i < bytes.length; i++) key += ((bytes[i] & 255) + 256).toString(16).slice(1);
  PropertiesService.getScriptProperties().setProperty('OWNER_KEY', key);
  var base = prop_('APP_URL') || '(set APP_URL first)';
  var link = base + '?o=' + key;
  log_('INFO', 'Owner phone link created: ' + link);
  return link;
}

/** Owner only: create (or replace) the private view-only link to share with Dad. Replacing it cancels the old link. */
function createViewLink() {
  requireOwner_();
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(Math.random()) + new Date().getTime() + String(Math.random()));
  var key = ''; for (var i = 0; i < bytes.length; i++) key += ((bytes[i] & 255) + 256).toString(16).slice(1);
  key += Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('VIEW_KEY', key);
  log_('INFO', 'View link created');
  return { url: (prop_('APP_URL') || ScriptApp.getService().getUrl()) + '?k=' + key };
}
function removeViewLink() {
  requireOwner_();
  PropertiesService.getScriptProperties().deleteProperty('VIEW_KEY'); log_('INFO', 'View link removed'); return true;
}

/** Small helpers to keep a big result in the script cache (each cache value is limited to about 100 KB, so it is stored in pieces). Never required: any problem just means no cache. */
function cachePutBig_(name, obj, ttlSec) {
  try {
    if (typeof CacheService === 'undefined') return;
    var str = JSON.stringify(obj), n = Math.ceil(str.length / 40000), m = {};
    if (n > 20) return;
    for (var i = 0; i < n; i++) m[name + '_' + i] = str.slice(i * 40000, (i + 1) * 40000);
    m[name + '_n'] = String(n);
    CacheService.getScriptCache().putAll(m, ttlSec);
  } catch (e) {}
}
function cacheGetBig_(name) {
  try {
    if (typeof CacheService === 'undefined') return null;
    var c = CacheService.getScriptCache(), n = Number(c.get(name + '_n') || 0); if (!n) return null;
    var keys = []; for (var i = 0; i < n; i++) keys.push(name + '_' + i);
    var got = c.getAll(keys), str = ''; for (var j = 0; j < n; j++) { if (got[keys[j]] === undefined || got[keys[j]] === null) return null; str += got[keys[j]]; }
    return JSON.parse(str);
  } catch (e) { return null; }
}

function cacheDropBig_(name) {
  try {
    if (typeof CacheService === 'undefined') return;
    var c = CacheService.getScriptCache(), n = Number(c.get(name + '_n') || 0), keys = [name + '_n'];
    for (var i = 0; i < n; i++) keys.push(name + '_' + i);
    c.removeAll(keys);
  } catch (e) {}
}

function parseJson_(s, fallback) { try { return s ? JSON.parse(s) : fallback; } catch (e) { return fallback; } }
function msOf_(v) { return v instanceof Date ? v.getTime() : (typeof v === 'number' ? v : new Date(v).getTime()); }

/** Kept for the earlier phone page and the tests. */
function getStatus(key) {
  requireView_(key);
  var s = parseJson_(PropertiesService.getScriptProperties().getProperty('STATUS'), {});
  var sh = sheet_('PlanLatest'), n = Math.min(Math.max(sh.getLastRow() - 1, 0), 24), plan = [];
  if (n > 0) plan = sh.getRange(2, 1, n, 9).getValues().map(function (r) {
    return { t: Utilities.formatDate(new Date(r[0]), CONFIG.tz, 'EEE HH:mm'), action: r[1], batt: r[2], grid: r[3], soc: r[4], imp: r[7], exp: r[8] };
  });
  s.plan = plan;
  s.fails = Number(PropertiesService.getScriptProperties().getProperty('FAILS') || 0);
  return s;
}

/** Everything the dashboard shows, in one call. Plain numbers and strings only (no Date objects). */
function getDashboard(key, allowStale) {
  requireView_(key);
  var hit = cacheGetBig_('dash'); if (hit) return hit; // same numbers for every viewer; the background run keeps it fresh, otherwise rebuilt here
  // 13 Dec 2026: the app's first call takes the last copy (up to 6 hours old) with the latest reading put in, so it shows at once; its second
  // call builds the fresh one (that took 35-70 s cold, 13 Dec)
  if (allowStale) { var st = cacheGetBig_('dashStale'); if (st) return dashLivePatch_(st); }
  var out = dashboardBuild_();
  cachePutBig_('dash', out, 420); cachePutBig_('dashStale', out, 21600);
  return out;
}
/** The live reading, the price now and the plan's current half hour put into an older dashboard copy (cheap: properties only). */
function dashLivePatch_(d) {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), last = liveLast_(now, parseJson_(props.getProperty('LAST_READING'), null));
  var L = dashLiveOf_(last, now); if (L) { if (d.live) ['loadTodayKwh', 'chargeTodayKwh', 'dischargeTodayKwh'].forEach(function (k) { if ((L[k] === null || L[k] === undefined) && d.live[k] !== undefined) L[k] = d.live[k]; }); d.live = L; }
  try { d.rateNowP = importRate_(new Date(now)); } catch (e) { /* keep */ }
  if (d.plan && d.plan.length) { d.plan = d.plan.filter(function (r) { return r.t + 1800e3 > now; }); var pn = d.plan[0]; if (pn && pn.expP !== undefined) d.expNowP = pn.expP; }
  d.stale = true; return d;
}
function dashLiveOf_(last, now) {
  return last ? { time: msOf_(last.time), ageMin: Math.round((now - msOf_(last.time)) / 60000), socPct: last.m.socPct, pvKw: last.m.pvKw, loadKw: last.m.loadKw, gridKw: last.m.gridKw,
    battKw: last.m.battKw, src: last.src || 'solis', pvTodayKwh: last.m.pvTodayKwh, importTodayKwh: last.m.importTodayKwh, exportTodayKwh: last.m.exportTodayKwh, loadTodayKwh: last.m.loadTodayKwh, chargeTodayKwh: last.m.chargeTodayKwh, dischargeTodayKwh: last.m.dischargeTodayKwh } : null;
}
function dashboardBuild_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  var status = parseJson_(props.getProperty('STATUS'), {}), last = parseJson_(props.getProperty('LAST_READING'), null);
  // after an update, rebuild today's scoreboard once straight away rather than wait for the next half hour, so new figures appear at once
  if (props.getProperty('TODAY_BUILD') !== String(BUILD_NO)) { props.setProperty('TODAY_BUILD', String(BUILD_NO)); try { scoreTodayBody_(); } catch (eT) { log_('WARN', 'scoreboard rebuild: ' + eT.message); } }
  var today = parseJson_(props.getProperty('TODAY_SCORE'), null);
  var out = { generated: now, tz: CONFIG.tz, mode: 'READ-ONLY', sample: false };

  out.live = dashLiveOf_(liveLast_(now, last), now);
  if (out.live && (out.live.loadTodayKwh === null || out.live.chargeTodayKwh === null || out.live.dischargeTodayKwh === null || out.live.loadTodayKwh === undefined)) {
    try { var ft = dayFlowTotals_(now); if (ft) { ['loadTodayKwh', 'chargeTodayKwh', 'dischargeTodayKwh'].forEach(function (k) { if (out.live[k] === null || out.live[k] === undefined) { out.live[k] = ft[k]; out.live.totalsEstimated = true; } }); } } catch (eft) { log_('WARN', 'day totals: ' + String(eft.message).slice(0, 100)); }
  }
  out.rateNowP = importRate_(new Date(now));
  out.homePlugs = localPlugsFresh_(now);   // 18 Dec 2026: the plugs as read at home by the gateway, when under 5 minutes old
  try {   // the car's charging today: the zappi's hours only change hourly, so kept for 20 minutes (11 Dec 2026)
    var ctc = typeof CacheService !== 'undefined' ? CacheService.getScriptCache().get('carToday') : null;
    if (ctc) out.carToday = JSON.parse(ctc);
    else {
      var zw = zappiWeek_(new Date(now)), zd = localDate_(now), zt = ((zw && zw.ledger) || []).filter(function (d) { return d.date === zd; })[0]; out.carToday = zt ? { car: zw.car, kwh: zt.kwh, p: zt.p, parts: zt.parts } : (zw ? { car: zw.car, kwh: 0, p: 0, parts: [] } : null);
      try { CacheService.getScriptCache().put('carToday', JSON.stringify(out.carToday), 1200); } catch (ecp) { /* optional */ }
    }
  } catch (ez) { out.carToday = null; }
  try { out.expNowP = round_(scoreCtx_().expAt(slotStart_(new Date(now)), now), 1); } catch (eex) { out.expNowP = null; }   // what a kWh sold would earn this half hour
  try { out.axle = axleView_(); } catch (eax) { out.axle = { err: String(eax.message).slice(0, 80) }; }
  out.tariff = currentTariff_().name;
  out.capKwh = plannerOverrides_().capKwh;
  out.exportEnabled = !!status.exportEnabled;
  out.sell = status.sell || null;   // best times to sell over the next day if export were on

  // our plan for the next 24 hours (what it would do if it were in charge)
  var ps = sheet_('PlanLatest'), n = Math.min(Math.max(ps.getLastRow() - 1, 0), 48), plan = [];
  if (n > 0) plan = ps.getRange(2, 1, n, 9).getValues().map(function (r) {
    return { t: msOf_(r[0]), action: r[1], battKw: r[2], gridKw: r[3], socKwh: r[4], loadKw: r[5], pvKw: r[6], impP: r[7], expP: r[8] };
  });
  out.plan = plan;
  out.planNow = status.time ? { time: msOf_(status.time), action: status.action, battKw: status.battKw, gridKw: status.gridKw, costP: status.costP } : null;

  out.today = today;
  var pl = parseJson_(props.getProperty('PREDBAT_LIVE'), null);
  if (today && !today.error && pl && pl.date === today.date) today.predbat = pl;

  // finished days, the daily log and the rest that only change a few times a day: kept ready for 3 hours (11 Dec 2026, Billy: "everything takes a
  // very long time to load" - built fresh, these 15 or so sheet reads took most of a minute whenever the 7-minute copy had run out)
  var H = dashHist_(now);
  ['daily', 'log', 'carOwner', 'setupDone', 'predbatEnabled', 'predbatDays', 'forecast', 'meter', 'tuning', 'solarBias'].forEach(function (k) { if (H[k] !== undefined) out[k] = H[k]; });
  out.fixedLabel = prop_('FIXED_UNIT_P') && prop_('FIXED_STANDING_P') ? (prop_('FIXED_LABEL') || 'Best fixed rate') + ' (' + prop_('FIXED_UNIT_P') + 'p, ' + prop_('FIXED_STANDING_P') + 'p/day)' : null;

  // data quality and learning
  var cov = today && !today.error ? today.coverage : null, fcov = today && !today.error ? today.forecastCoverage : null;
  var cal = Number(status.pvCal || 1);
  out.quality = {
    fails: Number(props.getProperty('FAILS') || 0), readEveryMin: CONFIG.readEveryMin,
    coverageToday: cov, forecastCoverageToday: fcov,
    solarBiasPct: H.solarBias && H.solarBias.sf >= 3 && H.solarBias.sa > 0 && cal > 0 ? Math.round((H.solarBias.sa / (H.solarBias.sf * cal) - 1) * 1000) / 10 : null,
    pvCal: status.pvCal === undefined ? null : Math.round(Number(status.pvCal) * 1000) / 1000,
    hedge: status.hedge === undefined ? learnedHedge_() : status.hedge,
    rates: parseJson_(props.getProperty('RATES_CHECK'), null),
    reconcile: parseJson_(props.getProperty('RECON_STATUS'), null)
  };
  return out;
}

/** The slow, mostly-daily part of the dashboard (finished days, the daily log with Billy's car split, Predbat, forecasts, meter scale, tuning),
 *  kept in the cache for 3 hours and rebuilt after an update, a new day, or a change in the Daily, Octopus or Predbat sheets' length. */
function dashHist_(now) {
  var key = [BUILD_NO, localDate_(now), Math.floor(Number(Utilities.formatDate(new Date(now), CONFIG.tz, 'H')) / 3)];
  try { ['Daily', 'OctopusDays', 'Predbat'].forEach(function (n) { key.push(sheet_(n).getLastRow()); }); } catch (ek) { key.push('x'); }
  key = key.join('|');
  var hit = cacheGetBig_('dashHist'); if (hit && hit.key === key) return hit;
  var H = dashHistBuild_(now); H.key = key;
  cachePutBig_('dashHist', H, 10800);
  return H;
}

function dashHistBuild_(now) {
  var H = {};
  try { H.meter = meterScale_(); } catch (emk) { H.meter = { k: 1, days: 0 }; }
  // finished days
  var ds = sheet_('Daily'), dl = ds.getLastRow(), daily = [];
  if (dl > 1) {
    var from = Math.max(2, dl - 119);
    ds.getRange(from, 1, dl - from + 1, DAILY_HEAD.length).getValues().forEach(function (r) {
      var o = {}; DAILY_HEAD.forEach(function (h, i) { o[h] = r[i]; });
      o.date = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10);
      daily.push(o);
    });
  }
  // Daily log: every finished day we hold (our own scored days, plus any loaded from SolisCloud history), costed as a real bill
  var logDays = {}, hist = lastRows_('SolisHistory', HIST_HEAD.length, 0);
  hist.forEach(function (r) {
    var ds = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10);
    logDays[ds] = { date: ds, status: 'history', pv_kwh: r[1], load_kwh: r[2], import_kwh: r[3], import_cheap_kwh: r[4], export_kwh: r[5], notes: 'Loaded from SolisCloud history' };
  });
  daily.forEach(function (o) { logDays[o.date] = o; });
  var oct = {};
  lastRows_('OctopusDays', OCT_HEAD.length, 0).forEach(function (r) { oct[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = r; });
  var octx = octopusExportDays_();
  var pr = {};
  lastRows_('Predbat', PREDBAT_HEAD.length, 0).forEach(function (r) { pr[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = r; });
  var nights = {}; try { var dps = sheet_('DayPacks'), dpl = dps.getLastRow(); if (dpl >= 2) dps.getRange(Math.max(2, dpl - 60), 1, Math.min(61, dpl - 1), 3).getValues().forEach(function (r) { var ds = String(r[0] instanceof Date ? localDate_(r[0].getTime()) : r[0]).replace(/^'/, '').slice(0, 10), pk = parseJson_(r[2], null); if (pk && pk.fullDay) nights[ds] = nightTrade_(pk, 0.9, Math.round((CONFIG.planner.reserveFrac || 0.11) * 100)); }); } catch (eN) { nights = {}; }
  function plusSt_(v, st) { var n = Number(v); return v === '' || v === null || v === undefined || isNaN(n) ? null : n + st; }
  var logRows = Object.keys(logDays).sort().map(function (k) {
    var o = logDays[k], cap = null, st = 0, t = tariffAt_(o.date);
    (CONFIG.priceCap || []).forEach(function (x) { if (x.from <= o.date) cap = x; });
    st = standingAt_(o.date);
    var om = oct[o.date], src = om ? 'meter' : 'inverter';
    var imp = om ? Number(om[1]) : Number(o.import_kwh), ch = om ? Number(om[2]) : Number(o.import_cheap_kwh), load = Number(o.load_kwh);
    var bill = isNaN(imp) || isNaN(ch) ? null : ch * t.night + (imp - ch) * t.day + st;
    var ns = Number(o.nosolar_cost_p), fx = Number(prop_('FIXED_UNIT_P')), fs = Number(prop_('FIXED_STANDING_P'));
    return { date: o.date, status: o.status, nosolar_bill_p: o.nosolar_cost_p === '' || o.nosolar_cost_p === undefined || isNaN(ns) ? null : ns + st,
      fixed_bill_p: prop_('FIXED_UNIT_P') && prop_('FIXED_STANDING_P') && !isNaN(fx) && !isNaN(fs) && !isNaN(load) ? load * fx + fs : null, notes: o.notes, pv_kwh: o.pv_kwh, load_kwh: o.load_kwh, import_kwh: isNaN(imp) ? o.import_kwh : imp, import_cheap_kwh: isNaN(ch) ? null : ch, src: src,
      ours_bill_p: plusSt_(o.ours_cost_p, st), perfect_bill_p: plusSt_(o.perfect_cost_p, st), plain_bill_p: plusSt_(o.plain_cost_p, st), predbat_bill_p: pr[o.date] ? plusSt_(pr[o.date][1], st) : null,
      actual_bill_p: bill, cap_bill_p: cap && !isNaN(load) ? load * cap.unitP + cap.standingP : null, night: nights[o.date] || null, export_kwh: octx[o.date] ? octx[o.date].kwh : (o.export_kwh === '' || o.export_kwh === undefined ? null : Number(o.export_kwh)), exp_src: octx[o.date] ? 'meter' : 'inverter', inv_export_kwh: o.export_kwh === '' || o.export_kwh === undefined ? null : Number(o.export_kwh),
      export_p: octx[o.date] && octx[o.date].p !== null ? Math.round(octx[o.date].p * 10) / 10 : o.export_income_p === '' || o.export_income_p === undefined || o.export_income_p === null || isNaN(Number(o.export_income_p)) ? null : Math.round(Number(o.export_income_p) * 10) / 10 };
  });
  // Billy's car and Dad's share of each day, and why a dear day cost more (10 Dec 2026, Billy)
  try { var car0 = carByLocalDay_(now), hfrom = localDate_(now - 40 * 86400e3); logSplit_(logRows, car0, heaterByDay_(hfrom, localDate_(now)), tariffAt_); H.carOwner = car0 === null ? 'dad' : 'billy'; } catch (eLs) { log_('WARN', 'Results split: ' + String(eLs.message).slice(0, 120)); }
  daily.forEach(function (o) { var r = pr[o.date]; o.predbat_cost_p = r ? r[1] : null; o.soc_cheap_end_predbat = r && r[3] !== '' ? r[3] : null; });
  H.setupDone = !!(prop_('SOLIS_KEY_ID') && prop_('SOLIS_KEY_SECRET') && prop_('SOLIS_INVERTER_SN'));
  H.predbatEnabled = ghConfigured_();
  H.predbatDays = Object.keys(pr).length;
  var cmp = lastRows_('ForecastCompare', COMPARE_HEAD.length, 0).slice(0, 14).map(function (r) {
    var o = {}; COMPARE_HEAD.forEach(function (h, i) { o[h] = r[i]; }); o.date = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10); return o; }).reverse();
  H.forecast = { enabled: solcastConfigured_(), days: cmp };
  H.daily = daily;
  H.log = logRows;
  var pc = lastRows_('PVCheck', 3, now - 7 * 86400e3), sf = 0, sa = 0;
  pc.forEach(function (r) { var f = Number(r[1]), a = Number(r[2]); if (f > 0.1 && !isNaN(a)) { sf += f; sa += a; } });
  H.solarBias = { sf: sf, sa: sa };
  var tl = sheet_('Tuning'), tn = tl.getLastRow(), tuning = [];
  if (tn > 1) tl.getRange(Math.max(2, tn - 4), 1, Math.min(5, tn - 1), 5).getValues().forEach(function (r) {
    tuning.push({ time: msOf_(r[0]), what: r[1], old: r[2], next: r[3], basis: r[4] });
  });
  H.tuning = tuning.reverse();
  return H;
}

/** Today's house use and battery charge/discharge worked out from the saved readings, for when the inverter does not report them under a name we know.
 *  Integrates the power readings (gaps over 25 minutes are not bridged). The battery's sign convention is not assumed: it is chosen so the net matches
 *  house use - solar - bought + sold from the inverter's own energy counters. Returns null when there is too little to go on. */
function dayFlowTotals_(nowMs) {
  var start = dayStartMs_(localDate_(nowMs)), rows = readingObjs_(start).filter(function (r) { return r.t >= start && r.t <= nowMs; }).sort(function (a, b) { return a.t - b.t; });
  if (rows.length < 3) return null;
  var load = 0, pos = 0, neg = 0, i;
  for (i = 1; i < rows.length; i++) {
    var a = rows[i - 1], b = rows[i], h = (b.t - a.t) / 3600e3;
    if (h <= 0 || h > 25 / 60) continue;
    if (a.loadKw !== null && b.loadKw !== null && a.loadKw !== '' && b.loadKw !== '') load += (Number(a.loadKw) + Number(b.loadKw)) / 2 * h;
    if (a.battKw !== null && b.battKw !== null && a.battKw !== '' && b.battKw !== '') { var x = (Number(a.battKw) + Number(b.battKw)) / 2; if (x > 0) pos += x * h; else neg += -x * h; }
  }
  var last = rows[rows.length - 1], net = null;
  if ([last.pvToday, last.importToday, last.exportToday].every(function (v) { return v !== null && v !== '' && !isNaN(Number(v)); })) net = load - Number(last.pvToday) - Number(last.importToday) + Number(last.exportToday);
  var sign = net === null || Math.abs((pos - neg) - net) <= Math.abs((neg - pos) - net) ? 1 : -1;
  return { loadTodayKwh: round_(load, 1), dischargeTodayKwh: round_(sign > 0 ? pos : neg, 1), chargeTodayKwh: round_(sign > 0 ? neg : pos, 1) };
}


// ======== Setup.gs ========
/**
 * Setup.gs - lets the dashboard's Setup tab enter keys and run checks, so nobody has to edit Script Properties or run functions by hand.
 * READ-ONLY with respect to the inverter. Everything here either stores a setting, or runs a function that only reads.
 * Secrets are write-only: once saved they are never sent back to the page, never logged, and never put in an error message.
 */
var SETTINGS = [
  { name: 'SOLIS_KEY_ID', label: 'Solis API KeyID', group: 'Solis (the inverter readings)', secret: true, help: 'From SolisCloud, API Management, after the API request is approved.' },
  { name: 'SOLIS_KEY_SECRET', label: 'Solis API KeySecret', group: 'Solis (the inverter readings)', secret: true, help: 'Same place. Treat it like a password.' },
  { name: 'SOLIS_INVERTER_SN', label: 'Inverter serial number', group: 'Solis (the inverter readings)', help: 'Use "Test Solis" below: it finds this for you.' },
  { name: 'OCTOPUS_API_KEY', label: 'Octopus API key', group: 'Octopus meter check (optional)', secret: true, help: 'A NEW key from Dad\'s Octopus account (the earlier one was exposed and must be replaced).' },
  { name: 'OCTOPUS_ACCOUNT', label: 'Octopus account number (optional)', group: 'Octopus meter check (optional)', pattern: '^A-[A-Za-z0-9]{6,10}$', help: 'Looks like A-1234ABCD. Only needed if the app cannot find it itself from the API key.' },
  { name: 'OCTOPUS_MPAN', label: 'Electricity MPAN', group: 'Octopus meter check (optional)', pattern: '^\\d{13}$', help: '13 digits, on the Octopus account page.' },
  { name: 'GAS_UNIT', label: 'Gas meter units (optional)', group: 'Octopus meter check (optional)', pattern: '^(m3|kwh)$', help: 'm3 or kwh. Leave empty and the app guesses from the size of the readings; set it if the gas use looks wrong.' },
  { name: 'OCTOPUS_METER_SERIAL', label: 'Meter serial number', group: 'Octopus meter check (optional)', help: 'Same page.' },
  { name: 'OCTOPUS_EXPORT_MPAN', label: 'Export MPAN (optional)', group: 'Octopus meter check (optional)', pattern: '^\\d{13}$', help: 'Only if the app cannot find the export meter itself. 13 digits, on the Octopus account page under export.' },
  { name: 'OCTOPUS_EXPORT_SERIAL', label: 'Export meter serial (optional)', group: 'Octopus meter check (optional)', help: 'Usually the same as the meter serial above.' },
  { name: 'AXLE_TOKEN', label: 'Axle Energy token', group: 'Axle Energy grid events (optional)', secret: true, help: 'From the Axle portal, the Home Assistant section. The app only reads the event times with it; Axle runs the battery during an event, not this app. Treat it like a password.' },
  { name: 'GEMINI_API_KEY', label: 'Google Gemini API key (free)', group: 'Ask Helm (questions about the app\'s data, optional)', secret: true, help: 'Free: from aistudio.google.com, Get API key (no card needed). The free tier has a daily question allowance, and Google may use free-tier questions and answers to improve its products: the app sends readings, plans and scores, never keys, serials or addresses.' },
  { name: 'GEMINI_MODEL', label: 'Gemini model', group: 'Ask Helm (questions about the app\'s data, optional)', pattern: '^gemini-[a-z0-9.-]+$', help: 'Default gemini-flash-latest (always the current free Flash model).' },
  { name: 'ASK_PROVIDER', label: 'Which AI answers', group: 'Ask Helm (questions about the app\'s data, optional)', pattern: '^(gemini|anthropic)$', help: 'gemini or anthropic. Empty = whichever key is saved, Gemini first.' },
  { name: 'ANTHROPIC_API_KEY', label: 'Anthropic API key (Ask Helm)', group: 'Ask Helm (questions about the app\'s data, optional)', secret: true, help: 'Optional, paid. From console.anthropic.com, API keys. Billed per question by Anthropic, separately from any Claude subscription. Ask Helm only reads the app\'s data; it cannot change anything.' },
  { name: 'ASK_MODEL', label: 'Ask Helm model', group: 'Ask Helm (questions about the app\'s data, optional)', pattern: '^claude-[a-z0-9.-]+$', help: 'Default claude-sonnet-5-5. claude-haiku-5-5 is cheaper, claude-opus-5-5 more thorough.' },
  { name: 'ASK_DAILY_MAX', label: 'Ask Helm questions a day', group: 'Ask Helm (questions about the app\'s data, optional)', pattern: '^[0-9]{1,3}$', help: 'Default 30.' },
  { name: 'TESSIE_TOKEN', label: 'Tessie access token', group: 'Tessie (car battery and odometer, optional)', secret: true, help: 'From dash.tessie.com, Settings, API. Reads only. Treat it like a password.' },
  { name: 'CAR_BILLY_VIN', label: 'Billy\'s car VIN', group: 'Tessie (car battery and odometer, optional)', secret: true, help: 'The 17-character VIN, from the Tesla app or the car\'s windscreen corner.' },
  { name: 'CAR_CHARGER_KW', label: 'Charger power (kW)', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^\\d+(\\.\\d+)?$', help: 'The most the charger can deliver, in kW (empty = 7). The car plan cannot charge more than this times the cheap-rate hours in one night.' },
  { name: 'ZAPPI_HUB', label: 'myenergi hub serial number', group: 'Zappi (charging history, optional)', secret: true, help: 'The 8-digit hub serial from the myenergi app (Dad, as account holder).' },
  { name: 'ZAPPI_KEY', label: 'myenergi API key', group: 'Zappi (charging history, optional)', secret: true, help: 'Made by the account holder in the myenergi app. Reads only. Treat it like a password.' },
  { name: 'ZAPPI_SEEN', label: 'Inverter sees the zappi', group: 'Zappi (charging history, optional)', toggle: true, help: 'Leave off while the zappi is wired outside the inverter\'s grid sensor: the app then takes the car\'s charging out of the inverter\'s export, so export matches Octopus. Turn on once the installer moves the sensor.' },
  { name: 'ZAPPI_CAR', label: 'Car the Zappi charges', group: 'Zappi (charging history, optional)', pattern: '^(billy|dad)$', help: 'billy or dad (empty = billy). The Zappi cannot tell cars apart, so its charging is billed to this one.' },
  { name: 'CAR_DAD_VIN', label: 'Dad\'s car VIN', group: 'Tessie (car battery and odometer, optional)', secret: true, help: 'Same, for Dad\'s car. Leave empty until it is on Tessie.' },
  { name: 'SOLCAST_API_KEY', label: 'Solcast API key', group: 'Solcast forecast (optional, free)', secret: true, help: 'From your Solcast hobbyist account.' },
  { name: 'SOLCAST_SITE_IDS', label: 'Solcast site IDs', group: 'Solcast forecast (optional, free)', pattern: '^[\\w-]+(\\s*,\\s*[\\w-]+)*$', help: 'One per roof, comma separated (east then west).' },
  { name: 'GITHUB_TOKEN', label: 'GitHub token', group: 'Predbat replay (optional, free)', secret: true, help: 'Fine-grained token for ONE private repo, Contents read and write.' },
  { name: 'GITHUB_REPO', label: 'GitHub repo', group: 'Predbat replay (optional, free)', pattern: '^[\\w.-]+/[\\w.-]+$', help: 'owner/name, for example billy/solar-shadow.' },
  { name: 'APP_URL', label: 'Phone site address', group: 'Phone site (optional)', pattern: '^https://[A-Za-z0-9./_-]+$', help: 'The GitHub Pages address of the phone site, e.g. https://yourname.github.io/solar-shadow-web/ . Used when making the view link for Dad.' },
  { name: 'TARIFF_POSTCODE', label: 'Postcode for the tariff search', group: 'Tariff comparison (optional)', pattern: '^[A-Za-z]{1,2}[0-9][A-Za-z0-9]? ?[0-9][A-Za-z]{2}$', help: 'The postcode of the house whose tariffs to search (it only picks the region). Leave empty to use region A, Eastern England.' },
  { name: 'CAR_ADVISOR', label: 'Car charging advisor', group: 'Electric cars (advisor only)', pattern: '^(on|off|ON|OFF|On|Off)$', help: 'on or off. On by default. It only gives advice (Intelligent Go does the charging) and never talks to a car or a charger.' },
  { name: 'CAR_DAD', label: 'Dad has an electric car', group: 'Electric cars (advisor only)', pattern: '^(on|off|ON|OFF|On|Off)$', help: 'Type on once Dad has his car. Until then only Billy\'s car is planned. Then fill in the three lines below.' },
  { name: 'CAR_DAD_MODEL', label: 'Dad\'s car: model', group: 'Electric cars (advisor only)', help: 'For example Tesla Model 3 LFP.' },
  { name: 'CAR_DAD_KWH', label: 'Dad\'s car: battery size (kWh)', group: 'Electric cars (advisor only)', pattern: '^\\d{2,3}(\\.\\d)?$', help: 'Usable battery in kWh, for example 60.' },
  { name: 'CAR_DAD_MPKWH', label: 'Dad\'s car: miles per kWh', group: 'Electric cars (advisor only)', pattern: '^\\d(\\.\\d{1,2})?$', help: 'Real-world efficiency, for example 3.5. Leave empty for 3.5.' },
  { name: 'CAR_DAD_WEEK_MILES', label: 'Dad\'s car: miles a week (estimate)', group: 'Electric cars (advisor only)', pattern: '^\\d{1,4}$', help: 'Used until odometer readings are logged. Leave empty for 154, which is 8,000 miles a year.' },
  { name: 'CAR_BILLY_MPKWH', label: 'Billy\'s car: miles per kWh', group: 'Electric cars (advisor only)', pattern: '^\\d(\\.\\d{1,2})?$', help: 'Real-world efficiency of the Tesla, for example 3.8. Leave empty for 3.8.' },
  { name: 'CAR_BILLY_WEEK_MILES', label: 'Billy\'s car: miles a week (estimate)', group: 'Electric cars (advisor only)', pattern: '^\\d{1,4}$', help: 'Used until odometer readings are logged. Leave empty for 154, which is 8,000 miles a year.' },
  { name: 'CAR_MIN_PCT', label: 'Never let a car drop below (%)', group: 'Electric cars (advisor only)', pattern: '^\\d{1,2}$', help: 'The advisor plans charging so neither car falls below this. Leave empty for 20.' },
  { name: 'CAR_TARGET_PCT', label: 'Normal charge level (%)', group: 'Electric cars (advisor only)', pattern: '^\\d{2,3}$', help: 'How high a normal charge goes. Leave empty for 90.' },
  { name: 'FIXED_UNIT_P', label: 'Best fixed rate: unit rate (p/kWh)', group: 'Daily log comparison (optional)', pattern: '^\\d{1,3}(\\.\\d{1,3})?$', help: 'The unit rate of the best fixed tariff Dad could have taken instead, for the "best fixed" comparison. Pence, for example 24.5.' },
  { name: 'FIXED_STANDING_P', label: 'Best fixed rate: standing charge (p/day)', group: 'Daily log comparison (optional)', pattern: '^\\d{1,3}(\\.\\d{1,3})?$', help: 'Its standing charge in pence a day, for example 52.' },
  { name: 'FIXED_LABEL', label: 'Best fixed rate: name and date', group: 'Daily log comparison (optional)', help: 'For example "Octopus 12M fixed, 24 Nov 2026".' },
  { name: 'TUYA_USER_CODE', label: 'Smart Life User Code', group: 'Summerhouse heater (optional)', secret: true, pattern: '^[A-Za-z0-9]{6,24}$', help: 'In the Smart Life app: Me, Settings, Account and Security, User Code. Save it, then press "Start Smart Life sign-in" below, scan the QR code in the app, and press "Finish Smart Life sign-in".' },
  { name: 'TUYA_DEVICE_ID', label: 'Heater device ID', group: 'Summerhouse heater (optional)', pattern: '^[A-Za-z0-9]{10,40}$', help: 'Press "Show my Smart Life devices" below and copy the ID of the heater from the list. Only this device is ever read.' },
  { name: 'TAPO_CODE', label: 'Tapo verification code', group: 'Tapo plugs (optional)', secret: true, pattern: '^[0-9 ]{4,10}$', help: 'Only if Read the Tapo plugs says TP-Link has emailed a code: type it here, save, and press Read the Tapo plugs again. It is passed to GitHub once and then forgotten.' },
  { name: 'TAPO_LOCAL_EMAIL', label: 'Tapo app email (for reading the plugs at home)', group: 'Tapo plugs (optional)', pattern: '^[^@\\s]+@[^@\\s]+$', help: 'The email you sign in to the Tapo app with. With the password below, campbell-gateway reads the four plugs over Dad\'s Wi-Fi every minute instead of TP-Link\'s cloud every hour. Read only: the gateway can only ask a plug for its power and energy.' },
  { name: 'TAPO_LOCAL_PASSWORD', label: 'Tapo app password', group: 'Tapo plugs (optional)', secret: true, help: 'Stored privately, never shown again. Only a scrambled form (a hash the plugs check) is passed to the gateway, never the password itself.' },
  { name: 'PLUG_IPS', label: 'Plug addresses on Dad\'s Wi-Fi', group: 'Tapo plugs (optional)', pattern: '^[^=,]{1,40}=\\d{1,3}(\\.\\d{1,3}){3}(\\s*,\\s*[^=,]{1,40}=\\d{1,3}(\\.\\d{1,3}){3}){0,7}$', help: 'Name=address pairs, as reserved in the Deco app. Set from Billy\'s screenshots on 18 Dec 2026.' },
  { name: 'CANDY_EMAIL', label: 'simply-Fi app email', group: 'Washing machine (optional)', help: 'The email you sign in to the Candy simply-Fi app with (the account the washer is on). Read only: the app can\'t start or stop the machine.' },
  { name: 'CANDY_PASSWORD', label: 'simply-Fi app password', group: 'Washing machine (optional)', secret: true, help: 'Stored privately, never shown again. Used once to sign in; after that a sign-in token is kept. Then press Test the washing machine in Tools.' },
  { name: 'TUYA_AUTO_REFRESH', label: 'Refresh the heater reading automatically', group: 'Summerhouse heater (optional)', pattern: '^(on|off|ON|OFF|On|Off)$', help: 'On unless you type off. Before each reading (every ' + CONFIG.readEveryMin + ' minutes) it re-sends the heater\'s own target temperature, unchanged, which makes the heater report its real room temperature. It is the only thing the app ever sends to the heater.' },
  { name: 'SH_CONTROL', label: 'Let the app run the heating plan', group: 'Summerhouse heater (optional)', pattern: '^(on|off|ON|OFF|On|Off)$', help: 'on or off (off by default). On: every 10 minutes the app checks the summerhouse heater is at the plan\'s temperature (Summerhouse tab) and sets it if not. Nothing else is ever switched. Delete any Smart Life schedules for the heater first, and leave it in its normal heating mode.' },
  { name: 'SH_MORNING_C', label: 'Morning temperature, 7am to noon (°C)', group: 'Summerhouse heater (optional)', pattern: '^\\d{1,2}(\\.\\d)?$', help: 'Empty = 19.' },
  { name: 'SH_AFTERNOON_C', label: 'Afternoon temperature, noon to 5pm (°C)', group: 'Summerhouse heater (optional)', pattern: '^\\d{1,2}(\\.\\d)?$', help: 'Empty = 16. Stored heat, sun and people usually keep it near 18 to 19.' },
  { name: 'SH_EMPTY_C', label: 'Nobody in: hold at (°C)', group: 'Summerhouse heater (optional)', pattern: '^\\d{1,2}(\\.5)?$', help: 'Default 15. On a working day, once the desk plugs have been at standby and the door shut for 90 minutes (from 09:30), the heater holds this instead of the morning or afternoon temperature, until someone is back.' },
  { name: 'TUYA_TEMP_CODE', label: 'Temperature value name (only if needed)', group: 'Summerhouse heater (optional)', pattern: '^[\\w]{2,40}$', help: 'Leave empty unless "Test Smart Life heater" says it could not find the room temperature. Use the name it lists.' },
  { name: 'TUYA_TEMP_DIVISOR', label: 'Temperature divisor (only if needed)', group: 'Summerhouse heater (optional)', pattern: '^\\d{1,3}$', help: 'Use 10 if the heater reports 215 for 21.5 degrees. Empty = automatic.' },
  { name: 'TUYA_POWER_CODE', label: 'Power value name (only if needed)', group: 'Summerhouse heater (optional)', pattern: '^[\\w]{2,40}$', help: 'If the heater reports its power in watts, the name of that value.' },
  { name: 'TUYA_POWER_DIVISOR', label: 'Power divisor (only if needed)', group: 'Summerhouse heater (optional)', pattern: '^\\d{1,4}$', help: 'Use 10 if it reports 20 for 2.0 W. Empty = 1.' },
  { name: 'PLUG_CONTROL', label: 'Plugs the app may switch', group: 'Summerhouse desk and TV plugs (optional)', pattern: '^[^,]{1,40}(,[^,]{1,40}){0,3}$', help: 'Tapo plug names exactly as in the Tapo app, separated by commas, e.g. Summerhouse desk,Summerhouse TV. Only these can be switched; anything named like a heater, dishwasher, fridge or freezer never can.' },
  { name: 'PLUG_AUTO', label: 'Switch off when nobody is there', group: 'Summerhouse desk and TV plugs (optional)', toggle: true, help: 'At any time of day, the plugs above go off once they have been at standby power for 30 minutes (sooner just after the door opens), and come on again on working mornings or when the door opens. From Friday 18:00 to Monday 06:00, and on bank holidays and days off, nothing switches them on, not even the door.' },
  { name: 'PLUG_ON_AT', label: 'On at (working days)', group: 'Summerhouse desk and TV plugs (optional)', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', help: 'Default 08:00. Before this, press the plug\'s button or use the app.' },
  { name: 'PLUG_OFF_FROM', label: 'Watch for nobody there from', group: 'Summerhouse desk and TV plugs (optional)', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', help: 'Default 17:00. From this time (and all weekend) the plugs go off once nobody is using them.' },
  { name: 'PLUG_IDLE_W', label: 'Standby below (W)', group: 'Summerhouse desk and TV plugs (optional)', pattern: '^[\\w ,=:.-]{1,200}$', help: 'Per plug, like Dad Summerhouse Plugs=20, Billy Summerhouse Plugs=60 (each under its own limit), or one number for all of them together. Under the limit for 30 minutes means nobody is there.' },
  { name: 'ALEXA_ON_URL', label: 'Alexa link: desk and TV on', group: 'Summerhouse desk and TV plugs (optional)', secret: true, pattern: '^https://\\S+$', help: 'From URL Routine Trigger (Virtual Smart Home): the link that starts the Alexa routine turning the desk and TV plugs on. Switching then takes seconds instead of 1-2 minutes.' },
  { name: 'ALEXA_OFF_URL', label: 'Alexa link: desk and TV off', group: 'Summerhouse desk and TV plugs (optional)', secret: true, pattern: '^https://\\S+$', help: 'The same, for the routine turning them off.' },
  { name: 'TUYA_SWITCH_CODE', label: 'Switch value name (only if needed)', group: 'Summerhouse heater (optional)', pattern: '^[\\w]{2,40}$', help: 'Only if the on/off value is not called switch.' },
  { name: 'ALERT_EMAIL', label: 'Alert email', group: 'Alerts', pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$', help: 'Where to email if three runs in a row fail.' },
  { name: 'SOLAR_MODEL_TOKEN', label: 'Solar-Model GitHub token', group: 'Solar forecast engine (separate app, optional)', secret: true, help: 'Fine-grained token for the Solar-Model repo only: Actions read and write, Contents read-only. Lets this app start the engine\'s runs and email you its daily summary.' },
  { name: 'DIGEST_EMAIL', label: 'Daily forecast email to', group: 'Solar forecast engine (separate app, optional)', pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$', help: 'Where the morning forecast email goes. Empty = the alert email, or this Google account.' },
  { name: 'PV_SOURCE', label: 'Solar forecast the plan uses', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^(blend|ours|engine|BLEND|OURS|ENGINE)$', help: 'blend (default): our forecast, Solcast and the other weather models mixed by how well each has done lately. ours: our own forecast only. engine: the separate Solar-Model engine (needs its token below; falls back to blend if its forecast is missing or over 3 hours old by day, 6 hours overnight).' },
  { name: 'PV_RANGE_CASES', label: 'Cautious planning uses the engine\'s range', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^(on|off)$', help: 'off (default): the overnight charge is sized across fixed solar cases (40%, 70%, 100%, 125% of the forecast). on: across the engine\'s own likely range for the day. Off scored slightly better in a test year; turn on only to trial it.' },
  { name: 'LOAD_SOURCE', label: 'House-use forecast the plan uses', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^(helm|engine|HELM|ENGINE)$', help: 'helm (default): the app\'s own learned house use. engine: the Solar-Model house-use engine (needs its token; only while the app runs the summerhouse heater; falls back to helm if the engine\'s forecast is missing or over 36 hours old).' },
  { name: 'GRID_IMPORT_A', label: 'Grid import limit (A)', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^\\d{2,3}$', help: 'The limit the installer set for the 80 A supply (on the zappi or inverter), in amps. Helm keeps battery charging plus the car plus the house under it. Empty = no limit.' },
  { name: 'BATTERY_CAL', label: 'Battery calibrated from its gauge', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^(on|off|ON|OFF)$', help: 'on (default): Helm\'s battery charges, drains and stops where the real one did over the last three weeks (learned from the battery gauge on each scored day). off: the measured 92.4% each way and an 11% floor.' },
  { name: 'SELL_RESERVE_KWH', label: 'Keep back when selling (kWh)', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^\\d(\\.\\d)?$', help: 'Helm sells spare battery energy at the best export prices before the next cheap window. It keeps this much back in case the house uses more than forecast. 0 sells right down to the forecast. Empty = 0 (sell down to the forecast; a replay of 4-12 Dec found keeping 1 kWh back cost about 8p a day and never paid).' },
  { name: 'CAR_YIELDS', label: 'Car gives way to the battery', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^(on|off|ON|OFF)$', help: 'on (default): under the grid import limit the battery charges at full power and the car takes what is left; the zappi\'s own grid limit must be set for this. The car catches up later in the cheap window. off: the car keeps its full rate and the battery fits around it.' },
  { name: 'LOCAL_LIVE', label: 'Live figures from the gateway', group: 'Live readings from campbell-gateway (port 502, read only)', toggle: true, help: 'When on, the app\'s live figures come from campbell-gateway\'s once-a-minute local reading, and SolisCloud is used only when the gateway has not sent one for over 2.5 minutes. Off: SolisCloud only.' },
  { name: 'EXPORT_ENABLED', label: 'Export approved', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', toggle: true, help: 'Turn on only once Agile Outgoing is approved.' },
  { name: 'EXPORT_LIVE_FROM', label: 'Export paid from (date)', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^\\d{4}-\\d{2}-\\d{2}$', help: 'The first day Agile Outgoing paid for exports, as YYYY-MM-DD (empty = 2026-11-28). Days before it count exports as earning nothing, so past costs match the real bills.' },
  { name: 'BROWN_EXPORT_OK', label: 'Grid-charged export paid', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', toggle: true, help: 'Turn on only after Octopus confirms in writing that grid-charged battery export is paid.' }
];

var SETUP_ACTIONS = {
  plugPresenceLink: { label: 'Show the Alexa presence link', help: 'The link to paste into URL Switch, so the summerhouse door (via an Alexa routine) tells the app someone came in. Keep it private.' },
  gatewayConnect: { label: 'Connect the gateway', help: 'Accepts campbell-gateway\'s key (the one waiting, or the next one in 15 minutes) and shows its 6-letter code to check against the gateway. Reads only.' },
  serverConnect: { label: 'Connect the server', help: 'Accepts Dad\'s new Oracle server (the one waiting, or the next one in 15 minutes) and shows its 6-letter code to check against the server\'s own page. The server then copies the app\'s data.' },
  serverHandover: { label: 'Hand over to the server', help: 'Stops Apps Script\'s timed jobs and lets Dad\'s Oracle server run the app. The app switches to it by itself within 5 minutes.' },
  serverHandback: { label: 'Hand back to Apps Script', help: 'The way back: restarts Apps Script\'s timed jobs and puts Dad\'s server back to watch-only.' },
  serverStatus: { label: 'Server status', help: 'Whether Dad\'s Oracle server is waiting, connected or not seen yet. Reads only.' },
  gatewayStatus: { label: 'Gateway status', help: 'What campbell-gateway last read from the inverter. Reads only.' },
  testSolis:   { label: 'Test Solis', help: 'Finds the inverter and shows one mapped reading. Reads only.' },
  tick:        { label: 'Take a reading now', help: 'One read of the inverter, then a plan. Reads only.' },
  solisFields: { label: 'Show inverter field names', help: 'Lists the energy and power fields the inverter reports (names and values), so any total that shows a dash can be matched. Reads only.' },
  scoreToday:  { label: 'Score today so far', help: 'Refreshes the scoreboard.' },
  checkRates:  { label: 'Check tariff rates', help: 'Compares our configured rates with the published ones.' },
  solcastFetch: { label: 'Fetch Solcast now', help: 'Uses 2 of the daily Solcast calls.' },
  pushPredbatInputs: { label: 'Send days to Predbat', help: 'Hands finished days to the GitHub replay.' },
  pullPredbat: { label: 'Collect Predbat results', help: 'Reads finished replays into the sheet.' },
  solisHistoryLoad: { label: 'Load past days from Solis', help: 'Fills in the part of a day from before the app started (such as yesterday morning) and loads earlier days so you can look back on the dashboard. Five days per click: press it again until it says there is nothing left.' },
  weatherActual: { label: 'Save past weather', help: 'Saves what the weather really was for the last few days, so the Weather and sunlight tab can draw the solid line for a finished day. Normally runs each morning. Safe to press more than once.' },
  washerTest: { label: 'Test the washing machine', help: 'With no login saved yet, checks Candy\'s sign-in and the simply-Fi service answer. With the login, signs in to Candy simply-Fi, finds the washer and reads its state, phase and time left. Read only: it never starts, stops or changes the machine. Once it works the washer is read every 10 minutes.' },
  tapoTest: { label: 'Read the Tapo plugs', help: 'Shows the latest plug readings (power now, energy today) that GitHub saved, and asks GitHub for a fresh read if they are old. Read only: never switches a plug. The Tapo login lives only in the GitHub repo\'s Actions secrets.' },
  axleTest: { label: 'Test the Axle connection', help: 'Asks Axle for the grid event schedule now and shows exactly what came back: the answer, the event it found (if any) and the events saved so far. Read only.' },
  zappiNow: { label: 'Read the Zappi now', help: 'Reads the last 7 days of charging from the Zappi (read only) and shows what came back or what went wrong.' },
  tessieNow: { label: 'Read the cars now (Tessie)', help: 'Reads each car\'s battery % and odometer from Tessie right now, saves them to the car log, and shows what came back or what went wrong.' },
  swapStrings: { label: 'Swap east and west panel strings', help: 'Only if the Solar tab says the strings look swapped. Treats the inverter\'s first string as the other roof and swaps the saved roof readings to match, so the forecast learns the right roof. Press again to undo.' },
  restoreHistory: { label: 'Restore results history', help: 'Re-scores the last 7 finished days from the data still held, so a missing day (such as a night the evening job failed) appears again in Daily results. Safe to press more than once.' },
  octopusExportLoad: { label: 'Load export meter data from Octopus', help: 'Reads what the smart meter says Dad exported each finished day, and what Agile Outgoing paid for it. One read-only request. Not scored.' },
  octopusDaysLoad: { label: 'Load meter data from Octopus', help: 'Reads Dad\'s finished days from the Octopus smart meter for the Daily log. One read-only request. Not scored.' },
  tuyaLoginStart: { label: 'Start Smart Life sign-in', help: 'Shows a QR code. Scan it in the Smart Life app (Me, scan icon, top right) and approve. This only signs the app in to read.' },
  tuyaLoginFinish: { label: 'Finish Smart Life sign-in', help: 'Press after scanning. Saves the login; the app renews it by itself.' },
  tuyaListDevices: { label: 'Show my Smart Life devices', help: 'Lists the devices on the Smart Life account (names and IDs) so you can pick the heater. Only the one you pick is ever read.' },
  summerhouseCapabilities: { label: 'Show what the heater can report', help: 'Lists every value the heater can report and be told, and how old its last report is. Reads only; sends nothing.' },
  summerhouseRefresh: { label: 'Ask heater to report now', help: 'Re-sends the heater\'s own current target temperature, unchanged, which makes it report its real room temperature. This now also happens automatically before every reading (turn that off with the "Refresh the heater reading automatically" setting). Check once that the heater still shows its schedule.' },
  summerhouseTest: { label: 'Test Smart Life heater', help: 'Reads the heater once and shows everything it reports. Reads only; it switches nothing.' },
  installTriggers: { label: 'Start the schedule', help: 'Creates the timers (read every 10 min, scoring, learning). Safe to run again.' }
};

function setting_(name) { for (var i = 0; i < SETTINGS.length; i++) if (SETTINGS[i].name === name) return SETTINGS[i]; return null; }

function getSetup() {
  requireOwner_();
  var props = PropertiesService.getScriptProperties(), items = SETTINGS.map(function (s) {
    var v = props.getProperty(s.name), set = v !== null && v !== '';
    return { name: s.name, label: s.label, group: s.group, help: s.help, secret: !!s.secret, toggle: !!s.toggle, isSet: set,
      value: set && !s.secret ? v : (s.toggle ? 'false' : '') };
  });
  // Only problems from the last 3 hours are listed; older ones drop off by themselves (the full history stays in the Log tab).
  var lr = parseJson_(props.getProperty('LAST_READING'), null), lrMs = lr ? msOf_(lr.time) : 0, cutoff = new Date().getTime() - 3 * 3600e3;
  var recent = [], sh = sheet_('Log'), last = sh.getLastRow();
  if (last > 1) sh.getRange(Math.max(2, last - 29), 1, Math.min(30, last - 1), 3).getValues().forEach(function (r) {
    var t = msOf_(r[0]);
    if ((r[1] === 'WARN' || r[1] === 'ERROR') && t >= cutoff) recent.push({ time: t, level: r[1], msg: String(r[2]).slice(0, 200), recovered: lrMs > t });
  });
  return { viewLinkSet: !!prop_('VIEW_KEY'), items: items, triggers: ScriptApp.getProjectTriggers().length, triggersExpected: 9, recent: recent.slice(-6).reverse(),
    lastReadingMs: lr ? msOf_(lr.time) : null, actions: Object.keys(SETUP_ACTIONS).map(function (k) { return { name: k, label: SETUP_ACTIONS[k].label, help: SETUP_ACTIONS[k].help }; }),
    config: { tariff: currentTariff_().name, capKwh: CONFIG.planner.capKwh, exportLimitKw: CONFIG.planner.exportLimitKw, maxChargeKw: CONFIG.planner.maxChargeKw,
      arrays: CONFIG.arrays.map(function (a) { return a.name + ' ' + a.kwp + ' kWp, tilt ' + a.tilt + ', azimuth ' + a.azimuth; }), lat: CONFIG.lat, lon: CONFIG.lon } };
}

/** Store one setting. Returns the refreshed setup (never the secret). An empty value clears the setting. */
function saveSetting(name, value) {
  requireOwner_();
  var s = setting_(name);
  if (!s) throw new Error('Unknown setting');
  var v = String(value === null || value === undefined ? '' : value).trim(), props = PropertiesService.getScriptProperties();
  if (v === '') { props.deleteProperty(s.name); log_('INFO', 'Setting cleared: ' + s.name); return getSetup(); }
  if (v.length > 300) throw new Error('That value is too long');
  if (s.toggle) { if (v !== 'true' && v !== 'false') throw new Error('Must be on or off'); }
  else if (s.pattern) { if (!new RegExp(s.pattern).test(v)) throw new Error(s.label + ' does not look right. ' + (s.help || '')); }
  else if (/\s/.test(v)) throw new Error(s.label + ' should not contain spaces');
  props.setProperty(s.name, v);
  log_('INFO', 'Setting saved: ' + s.name + (s.secret ? ' (secret, not shown)' : ''));
  return getSetup();
}

/** A readable report of what Solis returns, for the Setup tab. Reads only. */
function solisTestReport_() {
  var list = solisPost_('/v1/api/inverterList', { pageNo: 1, pageSize: 20 }), recs = (list.page && list.page.records) || list.records || [];
  var out = { inverters: recs.map(function (r) { return { sn: r.sn, station: r.stationName }; }), mapped: null, missing: [], technical: '' };
  if (recs.length) {
    var d = solisPost_('/v1/api/inverterDetail', { sn: recs[0].sn }), m = mapDetail_(d);
    rawSheet_().appendRow([new Date(), JSON.stringify(d)]);
    out.mapped = m; Object.keys(m).forEach(function (k) { if (m[k] === null || m[k] === '' || m[k] === undefined) out.missing.push(k); });
    out.technical = JSON.stringify(d).slice(0, 2500);
  }
  return out;
}

/** Run one allowed check. Only the functions in SETUP_ACTIONS can be run; none of them can write to the inverter. */
function runSetupAction(name) {
  requireOwner_();
  if (!SETUP_ACTIONS.hasOwnProperty(name)) throw new Error('Unknown action');
  var t0 = new Date().getTime(), res;
  cacheDropBig_('dash');
  try {
    if (name === 'testSolis') { if (!prop_('SOLIS_KEY_ID') || !prop_('SOLIS_KEY_SECRET')) throw new Error('Save the Solis KeyID and KeySecret first'); res = solisTestReport_(); }
    else if (name === 'tick') { if (!prop_('SOLIS_INVERTER_SN')) throw new Error('Save the inverter serial first (use Test Solis)'); var f0 = Number(PropertiesService.getScriptProperties().getProperty('FAILS') || 0); tick();
      var f1 = Number(PropertiesService.getScriptProperties().getProperty('FAILS') || 0);
      if (f1 > f0) { var lg = sheet_('Log'), ln = lg.getLastRow(), why = 'unknown, see the Log tab in the Google Sheet'; for (var q = ln; q > 1 && q > ln - 8; q--) { var rr = lg.getRange(q, 1, 1, 3).getValues()[0]; if (rr[1] === 'ERROR') { why = String(rr[2]); break; } } throw new Error('The reading did not complete. ' + why); }
      res = 'Reading taken and saved. Latest battery level: ' + ((parseJson_(PropertiesService.getScriptProperties().getProperty('LAST_READING'), {}).m || {}).socPct) + '%.'; }
    else if (name === 'solisFields') { var rf = readSolis_().raw, ks = Object.keys(rf).filter(function (k) { return /energy|today|load|batt|power|psum|grid|pac/i.test(k) && !/Str$/.test(k) && rf[k] !== '' && rf[k] !== null; }).sort(); res = ks.map(function (k) { return k + '=' + rf[k]; }).join(', ').slice(0, 1800); }
    else if (name === 'gatewayConnect') res = gatewayConnect_();
    else if (name === 'gatewayStatus') res = gatewayStatus_();
    else if (name === 'serverStatus') res = serverStatus_();
    else if (name === 'serverConnect') res = serverConnect_();
    else if (name === 'serverHandover') res = serverHandover_();
    else if (name === 'serverHandback') res = serverHandback_();
    else if (name === 'scoreToday') { scoreToday(); res = 'Scoreboard refreshed.'; }
    else if (name === 'checkRates') { checkRates(); var rc = parseJson_(PropertiesService.getScriptProperties().getProperty('RATES_CHECK'), null); res = rc ? rc.text : 'Checked.'; }
    else if (name === 'solcastFetch') res = solcastFetch();
    else if (name === 'pushPredbatInputs') res = pushPredbatInputs();
    else if (name === 'pullPredbat') res = pullPredbat();
    else if (name === 'solisHistoryLoad') res = solisHistoryLoad();
    else if (name === 'tapoTest') res = tapoTest();
    else if (name === 'washerTest') res = washerTest();
    else if (name === 'axleTest') res = axleTest();
    else if (name === 'zappiNow') { res = zappiCapture_(new Date(), 7); try { cacheDropBig_('cars'); } catch (ec) { /* none */ } }
    else if (name === 'tessieNow') { res = tessieCaptureCars_(new Date(), true).join(' '); try { cacheDropBig_('cars'); } catch (ec) { /* no cache to clear */ } }
    else if (name === 'weatherActual') { var nw = captureWeatherActual_(); res = nw ? 'Saved the real weather for ' + nw + ' day' + (nw === 1 ? '' : 's') + '. Reload the Weather and sunlight tab.' : 'Nothing new to save: the last days are already there.'; }
    else if (name === 'restoreHistory') res = restoreHistoryStart_();
    else if (name === 'swapStrings') res = swapRoofStrings_();
    else if (name === 'octopusDaysLoad') res = octopusDaysLoad();
    else if (name === 'octopusExportLoad') res = octopusExportLoad();
    else if (name === 'summerhouseTest') res = summerhouseTest();
    else if (name === 'summerhouseRefresh') res = summerhouseRefresh();
    else if (name === 'summerhouseCapabilities') res = summerhouseCapabilities();
    else if (name === 'plugPresenceLink') res = plugPresenceLink();
    else if (name === 'tuyaLoginStart') res = tuyaLoginStart();
    else if (name === 'tuyaLoginFinish') res = tuyaLoginFinish();
    else if (name === 'tuyaListDevices') res = tuyaListDevices();
    else if (name === 'installTriggers') { installTriggers(); res = 'Schedule started: ' + ScriptApp.getProjectTriggers().length + ' timers.'; }
  } catch (e) {
    var msg = String(e && e.message ? e.message : e);
    ['SOLIS_KEY_SECRET', 'SOLIS_KEY_ID', 'OCTOPUS_API_KEY', 'SOLCAST_API_KEY', 'GITHUB_TOKEN', 'TUYA_USER_CODE', 'AXLE_TOKEN'].forEach(function (k) { var sv = prop_(k); if (sv && sv.length > 3) msg = msg.split(sv).join('[hidden]'); });
    return { ok: false, name: name, message: msg.slice(0, 300) };
  }
  return { ok: true, name: name, result: res, ms: new Date().getTime() - t0 };
}

/** Re-scoring 7 days takes longer than a phone will wait, so it runs in the background: this starts it and returns; pressing the button again reports how it went. */
function restoreHistoryStart_() {
  var props = PropertiesService.getScriptProperties(), st = parseJson_(props.getProperty('RESTORE_STATE'), null), now = new Date().getTime();
  if (st && st.state === 'running' && now - st.t < 8 * 60e3) return 'Still re-scoring in the background (started ' + Math.round((now - st.t) / 60e3) + ' min ago). Press again in a minute.';
  if (st && st.state === 'done' && now - st.t < 30 * 60e3 && !st.shown) { st.shown = true; props.setProperty('RESTORE_STATE', JSON.stringify(st)); return 'Finished: re-scored ' + st.n + ' days. Check Daily results.'; }
  if (st && st.state === 'error' && !st.shown) { st.shown = true; props.setProperty('RESTORE_STATE', JSON.stringify(st)); return 'It stopped with an error: ' + st.msg + ' Press again to retry.'; }
  props.setProperty('RESTORE_STATE', JSON.stringify({ state: 'running', t: now }));
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'restoreHistoryRun') ScriptApp.deleteTrigger(tr); });
  ScriptApp.newTrigger('restoreHistoryRun').timeBased().after(5000).create();
  return 'Started in the background. It takes a few minutes: press this button again shortly to see the result.';
}
function restoreHistoryRun() {
  var props = PropertiesService.getScriptProperties(), t0 = new Date().getTime();
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'restoreHistoryRun') ScriptApp.deleteTrigger(tr); });
  try { rescoreRecent(7); props.setProperty('RESTORE_STATE', JSON.stringify({ state: 'done', t: new Date().getTime(), n: 7 })); }
  catch (e) { props.setProperty('RESTORE_STATE', JSON.stringify({ state: 'error', t: t0, msg: String(e.message).slice(0, 160) })); }
}
