// Node check of the browser engine: node tests/test_engine.js
const fs=require('fs'),vm=require('vm');
const ctx={console,setTimeout,clearTimeout,Date,Math,Intl,fetch:()=>Promise.reject('no'),localStorage:(()=>{const m={};return{getItem:k=>k in m?m[k]:null,setItem:(k,v)=>{m[k]=String(v)},removeItem:k=>{delete m[k]}}})(),document:{},btoa:s=>Buffer.from(s,'binary').toString('base64'),atob:s=>Buffer.from(s,'base64').toString('binary')};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname+'/../src/core.js','utf8')+';this.API={D,Demo,Ind,runModel,diffHoldings,initData,alignSeries,backtest,tickerStats,WS,prices,scheduleOf,applyFee,WSX,GH,saveWS,getWS:()=>WS,attribution,trailing,periodStart,metaOf,irsValue,avdDate,splitFactorAfter,exDividendsNear,syncComposites,compositeFlatten,compositeBench};',ctx);
const {D,Ind,runModel,diffHoldings,initData}=ctx.API;
const ok=(c,m)=>{if(!c){console.log('FAIL',m);process.exitCode=1}else console.log('PASS',m)};
(async()=>{
  await initData(); ok(D.mode==='demo','demo mode without data folder');
  // Indicators on a known series
  const a=[44.34,44.09,44.15,43.61,44.33,44.83,45.10,45.42,45.84,46.08,45.89,46.03,45.61,46.28,46.28];
  const rsi=Ind.rsi(a,14); ok(Math.abs(rsi[14]-70.46)<0.1,'RSI(14) Wilder textbook value ~70.46 got '+rsi[14].toFixed(2));
  const s=Ind.sma([1,2,3,4,5],3); ok(s[2]===2&&s[4]===4,'SMA');
  const b=Ind.boll([1,2,3,4,5],5,2); ok(Math.abs(b.up[4]-(3+2*Math.sqrt(2)))<1e-9,'Bollinger population sd');
  const e=Ind.ema([1,2,3,4,5,6],3); ok(Math.abs(e[2]-2)<1e-9&&Math.abs(e[3]-3)<1e-9,'EMA seeded with SMA');
  for (const [p,label] of [[252,'1Y'],['ytd','YTD'],[1260,'5Y'],['max','Max']]){
    const m={holdings:[{t:'VOO',w:30},{t:'SCHG',w:10},{t:'BND',w:25},{t:'WINN',w:30},{t:'CASH',w:5}],benchmark:'SPY 60, AGG 40',rebalance:'Q'};
    const r=await runModel(m,p);
    const sumC=r.contrib.reduce((x,y)=>x+y.ct,0), sumA=r.contrib.reduce((x,y)=>x+y.act,0);
    ok(Math.abs(sumC-r.sp.R)<1e-9,`${label}: contributions sum to model return (${(sumC*100).toFixed(4)} vs ${(r.sp.R*100).toFixed(4)})`);
    ok(Math.abs(sumA-(r.sp.R-r.sb.R))<1e-9,`${label}: active contributions sum to excess (${(sumA*100).toFixed(4)} vs ${((r.sp.R-r.sb.R)*100).toFixed(4)})`);
    if(label==='Max') ok(r.al.limiter==='WINN','common start set by latest-inception holding: '+r.al.limiter);
  }
  // Proxy splice: WINN starts late; with QQQ as its proxy the model reaches back to the other holdings' start
  { const m={holdings:[{t:'SPY',w:50},{t:'WINN',w:50,proxy:'QQQ'}],benchmark:'SPY',rebalance:'Q'};
    const r=await runModel(m,'max'); const al2=await ctx.API.alignSeries(['SPY','WINN']);
    ok(r.al.dates[0] < al2.dates[0] && r.al.spliced.length===1, `proxy extends history: ${r.al.dates[0]} vs ${al2.dates[0]} without proxy`);
    const w=await ctx.API.alignSeries(['WINN'],{WINN:'QQQ'}); const wq=await ctx.API.alignSeries(['WINN']);
    const k=w.dates.indexOf(wq.dates[0]); ok(Math.abs(w.px.WINN[k]-wq.px.WINN[0])<1e-9, 'spliced series joins exactly at inception'); }
  // Advisory fee: contributions (incl. fee row) still tie out; 1% fee lowers a 1-year return by ~1%
  { const m={holdings:[{t:'SPY',w:60},{t:'AGG',w:40}],benchmark:'SPY',rebalance:'Q',fee:1};
    const r=await runModel(m,252), r0=await runModel({...m,fee:0},252);
    const s=r.contrib.reduce((x,y)=>x+y.ct,0); ok(Math.abs(s-r.sp.R)<1e-9 && r.contrib.some(x=>x.t==='FEE'),'fee row: contributions tie to net return');
    const sa=r.contrib.reduce((x,y)=>x+y.act,0); ok(Math.abs(sa-(r.sp.R-r.sb.R))<1e-9,'fee row: active contributions tie to net excess');
    ok(Math.abs((1+r0.sp.R)*0.99-(1+r.sp.R))<0.002,`1% fee drag over 1y (${((r0.sp.R-r.sp.R)*100).toFixed(3)} pts)`); }
  // Allocation versions: switch from 100% SPY to 100% AGG on a date
  { const al=await ctx.API.alignSeries(['SPY','AGG']); const n=al.dates.length; const sw=al.dates[n-100];
    const bt=ctx.API.backtest([{from:'0000',tg:{SPY:100}},{from:sw,tg:{AGG:100}}],al,n-300,n-1,'Q');
    const k=al.dates.indexOf(sw); const exp=(al.px.SPY[k]/al.px.SPY[n-300])*(al.px.AGG[n-1]/al.px.AGG[k]);
    ok(Math.abs(bt.val[bt.val.length-1]-exp)<1e-9 && bt.switches[0]===sw,'allocation change takes effect at the close of its date'); }
  // Model as a holding: 100% @Value Sleeve equals the Value Sleeve itself
  { const vs=ctx.API.WS.models[1]; const ser=await ctx.API.prices('@'+vs.name);
    const r1=await runModel({holdings:[{t:'@'+vs.name,w:100}],benchmark:'SPY',rebalance:'Q'},'max'), r2=await runModel(vs,'max');
    ok(ser && Math.abs(r1.sp.R-r2.sp.R)<1e-9, `sleeve as holding matches the model (${(r1.sp.R*100).toFixed(3)} vs ${(r2.sp.R*100).toFixed(3)})`);
    const rb=await runModel({holdings:[{t:'SPY',w:100}],benchmark:'@'+vs.name,rebalance:'Q'},'max'); ok(Math.abs(rb.sb.R-r2.sp.R)<1e-9,'model as benchmark'); }
  // Buy-and-hold check: no rebalance => value = sum w_i * growth_i
  const al=await ctx.API.alignSeries(['SPY','AGG']); const i1=al.dates.length-1,i0=i1-500;
  const bt=ctx.API.backtest({SPY:60,AGG:40},al,i0,i1,'N');
  const exp=0.6*al.px.SPY[i1]/al.px.SPY[i0]+0.4*al.px.AGG[i1]/al.px.AGG[i0];
  ok(Math.abs(bt.val[bt.val.length-1]-exp)<1e-9,'buy-and-hold value matches closed form');
  const d=diffHoldings({complete:true,holdings:[{k:'A',w:5,sh:100},{k:'B',w:5,sh:100},{k:'C',w:5,sh:100},{k:'D',w:5,sh:100}]},{complete:true,holdings:[{k:'A',w:5,sh:103},{k:'B',w:5.2,sh:103},{k:'C',w:5,sh:110},{k:'E',w:1,sh:5}]});
  const ty=Object.fromEntries(d.ev.map(x=>[x.k,x.type]));
  ok(Math.abs(d.flow-3)<1e-9&&ty.C==='ADD'&&ty.B==='DRIFT'&&ty.E==='NEW'&&ty.D==='EXIT'&&!ty.A,'JS diff matches Python rules '+JSON.stringify(ty));

  // ---- workspace merge: two devices never lose each other's work ----
  {
    const {WSX,GH,saveWS,getWS}=ctx.API; const WS=getWS(); const clone=o=>JSON.parse(JSON.stringify(o));
    WS.dirty=0; saveWS(false);
    const base=clone(GH.payload());
    // device B (remote) edits m1 and adds a new model; device A (local) edits m2 and deletes w3
    const remote=clone(base); remote.v=2; remote.models[0].name='Growth EDITED ON B'; remote.models[0].u=Date.now()+5000;
    remote.models.push({id:'zB',name:'New on B',holdings:[{t:'SPY',w:100}],u:Date.now()+5000});
    await new Promise(r=>setTimeout(r,5));
    WS.models[1].name='Value EDITED ON A'; WS.watchlists=WS.watchlists.filter(w=>w.id!=='w3'); saveWS(false);
    WSX.merge(remote);
    const names=WS.models.map(m=>m.name);
    ok(names.includes('Growth EDITED ON B'),'merge keeps remote edit');
    ok(names.includes('Value EDITED ON A'),'merge keeps local edit');
    ok(names.includes('New on B'),'merge keeps model created on other device');
    ok(!WS.watchlists.some(w=>w.id==='w3'),'deletion on one device is honored (tombstone)');
    // merging the same thing twice changes nothing
    ok(WSX.merge(clone(remote))===false,'merge is idempotent');
  }

  // ---- attribution ties out; new periods ----
  for (const [p,label] of [['y1','1Y'],['ytd','YTD'],['c:2023-03-15','custom']]){
    const m={holdings:[{t:'VOO',w:30},{t:'SCHG',w:10},{t:'BND',w:25},{t:'WINN',w:30},{t:'CASH',w:5}],benchmark:'SPY 60, AGG 40',rebalance:'Q',fee:1};
    const r=await runModel(m,p);
    const sumC=r.contrib.reduce((x,y)=>x+y.ct,0); ok(Math.abs(sumC-r.sp.R)<1e-9,`${label}: contributions incl. fee sum to return`);
    const A=ctx.API.attribution(r,t=>t==='CASH'?'Cash':/BND|AGG/.test(t)?'Bonds':'Stocks');
    ok(Math.abs(A.alloc+A.sel+A.fee-(r.sp.R-r.sb.R))<1e-9,`${label}: allocation + selection + fees = active return (${((A.alloc+A.sel+A.fee)*100).toFixed(4)} vs ${((r.sp.R-r.sb.R)*100).toFixed(4)})`);
    const hs=A.rows.reduce((s,x)=>s+x.hold.reduce((a,h)=>a+h.sel,0),0); ok(Math.abs(hs-A.sel)<1e-9,`${label}: holding-level selection sums to selection`);
  }
  { const al=await ctx.API.alignSeries(['SPY']); const d=al.dates; const e=d.length-1;
    const i=ctx.API.periodStart(d,'y1'); ok(d[i]<=(+d[e].slice(0,4)-1)+d[e].slice(4) && d[i+1]>(+d[e].slice(0,4)-1)+d[e].slice(4),'1Y anchors on the close on/before the same date last year');
    const y=ctx.API.periodStart(d,'ytd'); ok(d[y].slice(0,4)===String(+d[e].slice(0,4)-1)&&d[y+1].slice(0,4)===d[e].slice(0,4),'YTD anchors on prior year-end close');
    const q=ctx.API.periodStart(d,'mtd'); ok(d[q].slice(0,7)!==d[e].slice(0,7)&&d[q+1].slice(0,7)===d[e].slice(0,7),'MTD anchors on prior month-end close'); }

  // ---- fee collection methods ----
  for (const fm of ['D','M','Q','QA','A']) {
    const m={holdings:[{t:'VOO',w:60},{t:'BND',w:40}],benchmark:'SPY',rebalance:'Q',fee:1,feeFreq:fm};
    const r=await runModel(m,'y1'); const sumC=r.contrib.reduce((x,y)=>x+y.ct,0);
    ok(Math.abs(sumC-r.sp.R)<1e-9,`fee ${fm}: contributions incl. fee still sum to return`);
    const g=r.bt.gross.reduce((a,x)=>a*(1+x),1)-1, drag=g-r.sp.R;
    ok(drag>0.009&&drag<0.0125,`fee ${fm}: 1%/yr costs about 1% over a year (gross-net ${(drag*100).toFixed(3)}%)`);
    const nCharges=r.bt.feeDaily.filter(x=>Math.abs(x)>1e-12).length;
    if(fm==='Q') ok(nCharges>=4&&nCharges<=5,`fee Q: charged at quarter ends (${nCharges} charges)`);
    // 11 on a month's last day: that month's charge lands once the next month's first bar exists
    if(fm==='M') ok(nCharges>=11&&nCharges<=13,`fee M: charged at month ends (${nCharges})`);
  }

  // ---- every window is a slice of one continuous history ----
  { const m={holdings:[{t:'VOO',w:50},{t:'BND',w:30},{t:'SCHG',w:20}],benchmark:'SPY',rebalance:'A',fee:1,feeFreq:'Q'};
    const full=await runModel(m,'max'), ytd=await runModel(m,'ytd'), y1=await runModel(m,'y1');
    ok(Math.abs(ctx.API.trailing(full.bt,'YTD')-ytd.sp.R)<1e-12,'YTD run = YTD slice of the full-history run');
    ok(Math.abs(ctx.API.trailing(full.bt,'1Y')-y1.sp.R)<1e-12,'1Y run = 1Y slice of the full-history run');
    const sw=y1.bt.T.map(t=>y1.bt.wd[t][0]); ok(Math.abs(sw[0]-0.5)>1e-6,'1Y starts from drifted weights, not reset targets ('+sw.map(x=>(x*100).toFixed(1)).join('/')+')');
    const sumC=y1.contrib.reduce((a,x)=>a+x.ct,0); ok(Math.abs(sumC-y1.sp.R)<1e-9,'sliced window: contributions still tie out');
    const acc=await runModel({...m,feeAccrue:true},'ytd'); ok(acc.sp.R<ytd.sp.R,'accruing the unbilled quarter lowers YTD ('+((ytd.sp.R-acc.sp.R)*100).toFixed(3)+'%)'); }

  // ---- IRS date-of-death valuation ----
  { const I=ctx.API.irsValue;
    // the regulation's own example: valuation Friday June 15; sales Wednesday June 13 (mean $15) and Wednesday June 20 (mean $10)
    const cal=['2001-06-11','2001-06-12','2001-06-13','2001-06-14','2001-06-15','2001-06-18','2001-06-19','2001-06-20'];
    const s={d:['2001-06-13','2001-06-20'],o:[15,10],h:[16,11],l:[14,9],c:[15,10],ac:[15,10]};
    const v=I(s,null,cal,'2001-06-15','mean'); ok(Math.abs(v.fmv-13)<1e-12,'Reg. example 1: [(3×15)+(2×10)]/5 = $13 ('+v.fmv+')');
    const s2={...s,h:[16,16],l:[14,4]}; const v2=I(s2,null,cal,'2001-06-15','mean'); ok(Math.abs(v2.fmv-(3*15+2*10)/5)<1e-12,'Reg. example 2 means 15 and 10 -> $13');
    // Saturday death: equal weight Friday and Monday
    const cal2=['2026-11-20','2026-11-23']; const s3={d:cal2,o:[100,104],h:[102,106],l:[98,102],c:[100,104],ac:[100,104]};
    const v3=I(s3,null,cal2,'2026-11-21','mean'); ok(Math.abs(v3.fmv-102)<1e-12,'Saturday: average of Friday and Monday means ('+v3.fmv+')');
    const v4=I(s3,null,cal2,'2026-11-23','mean'); ok(Math.abs(v4.fmv-104)<1e-12,'trading day: mean of high and low');
    const v5=I(s3,null,cal2,'2026-11-22','nav'); ok(v5.fmv===100,'mutual fund on Sunday: last NAV before (Friday)');
    // split after death: as-traded = split-adjusted x 4
    const acts={splits:[['2026-11-23',4]],divs:[['2026-11-10',0.25]]};
    const v6=I(s3,acts,cal2,'2026-11-20','mean'); ok(Math.abs(v6.fmv-400)<1e-9,'split after death restores the as-traded price ('+v6.fmv+')');
    ok(ctx.API.avdDate('2026-08-31')==='2027-02-28','alternate valuation date clamps to month end');
    const dv=ctx.API.exDividendsNear(acts,'2026-11-21'); ok(dv.length===1&&Math.abs(dv[0].amt-1)<1e-12&&dv[0].status==='check','ex-dividend before death flagged, per pre-split share ($1.00); no pay date -> check');
    const a2={splits:[],divs:[['2026-11-10',0.5,'2026-11-26','2026-11-11'],['2026-10-01',0.5,'2026-10-15','2026-10-02']]};
    const d2=ctx.API.exDividendsNear(a2,'2026-11-21',60); ok(d2.find(x=>x.d==='2026-11-10').status==='receivable','ex before death, paid after -> receivable');
    ok(d2.find(x=>x.d==='2026-10-01').status==='paid','paid before death -> not a receivable');
    ok(ctx.API.exDividendsNear(a2,'2026-11-09',60).every(x=>x.d!=='2026-11-10'),'death before ex-date -> no receivable (price still includes it)'); }

  { // split between the date of death and the next trading day (AAPL 4-for-1 on Mon Aug 31 2020, death Sat Aug 29)
    const cal=['2020-08-28','2020-08-31']; const s={d:cal,o:[125,127],h:[126.4425,131],l:[124.5775,126],c:[124.8,129],ac:[124.8,129]};
    const v=ctx.API.irsValue(s,{splits:[['2020-08-31',4]]},cal,'2020-08-29','mean');
    ok(Math.abs(v.fmv-(502.04+514)/2)<1e-6,'split right after death: both days priced per pre-split share ($'+v.fmv.toFixed(2)+')'); }
  { // composite models: 60/40 of an equity + fixed-income model, looked through to the funds
    const W=ctx.API.getWS();
    const eq={id:'eqmodel',name:'Equity',benchmark:'SPY',holdings:[{t:'SCHG',w:50},{t:'SCHD',w:30},{t:'AGG',w:20}],versions:[]};
    const fi={id:'fimodel',name:'Fixed',benchmark:'AGG',holdings:[{t:'AGG',w:60},{t:'BIL',w:40}]};
    const c={id:'c6040xx',name:'60/40',benchmark:'SPY',holdings:[],comp:[{ref:'eqmodel',w:60},{ref:'fimodel',w:40}]};
    const c2={id:'c2xxxxx',name:'Conservative',holdings:[],comp:[{ref:'c6040xx',w:90},{ref:'CASH',w:10}]};
    W.models.push(eq,fi,c,c2);
    const ch=ctx.API.syncComposites(); const g=t=>(c.holdings.find(h=>h.t===t)||{}).w;
    ok(ch.length===2,'two composites regenerated');
    ok(g('SCHG')===30&&g('SCHD')===18&&g('AGG')===36&&g('BIL')===16,'60/40 look-through: SCHG 30, SCHD 18, AGG 12+24=36, BIL 16');
    ok(c.benchmark==='SPY 60, AGG 40','benchmark blended from the parts');
    ok((c2.holdings.find(h=>h.t==='CASH')||{}).w===10&&(c2.holdings.find(h=>h.t==='SCHG')||{}).w===27,'composite of a composite + cash sleeve');
    ok(c2.benchmark==='SPY 60, AGG 40','cash sleeve folded into the benchmark of the last model sleeve');
    ok(vm.runInContext('typeof logModelChange',ctx)!=='function'||(c.log&&c.log[0].note.includes('Equity')),'auto-update logged (change log lives in extras.js)');
    eq.holdings=[{t:'SCHG',w:100}]; eq.versions=[{from:'1900-01-01',holdings:[{t:'SCHG',w:50},{t:'SCHD',w:50}]},{from:'2025-01-02',holdings:[{t:'SCHG',w:100}]}];
    ctx.API.syncComposites();
    ok(g('SCHG')===60&&!g('SCHD'),'base model change flows to the composite');
    ok(c.versions.length===2&&c.versions[0].holdings.find(h=>h.t==='SCHD').w===30,'dated allocation history carried into the composite');
    ok(ctx.API.syncComposites().length===0,'stable: a second sync changes nothing');
    W.models.splice(W.models.indexOf(eq),4); }
})();
