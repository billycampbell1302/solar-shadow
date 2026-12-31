/* The page only shows what the server sends. It never works a figure out: names, units and rounding come from figures.js. */
(function () {
  'use strict';
  var key = '', S = { s: 'home' }, F = {}, $ = function (id) { return document.getElementById(id); };
  try { var h = /[#&?](?:k|o)=([^&]+)/.exec(location.hash + location.search); if (h) { localStorage.setItem('key', decodeURIComponent(h[1])); history.replaceState(null, '', location.pathname); } key = localStorage.getItem('key') || (h ? decodeURIComponent(h[1]) : ''); } catch (e) { /* private window */ }
  function el(t, a) { var e = document.createElement(t); Object.keys(a || {}).forEach(function (k) { if (k === 'onclick') e.onclick = a[k]; else if (a[k] !== null) e.setAttribute(k, a[k]); }); [].slice.call(arguments, 2).forEach(function (c) { if (c !== null && c !== undefined) e.appendChild(typeof c === 'object' ? c : document.createTextNode(c)); }); return e; }
  function get(p) { return fetch('api/' + p, { headers: { 'x-key': key } }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(r.status === 403 ? 'Open this from the link in today\'s app: Settings, then Preview the new app.' : j.e); return j; }); }); }
  function money(p) { var n = Math.abs(p); return (p < 0 ? '−' : '') + '£' + (n / 100).toFixed(2); }
  function show(id, v) { var f = F[id]; if (v === null || v === undefined) return '–'; return f.unit === 'p' ? money(v) : v.toFixed(f.dp) + ' ' + f.unit; }
  function clock(t) { return new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }); }
  function date(d) { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); }
  function month(m) { return new Date(m + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }
  function dot(c) { return el('i', { style: 'background:var(--' + c + ')' }); }
  function fig(id, o) { var f = F[id], t = show(id, o[id]), cut = t.indexOf(' '); return el('div', { class: 'fig', title: f.means }, el('div', { class: 'l' }, dot(f.colour), f.label), el('div', { class: 'v' }, cut < 0 ? t : t.slice(0, cut), cut < 0 ? null : el('small', {}, t.slice(cut + 1)))); }
  function figs(ids, o) { return el.apply(null, ['div', { class: 'figs' }].concat(ids.map(function (id) { return fig(id, o); }))); }
  function rows(ids, o) { return el.apply(null, ['div', { class: 'panel' }].concat(ids.map(function (id) { return el('div', { class: 'row' }, el('div', {}, el('div', { class: 'dotted' }, dot(F[id].colour), el('span', { style: 'color:var(--ink)' }, F[id].label)), el('div', { class: 'small' }, F[id].means)), el('b', { class: 'r' }, show(id, o[id]))); }))); }
  function lead(L) {
    if (!L) return 'No live reading at the moment.'; var on = [], and = [];
    if (L.solar > 0.05) on.push('solar'); if (L.battery < -0.05) on.push('the battery'); if (L.grid > 0.05) on.push('the grid'); if (L.battery > 0.05) and.push('the battery is charging'); if (L.grid < -0.05) and.push('some is being sold');
    return 'The house is using ' + L.house.toFixed(1) + ' kW' + (on.length ? ', from ' + on.join(' and ') : '') + (and.length ? '. Also, ' + and.join(' and ') : '') + '. The battery is at ' + Math.round(L.soc) + '%.';
  }
  function chart(hs) {
    var W = 560, H = 130, n = 48, top = 1; hs.forEach(function (x) { top = Math.max(top, x.pv * 2, x.load * 2); });
    var line = function (k, c) { return '<polyline fill="none" stroke="var(--' + c + ')" stroke-width="2.5" stroke-linejoin="round" points="' + hs.map(function (x, i) { return ((i + 0.5) / n * W).toFixed(1) + ',' + (H - 6 - x[k] * 2 / top * (H - 14)).toFixed(1); }).join(' ') + '"/>'; };
    var d = el('div', { class: 'panel', role: 'img', 'aria-label': 'Solar made and house used through the day, in kW' }); d.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + (H + 18) + '">' + line('load', 'house') + line('pv', 'sun') + [0, 6, 12, 18].map(function (h) { return '<text x="' + h / 24 * W + '" y="' + (H + 14) + '" fill="var(--ink2)" font-size="13">' + (h < 10 ? '0' : '') + h + ':00</text>'; }).join('') + '</svg>'; return d;
  }
  var SCREENS = {
    home: ['Home energy', function () { return get('home').then(function (r) { F = r.figures; var o = [el('p', { class: 'lead' }, lead(r.live))];
      if (r.today) o.push(el('h2', {}, 'Today so far'), figs(['solar', 'house', 'costP', 'soldP'], r.today)); if (r.yesterday) o.push(el('h2', {}, date(r.yesterday.date)), figs(['solar', 'house', 'costP', 'savedP'], r.yesterday)); o.push(el('h2', {}, 'Last 7 finished days'), figs(['costP', 'savedP'], r.week));
      o.push(el('h2', {}, 'Billy\'s car'), r.carOwed.days.length ? el.apply(null, ['div', { class: 'panel' }].concat(r.carOwed.days.map(function (d) { return el('div', { class: 'row' }, date(d.date), el('b', { class: 'r' }, money(d.p))); }))) : el('div', { class: 'panel' }, 'All paid up.')); $('stamp').textContent = r.live ? clock(r.live.t) : ''; return o; }); }],
    days: ['Days', function () { return get('days').then(function (r) { F = r.figures; return [el.apply(null, ['div', { class: 'panel' }].concat(r.days.map(function (d) { return el('button', { class: 'row', onclick: function () { S.date = d.date; go('day'); } }, el('div', {}, el('b', {}, date(d.date)), el('div', { class: 'small' }, 'Solar ' + show('solar', d.solar) + ', house ' + show('house', d.house))), el('div', { class: 'r' }, el('b', {}, show('costP', d.costP)), el('div', { class: 'small' }, d.full ? 'saved ' + show('savedP', d.savedP) : 'so far'))); })))]; }); }],
    day: ['', function () { return get('home').then(function (r) { F = r.figures; return get('day?date=' + S.date); }).then(function (d) { $('title').textContent = date(d.date); return [chart(d.halves), rows(['solar', 'house', 'battIn', 'battOut', 'bought', 'boughtCheap', 'sold', 'soldP', 'costP', 'noSolarP', 'savedP'].concat(d.carKwh > 0 ? ['carKwh', 'carP'] : []), d), el('p', { class: 'small' }, d.src === 'meter' ? 'Bought and sold are from the smart meter.' : 'The smart meter isn\'t in yet, so bought and sold are from the inverter.')]; }); }],
    months: ['Months', function () { return get('home').then(function (r) { F = r.figures; return r.months.reduce(function (o, m) { return o.concat([el('h2', {}, month(m.ym)), figs(['costP', 'savedP', 'solar', 'soldP'], m), el('p', { class: 'small' }, m.days + ' days')]); }, []); }); }],
    check: ['Does it match?', function () { return get('check').then(function (r) { F = r.figures; var c = r.check, o = [el('p', { class: 'lead' }, !c || c.waiting ? 'Waiting for today\'s app to have its daily figures ready.' : c.differ.length ? c.differ.length + ' of ' + c.compared + ' figures differ from today\'s app.' : 'Every figure matches today\'s app: ' + c.compared + ' checked over ' + c.days + ' days.')];
      if (c && c.copied) o.push(el('p', { class: 'small' }, c.copied.rows.toLocaleString('en-GB') + ' rows of history copied from ' + c.copied.tables + ' tables' + (c.copied.short.length ? '. Still catching up: ' + c.copied.short.join(', ') : ', nothing missing') + '. Last copied ' + clock(r.synced) + '.'));
      if (c && c.differ.length) o.push(el.apply(null, ['div', { class: 'panel' }].concat(c.differ.map(function (x) { return el('div', { class: 'row' }, el('div', {}, el('b', {}, F[x.figure].label), el('div', { class: 'small' }, date(x.date))), el('div', { class: 'r' }, show(x.figure, x.here), el('div', { class: 'small' }, 'today\'s app ' + show(x.figure, x.there)))); })))); return o; }); }]
  };
  function go(s) { S.s = s; window.scrollTo(0, 0); draw(); }
  function draw() { var s = S.s; $('title').textContent = SCREENS[s][0]; $('stamp').textContent = ''; [].forEach.call($('tabs').children, function (b) { if (b.dataset.s === (s === 'day' ? 'days' : s)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    SCREENS[s][1]().then(function (o) { if (S.s !== s) return; var e = $('screen'); e.textContent = ''; o.forEach(function (x) { e.appendChild(x); }); }, function (m) { if (S.s === s) $('screen').replaceChildren(el('p', { class: 'lead' }, m.message)); }); }
  $('tabs').onclick = function (e) { if (e.target.dataset.s) go(e.target.dataset.s); };
  setInterval(function () { if (S.s === 'home' && !document.hidden) draw(); }, 30000); document.addEventListener('visibilitychange', function () { if (!document.hidden) draw(); });
  draw();
})();
