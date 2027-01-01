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
    if (r[1] === 'ok' && !skipDay_(ds)) dates.push(ds);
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
