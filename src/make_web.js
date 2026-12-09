// Builds web/ : the static phone site for GitHub Pages (index.html, manifest, icons, config.js). Run after make_bundle.js.
const fs = require('fs'), path = require('path');
const out = path.join(__dirname, 'web'); fs.mkdirSync(out, { recursive: true });
let h = fs.readFileSync(path.join(__dirname, 'Index.html'), 'utf8');
const need = (s, what) => { if (!h.includes(s)) throw new Error('make_web: cannot find ' + what); };
need('<base target="_top">', 'base tag'); need('<?!= access ?>', 'access tag');
const head = `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Solar">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="theme-color" content="#0b0b0c">
<meta name="robots" content="noindex,nofollow">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="icon" href="icon-192.png">`;
h = h.replace('<base target="_top">\n', '').replace('<meta name="viewport" content="width=device-width, initial-scale=1">', head);
const boot = `<script src="config.js"></script>
<script>
(function () {
  // Where the data comes from and who is looking. Keys live in the link (?k= for view, #o= for owner) and are kept in this browser.
  window.__STATIC__ = true;
  function st(k, v) { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch (e) {} return ''; }
  var q = new URLSearchParams(location.search), hs = new URLSearchParams(location.hash.replace(/^#/, ''));
  var k = q.get('k') || '', o = q.get('o') || hs.get('o') || ''; // ?o= survives Add to Home Screen; #o= is still accepted
  if (k) st('vk', k); else k = st('vk');
  if (o) st('ok', o); else o = st('ok');
  window.__ACCESS__ = { owner: !!o, key: o ? '' : k };
  window.__API__ = { url: (window.APP_CONFIG || {}).execUrl || '', owner: o };
})();
</script>`;
h = h.replace('<script>window.__ACCESS__ = <?!= access ?>;</script>', boot);
if (/<\?!?=/.test(h)) throw new Error('make_web: template tag left in page');
// Self-update: GitHub Pages lets phones keep a page for 10 minutes. On every open the page asks version.json (with a unique address, so nothing can answer from a cache)
// and, if a newer page exists, reloads itself under a new address. Opening the new address always fetches the newest page.
const updater = `<script>
(function () {
  try {
    var id = '__PAGE_ID__', u = new URL(location.href);
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.id || j.id === id || u.searchParams.get('_v') === j.id) return;
      u.searchParams.set('_v', j.id); location.replace(u.toString());
    }).catch(function () {});
  } catch (e) {}
})();
</script>`;
h = h.replace('<meta name="viewport"', updater + '\n<meta name="viewport"');
const pageId = require('crypto').createHash('sha1').update(h).digest('hex').slice(0, 10);
h = h.replace('__PAGE_ID__', pageId);
fs.writeFileSync(path.join(out, 'version.json'), JSON.stringify({ id: pageId }));
fs.writeFileSync(path.join(out, 'index.html'), h);
fs.writeFileSync(path.join(out, 'manifest.webmanifest'), JSON.stringify({ name: 'Solar shadow run', short_name: 'Solar', start_url: './', scope: './', display: 'standalone', background_color: '#0b0b0c', theme_color: '#0b0b0c',
  icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }] }, null, 2));
if (!fs.existsSync(path.join(out, 'config.js'))) fs.writeFileSync(path.join(out, 'config.js'), "// The address of the Apps Script web app (ends in /exec). Not secret on its own: every call still needs a key.\nwindow.APP_CONFIG = { execUrl: '' };\n");
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log('page id', pageId, '- built web/index.html', fs.statSync(path.join(out, 'index.html')).size, 'bytes');
