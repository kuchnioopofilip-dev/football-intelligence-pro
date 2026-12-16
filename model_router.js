/* Automatic model selection: chronological validation, conservative promotion.
   All score distributions are independent marginals; archive, simulation and
   displayed probabilities remain coherent. No extra ESPN requests in normal use. */
const routeNames={raw:'Poisson',sos:'Poisson + SOS',rawBayes:'Gamma–Poisson',sosBayes:'Gamma–Poisson + SOS',poisson:'Poisson',adaptive:'Poisson / ujemny dwumianowy'};
const routeKeys=['raw','sos','rawBayes','sosBayes'];
const routePolicyCache=new Map();
function routeMarginal(mu,rows,half,shrink,bayes){
 if(!bayes)return poisson(mu);
 const exposure=rows.reduce((s,r,i)=>s+(half?2**(-i/half):1),0)+shrink;
 return nb(mu,mu+mu/Math.max(3,exposure));
}
function routeForecast(H,A,opt,meta,key){
 const useSOS=key.startsWith('sos'),bayes=key.endsWith('Bayes');
 const h=useSOS?H:H.map(({_strength,...r})=>r),a=useSOS?A:A.map(({_strength,...r})=>r);
 const m=make(h,a,{...opt,strength:useSOS?meta:null});
 const hp=routeMarginal(m.lh,h,opt.half,opt.s,bayes),ap=routeMarginal(m.la,a,opt.half,opt.s,bayes);
 return {m,hp,ap};
}
function routeLoss(p,h,a){
 const log=-Math.log(Math.max(1e-12,(p.hp[h]||0)*(p.ap[a]||0)));
 let win=0,draw=0,lose=0,lower=0;
 for(let i=0;i<Math.max(p.hp.length,p.ap.length);i++){const x=p.hp[i]||0,y=p.ap[i]||0;win+=x*lower;draw+=x*y;lower+=y;lose+=x*Math.max(0,1-lower);}
 const actual=h>a?0:h===a?1:2,bs=[win,draw,lose].reduce((s,v,i)=>s+(v-(i===actual?1:0))**2,0);
 return {log,bs};
}
function routeChoose(rows,keys,incumbent,minTrain=60,minTest=40){
 const fallback={key:incumbent,n:rows.length,train:0,test:0,validated:false,reason:'Za mało wspólnych obserwacji'};
 if(rows.length<minTrain+minTest)return fallback;
 const split=Math.max(minTrain,Math.floor(rows.length*.6)),train=rows.slice(0,split),test=rows.slice(split);
 if(test.length<minTest)return fallback;
 const average=(r,k,field)=>r.reduce((s,x)=>s+x[k][field],0)/r.length;
 const ranked=keys.map(k=>({k,log:average(train,k,'log')})).sort((a,b)=>a.log-b.log);
 const winner=ranked[0].k,base=average(test,incumbent,'log'),loss=average(test,winner,'log'),b0=average(test,incumbent,'bs'),b1=average(test,winner,'bs');
 // Require improvement on an untouched chronological validation segment.
 // A small margin avoids switching for negligible numerical differences.
 const promoted=winner!==incumbent&&loss<base-.01&&b1<=b0+.005;
 return {key:promoted?winner:incumbent,candidate:winner,n:rows.length,train:train.length,test:test.length,validated:true,promoted,baselineLoss:base,candidateLoss:loss,baselineBrier:b0,candidateBrier:b1,reason:promoted?'Potwierdzona poprawa na próbie kontrolnej':'Brak wystarczającej poprawy'};
}
function routeGoalPolicy(history,cutoff,league){
 const rows=[],cross=strengthCups.has(league),fallback={'eng.league_cup':'eng.1','esp.copa_del_rey':'esp.1','ita.coppa_italia':'ita.1'};
 strengthWalk(history,cutoff,cross,(st,x,pre)=>{
  if(x.competition!==league)return;
  const c=st.competitions.get(league),base=c?.n>=20?c:cross?st.competitions.get(fallback[league]):c;
  const H=strengthTeam(st,x.h).rows.slice(0,10),A=strengthTeam(st,x.a).rows.slice(0,10);
  if(!base||base.n<20||base.sumH<=0||base.sumA<=0||H.length<5||A.length<5)return;
  const meta=strengthMeta(H,A,pre.h,pre.a,cross);
  if(!meta.active)return;
  const opt={bh:base.sumH/base.n,ba:base.sumA/base.n,w:0,half:8,s:3};
  try{
   const r=Object.fromEntries(routeKeys.map(k=>[k,routeLoss(routeForecast(H,A,opt,meta,k),x.hg,x.ag)]));
   if(Object.values(r).every(v=>Number.isFinite(v.log)&&Number.isFinite(v.bs)))rows.push(r);
  }catch(e){}
 });
 return routeChoose(rows,routeKeys,'sos');
}
function routePolicy(d,league){
 const h=d?.strengthHistory;
 if(!Array.isArray(h)||!h.length||!league)return null;
 const cutoff=Math.min(d.fixture.kickoff,d.generatedAt||Date.now()/1000);
 // Include the complete compact history identity (IDs, scores, competition).
 const key=league+'|'+h.length+'|'+h[0].id+'|'+h.at(-1).id+'|'+h.reduce((a,x)=>((a*33)^(Number(x.id)||0)^((x.hg||0)<<4)^(x.ag||0))>>>0,5381);
 if(!routePolicyCache.has(key)){
  const p=routeGoalPolicy(h,cutoff,league);
  if(routePolicyCache.size>=12)routePolicyCache.delete(routePolicyCache.keys().next().value);
  routePolicyCache.set(key,p);
 }
 return routePolicyCache.get(key);
}
function routeApply(m,d,opt,league){
 if(!m||!d)return m;
 const fallback=m.strength?.active?'sos':'raw';
 m.goalModel=routeNames[fallback];
 // The benchmark matches the default goal-only form model; do not claim
 // validation for different user settings, venue restrictions or xG.
 if(opt.w!==0||opt.half!==8||opt.s!==3||!m.strength?.active||!opt.defaultHistory){m.goalPolicy={reason:'Inny zakres lub xG — model podstawowy'};return m;}
 try{
  const policy=routePolicy(d,league);if(!policy)return m;
  m.goalPolicy=policy;
  if(!policy.validated||policy.key==='sos')return m;
  const z=routeForecast(m.h,m.a,opt,m.strength,policy.key),cells=[];
  for(let i=0;i<z.hp.length;i++)for(let j=0;j<z.ap.length;j++)cells.push({i,j,p:z.hp[i]*z.ap[j]});
  const prob=fn=>cells.reduce((s,c)=>s+(fn(c)?c.p:0),0);
  // Preserve observed history and SOS profile for other markets.
  return {...m,lh:z.m.lh,la:z.m.la,hp:z.hp,ap:z.ap,cells,prob,home:prob(c=>c.i>c.j),draw:prob(c=>c.i===c.j),away:prob(c=>c.i<c.j),btts:prob(c=>c.i>0&&c.j>0),goalModel:routeNames[policy.key],goalPolicy:policy};
 }catch(e){return m;}
}
/* Count distributions: validate on actual past head-to-head observations
   collected during ordinary analyses. Never change models on a tiny sample.
   Selection uses the same marginal family for all lines of a market. */
function routeCountDistribution(mu,v,mode){
 return mode==='poisson'?poisson(mu):nb(mu,v);
}
function routeCountLoss(p,y){const prob=p[y]||0;let b=0;
 for(const line of [.5,1.5,2.5,4.5,6.5,8.5,10.5,15.5,20.5,25.5,30.5]){
  const q=p.reduce((s,v,i)=>s+(i>line?v:0),0);b+=(q-Number(y>line))**2;
 }
 return {log:-Math.log(Math.max(1e-12,prob)),bs:b/11};
}
const routeDataKey='football-compact-calibration-v1';
let routeData={};try{routeData=JSON.parse(localStorage.getItem(routeDataKey)||'{}')||{};}catch(e){}
const routeMetrics={cf:'Corner Kicks',yf:'Yellow Cards',sf:'Total Shots'};
function routeRemember(d,league){
 if(!d||!league)return;
 const hist=d.strengthHistory||[],ids=new Map(hist.map(x=>[String(x.id),x])),saved=routeData[league]||{};
 for(const row of [...(d.historyH||[]),...(d.historyA||[])]){
  const x=ids.get(String(row.id));if(!x||!['H','A'].includes(row.venue))continue;
  const old=saved[x.id]||{...x,stats:{}};old.stats=old.stats||{};
  for(const [k,name] of Object.entries(routeMetrics)){
   const h=row.venue==='H'?row.own?.[name]:row.opp?.[name],a=row.venue==='H'?row.opp?.[name]:row.own?.[name];
   if([h,a].every(v=>Number.isInteger(v)&&v>=0))old.stats[k]=[h,a];
  }
  if(Object.keys(old.stats).length)saved[x.id]=old;
 }
 routeData[league]=Object.fromEntries(Object.entries(saved).sort((a,b)=>b[1].t-a[1].t).slice(0,600));
 try{localStorage.setItem(routeDataKey,JSON.stringify(routeData));}catch(e){}
}
function routeCountPolicy(history,cutoff,league,key){
 const rows=[],teams=new Map(),pending=[];let head=0;
 const valid=history.filter(x=>x.competition===league&&x.t+10800<=cutoff&&Array.isArray(x.stats?.[key])).sort((a,b)=>a.t-b.t);
 const get=id=>teams.get(id)||[];
 function flush(t){while(head<pending.length&&pending[head].t+10800<=t){const x=pending[head++],v=x.stats[key];for(const [id,i] of [[x.h,0],[x.a,1]])teams.set(id,[{own:v[i],opp:v[1-i]},...get(id)].slice(0,10));}}
 for(const x of valid){
  flush(x.t);const H=get(x.h),A=get(x.a);
  if(H.length>=5&&A.length>=5){
   const rates=[[H,A],[A,H]].map(([h,a])=>{const f=stat(h,'own'),g=stat(a,'opp');return {mu:(f.m+g.m)/2,v:(f.v+g.v)/2};});
   try{
    const r={};
    for(const mode of ['poisson','adaptive']){
     const p=conv(...rates.map(z=>routeCountDistribution(z.mu,z.v,mode)));
     r[mode]=routeCountLoss(p,x.stats[key][0]+x.stats[key][1]);
    }
    if(Object.values(r).every(z=>Number.isFinite(z.log)&&Number.isFinite(z.bs)))rows.push(r);
   }catch(e){}
  }
  pending.push(x);
 }
 return routeChoose(rows,['poisson','adaptive'],'adaptive',40,30);
}
function routeAttachCounts(m,d,league){
 try{
  routeRemember(d,league);
  const cutoff=Math.min(d.fixture.kickoff,d.generatedAt||Date.now()/1000),rows=Object.values(routeData[league]||{});
  m.countPolicies={};
  for(const key of Object.keys(routeMetrics)){
   // The compact detailed benchmark has no SOS correction; keep the existing
   // model if the main forecast uses adjusted count rates.
   const policy=routeCountPolicy(rows,cutoff,league,key);
   if(m.strength?.active&&key!=='yf')policy.key='adaptive';
   m.countPolicies[key]=policy;
  }
  for(const r of [...m.h,...m.a])r._countPolicies=m.countPolicies;
 }catch(e){}
 return m;
}
function routeSummary(m){
 const p=m.goalPolicy;
 let info='Model bramek: '+esc(m.goalModel||'Poisson')+'. ';
 if(p?.validated)info+='Automatyczna weryfikacja historyczna: '+p.train+' meczów do wyboru, '+p.test+' do kontroli. '+esc(p.reason)+'.';
 else info+='Dotychczasowy model — brak porównywalnej próby kontrolnej lub ustawienia poza zakresem walidacji.';
 const extra=Object.entries(m.countPolicies||{}).map(([k,v])=>({name:{cf:'Rożne',yf:'Kartki',sf:'Strzały'}[k],v})).map(({name,v})=>name+': '+routeNames[v.key]+(v.validated?' (kontrola '+v.test+')':' (bez potwierdzonej przewagi)')).join(' · ');
 return '<p class="muted">'+info+(extra?'<br>'+esc(extra):'')+'</p>';
}
/* Hide diagnostics, not the underlying code; this is UI simplification, not access control. */
function routeDiagnostics(){
 const debug=new URLSearchParams(location.search).get('diagnostics')==='1';
 const button=document.querySelector('[data-tab="models"]');if(button)button.hidden=!debug;
 const adv=document.querySelector('[data-tab="advanced"]');if(adv)adv.textContent=debug?'Silnik PRO+':'Analiza rozszerzona';
 const test=$('advRun')?.closest('.card');if(test)test.hidden=!debug;
 const table=$('nbpTest')?.parentElement;
 // NBA controls are kept in place; only football lab is hidden.
 if(!debug){const st=document.createElement('style');st.textContent='nav button[hidden],#advanced .card[hidden]{display:none!important}';document.head.append(st);}
}
routeDiagnostics();
