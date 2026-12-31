# The new app (started 31 December 2026)

Runs beside today's app on Dad's server and takes over when every figure has matched for long enough and Billy says so. Until then it is **read only**: it opens today's database read-only, sends nothing anywhere and controls nothing.

## The rules
1. **Facts and figures are kept apart.** Facts are what was read or typed (`reading`, `minute`, `agile`, `car_hour`, `payment`, `meter_day`, `event`, `setting`). Figures are worked out from them (`half_hour`, `day`).
2. **One writer.** Only `build.js` writes figures. It works a day out again whenever anything the day rests on has changed. There are no saved copies of pages.
3. **One place for each rule.** `rules/tariff.js` prices, `rules/energy.js` counters to half hours, `rules/car.js` Billy's car, `rules/money.js` Dad's cost. No other file repeats any of it.
4. **One name for each figure.** `figures.js` lists every figure with its unit and meaning. Screens ask for figures by name; the page never does sums.
5. **Nothing is thrown away.** Facts are only ever added to. Tables without a home here yet are kept whole in `history`.
6. **It has to match.** `check.js` compares it with today's app day by day; the Check screen shows any difference.

7. **The database has a version** (`store.js`, STEPS). A change to it is a new step, never an edit to a released one.
8. **One house, one database.** Everything fixed about a house is in `house.json`; nothing about Dad's house is in the code, so a second house is a second folder.
9. **Nothing ships untested.** The tests go from raw readings to the web address, and the release stops if one fails.
10. **Faults are recorded** (`problem` table, once each with a count), and `/next/health` answers a monitor without a key or any figures.

## Files
`copy.js` facts from today's app, `build.js` figures, `server.js` the web address and the minute-by-minute refresh, `page/` the screens, `house.json` what is fixed about the house, `test/app2.test.js` the tests (`node --no-warnings app2/test/app2.test.js`).

Service `campbell-next` on port 8083, reached at `/next/` on the server's address. Installed by `src/server/update.sh`. `/etc/campbell-next.off` stops it. Its data: `/var/lib/campbell-solar/next/`.
