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
