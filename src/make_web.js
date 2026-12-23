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
  window.__API__ = { url: (window.APP_CONFIG || {}).execUrl || '', live: (window.APP_CONFIG || {}).liveUrl || '', owner: o };
})();
</script>`;
h = h.replace('<script>window.__ACCESS__ = <?!= access ?>;</script>', boot);
if (/<\?!?=/.test(h)) throw new Error('make_web: template tag left in page');
// Self-update: GitHub Pages lets phones keep a page for 10 minutes. On every open the page asks version.json (with a unique address, so nothing can answer from a cache)
// and, if a newer page exists, reloads itself under a new address. Opening the new address always fetches the newest page.
const updater = `<script>
(function () {
  try {
    var id = '__PAGE_ID__', u = new URL(location.href); window.__PAGE_ID__ = id;
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.id || j.id === id || u.searchParams.get('_v') === j.id) return;
      u.searchParams.set('_v', j.id); location.replace(u.toString());
    }).catch(function () {});
  } catch (e) {}
})();
</script>`;
h = h.replace('<meta name="viewport"', updater + '\n<meta name="viewport"');

// 11 Dec 2026: the new app (App.html) is the phone site; the old page lives on at classic/ for what only it has (settings, the full tariff scan,
// solar model detail, summerhouse days off). Keys are kept in this browser's storage, shared by both (and the Home Screen app keeps its own, already set).
const write = (dir, html, manifest) => {
  fs.mkdirSync(dir, { recursive: true });
  const id = require('crypto').createHash('sha1').update(html).digest('hex').slice(0, 10);
  html = html.replace('__PAGE_ID__', id);
  fs.writeFileSync(path.join(dir, 'version.json'), JSON.stringify({ id: id }));
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  if (manifest) fs.writeFileSync(path.join(dir, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));
  console.log('page id', id, '- built', path.relative(__dirname, path.join(dir, 'index.html')), fs.statSync(path.join(dir, 'index.html')).size, 'bytes');
};
const up = x => x.replace(/href="icon-/g, 'href="../icon-').replace(/src="icon-/g, 'src="../icon-').replace('<script src="config.js"></script>', '<script src="../config.js"></script>');
// the old page, one folder down
write(path.join(out, 'classic'), up(h), { name: 'Solar (classic)', short_name: 'Solar', scope: './', display: 'standalone', background_color: '#0b0b0c', theme_color: '#0b0b0c',
  icons: [{ src: '../icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '../icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }] });
// 23 Dec 2026: no start_url in the manifests. With start_url './' a home-screen app opened without the ?o= / ?k= key from the link it was
// saved from, and its own storage starts empty (iOS keeps it apart from Safari's), so it was refused. Without start_url the saved address is the
// page's own, key included.
// the new app at the top
let a = fs.readFileSync(path.join(__dirname, 'App.html'), 'utf8');
if (!a.includes('<?!= access ?>')) throw new Error('make_web: App.html has no access tag');
const headA = head.replace('<meta name="theme-color" content="#0b0b0c">', '<meta name="theme-color" content="#EDF1F4" media="(prefers-color-scheme: light)">\n<meta name="theme-color" content="#0B1421" media="(prefers-color-scheme: dark)">').replace('content="Solar"', 'content="Home energy"') + '\n<link rel="manifest" href="manifest.webmanifest">';
a = a.replace('<base target="_top">\n', '').replace('<meta name="viewport" content="width=device-width, initial-scale=1">', headA);
a = a.replace('<script>window.__ACCESS__ = <?!= access ?>;</script>', boot);
if (/<\?!?=/.test(a)) throw new Error('make_web: template tag left in App.html');
a = a.replace('<meta name="viewport"', updater + '\n<meta name="viewport"');
write(out, a, { name: 'Home energy', short_name: 'Energy', scope: './', display: 'standalone', background_color: '#EDF1F4', theme_color: '#EDF1F4',
  icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }] });
// next/ was the test address on 11 Dec: send it to the top, keeping the key in the link
fs.mkdirSync(path.join(out, 'next'), { recursive: true });
fs.writeFileSync(path.join(out, 'next', 'index.html'), '<!DOCTYPE html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Home energy</title><script>location.replace("../" + location.search + location.hash);</script><a href="../">Open the app</a>\n');
fs.writeFileSync(path.join(out, 'next', 'version.json'), JSON.stringify({ id: 'moved' }));
if (!fs.existsSync(path.join(out, 'config.js'))) fs.writeFileSync(path.join(out, 'config.js'), "// The address of the Apps Script web app (ends in /exec). Not secret on its own: every call still needs a key.\nwindow.APP_CONFIG = { execUrl: '' };\n");
fs.writeFileSync(path.join(out, '.nojekyll'), '');
fs.copyFileSync(path.join(__dirname, 'sw.js'), path.join(out, 'sw.js'));   // phone notifications only (18 Dec 2026); it caches nothing
