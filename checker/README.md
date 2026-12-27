# The separate checker

`checker.py` works each finished day out again from the inverter's raw records, the smart meter's totals and Octopus's own prices, and sets the answer beside the app's.

**Keep it separate.** Nothing from `src/` may be imported, copied or generated here, and a mismatch is never "fixed" by copying the app's method. Find out which side is wrong first.

- Runs in `.github/workflows/checker.yml`; the report is `live/checker.json`, shown in the app as "Separate checker" (System, and Home when something doesn't match).
- Try it: `python3 checker/checker.py --days 15 --offline --show` (offline uses the app's copy of the prices). Tests: `--test`.
- The smart meter's totals and the charger's hours still come through the app, because only the app has the keys.
