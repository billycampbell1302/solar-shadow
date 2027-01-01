/*
 * How sure each day's solar forecast is, and whether Helm should plan on it (25 Dec 2026, Billy).
 *
 * The solar engine grades each coming day by how far the weather models disagree, and refits that every night (Solar-Model solarmodel/confidence.py).
 * Here:
 *  - confStore_ keeps each day's grade and range as they stood before the day began (SOLAR_CONF, 60 days);
 *  - Helm's plan can be weighted by it: the overnight charge is sized across that day's own range (robustRangeScen_), and the plan counts on less of the
 *    forecast sun the less sure the day is (robustLean_, strength CONF_LEAN);
 *  - confTrialOne_ replays one finished day twice, as Helm was and weighted, and keeps the difference in money (CONF_TRIAL, 90 days);
 *  - confGate_ turns the weighting on by itself once it has saved money by more than chance, and off again when the last 30 days no longer show a saving.
 * Strength 0.6 (26 Dec 2026): 30 real days, 25 Nov to 25 Dec, saved 16p (0.5p a day, t 1.6), and the same caution every day did as well, so it isn't proven.
 * Over a made-up year it is worth nothing overall: it leans towards helping January to April and costing June to August. Hence the gate.
 * Setting PV_RANGE_CASES: auto (default, the gate decides), on, off. Helm is a dry run, so none of this touches the battery.
 */
var CONF_GATE = { days: 60, minDays: 21, minSaveP: 20, t: 1.3, keepDays: 30 }, CONF_LEAN = 0.6;

/** Pure: add the feed's grades to the store. Coming days (after today) are updated until they begin; past days only ever come from the engine's own
 *  no-hindsight record (feed.confidence.past) and never replace what was saved at the time. Returns the new store, or null if nothing changed. */
function confMerge_(store, feed, todayStr) {
  var out = {}, ch = false, ok = function (c) { return c && isFinite(c.clo) && isFinite(c.chi) && c.clo > 0 && c.clo <= 1 && c.chi >= 1 && c.chi <= 4; };
  Object.keys(store || {}).forEach(function (k) { out[k] = store[k]; });
  var R = (feed && feed.ranges) || {}, past = (feed && feed.confidence && feed.confidence.past) || {};
  Object.keys(R).forEach(function (k) { var c = R[k] && R[k].conf; if (k <= todayStr || !ok(c)) return; var o = out[k]; if (!o || o.g !== c.g || o.clo !== c.clo || o.chi !== c.chi) { out[k] = { g: c.g, clo: Number(c.clo), chi: Number(c.chi) }; ch = true; } });
  Object.keys(past).forEach(function (k) { if (k < todayStr && !out[k] && ok(past[k])) { out[k] = { g: past[k].g, clo: Number(past[k].clo), chi: Number(past[k].chi), past: 1 }; ch = true; } });
  var ks = Object.keys(out).sort(); if (ks.length > 60) { ks.slice(0, ks.length - 60).forEach(function (k) { delete out[k]; }); ch = true; }
  return ch ? out : null;
}

/** Each plan run, with the ranges (pvRangesUpdate_). */
function confUpdate_(feed, nowMs) {
  var P = PropertiesService.getScriptProperties(), m = confMerge_(parseJson_(P.getProperty('SOLAR_CONF'), {}), feed, localDate_(nowMs));
  if (m) { P.setProperty('SOLAR_CONF', JSON.stringify(m)); CONF_MEM_ = undefined; }
}

/** Pure: the ranges Helm's cautious planner takes, by date. */
function confRanges_(store) { var o = {}; Object.keys(store || {}).forEach(function (k) { o[k] = { lo: store[k].clo, hi: store[k].chi }; }); return o; }

/**
 * Pure: should Helm plan on each day's confidence? trial: { date: pence saved (+) or lost (-) against the fixed cases }; was: whether it is on now.
 * On after at least 21 days, 20p saved in all, and an average saving clear of chance (t of 1.3, about 1 in 10). Once on, it stays until the last 30 days
 * no longer show a saving, so it goes off within weeks when the season changes.
 */
function confGate_(trial, was) {
  var ks = Object.keys(trial || {}).sort().slice(-CONF_GATE.days), v = ks.map(function (k) { return Number(trial[k]) || 0; }), late = v.slice(-CONF_GATE.keepDays).reduce(function (t, x) { return t + x; }, 0), n = v.length, sum = v.reduce(function (t, x) { return t + x; }, 0), m = n ? sum / n : 0;
  var sd = n > 1 ? Math.sqrt(v.reduce(function (t, x) { return t + (x - m) * (x - m); }, 0) / (n - 1)) : 0, t = sd > 0 ? m / (sd / Math.sqrt(n)) : 0;
  return { n: n, sumP: Math.round(sum * 10) / 10, better: v.filter(function (x) { return x >= 1; }).length, worse: v.filter(function (x) { return x <= -1; }).length, t: Math.round(t * 100) / 100,
    use: was ? late > 0 : late > 0 && n >= CONF_GATE.minDays && sum >= CONF_GATE.minSaveP && t >= CONF_GATE.t };
}

/** The ranges for plannerOverrides_, or null to keep the fixed cases. Read once per run. */
var CONF_MEM_ = undefined;
function confRangesLive_() {
  if (CONF_MEM_ !== undefined) return CONF_MEM_;
  var P = PropertiesService.getScriptProperties(), g = parseJson_(P.getProperty('CONF_GATE'), null);
  CONF_MEM_ = g && g.use ? confRanges_(parseJson_(P.getProperty('SOLAR_CONF'), {})) : null; return CONF_MEM_;
}

/** Pure: the newest finished, scored day with a range and no trial yet, or null. */
function confNext_(okDays, store, trial, todayStr) {
  var c = (okDays || []).filter(function (d) { return d < todayStr && store[d] && trial[d] === undefined; }).sort(); return c.length ? c[c.length - 1] : null;
}

/** Replays one finished day both ways on that day's own battery (scoreMachine_), as its score is worked out: money, wear, and what is left at midnight. */
function confTrialDay_(d, store) {
  var start = dayStartMs_(d), inp = dayInputs_(start, nextDayStartMs_(start)), slots = inp.act.slots;
  if (!slots.length || inp.act.coverage < 0.8 || inp.act.socPct[0] === null) return null;
  var base = Object.assign({}, plannerOverrides_(), { robust: {} }), p = plannerParams_(base), fc = makeForecastAt_(inp.snaps, slots, inp.ctx), cash = 0;
  slots.forEach(function (s) { cash += s.importKwh * s.imp - s.exportKwh * s.exp - (s.toCarKwh || 0) * s.imp; });
  var sb = p.standbyKw || 0, sim = sb ? slots.map(function (x) { return Object.assign({}, x, { load: x.load + sb }); }) : slots, soc0 = battKwhAtPct_(p, inp.act.socPct[0]);
  var phys = scoreMachine_(slots, sim, inp.act.socPct, soc0, base, cash).phys, R = confRanges_(store);
  var cost = function (robust) { var o = Object.assign({ windows: INVERTER_WINDOWS }, base, phys, { robust: robust }), r = replayMPC(sim, soc0, o, fc.at); return r.costP - endValueP(r.socEnd, base); };
  return Math.round((cost({}) - cost({ ranges: R, dateOf: localDate_, lean: CONF_LEAN })) * 10) / 10;
}

/** One day's trial, from the server's spare half hours. Returns the date done, or false. */
function confTrialOne_(nowMs) {
  try {
    var P = PropertiesService.getScriptProperties(), store = parseJson_(P.getProperty('SOLAR_CONF'), {}), trial = parseJson_(P.getProperty('CONF_TRIAL'), {}), today = localDate_(nowMs);
    var ok = lastRows_('Daily', 2, 0).filter(function (r) { return r[1] === 'ok'; }).map(function (r) { return r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, '').slice(0, 10); });
    ok = ok.filter(function (x) { return !skipDay_(x); });
    var d = confNext_(ok, store, trial, today); if (!d) return false;
    var v = null; try { v = confTrialDay_(d, store); } catch (e1) { log_('WARN', 'Confidence trial ' + d + ': ' + String(e1.message).slice(0, 100)); }
    trial[d] = v; var ks = Object.keys(trial).sort(); while (ks.length > 90) delete trial[ks.shift()];   // null: that day can't be replayed, and isn't tried again
    P.setProperty('CONF_TRIAL', JSON.stringify(trial));
    var was = parseJson_(P.getProperty('CONF_GATE'), {}) || {}, g = confGate_(confCounted_(trial), !!was.use);
    g.since = g.use === !!was.use ? was.since || null : today; P.setProperty('CONF_GATE', JSON.stringify(g)); CONF_MEM_ = undefined;
    if (g.use !== !!was.use) log_('INFO', g.use ? 'Helm now plans on how sure each day\'s solar forecast is: it saved ' + g.sumP + 'p over ' + g.n + ' days.' : 'Helm went back to its fixed solar cases: planning on the forecast\'s confidence no longer saves money.');
    return d;
  } catch (e) { log_('WARN', 'Confidence trial: ' + String(e.message).slice(0, 120)); return false; }
}
/** Pure: the trial without days that couldn't be replayed. */
function confCounted_(trial) { var o = {}; Object.keys(trial || {}).forEach(function (k) { if (trial[k] !== null) o[k] = trial[k]; }); return o; }

/** Tomorrow's grade with its record, from the engine's feed: { date, g, n, close, typ, proved } or null. */
function confTomorrow_(nowMs) {
  var f = smFeed_(), d = localDate_(nextDayStartMs_(dayStartMs_(localDate_(nowMs))) + 12 * 3600e3), c = f && f.ranges && f.ranges[d] && f.ranges[d].conf;
  return c ? { date: d, g: c.g, n: c.n, close: c.close, typ: c.typ, proved: !!c.proved, clo: c.clo, chi: c.chi } : null;
}

/** For Helm's page. */
function confView_(nowMs) {
  var t = confTomorrow_(nowMs), f = smFeed_(), C = f && f.confidence; if (!C) return null;
  var P = PropertiesService.getScriptProperties(), g = confGate_(confCounted_(parseJson_(P.getProperty('CONF_TRIAL'), {})), !!(parseJson_(P.getProperty('CONF_GATE'), {}) || {}).use), mode = String(prop_('PV_RANGE_CASES', 'auto'));
  return { tomorrow: t, kwh: t ? pvTomorrow_(nowMs) : null, days: C.days, record: C.record, proved: !!C.proved, trial: { n: g.n, sumP: g.sumP, better: g.better, worse: g.worse, use: mode === 'on' || (mode !== 'off' && g.use), need: CONF_GATE.minDays, mode: mode } };
}
