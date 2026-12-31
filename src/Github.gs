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
var BUILD_NO = '__BUILD_NO__';
var BUILD_ID = '__BUILD_ID__';
var BUILD_TIME = '__BUILD_TIME__';

/** Owner only. Compares the code that is running with the newest code on GitHub. state: current | pending | unknown. */
function getAppVersion() {
  requireOwner_();
  var out = { live: BUILD_ID, liveNo: BUILD_NO, liveTime: BUILD_TIME, latest: '', state: 'unknown', note: '' };
  if (!ghConfigured_()) { out.note = 'GitHub is not connected yet (needs the GitHub token and repo in Settings).'; return out; }
  try {
    // build_no.json holds the newest build's stamp. (Until 23 Dec 2026 this read Code.gs itself, which then passed 1 MB: GitHub sends no contents above that.)
    var r = ghFetch_('get', 'build_no.json');
    if (r.code !== 200) { out.note = 'Could not read the version on GitHub (error ' + r.code + ').'; return out; }
    var j = JSON.parse(r.text), b = JSON.parse(Utilities.newBlob(Utilities.base64Decode(String(j.content || '').replace(/\s/g, ''))).getDataAsString() || 'null');
    if (!b || !b.id) { out.note = 'The code on GitHub has no version stamp yet.'; return out; }
    out.latest = String(b.id); out.latestNo = b.n ? String(b.n) : '';
    out.state = out.latest === BUILD_ID ? 'current' : 'pending';
  } catch (e) { out.note = 'Could not check: ' + String(e && e.message ? e.message : e).slice(0, 120); }
  return out;
}
