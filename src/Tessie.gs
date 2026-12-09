/**
 * Tessie: reads each car's battery % and odometer (miles) so the Cars tab does not need typed readings.
 * READ-ONLY: only GET requests to api.tessie.com. Never sends a command to a car. Data calls use Tessie's saved copy and do not wake the car.
 * Settings: TESSIE_TOKEN (secret), CAR_BILLY_VIN, CAR_DAD_VIN. A car with no VIN is skipped.
 */

/** Pure: battery % and odometer (miles) from a Tessie state reply (full vehicle data) or battery reply. { soc, odo } with null for anything missing. */
function tessieParse_(j) {
  if (!j || typeof j !== 'object') return { soc: null, odo: null };
  var cs = j.charge_state || {}, vs = j.vehicle_state || {};
  var soc = cs.battery_level !== undefined ? cs.battery_level : j.battery_level, odo = vs.odometer !== undefined ? vs.odometer : j.odometer;
  soc = soc === null || soc === undefined || isNaN(Number(soc)) ? null : Math.round(Number(soc) * 10) / 10;
  odo = odo === null || odo === undefined || isNaN(Number(odo)) ? null : Math.round(Number(odo) * 10) / 10;
  var lim = cs.charge_limit_soc !== undefined ? Number(cs.charge_limit_soc) : NaN, st = cs.charging_state;
  return { soc: soc, odo: odo, limit: isNaN(lim) || lim <= 0 ? null : lim, cstate: st === undefined || st === null ? null : String(st) };
}

/** Pure: should this reading be written? Only when the battery moved by 1% or more, the odometer moved, or 6 hours have passed since the last one saved. */
function tessieWorthSaving_(prev, cur, nowMs) {
  if (cur.soc === null) return false;
  if (!prev) return true;
  if (nowMs - prev.t >= 6 * 3600e3) return true;
  if (Math.abs(cur.soc - prev.soc) >= 1) return true;
  return cur.odo !== null && prev.odo !== '' && prev.odo !== null && cur.odo !== prev.odo;
}

/** Pure: the last six characters of each VIN in a Tessie vehicles reply (an array, or an object with results/vehicles). */
function tessieVinEnds_(j) {
  var arr = Array.isArray(j) ? j : (j && (j.results || j.vehicles || j.data)) || [];
  return arr.map(function (v) { return v && v.vin ? String(v.vin).slice(-6) : ''; }).filter(String);
}

/** Read-only: which cars does this Tessie account hold? Returns the last six characters of each VIN (enough to compare, not enough to misuse). */
function tessieListVinEnds_() {
  var token = String(prop_('TESSIE_TOKEN', '') || '').trim();
  var res = UrlFetchApp.fetch('https://api.tessie.com/vehicles', { method: 'get', headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Tessie HTTP ' + res.getResponseCode());
  return tessieVinEnds_(JSON.parse(res.getContentText()));
}

function tessieGet_(vin, path) {
  var token = String(prop_('TESSIE_TOKEN', '') || '').trim();
  if (!token) throw new Error('no Tessie token set');
  var res = UrlFetchApp.fetch('https://api.tessie.com/' + encodeURIComponent(vin) + path, { method: 'get', headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Tessie HTTP ' + res.getResponseCode());
  return JSON.parse(res.getContentText());
}

/** Each plan run (every half hour): read each car that has a VIN and save a CarLog row when it is worth saving. force = save whatever is read (the Settings button). Returns one line per car saying what happened. */
function tessieCaptureCars_(now, force) {
  var lines = [];
  if (!String(prop_('TESSIE_TOKEN', '') || '').trim()) return ['No Tessie token is saved in Settings.'];
  var props = PropertiesService.getScriptProperties(), ms = now.getTime(), any = false;
  ['billy', 'dad'].forEach(function (id) {
    var vin = String(prop_('CAR_' + id.toUpperCase() + '_VIN', '') || '').trim(), name = id === 'billy' ? "Billy's car" : "Dad's car";
    if (!vin) { if (force) lines.push(name + ': no VIN saved, skipped.'); return; }
    any = true;
    var cur = null, why = '';
    try { cur = tessieParse_(tessieGet_(vin, '/state?use_cache=true')); } catch (e1) { why = String(e1.message).slice(0, 80); }
    if (!cur || cur.soc === null) { try { cur = tessieParse_(tessieGet_(vin, '/battery')); } catch (e2) { why += (why ? '; then ' : '') + String(e2.message).slice(0, 80); cur = null; } }
    if (!cur || cur.soc === null) {
      var hint = '';
      if (force) { try { var ends = tessieListVinEnds_(); hint = ' Your saved VIN ends ' + vin.slice(-6) + (vin.length !== 17 ? ' and has ' + vin.length + ' characters, not 17' : '') + '. Tessie holds ' + (ends.length ? ends.length + ' car' + (ends.length === 1 ? '' : 's') + ', VINs ending ' + ends.join(', ') : 'no cars') + '.'; } catch (e3) { hint = ' (Could not list the cars on the account: ' + String(e3.message).slice(0, 60) + '.)'; } }
      lines.push(name + ': could not read the battery (' + (why || 'no battery level in the reply') + ').' + hint); log_('WARN', 'Tessie ' + id + ': ' + why); return;
    }
    props.setProperty('TESSIE_NOW_' + id, JSON.stringify({ t: ms, soc: cur.soc, limit: cur.limit === undefined ? null : cur.limit, cstate: cur.cstate || null, odo: cur.odo }));   // the latest read, for sizing tonight's charge
    var prev = parseJson_(props.getProperty('TESSIE_LAST_' + id), null);
    var save = force || tessieWorthSaving_(prev, cur, ms);
    if (save) {
      sheet_('CarLog').appendRow([ms, id, cur.soc, cur.odo === null ? '' : cur.odo]);
      props.setProperty('TESSIE_LAST_' + id, JSON.stringify({ t: ms, soc: cur.soc, odo: cur.odo === null ? '' : cur.odo }));
    }
    lines.push(name + ': battery ' + cur.soc + '%, odometer ' + (cur.odo === null ? 'not in the reply' : cur.odo + ' miles') + (save ? ', saved.' : ', unchanged so not saved.'));
  });
  if (!any && !lines.length) lines.push('No car VIN is saved in Settings.');
  return lines;
}
