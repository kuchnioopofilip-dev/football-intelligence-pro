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
function routeBaseApply(m,d,opt,league){
 if(!m||!d)return m;
 const fallback=m.strength?.active?'sos':'raw';
 m.goalModel=routeNames[fallback];
 // The benchmark matches the default goal-only form model; do not claim
 // validation for different user settings, venue restrictions or xG.
 if(opt.w!==0||opt.half!==8||opt.s!==3||!m.strength?.active||!opt.defaultHistory||m.h.length<5||m.a.length<5){m.goalPolicy={reason:'Inny zakres lub xG — model podstawowy'};return m;}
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
function routeApply(m,d,opt,league){
 const base=routeBaseApply(m,d,opt,league);
 if(!base||typeof footballAvailabilityApply!=='function')return base;
 try{return footballAvailabilityApply(base,d,opt);}catch(e){return {...base,availability:{applied:false,reason:'Nie udało się oszacować dostępności; zachowano model bazowy.'}};}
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
 for(const team of d.players?.teams||[])for(const player of team.players||[])for(const row of player.history||[]){
  const x=ids.get(String(row.id));if(!x||!row.stats)continue;
  const old=saved[x.id]||{...x,stats:{}};old.players=old.players||{};
  const stats={};
  for(const k of [...playerMarkets.map(m=>m[0]),'minutes'])if(Number.isFinite(row.stats[k])&&row.stats[k]>=0)stats[k]=row.stats[k];
  if(Object.keys(stats).length){old.players[String(team.id)+':'+String(player.id)]=stats;saved[x.id]=old;}
 }
 // Keep the compact sample bounded, with older player detail removed first.
 const ordered=Object.entries(saved).sort((a,b)=>b[1].t-a[1].t).slice(0,600);
 ordered.forEach(([,r],i)=>{if(i>=240)delete r.players;});
 routeData[league]=Object.fromEntries(ordered);
 try{
  let data=JSON.stringify(routeData);
  if(data.length>2200000){
   const all=Object.values(routeData).flatMap(v=>Object.values(v)).filter(x=>x.players).sort((a,b)=>a.t-b.t);
   for(const x of all){delete x.players;if((data=JSON.stringify(routeData)).length<=2200000)break;}
  }
  localStorage.setItem(routeDataKey,data);
 }catch(e){}
}
function routeCountPolicy(history,cutoff,league,key,fullHistory,useSOS){
 const rows=[],teams=new Map(),pending=[];let head=0;
 const actual=new Map(history.map(x=>[String(x.id),x.stats?.[key]]));
 const cross=strengthCups.has(league),profiles=strengthWalk(fullHistory,cutoff,cross);
 const valid=fullHistory.filter(x=>x.t+10800<=cutoff).sort((a,b)=>a.t-b.t||String(a.id).localeCompare(String(b.id)));
 const get=id=>teams.get(id)||[];
 const [kf,ka]=({cf:['cf','ca'],yf:['yf','ya'],sf:['sf','sa']})[key];
 function flush(t){while(head<pending.length&&pending[head].t+10800<=t){
  const x=pending[head++],v=actual.get(String(x.id)),pr=profiles.byId.get(String(x.id));
  for(const [id,i] of [[x.h,0],[x.a,1]])teams.set(id,[{[kf]:Array.isArray(v)?v[i]:null,[ka]:Array.isArray(v)?v[1-i]:null,_strength:useSOS?(i===0?pr?.a:pr?.h):null},...get(id)].slice(0,10));
 }}
 for(const x of valid){
  flush(x.t);const H=get(x.h),A=get(x.a),v=actual.get(String(x.id)),pr=profiles.byId.get(String(x.id));
  if(x.competition===league&&Array.isArray(v)&&v.every(y=>Number.isInteger(y)&&y>=0)&&Math.min(stat(H,kf).n,stat(H,ka).n,stat(A,kf).n,stat(A,ka).n)>=5&&(!useSOS||(pr&&strengthMeta(H,A,pr.h,pr.a,cross).active))){
   try{
    const h=countDist(H,A,kf,ka),a=countDist(A,H,kf,ka),r={};
    r.poisson=routeCountLoss(poisson(h.mu+a.mu),v[0]+v[1]);
    r.adaptive=routeCountLoss(conv(h.p,a.p),v[0]+v[1]);
    if(Object.values(r).every(z=>Number.isFinite(z.log)&&Number.isFinite(z.bs)))rows.push(r);
   }catch(e){}
  }
  pending.push(x);
 }
 return routeChoose(rows,['poisson','adaptive'],'adaptive',40,30);
}
const routeCountCache=new Map();
function routeAttachCounts(m,d,league,defaultHistory=true){
 try{
  if(!league)return m;
  routeRemember(d,league);
  if(!defaultHistory)return m;
  const cutoff=Math.min(d.fixture.kickoff,d.generatedAt||Date.now()/1000),rows=Object.values(routeData[league]||{}),full=d.strengthHistory||[];
  const eligible=rows.filter(x=>x.t+10800<=cutoff),key=league+'|'+full.length+'|'+full.at(-1)?.id+'|'+eligible.length+'|'+eligible.reduce((a,x)=>a+Object.keys(x.stats||{}).length,0)+'|'+Boolean(m.strength?.active);
  if(!routeCountCache.has(key)){
   const policies={};
   for(const k of Object.keys(routeMetrics))policies[k]=routeCountPolicy(eligible,cutoff,league,k,full,Boolean(m.strength?.active&&k!=='yf'));
   if(routeCountCache.size>=12)routeCountCache.delete(routeCountCache.keys().next().value);
   routeCountCache.set(key,policies);
  }
  m.countPolicies=routeCountCache.get(key);
  for(const r of [...m.h,...m.a])r._countPolicies=m.countPolicies;
 }catch(e){}
 return m;
}
const routePlayerCache=new Map();
function routePlayerPolicy(d,league,key){
 const cutoff=Math.min(d.fixture.kickoff,d.generatedAt||Date.now()/1000),rows=Object.values(routeData[league]||{}).filter(x=>x.competition===league&&x.t+10800<=cutoff&&x.players&&Object.keys(x.players).length).sort((a,b)=>a.t-b.t||String(a.id).localeCompare(String(b.id)));
 const cacheKey=league+'|'+key+'|'+rows.length+'|'+rows.at(-1)?.id+'|'+rows.reduce((n,r)=>n+Object.keys(r.players).length,0);
 if(routePlayerCache.has(cacheKey))return routePlayerCache.get(cacheKey);
 const seen=new Map(),queue=[],scores=[];let head=0;
 const lines=playerMarkets.find(x=>x[0]===key)?.[2]||[.5];
 const loss=(p,y)=>({log:-Math.log(Math.max(1e-12,p[y]||0)),bs:lines.reduce((s,l)=>{const q=p.reduce((a,v,i)=>a+(i>l?v:0),0);return s+(q-Number(y>l))**2;},0)/lines.length});
 function flush(t){while(head<queue.length&&queue[head].t+10800<=t){
  const x=queue[head++];for(const [id,stats] of Object.entries(x.players))seen.set(id,[{stats},...(seen.get(id)||[])].slice(0,10));
 }}
 for(const x of rows){
  flush(x.t);const result={poisson:{log:0,bs:0},adaptive:{log:0,bs:0}};let n=0;
  for(const [id,stats] of Object.entries(x.players)){
   const y=stats[key];if(!Number.isInteger(y)||y<0)continue;
   const p=playerPredict(seen.get(id)||[],key);if(!p||p.n<5)continue;
   const a=loss(poisson(p.mu),y),b=loss(p.p,y);
   if(![a.log,a.bs,b.log,b.bs].every(Number.isFinite))continue;
   for(const [mode,z] of [['poisson',a],['adaptive',b]]){result[mode].log+=z.log;result[mode].bs+=z.bs;}n++;
  }
  // Aggregate per match, not per appearance, to avoid inflated sample sizes.
  if(n>=3){for(const z of Object.values(result)){z.log/=n;z.bs/=n;}scores.push(result);}
  queue.push(x);
 }
 const p=routeChoose(scores,['poisson','adaptive'],'adaptive',40,30);
 if(routePlayerCache.size>=60)routePlayerCache.delete(routePlayerCache.keys().next().value);
 routePlayerCache.set(cacheKey,p);return p;
}
function routePlayerPredict(rows,key,context=null,d=null,league=null){
 const p=playerPredict(rows,key,context);
 if(!p||p.n<5||rows.length>10||Math.abs(p.correction-1)>1e-8)return p;
 try{
  d=d||espnReport;league=league||d?.fixture?.leagueId;if(!d||!league)return p;
  const policy=routePlayerPolicy(d,league,key);
  if(policy.validated&&policy.key==='poisson')return {...p,p:poisson(p.mu),model:'Poisson — auto'};
  return p;
 }catch(e){return p;}
}
function routeSummary(m){
 const p=m.goalPolicy;
 let info='Model bramek: '+esc(m.goalModel||'Poisson')+'. ';
 if(p?.validated)info+='Automatyczna weryfikacja historyczna: '+p.train+' meczów do wyboru, '+p.test+' do kontroli. '+esc(p.reason)+'.';
 else info+='Dotychczasowy model — brak porównywalnej próby kontrolnej lub ustawienia poza zakresem walidacji.';
 const extra=Object.entries(m.countPolicies||{}).map(([k,v])=>({name:{cf:'Rożne',yf:'Kartki',sf:'Strzały'}[k],v})).map(({name,v})=>name+': '+routeNames[v.key]+(v.validated?' (kontrola '+v.test+')':' (domyślny)')).join(' · ');
 return '<p class="muted">'+info+(extra?'<br>'+esc(extra):'')+'</p>';
}
/* Hide diagnostics, not the underlying code; this is UI simplification, not access control. */
function routeDiagnostics(){
 const debug=new URLSearchParams(location.search).get('diagnostics')==='1';
 const button=document.querySelector('[data-tab="models"]');if(button)button.hidden=!debug;
 const adv=document.querySelector('[data-tab="advanced"]');if(adv)adv.textContent=debug?'Silnik PRO+':'Analiza rozszerzona';
 const test=$('advRun')?.closest('.card');if(test)test.hidden=!debug;
 // NBA controls are kept in place; only football lab is hidden.
 if(!debug){const h=$('advanced')?.querySelector('h2');if(h)h.textContent='Analiza rozszerzona';const note=h?.nextElementSibling;if(note)note.textContent='Dodatkowe statystyki, forma, czas bramek i porównanie zawodników. Dane ESPN.';}
 if(!debug){const st=document.createElement('style');st.textContent='nav button[hidden],#advanced .card[hidden]{display:none!important}';document.head.append(st);}
}
routeDiagnostics();

