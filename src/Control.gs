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
