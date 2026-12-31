// The inverter's schedule on the gateway (src/gateway/campbell-solar, 31 Dec 2026). The real shell code runs against a pretend inverter with its own clock and
// time slots: nothing is written until Billy asks, a sell slot can never be set, only what differs is written, and every fault empties the slots or says so.
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert'), { spawnSync } = require('child_process');
const src = fs.readFileSync(path.join(__dirname, '..', 'gateway', 'campbell-solar'), 'utf8');
const cut = (a, b) => { const i = src.indexOf(a); assert(i >= 0, a); return src.slice(i, src.indexOf(b, i)); };
const code = cut('# read START COUNT', 'join() {') + cut('join() {', '# full read') + cut('# how far the inverter', '# Dad\'s broadband') + cut("# ---- The inverter's schedule", '# ---- keeping itself') + cut('quick() {', '# send one quick');
// ---- one place writes, and every other call only reads
const calls = src.split('\n').filter(l => /mbpoll -a1/.test(l)), writes = calls.filter(l => !/-c"/.test(l));
assert.equal(writes.length, 1, 'one write in the whole script'); assert(/ctl_w\(\) \{[\s\S]{0,2400}mbpoll -a1 -0 -t4 -r"\$R7" -1 -o3 "\$LOGGER" "\$@"/.test(src));
assert(!/44100|441\d\d/.test(src), 'the repeated orders are gone'); assert(/\[ ! -f "\$CT.st" \] && selfupdate/.test(src), 'never updates itself during the test');
const inverter = `const fs=require('fs'),D=process.argv[2],a=process.argv.slice(3),S=JSON.parse(fs.readFileSync(D+'/inv.json')),t=+fs.readFileSync(D+'/clock','utf8');
let r=0,c=1,ty=3,v=[],host=false;for(const x of a){if(/^-r/.test(x))r=+x.slice(2);else if(/^-c/.test(x))c=+x.slice(2);else if(/^-t/.test(x))ty=+x.slice(2);else if(x==='inv')host=true;else if(host)v.push(+x);}
const f=S.f||{},H=S.H;S.n=(S.n||0)+1;if(f.dead&&t>=f.dead)process.exit(1);
const slot=(b)=>[H[b+3]*60+H[b+4],H[b+5]*60+H[b+6]].map(x=>x||0),mins=b=>{const [s,e]=slot(b),o=[];for(let m=s;m!==e;m=(m+1)%1440)o.push(m);return o;};
if(S.back&&t>=S.back.at){Object.assign(H,S.back.H);S.back=null;}
const ck=t+(f.clock||0),im=Math.floor(ck%86400/60),load=600;let soc=S.soc,b=-load;
for(let i=0;i<6;i++){const B=43708+7*i;if((H[43707]>>i&1)&&!f.ignore&&mins(B).includes(im))b=soc<H[B]?H[B+1]*0.1*52.8*(f.fast?6:1):0;}
if(v.length){S.w.push([t,r].concat(v));if(!f.deaf){const old=Object.assign({},H);v.forEach((x,i)=>H[r+i]=x);
 if(r>=43708){const all=[];let bad=false;for(let i=0;i<12;i++){const B=i<6?43708+7*i:43750+7*(i-6);mins(B).forEach(m=>{if(all[m])bad=true;all[m]=1;});}if(bad||f.reverts){const keep={};for(let k=43708;k<43792;k++)keep[k]=old[k]||0;S.back={at:t+30,H:keep};}}}
 fs.writeFileSync(D+'/inv.json',JSON.stringify(S));console.log('Written '+v.length+' references.');process.exit(0);}
const u=x=>Math.round(x<0?x+4294967296:x),I={33022:26,33023:12,33024:31,33025:Math.floor(im/60),33026:im%60,33027:ck%60,33139:soc,33135:b<0?1:0,33149:Math.floor(u(b)/65536),33150:u(b)%65536,33289:f.old?0:43605,34504:f.taken?3:0};
if(f.rc&&t>=f.rc)H[43135]=1;fs.writeFileSync(D+'/inv.json',JSON.stringify(S));for(let i=0;i<c;i++){const x=(ty===3?I:H)[r+i]||0;console.log('['+(r+i)+']: \\t'+(x>32767?x+' ('+(x-65536)+')':x));}`;
const T0 = 1800000000;   // 08:00 UTC
function box(f, o) {
  o = o || {}; const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gwc-')); fs.writeFileSync(d + '/inv.js', inverter); fs.writeFileSync(d + '/clock', String(T0));
  fs.writeFileSync(d + '/inv.json', JSON.stringify({ H: Object.assign({ 43110: 33, 43707: 0 }, o.H), soc: o.soc || 60, w: [], f: f || {} }));
  const pre = `CONF='${d}'; LOGGER=inv; logger() { :; }; mbpoll() { node '${d}/inv.js' '${d}' "$@"; }; sleep() { echo $(($(cat '${d}/clock') + $1)) > '${d}/clock'; }
date() { if [ "$1" = +%s ]; then cat '${d}/clock'; else echo T; fi; }; jsonfilter() { case "$4" in *cq) sed -n 's/.*"cq":"\\([^"]*\\)".*/\\1/p' "$2" ;; *) sed -n 's/.*"sc":"\\([^"]*\\)".*/\\1/p' "$2" ;; esac; }\n`;
  const loop = `reply() { printf '{"ok":true%s%s}' "\${1:+,\\"cq\\":\\"$1\\"}" "\${2:+,\\"sc\\":\\"$2\\"}" > '${d}/lr'; ctl_take '${d}/lr'; ctl_ask '${d}/lr'; }
go() { E99=$(($(cat '${d}/clock') + $1)); while [ "$(cat '${d}/clock')" -lt "$E99" ]; do N99=$(($(cat '${d}/clock') / 10 * 10 + 10)); echo "$N99" > '${d}/clock'; QS=$(quick); ctl_do "$N99"; ctl_step "$N99" "$QS"; done; }
ask() { reply "$(cat '${d}/clock')000 $1"; go 10; }; give() { reply '' "$(cat '${d}/clock')000 $1"; go 10; }\n`;
  const sh = cmd => { const r = spawnSync(process.env.GW_SH || 'sh', ['-c', pre + code.replace(/\/tmp\/campbell-solar/g, d + '/cs') + loop + cmd], { encoding: 'utf8', timeout: 300e3 }); assert(!r.error && !/not found|syntax|bad number|unexpected|illegal|arithmetic/i.test(r.stderr), r.stderr); return r.stdout; };
  const inv = () => JSON.parse(fs.readFileSync(d + '/inv.json'));
  return { d, sh, inv, on: () => fs.existsSync(d + '/schedule'), log: () => fs.existsSync(d + '/cs.ct.log') ? fs.readFileSync(d + '/cs.ct.log', 'utf8') : '', w: () => inv().w.map(x => x.slice(1).join(' ')),
    slots: () => { const H = inv().H, z = []; for (let i = 0; i < 12; i++) { const B = i < 6 ? 43708 + 7 * i : 43750 + 7 * (i - 6); if ((H[43707] >> i & 1)) z.push([i, H[B], H[B + 1], H[B + 3], H[B + 4], H[B + 5], H[B + 6]].join(' ')); } return z; }, any: () => { const H = inv().H; return Object.keys(H).filter(k => k >= 43707 && H[k]).length; } };
}
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok ' + name); }, night = '100 590 23 2 6 1';

ok('switched off: a schedule from the server is ignored and nothing is written', () => {
  const b = box(); b.sh(`give '${night}'; go 60`); assert.deepEqual(b.w(), []); assert.equal(b.sh('ctl_state').trim(), 'off');
});
ok('switched on by Billy, a night slot goes on: %, amps, times, then the switch, and it is checked', () => {
  const b = box(); b.sh(`ask on; give '${night}'; go 90`); assert.deepEqual(b.w(), ['43708 100', '43709 590', '43711 23 2 6 1', '43707 1']); assert.deepEqual(b.slots(), ['0 100 590 23 2 6 1']);
  assert(/Schedule set: 1 charging slot$/m.test(b.log()) && !/PROBLEM/.test(b.log()), b.log()); assert(/^on Schedule set/.test(b.sh('ctl_state')));
});
ok('sent again the same: nothing is written; a lower target writes only that', () => {
  const b = box(); b.sh(`ask on; give '${night}'; go 90; give '${night}'; go 90`); assert.equal(b.w().length, 4); b.sh(`give '80 590 23 2 6 1'; go 90`); assert.deepEqual(b.w().slice(4), ['43708 80']);
});
ok('no charging wanted: the slot is switched off and emptied', () => { const b = box(); b.sh(`ask on; give '${night}'; go 90; give none; go 90`); assert.equal(b.slots().length, 0); assert.equal(b.any(), 2, 'only its old % and amps are left'); assert(/no charging from the grid/.test(b.log())); });
ok('a sell slot left by something else is switched off and emptied first', () => {
  const b = box({}, { H: { 43707: 64, 43750: 20, 43751: 1000, 43753: 23, 43754: 0, 43755: 23, 43756: 30 } }); b.sh(`ask on; give '${night}'; go 90`); assert.deepEqual(b.w().slice(0, 2), ['43707 0', '43753 0 0 0 0']); assert.deepEqual(b.slots(), ['0 100 590 23 2 6 1']); assert(!/PROBLEM/.test(b.log()), b.log());
});
ok('three slots, and moving them past each other', () => { const b = box(); b.sh(`ask on; give '90 400 1 0 3 0 100 500 13 0 15 0 95 300 22 0 23 30'; go 90; give '90 400 13 0 15 0 100 500 1 0 3 0'; go 90`); assert.deepEqual(b.slots(), ['0 90 400 13 0 15 0', '1 100 500 1 0 3 0']); assert(!/PROBLEM/.test(b.log()), b.log()); });
ok('refused: too strong, too long, overlapping, four slots, odd words, an old message, the same one twice', () => {
  const b = box(); b.sh(`ask on; for X in '100 1500 23 0 6 0' '100 500 12 0 23 0' '100 500 1 0 3 0 100 500 2 0 4 0' '5 500 1 0 3 0' '100 500 1 0 1 3' '100 500 24 0 6 0' '100 500 1 0 3' '100 9 1 0 3 0 100 9 4 0 5 0 100 9 6 0 7 0 100 9 8 0 9 0' '100 500 1 0 3 x' 'sell'; do give "$X"; done; reply '' "$(($(date +%s) - 100))000 ${night}"; go 20; reply '' "123 ${night}"; go 20`); assert.deepEqual(b.w(), []);
  b.sh(`reply '' "$(date +%s)000 ${night}"; go 20; echo "$(ct_get taken) ${night}" | sed 's/590/300/' > '${b.d}/x'; reply '' "$(cat '${b.d}/x')"; go 20`); assert.equal(b.inv().H[43709], 590, 'a message is followed once');
});
ok('the write itself refuses everything not on its list', () => {
  const b = box(); const bad = ['43110 4', '43110 0', '43110 37', '43707 8', '43707 64', '43708 5', '43708 101', '43709 1461', '43711 24 0 1 0', '43711 1 0 2', '43750 50', '43751 100', '43753 1 0 2 0', '43760 0 0 0 1', '43010 100', '43024 5', '44100 1', '43135 1', '43141 100', '43143 1 0 2 0', '43708 100 500', '43708 x', '43708'];
  const out = b.sh(bad.map(x => `ctl_w ${x} && echo 'WROTE ${x}'`).join('; ') + '; ctl_w 43753 0 0 0 0 && echo fine'); assert.equal(out.trim(), 'fine'); assert.equal(b.w().length, 1);
});
ok('not while Solis AI or Axle steers, not in another mode, not on the older slots', () => {
  for (const [f, H, say] of [[{ rc: 1 }, {}, /something else is steering/], [{ taken: 1 }, {}, /someone else has an order/], [{}, { 43110: 1 }, /grid charging allowed/], [{}, { 43110: 96 }, /plain self-use/], [{ old: 1 }, {}, /newer time slots/]]) { const b = box(f, { H }); b.sh(`ask on; go 20; : > "$SC_ON"; give '${night}'; go 20`); assert.deepEqual(b.w(), []); assert(/Not switched on:/.test(b.log()) && /Schedule not changed:/.test(b.log()) && say.test(b.log()), b.log()); }
});
ok('no more than 6 changes a day', () => { const b = box(); b.sh(`ask on; for P in 50 51 52 53 54 55 56 57; do give "$P 590 23 2 6 1"; go 70; done`); assert.equal(b.inv().H[43708], 55); assert(/already been changed 6 times/.test(b.log())); });
ok('the inverter puts its old times back: said so, both ways it can happen', () => { const b = box({ reverts: 1 }); b.sh(`ask on; give '${night}'; go 120`); assert(/PROBLEM: the inverter put its old schedule back/.test(b.log()), b.log()); const c = box({ deaf: 1 }); c.sh(`ask on; give '${night}'; go 60`); assert(/PROBLEM: schedule not set: the inverter did not take it/.test(c.log()), c.log()); });
ok('stop changing it leaves the slot there; clear empties it and switches Helm off', () => {
  const b = box(); b.sh(`ask on; give '${night}'; go 90; ask leave; give none; go 60`); assert(!b.on()); assert.equal(b.slots().length, 1); b.sh('ask clear; go 90'); assert.equal(b.slots().length, 0); assert(/Schedule cleared/.test(b.log()));
});
for (const off of [0, 76, -45, 3600]) ok('the test passes and leaves nothing behind, with the inverter clock ' + off + ' s out', () => {
  const b = box({ clock: off }); b.sh('ask stest; go 900'); const L = b.log(); assert(/SCHEDULE TEST PASSED. The slots are empty again/.test(L) && !/PROBLEM/.test(L), L); assert(/the slot has started. Battery taking in 528 W/.test(L) && /the slot has ended. Battery now -600 W/.test(L), L); assert.equal(b.slots().length, 0); assert(!b.on()); assert(/^off SCHEDULE TEST PASSED/.test(b.sh('ctl_state')));
  assert(b.inv().w.length <= 9, 'few writes: ' + b.inv().w.length);
});
ok('across midnight', () => { const b = box({ clock: 57480 }); b.sh('ask stest; go 900'); assert(/SCHEDULE TEST PASSED/.test(b.log()), b.log()); });
ok('the test fails, says why and empties the slots: ignored slot, too fast, times put back, steered, wrong battery level, inverter gone', () => {
  for (const [f, o, say] of [[{ ignore: 1 }, {}, /PROBLEM: in the slot, but the battery is at -600 W/], [{ fast: 1 }, {}, /PROBLEM: in the slot, but the battery is at 3168 W/], [{ reverts: 1 }, {}, /PROBLEM: the inverter put its old schedule back/], [{ rc: 1 }, {}, /PROBLEM: test not started: something else is steering/], [{}, { soc: 97 }, /between 20% and 95%/]]) { const b = box(f, o); b.sh('ask stest; go 900'); assert(say.test(b.log()) && !/PASSED/.test(b.log()), b.log()); assert.equal(b.slots().length, 0, b.log()); }
  const g = box({ dead: T0 + 200 }); g.sh('ask stest; go 1600'); assert(!/PASSED/.test(g.log()) && /PROBLEM/.test(g.log()), g.log()); assert(/^off PROBLEM/.test(g.sh('ctl_state')));
});
ok('stopped half way by Clear; and Helm can not be switched on or send while it runs', () => { const b = box(); b.sh(`ask stest; go 150; ask on; give '${night}'; go 30; ask clear; go 60`); assert(/Not switched on: the test is running/.test(b.log()) && /Schedule cleared/.test(b.log()) && !/PASSED/.test(b.log()), b.log()); assert.equal(b.slots().length, 0); assert(!b.on()); });
ok('self-use and back, and no other words', () => { const b = box({}, { H: { 43110: 98 } }); b.sh('ask selfuse; go 20'); assert.deepEqual(b.w(), ['43110 33']); b.sh('ask back; go 20'); assert.equal(b.inv().H[43110], 98); b.sh('ask test; ask off; ask sell; go 20'); assert.equal(b.w().length, 2); });
ok('the inverter clock against ours', () => { assert.equal(box({ clock: 76 }).sh('clock_off'), '"99001":76'); assert.equal(box({ clock: -45 }).sh('clock_off'), '"99001":-45'); assert.equal(box({ clock: 57600 }).sh('clock_off'), '"99001":-28800'); });
console.log(n + ' schedule checks passed');
