/**
 * Local.gs - readings straight from the inverter over Modbus port 502 (from 17 Dec 2026).
 *
 * campbell-gateway (the Linksys running OpenWrt at Dad's) reads the Solis logger once a minute and posts the raw input registers here.
 * READ ONLY: the gateway only reads registers and nothing here can send anything back to the inverter.
 * The decoding lives only here (one source for every figure); the gateway sends raw numbers.
 *
 * Joining: the gateway makes its own key. Its first post waits until Billy presses "Connect the gateway" in Setup, which accepts the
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

/** The 6-letter code shown on the gateway and in Setup, so Billy can see they match. */
function localKeyHash_(key) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(key)), s = '';
  for (var i = 0; i < b.length; i++) s += ((b[i] & 255) + 256).toString(16).slice(1);
  return s;
}
function localCode_(hash) { return String(hash).slice(0, 6).toUpperCase(); }

/** A post from the gateway: {gw: 1, k: key, r: {register: value}, err}. Returns a small JSON reply for the gateway's log. */
function gatewayPost_(b) {
  var props = PropertiesService.getScriptProperties(), now = new Date().getTime();
  var key = String(b.k || ''); if (!/^[0-9a-f]{32,64}$/.test(key)) return { ok: false, e: 'Bad key' };
  var hash = localKeyHash_(key), want = props.getProperty('GW_KEY_HASH');
  if (!want) {
    if (now < Number(props.getProperty('GW_OPEN_UNTIL') || 0)) { props.setProperty('GW_KEY_HASH', hash); props.deleteProperty('GW_OPEN_UNTIL'); props.deleteProperty('GW_PENDING'); want = hash; log_('INFO', 'Gateway connected, code ' + localCode_(hash)); }
    else { props.setProperty('GW_PENDING', JSON.stringify({ h: hash, at: now })); return { ok: false, e: 'Waiting: press Connect the gateway in Setup', code: localCode_(hash) }; }
  }
  if (hash !== want) return { ok: false, e: 'Not allowed' };
  var raw = b.r && typeof b.r === 'object' ? b.r : {}, n = Object.keys(raw).length;
  if (!n) { props.setProperty('LOCAL_ERR', JSON.stringify({ at: now, e: String(b.err || 'no registers').slice(0, 200) })); return { ok: false, e: 'No registers' }; }
  var dec = localDecode_(raw), rd = { time: new Date(now).toISOString(), m: dec.m, extra: dec.extra, n: n, err: b.err ? String(b.err).slice(0, 200) : null };
  props.setProperty('LOCAL_READING', JSON.stringify(rd));
  if (typeof battLogAdd_ === 'function') battLogAdd_(now, dec, raw);   // 18 Dec 2026: each minute's battery reading kept for the battery model (Battery.gs)
  // a comparison copy every 10 minutes (raw registers, what they decode to, and SolisCloud's latest), so the decoding can be checked
  if (now - Number(props.getProperty('LOCAL_SHARED') || 0) >= LOCAL_SHARE_MS_) {
    props.setProperty('LOCAL_SHARED', String(now));
    try { ghWriteJson_('live/local.json', { at: rd.time, local: rd, raw: raw, cloud: parseJson_(props.getProperty('LAST_READING'), null) }, 'Local reading ' + localDate_(now), true); props.setProperty('LOCAL_SHARE_ERR', ''); }
    catch (eg) { props.setProperty('LOCAL_SHARE_ERR', String(eg && eg.message ? eg.message : eg).slice(0, 200)); }
  }
  return { ok: true, n: n, soc: dec.m.socPct };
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
  else { var a = Math.round((now - msOf_(lr.time)) / 1000); s += 'Last reading ' + (a < 120 ? a + ' s' : Math.round(a / 60) + ' min') + ' ago: battery ' + lr.m.socPct + '%, solar ' + lr.m.pvKw + ' kW, house ' + lr.m.loadKw + ' kW, grid ' + lr.m.gridKw + ' kW, battery ' + lr.m.battKw + ' kW. Inverter clock ' + (lr.extra && lr.extra.clock) + '. '; }
  if (er && (!lr || er.at > msOf_(lr.time))) s += 'Last problem: ' + er.e + '. ';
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
