# One source per figure

Rule: a figure is worked out in ONE place. Everything else reads or sums it. If you add a figure, add it here.

| Figure | The one source | Read by |
|---|---|---|
| Roof forecast (east, west) | `solarForecast_` in Forecast.gs, using `roofKw_` | planner, saved snapshots, Solar tab, scoring |
| All-roof forecast | East + West (never corrected on its own) | everything |
| Solar learning record | PVCheck: the two roofs' uncorrected figures added up | `learnedCal_` |
| Roof learning | RoofCheck, `learnedRoofCal_`, anchored to the whole-system factor | `solarForecast_` |
| Forecast saved at the time | Forecasts + RoofForecasts, written in the same plan run | planner replay, day picker, Solar tab |
| Rest-of-today adaptation | `adaptiveCorrect` (Planner.gs) | planner, day picker, scoring; the Solar tab applies the same ratio |
| Blend (all) | East blend + West blend (`saveBlend_`) | Solar tab, scoreboard |
| Planner caution (hedge) | `learnedHedge_` (Tune.gs), applied only inside the planner | planner, scoring |
| Import price | `importRate_` -> `tariffAt_` (Config.gs): live Octopus listing for today onward, typed rates for the past | planner, scoring, day picker, Daily results, Cars, Projection, Reconcile |
| Standing charge | `standingAt_` (Config.gs) | Daily results, day picker, scoring, Tariffs |
| Export price | Prices sheet (Agile outgoing), `priceMap_` | planner, scoring |
| A saved day's solar totals | `packPvTotals_` (Day.gs) | Solar accuracy, Solar tab |
| kWh from half-hour kW (page) | `kwhSum` / `kwhPair` (Index.html) | Solar tab tiles and notes |
| Night base load trimming | `trimmedMean_`, `median_` (Day.gs) | base load, pre-solar base |
| Whole-system made | East + West strings where both exist, else the inverter reading | Solar tab |

## Known, intended differences
- Overview "Solar today" is the inverter's own daily counter; other figures add up the 10-minute readings. A Data check compares them.
- Projection (months ahead) has its own seasonal solar and load model; it is never used for the next 48 hours.
- Battery efficiency: the planner uses the learned fit (`lossFit_`); scoring calibrates a per-day value (`calibrateEta_`) so the Solis path reproduces what it really cost.
- Half hours rebuilt from saved weather use today's calibration, because the calibration at the time was not saved.
- Export income: real exported kWh (inverter counter, per half hour) x the published Agile Outgoing price for that half hour (Prices sheet; the typical price for that half hour if not yet published), counted from EXPORT_LIVE_FROM (default 2026-11-28). Before that date exports earn nothing, so past costs match what was really billed. One calculation (Score.gs scoreWindow_); Day, Overview and Results all read its result (Daily column export_income_p).
- Export limit: 6 kW of power (DNO letter); there is no daily energy limit (exportDailyKwh = 0).
- Typical half-hourly load: the planner uses `loadModel_` (weekday-weighted); the Base load page shows a plain average of saved days.

- Car battery % and odometer: Tessie (read-only GET, api.tessie.com) saved to the CarLog sheet every half hour when changed; typed readings in the Cars tab go to the same CarLog, so the Cars tab has one source. Needs TESSIE_TOKEN and each car's VIN in Settings.

- Car charging cost (Zappi.gs): kWh and hour come from the Zappi via myenergi (read only, hourly); grid kWh priced at the import rate in force, spare-solar kWh at the export rate. Which car is set by ZAPPI_CAR.

- Solar forecast (Forecast.gs, Learn.gs roofFactor_): each roof is its own model corrected only from its own string readings; the whole-system forecast is east + west added up, with no whole-system correction. Orientation fitting, sun-position shading and Hay-Davies transposition are planned, not built.

- Solis 5-minute day copies (SolisDays.gs `solis5ArchiveIfDue_`): one read-only inverterDay call per finished day, saved to `archive/solis5/<date>.json` (both strings, AC power, battery, grid, load, state, limits). Yesterday after 01:30, then back to ARCHIVE_FIRST; max one call every 20 min and 12 a day. Read by the separate Solar-Model engine, which makes no Solis calls itself.

- Panel readings share (PvNow.gs `pvNowShareIfDue_`): last 2 hours of PVDetail rows to `live/pv-now.json`, at most every 20 min, daylight only. No extra Solis calls. Read by Solar-Model for its next-hours correction.

- Solar-Model link (SolarModel.gs `solarModelIfDue_`): with SOLAR_MODEL_TOKEN set, starts the separate engine's GitHub runs (forecast every 30 min 05:00-21:59 UTC, nightly learning 02:15-05:00 UTC) and emails its daily summary (forecast/daily_email.txt on its data branch) from 07:50 UK time to DIGEST_EMAIL, else ALERT_EMAIL, else this Google account.
