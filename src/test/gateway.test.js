// The gateway's queue (src/gateway/campbell-solar, 23 Dec 2026): its minute records must keep reaching the app whatever goes wrong.
// Runs the real queue part of the script in sh, with a stand-in for curl that behaves like the app (refuses a post it can't read).
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert'), { spawnSync } = require('child_process');
const file = process.env.GW_SCRIPT || path.join(__dirname, '..', 'gateway', 'campbell-solar');
const src = fs.readFileSync(file, 'utf8');
const from = src.includes('# ---- the queue.') ? src.indexOf('# ---- the queue.') : src.indexOf('send() {'), queuePart = src.slice(from, src.indexOf('if [ "$1" = "-p" ]'));
const app = `const fs = require('fs'), [dir, url, body, out] = process.argv.slice(2), who = /google/.test(url) ? 'google' : 'server';
if (fs.existsSync(dir + '/' + who + '.down')) process.exit(7);
let j; try { j = JSON.parse(fs.readFileSync(body, 'utf8')); } catch (e) { fs.writeFileSync(out, '{"ok":false,"e":"Bad request"}'); process.exit(0); }
fs.appendFileSync(dir + '/' + who + '.got', j.recs.map(r => r.t).join(' ') + '\\n'); fs.writeFileSync(out, JSON.stringify({ ok: true, got: j.recs.length }));`;
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok ' + name); };
function box() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-')); fs.writeFileSync(dir + '/app.js', app);
  const pre = `Q='${dir}/cs.queue'; QMAX=2880; SEND_MAX=60; KEY=testkey; URL=https://google.test/exec; LIVE_URL=https://server.test/; MARK='${dir}/mark'
plug_conf() { :; }; logger() { echo "$*" >> '${dir}/log'; }; uci() { echo box; }
curl() { B=''; O=''; U=''; while [ $# -gt 0 ]; do case "$1" in --data-binary) B=\${2#@}; shift ;; -o) O=$2; shift ;; -m|-H) shift ;; http*) U=$1 ;; esac; shift; done; node '${dir}/app.js' '${dir}' "$U" "$B" "$O"; }
`;
  const sh = cmd => { const r = spawnSync('sh', ['-c', pre + queuePart.replace(/\/tmp\/campbell-solar/g, dir + '/cs') + '\n' + cmd], { encoding: 'utf8' }); assert(!r.error, String(r.error)); return r.stdout + r.stderr; };
  const got = who => (fs.existsSync(`${dir}/${who}.got`) ? fs.readFileSync(`${dir}/${who}.got`, 'utf8') : '').split(/\s+/).filter(Boolean).map(Number);
  const queue = () => fs.existsSync(dir + '/cs.queue') ? fs.readFileSync(dir + '/cs.queue', 'utf8').split('\n').filter(Boolean) : [];
  const recs = (a, b) => { let s = ''; for (let t = a; t <= b; t++) s += JSON.stringify({ t: 1766500000 + t * 60, r: { 33139: 50 }, s: [] }) + '\n'; fs.appendFileSync(dir + '/cs.queue', s); };
  return { dir, sh, got, queue, recs, down: (w, on) => on ? fs.writeFileSync(`${dir}/${w}.down`, '') : fs.unlinkSync(`${dir}/${w}.down`) };
}
const T = t => 1766500000 + t * 60, uniq = a => [...new Set(a)];

ok('a normal minute goes to the server, with a copy to Google, and leaves the queue', () => {
  const b = box(); b.recs(1, 3); b.sh('send'); assert.deepEqual(b.got('server'), [T(1), T(2), T(3)]); assert.deepEqual(b.got('google'), [T(1), T(2), T(3)]); assert.equal(b.queue().length, 0); assert(!fs.existsSync(b.dir + '/cs.send'), 'the lock is given back');
});
ok('Google not answering never holds up the server', () => {
  const b = box(); b.down('google', true); for (let m = 1; m <= 65; m++) { b.recs(m, m); if (m % 13 === 0) b.sh('send'); } assert.equal(uniq(b.got('server')).length, 65); assert.equal(b.queue().length, 0);
});
ok('the server down for 90 minutes: Google keeps getting the newest, and the server gets every minute once it is back', () => {
  const b = box(); b.down('server', true); b.recs(1, 60); b.sh('send'); b.recs(61, 90); b.sh('send'); assert.equal(b.queue().length, 90); assert.equal(uniq(b.got('google')).length, 90);
  b.down('server', false); b.sh('send; send'); assert.deepEqual(uniq(b.got('server')).length, 90); assert.equal(b.queue().length, 0);
});
ok('one unreadable record is left out and the ones behind it still go', () => {
  const b = box(); fs.writeFileSync(b.dir + '/cs.queue', '{"t":' + T(1) + ',"r":{"33139":50},"p":{"192.168.1.5":{"e":"{"result":{"re"}}}\n'); b.recs(2, 6); b.sh('send');
  assert.deepEqual(b.got('server'), [T(2), T(3), T(4), T(5), T(6)]); assert.equal(b.queue().length, 0);
});
ok('an update whose records are all unreadable is not counted as working (so it is still undone after 15 minutes)', () => {
  const b = box(); fs.writeFileSync(b.dir + '/mark', '1'); fs.writeFileSync(b.dir + '/cs.queue', '{"t":' + T(1) + ',"r":{,}}\n'); b.sh('send'); assert(fs.existsSync(b.dir + '/mark')); b.recs(2, 2); b.sh('send'); assert(!fs.existsSync(b.dir + '/mark'));
});
ok('a send that was cut off stops nothing: its lock is taken over after 5 minutes, and a fresh one is respected', () => {
  const b = box(); b.recs(1, 2); fs.mkdirSync(b.dir + '/cs.send'); b.sh('send'); assert.equal(b.got('server').length, 0, 'a send still at it is left alone');
  const old = new Date(Date.now() - 6 * 60e3); fs.utimesSync(b.dir + '/cs.send', old, old); b.sh('send'); assert.equal(b.got('server').length, 2); assert(!fs.existsSync(b.dir + '/cs.send'));
});
ok('a record made while a send is still going is never lost', () => {
  const b = box(); b.recs(1, 1); b.sh(`(send) & for M in 2 3 4 5 6; do record $((1766500000 + M * 60)) '"33139":50' '' '' '' '"i":1' '' ''; done; wait; send`); assert.deepEqual(uniq(b.got('server')).sort(), [1, 2, 3, 4, 5, 6].map(T)); assert.equal(b.queue().length, 0);
});
ok('stray control characters never reach the queue', () => {
  const b = box(); b.sh(`record ${T(1)} '"33139":50' '' '' '' '"i":1' "\\"192.168.1.5\\":{\\"e\\":\\"a$(printf '\\001\\033')b\\"}" ''`); const q = b.queue(); assert.equal(q.length, 1); assert.equal(JSON.parse(q[0]).p['192.168.1.5'].e, 'ab');
});
console.log(n + ' passed, 0 failed');
