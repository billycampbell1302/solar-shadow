/*
 * gas-shim.js - the Apps Script services the app uses, rebuilt for the Oracle server (from 18 Dec 2026).
 * It runs INSIDE the app's own sandbox, so every Date, array and object it hands back belongs to the app's world (instanceof Date works).
 * Everything that touches the outside (database, network, crypto, clock waits) goes through __host, which passes only strings and numbers.
 * The app code itself (src/*.gs) is unchanged: these globals behave like Google's for every call the app makes.
 */
(function (G) {
  'use strict';
  var H = G.__host; delete G.__host;
  var TZ = 'Europe/London';
  var ENV = JSON.parse(H.env());

  // ------------------------------------------------------------------ helpers
  function enc(v) {   // cell value -> storable JSON value
    if (v instanceof Date) return isNaN(v.getTime()) ? '' : { $d: v.getTime() };
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return isFinite(v) ? v : String(v);
    if (typeof v === 'boolean' || typeof v === 'string') return v;
    return String(v);
  }
  function dec(v) { return v && typeof v === 'object' && v.$d !== undefined ? new Date(v.$d) : (v === null || v === undefined ? '' : v); }
  function decRow(row, n) { var out = new Array(n); for (var i = 0; i < n; i++) out[i] = dec(row && i < row.length ? row[i] : ''); return out; }

  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function toB64(bytes) { return H.bytesToB64(JSON.stringify(Array.prototype.slice.call(bytes))); }
  function fromB64(s) { return JSON.parse(H.b64ToBytes(String(s))); }   // signed bytes, like Java
  function strToB64(s, cs) { return H.strToB64(String(s), cs || 'UTF-8'); }
  function dataToB64(v, cs) { return Array.isArray(v) ? toB64(v) : (v && typeof v.getBytes === 'function' ? toB64(v.getBytes()) : strToB64(v, cs)); }

  // ------------------------------------------------------------------ dates (Java SimpleDateFormat patterns, as Apps Script uses)
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var fmtCache = {};
  function tzName(tz) { tz = String(tz || TZ); if (/^(GMT|UTC|Z)$/i.test(tz)) return 'UTC'; var m = /^GMT([+-]\d{1,2})(?::?(\d{2}))?$/.exec(tz); if (m && !m[2]) return 'Etc/GMT' + (m[1][0] === '+' ? '-' : '+') + Math.abs(+m[1]); return tz; }
  function partsOf(ms, tz) {
    tz = tzName(tz);
    var f = fmtCache[tz] || (fmtCache[tz] = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short' }));
    var o = {}; f.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    var y = +o.year, mo = +o.month, d = +o.day, h = +o.hour % 24, mi = +o.minute, s = +o.second;
    var asUtc = Date.UTC(y, mo - 1, d, h, mi, s), off = Math.round((asUtc - (ms - ((ms % 1000) + 1000) % 1000)) / 60000);
    return { y: y, M: mo, d: d, H: h, m: mi, s: s, S: ((ms % 1000) + 1000) % 1000, dow: new Date(Date.UTC(y, mo - 1, d)).getUTCDay(), off: off };
  }
  function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
  function offStr(off, colon) { var sg = off < 0 ? '-' : '+', a = Math.abs(off); return sg + pad(Math.floor(a / 60), 2) + (colon ? ':' : '') + pad(a % 60, 2); }
  function formatDate(date, tz, fmt) {
    var ms = date instanceof Date ? date.getTime() : new Date(date).getTime();
    if (isNaN(ms)) throw new Error('Invalid argument: date');
    var p = partsOf(ms, tz), out = '', i = 0; fmt = String(fmt);
    while (i < fmt.length) {
      var c = fmt[i];
      if (c === "'") { var j = fmt.indexOf("'", i + 1); if (j === i + 1) { out += "'"; i += 2; continue; } if (j < 0) j = fmt.length; out += fmt.slice(i + 1, j); i = j + 1; continue; }
      if (!/[A-Za-z]/.test(c)) { out += c; i++; continue; }
      var n = 1; while (fmt[i + n] === c) n++; i += n;
      switch (c) {
        case 'y': out += n === 2 ? pad(p.y % 100, 2) : pad(p.y, n); break;
        case 'Y': out += n === 2 ? pad(p.y % 100, 2) : pad(p.y, n); break;
        case 'M': case 'L': out += n >= 4 ? MONTHS[p.M - 1] : n === 3 ? MONTHS[p.M - 1].slice(0, 3) : pad(p.M, n); break;
        case 'd': out += pad(p.d, n); break;
        case 'H': out += pad(p.H, n); break;
        case 'k': out += pad(p.H || 24, n); break;
        case 'h': out += pad(p.H % 12 || 12, n); break;
        case 'K': out += pad(p.H % 12, n); break;
        case 'm': out += pad(p.m, n); break;
        case 's': out += pad(p.s, n); break;
        case 'S': out += pad(p.S, 3).slice(0, Math.max(n, 3)).slice(0, n < 3 ? 3 : n); break;
        case 'E': out += n >= 4 ? DAYS[p.dow] : DAYS[p.dow].slice(0, 3); break;
        case 'u': out += String(p.dow === 0 ? 7 : p.dow); break;
        case 'a': out += p.H < 12 ? 'AM' : 'PM'; break;
        case 'Z': out += offStr(p.off, false); break;
        case 'X': out += p.off === 0 ? 'Z' : offStr(p.off, n >= 3); break;
        case 'z': out += /London/.test(tzName(tz)) ? (p.off === 60 ? 'BST' : 'GMT') : (p.off === 0 ? 'GMT' : 'GMT' + offStr(p.off, true)); break;
        case 'D': { var st = Date.UTC(p.y, 0, 1), cur = Date.UTC(p.y, p.M - 1, p.d); out += pad(Math.round((cur - st) / 864e5) + 1, n); break; }
        case 'w': { var t = new Date(Date.UTC(p.y, p.M - 1, p.d)); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); var ys = Date.UTC(t.getUTCFullYear(), 0, 1); out += pad(Math.ceil(((t - ys) / 864e5 + 1) / 7), n); break; }
        default: out += new Array(n + 1).join(c);
      }
    }
    return out;
  }
  function localToMs(y, mo, d, h, mi, s, ms, tz) {   // wall-clock time in tz -> epoch ms (DST-safe)
    var guess = Date.UTC(y, mo - 1, d, h, mi, s, ms || 0), t = guess;
    for (var k = 0; k < 3; k++) { var off = partsOf(t, tz).off; var nt = guess - off * 60000; if (nt === t) break; t = nt; }
    return t;
  }
  function parseDate(str, tz, fmt) {
    str = String(str); fmt = String(fmt);
    var v = { y: 1970, M: 1, d: 1, H: 0, m: 0, s: 0, S: 0, pm: null }, i = 0, k = 0;
    while (i < fmt.length) {
      var c = fmt[i];
      if (c === "'") { var j = fmt.indexOf("'", i + 1); if (j < 0) j = fmt.length; var lit = fmt.slice(i + 1, j); if (str.substr(k, lit.length) !== lit) throw new Error('Unparseable date: "' + str + '"'); k += lit.length; i = j + 1; continue; }
      if (!/[A-Za-z]/.test(c)) { if (str[k] !== c) throw new Error('Unparseable date: "' + str + '"'); k++; i++; continue; }
      var n = 1; while (fmt[i + n] === c) n++; i += n;
      var nextIsField = i < fmt.length && /[A-Za-z]/.test(fmt[i]);
      var m = nextIsField ? new RegExp('^\\d{' + n + '}').exec(str.slice(k)) : /^[A-Za-z]+|^-?\d+/.exec(str.slice(k));
      if (!m) throw new Error('Unparseable date: "' + str + '"');
      var tok = m[0]; k += tok.length;
      if (c === 'y' || c === 'Y') { v.y = +tok; if (tok.length === 2) v.y += 2000; }
      else if (c === 'M') v.M = /^\d+$/.test(tok) ? +tok : MONTHS.map(function (x) { return x.slice(0, 3).toLowerCase(); }).indexOf(tok.slice(0, 3).toLowerCase()) + 1;
      else if (c === 'd') v.d = +tok; else if (c === 'H' || c === 'k') v.H = +tok; else if (c === 'h' || c === 'K') v.H = +tok % 12;
      else if (c === 'm') v.m = +tok; else if (c === 's') v.s = +tok; else if (c === 'S') v.S = +tok; else if (c === 'a') v.pm = /^p/i.test(tok);
    }
    if (v.pm) v.H += 12;
    return new Date(localToMs(v.y, v.M, v.d, v.H, v.m, v.s, v.S, tz));
  }

  // ------------------------------------------------------------------ Blob
  function Blob(bytesOrString, contentType, name) {
    this._b = Array.isArray(bytesOrString) ? bytesOrString.slice() : (bytesOrString === undefined || bytesOrString === null ? [] : fromB64(strToB64(bytesOrString)));
    this._t = contentType || null; this._n = name || null;
  }
  Blob.prototype = {
    getBytes: function () { return this._b.slice(); },
    getDataAsString: function (cs) { return H.b64ToStr(toB64(this._b), cs || 'UTF-8'); },
    setDataFromString: function (s, cs) { this._b = fromB64(strToB64(s, cs)); return this; },
    setBytes: function (b) { this._b = b.slice(); return this; },
    getContentType: function () { return this._t; }, setContentType: function (t) { this._t = t; return this; },
    getName: function () { return this._n; }, setName: function (n) { this._n = n; return this; },
    copyBlob: function () { return new Blob(this._b, this._t, this._n); }, getBlob: function () { return this; },
    isGoogleType: function () { return false; }, getAs: function (t) { var b = this.copyBlob(); b._t = t; return b; }
  };

  // ------------------------------------------------------------------ Utilities
  var DigestAlgorithm = { MD2: 'MD2', MD5: 'MD5', SHA_1: 'SHA_1', SHA_256: 'SHA_256', SHA_384: 'SHA_384', SHA_512: 'SHA_512' };
  var MacAlgorithm = { HMAC_MD5: 'HMAC_MD5', HMAC_SHA_1: 'HMAC_SHA_1', HMAC_SHA_256: 'HMAC_SHA_256', HMAC_SHA_384: 'HMAC_SHA_384', HMAC_SHA_512: 'HMAC_SHA_512' };
  var Charset = { UTF_8: 'UTF-8', US_ASCII: 'US-ASCII' };
  G.Utilities = {
    DigestAlgorithm: DigestAlgorithm, MacAlgorithm: MacAlgorithm, Charset: Charset,
    formatDate: formatDate, parseDate: parseDate,
    formatString: function (f) { var a = Array.prototype.slice.call(arguments, 1), i = 0; return String(f).replace(/%(\d*\.?\d*)([sdf%])/g, function (m, w, t) { if (t === '%') return '%'; var v = a[i++]; if (t === 'd') return String(Math.trunc(+v)); if (t === 'f') { var p = /\.(\d+)/.exec(w); return (+v).toFixed(p ? +p[1] : 6); } return String(v); }); },
    sleep: function (ms) { H.sleep(Math.max(0, Math.min(+ms || 0, 300000))); },
    getUuid: function () { return H.uuid(); },
    base64Encode: function (d, cs) { return dataToB64(d, cs); },
    base64EncodeWebSafe: function (d, cs) { return dataToB64(d, cs).replace(/\+/g, '-').replace(/\//g, '_'); },
    base64Decode: function (s) { return fromB64(String(s).replace(/-/g, '+').replace(/_/g, '/')); },
    base64DecodeWebSafe: function (s) { return fromB64(String(s).replace(/-/g, '+').replace(/_/g, '/')); },
    computeDigest: function (alg, v, cs) { return fromB64(H.digest(String(alg), dataToB64(v, cs))); },
    computeHmacSignature: function (alg, v, key, cs) { return fromB64(H.hmac(String(alg), dataToB64(v, cs), dataToB64(key, cs))); },
    computeHmacSha256Signature: function (v, key, cs) { return fromB64(H.hmac('HMAC_SHA_256', dataToB64(v, cs), dataToB64(key, cs))); },
    computeRsaSha256Signature: function () { throw new Error('computeRsaSha256Signature is not available on this server'); },
    newBlob: function (d, t, n) { return new Blob(d, t, n); },
    jsonParse: function (s) { return JSON.parse(s); }, jsonStringify: function (o) { return JSON.stringify(o); },
    zip: function () { throw new Error('Utilities.zip is not available on this server'); }, unzip: function () { throw new Error('Utilities.unzip is not available on this server'); },
    gzip: function (b) { return new Blob(fromB64(H.gzip(toB64(b.getBytes()))), 'application/x-gzip'); },
    ungzip: function (b) { return new Blob(fromB64(H.gunzip(toB64(b.getBytes())))); }
  };

  // ------------------------------------------------------------------ Spreadsheet (stored in SQLite on the server)
  function Range(sh, r, c, nr, nc) { this._s = sh; this._r = r; this._c = c; this._nr = nr; this._nc = nc; }
  Range.prototype = {
    getValues: function () {
      var rows = JSON.parse(H.rowsGet(this._s._n, this._r, this._r + this._nr - 1)), byR = {}, out = [];
      for (var i = 0; i < rows.length; i++) byR[rows[i][0]] = rows[i][1];
      for (var r = 0; r < this._nr; r++) { var row = byR[this._r + r] || []; out.push(decRow(row.slice(this._c - 1), this._nc)); }
      return out;
    },
    getDisplayValues: function () { return this.getValues().map(function (row) { return row.map(function (v) { return v instanceof Date ? formatDate(v, TZ, 'yyyy-MM-dd HH:mm:ss') : String(v); }); }); },
    getValue: function () { return this.getCell(1, 1).getValues()[0][0]; },
    setValues: function (vals) {
      if (!Array.isArray(vals) || vals.length !== this._nr) throw new Error('The number of rows in the data does not match the number of rows in the range. The data has ' + (vals ? vals.length : 0) + ' but the range has ' + this._nr + '.');
      var e = []; for (var i = 0; i < vals.length; i++) { if (!Array.isArray(vals[i]) || vals[i].length !== this._nc) throw new Error('The number of columns in the data does not match the number of columns in the range. The data has ' + (vals[i] ? vals[i].length : 0) + ' but the range has ' + this._nc + '.'); e.push(vals[i].map(enc)); }
      H.cellsSet(this._s._n, this._r, this._c, JSON.stringify(e)); return this;
    },
    setValue: function (v) { var row = []; for (var j = 0; j < this._nc; j++) row.push(v); var all = []; for (var i = 0; i < this._nr; i++) all.push(row); return this.setValues(all); },
    getCell: function (r, c) { return new Range(this._s, this._r + r - 1, this._c + c - 1, 1, 1); },
    offset: function (ro, co, nr, nc) { return new Range(this._s, this._r + ro, this._c + co, nr || this._nr, nc || this._nc); },
    getRow: function () { return this._r; }, getColumn: function () { return this._c; }, getNumRows: function () { return this._nr; }, getNumColumns: function () { return this._nc; },
    getLastRow: function () { return this._r + this._nr - 1; }, getLastColumn: function () { return this._c + this._nc - 1; },
    getSheet: function () { return this._s; },
    getA1Notation: function () { function col(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; } return col(this._c) + this._r + (this._nr > 1 || this._nc > 1 ? ':' + col(this._c + this._nc - 1) + (this._r + this._nr - 1) : ''); },
    setNumberFormat: function (f) { if (f === '@') H.textFmt(this._s._n, this._r, this._c, this._nr, this._nc, 1); else H.textFmt(this._s._n, this._r, this._c, this._nr, this._nc, 0); return this; },
    setNumberFormats: function () { return this; },
    clear: function () { H.cellsClear(this._s._n, this._r, this._c, this._nr, this._nc); return this; },
    clearContent: function () { return this.clear(); }, clearFormat: function () { return this; },
    sort: function (spec) {
      var vals = this.getValues(), cols = Array.isArray(spec) ? spec : [spec], self = this;
      cols = cols.map(function (s) { return typeof s === 'number' ? { column: s, ascending: true } : { column: s.column, ascending: s.ascending !== false }; });
      vals.sort(function (a, b) { for (var i = 0; i < cols.length; i++) { var k = cols[i].column - self._c, x = a[k], y = b[k]; if (x instanceof Date) x = x.getTime(); if (y instanceof Date) y = y.getTime(); if (x < y) return cols[i].ascending ? -1 : 1; if (x > y) return cols[i].ascending ? 1 : -1; } return 0; });
      return this.setValues(vals);
    }
  };
  // any formatting call the app makes (fonts, colours, borders...) is accepted and does nothing; anything else unknown fails loudly
  ['setFontWeight', 'setFontColor', 'setBackground', 'setBackgrounds', 'setHorizontalAlignment', 'setVerticalAlignment', 'setWrap', 'setBorder', 'setFontSize', 'setFontStyle', 'setNote', 'setFontFamily', 'activate', 'setDataValidation', 'setFormula', 'setFormulas'].forEach(function (m) {
    Range.prototype[m] = function () { return this; };
  });

  function Sheet(name) { this._n = name; }
  Sheet.prototype = {
    getName: function () { return this._n; }, getSheetName: function () { return this._n; },
    getLastRow: function () { return H.lastRow(this._n); }, getLastColumn: function () { return H.lastCol(this._n); },
    getMaxRows: function () { return Math.max(1000, H.lastRow(this._n)); }, getMaxColumns: function () { return Math.max(26, H.lastCol(this._n)); },
    getRange: function (r, c, nr, nc) {
      if (typeof r === 'string') {
        var m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(r.replace(/\$/g, '').toUpperCase()); if (!m) throw new Error('Range not found');
        var cn = function (s) { var n = 0; for (var i = 0; i < s.length; i++) n = n * 26 + s.charCodeAt(i) - 64; return n; };
        var c1 = cn(m[1]), r1 = +m[2], c2 = m[3] ? cn(m[3]) : c1, r2 = m[4] ? +m[4] : r1;
        return new Range(this, r1, c1, r2 - r1 + 1, c2 - c1 + 1);
      }
      nr = nr === undefined ? 1 : nr; nc = nc === undefined ? 1 : nc;
      if (!(r >= 1) || !(c >= 1)) throw new Error('Exception: Those rows are out of bounds.');
      if (!(nr >= 1) || !(nc >= 1)) throw new Error('Exception: The number of rows in the range must be at least 1.');
      return new Range(this, r, c, nr, nc);
    },
    getDataRange: function () { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); },
    appendRow: function (row) { H.rowAppend(this._n, JSON.stringify((row || []).map(enc))); return this; },
    deleteRows: function (r, n) { H.rowsDelete(this._n, r, n); }, deleteRow: function (r) { H.rowsDelete(this._n, r, 1); },
    insertRowsAfter: function (r, n) { H.rowsInsert(this._n, r + 1, n); return this; }, insertRowBefore: function (r) { H.rowsInsert(this._n, r, 1); return this; },
    insertRowAfter: function (r) { H.rowsInsert(this._n, r + 1, 1); return this; }, insertRows: function (r, n) { H.rowsInsert(this._n, r, n || 1); return this; },
    clear: function () { H.sheetClear(this._n); return this; }, clearContents: function () { H.sheetClear(this._n); return this; },
    setFrozenRows: function () { return this; }, setFrozenColumns: function () { return this; }, getFrozenRows: function () { return 1; },
    setName: function (n) { H.sheetRename(this._n, n); this._n = n; return this; },
    getParent: function () { return SS; }, activate: function () { return this; }, hideSheet: function () { return this; }, showSheet: function () { return this; },
    setColumnWidth: function () { return this; }, autoResizeColumns: function () { return this; }, setTabColor: function () { return this; },
    getSheetId: function () { return H.sheetId(this._n); }
  };
  var SS = {
    getSheetByName: function (n) { return H.sheetExists(String(n)) ? new Sheet(String(n)) : null; },
    insertSheet: function (n) { n = String(n); if (H.sheetExists(n)) throw new Error('A sheet with the name "' + n + '" already exists. Please enter another name.'); H.sheetCreate(n); return new Sheet(n); },
    getSheets: function () { return JSON.parse(H.sheetNames()).map(function (n) { return new Sheet(n); }); },
    deleteSheet: function (s) { H.sheetDelete(s.getName()); },
    getUrl: function () { return ENV.url; }, getId: function () { return 'campbell-solar'; }, getName: function () { return 'Solar shadow run'; },
    getSpreadsheetTimeZone: function () { return TZ; }, toast: function () { }
  };
  G.SpreadsheetApp = { getActive: function () { return SS; }, getActiveSpreadsheet: function () { return SS; }, flush: function () { }, openById: function () { return SS; } };

  // ------------------------------------------------------------------ Properties, Cache, Lock
  function Props() { }
  Props.prototype = {
    getProperty: function (k) { var v = H.propGet(String(k)); return v === null || v === undefined ? null : v; },
    setProperty: function (k, v) { H.propSet(String(k), String(v)); return this; },
    deleteProperty: function (k) { H.propDel(String(k)); return this; },
    getProperties: function () { return JSON.parse(H.propAll()); },
    getKeys: function () { return Object.keys(JSON.parse(H.propAll())); },
    setProperties: function (o, delOthers) { var s = {}; Object.keys(o || {}).forEach(function (k) { s[k] = String(o[k]); }); H.propSetMany(JSON.stringify(s), !!delOthers); return this; },
    deleteAllProperties: function () { H.propDelAll(); return this; }
  };
  var PROPS = new Props();
  G.PropertiesService = { getScriptProperties: function () { return PROPS; }, getUserProperties: function () { return PROPS; }, getDocumentProperties: function () { return PROPS; } };

  var CACHE = {
    get: function (k) { var v = H.cacheGet(String(k)); return v === undefined ? null : v; },
    getAll: function (ks) { var o = {}; (ks || []).forEach(function (k) { var v = H.cacheGet(String(k)); if (v !== null && v !== undefined) o[k] = v; }); return o; },
    put: function (k, v, ttl) { v = String(v); if (v.length > 100000) throw new Error('Argument too large: value'); H.cachePut(String(k), v, Math.min(21600, Math.max(1, ttl === undefined ? 600 : +ttl))); },
    putAll: function (o, ttl) { var self = this; Object.keys(o || {}).forEach(function (k) { self.put(k, o[k], ttl); }); },
    remove: function (k) { H.cacheDel(String(k)); }, removeAll: function (ks) { (ks || []).forEach(function (k) { H.cacheDel(String(k)); }); }
  };
  G.CacheService = { getScriptCache: function () { return CACHE; }, getUserCache: function () { return CACHE; }, getDocumentCache: function () { return CACHE; } };

  function Lock() { this._has = false; }
  Lock.prototype = {
    tryLock: function (ms) { this._has = H.lockTry(Math.max(0, +ms || 0)); return this._has; },
    waitLock: function (ms) { if (!this.tryLock(ms)) throw new Error('Lock timeout: another process was holding the lock for too long.'); },
    releaseLock: function () { if (this._has) H.lockRelease(); this._has = false; },
    hasLock: function () { return this._has; }
  };
  G.LockService = { getScriptLock: function () { return new Lock(); }, getDocumentLock: function () { return new Lock(); }, getUserLock: function () { return new Lock(); } };

  // ------------------------------------------------------------------ UrlFetchApp
  function Resp(r) { this._r = r; }
  Resp.prototype = {
    getResponseCode: function () { return this._r.code; },
    getContentText: function (cs) { return cs && !/^utf-?8$/i.test(cs) ? H.fetchText(this._r.id, cs) : this._r.text; },
    getContent: function () { return fromB64(H.fetchB64(this._r.id)); },
    getBlob: function () { return new Blob(this.getContent(), this._r.headers['Content-Type'] || null); },
    getAs: function (t) { var b = this.getBlob(); b._t = t; return b; },
    getHeaders: function () { return this._r.headers; },
    getAllHeaders: function () { return this._r.allHeaders; }
  };
  function buildReq(url, p) {
    p = p || {};
    var req = { url: String(url), method: String(p.method || 'get').toUpperCase(), headers: {}, follow: p.followRedirects !== false, insecure: p.validateHttpsCertificates === false, mute: !!p.muteHttpExceptions };
    Object.keys(p.headers || {}).forEach(function (k) { req.headers[k] = String(p.headers[k]); });
    if (p.contentType) req.headers['Content-Type'] = String(p.contentType);
    var pl = p.payload;
    if (pl !== undefined && pl !== null) {
      if (typeof pl === 'string') { req.bodyB64 = strToB64(pl); if (!req.headers['Content-Type'] && !req.headers['content-type']) req.headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
      else if (Array.isArray(pl)) req.bodyB64 = toB64(pl);
      else if (pl && typeof pl.getBytes === 'function') { req.bodyB64 = toB64(pl.getBytes()); if (!req.headers['Content-Type'] && pl.getContentType()) req.headers['Content-Type'] = pl.getContentType(); }
      else if (typeof pl === 'object') {
        req.bodyB64 = strToB64(Object.keys(pl).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(String(pl[k])); }).join('&'));
        if (!req.headers['Content-Type'] && !req.headers['content-type']) req.headers['Content-Type'] = 'application/x-www-form-urlencoded';
      }
      if (req.method === 'GET' && p.method === undefined) req.method = 'POST';
    }
    return req;
  }
  function doFetch(url, p) {
    var req = buildReq(url, p), r = JSON.parse(H.fetch(JSON.stringify(req)));
    if (r.error) throw new Error(r.error);
    if (r.code >= 400 && !req.mute) {
      var host = /^https?:\/\/[^\/?#]+/.exec(req.url); host = host ? host[0] : req.url;
      throw new Error('Request failed for ' + host + ' returned code ' + r.code + '. Truncated server response: ' + String(r.text).slice(0, 100) + '... (use muteHttpExceptions option to examine full response)');
    }
    return new Resp(r);
  }
  G.UrlFetchApp = {
    fetch: doFetch,
    fetchAll: function (reqs) { return (reqs || []).map(function (q) { return typeof q === 'string' ? doFetch(q, {}) : doFetch(q.url, q); }); },
    getRequest: function (url, p) { var r = buildReq(url, p); return { url: r.url, method: r.method.toLowerCase(), headers: r.headers }; }
  };

  // ------------------------------------------------------------------ ScriptApp (triggers run by the server's own scheduler)
  var WeekDay = { SUNDAY: 'SUNDAY', MONDAY: 'MONDAY', TUESDAY: 'TUESDAY', WEDNESDAY: 'WEDNESDAY', THURSDAY: 'THURSDAY', FRIDAY: 'FRIDAY', SATURDAY: 'SATURDAY' };
  function Trigger(t) { this._t = t; }
  Trigger.prototype = {
    getHandlerFunction: function () { return this._t.fn; }, getUniqueId: function () { return this._t.id; },
    getTriggerSource: function () { return 'CLOCK'; }, getEventType: function () { return 'CLOCK'; }, getTriggerSourceId: function () { return null; }
  };
  function TriggerBuilder(fn) { this._s = { fn: String(fn) }; }
  TriggerBuilder.prototype = {
    timeBased: function () { return this; },
    everyMinutes: function (n) { this._s.type = 'minutes'; this._s.n = +n; return this; },
    everyHours: function (n) { this._s.type = 'hours'; this._s.n = +n; return this; },
    everyDays: function (n) { this._s.type = 'days'; this._s.n = +n; return this; },
    everyWeeks: function (n) { this._s.type = 'weeks'; this._s.n = +n; return this; },
    onWeekDay: function (d) { this._s.type = 'weeks'; this._s.n = this._s.n || 1; this._s.day = String(d); return this; },
    onMonthDay: function (d) { this._s.type = 'monthday'; this._s.day = +d; return this; },
    atHour: function (h) { this._s.hour = +h; return this; },
    nearMinute: function (m) { this._s.minute = +m; return this; },
    inTimezone: function () { return this; },
    after: function (ms) { this._s.type = 'once'; this._s.at = H.now() + Math.max(0, +ms); return this; },
    at: function (d) { this._s.type = 'once'; this._s.at = d instanceof Date ? d.getTime() : +d; return this; },
    atDate: function (y, m, d) { this._s.type = 'once'; this._s.at = localToMs(y, m, d, 0, 0, 0, 0, TZ); return this; },
    create: function () { if (!this._s.type) throw new Error('Trigger needs a schedule'); return new Trigger(JSON.parse(H.trigCreate(JSON.stringify(this._s)))); }
  };
  G.ScriptApp = {
    WeekDay: WeekDay, TriggerSource: { CLOCK: 'CLOCK', SPREADSHEETS: 'SPREADSHEETS' }, EventType: { CLOCK: 'CLOCK' }, AuthMode: { FULL: 'FULL', NONE: 'NONE' },
    newTrigger: function (fn) { return new TriggerBuilder(fn); },
    getProjectTriggers: function () { return JSON.parse(H.trigList()).map(function (t) { return new Trigger(t); }); },
    getUserTriggers: function () { return G.ScriptApp.getProjectTriggers(); },
    deleteTrigger: function (t) { H.trigDelete(t && t.getUniqueId ? t.getUniqueId() : String(t)); },
    getService: function () { return { getUrl: function () { return ENV.url; }, isEnabled: function () { return true; } }; },
    getScriptId: function () { return ENV.scriptId || 'campbell-solar'; }, getOAuthToken: function () { return ''; },
    invalidateAuth: function () { }, requireScopes: function () { }, requireAllScopes: function () { }
  };

  // ------------------------------------------------------------------ Session, Mail, Logger, console
  G.Session = {
    getActiveUser: function () { return { getEmail: function () { return ''; } }; },
    getEffectiveUser: function () { return { getEmail: function () { return ENV.ownerEmail || ''; } }; },
    getScriptTimeZone: function () { return TZ; }, getTimeZone: function () { return TZ; }, getTemporaryActiveUserKey: function () { return ''; }
  };
  function blobOut(b) { return b ? { name: b.getName && b.getName(), type: b.getContentType && b.getContentType(), b64: toB64(b.getBytes()) } : null; }
  G.MailApp = {
    sendEmail: function (a, subject, body, opts) {
      var m = typeof a === 'object' ? a : { to: a, subject: subject, body: body };
      if (typeof a !== 'object' && opts) Object.keys(opts).forEach(function (k) { m[k] = opts[k]; });
      var out = { to: m.to, cc: m.cc, bcc: m.bcc, subject: m.subject, body: m.body, htmlBody: m.htmlBody, name: m.name, replyTo: m.replyTo, noReply: m.noReply };
      if (m.inlineImages) { out.inlineImages = {}; Object.keys(m.inlineImages).forEach(function (k) { out.inlineImages[k] = blobOut(m.inlineImages[k]); }); }
      if (m.attachments) out.attachments = m.attachments.map(blobOut);
      var r = JSON.parse(H.mail(JSON.stringify(out))); if (r.error) throw new Error(r.error);
    },
    getRemainingDailyQuota: function () { return 100; }
  };
  var LOGBUF = [];
  function logStr(a) { var f = a[0]; if (typeof f === 'string' && a.length > 1 && /%s/.test(f)) { var i = 1; f = f.replace(/%s/g, function () { return String(a[i++]); }); return f; } return Array.prototype.map.call(a, function (x) { return typeof x === 'string' ? x : (function () { try { return JSON.stringify(x); } catch (e) { return String(x); } })(); }).join(' '); }
  G.Logger = { log: function () { var s = logStr(arguments); LOGBUF.push(s); H.log('log', s); return G.Logger; }, getLog: function () { return LOGBUF.join('\n'); }, clear: function () { LOGBUF = []; } };
  G.console = { log: function () { H.log('log', logStr(arguments)); }, info: function () { H.log('info', logStr(arguments)); }, warn: function () { H.log('warn', logStr(arguments)); }, error: function () { H.log('error', logStr(arguments)); }, time: function () { }, timeEnd: function () { } };

  // ------------------------------------------------------------------ HtmlService, ContentService
  function HtmlOutput(html) { this._h = String(html || ''); this._title = ''; this._meta = []; }
  HtmlOutput.prototype = {
    getContent: function () { return this._h; }, setContent: function (h) { this._h = String(h); return this; }, append: function (h) { this._h += h; return this; },
    setTitle: function (t) { this._title = String(t); return this; }, getTitle: function () { return this._title; },
    addMetaTag: function (n, c) { this._meta.push([String(n), String(c)]); return this; },
    setXFrameOptionsMode: function () { return this; }, setSandboxMode: function () { return this; }, setFaviconUrl: function () { return this; },
    setWidth: function () { return this; }, setHeight: function () { return this; }, getAs: function () { return new Blob(this._h, 'text/html'); },
    __kind: 'html'
  };
  function Template(src) { this.__src = src; }
  Template.prototype.evaluate = function () {
    var self = this, code = 'var __o="";', re = /<\?(!=|=)?([\s\S]*?)\?>/g, last = 0, m;
    while ((m = re.exec(self.__src))) {
      code += '__o+=' + JSON.stringify(self.__src.slice(last, m.index)) + ';';
      if (m[1] === '!=') code += '__o+=String(' + m[2] + ');';
      else if (m[1] === '=') code += '__o+=String(' + m[2] + ').replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#39;");';
      else code += m[2] + ';';
      last = re.lastIndex;
    }
    code += '__o+=' + JSON.stringify(self.__src.slice(last)) + ';return __o;';
    var html = new Function('__t', 'with(__t){' + code + '}')(self);
    return new HtmlOutput(html);
  };
  Template.prototype.getRawContent = function () { return this.__src; };
  function fileText(n) { var t = H.file(String(n)); if (t === null || t === undefined) throw new Error('No HTML file named ' + n + ' was found.'); return t; }
  G.HtmlService = {
    XFrameOptionsMode: { ALLOWALL: 'ALLOWALL', DEFAULT: 'DEFAULT' }, SandboxMode: { IFRAME: 'IFRAME', NATIVE: 'NATIVE', EMULATED: 'EMULATED' },
    createHtmlOutput: function (h) { return new HtmlOutput(h && h.getDataAsString ? h.getDataAsString() : h); },
    createHtmlOutputFromFile: function (n) { return new HtmlOutput(fileText(n)); },
    createTemplate: function (s) { return new Template(String(s)); },
    createTemplateFromFile: function (n) { return new Template(fileText(n)); }
  };
  function TextOutput(t) { this._t = String(t === undefined ? '' : t); this._m = 'text/plain'; }
  TextOutput.prototype = {
    getContent: function () { return this._t; }, setContent: function (t) { this._t = String(t); return this; }, append: function (t) { this._t += t; return this; },
    setMimeType: function (m) { this._m = m; return this; }, getMimeType: function () { return this._m; }, downloadAsFile: function () { return this; }, getFileName: function () { return null; },
    __kind: 'text'
  };
  G.ContentService = {
    MimeType: { JSON: 'application/json', JAVASCRIPT: 'application/javascript', TEXT: 'text/plain', CSV: 'text/csv', XML: 'application/xml', ICAL: 'text/calendar', RSS: 'application/rss+xml', ATOM: 'application/atom+xml', VCARD: 'text/vcard' },
    createTextOutput: function (t) { return new TextOutput(t); }
  };

  // ------------------------------------------------------------------ phone notifications (server only; Apps Script has no ServerPush)
  G.ServerPush = {
    publicKey: function () { return H.pushPublic(); },
    send: function (sub, msg) { return JSON.parse(H.push(JSON.stringify({ sub: sub, msg: msg }))); }
  };

  // ------------------------------------------------------------------ result of a web call, for the server
  G.__serverOut = function (r) {
    if (r && r.__kind === 'text') return JSON.stringify({ kind: 'text', mime: r._m, body: r._t });
    if (r && r.__kind === 'html') return JSON.stringify({ kind: 'html', title: r._title, meta: r._meta, body: r._h });
    return JSON.stringify({ kind: 'value', body: r === undefined ? null : r });
  };
})(this);
