# Source of the Solar controller app (the one copy)

Since 9 Dec 2026 this `src/` folder is the only source of the Apps Script app. Edit files here, then:

```
node src/make_bundle.js && node src/make_web.js          # builds src/paste/ and src/web/
cp src/paste/* apps-script/ && cp src/web/* web/          # and src/web/* into the solar-shadow-web repo
cp src/build_no.json build_no.json
```

Pushing runs `.github/workflows/deploy-apps-script.yml`: it first checks that `apps-script/Code.gs` is exactly what `src/` builds, runs every test
(`src/test/*.test.js`, about 6 minutes) and the watchdog test, and only then deploys. A change made straight to `apps-script/Code.gs` fails the check.

---

# QUICK START (the easy way)

You only paste THREE things, all in the `paste/` folder: `Code.gs`, `Index.html`, `appsscript.json`.

1. Go to sheets.google.com and make a blank Sheet called "Solar controller" (in your own Google account).
2. In the Sheet: **Extensions > Apps Script**. A code editor opens.
3. Left side, click the cog **Project Settings** and tick **"Show appsscript.json manifest file in editor"**.
4. Back on **Editor** (the `<>` icon): open `appsscript.json`, delete everything in it, paste in the contents of `paste/appsscript.json`.
5. Open `Code.gs`, delete everything, paste in the contents of `paste/Code.gs`.
6. Click **+** beside Files, choose **HTML**, name it exactly `Index`, delete what is in it, paste in `paste/Index.html`.
7. Click the **Save** icon. In the function box at the top choose `setup` and press **Run**. Google asks permission: click Review permissions, choose your account, then Advanced, then "Go to ... (unsafe)", then Allow. (This is normal for your own scripts. It includes "see your email address", which is how the app knows it is you.)
8. Click **Deploy > New deployment**, cog **Select type > Web app**. Execute as: **Me**. Who has access: **Anyone with a Google account** (the code only lets you in, plus anyone you give the view link to). Press Deploy and copy the web app link. Open it and bookmark it. Open its **Setup** tab to paste the Solis keys.

After any later code change you must paste the new files and use **Deploy > Manage deployments > edit > New version**.

---

# Solar controller: shadow mode

Reads Dad's inverter every 10 minutes, logs it to a Google Sheet, fetches Agile Outgoing prices and the solar forecast, and works out what it *would* do. It sends nothing to the inverter. Solis AI stays in control.

Free to run: Google Apps Script plus a Google Sheet. Excel reads it through Power Query. A dashboard page (phone or desktop) shows the live readings, the plan and the scored comparison.

## Status: what has and hasn't been tested

- Tested: the planner (matches an exhaustive search; never breaks the 11% reserve or the export rules) and the whole Apps Script project against a mock Google environment with fake Solis, Octopus and Open-Meteo responses. The Solis signing was checked against an independent HMAC.
- **Not tested against the real Solis API.** Field names in `Solis.gs` are looked up under several likely names and may need adjusting after the first real response (steps 5 and 6).
- **Not verified:** that Apps Script can reach Solis on port 13333 and send the Date header. If step 5 fails on this, use the fallback in `fallback/`.

## Setup (about 30 minutes)

1. **Google account.** Use a dedicated one for this. Create a Google Sheet called "Solar controller".
2. **Add the code.** In the Sheet: Extensions > Apps Script. Delete the default `Code.gs`. Create a file for each `.gs` file in this folder (same names, paste the contents) and an HTML file called `Index` with the contents of `Index.html`. In Project Settings tick "Show appsscript.json manifest file" and paste in `appsscript.json`.
3. **Keys go in the dashboard, not the code.** Do step 8 (the dashboard deployment) first, then open the web app and use its **Setup** tab to paste the Solis KeyID and KeySecret, the Octopus, Solcast and GitHub details, and the alert email. They are stored privately in the Google project and never shown again, logged or sent back. (You can still use Project Settings > Script Properties instead.) Add `Setup.gs`, `Solcast.gs` and `Github.gs` with the other files.
4. **Run `setup`** (pick it in the function list, press Run, approve the permissions). The tabs appear in the Sheet.
5. **Test Solis.** Use the Setup tab's **Test Solis** button (or run `testSolis` and open the Execution log). You should see your inverter's serial number and a block of fields. Put the serial in `SOLIS_INVERTER_SN`. Then check the line "Mapped reading" against the Solis app at the same moment: battery %, house load, solar power. Blank values mean the field name needs adding in `mapDetail_`. Send me the log (remove the serial first) and I'll fix the mapping. The signs of grid and battery power also need checking against the app.
6. **Run `tick` once.** Check that Readings, Prices, Plans and PlanLatest have rows, and Log has no errors.
7. **Start the schedule** with the Setup tab button (or run `installTriggers`). It creates five triggers: read (every 10 min, plans each half hour), score today (30 min), close the day (00:20), checks (06:40), weekly learning (Sunday 03:00).
8. **Dashboard.** Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone with a Google account (the code only lets YOU in, plus anyone you give the private view link to; see below). Open the link on your phone and add it to the home screen.
9. **Excel.** In the Sheet: File > Share > Publish to web > choose the PlanLatest tab, format CSV. In Excel: Data > From Web, paste the link. Anyone with the link can read it, so publish only that tab, which holds no keys. For the privacy-levels error, set Query Options > Privacy > "Ignore the Privacy Levels".

## Things to confirm in `Config.gs`

- The roof arrays: tilt, direction and the split of panels. I assumed 11 panels each on east and west at 35 degrees.
- `maxChargeKw` and `maxDischargeKw`: I assumed 5 kW. Use the real battery and inverter limits.
- The tariff entries. The second one (from 28 Nov) uses Flexible Max rates, 6.5p and 38.62p. Update it to what Dad actually picks.
- `agileOutgoingProduct`: the research gives `AGILE-OUTGOING-19-05-13`. If the Prices tab stays empty, the code is wrong.

## When things change

- **Export approved:** set `EXPORT_ENABLED` to `true`. Start the fresh two-week comparison from that date.
- **Grid-charged battery export is paid (Dad's information, capped at the DNO-approved limit; get it in writing):** set `BROWN_EXPORT_OK` to `true` together with `EXPORT_ENABLED`. `exportLimitKw` in `Config.gs` must equal the DNO figure.
- Until then the planner never exports more than the solar surplus.

## What the planner does

Looks 48 hours ahead in half-hour slots and finds the cheapest plan for the battery, using the Go or Intelligent Go import rates, the Agile Outgoing export price, a cautious solar forecast (80% of Open-Meteo's) and a learned house load. It only reports a plan. Live control, with a daily cap on writes to the inverter, is a later step.

## Test results (read this before trusting the planner)

Two tests in `test/`. Neither is Dad's real savings.

1. `node test/planner.test.js`: synthetic weeks, plus an exhaustive-search check. In summer with export on, the single-forecast planner closed about 64% of the gap between a plain "fill overnight, then self-use" schedule and the perfect-hindsight plan. In winter it roughly tied or slightly lost.
2. `node test/backtest.js`: Dad's **real daily solar and house-use totals** (22 days, 30 Oct to 20 Nov, from the tracker and SolisCloud app), with modelled half-hour shapes, simulated solar forecast error (plus or minus 25%) and Agile Outgoing prices from the tracker's average shape. It ignores what the battery really did.

No hindsight: the live code uses only forecasts, published prices and past readings. In the backtest the solar forecast for each day comes from a weather-based model fitted on the other 21 days (never on that day), and the house-use forecast is a smoothed average of earlier days. Earlier versions gave the planner a noisy copy of the real solar curve, which flattered it; that is removed. Hedge 0.8 was still chosen on this same data, so treat it as in-sample.

Backtest results, GBP over 22 real days (30 Oct to 20 Nov). Plain overnight fill vs planner (anchored, switch if gain > 0p). "Perfect hindsight" knows everything in advance and is a reference only, not a target:

| Case | Plain fill | Planner | Perfect hindsight |
|---|---|---|---|
| Go, export off | 59.39 | 59.81 | 58.11 |
| Go, surprise usage | 63.25 | 63.80 | 62.02 |
| IOG Flex Max, export off | 54.69 | 55.88 | 53.65 |
| IOG Flex Max, export on | 52.90 | 53.40 | 51.35 |

What this means: in winter there is almost nothing to win. Even perfect foresight beats the plain overnight fill by only about 1 to 1.5 GBP over 22 days (2 to 3%, roughly 6p a day). With real forecasts the planner is 40p to 1.2 GBP worse than the plain fill, so in winter the live rule should be the plain fill and the planner should only advise. An earlier version of this table showed a 9 to 10 GBP gap to the ceiling; that was an accounting bug (the ceiling left out battery wear) and has been fixed. The planner's value is expected in spring and summer, from export timing, and cannot be tested until then.

Model check: real imports averaged 15.6 kWh a day and the model's plain schedule 18.9, so Dad's real system already wastes little solar and the real headroom is smaller than the model suggests.

Rejected after testing: changing the value of leftover battery energy (6.5p to 35p). Two of my early comparisons used inconsistent accounting and were discarded.

The shadow run uses the two-stage planner. The report (to build) will also compute the plain overnight fill from the logged readings, so the comparison covers Solis AI, the plain fill and the planner.

## With grid-charged export allowed (`node test/brown_export.js`)

Real 22 days, Intelligent Go import rates, export on, grid-charged export paid, leak-free solar forecast, Agile export prices from the tracker's average shape (not real day-by-day prices). Cost over 22 days, lower is better: plain overnight fill 52.90; planner 45.52 (saves 7.38, about 34p a day, 73% of what perfect hindsight saves, which is 42.77). About 120 pounds a year if that held, but it rests on average Agile prices, so treat it as an estimate. Not yet checked: how many extra battery cycles this uses against the 45 a month warranty guide.

## A full year of best estimates (`node test/year_sim.js`)

Nov 2025 to Oct 2026, 14 sample days per month scaled to the month. Solar = typical monthly sunlight with random cloudiness x the calibrated roof factor x a tree-shading recovery; house use by season (about 23 kWh a day in winter, 16 in summer); Agile Outgoing prices = the tracker's 12-week average shape with a random daily level (mean 1.0, so no seasonal price pattern); solar forecast with a random 25% error. Intelligent Go rates, export on, grid-charged export paid, no hindsight. Energy cost only, no standing charges, no car.

Result (GBP a year, lower is better): plain overnight fill 382, planner 279, perfect hindsight 233. The planner saves about 102 a year over the plain fill, 69% of the 149 that perfect foresight would save (it was 65% before the battery grid was made finer, 60 to 120 levels). Most of the value is in spring and summer. This is one random year of assumed prices and sunshine, so allow roughly half to double. It does not include the extra battery cycles this uses.

What limits it (`node test/year_sweep.js`, four sample months): even with a perfect solar AND house-use forecast the planner reaches only about 86% of perfect, so about 14% is structural (the inverter can only be told to grid-charge or export; it cannot be told to hold the battery). A perfect house-use forecast alone adds about 7 points, a perfect solar forecast about 1, and the solar hedge, anchoring and on-the-fly corrections made no real difference. The better house-use forecast is the remaining lever.

An earlier 22-day winter test used export prices 25% too high (a coding slip in the random price level, now fixed), so its 7.38 GBP saving was overstated.

## 1,000 random scenarios (`node test/monte_carlo.js 1000 5`)

Each scenario is 5 random days: random month, cloudiness, house use (85 to 115%), export price level (0.6 to 1.6 times the tracker's average shape), tree shading (0 to 15%) and forecast quality (15 to 35% error). IOG rates, export on, grid-charged export paid, no hindsight; planner = the plain 120-level DP. GBP per day against the plain overnight fill:

| Group | Planner saves | Perfect saves | Share of perfect | Beats plain in |
|---|---|---|---|---|
| All 1,000 | 0.49 | 0.61 | 80% | 87% |
| Winter (Nov to Feb) | 0.15 | 0.22 | 72% | 78% |
| Spring and autumn | 0.48 | 0.63 | 77% | 88% |
| Summer (May to Aug) | 0.83 | 0.99 | 84% | 96% |
| Cheap exports (under 0.9x) | 0.13 | 0.27 | 47% | 66% |
| Pricey exports (over 1.3x) | 0.90 | 1.02 | 88% | 100% |

Worst single scenario: planner 0.48 GBP a day worse than plain (cheap export prices, winter). The average price level here is 1.1x, so the average is a little above the year simulation. Not tested: the live anchored version (it was equal to the plain DP in the sample-month sweep).

## Solar yield model and learning

`python3 analysis/solar_yield.py` calibrates output against real daily sunlight on 22 real days (30 Oct to 20 Nov) and tests it leaving one day out. Result: 6.2 kWh made per kWh/m2 of horizontal sunlight. Daily error 1.7 kWh against 2.7 for an average day and 2.0 for the old monthly model (which runs 8% high). Calibrating on the first 11 days and predicting the next 11 gave 1.6 kWh error and +4.5% on total energy, so it holds up on days it hadn't seen. Year estimate: about 5,800 kWh with no shading recovery, up to about 6,600 if the tree costs 15% in winter. The installer's 8,262 kWh looks optimistic. Only Oct to Nov is measured, so summer is extrapolated. Weakest spots: very dull days (11 Nov made 3.8 kWh on almost no recorded sunlight) and one odd day (20 Nov made 9.6 on 0.84 kWh/m2), both probably weather-data error.

What the code does with it:
- `Config.gs`: `pvPerformance` is now 0.58 (calibrated, was 0.85) and `shadeRecovery` raises forecast output by up to 12% as the sun climbs (an assumption about the tree, to be learned).
- `Learn.gs`: each tick logs forecast against real solar in the `PVCheck` sheet. The learner turns the last 21 days into one correction factor (recent days count most, starts at 1.0, ignores ticks where the battery is nearly full because the inverter throttles the panels). It corrects the tree shading, panel orientation errors and anything else.
- The planner's default margin to leave the fill-to-100% plan is now 0p (best in the real-day backtest).
- Check: `node test/learn.test.js`.

## Solis Cloud limits found in Predbat's source (reviewed 23 Nov 2026)

- Predbat's `solis.py` says SolisCloud allows about 200 OpenAPI requests per account per day, after which calls are refused until reset. But the same file polls `inverterDetail` every 60 seconds (1,440 a day), so the 200 limit probably applies only to some endpoints (likely register reads and writes). UNCONFIRMED: ask Solis. Our shadow tick uses about 48 requests a day. A schedule change reads the old value, writes and reads back, so it costs several requests per register.
- Verified register numbers (CIDs) used by Predbat: storage mode 636; battery reserve SOC 157; over-discharge SOC 158; charge slots 1 to 6 enable 5916 to 5921 and discharge enable 5922 to 5927 (TOU V2 mode 6798); allow-export 6962; max export power 499. Our earlier note of 696 for the feed-in limit does not match Predbat's usage and is unverified. Never write any of these until the read-only run passes.
- On TOU V2 only one of a slot's charge or discharge enables stays on; reserve must be at least 1% above the inverter's minimum SOC or writes are refused; the inverter timezone must match the controller's.
- Writes use the old value as a check (`yuanzhi`) and are confirmed by reading back.

## Shadow run: Solis AI vs our software (read-only)

Solis AI keeps running the battery. Our planner plans "as if in control" and each day is replayed against the same real solar, house use and prices. Four runs are scored: Solis AI (actual, from the inverter counters), ours, perfect hindsight (benchmark only) and a plain overnight fill (yardstick). All are cost = grid cash + 3p/kWh battery wear, with energy left in the battery valued at 6.5p x 0.95 so a fuller end is not punished.

**Read-only.** There is no write code. `solisPost_` only allows inverterList, inverterDetail, stationDetail and userStationList and throws on anything else.

**No hindsight.** Every plan saves its raw solar forecast, load forecast and hedge in the `Forecasts` sheet at the time. Replay uses only snapshots made at or before each slot (older than 6 slots: neutral guess). Export prices count only if published by 4pm the day before. The hedge is tuned only on past days and applied as it was. A day counts only with 80% reading coverage and 90% forecast coverage; partial days are shown greyed and excluded from totals.

**Sheets:** Readings, Forecasts, Daily (one row per finished day), Tuning, Reconcile (Solis import vs Octopus meter, about 2 days late), Rates (published vs configured tariff), plus Plans, PlanLatest, Prices, PVCheck, Log. Forecasts, Plans and PVCheck rows are pruned after 21 days.

**Learning:** solar calibration, recency-weighted house load profile (half-life 14 days), weekly solar-hedge tuning (0.5 to 1.0, needs 7 usable days and a clear gain, logged in Tuning).

**Octopus:** public rates need no key. For the meter check add `OCTOPUS_API_KEY` (a new key; the earlier one was exposed and must be regenerated), `OCTOPUS_MPAN`, `OCTOPUS_METER_SERIAL`.

**Solis ticket:** "API Request - System Owner" from Dad's SolisCloud login (plant ID, inverter serial; answer No to firmware and settings-change permissions). Remote Control is separate and not needed.

**Unverified:** real Solis field names and signs; Solis daily request limit; real Apps Script replay speed (6-minute limit); Rates.gs and Reconcile.gs against live Octopus; IOG product naming; day boundary is calendar midnight (23:30 IOG slot lands in the previous day); summer behaviour. The replay is a model of the battery, so a real run may differ slightly.

Tests: `node test/score.test.js`, `test/appsscript.mock.test.js`, `test/planner.test.js`, `test/learn.test.js`.

## Predbat as a fifth competitor (read-only, free)

Predbat's real planner is replayed on every finished day, from the same saved forecasts and prices as ours, with its default settings, and scored the same way. It appears as an extra line and column on the dashboard. It controls nothing.

How it runs: Apps Script cannot run Python, so a free scheduled GitHub Action does it.
1. Make a PRIVATE GitHub repo and upload this whole folder (Predbat's code is not included and is cloned fresh by the Action from its own page; its licence is personal use only, so keep the repo private and never redistribute).
2. Create a fine-grained token for that one repo with "Contents: Read and write". In Apps Script Script Properties add `GITHUB_TOKEN` and `GITHUB_REPO` (owner/name). Never paste the token in chat.
3. That's it. After each day closes (00:20) Apps Script writes `inbox/<date>.json`; the Action (`.github/workflows/predbat.yml`) replays it and commits `outbox/<date>.json`; the 06:40 check reads it into the `Predbat` sheet. Expect each day's Predbat result to appear a day after the other lines.

Tests: `node test/appsscript.mock.test.js` (hand-off), and `PREDBAT_DIR=<path to batpred/apps/predbat> python3 predbat/test_replay.py` (battery physics identical to Planner.gs, sanity, and no hindsight on Predbat itself).

Honest limits: default Predbat settings, not Dad's tuned ones; it plans from our frozen forecasts, not from Solcast or its own forecast source; it replays once a day, so it has no live "today" figure; its charge decision is read from its first planned charge window and the battery is simulated with our physics; the real Action run, GitHub API calls and the Predbat version drift (it is cloned at its latest version each run, the version is stored in the sheet) are untested live. The replay took about 3 s per day in testing.

## Solcast comparison (free, read-only)

Make a free Solcast "hobbyist" account and add one rooftop site per roof (east, west) using the real tilt and direction. Script Properties: `SOLCAST_API_KEY`, `SOLCAST_SITE_IDS` (comma separated). `installTriggers` already schedules four fetches a day (06, 10, 15, 21); capped at 8 calls a day (hobbyist limit believed to be 10, unconfirmed). Each forecast is saved with its time. After each day closes, `ForecastCompare` records how far Open-Meteo and Solcast were from the real solar, day-ahead (last forecast made before midnight) and 3 hours ahead, on half hours where both existed. The dashboard shows the table and says "too early" until 7 days exist. Note Open-Meteo includes our learned correction for the panels and Solcast is used as it arrives, so this answers "which forecast should we use", not which raw model is better. Not yet done: feeding Solcast into Predbat as its own forecast (a second Predbat line).

## Still to build

1. Live control with guard rails, only after the shadow run shows a clear, honest win.
2. Solcast blend.
3. Heater control through Tuya.

## Who can see what (you own it, Dad views)

Deploy the web app under your own Google account: Execute as Me, access "Anyone with a Google account". The code then recognises you as the owner by your Google sign-in. You see everything, including the Setup tab (keys, buttons, settings). In Setup, press "Create a new link" to make a private view-only link for Dad: it shows the live dashboard and nothing else, with no keys and no buttons. Anyone without that link, even if signed in to Google, sees "This page is not available". "Remove the link" or making a new one cancels the old link. Since Dad's Solis and Octopus keys are stored in your Google project, make sure he is happy with that; he can regenerate them in SolisCloud and Octopus at any time to cut access.


## Live Predbat (today so far)
About once an hour (at the end of the 30-minute scoreboard job) the app hands "today so far" to the private GitHub repo (live/in.json). The Action replays Predbat's planner and writes live/out.json; the next scoreboard run collects it. The Today section then shows Predbat beside the others, with every bar stopped at the moment of Predbat's latest answer so the comparison is fair. It uses about 720 of GitHub's 2,000 free Action minutes a month. Needs no extra timer, but the repo needs the files in predbat/ and .github/workflows/ from this project (live/in.json is created by the app).


## Activity tab and Octopus meter days
- **Activity** shows a 24-hour timeline per timer job (green worked, red failed, hollow due later) and a table of last run and result. It reads a small `Runs` sheet that each job writes to. It reports only; it cannot change anything.
- **Load meter data from Octopus** (Setup) reads finished days from the Octopus smart meter in one read-only request (needs the Octopus key, MPAN and meter serial). The Daily log then uses the meter's grid import and cheap-rate import for those days (marked "meter"). It also tops up each morning. Never scored.

## Daily log comparison
A dropdown on the Daily log picks the yardstick: Ofgem price cap (26.32p, 54.83p/day, no VAT until March 2027), a best fixed rate (enter the unit rate, standing charge and a name in Setup under "Daily log comparison"), or the same tariff with no solar or battery (from days our own readings cover; stored as `nosolar_cost_p` in Daily). "Off" hides the comparison and just shows cost. The choice is remembered in the browser.

## Summerhouse monitor (read-only)
`Summerhouse.gs` reads the Smart Life heater with the account's User Code login (GET only; a lock allows just the home list, the device list and the one configured heater) on every inverter read (10 min, no new timer). Each sample stores room temperature, whether it is heating, power (if reported) and the outside weather held from Open-Meteo (temperature, wind, sunshine, cloud). When Open-Meteo is refusing us, the outside weather comes from MET Norway (free, no key, kept in its own copy so the solar forecast is untouched). From the history it fits: heat loss per degree of gap (and extra loss per m/s of wind), sunshine gain, and heater warm-up rate, then the Summerhouse tab shows the 48-hour chart, what it has learned and a "try it" calculator. Setup needs: the Smart Life User Code (Smart Life app: Me, Settings, Account and Security, User Code), then in Setup press "Start Smart Life sign-in", scan the QR code it shows in the Smart Life app (Me, scan icon) and approve, press "Finish Smart Life sign-in", press "Show my Smart Life devices", copy the heater's ID into "Heater device ID", and press "Test Smart Life heater". This is the app's own separate login, not shared with any other project. The app renews the login itself; if it ever says the login has expired, repeat Start and Finish. The one exception to read-only is the manual "Ask heater to report now" button: it re-sends the heater's own current target temperature unchanged (the lock allows exactly that one command to that one device; nothing runs it automatically). The sign-in code is a port of the `tuya_sharing` library and is tested against its output, but it has not been run against the real Smart Life service.


## Our software tab
`Brain.gs` feeds a page that shows, read-only: what our planner would do right now and why (in plain words, with a block-by-block plan), what it has learned and whether each part adapts (solar correction, solar caution, house-use pattern, summerhouse model), where its information comes from and how fresh each source is (Solis, prices, Open-Meteo, the MET Norway backup, Solcast, Octopus meter days, the heater), which weather values it has kept for the heater samples, and recent self-tuning changes and warnings. It says plainly what it does not do yet: the planner does not use outside temperature or wind for house use, and still uses a fixed guess for the summerhouse heater.


## Looking back at earlier days

The Today section on the dashboard has Earlier / date / Later / Today controls. Pick any day since 29 Oct and you get the same four-way scoreboard and battery chart for that day, plus half-hour charts of solar and house use (with the forecast it had at the time), price, grid bought/sold and battery charge/discharge, an hour-by-hour table and notes on any gaps.

Days from before the app started (or the part of a day before the first reading) are filled from SolisCloud: press "Load past days from Solis" in Setup. It does 5 days per click; press again until nothing is left. Filled readings only ever fill gaps, never replace live ones. Days with no saved forecasts stay marked partial and show actual flows only.

## Tariffs tab

Scans Octopus's public product list (no key) for the region of the postcode in Setup (default region A) and prices your real half-hour grid purchases from the last 14 full days on every open deal, next to the current deal. Press "Scan Octopus deals now" (owner only); Dad's view-only link shows the saved scan.

EDF and E.ON Next one-rate deals are added from the free Tariff Tracker feed (tarifftracker.io, CC BY 4.0, no key). British Gas, Scottish Power and others publish no prices, so type their rates into the `OtherTariffs` sheet (name, standing charge p/day, day rate p/kWh, optional night rate with start and end hour, term) and scan again; they show in purple. The battery was run for the current tariff, so time-of-use and Agile rows are a little pessimistic; export earnings are left out; a few winter days will not rank deals the way summer does.

Octopus, EDF and E.ON Next are all read from their own open Kraken product feeds (api.octopus.energy, api.edfgb-kraken.energy, api.eonnext-kraken.energy), time-of-use deals included. The EDF and E.ON addresses could not be checked from the build environment, so the tab prints a per-supplier line (deals priced or the error); if a supplier's own feed fails, Tariff Tracker's one-rate deals fill in for it.

## Heater refresh and Setup tidy-up

Before each saved reading (every 10 minutes) the app re-sends the summerhouse heater's own target temperature, unchanged, which makes the heater report its real room temperature. Turn it off with the "Refresh the heater reading automatically" setting (type off). After a failure it waits 30 minutes before trying again. It needs no new timer, so there is nothing to restart.

The Setup tab now groups its buttons into small chips (Predbat and heater tools only appear once those are set up), and each settings group folds away with a "n of m set" badge.

The Tariffs tab shows only deals this house can take by default: Octopus's own "restricted" flag, special-offer names (Zero, staff, pilot...) and deals needing equipment the house lacks (electric car, heat pump) are left out, with the reason listed. Equipment is set in Config.gs (`equipment`); `ev` is already true: Billy's Tesla charges at Dad's house from 28 Nov 2026. Calls to the supplier feeds are paced and retried so Google's "invoked too many times" limit does not stop a scan.

## Import plus export ("full picture") in the Tariffs tab
Each import deal is paired with the best export deal its supplier offers (Octopus export needs Octopus import, EDF with EDF, E.ON Next with E.ON Next; Flux import and Flux export only as a pair) and ranked by net cost per day = import cost minus export earnings. Until export is approved, earnings are estimated from unused solar. Suppliers that publish no prices can be typed into the `OtherExports` sheet (name, p/kWh, needs: octopus, edf, eonnext or any). Old scans (before this update) show a notice; press "Scan deals now" to refresh. `Config.gs` now records the car (`cars`: Tesla Model 3 LFP 60 kWh from 28 Nov, charging at the house).

## 12 / 18 / 24 / 36 month projection (Projection.gs)
Deals are compared over the same months: each fixed deal over its own term (12, 18, 24...) against what the current deal would cost over those months, or every deal over one chosen horizon. A "best tariff" box shows the best overall, best fixed (fixed price) and best variable (price today and expected price).
- **Adaptive:** every complete day is saved once in the `UsageDaily` sheet. Each future month blends real recorded days with a UK seasonal shape scaled to this house; more days = more weight on real data. The "How reliable is this?" panel shows days recorded, months with real data and the model correction.
- **Price outlook:** the `PriceOutlook` sheet holds the price level against today's rates by month (seeded +26% from Jan 2027, Cornwall Insight bill-level forecast, 18 Nov 2026; edit it when Ofgem confirms). Fixed deals stay flat for their term; variable/tracker/Agile follow it; the low-high range widens 1% a month (Config.gs `projection`).
- **Export:** modelled per day from solar left after the house, capped at `planner.exportDailyKwh` (6 kWh/day, UKPN) over dull/normal/bright days.
- Car: add `projection.extraKwhPerDay` until recorded days include the Tesla.

## Live cost of the day, and the car advisor
- **Live cost card** (top of the day view, refreshed every 10 minutes for today): cost so far split into bought, sold and standing charge, a projection to midnight from the same half hours of the last 7 finished days (with a range), the plain-overnight-fill comparison, and a "what each half hour cost" chart.
- **Cars tab (advice only):** Intelligent Go does the charging; the advisor never talks to a car or charger. It uses battery % and odometer readings typed in the Cars tab (CarLog sheet), estimates the battery now, typical day/week miles, and plans the next 7 nights for one charger (one car a night) so neither car drops below CAR_MIN_PCT (20), charging to CAR_TARGET_PCT (90), with a periodic full charge for LFP cars. It also shows spare solar by month (above the 6 kWh/day export limit) for the cars. Settings under "Electric cars": CAR_ADVISOR (on/off, default on), CAR_DAD (off until Dad has a car) with CAR_DAD_MODEL, CAR_DAD_KWH, CAR_DAD_MPKWH, plus CAR_BILLY_MPKWH, weekly mile estimates, min and target levels. Reading the car's battery automatically (Tesla Fleet API or a charger like myenergi) is not built: pricing and terms are unchecked and it needs each owner's consent.

## Phone app feel
On phones (under 700px wide) the tabs move to a bottom bar (Dashboard, Daily log, Tariffs, Cars, More) with a "More" sheet (Activity, Our software, Summerhouse, Setup), tap targets are bigger, inputs are 16px (no iOS zoom), and when opened from the Home Screen you can pull down to refresh the current tab. Add to Home Screen full-screen mode comes from the `apple-mobile-web-app-capable` meta tag set in `doGet` (re-add the shortcut after a change).
