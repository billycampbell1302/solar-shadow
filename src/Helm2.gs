/**
 * Helm2.gs - Helm 2.0, the challenger (27 Dec 2026, Billy: two controllers competing, "Helm doesn't necessarily think enough"). A dry run: it never sends
 * anything. It gets exactly what Helm gets (the same forecasts, prices, battery and limits) and is scored on the same finished days.
 *
 * What is different:
 *  1. It plans in what the inverter can really do (run the house, hold, charge at a set power, sell at a set power), and knows that running the house
 *     follows the real use while a set power does not. Helm plans exact amounts first and turns them into slots afterwards, and loses money in the turning.
 *  2. For every half hour it averages each choice over five house uses and three sorts of sunny or dull day, with every later choice free to react.
 *     Helm plans on one house-use figure, and on several solar days only for the overnight fill.
 *  3. The house-use spread comes from Helm's own past misses at that time of day (h2Spread_).
 * Second version (27 Dec 2026, after the research report). About 30 ideas tried minute by minute, tuned on one week a month, judged on two other weeks a month and on EDF's
 * tariff: two went in, together about 3p a day better in 32 of 36 weeks, never worse on average.
 *  4. Selling is set at the METER ("send out 4 kW"), not at the battery: the battery adds what the house takes, so a kettle no longer eats the sale or buys at the day rate.
 *  5. A new choice, 'cover': the battery covers the house but the sun is sold, not stored, for when the export price now beats what the stored power would earn later.
 * No better, so left out: deciding every 10 or 15 minutes, following the last few minutes' use, longer or shorter look-ahead, other end values, wear at 1.6p, slower
 * charging (worse on a fixed export price), and fewer changes (costs money). Notes: claude/helm-2-worth-it.md; how it could control: claude/helm-control-design.md.
 * Tests: Solar-Model money_replay/helm2, doc claude/helm-2-worth-it.md.
 */
var H2 = {
  levels: 80, horizon: 72, chargeKw: [1.5, 3, 4.5, 6, 7.5], sellKw: [1.2, 2.4, 3.6, 4.8, 6],       // charging: into the battery. Selling: out at the meter
  eps: [-0.95, -0.55, -0.25, 0.25, 1.75], epsW: [0.2, 0.2, 0.25, 0.2, 0.15],       // house use against forecast, in spreads: mostly a little under, now and then well over
  sun: [0.68, 0.98, 1.38], sunSeen: [0.88, 1, 1.14], sunW: [0.3, 0.4, 0.3],          // sorts of day, before and after the day's sun has shown itself
  sd: [0.52, 0.51, 0.37, 0.44, 0.39, 0.37, 0.43, 0.54, 0.45, 0.36, 0.35, 0.26]       // kW, by two-hour block, until 10 days of Helm's own misses are there
};

/** Pure: the modes the inverter can be in: 0 run the house, 1 hold, then charge (battery) and sell (meter) at each set power, and cover (run the house, sell the sun). */
function h2Modes_(p) {
  var m = [{ kind: 'self', kw: 0 }, { kind: 'hold', kw: 0 }];
  H2.chargeKw.forEach(function (k) { if (k <= p.maxChargeKw + 1e-9 || k === H2.chargeKw[0]) m.push({ kind: 'charge', kw: Math.min(k, p.maxChargeKw) }); });
  if (p.exportEnabled && p.brownExportOk) H2.sellKw.forEach(function (k) { if (k <= Math.min(p.maxDischargeKw, p.exportLimitKw) + 1e-9 || k === H2.sellKw[0]) m.push({ kind: 'sell', kw: Math.min(k, p.maxDischargeKw, p.exportLimitKw) }); });
  if (p.exportEnabled) m.push({ kind: 'cover', kw: 0 });
  return m;
}
/** Pure: the battery power (kW, + = charging) a mode asks for when the house's net use is net. */
function h2Power_(mode, net) { return mode.kind === 'self' ? -net : mode.kind === 'hold' ? 0 : mode.kind === 'charge' ? mode.kw : mode.kind === 'cover' ? (net > 0 ? -net : 0) : -mode.kw - net; }

/**
 * Pure: the best mode for the first slot. slots as for plan(); soc0 in kWh; o: { sd: 12 spreads by two-hour block, hourOf(t), seen: today's sun has shown itself }.
 * Works back from the end: for each half hour, sort of day and battery level, the cheapest mode on average. Returns { mode, i, costs }.
 */
function h2Decide_(slots, soc0, over, o) {
  o = o || {}; var p = over && over.step ? over : plannerParams_(over), n = Math.min(slots.length, H2.horizon), N = H2.levels, lo = p.reserveKwh, ds = (p.capKwh - lo) / N, W = N + 1;
  var modes = h2Modes_(p), A = modes.length, E = H2.eps.length, U = 3, k, u, a, e, j, mn = 1e9, mx = 0, sdT = o.sd || H2.sd, dt = p.dt;
  for (k = 0; k < n; k++) { if (slots[k].imp < mn) mn = slots[k].imp; if (slots[k].imp > mx) mx = slots[k].imp; }
  var term = Math.max(1, Math.min(mn / (p.etaCharge * p.etaDischarge) + p.wearPencePerKwh, mx * p.etaDischarge - p.wearPencePerKwh));
  var next = [], cur = []; for (u = 0; u < U; u++) { next.push(new Float64Array(W)); cur.push(new Float64Array(W)); for (j = 0; j <= N; j++) next[u][j] = -term * j * ds; }
  var hour = o.hourOf || function (t) { var d = new Date(t); return d.getUTCHours() + d.getUTCMinutes() / 60; }, h0 = hour(slots[0].t), seen = o.seen === undefined ? slots[0].pv > 0.15 : o.seen;
  var upMax = p.maxChargeKw, dnMax = p.maxDischargeKw, ec = p.etaCharge * dt, ed = p.etaDischarge / dt, sum = new Float64Array(A), lim = p.exportEnabled ? p.exportLimitKw : 0, first = null, sooner = p.chargeSoonerPence || 0;
  for (k = n - 1; k >= 0; k--) {
    var s = slots[k], h = h0 + k * dt, sd = sdT[Math.floor((h % 24) / 2)] || 0.4, today = h < 24, sun = s.pv > 0.02, car = s.car > 0 ? s.car : 0;
    var noSell = mx - mn > 1 && s.imp <= mn + 0.01 && !(s.exp * p.etaDischarge - mn / p.etaCharge - p.wearPencePerKwh >= p.cheapSellMinP);   // Helm's rule: no round trips on the cheap rate for pennies
    if (k === 0) for (a = 0; a < A; a++) sum[a] = 0;
    for (u = 0; u < U; u++) {
      if (!sun && u > 0) { if (k > 0) cur[u].set(cur[0]); continue; }
      var pv = s.pv * (sun ? (today && seen ? H2.sunSeen : H2.sun)[u] : 1), V = next[u], nets = [], eOut = [];
      for (e = 0; e < E; e++) { nets.push(Math.max(0.08, s.load + H2.eps[e] * sd) - pv); eOut.push(p.brownExportOk ? lim : Math.min(lim, Math.max(0, -nets[e]))); }
      for (j = 0; j <= N; j++) {
        if (k === 0 && j > 0) break;
        var soc = k === 0 ? Math.max(lo, Math.min(p.capKwh, soc0)) : lo + j * ds, best = 1e18, inMax = Math.min(upMax, (p.capKwh - soc) / ec), outMax = Math.min(dnMax, (soc - lo) * ed);
        for (a = 0; a < A; a++) {
          var md = modes[a]; if (noSell && md.kind === 'sell') continue;
          var q = 0;
          for (e = 0; e < E; e++) {
            var net = nets[e], b = a === 0 ? -net : a === 1 ? 0 : md.kind === 'charge' ? md.kw : md.kind === 'cover' ? (net > 0 ? -net : 0) : -md.kw - net;
            if (b > inMax) b = inMax; if (b < -outMax) b = -outMax;
            if (b > 0 && p.importMaxKw) { var r = p.importMaxKw - net; if (b > r) b = r > 0 ? r : 0; }
            if (b > 0 && p.supplyMaxKw && car) { var r2 = p.supplyMaxKw - net - car; if (b > r2) b = r2 > 0 ? r2 : 0; }
            var g = net + b; if (g < -eOut[e]) g = -eOut[e];
            var c = car ? ((g + car > 0 ? (g + car) * s.imp : (g + car) * s.exp) - car * s.imp) * dt : (g > 0 ? g * s.imp : g * s.exp) * dt, s2;
            if (b >= 0) s2 = soc + b * ec; else { var d = -b / ed; s2 = soc - d; c += d * p.wearPencePerKwh; }
            if (md.kind === 'charge' && g > 0 && sooner) c += Math.min(b, g) * dt * sooner * k;   // equal prices: the first cheap half hour, so there is slack to finish
            var y = (s2 - lo) / ds, i = y | 0; if (y < 0) { y = 0; i = 0; } if (i > N - 1) i = N - 1;
            q += H2.epsW[e] * (c + V[i] + (V[i + 1] - V[i]) * (y - i));
          }
          if (k === 0) sum[a] += (sun ? H2.sunW[u] : 1) * q; else if (q < best) best = q;
        }
        if (k > 0) cur[u][j] = best;
      }
    }
    if (k === 0) { first = 0; for (a = 1; a < A; a++) if (!(noSell && modes[a].kind === 'sell') && sum[a] < sum[first] - 1e-4) first = a; break; }
    if (sun && slots[k - 1].pv <= 0.02) for (j = 0; j <= N; j++) { var t = H2.sunW[0] * cur[0][j] + H2.sunW[1] * cur[1][j] + H2.sunW[2] * cur[2][j]; cur[0][j] = cur[1][j] = cur[2][j] = t; }   // before sunrise nobody knows which sort of day it is
    var x = next; next = cur; cur = x;
  }
  return { mode: modes[first], i: first, costs: Array.prototype.slice.call(sum) };
}

/** Pure: a day played by Helm 2.0, as replayMPC plays Helm: each half hour it sees only what was known then, and its choice meets what really happened. */
function h2Replay_(actual, soc0, over, forecastAt, o) {
  var p = plannerParams_(over), soc = soc0, cost = 0, wear = 0, rows = [], last = null, changes = 0, pp = over && (over.physEtaC || over.physReserveFrac) ? plannerParams_(Object.assign({}, over, { etaCharge: over.physEtaC || p.etaCharge, etaDischarge: over.physEtaD || p.etaDischarge, reserveFrac: over.physReserveFrac || p.reserveFrac })) : p;
  for (var k = 0; k < actual.length; k++) {
    var m = h2Decide_(forecastAt(k), soc, p, o).mode, a = actual[k], r = applySlot(soc, h2Power_(m, a.load - a.pv), a, pp), key = m.kind + m.kw;
    if (last !== null && key !== last) changes++; last = key;
    if (r.soc < soc) wear += soc - r.soc; soc = r.soc; cost += r.costP;
    rows.push({ mode: m, label: m.kind === 'charge' ? 'GRID_CHARGE' : m.kind === 'sell' ? 'EXPORT' : m.kind === 'hold' ? 'HOLD' : m.kind === 'cover' ? 'COVER' : 'SELF_USE', sellKw: m.kind === 'sell' ? m.kw : null, b: r.b, g: r.g, soc: soc });
  }
  return { costP: cost, rows: rows, socEnd: soc, outKwh: wear, changes: changes };
}

var H2_HEAD = ['date', 'helm_p', 'helm2_p', 'helm_out_kwh', 'helm2_out_kwh', 'changes', 'made'], H2_FROM = '2026-12-12', H2_VER = '2', H2_NEED = { days: 30, p: 60, t: 2 };

/** Pure: how far Helm's half-hour house-use forecasts missed, by two-hour block: root mean square over the days given [{loadKw, loadFcKw}]. H2.sd until there are 10 days. */
function h2Spread_(days) {
  var s = [], n = [], i, out = H2.sd.slice(), good = 0; for (i = 0; i < 12; i++) { s.push(0); n.push(0); }
  (days || []).forEach(function (d) { if (!d || !d.loadKw || !d.loadFcKw || d.loadKw.length !== 48) return; good++; for (var k = 0; k < 48; k++) { var a = d.loadKw[k], f = d.loadFcKw[k]; if (typeof a === 'number' && typeof f === 'number') { var b = Math.floor(k / 4); s[b] += (a - f) * (a - f); n[b]++; } } });
  if (good < 10) return out;
  for (i = 0; i < 12; i++) if (n[i] >= 30) out[i] = Math.max(0.15, Math.min(1.2, Math.sqrt(s[i] / n[i])));
  return out;
}

/** Pure (30 Dec 2026, Billy): a day with one import price all day and nothing paid for export (EDF's Standard Variable while waiting for Go Electric) leaves
 *  nothing to choose: both controllers just run the house, so the day is left out of the race rather than watering it down with draws. */
function h2Flat_(slots) {
  var lo = 1e9, hi = -1e9, ex = 0; (slots || []).forEach(function (s) { var v = Number(s.imp); if (isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } if (Number(s.exp) > ex) ex = Number(s.exp); });
  return hi >= lo && hi - lo < 0.5 && !(ex > 0.05);
}
/** One finished day of the race: both controllers, as they are today, play the same day from the same saved forecasts, and both are priced on the inverter's minute records. */
function h2RaceDay_(ds) {
  var pack = dayGetCore_(ds); if (!pack || pack.error || !pack.paths || !pack.fullDay) return null;
  var start = dayStartMs_(ds), inp = dayInputs_(start, nextDayStartMs_(start)), slots = inp.act.slots; if (slots.length !== 48 || inp.act.coverage < 0.8 || inp.act.socPct[0] === null) return null;
  if (h2Flat_(slots)) return { skip: 'flat' };
  var over = plannerOverrides_(), p = plannerParams_(over), fc = makeForecastAt_(inp.snaps, slots, inp.ctx), cash = 0, sb = p.standbyKw || 0;
  slots.forEach(function (s) { cash += s.importKwh * s.imp - s.exportKwh * s.exp - (s.toCarKwh || 0) * s.imp; });
  var sim = sb ? slots.map(function (x) { return Object.assign({}, x, { load: x.load + sb }); }) : slots, soc0 = battKwhAtPct_(p, inp.act.socPct[0]);
  var phys = scoreMachine_(slots, sim, inp.act.socPct, soc0, over, cash).phys, o = Object.assign({ windows: INVERTER_WINDOWS }, over, phys), past = [];
  lastRows_('DayPacks', 3, 0).slice(-30).forEach(function (r) { var q = null; try { q = parseJson_(r[2], null); } catch (e) { q = null; } if (q && q.date < ds && q.fullDay && !xmasDay_(q.date) && !skipDay_(q.date)) past.push(q); });   // only days before this one: no hindsight
  var A = replayMPC(sim, soc0, o, fc.at), B = h2Replay_(sim, soc0, o, fc.at, { sd: h2Spread_(past), hourOf: function (t) { return hourOf_(new Date(t)); } });
  var recs = ghReadJson_('archive/solis5/' + ds + '.json').records, go = function (rows) { return helmRealDay_(Object.assign({}, pack, { oursActions: rows.map(function (r) { return r.label; }), oursSellKw: rows.map(function (r) { return r.sellKw === undefined ? null : r.sellKw; }), paths: Object.assign({}, pack.paths, { ours: socPathPct_(soc0, rows, over) }) }), recs); };
  var a = go(A.rows), b = go(B.rows); if (!a || !b || Math.abs(a.copy) > 15) return null;
  return [ds, a.helm, b.helm, a.outKwh, b.outKwh, B.changes];
}

/** The race, one finished day at a time, newest first, in the server's spare half hours. A day that can't be played is kept as blank and not tried again. */
function h2RaceOne_(nowMs) {
  try {
    if (!ghConfigured_()) return false;
    var sh = sheet_('Helm2Days'), have = {}, map = helmRealMap_(), today = localDate_(nowMs), P0 = PropertiesService.getScriptProperties(); if (sh.getLastRow() < 1) sh.appendRow(H2_HEAD);
    if (P0.getProperty('H2_VER') !== H2_VER) { while (sh.getLastRow() > 1) sh.deleteRow(sh.getLastRow()); P0.setProperty('H2_VER', H2_VER); }   // a new version plays every day again, so the table never mixes two
    h2Rows_(true).forEach(function (r) { have[r.date] = 1; });
    var d = Object.keys(map).filter(function (k) { return k >= H2_FROM && k < today && map[k].method === 'min' && !have[k] && !skipDay_(k); }).sort().pop(); if (!d) return false;
    var v = null, P = PropertiesService.getScriptProperties(); try { v = h2RaceDay_(d); } catch (e1) {   // its records couldn't be read: tried 3 times before the day is left out
      var tr = parseJson_(P.getProperty('H2_TRIES'), {}) || {}; tr = tr.d === d ? { d: d, n: tr.n + 1 } : { d: d, n: 1 }; P.setProperty('H2_TRIES', JSON.stringify(tr));
      log_('WARN', 'Helm 2.0 race ' + d + ': ' + String(e1.message).slice(0, 120)); if (tr.n < 3) return false;
    }
    var r2 = function (x) { return Math.round(x * 100) / 100; };
    sh.appendRow(v && v.skip ? [d, '', '', '', '', v.skip, nowMs] : v ? [d, r2(v[1]), r2(v[2]), r2(v[3]), r2(v[4]), v[5], nowMs] : [d, '', '', '', '', '', nowMs]);
    return d;
  } catch (e) { log_('WARN', 'Helm 2.0 race: ' + String(e.message).slice(0, 120)); return false; }
}
function h2Rows_(all) {
  return lastRows_('Helm2Days', H2_HEAD.length, 0).filter(function (r) { return r[0] && r[0] !== 'date' && (all || r[1] !== ''); }).map(function (r) {
    return { date: r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).replace(/^'/, '').slice(0, 10), helm: Number(r[1]), h2: Number(r[2]), out: Number(r[3]), out2: Number(r[4]), changes: Number(r[5]), note: r[1] === '' ? String(r[5]) : '' }; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
}
/** Pure: where the race stands. Money and wear are added up apart; the verdict uses both (wearP a kWh). won/lost: by over 2p. ready: enough days, enough money, and not down to luck. */
function h2Stand_(rows, wearP) {
  var o = { n: rows.length, moneyP: 0, outKwh: 0, won: 0, lost: 0, totalP: 0, ready: false }, d = rows.map(function (r) { var m = r.helm - r.h2, w = r.out - r.out2; o.moneyP += m; o.outKwh -= w; return m + w * wearP; });
  d.forEach(function (x) { o.totalP += x; if (x > 2) o.won++; else if (x < -2) o.lost++; });
  if (o.n > 1) { var m = o.totalP / o.n, s = Math.sqrt(d.reduce(function (t, x) { return t + (x - m) * (x - m); }, 0) / (o.n - 1)); o.t = s > 0 ? m / (s / Math.sqrt(o.n)) : 0; o.ready = o.n >= H2_NEED.days && o.totalP >= H2_NEED.p && o.t >= H2_NEED.t; }
  return o;
}
/** Pure (30 Dec 2026, Billy: "I don't know what this saving is against, ie Helm or Solis AI"): the race's days laid out like the main Helm table: Solis AI's real cost, Helm 2.0's,
 *  what it saved against Solis AI, and apart from that how it did against Helm. The race's figures are already pence against Solis AI's real day (helmRealDay_), and the same rule
 *  as the main table decides what is too small to count (helmRealTol_). map: helmRealMap_(), real: { date: Solis AI's cost in pence, as the main table shows it }. */
function h2Days_(rows, map, real) {
  return rows.filter(function (r) { return typeof real[r.date] === 'number' && isFinite(real[r.date]); }).map(function (r) {
    var m = map[r.date] || {}, d = helmRealTol_(r.h2, Math.max(HELMREAL_SAME_P, Math.abs(m.copy || 0))) || 0, so = real[r.date];
    return { date: r.date, solis: so, h2: so + d, saved: -d, vsHelm: r.helm - r.h2 };
  });
}
/** For Helm's page: the race so far. days: the page's Daily rows (helmRealApply_), for Solis AI's cost. */
function h2View_(days) {
  var rows = h2Rows_(), S = h2Stand_(rows, CONFIG.planner.wearPencePerKwh), flat = h2Rows_(true).filter(function (r) { return r.note === 'flat'; }).length; if (!rows.length) return null;
  var gbp = function (p) { p = Math.round(p); return (p < 0 ? '-£' : '£') + (Math.abs(p) / 100).toFixed(2); }, pp = function (v) { v = Math.round(v); return v === 0 ? 'same' : (Math.abs(v) >= 100 ? gbp(Math.abs(v)) : Math.abs(v) + 'p') + (v > 0 ? ' less' : ' more'); };
  var real = {}; (days || []).forEach(function (o) { if (o.status === 'ok' && o.solis_cost_p !== '' && o.solis_cost_p !== null && o.solis_cost_p !== undefined) real[o.date] = Number(o.solis_cost_p); });
  var D = h2Days_(rows.filter(function (r) { return typeof SOLIS_AI_LAST === 'undefined' || r.date <= SOLIS_AI_LAST; }), helmRealMap_(), real), so = 0, h2 = 0; D.forEach(function (x) { so += x.solis; h2 += x.h2; });
  var kw = Math.round(S.outKwh * 10) / 10, sv = Math.round(so - h2), many = function (n) { return n + ' day' + (n === 1 ? '' : 's'); };
  return { title: 'Helm 2.0 day by day', intro: 'Helm 2.0 is a challenger to Helm, and controls nothing. Each finished day is played again from that day\'s forecasts and priced like the table above. ' +
      (D.length ? 'Over ' + many(D.length) + ', Solis AI cost ' + gbp(so) + ' and Helm 2.0 ' + gbp(h2) + ': ' + (sv === 0 ? 'no difference' : gbp(Math.abs(sv)) + (sv > 0 ? ' saved' : ' dearer') + ' against Solis AI') + ' (under 10p a day counts as the same). ' : '') +
      'The last column is against Helm as it is today, on the same days: ' + (pp(S.moneyP) === 'same' ? 'the same money' : pp(S.moneyP)) + ' over ' + many(S.n) + ', with ' + (Math.abs(kw) < 0.1 ? 'the same battery use' : Math.abs(kw) + ' kWh ' + (kw < 0 ? 'less' : 'more') + ' battery use') + '. Better on ' + S.won + ', worse on ' + S.lost + ', about the same on ' + (S.n - S.won - S.lost) + '. ' +
      (flat ? many(flat) + ' on one price all day with nothing paid for export ' + (flat === 1 ? 'is' : 'are') + ' left out: there was nothing to choose. ' : '') +
      (S.ready ? 'It is clearly ahead of Helm: time to decide whether it takes over.' : S.n < H2_NEED.days ? 'It is judged after ' + H2_NEED.days + ' days.' : 'Not clearly ahead, so Helm stays.'),
    table: { cols: ['Day', 'Solis', 'Helm 2.0', 'Saved', 'Against Helm'], rows: D.slice(-14).reverse().map(function (x) { return [helmDay_(x.date), gbp(x.solis), gbp(x.h2), gbp(x.saved), pp(x.vsHelm)]; }) } };
}

if (typeof module !== 'undefined') module.exports = { H2: H2, h2Decide_: h2Decide_, h2Replay_: h2Replay_, h2Modes_: h2Modes_, h2Power_: h2Power_, h2Spread_: h2Spread_, h2Stand_: h2Stand_, h2Flat_: h2Flat_, h2Days_: h2Days_ };
