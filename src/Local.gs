/**
 * Local.gs - readings straight from the inverter over Modbus port 502 (from 17 Dec 2026).
 *
 * campbell-gateway (the Linksys running OpenWrt at Dad's) reads the Solis logger once a minute and posts the raw input registers here.
 * Reading only. The one thing that can go back to the inverter is Helm's order (Control.gs), which is switched off and locked.
 * The decoding lives only here (one source for every figure); the gateway sends raw numbers.
 *
 * Joining: the gateway makes its own key. Its first post waits until Billy presses "Connect the gateway" in Settings, which accepts the
 * waiting key (or the next one within 15 minutes) and shows its 6-letter code to match the one the gateway printed.
 */
var LOCAL_FRESH_MS_ = 150e3;      // a local reading older than this is not used for the live figures
var LOCAL_SHARE_MS_ = 10 * 60e3;  // how often the comparison copy (live/local.json) is written

/** Unsigned 16-bit, whatever way mbpoll printed it. null when missing. */
function localU16_(r, a) { var v = r[String(a)]; if (v === undefined || v === null || v === '' || isNaN(Number(v))) return null; v = Number(v); return v < 0 ? v + 65536 : v; }
function localU32_(r, a) { var h = localU16_(r, a), l = localU16_(r, a + 1); return h === null || l === null ? null : h * 65536 + l; }
function localS32_(r, a) { var u = localU32_(r, a); return u === null ? null : (u >= 2147483648 ? u - 4294967296 : u); }
function localKw_(w) { return w === null || w === undefined ? null : Math.round(w) / 1000; }
function localTenth_(v) { return v === null || v === undefined ? null : Math.round(v) / 10; }

/**
 * Pure: the raw registers {"33022": 26, ...} -> the same reading shape as SolisCloud's (mapDetail_), so the app treats both alike.
 * Register map: Solis hybrid (S6-EH1P) input registers, 0-based. Signs follow the app: gridKw + buying, battKw + charging.
 */
function localDecode_(r) {
  r = r || {};
  var soc = localU16_(r, 33139), pvW = localU32_(r, 33057), loadW = localU16_(r, 33147);
  var bw = localS32_(r, 33149), dir = localU16_(r, 33135);   // battery power: size from 33149/50 (some firmware signs it), direction 0 = charging, 1 = discharging
  var battW = bw === null ? null : (dir === 1 ? -Math.abs(bw) : Math.abs(bw));
  var mw = localS32_(r, 33263);                               // meter total active power: positive when SELLING, so flipped
  var y = localU16_(r, 33022), mo = localU16_(r, 33023), d = localU16_(r, 33024), h = localU16_(r, 33025), mi = localU16_(r, 33026), s = localU16_(r, 33027);
  return {
    m: {
      socPct: soc, pvKw: localKw_(pvW), loadKw: localKw_(loadW), gridKw: mw === null ? null : localKw_(-mw), battKw: localKw_(battW),
      pvTodayKwh: localTenth_(localU16_(r, 33035)), importTodayKwh: localTenth_(localU16_(r, 33171)), exportTodayKwh: localTenth_(localU16_(r, 33175)),
      loadTodayKwh: localTenth_(localU16_(r, 33179)), chargeTodayKwh: localTenth_(localU16_(r, 33163)), dischargeTodayKwh: localTenth_(localU16_(r, 33167))
    },
    extra: {
      clock: y === null ? null : [2000 + y, mo, d].join('-') + ' ' + [h, mi, s].map(function (v) { return ('0' + v).slice(-2); }).join(':'),
      battV: localTenth_(localU16_(r, 33133)), battDir: dir, tempC: localTenth_(localU16_(r, 33093)), status: localU16_(r, 33095),
      backupKw: localKw_(localU16_(r, 33148)), meterKw2: (function () { var v = localS32_(r, 33130); return v === null ? null : localKw_(-v); })(),
      chargeLimA: localTenth_(localU16_(r, 33143)), dischargeLimA: localTenth_(localU16_(r, 33144))
    }
  };
}

function localNum_(v) { return v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v); }

/**
 * Pure: the inverter's own settings from its holding registers (read only), as Solis documents them for S6 hybrids. Shown beside Helm's
 * plan so what the inverter is really set to do (by Solis AI) can be seen. Raw registers are kept as well, for checking.
 */
function localSettings_(h) {
  var g = function (a) { return localU16_(h, a); };
  var hm = function (a) { var hh = g(a), mm = g(a + 1); return hh === null || mm === null ? null : ('0' + hh).slice(-2) + ':' + ('0' + mm).slice(-2); };
  var slots = [];
  [43143, 43153, 43163, 43173, 43183].forEach(function (b, i) {
    var cs = hm(b), ce = hm(b + 2), ds = hm(b + 4), de = hm(b + 6);
    var c = cs && ce && cs !== ce ? cs + '-' + ce : null, d = ds && de && ds !== de ? ds + '-' + de : null;
    if (c || d) slots.push({ n: i + 1, charge: c, discharge: d });
  });
  var mode = g(43110);
  return {
    reserveSoc: g(43011), maxChargeSoc: g(43010), forceChargeSoc: g(43018), backupSoc: g(43024),
    maxChargeA: localTenth_(g(43012)), maxDischargeA: localTenth_(g(43013)), timeChargeA: localTenth_(g(43141)), timeDischargeA: localTenth_(g(43142)),
    exportLimitW: g(43074) === null ? null : g(43074) * 100, mode: mode,
    modeBits: mode === null ? null : { selfUse: !!(mode & 1), timed: !!(mode & 2), offGrid: !!(mode & 4), batteryWake: !!(mode & 8), reserve: !!(mode & 16), gridCharge: !!(mode & 32), feedInFirst: !!(mode & 64) },
    slots: slots,
    // 31 Dec 2026: the newer time slots (43707 on), which this inverter uses if 33289 is 43605, in minutes on its own clock, and how far that clock is ahead of UTC ("99001" is the gateway's own figure)
    sched: localSched_(g), clockOffS: h[99001] === undefined || h[99001] === null || !isFinite(Number(h[99001])) ? null : Number(h[99001]),
    // 27 Dec 2026: what the inverter offers for control (read only, nothing is set): taking orders from a local box, how long an order lasts, and its aim at the meter in watts
    ctl: g(34502) === null && g(43195) === null && g(43282) === null ? null : { dispatch: g(34502) === null ? null : g(34502) === 0xAA55, dispatchVer: g(34503), dispatchRun: g(34504), timeoutMin: g(43282), meterAimW: g(43195) === null ? null : g(43195) > 32767 ? g(43195) - 65536 : g(43195) }
  };
}

/** Pure: the newer slots that are switched on: { charge: [{ s, e, a, soc }], sells: how many }. Null if they weren't read, or this inverter doesn't use them. */
function localSched_(g) {
  var on = g(43707); if (on === null || g(33289) !== 0xAA55 || g(43750) === null) return null;
  var out = { charge: [], sells: 0 };
  for (var i = 0; i < 12; i++) {
    var b = i < 6 ? 43708 + 7 * i : 43750 + 7 * (i - 6), s = g(b + 3) * 60 + g(b + 4), e = g(b + 5) * 60 + g(b + 6);
    if (!(on >> i & 1) || s === e) continue; if (i < 6) out.charge.push({ s: s, e: e, a: localTenth_(g(b + 1)), soc: g(b) }); else out.sells++;
  }
  return out;
}

/** Broadband and logger over the last day, from the gateway's minute checks (GatewayNet). Times in minutes. */
function localNetSummary_(now) {
  var rows = []; try { rows = lastRows_('GatewayNet', 4, now - 86400e3); } catch (e) { rows = []; }
  if (!rows.length) return null;
  var inetDown = 0, loggerDown = 0, run = 0, sig = null;
  rows.forEach(function (r) { if (r[1] === '' || r[1] === null) inetDown++; if (r[2] === '' || r[2] === null) { loggerDown++; run++; } else run = 0; if (r[3] !== '' && r[3] !== null) sig = Number(r[3]); });
  return { minutes: rows.length, internetDownMin: inetDown, loggerDownMin: loggerDown, loggerDownNowMin: run, wifiDbm: sig };
}

/** Pure: the Smart Life devices from a gateway record, cleaned, with the summerhouse heater marked (its device id matches TUYA_DEVICE_ID). */
function localTuya_(list, heaterId) {
  return (list || []).filter(function (d) { return d && typeof d === 'object'; }).map(function (d) {
    var id = String(d.id || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40), ip = String(d.ip || '').replace(/[^0-9.]/g, '').slice(0, 15), v = String(d.v || '').replace(/[^0-9.]/g, '').slice(0, 5);
    return { id: id, ip: ip, v: v, port: Number(d.port) || null, heater: !!(heaterId && id && id === String(heaterId)) };
  }).filter(function (d) { return d.ip || d.v; }).slice(0, 20);
}

/** Pure: why the gateway went quiet, from its own minute checks over the gap (they are queued on the box and arrive when it is back).
 *  rows: [time, internet_ms, logger_ms, wifi_dbm] inside the gap; gapMin: how long it was quiet. Returns a sentence, or '' if nothing to say. */
function gwGapCause_(rows, gapMin) {
  var inet = 0, wifi = 0, have = 0;
  (rows || []).forEach(function (r) { have++; var i = r[1] === '' || r[1] === null, l = r[2] === '' || r[2] === null; if (i && l) wifi++; else if (i) inet++; });
  var missing = Math.max(0, Math.round(gapMin) - have), parts = [];
  if (inet >= 2) parts.push('Dad\'s broadband was down for about ' + inet + ' min (the Wi-Fi and the inverter were fine)');
  if (wifi >= 2) parts.push('Dad\'s Wi-Fi (the Deco) wasn\'t reachable for about ' + wifi + ' min');
  if (missing >= 5) parts.push('the gateway kept no record for about ' + missing + ' min, so it probably had no power (a power cut, or its plug was off)');
  return parts.length ? parts.join('; ') + '.' : '';
}

/** The 6-letter code shown on the gateway and in Settings, so Billy can see they match. */
function localKeyHash_(key) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(key)), s = '';
  for (var i = 0; i < b.length; i++) s += ((b[i] & 255) + 256).toString(16).slice(1);
  return s;
}
function localCode_(hash) { return String(hash).slice(0, 6).toUpperCase(); }

/** Pure: one minute's record {t, r: full registers, s: [[t, quick registers], ...]} -> {row for LocalMin, live reading}.
 *  The minute's power figures are the average of the full read and the quick reads (every 15 s); counters and battery % come from the full read.
 *  The live reading is the newest quick read. Returns null when the record holds no registers. */
function localMinute_(rec) {
  var r = rec && rec.r && typeof rec.r === 'object' ? rec.r : {}; if (!Object.keys(r).length) return null;
  var t = Number(rec.t) * 1000, dec = localDecode_(r), pts = [dec.m], last = null;
  (rec.s || []).forEach(function (sm) {
    if (!sm || !sm[1] || typeof sm[1] !== 'object') return;
    var mm = {}; Object.keys(r).forEach(function (k) { mm[k] = r[k]; }); Object.keys(sm[1]).forEach(function (k) { mm[k] = sm[1][k]; });
    var d2 = localDecode_(mm).m; pts.push(d2); last = { t: Number(sm[0]) * 1000, m: d2 };
  });
  var m = {}; Object.keys(dec.m).forEach(function (k) { m[k] = dec.m[k]; });
  ['pvKw', 'loadKw', 'gridKw', 'battKw'].forEach(function (k) {
    var a = pts.map(function (p) { return p[k]; }).filter(function (v) { return v !== null && v !== undefined; });
    m[k] = a.length ? Math.round(a.reduce(function (x, y) { return x + y; }, 0) / a.length * 1000) / 1000 : null;
  });
  function v(x) { return x === null || x === undefined ? '' : x; }
  return {
    t: t, n: Object.keys(r).length, samples: pts.length,
    row: [new Date(t), v(m.socPct), v(m.pvKw), '', v(m.loadKw), v(m.gridKw), v(m.battKw), v(m.pvTodayKwh), v(m.importTodayKwh), v(m.exportTodayKwh), v(m.loadTodayKwh), v(m.chargeTodayKwh), v(m.dischargeTodayKwh)],
    live: { time: new Date(last && last.t > t ? last.t : t).toISOString(), m: last ? last.m : dec.m, extra: dec.extra }
  };
}

/**
 * A post from the gateway. Version 2 (from 17 Dec evening): {gw: 2, k: key, recs: [minute records, oldest first]}, sent each minute with
 * anything the gateway queued while the app or the internet was down. Version 1 (once-a-minute cron): {gw: 1, k: key, r: registers}.
 * Each new minute becomes a row of LocalMin (the same columns as Readings), and the newest becomes the live reading. Replies {ok, got}:
 * the gateway drops that many records from its queue, so a minute that was received is never sent twice.
 */
function gatewayPost_(b) {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  var key = String(b.k || ''); if (!/^[0-9a-f]{32,64}$/.test(key)) return { ok: false, e: 'Bad key' };
  var hash = localKeyHash_(key), want = props.getProperty('GW_KEY_HASH');
  if (!want) {
    if (now < Number(props.getProperty('GW_OPEN_UNTIL') || 0)) { props.setProperty('GW_KEY_HASH', hash); props.deleteProperty('GW_OPEN_UNTIL'); props.deleteProperty('GW_PENDING'); want = hash; log_('INFO', 'Gateway connected, code ' + localCode_(hash)); }
    else { props.setProperty('GW_PENDING', JSON.stringify({ h: hash, at: now })); return { ok: false, e: 'Waiting: press Connect the gateway in Settings', code: localCode_(hash) }; }
  }
  if (hash !== want) return { ok: false, e: 'Not allowed' };
  if (b.gw === 3) return gatewayQuick_(b, props, now);
  var recs = Array.isArray(b.recs) ? b.recs : (b.r ? [{ t: Math.floor(now / 60e3) * 60, r: b.r, s: [], err: b.err }] : []);
  var lastT = Number(props.getProperty('LOCAL_LAST_T') || 0), rows = [], latest = null, latestRaw = null, err = null, netRows = [], netLatest = null, settingsLatest = null, plugsLatest = null, plugRows = [], ipNames = localPlugIps_(), tuyaLatest = null;
  recs.forEach(function (rec) {
    var mn = localMinute_(rec);
    if (!mn) { err = { at: now, e: String((rec && rec.err) || 'no registers').slice(0, 200) }; return; }
    if (!(mn.t > now - 3 * 86400e3 && mn.t < now + 120e3) || mn.t <= lastT) return;   // outside the window or already stored
    rows.push(mn.row); lastT = mn.t;
    latest = mn.live; latest.n = mn.n; latest.samples = mn.samples; latest.err = rec.err ? String(rec.err).slice(0, 200) : null; latestRaw = rec.r;
    // 18 Dec 2026: the gateway's broadband / logger / Wi-Fi check each minute, and the inverter's own settings every 10 minutes
    if (rec.net && typeof rec.net === 'object' && Object.keys(rec.net).length) { netRows.push([new Date(mn.t), localNum_(rec.net.i), localNum_(rec.net.l), localNum_(rec.net.s)]); netLatest = { time: new Date(mn.t).toISOString(), inetMs: localNum_(rec.net.i), loggerMs: localNum_(rec.net.l), signal: localNum_(rec.net.s) }; }
    // 23 Dec 2026: Smart Life (Tuya) devices the gateway heard announcing themselves on the home Wi-Fi (it only listens): id, address, protocol
    if (Array.isArray(rec.tu) && rec.tu.length) tuyaLatest = { time: new Date(mn.t).toISOString(), devices: localTuya_(rec.tu, prop_('TUYA_DEVICE_ID')) };
    if (rec.h && typeof rec.h === 'object' && Object.keys(rec.h).length) settingsLatest = { time: new Date(mn.t).toISOString(), s: localSettings_(rec.h), raw: rec.h };
    if (rec.p && typeof rec.p === 'object' && Object.keys(rec.p).length) { var pl = localPlugs_(rec.p, ipNames); plugsLatest = { time: new Date(mn.t).toISOString(), plugs: pl }; pl.forEach(function (x) { if (!x.e) plugRows.push([new Date(mn.t), x.name, x.on === null ? '' : (x.on ? 1 : 0), x.w === null ? '' : x.w, x.wh === null ? '' : x.wh]); }); }
  });
  if (netRows.length) { var nsh = sheet_('GatewayNet'); if (nsh.getLastRow() < 1) nsh.appendRow(['time', 'internet_ms', 'logger_ms', 'wifi_dbm']); nsh.getRange(nsh.getLastRow() + 1, 1, netRows.length, 4).setValues(netRows); }
  if (netLatest) props.setProperty('LOCAL_NET', JSON.stringify(netLatest));
  if (settingsLatest) props.setProperty('LOCAL_SETTINGS', JSON.stringify(settingsLatest));
  if (plugsLatest) props.setProperty('LOCAL_PLUGS', JSON.stringify(plugsLatest));
  if (tuyaLatest && tuyaLatest.devices.length) { props.setProperty('LOCAL_TUYA', JSON.stringify(tuyaLatest)); log_('INFO', 'Gateway heard Smart Life devices: ' + tuyaLatest.devices.map(function (d) { return (d.heater ? 'the heater' : 'a device') + ' at ' + d.ip + ', protocol ' + d.v; }).join('; ')); }
  if (plugRows.length && onServer_()) { var psh = sheet_('LocalPlugMin'); if (psh.getLastRow() < 1) psh.appendRow(['time', 'plug', 'on', 'watts', 'today_wh']); psh.getRange(psh.getLastRow() + 1, 1, plugRows.length, 5).setValues(plugRows); }   // every minute: the server only
  if (rows.length) {
    var sh = sheet_('LocalMin'); if (sh.getLastRow() < 1) sh.appendRow(READINGS_HEAD);
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, 13).setValues(rows);
    props.setProperty('LOCAL_LAST_T', String(lastT));
  }
  if (err) props.setProperty('LOCAL_ERR', JSON.stringify(err));
  if (latest) {
    props.setProperty('LOCAL_READING', JSON.stringify(latest));
    // a comparison copy every 10 minutes (raw registers, what they decode to, and SolisCloud's latest), so the decoding can be checked
    // once Dad's server is in charge only it writes the copy (20 Dec 2026: both were writing it after the hand-over)
    if (now - Number(props.getProperty('LOCAL_SHARED') || 0) >= LOCAL_SHARE_MS_ && !(props.getProperty('HANDED_OVER') && !onServer_())) {
      props.setProperty('LOCAL_SHARED', String(now));
      try { ghWriteJson_('live/local.json', { at: latest.time, local: latest, raw: latestRaw, cloud: parseJson_(props.getProperty('LAST_READING'), null), stored: rows.length, queued: recs.length, ctl: ((parseJson_(props.getProperty('LOCAL_SETTINGS'), null) || {}).s || {}).ctl || null, slots: localSlotRaw_(parseJson_(props.getProperty('LOCAL_SETTINGS'), null)) }, 'Local reading ' + localDate_(now), true); props.setProperty('LOCAL_SHARE_ERR', ''); }
      catch (eg) { props.setProperty('LOCAL_SHARE_ERR', String(eg && eg.message ? eg.message : eg).slice(0, 200)); }
    }
  }
  // the plugs to read and the plugs' login hash (data for the gateway's read-only plug reads; the password itself is never sent)
  var out = { ok: true, got: recs.length, stored: rows.length, soc: latest ? latest.m.socPct : null }, ips = Object.keys(ipNames), th = localTapoHash_();
  if (ips.length) out.plugs = ips.join(' ');
  if (th) out.tp = th;
  return out;
}

/** The slot registers as read, for the comparison copy: which are on, the first charge and sell slot, the storage mode, who is steering, the clock. */
function localSlotRaw_(st) { if (!st || !st.raw) return null; var o = { at: st.time }; [43110, 43132, 43135, 33289, 34504, 99001, 43707, 43708, 43709, 43710, 43711, 43712, 43713, 43714, 43750, 43751, 43752, 43753, 43754, 43755, 43756].forEach(function (k) { if (st.raw[k] !== undefined) o[k] = st.raw[k]; }); return o; }

/** PLUG_IPS ("Name=192.168.68.57, ...") -> {ip: name}. */
function localPlugIps_() {
  var out = {};
  String(prop_('PLUG_IPS', '') || '').split(',').forEach(function (x) { var m = String(x).trim().match(/^(.{1,40}?)\s*=\s*(\d{1,3}(?:\.\d{1,3}){3})$/); if (m) out[m[2]] = m[1].trim(); });
  return out;
}
/** The Tapo plugs' local login (KLAP v2): sha256(sha1(email) + sha1(password)) in hex, or null without a login in Settings. */
function localTapoHash_() {
  var e = String(prop_('TAPO_LOCAL_EMAIL', '') || '').trim(), pw = String(prop_('TAPO_LOCAL_PASSWORD', '') || '');
  if (!e || !pw) return null;
  var D = Utilities.DigestAlgorithm, a = Utilities.computeDigest(D.SHA_1, e, Utilities.Charset.UTF_8), b = Utilities.computeDigest(D.SHA_1, pw, Utilities.Charset.UTF_8);
  var h = Utilities.computeDigest(D.SHA_256, a.concat(b)), s = '';
  for (var i = 0; i < h.length; i++) s += ((h[i] & 255) + 256).toString(16).slice(1);
  return s;
}
/** Pure: the gateway's plug reads {ip: {on, mw, wh} or {e}} -> [{name, ip, on, w, wh, e}] (w in watts). */
function localPlugs_(p, ipNames) {
  return Object.keys(p).map(function (ip) {
    var x = p[ip] || {}, num = function (v) { return v === null || v === undefined || v === '' || !isFinite(Number(v)) ? null : Number(v); };
    return { name: (ipNames || {})[ip] || ip, ip: ip, on: x.on === true || x.on === 'true' ? true : x.on === false || x.on === 'false' ? false : null,
      w: num(x.mw) === null ? null : Math.round(num(x.mw) / 100) / 10, wh: num(x.wh), e: x.e ? String(x.e).slice(0, 60) : null };
  });
}

/**
 * Fill gaps in the reading history from the gateway's minutes (LocalMin), before asking SolisCloud. For the last 3 days, any stretch with no
 * reading (Readings or ReadingsHist) within 6 minutes gets one gateway minute every 10 minutes, added to ReadingsHist, the same place
 * SolisCloud's day records go. Live SolisCloud readings are never replaced. Runs in the spare half hour and the daily job.
 */
function localGapsFill_(now) {
  now = now || new Date().getTime();
  if (!PropertiesService.getScriptProperties().getProperty('GW_KEY_HASH')) return 'no gateway';
  var since = now - 3 * 86400e3;
  var have = lastRows_('Readings', 1, since - 600e3).concat(lastRows_('ReadingsHist', 1, since - 600e3)).map(function (r) { return new Date(r[0]).getTime(); }).sort(function (a, b) { return a - b; });
  // cheap check first: any stretch of over 20 minutes with no reading (a missed 10-minute reading)? Only then read the gateway's minutes.
  var gap = false, prev = since; have.concat([now - 5 * 60e3]).forEach(function (t) { if (t >= since && t - prev > 20 * 60e3) gap = true; if (t > prev) prev = t; });
  if (!gap) return 'no gaps';
  var mins = lastRows_('LocalMin', 13, since);   // oldest first, as lastRows_ returns them (18 Dec: a .reverse() here added one stray reading an hour)
  if (!mins.length) return 'no gateway minutes';
  var add = [], lastAdd = -Infinity, j = 0, today = localDate_(now), days = {};
  mins.forEach(function (r) {
    var t = new Date(r[0]).getTime(); if (t > now - 5 * 60e3) return;   // the live readings may still arrive for the last few minutes
    while (j < have.length - 1 && have[j + 1] <= t) j++;
    var near = have.length && (Math.abs(have[j] - t) < 6 * 60e3 || (j + 1 < have.length && Math.abs(have[j + 1] - t) < 6 * 60e3));
    if (near || t - lastAdd < 10 * 60e3) return;
    add.push(r); lastAdd = t; days[localDate_(t)] = 1;
  });
  if (add.length) {
    var sh = sheet_('ReadingsHist'); sh.getRange(sh.getLastRow() + 1, 1, add.length, 13).setValues(add); sortHist_();
    var scored = {}; lastRows_('Daily', 1, 0).forEach(function (r) { scored[r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10)] = 1; });
    Object.keys(days).forEach(function (d) { try { dayCacheDrop_(d); } catch (e) { /* the day is rebuilt next time anyway */ } if (d !== today && scored[d]) { try { scoreDay_(d); } catch (e2) { log_('WARN', 'Re-score ' + d + ': ' + e2.message); } } });
    log_('INFO', 'Gateway filled ' + add.length + ' missing readings (' + Object.keys(days).join(', ') + ')');
  }
  return add.length ? 'Filled ' + add.length + ' readings from the gateway' : 'no gaps';
}

/** Keep 14 days of gateway minutes (about 20,000 rows) in Google Sheets. Dad's server keeps every minute for good. Daily job. */
function localPrune_(now) {
  if (onServer_()) return 0;
  try { var nsh = sheet_('GatewayNet'), nl = nsh.getLastRow(); if (nl > 2) { var nts = nsh.getRange(2, 1, nl - 1, 1).getValues(), nn = 0; while (nn < nts.length && new Date(nts[nn][0]).getTime() < now - 14 * 86400e3) nn++; if (nn) nsh.deleteRows(2, nn); } } catch (en) { /* tried again tomorrow */ }
  var sh = sheet_('LocalMin'), last = sh.getLastRow(); if (last < 3) return 0;
  var cut = now - 14 * 86400e3, ts = sh.getRange(2, 1, last - 1, 1).getValues(), n = 0;
  while (n < ts.length && new Date(ts[n][0]).getTime() < cut) n++;
  if (n) sh.deleteRows(2, n);
  return n;
}

/** The gateway's reading if it is fresh, whether or not it feeds the live figures (for the 10-minute record when SolisCloud fails). */
function localRecent_(now) {
  if (!PropertiesService.getScriptProperties().getProperty('GW_KEY_HASH')) return null;
  var lr = parseJson_(PropertiesService.getScriptProperties().getProperty('LOCAL_READING'), null);
  return lr && lr.m && lr.m.socPct !== null && now - msOf_(lr.time) <= LOCAL_FRESH_MS_ ? lr : null;
}

/**
 * A quick live read (version 3, from 18 Dec 2026): {gw: 3, k, t, r: power registers} every 10 seconds, sent only to the Oracle server.
 * It updates the live reading only (no minute row); the day's totals it doesn't carry stay as the last full read had them.
 */
function gatewayQuick_(b, props, now) {
  var raw = b.r && typeof b.r === 'object' ? b.r : {}; if (!Object.keys(raw).length) return { ok: false, e: 'No registers' };
  var t = Number(b.t) * 1000; if (!(t > now - 120e3 && t < now + 60e3)) t = now;
  var prev = parseJson_(props.getProperty('LOCAL_READING'), null);
  if (prev && msOf_(prev.time) >= t) return gatewayPlugReply_({ ok: true, old: true }, b, props, now);
  var dq = localDecode_(raw), m = dq.m, ex = prev ? prev.extra : null;
  if (dq.extra && dq.extra.status !== null && dq.extra.status !== undefined) { ex = Object.assign({}, ex || {}); ex.status = dq.extra.status; }   // 24 Dec 2026: the inverter's state comes with every quick read, for the fault alert
  if (prev && prev.m) Object.keys(prev.m).forEach(function (k) { if (m[k] === null || m[k] === undefined) m[k] = prev.m[k]; });
  props.setProperty('LOCAL_READING', JSON.stringify({ time: new Date(t).toISOString(), m: m, extra: ex, n: Object.keys(raw).length, samples: prev ? prev.samples : null, quick: true }));
  return gatewayPlugReply_({ ok: true }, b, props, now);
}

/** 23 Dec 2026: the plug switching that rides on the live posts (Plugs.gs): take the gateway's report, then hand it any request waiting. */
function gatewayPlugReply_(out, b, props, now) {
  try {
    if (b.ps) { plugGwCheck_(String(b.ps).slice(0, 400)); var id = String(b.ps).match(/^\d{10,16}/); if (id) out.psgot = id[0]; }
    else if (props.getProperty('GW_PLUG_SW')) plugGwCheck_(null);
    var c = plugGwCmd_(parseJson_(props.getProperty('GW_PLUG_SW'), null), now); if (c) out.sw = c;
  } catch (e) { /* the reading still counts */ }
  try { var ct = ctlTick_(props, now, b); if (ct) out.sc = ct; } catch (ec) { /* the inverter keeps the schedule it has */ }   // 31 Dec 2026: a new schedule (Control.gs), only while Billy has Helm switched on
  try { var cq = ctlAskWire_(parseJson_(props.getProperty('CTL_ASK'), null), now); if (cq) out.cq = cq; } catch (eq) { /* nothing asked */ }   // 31 Dec 2026: what Billy has just asked for in the app
  return out;
}

/** The newest local reading, if fresh and local live figures are switched on. Else null. */
function localFresh_(now) {
  if (prop_('LOCAL_LIVE') !== 'true') return null;
  var lr = parseJson_(PropertiesService.getScriptProperties().getProperty('LOCAL_READING'), null);
  if (!lr || !lr.m || lr.m.socPct === null || now - msOf_(lr.time) > LOCAL_FRESH_MS_) return null;
  return lr;
}

/** Setup button: accept the gateway that is waiting (or the next one in the next 15 minutes). */
function gatewayConnect_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), p = parseJson_(props.getProperty('GW_PENDING'), null);
  if (p && p.h && now - p.at < 30 * 60e3) {
    props.setProperty('GW_KEY_HASH', p.h); props.deleteProperty('GW_PENDING'); props.deleteProperty('GW_OPEN_UNTIL');
    log_('INFO', 'Gateway connected, code ' + localCode_(p.h));
    return 'Gateway connected. Its code is ' + localCode_(p.h) + ': check it matches the code the gateway showed. Readings start within a minute.';
  }
  props.deleteProperty('GW_KEY_HASH'); props.setProperty('GW_OPEN_UNTIL', String(now + 15 * 60e3));
  return 'No gateway waiting. The next one to send a reading in the next 15 minutes will be connected. Run the install on the gateway now.';
}

/** Setup button: what the gateway last sent. */
function gatewayStatus_() {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime(), lr = parseJson_(props.getProperty('LOCAL_READING'), null), er = parseJson_(props.getProperty('LOCAL_ERR'), null);
  var h = props.getProperty('GW_KEY_HASH');
  if (!h) return 'No gateway connected yet.';
  var s = 'Gateway ' + localCode_(h) + '. ';
  if (!lr) s += 'No reading yet. ';
  else { var a = Math.round((now - msOf_(lr.time)) / 1000); s += 'Last reading ' + (a < 120 ? a + ' s' : Math.round(a / 60) + ' min') + ' ago: battery ' + lr.m.socPct + '%, solar ' + lr.m.pvKw + ' kW, house ' + lr.m.loadKw + ' kW, grid ' + lr.m.gridKw + ' kW, battery ' + lr.m.battKw + ' kW. Inverter clock ' + (lr.extra && lr.extra.clock) + '. ' + (lr.samples ? 'Each minute averages ' + lr.samples + ' reads. ' : 'Old once-a-minute version: re-run the install. '); }
  var ltm = Number(props.getProperty('LOCAL_LAST_T') || 0), lta = ltm ? Math.round((now - ltm) / 60000) : null;   // the full minute records, which can stop while the live readings carry on (23 Dec 2026)
  if (lr && lta !== null && lta >= 10) s += 'Its full minute records stopped ' + (lta < 120 ? lta + ' min' : Math.round(lta / 60) + ' h') + ' ago (plug readings and inverter settings come with them). ';
  if (er && (!lr || er.at > msOf_(lr.time))) s += 'Last problem: ' + er.e + '. ';
  var ns = localNetSummary_(now);
  if (ns) s += 'Last 24 h: broadband down ' + ns.internetDownMin + ' min, logger not answering ' + ns.loggerDownMin + ' min' + (ns.loggerDownNowMin ? ' (now, for ' + ns.loggerDownNowMin + ' min)' : '') + (ns.wifiDbm !== null ? ', gateway Wi-Fi ' + ns.wifiDbm + ' dBm' : '') + '. ';
  var st = parseJson_(props.getProperty('LOCAL_SETTINGS'), null);
  if (st && st.s) s += 'Inverter set to: reserve ' + st.s.reserveSoc + '%, charge up to ' + st.s.maxChargeSoc + '%' + (st.s.modeBits ? ', ' + [st.s.modeBits.selfUse ? 'self-use' : '', st.s.modeBits.timed ? 'timed charging' : '', st.s.modeBits.gridCharge ? 'grid charging allowed' : '', st.s.modeBits.feedInFirst ? 'feed-in first' : ''].filter(function (x) { return x; }).join(', ') : '') + (st.s.sched ? '; ' + schedSay_(st.s.sched.charge, schedOnInverter_(props, now).offS, now) : '') + (!st.s.sched && st.s.slots.length ? '; slots ' + st.s.slots.map(function (x) { return (x.charge ? 'charge ' + x.charge : '') + (x.charge && x.discharge ? ', ' : '') + (x.discharge ? 'discharge ' + x.discharge : ''); }).join('; ') : '') + ' (read ' + Math.round((now - msOf_(st.time)) / 60000) + ' min ago). ';
  var lp = parseJson_(props.getProperty('LOCAL_PLUGS'), null);
  if (lp && lp.plugs) s += 'Plugs read at home (' + Math.round((now - msOf_(lp.time)) / 60000) + ' min ago): ' + lp.plugs.map(function (x) { return x.name + ' ' + (x.e ? '(' + x.e + ')' : (x.on ? 'on' : 'off') + (x.w !== null ? ', ' + x.w + ' W' : '') + (x.wh !== null ? ', ' + (x.wh / 1000).toFixed(2) + ' kWh today' : '')); }).join('; ') + '. ';
  else s += Object.keys(localPlugIps_()).length ? (localTapoHash_() ? 'Plugs: waiting for the gateway\'s first read (it needs the latest install). ' : 'Plugs: add the Tapo app email and password in Settings → Tapo plugs to read them at home. ') : '';
  var tu = parseJson_(props.getProperty('LOCAL_TUYA'), null);
  if (tu && tu.devices) s += 'Smart Life devices heard at home: ' + tu.devices.map(function (d) { return (d.heater ? 'summerhouse heater' : 'device') + ' ' + d.ip + ' (protocol ' + (d.v || '?') + ')'; }).join('; ') + '. ';
  var se = props.getProperty('LOCAL_SHARE_ERR'); if (se) s += 'Comparison copy failed: ' + se + '. ';
  s += 'Live figures from the gateway: ' + (prop_('LOCAL_LIVE') === 'true' ? 'on.' : 'off (SolisCloud is used).');
  return s;
}

/** The reading behind the live figures: the gateway's when fresh and switched on, else SolisCloud's LAST_READING. Any of the gateway's
 *  day totals it could not read are taken from SolisCloud's. src says which: 'gateway' or 'solis'. */
function liveLast_(now, cloud) {
  var c = cloud !== undefined ? cloud : parseJson_(PropertiesService.getScriptProperties().getProperty('LAST_READING'), null), l = localFresh_(now);
  if (!l) { if (c) c.src = 'solis'; return c; }
  if (c && c.m) Object.keys(c.m).forEach(function (k) { if ((l.m[k] === null || l.m[k] === undefined) && c.m[k] !== undefined) l.m[k] = c.m[k]; });
  l.src = 'gateway'; return l;
}

/**
 * Minute by minute for one day, from the gateway's own readings (LocalMin): solar, house, grid (+ buying, − selling; the car is outside the
 * inverter's meter, so not in it), battery (+ charging) and battery %. Apps Script keeps 14 days of these; the server keeps them all.
 * Pure part: rows [time, soc, pv, ac, load, grid, batt, ...] -> arrays of 1440 (null where there is no reading).
 */
function localMinutesPack_(rows, startMs, mins) {
  var n = mins || 1440, out = { startMs: startMs, pv: [], load: [], grid: [], batt: [], soc: [], have: 0 }, i;
  for (i = 0; i < n; i++) { out.pv.push(null); out.load.push(null); out.grid.push(null); out.batt.push(null); out.soc.push(null); }
  var r2 = function (v) { return v === '' || v === null || v === undefined || !isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100; };
  rows.forEach(function (r) {
    var k = Math.floor((new Date(r[0]).getTime() - startMs) / 60e3); if (!(k >= 0 && k < n)) return;
    if (out.pv[k] === null) out.have++;
    out.soc[k] = r2(r[1]); out.pv[k] = r2(r[2]); out.load[k] = r2(r[4]); out.grid[k] = r2(r[5]); out.batt[k] = r2(r[6]);
  });
  return out;
}
function getMinutes(key, dateStr) {
  requireView_(key);
  var now = new Date().getTime(), today = localDate_(now);
  var ds = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '')) && String(dateStr) <= today ? String(dateStr) : today;
  var start = dayStartMs_(ds), end = dayStartMs_(localDate_(start + 26 * 3600e3));   // 23 or 25 hours when the clocks change
  if (now - start > 15 * 86400e3 && !onServer_()) return { date: ds, startMs: start, have: 0, note: 'Minute readings are kept for 14 days.' };
  var rows = lastRows_('LocalMin', 7, start).filter(function (r) { var t = new Date(r[0]).getTime(); return t >= start && t < end; });
  var p = localMinutesPack_(rows, start, Math.round((end - start) / 60e3)); p.date = ds; p.generated = now;
  return p;
}

/** The plugs as the gateway last read them at home, if under 5 minutes old: [{name, on, w, wh}] (wh: today so far). Null otherwise. */
function localPlugsFresh_(now) {
  var lp = parseJson_(PropertiesService.getScriptProperties().getProperty('LOCAL_PLUGS'), null);
  if (!lp || !lp.plugs || now - msOf_(lp.time) > 5 * 60e3) return null;
  var ok = lp.plugs.filter(function (x) { return !x.e; }); if (!ok.length) return null;
  return { time: lp.time, plugs: ok.map(function (x) { return { name: x.name, on: x.on, w: x.w, wh: x.wh }; }) };
}

// ---- what the inverter is doing, and what Helm would be doing (21 Dec 2026) ----
// One set of names for both, so the two can be compared like for like on the Helm page (getInverterDay).
var INV_STATES_ = {
  grid_charge: 'Charging from the grid', solar_charge: 'Charging from solar', battery_house: 'Battery running the house',
  sell: 'Selling from the battery', hold: 'Holding (the grid runs the house)', empty: 'Battery empty (the grid runs the house)', idle: 'Battery resting'
};
/**
 * Pure: the battery's state from one reading (kW; grid + buying, battery + charging; the car is outside the inverter's meter, so not in grid).
 * Charging: from the grid when the inverter is also buying, else from solar. Discharging: selling when more goes out to the grid than the solar
 * surplus, else running the house. Neither: holding when the grid runs the house and the battery has charge to give, empty when it is at its floor.
 */
function invState_(pv, load, grid, batt, soc, floorPct) {
  var n = function (v) { return v === null || v === undefined || v === '' || !isFinite(Number(v)) ? null : Number(v); };
  pv = n(pv) || 0; load = n(load) || 0; grid = n(grid); batt = n(batt); soc = n(soc);
  if (batt === null || grid === null) return null;
  if (batt > 0.2) return grid > 0.2 ? 'grid_charge' : 'solar_charge';
  if (batt < -0.2) return grid < -0.3 && -grid > Math.max(0, pv - load) + 0.3 ? 'sell' : 'battery_house';
  if (grid > 0.2) return soc !== null && soc <= (floorPct || 12) + 1.5 ? 'empty' : 'hold';
  return 'idle';
}

/**
 * Pure: Solis AI's commands to the inverter, in words, from SolisCloud's own settings record (the InverterSettings sheet, written by captureSettings_
 * every reading: [time, field, old, new]). One source: what SolisCloud says was set. Solis AI steers the battery with a remote charge/discharge
 * command: batteryCDEnableSet (on/off), batteryCDSet (0 charge, 1 discharge) and batteryCDISet (the current, A). Its maximum charge/discharge
 * currents (batteryCMaxiSet / batteryDMaxiSet / batteryDischargeLimiting) drift a few amps all day, so only a move of 20 A or more is shown.
 * Changes at the same minute become one line. vBatt: battery volts, for the kW.
 */
function invCommandsFrom_(rows, vBatt) {
  // 21 Dec 2026 (Billy: "the inverter is capped at 60 A"): these are the battery's own amps at about 51 V, not mains amps at 230 V, so the kW
  // and the mains amps are both given (84 A of battery current is about 4.3 kW, about 19 A from the mains)
  var V = vBatt || 51.2, kw0 = function (a) { return Math.round(Number(a) * V / 100) / 10; }, kw = function (a) { return kw0(a) + ' kW, about ' + Math.round(Number(a) * V / 230) + ' A from the mains'; }, byT = {}, order = [];
  rows.forEach(function (r) {
    var t = new Date(r[0]).getTime(), k = Math.floor(t / 60e3); if (!isFinite(t)) return;
    if (!byT[k]) { byT[k] = { t: t, f: {} }; order.push(k); }
    byT[k].f[String(r[1])] = { old: r[2], now: r[3] };
  });
  var out = [];
  order.forEach(function (k) {
    var f = byT[k].f, w = [], en = f.batteryCDEnableSet, dir = f.batteryCDSet, cur = f.batteryCDISet;
    var dirName = function (v) { return String(v) === '1' ? 'sell/discharge' : 'charge'; };
    if (en && String(en.now) === '0') w.push('Solis AI ended its battery command');
    else if (en && String(en.now) === '1') w.push('Solis AI started a ' + (dir ? dirName(dir.now) : 'battery') + ' command' + (cur ? ' at ' + Math.round(Number(cur.now)) + ' A of battery current (about ' + kw(cur.now) + ')' : ''));
    else if (dir) w.push('Solis AI switched to ' + dirName(dir.now) + (cur ? ' at ' + Math.round(Number(cur.now)) + ' A of battery current (about ' + kw(cur.now) + ')' : ''));
    else if (cur && Math.abs(Number(cur.now) - Number(cur.old)) >= 20) w.push('Solis AI set the battery to ' + Math.round(Number(cur.now)) + ' A of battery current (about ' + kw(cur.now) + ')');
    [['batteryCMaxiSet', 'charge'], ['batteryDMaxiSet', 'discharge']].forEach(function (m) { var x = f[m[0]]; if (x && Math.abs(Number(x.now) - Number(x.old)) >= 20) w.push('most battery ' + m[1] + ' current ' + Math.round(Number(x.old)) + ' → ' + Math.round(Number(x.now)) + ' A'); });
    Object.keys(f).forEach(function (n) { if (!/^battery(CDEnableSet|CDSet|CDISet|CMaxiSet|DMaxiSet|DischargeLimiting)$/.test(n)) w.push(n + ' ' + f[n].old + ' → ' + f[n].now); });
    if (w.length) out.push({ t: byT[k].t, what: w.join('; ') });
  });
  return out;
}

/**
 * Pure: one day in 5-minute cells. mins: LocalMin rows [time, soc, pv, ac, load, grid, batt]; helm: HelmVsInverter rows [time, soc, action, helm_batt_kw, ...];
 * changes: [{t, what}] (invCommandsFrom_). Each cell: the inverter's state (the most common over its minutes) and Helm's (its choice for that
 * moment, on the same house and solar). Returns { cells: [{a, h}], agreePct, n, diffs: [{from, to, a, h}], changes: [{t, what}] }.
 */
function invDayPack_(startMs, nCells, mins, helm, changes, floorPct) {
  var cells = [], i, CELL = 5 * 60e3;
  for (i = 0; i < nCells; i++) cells.push({ a: null, h: null, cnt: {}, pv: 0, ld: 0, m: 0, soc: null });
  mins.forEach(function (r) {
    var k = Math.floor((new Date(r[0]).getTime() - startMs) / CELL); if (!(k >= 0 && k < nCells)) return;
    var c = cells[k], st = invState_(r[2], r[4], r[5], r[6], r[1], floorPct);
    if (st) c.cnt[st] = (c.cnt[st] || 0) + 1;
    if (isFinite(Number(r[2])) && r[2] !== '' && isFinite(Number(r[4])) && r[4] !== '') { c.pv += Number(r[2]); c.ld += Number(r[4]); c.m++; }
    if (r[1] !== '' && r[1] !== null && isFinite(Number(r[1]))) c.soc = Number(r[1]);
  });
  cells.forEach(function (c) { var best = 0; Object.keys(c.cnt).forEach(function (s) { if (c.cnt[s] > best) { best = c.cnt[s]; c.a = s; } }); });
  helm.forEach(function (r) {
    var k = Math.floor((new Date(r[0]).getTime() - startMs) / CELL); if (!(k >= 0 && k < nCells)) return;
    var c = cells[k], b = Number(r[3]); if (r[3] === '' || r[3] === null || !isFinite(b) || !c.m) return;
    var pv = c.pv / c.m, ld = c.ld / c.m, soc = c.soc !== null ? c.soc : r[1], cmd = String(r[4] || '');
    // 23 Dec 2026: what Helm would have the inverter doing (its slot then), not the plan's figure for the half hour: a sell slot is selling for its whole
    // length, rather than flickering between selling and running the house as the house's use goes up and down around the plan's average
    if (/^charge/.test(cmd)) c.h = b > 0.2 ? 'grid_charge' : 'hold';
    else if (/^hold/.test(cmd)) c.h = ld > pv + 0.2 ? 'hold' : invState_(pv, ld, 0, pv - ld, soc, floorPct);
    else if (/^export/.test(cmd)) c.h = 'sell';
    else if (/^self-use/.test(cmd)) c.h = soc !== null && soc !== '' && Number(soc) <= (floorPct || 12) + 1.5 && ld > pv + 0.2 ? 'empty' : invState_(pv, ld, 0, pv - ld, soc, floorPct);
    else c.h = invState_(pv, ld, ld - pv + b, b, soc, floorPct);   // older rows: Helm's battery on the same house and solar
  });
  // the half-hourly plan runs in the first minutes of each half hour, so the 5-minute re-plan skips them: carry Helm's state over that gap
  for (i = 1; i < nCells; i++) if (!cells[i].h && cells[i].m && cells[i - 1].h && (i < 2 || cells[i - 2].h || true)) { if (cells[i - 1].hFill) continue; cells[i].h = cells[i - 1].h; cells[i].hFill = true; }
  var n = 0, same = 0, diffs = [];
  cells.forEach(function (c, k) {
    if (!c.a || !c.h) return; n++;
    if (c.a === c.h) { same++; return; }
    var L = diffs[diffs.length - 1], t = startMs + k * CELL;
    if (L && L.a === c.a && L.h === c.h && L.to === t) L.to = t + CELL; else diffs.push({ from: t, to: t + CELL, a: c.a, h: c.h });
  });
  return { cells: cells.map(function (c) { return { a: c.a, h: c.h }; }), n: n, agreePct: n ? Math.round(same / n * 100) : null, diffs: diffs,
    changes: (changes || []).filter(function (x) { return x.t >= startMs && x.t < startMs + nCells * CELL; }) };
}

/** The Helm page's "Inverter against Helm" for one day (today by default): 5-minute cells, agreement, where they differ, and the inverter's setting changes. */
function getInverterDay(key, dateStr) {
  requireView_(key);
  var now = new Date().getTime(), today = localDate_(now);
  var ds = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '')) && String(dateStr) <= today ? String(dateStr) : today;
  var start = dayStartMs_(ds), end = dayStartMs_(localDate_(start + 26 * 3600e3)), nCells = Math.round((end - start) / 300e3);
  var within = function (r) { var t = new Date(r[0]).getTime(); return t >= start && t < end; };
  var mins = lastRows_('LocalMin', 7, start).filter(within), helm = [], changes = [];
  try { helm = lastRows_('HelmVsInverter', 9, start).filter(within); } catch (eh) { helm = []; }
  try { changes = invCommandsFrom_(lastRows_('InverterSettings', 4, start).filter(within), typeof BATTERY_V !== 'undefined' ? BATTERY_V : 51.2); } catch (ec) { changes = []; }
  var floor = 12; try { floor = plannerParams_(plannerOverrides_()).floorPct || 12; } catch (ef) { floor = 12; }
  var out = invDayPack_(start, nCells, mins, helm, changes, floor);
  out.date = ds; out.startMs = start; out.names = INV_STATES_; out.generated = now; out.helmFrom = helm.length ? new Date(helm[0][0]).getTime() : null;
  if (!helm.length) out.note = onServer_() ? 'Helm\'s 5-minute record starts on 18 Dec 2026.' : 'Helm\'s 5-minute record is kept on Dad\'s server.';
  try {   // the day's money, once it is scored (Daily: money paid only)
    var sh = sheet_('Daily'), last = sh.getLastRow();
    if (last > 1) sh.getRange(Math.max(2, last - 10), 1, Math.min(11, last - 1), DAILY_HEAD.length).getValues().forEach(function (r) {
      var d = r[0] instanceof Date ? localDate_(r[0].getTime()) : String(r[0]).slice(0, 10);
      if (d === ds && r[1] === 'ok') { var mr = helmRealApply_([{ date: ds, solis_cost_p: r[DAILY_HEAD.indexOf('solis_cost_p')], ours_cost_p: r[DAILY_HEAD.indexOf('ours_cost_p')] }])[0]; out.money = { solisP: Number(mr.solis_cost_p), helmP: mr.fair === 'wait' ? null : Number(mr.ours_cost_p) }; }
    });
  } catch (em) { /* money is extra */ }
  return out;
}
