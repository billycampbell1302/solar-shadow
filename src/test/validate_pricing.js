const fs=require('fs'),path=require('path');
const src=['Planner.gs','Score.gs','Tune.gs'].map(f=>fs.readFileSync(f,'utf8')).join('\n');const m={exports:{}};new Function('module',src)(m);const S=m.exports,SLOT=S.SCORE_SLOT_MS;
const d=JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', '..') + '/live/in.json'));
const base=d.actual, n=base.length, D0=Date.UTC(2026,10,26,0,0), CAP=14.4;
// the REAL machine: losses and a hidden standby that the house-load counter does not show
function real(target, etaR, sbKw, soc0pct=12){
  let soc=soc0pct/100*CAP, rows=[], cash=0, imp=0; const reserve=0.11*CAP;
  base.forEach((s,k)=>{
    const house=s.load+sbKw, net=house-s.pv; let c=0,dd=0,acIn=0;
    if(s.imp<10 && soc<target*CAP){ c=Math.min(5*0.5,(target*CAP-soc)); acIn=c/etaR/0.5; }          // battery-side kWh charged, AC kW drawn
    else if(net>0){ dd=Math.min(net*0.5/etaR, Math.max(0,soc-reserve), 5*0.5/etaR); }                // battery-side kWh drawn out; house gets dd*etaR
    else { c=Math.min(-net*0.5,5*0.5,(CAP-soc)); /* solar surplus charges battery (AC side already counted) */ }
    const g = net + acIn - dd*etaR/0.5;                                                              // grid kW
    // solar-surplus charging: surplus used directly, so grid = max(0, ...)
    const gk=Math.max(0,g); soc+=c-dd; imp+=gk*0.5; cash+=gk*0.5*s.imp;
    rows.push({t:D0+k*SLOT,pv:s.pv,load:s.load,imp:s.imp,exp:s.exp,importKwh:gk*0.5,exportKwh:0,chargeKwh:c,dischargeKwh:dd,ok:true,soc:soc/CAP*100});
  });
  return {rows,cash,imp,soc:soc};
}
const over=Object.assign({},S.PLANNER_DEFAULTS,{exportEnabled:false,robust:{},levels:60});
function score(realRun){
  const socPct=[12].concat(realRun.rows.map(r=>r.soc));
  const act={slots:realRun.rows,socPct,coverage:1,startMs:D0,endMs:D0+n*SLOT};
  const fc={at:k=>realRun.rows.slice(k).map(x=>({t:x.t,load:x.load,pv:x.pv,imp:x.imp,exp:x.exp}))};   // forecast = truth: isolates the pricing from forecast error
  return S.scoreWindow_(act,fc.at,over);
}
for (const [etaR,sb] of [[0.95,0],[0.90,0],[0.92,0.15],[0.88,0.25]]) {
  console.log('\n=== real system: efficiency',etaR,'standby',sb,'kW ===');
  const truth100=real(1.0,etaR,sb);
  for (const tgt of [0.9,0.7,1.0]) {
    const sol=real(tgt,etaR,sb), r=score(sol);
    // what the PLAIN policy (fill to 100%) would really have cost in this machine = truth100
    const err=r.gridP.plain-truth100.cash;
    console.log(`Solis fills to ${tgt*100}%: real £${(sol.cash/100).toFixed(2)} (${sol.imp.toFixed(1)} kWh, ends ${sol.soc.toFixed(1)} kWh) | app says plain £${(r.gridP.plain/100).toFixed(2)} vs TRUE plain £${(truth100.cash/100).toFixed(2)} (error ${err.toFixed(1)}p) | app ours £${(r.gridP.ours/100).toFixed(2)}`);
  }
}

console.log('\n=== look inside "ours" (real system eff .92, standby .15, Solis fills to 90%) ===');
{
  const sol=real(0.9,0.92,0.15), r=score(sol), p=S.plannerParams_(over);
  console.log('ours: end battery %', r.paths.ours[r.paths.ours.length-1].toFixed(1), '| plain end %', r.paths.plain[r.paths.plain.length-1].toFixed(1), '| solis end %', r.paths.actual[r.paths.actual.length-1].toFixed(1));
  console.log('modelKwh', JSON.stringify(r.workings.modelKwh), 'real', r.workings.realKwh.toFixed(1), 'modelP', JSON.stringify(r.workings.modelP));
  console.log('ours actions', r.oursActions.join(' '));
  console.log('ours path %', r.paths.ours.map(v=>Math.round(v)).join(' '));
  console.log('solis path %', r.paths.actual.map(v=>Math.round(v)).join(' '));
}
