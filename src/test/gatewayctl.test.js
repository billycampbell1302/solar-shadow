// The order sender on the gateway (src/gateway/campbell-solar, 27 Dec 2026). The real shell code runs against a pretend inverter with its own clock:
// locked means nothing is sent; the supervised test runs end to end; and every fault makes it let go and lock itself.
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert'), { spawnSync } = require('child_process');
const src = fs.readFileSync(path.join(__dirname, '..', 'gateway', 'campbell-solar'), 'utf8');
const cut = (a, b) => { const i = src.indexOf(a); assert(i >= 0, a); return src.slice(i, src.indexOf(b, i)); };
const code = cut('# read START COUNT', 'join() {') + cut('join() {', '# full read') + cut('# ---- Orders to the inverter', '# ---- keeping itself') + cut('quick() {', '# send one quick');
// ---- only one place writes, and only to 44100
assert.equal((src.match(/mbpoll [^\n]*"\$@"/g) || []).length, 1, 'one write in the whole script'); assert(/ctl_put\(\) \{[\s\S]{0,400}mbpoll -a1 -0 -t4 -r44100 -1 -o3 "\$LOGGER" "\$@"/.test(src));
assert.equal((src.match(/mbpoll [^\n]*-o3 "\$LOGGER" "\$1"/g) || []).length, 1, 'one setting it can change'); assert(/ctl_setmode\(\) \{[\s\S]{0,300}mbpoll -a1 -0 -t4 -r43110 -1 -o3 "\$LOGGER" "\$1"/.test(src), 'and that is the storage mode');
src.split('\n').filter(l => /mbpoll -a1/.test(l) && !/"\$@"/.test(l) && !/-r43110 -1 -o3 "\$LOGGER" "\$1"/.test(l)).forEach(l => assert(/-c"/.test(l) && /-o3 "\$LOGGER" 2>&1/.test(l), 'every other call only reads: ' + l.slice(0, 80)));
assert(/! ct_open "\$NOW" && \[ ! -f "\$CT.act" \] && selfupdate/.test(src), 'never updates itself while open');
const inverter = `const fs=require('fs'),D=process.argv[2],a=process.argv.slice(3),S=JSON.parse(fs.readFileSync(D+'/inv.json')),t=+fs.readFileSync(D+'/clock','utf8');
let r=0,c=1,ty=3,v=[],host=false;for(const x of a){if(/^-r/.test(x))r=+x.slice(2);else if(/^-c/.test(x))c=+x.slice(2);else if(/^-t/.test(x))ty=+x.slice(2);else if(x==='inv')host=true;else if(host)v.push(+x);}
const f=S.f||{},H=S.H;S.n=(S.n||0)+1;if(f.dead&&t>=f.dead)process.exit(1);
if(H[44100]&&!f.stuck&&t-S.last>=(H[44101]||5)*60){H[44100]=0;S.lapsed=t;}
const p=()=>{let x=H[44106]*65536+H[44107];return (x>2147483647?x-4294967296:x)*(f.watts?1:10);},load=f.load&&t>=f.load[0]?f.load[1]:600;let on=H[44100]===1&&!f.ignore,m=H[44105],b=-load;
if(on){if(m===1)b=0;if(m===2)b=p();if(m===3)b=-p()-load;if(m===5)b=((H[44108]>>10)&3)===2?0:-load;if(m===6)b=-load;}if(f.wrong&&on&&m>1)b=-b;
let soc=S.soc;const meter=-(load+b);
if(v.length){S.w.push([t,r].concat(v));if(!f.deaf&&!(f.modeDeaf&&r===43110)){v.forEach((x,i)=>H[r+i]=x);S.last=t;}fs.writeFileSync(D+'/inv.json',JSON.stringify(S));console.log('Written '+v.length+' references.');process.exit(0);}
const u=x=>x<0?x+4294967296:x,I={33139:soc,33147:load,33135:b<0?1:0,33149:Math.floor(u(b)/65536),33150:u(b)%65536,33263:Math.floor(u(meter)/65536),33264:u(meter)%65536,34502:f.old?0:43605,34503:3,34504:H[44100]?(m*256+2):f.taken?3:0};
if(f.zero&&t>=f.zero)for(const k in I)if(k<34000)I[k]=0;if(f.rc&&t>=f.rc)H[43135]=1;
fs.writeFileSync(D+'/inv.json',JSON.stringify(S));for(let i=0;i<c;i++){const x=(ty===3?I:H)[r+i]||0;console.log('['+(r+i)+']: \\t'+(x>32767?x+' ('+(x-65536)+')':x));}`;
function box(f, soc) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gwc-')); fs.writeFileSync(d + '/inv.js', inverter); fs.writeFileSync(d + '/clock', '1800000000'); fs.writeFileSync(d + '/inv.json', JSON.stringify({ H: { 44100: 0, 43110: (f || {}).mode === undefined ? 35 : f.mode }, soc: soc || 60, last: 0, w: [], f: f || {} }));
  const pre = `CONF='${d}'; LOGGER=inv; logger() { :; }; mbpoll() { node '${d}/inv.js' '${d}' "$@"; }; sleep() { echo $(($(cat '${d}/clock') + $1)) > '${d}/clock'; }
date() { if [ "$1" = +%s ]; then cat '${d}/clock'; else echo T; fi; }; jsonfilter() { case "$4" in *cq) sed -n 's/.*"cq":"\\([^"]*\\)".*/\\1/p' "$2" ;; *) sed -n 's/.*"ct":"\\([^"]*\\)".*/\\1/p' "$2" ;; esac; }\n`;
  const loop = `go() { E9=$(($(cat '${d}/clock') + $1)); while [ "$(cat '${d}/clock')" -lt "$E9" ]; do N9=$(($(cat '${d}/clock') / 10 * 10 + 10)); echo "$N9" > '${d}/clock'; [ -n "$ORD" ] && { printf '{"ok":true,"ct":"%s000 %s"}' "$N9" "$ORD" > '${d}/lr'; ctl_take '${d}/lr'; }; [ -n "$ASK" ] && { printf '{"ok":true,"cq":"%s"}' "$ASK" > '${d}/lr'; ctl_ask '${d}/lr'; }; ctl_do "$N9"; ctl_step "$N9" "$(quick)"; done; }\n`;
  const sh = cmd => { const r = spawnSync(process.env.GW_SH || 'sh', ['-c', pre + code.replace(/\/tmp\/campbell-solar/g, d + '/cs') + loop + cmd], { encoding: 'utf8', timeout: 200e3 }); assert(!r.error && !/not found|syntax|bad number|unexpected/i.test(r.stderr), r.stderr); return r.stdout; };
  return { d, sh, inv: () => JSON.parse(fs.readFileSync(d + '/inv.json')), log: () => fs.existsSync(d + '/cs.ct.log') ? fs.readFileSync(d + '/cs.ct.log', 'utf8') : '', locked: () => !fs.existsSync(d + '/control'), set: fn => { const s = JSON.parse(fs.readFileSync(d + '/inv.json')); fn(s); fs.writeFileSync(d + '/inv.json', JSON.stringify(s)); } };
}
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok ' + name); }, open = 'echo $(($(date +%s) + 7200)) > "$CT_LOCK"; ', test = 'date +%s > "$CT.test"; echo $(($(date +%s) + 1800)) > "$CT_LOCK"; ';
const letGo = b => { const w = b.inv().w; assert(b.inv().H[44100] === 0, 'dispatch is off'); assert(b.locked(), 'locked again'); assert.equal(w[w.length - 1][2], 0, 'the last thing sent is "let go"'); };
const kinds = b => b.inv().w.filter(x => x[2] === 1).map(x => x[7] + ':' + x[9]).filter((x, i, a) => x !== a[i - 1]);

ok('locked: orders from the server are ignored and the inverter is not even asked anything extra', () => {
  const b = box(); b.sh("ORD='charge 3000 12 100'; go 120"); assert.equal(b.inv().w.length, 0); assert.equal(b.inv().n, 24, 'only the usual two quick reads each time'); assert.equal(b.sh('ctl_state'), '');
  const c = box(); c.sh('echo $(($(date +%s) - 5)) > "$CT_LOCK"; ORD="charge 3000 12 100"; go 60'); assert.equal(c.inv().w.length, 0, 'an old lock file does not open it');
  const e = box(); e.sh('echo 9999999999 > "$CT_LOCK"; ORD="charge 3000 12 100"; go 60'); assert.equal(e.inv().w.length, 0, 'nor one far in the future');
});
ok('the supervised test, start to finish: hold, charge, lapse, sell, locked', () => {
  const b = box(); b.sh(test + 'go 1000'); const L = b.log(); assert(process.env.SHOW ? (console.log(L), true) : true); assert(/Order taken: hold[\s\S]*Order taken: charge 500 W[\s\S]*let go by itself after (18|19)\d seconds[\s\S]*Order taken: sell 500 W[\s\S]*TEST PASSED/.test(L), L); assert(!/PROBLEM/.test(L), L);
  assert.deepEqual(kinds(b), ['1:0', '2:50', '3:50']); letGo(b); b.inv().w.forEach(x => assert.equal(x[1], 44100));
});
ok('an inverter that does not let go by itself fails the test and is told to stop', () => { const b = box({ stuck: true }); b.sh(test + 'go 1000'); assert(/PROBLEM: the inverter did NOT let go/.test(b.log()), b.log()); letGo(b); });
ok('an inverter that takes the power as watts, not tens of watts, fails the test', () => { const b = box({ watts: true }); b.sh(test + 'go 1000'); assert(/PROBLEM: asked to charge at 500 W, but the battery is at 50 W/.test(b.log()), b.log()); letGo(b); });
ok('the test will not start on a nearly empty or full battery', () => { for (const s of [15, 98]) { const b = box({}, s); b.sh(test + 'go 60'); assert(/needs the battery between/.test(b.log())); assert.equal(b.inv().w.filter(x => x[2] === 1).length, 0); assert(b.locked()); } });
ok('following the server: repeats once a minute, changes at once, stops when asked and when the server goes quiet', () => {
  const b = box(); b.sh(open + "ORD='charge 3000 12 100'; go 300; ORD='sell 2500 12 100'; go 60; ORD='save 0 12 100'; go 30; ORD='cover 0 12 100'; go 30; ORD='stop 0 12 100'; go 20");
  assert.deepEqual(kinds(b), ['2:300', '3:250', '5:0', '6:0']); const c = b.inv().w.filter(x => x[7] === 2 && x[2] === 1); assert(c.length >= 4 && c.length <= 6, 'about one a minute: ' + c.length); assert.equal(b.inv().H[44100], 0); assert(!b.locked()); assert(b.inv().w.some(x => x[7] === 5 && x[10] === 2065));
  const q = box(); q.sh(open + "ORD='charge 3000 12 100'; go 60; ORD=; go 130"); assert.equal(q.inv().H[44100], 0, 'the server went quiet'); assert(/no fresh order/.test(q.log()));
});
ok('locking it, or the time running out, lets go within one reading', () => {
  const b = box(); b.sh(open + "ORD='charge 3000 12 100'; go 60; rm -f \"$CT_LOCK\"; go 10"); letGo(b); const c = box(); c.sh('echo $(($(date +%s) + 60)) > "$CT_LOCK"; ORD="hold 0 12 100"; go 100'); assert.equal(c.inv().H[44100], 0);
});
ok('its own limits hold whatever the server asks', () => {
  const b = box(); b.sh(open + "ORD='charge 9900 12 100'; go 20; ORD='sell 9900 12 100'; go 20"); assert.deepEqual(kinds(b), ['2:750', '3:600']);
  const f = box({ load: [1800000060, 6000] }); f.sh(open + "ORD='charge 7500 12 100'; go 90"); assert.deepEqual(kinds(f), ['2:750', '2:500'], 'the house jumps to 6 kW: charging comes down at once to keep room for the car'); 
  const g = box({ load: [0, 11500] }); g.sh(open + "ORD='charge 7500 12 100'; go 30"); assert.equal(g.inv().w.length, 0, 'no room: not sent');
  for (const o of ['charge 3000 5 100', 'charge 3000 50 40', 'boom 1 12 100']) { const x = box(); x.sh(open + `ORD='${o}'; go 20`); assert.equal(x.inv().w.filter(y => y[2] === 1).length, 0, o); assert(x.locked(), o); }
  const z = box({}, 12); z.sh(open + "ORD='sell 3000 12 100'; go 30"); assert.equal(z.inv().w.length, 0, 'never sells at its floor');
});
ok('a malformed, old or strange message is dropped', () => {
  const b = box(); b.sh(open + `for M in '1799999000000 charge 3000 12 100' '1800000000000 charge 3000 12' '1800000000000 charge -3000 12 100' '1800000000000 charge 3000;ls 12 100' '1800000000000 charge 300000 12 100' 'x charge 3000 12 100' '1800900000000 charge 3000 12 100'; do printf '{"ct":"%s"}' "$M" > '${b.d}/lr'; ctl_take '${b.d}/lr'; [ -f "$CT.ord" ] && echo "took $M"; done`);
  assert(!fs.existsSync(b.d + '/cs.ct.ord')); const s = b.sh(`printf '{"ct":"1800000000000 charge 3000 12 100"}' > '${b.d}/lr'; ctl_take '${b.d}/lr'; cat "$CT.ord"`); assert.equal(s, '1800000000 1800000000000 charge 3000 12 100');
});
const fault = (name, f, re, order) => ok(name, () => { const b = box(f); b.sh(open + `ORD='${order || 'charge 3000 12 100'}'; go 240`); assert(re.test(b.log()), b.log()); letGo(b); });
fault('the battery going the wrong way', { wrong: true }, /PROBLEM: told to charge, but the battery is at -3000 W/);
fault('an order the inverter takes but does not follow', { ignore: true }, /PROBLEM: told to hold/, 'hold 0 12 100');
fault('buying when told to sell', { wrong: true }, /PROBLEM: told to sell, but buying/, 'sell 3000 12 100');
fault('an order that does not read back', { deaf: true }, /PROBLEM: the inverter did not take the order/);
fault('the logger answering all zeros after a reconnect', { zero: 1800000100 }, /PROBLEM: three readings in a row/);
fault('Solis AI or Axle starting to steer', { rc: 1800000100 }, /PROBLEM: something else is steering/);
ok('someone else already in control, or an inverter without this feature: nothing is sent', () => { for (const f of [{ rc: 1 }, { taken: true }, { old: true }]) { const b = box(f); b.sh(open + "ORD='charge 3000 12 100'; go 30"); assert.equal(b.inv().w.filter(x => x[2] === 1).length, 0, JSON.stringify(f)); assert(b.locked()); } });
ok('the inverter goes silent: it gives up, locks, and says the order will lapse', () => { const b = box({ dead: 1800000100 }); b.sh(open + "ORD='charge 3000 12 100'; go 200"); assert(/PROBLEM: three readings/.test(b.log()) && /drops the order by itself within 3 minutes/.test(b.log()), b.log()); assert(b.locked()); });
ok('a restart in the middle: the next reading picks the order up or lets go', () => { const b = box(); b.sh(open + "ORD='charge 3000 12 100'; go 60"); b.sh('go 130'); assert.equal(b.inv().H[44100], 0); assert(!fs.existsSync(b.d + '/cs.ct.act')); });
ok('what the app is told', () => { const b = box(); b.sh(open + "ORD='charge 3000 12 100'; go 20"); const s = b.sh('ctl_state'); assert(/^open charge 3000 Order taken: charge 3000 W/.test(s), s); assert(!/["\\]/.test(s)); });
// ---- 31 Dec 2026 (Billy: "it should be done all by the app so we can test it works"): four fixed requests from the app, and nothing else
const A = w => `ASK="$(date +%s)000 ${w}"; `;
ok('the test, started from the app, runs once to the end and locks itself, however often the request is repeated', () => {
  const b = box(); b.sh(A('test') + 'go 1000'); const L = b.log(); assert(/Test started from the app[\s\S]*let go by itself[\s\S]*TEST PASSED/.test(L), L); assert.equal((L.match(/Test started/g) || []).length, 1); assert.deepEqual(kinds(b), ['1:0', '2:50', '3:50']); letGo(b);
});
ok('stop from the app lets go within one reading and locks', () => { const b = box(); b.sh(A('test') + 'go 200; ' + A('off') + 'go 20'); assert(/Stopped from the app/.test(b.log()), b.log()); letGo(b); b.sh('ASK=; go 60'); assert.equal(b.inv().H[44100], 0); });
ok('the test is refused while Solis AI steers, and on a nearly empty battery', () => { const b = box({ rc: 1 }); b.sh(A('test') + 'go 60'); assert(/something else is steering/.test(b.log())); assert.equal(b.inv().w.filter(x => x[2] === 1 && x[1] === 44100).length, 0); assert(b.locked()); const c = box({}, 14); c.sh(A('test') + 'go 60'); assert(/needs the battery between/.test(c.log())); assert(c.locked()); });
ok('self-use: timed slots and feed-in first off, grid charging and reserve left alone, read back, and put back after', () => {
  for (const [from, to] of [[35, 33], [33, 33], [98, 33], [19, 17], [2, 1]]) { const b = box({ mode: from }); b.sh(A('selfuse') + 'go 40'); assert.equal(b.inv().H[43110], to, from + ' to ' + to); const w = b.inv().w; assert.equal(w.length, from === to ? 0 : 1, 'written once'); if (w.length) assert.deepEqual(w[0].slice(1), [43110, to]); assert(from === to ? /Already set/.test(b.log()) : /Set to self-use/.test(b.log()), b.log());
    if (from !== to) { b.sh(A('back') + 'go 20'); assert.equal(b.inv().H[43110], from, 'put back'); assert(/Mode put back/.test(b.log())); b.sh('sleep 5; ' + A('back') + 'go 20'); assert(/nothing to go back to/.test(b.log())); } }
});
ok('the mode is not touched while Solis AI steers or a test is on, and a mode that does not take is reported', () => { const b = box({ rc: 1 }); b.sh(A('selfuse') + 'go 20'); assert(/Mode not changed: something else is steering/.test(b.log())); assert.equal(b.inv().H[43110], 35); const c = box(); c.sh(A('test') + 'go 60; ' + A('selfuse') + 'go 20'); assert(/Mode not changed: a test/.test(c.log())); const d = box({ modeDeaf: true }); d.sh(A('selfuse') + 'go 20'); assert(/PROBLEM: the inverter did not take the mode/.test(d.log()), d.log()); });
ok('old, strange or unknown requests do nothing', () => { for (const m of ['1799999000000 test', '1800000900000 test', '1800000000000 on', '1800000000000 charge', '1800000000000 test 500', '1800000000000 test;ls', 'x test', '180000000000 selfuse']) { const b = box(); b.sh(`ASK='${m}'; go 40`); assert.equal(b.inv().w.length, 0, m); assert(b.locked(), m); assert.equal(b.log(), '', m); } });
ok('a request can never open it for Helm\'s own orders', () => { const b = box(); b.sh(A('selfuse') + "ORD='charge 3000 12 100'; go 60"); assert.equal(b.inv().w.filter(x => x[1] === 44100).length, 0); });
console.log(n + ' order sender checks passed');
