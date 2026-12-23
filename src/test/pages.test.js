// 23 Dec 2026: every script in the app's pages must at least parse. On 21 Dec an unescaped quote in one line of text stopped the whole
// page's script (the app showed nothing), and no other test reads the pages' own code.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
const pages = ['App.html', 'Index.html', 'web/index.html', 'web/classic/index.html', 'web/next/index.html'].map(p => path.join(root, p)).filter(p => fs.existsSync(p));
let n = 0;
for (const p of pages) {
  const html = fs.readFileSync(p, 'utf8').replace(/<\?!?=?[\s\S]*?\?>/g, '0');   // Apps Script template tags stand in as a value
  const re = /<script(?![^>]*\bsrc=)(?![^>]*type="(?!text\/javascript|module)[^"]*")[^>]*>([\s\S]*?)<\/script>/gi;
  let m, i = 0;
  while ((m = re.exec(html))) { i++; try { new vm.Script(m[1], { filename: path.relative(root, p) + ' script ' + i }); n++; } catch (e) { assert.fail(path.relative(root, p) + ' script ' + i + ' does not parse: ' + e.message); } }
  assert.ok(i > 0, path.relative(root, p) + ' has no scripts');
}
console.log('page scripts parse: ' + n + ' scripts in ' + pages.length + ' pages');
