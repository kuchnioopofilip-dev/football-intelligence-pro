/* Independent, chronological PRO+ models. No third-party data or fabricated observations. */
const advClamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const advKeys=['adaptive','bayes','bivariate','elo','ml','ensemble'];
const advNames={adaptive:'Poisson adaptacyjny',bayes:'Gamma–Poisson (empiryczny Bayes)',bivariate:'Poisson dwuwymiarowy',elo:'Elo–Davidson',ml:'Regresja logistyczna online',ensemble:'Ensemble PRO+'};
const advGrid=[];
for(const n of [5,10,20])for(const half of [0,5,10])for(const s of [2,6])advGrid.push({n,half,s});
const advFallback={'eng.league_cup':'eng.1','esp.copa_del_rey':'esp.1','ita.coppa_italia':'ita.1'};
const advMean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
function advNorm(p){const z=p.reduce((s,v)=>s+v,0);return z>0?p.map(v=>v/z):null;}
function advIndependent(h,a){
 let p=[0,0,0],lo=0;
 for(let i=0;i<Math.max(h.length,a.length);i++){const v=h[i]||0,w=a[i]||0;p[0]+=v*lo;p[1]+=v*w;lo+=w;p[2]+=v*Math.max(0,1-lo);}
 return advNorm(p);
}
function advJoint(h,a,c=0){
 const cells=new Map(),add=(i,j,p)=>{const k=i*100+j;cells.set(k,(cells.get(k)||0)+p);};
 const ph=poisson(Math.max(0,h-c)),pa=poisson(Math.max(0,a-c)),pc=poisson(c);
 for(let i=0;i<ph.length;i++)for(let j=0;j<pa.length;j++)for(let k=0;k<pc.length;k++){
  const p=ph[i]*pa[j]*pc[k];if(p>1e-14)add(i+k,j+k,p);
 }
 const rows=[...cells].map(([k,p])=>({i:Math.floor(k/100),j:k%100,p}));
 const z=rows.reduce((s,x)=>s+x.p,0);for(const r of rows)r.p/=z;
 return rows;
}
function advBase(st,competition){
 let c=st.competitions.get(competition);
 if((!c||c.n<20)&&advFallback[competition])c=st.competitions.get(advFallback[competition]);
 return c&&c.n>=20&&c.sumH>0&&c.sumA>0?{bh:c.sumH/c.n,ba:c.sumA/c.n}:null;
}
function advRates(H,A,opt,meta){
 const base=(opt.bh+opt.ba)/2;
 let lh=opt.bh*mix(H,'gf','xg',base,0,opt.half,opt.s)*mix(A,'ga','xa',base,0,opt.half,opt.s)/(base*base);
 let la=opt.ba*mix(A,'gf','xg',base,0,opt.half,opt.s)*mix(H,'ga','xa',base,0,opt.half,opt.s)/(base*base);
 if(meta?.active){lh*=meta.scaleH;la*=meta.scaleA;}
 return [advClamp(lh,.02,12),advClamp(la,.02,12)];
}
function advSoftmax(w,x){
 const z=w.map(r=>r.reduce((s,v,i)=>s+v*x[i],0)),mx=Math.max(...z);
 return advNorm(z.map(v=>Math.exp(v-mx)));
}
function advTrain(history,cutoff,competition,target=null,evalFrom=Infinity){
 const cross=strengthCups.has(competition),st=strengthState(cross),last=new Map(),queue=[],seen=new Set(),draws=new Map();
 const losses=advGrid.map(()=>[]),cov=[],performance=[],W=Array.from({length:3},()=>Array(6).fill(0));
 let learned=0,head=0;const metrics=Object.fromEntries(advKeys.map(k=>[k,{n:0,loss:0,brier:0,hit:0,bins:Array.from({length:5},()=>({n:0,sum:0,hit:0}))}]));
 const neglog=p=>-Math.log(Math.max(1e-12,p));
 const push=(a,x,max=180)=>{a.push(x);if(a.length>max)a.shift();};
 function measure(key,p,y){const a=metrics[key];a.n++;a.loss+=neglog(p[y]);a.brier+=p.reduce((s,v,i)=>s+(v-(i===y?1:0))**2,0);const i=p.indexOf(Math.max(...p));a.hit+=i===y?1:0;const b=a.bins[Math.min(4,Math.floor(p[i]*5))];b.n++;b.sum+=p[i];b.hit+=i===y?1:0;}
 function predict(x,pre){
  const base=advBase(st,x.competition),H=strengthTeam(st,x.h).rows,A=strengthTeam(st,x.a).rows;
  if(!base||H.length<5||A.length<5)return null;
  const meta=strengthMeta(H.slice(0,10),A.slice(0,10),pre.h,pre.a,cross);
  const runs=advGrid.map(g=>advRates(H.slice(0,g.n),A.slice(0,g.n),{...base,...g},meta));
  const ready=losses[0].length>=40;
  const idx=ready?losses.map((l,i)=>({i,loss:advMean(l)+.008*(advGrid[i].n===5?1:0)})).sort((a,b)=>a.loss-b.loss)[0].i:advGrid.findIndex(g=>g.n===10&&g.half===10&&g.s===2);
  const [lh,la]=runs[idx],g=advGrid[idx],hp=poisson(lh),ap=poisson(la);
  const exposure=(rows)=>rows.slice(0,g.n).reduce((s,r,i)=>s+(g.half?2**(-i/g.half):1),0)+g.s;
  const ph=nb(lh,lh+lh/Math.max(3,exposure(H))),pa=nb(la,la+la/Math.max(3,exposure(A)));
  const c=cov.length>=40?advClamp((advMean(cov)||0)*cov.length/(cov.length+50),0,.35*Math.min(lh,la)):0;
  const dr=draws.get(x.competition)||{n:0,d:0};
  const nu=2*((dr.d+2)/(dr.n+8))/(1-(dr.d+2)/(dr.n+8));
  const elo=10**((pre.h.rating-pre.a.rating+65)/400);
  const rests=[x.h,x.a].map(k=>last.has(k)?advClamp((x.t-last.get(k))/86400,0,14):null);
  const features=[1,advClamp(Math.log(lh/la),-2,2),advClamp((lh+la-2.6)/2,-2,2),advClamp((pre.h.rating-pre.a.rating)/300,-2,2),rests.every(Number.isFinite)?(rests[0]-rests[1])/7:0,advClamp(pre.h.attack-pre.a.attack,-1,1)];
  const p={adaptive:advIndependent(hp,ap),bayes:advIndependent(ph,pa),bivariate:advIndependent(poisson(lh-c),poisson(la-c)),elo:advNorm([elo,nu*Math.sqrt(elo),1]),ml:learned>=60?advSoftmax(W,features):null};
  const active=Object.keys(p).filter(k=>p[k]),weights=advNorm(active.map(k=>{
   const samples=performance.filter(r=>Number.isFinite(r[k])).map(r=>r[k]);
   return Math.exp(-4*(advMean(samples)??1.1));
  }));
  const blend=active.map((k,i)=>({key:k,w:.75*weights[i]+.25/active.length}));
  p.ensemble=[0,1,2].map(i=>blend.reduce((s,b)=>s+b.w*p[b.key][i],0));
  return {p,runs,features,lh,la,c,ph,pa,g,ready,n:losses[0].length,learned,blend,rests};
 }
 function flush(t){
  while(head<queue.length&&queue[head].x.t+10800<=t){
   const {x,pre,f}=queue[head++],y=x.hg>x.ag?0:x.hg===x.ag?1:2;
   if(f){
    f.runs.forEach(([h,a],i)=>{const hp=poisson(h),ap=poisson(a);push(losses[i],neglog((hp[x.hg]||0)*(ap[x.ag]||0)));});
    const p=advSoftmax(W,f.features),rate=.035/Math.sqrt(1+learned/300);
    for(let i=0;i<3;i++)for(let j=0;j<6;j++)W[i][j]-=rate*((p[i]-(i===y?1:0))*f.features[j]+.015*W[i][j]);
    learned++;
    push(cov,(x.hg-f.lh)*(x.ag-f.la));
    push(performance,Object.fromEntries(Object.keys(f.p).filter(k=>f.p[k]).map(k=>[k,neglog(f.p[k][y])])));
    // Identical evaluation set once all model types are ready.
    if(x.t>=evalFrom&&x.competition===competition&&f.ready&&f.p.ml)for(const k of advKeys)measure(k,f.p[k],y);
   }
   strengthObserve(st,x,pre);last.set(x.h,x.t);last.set(x.a,x.t);
   const dr=draws.get(x.competition)||{n:0,d:0};dr.n++;dr.d+=y===1?1:0;draws.set(x.competition,dr);
  }
 }
 const ordered=(history||[]).filter(x=>x&&Number.isFinite(x.t)&&x.t+10800<=cutoff&&x.h&&x.a&&x.h!==x.a&&Number.isInteger(x.hg)&&x.hg>=0&&Number.isInteger(x.ag)&&x.ag>=0).sort((a,b)=>a.t-b.t||String(a.id).localeCompare(String(b.id)));
 for(const x of ordered){if(seen.has(String(x.id)))continue;seen.add(String(x.id));flush(x.t);const pre=strengthBefore(st,x);st.byId.set(String(x.id),pre);queue.push({x,pre,f:predict(x,pre)});}
 flush(cutoff);
 let selected=null;
 if(target){const x={h:String(target.homeId),a:String(target.awayId),t:target.kickoff,competition};selected=predict(x,{h:strengthProfile(st,x.h),a:strengthProfile(st,x.a)});}
 return {st,selected,metrics,historyN:seen.size};
}
function advTimeline(H,A,lh,la){
 const valid=r=>Array.isArray(r.goalTimeline)&&r.goalTimeline.every(g=>['own','opp'].includes(g.side)&&Number.isInteger(g.minute)&&g.minute>=1&&g.minute<=90);
 const h=H.filter(valid),a=A.filter(valid);
 if(h.length<3||a.length<3)return null;
 const binsH=Array(6).fill(0),binsA=Array(6).fill(0),expH=[0,0,0],expA=[0,0,0],goH=[0,0,0],goA=[0,0,0];
 for(const [rows,flip] of [[h,false],[a,true]])for(const r of rows){
  let x=0,y=0;
  for(let m=1;m<=90;m++){
   const k=Math.sign(x-y)+1;expH[k]++;expA[2-k]++;
   const goals=r.goalTimeline.filter(g=>g.minute===m);
   for(const g of goals){const isH=(g.side==='own')!==flip;
    if(isH){binsH[Math.min(5,Math.floor((m-1)/15))]++;goH[k]++;x++;}
    else{binsA[Math.min(5,Math.floor((m-1)/15))]++;goA[2-k]++;y++;}
   }
  }
 }
 const smooth=a=>{const sum=a.reduce((s,x)=>s+x,0);return a.map(x=>(x+2)/(sum+12));};
 const fac=(go,ex)=>{
  const total=go.reduce((s,x)=>s+x,0),e=ex.reduce((s,x)=>s+x,0),rate=total/e;
  return ex.map((n,i)=>rate>0?advClamp((go[i]+90*rate)/(n+90)/rate,.65,1.5):1);
 };
 const sh=smooth(binsH),sa=smooth(binsA),fh=fac(goH,expH),fa=fac(goA,expA);
 let state=new Map([[0,1]]),first=[0,0],surv=1,firstBins=Array(6).fill(0),any=[],goals=[],half=null;
 for(let bin=0;bin<6;bin++){
  const start=new Map(state);let noGoal=0,eh=0,ea=0;
  const rates=(k)=>{const i=Math.floor(k/100),j=k%100,d=Math.sign(i-j)+1;
   const h=lh*sh[bin]/15*fh[d],a=la*sa[bin]/15*fa[2-d],total=h+a,p=1-Math.exp(-total);
   return [total?p*h/total:0,total?p*a/total:0,1-p];};
  for(const [k,v] of start)noGoal+=v*rates(k)[2]**15;
  any.push(1-noGoal);
  for(let t=0;t<15;t++){
   const r0=rates(0);first[0]+=surv*r0[0];first[1]+=surv*r0[1];firstBins[bin]+=surv*(r0[0]+r0[1]);surv*=r0[2];
   const next=new Map(),add=(k,v)=>{if(v>1e-15)next.set(k,(next.get(k)||0)+v);};
   for(const [k,v] of state){const [p,q,z]=rates(k);eh+=v*p;ea+=v*q;add(k,v*z);add(k+100,v*p);add(k+1,v*q);}
   state=next;
  }
  goals.push([eh,ea]);if(bin===2)half=new Map(state);
 }
 const summarize=s=>{let p=[0,0,0];for(const [k,v] of s){const i=Math.floor(k/100),j=k%100;p[i>j?0:i===j?1:2]+=v;}return advNorm(p);};
 return {first,no:surv,firstBins,any,goals,half:summarize(half),full:summarize(state),nH:h.length,nA:a.length,binsH,binsA};
}
function advAsian(cells,line,side){
 if(!Number.isFinite(line)||Math.abs(line*4-Math.round(line*4))>1e-8)return null;
 const q=Math.round(line*4),lines=q%2?[Math.floor(q/2)/2,Math.ceil(q/2)/2]:[line,line],out=[0,0,0,0,0];
 for(const c of cells){const d=(side==='A'?c.j-c.i:c.i-c.j);
  const v=lines.reduce((s,l)=>s+Math.sign(d+l),0)/2;out[Math.round((1-v)*2)]+=c.p;}
 return out;
}
const advSection=$('advanced');
advSection.innerHTML='<div class="card"><h2>Silnik PRO+ — prognozy adaptacyjne</h2><p class="muted">Dane ESPN. Modele eksperymentalne, osobno od głównego silnika. Każdy parametr wybierany z wcześniejszych wyników; brak gwarancji trafienia.</p><div id="advMatch">Najpierw przeanalizuj mecz.</div></div><div class="card"><h3>Backtest PRO+ (walk-forward)</h3><div class="grid"><div><label>Rozgrywki</label><select id="advLeague"></select></div><div><label>Data końcowa</label><input id="advDate" type="date"></div><div><label>Okres oceny</label><select id="advDays"><option>30</option><option>60</option><option selected>90</option><option>180</option></select></div></div><button id="advRun" class="primary">Testuj modele i parametry</button><p class="muted" id="advStatus"></p><div id="advResults"></div></div>';
for(const [id,n] of Object.entries(espnLeagues))$('advLeague').add(new Option(n,id));
$('advDate').value=archiveToday();$('advDate').max=archiveToday();
function advancedClear(){const el=$('advMatch');if(el)el.textContent='Najpierw przeanalizuj mecz.';}
function advancedMatch(d,m){
 const el=$('advMatch'),league=$('espnLeague').value,cutoff=Math.min(d.fixture.kickoff,d.generatedAt||Date.now()/1000);
 $('advLeague').value=league;
 const H=d.historyH||[],A=d.historyA||[],data=d.strengthHistory||d.modelHistory||[];
 const debug=new URLSearchParams(location.search).get('diagnostics')==='1';
 const r=debug?advTrain(data,cutoff,league,d.fixture):{st:strengthWalk(data,cutoff,strengthCups.has(league)),historyN:data.length,selected:null},f=r.selected;
 let html='<h3>'+esc(d.fixture.home)+' – '+esc(d.fixture.away)+'</h3>';
 const coverage=(rows,k)=>rows.filter(x=>Number.isFinite(x.own?.[k])&&Number.isFinite(x.opp?.[k])).length;
 html+='<h3>Jakość danych (liczby obserwacji, nie szansa trafienia)</h3><div class="grid">'+metric('Historia H / A',H.length+' / '+A.length)+metric('Mecze ligowe w zbiorze',String(r.historyN))+metric('Pełne statystyki',d.covered+' / '+d.requested)+metric('xG H / A',coverage(H,'expected_goals')+' / '+coverage(A,'expected_goals'))+metric('Potwierdzone czasy goli',H.filter(x=>Array.isArray(x.goalTimeline)).length+' / '+A.filter(x=>Array.isArray(x.goalTimeline)).length)+'</div>';
 html+='<div class="card"><h3>Odpoczynek i obciążenie</h3>';
 for(const [side,label] of [['home','H'],['away','A']]){const rows=d.rest?.[side]||[],t=d.fixture.kickoff;
  html+=pair(label+' — dni od ostatniego meczu',rows.length?fmt((t-rows[0])/86400):'—')+pair(label+' — mecze w ostatnich 7 / 14 dniach',rows.length?rows.filter(v=>t-v<=7*86400).length+' / '+rows.filter(v=>t-v<=14*86400).length:'—');}
 html+='<p class="muted">Tylko spotkania z pobranych rozgrywek. Odpoczynek jest statystyką opisową; eksperymentalny model ML wykorzystuje go w diagnostyce. Mecze poza zakresem źródła mogą być pominięte.</p></div>';
 html+='<h3>Forma 5 / 10 / 20 meczów</h3><div class="tablewrap"><table><tr><th>Drużyna</th><th>Mecze</th><th>Zdobyte</th><th>Stracone</th><th>Punkty/mecz</th></tr>';
 for(const [label,id] of [['H',d.fixture.homeId],['A',d.fixture.awayId]])for(const n of [5,10,20]){
  const rows=strengthTeam(r.st,id).rows.slice(0,n);html+='<tr><td>'+label+'</td><td>'+rows.length+' / '+n+'</td><td>'+fmt(advMean(rows.map(x=>x.gf)))+'</td><td>'+fmt(advMean(rows.map(x=>x.ga)))+'</td><td>'+fmt(advMean(rows.map(x=>x.gf>x.ga?3:x.gf===x.ga?1:0)))+'</td></tr>';}
 html+='</table></div>';
 if(f){
  html+='<h3>Porównanie modeli 1X2</h3><div class="tablewrap"><table><tr><th>Model</th><th>1</th><th>X</th><th>2</th></tr>'+advKeys.map(k=>'<tr><td>'+advNames[k]+'</td>'+[0,1,2].map(i=>'<td>'+(f.p[k]?pct(f.p[k][i]):'—')+'</td>').join('')+'</tr>').join('')+'</table></div>';
  html+='<p class="muted">Automatyczny dobór: '+(f.ready?'na podstawie wcześniejszego log loss dokładnego wyniku':'ustawienia startowe; za mało prób do strojenia')+'. Maks. '+f.g.n+' meczów, półtrwanie '+f.g.half+', regresja '+f.g.s+', próba strojenia '+f.n+'. ML: '+f.learned+' wcześniejszych prognoz (minimum 60).</p>';
  html+='<div class="grid">'+metric('λ H (adaptacyjna)',fmt(f.lh))+metric('λ A (adaptacyjna)',fmt(f.la))+metric('Wspólny składnik Poisson',fmt(f.c))+'</div>';
  const interval=p=>{let z=0,l=null,u=p.length-1;for(let i=0;i<p.length;i++){z+=p[i];if(l===null&&z>=.05)l=i;if(z>=.95){u=i;break;}}return (l??0)+'–'+u;};
  html+=pair('Bayes — 90% przedział predykcyjny H',interval(f.ph))+pair('Bayes — 90% przedział predykcyjny A',interval(f.pa));
  html+='<p class="muted">Gamma–Poisson: przybliżona niepewność intensywności z efektywnej próby. Dwuwymiarowy Poisson: wspólna nieujemna składowa szacowana z wcześniejszych reszt (minimum 40). Wagi mieszanki 1X2 z wcześniejszych błędów; nie są wagami rozkładu dokładnego wyniku.</p>'+f.blend.map(x=>pair(advNames[x.key],pct(x.w))).join('');
 }else if(debug)html+='<div class="notice">Za mało historii dla adaptacyjnego silnika (minimum 20 wyników odniesienia i 5 na drużynę). Główne prognozy pozostają dostępne.</div>';
 const lh=f?.lh??m.lh,la=f?.la??m.la,cells=f?advJoint(lh,la,f.c):m.cells,prob=fn=>cells.reduce((s,x)=>s+(fn(x)?x.p:0),0);
 html+='<div class="card"><h3>Rozkład wyniku i dodatkowe rynki</h3>'+pair('Czyste konto H',pct(prob(x=>x.j===0)))+pair('Czyste konto A',pct(prob(x=>x.i===0)))+pair('H wygrywa bez straty',pct(prob(x=>x.i>0&&x.j===0)))+pair('A wygrywa bez straty',pct(prob(x=>x.j>0&&x.i===0)))+pair('BTTS',pct(prob(x=>x.i>0&&x.j>0)))+pair('Over 2,5',pct(prob(x=>x.i+x.j>2.5)))+'<h4>Najczęstsze wyniki</h4>'+cells.slice().sort((a,b)=>b.p-a.p).slice(0,8).map(x=>pair(x.i+':'+x.j,pct(x.p))).join('')+'<div class="grid"><div><label>Handicap azjatycki (90 minut)</label><input id="advHandicap" type="number" step=".25" min="-10" max="10" value="-0.25"></div><div><label>Drużyna</label><select id="advSide"><option value="H">Home</option><option value="A">Away</option></select></div></div><div id="advAsianResult"></div></div>';
 const tl=advTimeline(H,A,lh,la);
 html+='<div class="card"><h3>Markov — minuty bramek i przebieg meczu</h3>';
 if(tl){
  html+=pair('Pierwszy gol H',pct(tl.first[0]))+pair('Pierwszy gol A',pct(tl.first[1]))+pair('Brak gola',pct(tl.no))+'<div class="tablewrap"><table><tr><th>Minuty</th><th>Pierwszy gol</th><th>Dowolny gol</th><th>Ocz. H</th><th>Ocz. A</th></tr>'+tl.firstBins.map((p,i)=>'<tr><td>'+(i*15+1)+'–'+(i*15+15)+'</td><td>'+pct(p)+'</td><td>'+pct(tl.any[i])+'</td><td>'+fmt(tl.goals[i][0])+'</td><td>'+fmt(tl.goals[i][1])+'</td></tr>').join('')+'</table></div>';
  html+=pair('1X2 do przerwy',tl.half.map(pct).join(' / '))+pair('1X2 po 90 minutach',tl.full.map(pct).join(' / '))+'<p class="muted">Minuty doliczone grupowane przy 45/90. Przybliżony łańcuch Markowa: maksymalnie jeden gol w kroku 1 minuty, intensywność zależna od prowadzenia/remisu/przegrywania. Próba '+tl.nH+' / '+tl.nA+' z wynikiem zrekoncyliowanym z ESPN. Bez modelowania czerwonych kartek.</p>';
 }else{
  const sum=lh+la,no=Math.exp(-sum);html+='<p class="muted">Brak minimum trzech kompletnych osi czasu na drużynę. Poniżej tylko model jednorodnej intensywności (bez informacji o rzeczywistych minutach).</p>'+pair('Pierwszy gol H',pct(sum?(1-no)*lh/sum:0))+pair('Pierwszy gol A',pct(sum?(1-no)*la/sum:0))+pair('Brak gola',pct(no));
 }
 html+='</div>';
 el.innerHTML=html;
 function handicap(){const line=Number($('advHandicap').value),v=$('advHandicap').value!==''?advAsian(cells,line,$('advSide').value):null;$('advAsianResult').innerHTML=v?['Pełna wygrana','Połowa wygranej','Zwrot','Połowa przegranej','Pełna przegrana'].map((k,i)=>pair(k,pct(v[i]))).join(''):'Podaj linię co 0,25.';}
 $('advHandicap').oninput=handicap;$('advSide').onchange=handicap;handicap();
 try{advPlayerPanel(d,r.st);}catch(e){console.warn('Porównanie zawodników',e.message);}
}
$('advRun').onclick=async()=>{
 const b=$('advRun'),out=$('advResults'),status=$('advStatus');b.disabled=true;out.replaceChildren();status.textContent='Pobieranie historii ESPN…';
 try{
  const league=$('advLeague').value,date=$('advDate').value,days=Number($('advDays').value);
  if(!date||date>archiveToday())throw Error('Wybierz prawidłową datę.');
  const d=await callApi('strength/history',{league,date});
  status.textContent='Obliczanie prognoz chronologicznych…';await new Promise(r=>setTimeout(r,20));
  const x=advTrain(d.history,d.cutoff,league,null,d.cutoff-days*86400);
  const n=x.metrics.ensemble.n;status.textContent='Historia: '+x.historyN+' • wspólna próba oceny: '+n;
  if(!n){out.textContent='Za mało danych po okresie rozgrzewki modeli. Wydłuż okres lub wybierz ligę.';return;}
  out.innerHTML=advKeys.map(k=>{const m=x.metrics[k];return '<div class="card"><h3>'+advNames[k]+'</h3><div class="grid">'+metric('Trafność',pct(m.hit/n))+metric('Brier',(m.brier/n).toFixed(4))+metric('Log loss',(m.loss/n).toFixed(4))+'</div></div>';}).join('')+'<h3>Kalibracja Ensemble (najbardziej prawdopodobny wynik)</h3><div class="tablewrap"><table><tr><th>Przedział</th><th>n</th><th>Śr. prognoza</th><th>Trafienia</th></tr>'+x.metrics.ensemble.bins.map((b,i)=>'<tr><td>'+i*20+'–'+(i+1)*20+'%</td><td>'+b.n+'</td><td>'+(b.n?pct(b.sum/b.n):'—')+'</td><td>'+(b.n?pct(b.hit/b.n):'—')+'</td></tr>').join('')+'</table></div><p class="muted">Wszystkie modele na tych samych meczach. Trening tylko po 3 h od rozpoczęcia wcześniejszych meczów. Ustawienia strojenia, uczenie ML i wagi zespołu nie wykorzystują wyniku ocenianego meczu. To test retrospektywny, nie gwarancja.</p>';
 }catch(e){status.textContent=e.message;}finally{b.disabled=false;}
};


function advPlayerPanel(d,st){
 const root=document.createElement('div');root.className='card';root.id='advPlayers';
 const all=(d.players?.teams||[]).flatMap(t=>(t.players||[]).filter(p=>p.history?.length).map(p=>({...p,team:t.name,key:t.id+':'+p.id})));
 root.innerHTML='<h3>Piłkarze PRO — porównanie i ranking</h3><div class="grid"><div><label>Zawodnik 1</label><select id="advP1"></select></div><div><label>Zawodnik 2</label><select id="advP2"></select></div><div><label>Statystyka</label><select id="advPKey"></select></div><div><label>Ostatnie występy</label><select id="advPN"><option>5</option><option selected>10</option><option>20</option><option>30</option></select></div></div><div id="advPOut"></div><h4>Raport nieobecności ESPN</h4><div id="advAbsences"></div>';
 $('advMatch').append(root);
 for(const p of all)for(const id of ['advP1','advP2'])$(id).add(new Option(p.name+' · '+p.team,p.key));
 if(all.length>1)$('advP2').selectedIndex=1;
 for(const [k,n] of playerMarkets)$('advPKey').add(new Option(n,k));$('advPKey').value='shots';
 const injury=d.players?.injuries||[];
 $('advAbsences').innerHTML=injury.length?injury.map(x=>pair(esc(x.name),esc(x.status))).join(''):'<p class="muted">ESPN nie przekazało jednoznacznego raportu nieobecności dla tego meczu. Brak raportu nie oznacza braku kontuzji. Historyczne składy są dostępne w zakładce Zawodnicy.</p>';
 function draw(){
  const key=$('advPKey').value,n=Number($('advPN').value),picked=[$('advP1').value,$('advP2').value].map(k=>all.find(p=>p.key===k));
  const summary=(rows,k)=>{const a=rows.map(r=>r.stats?.[k]).filter(Number.isFinite);return {n:a.length,mean:advMean(a)};};
  const cell=(rows)=>{const s=summary(rows,key);return s.n?fmt(s.mean)+' (n='+s.n+')':'—';};
  const opp=(row)=>{const pr=st.byId.get(String(row.id));return pr?(row.venue==='H'?pr.a:row.venue==='A'?pr.h:null):null;};
  let html='<div class="tablewrap"><table><tr><th>Metryka</th>'+picked.map(p=>'<th>'+esc(p?.name||'—')+'</th>').join('')+'</tr>';
  const rows=picked.map(p=>p?.history.slice(0,n)||[]);
  const tr=(label,fn)=>'<tr><td>'+label+'</td>'+rows.map(r=>'<td>'+fn(r)+'</td>').join('')+'</tr>';
  html+=tr('Średnia / występ',r=>cell(r))+tr('Ostatnie 5',r=>cell(r.slice(0,5)))+tr('Śr. gdy w pierwszym składzie',r=>cell(r.filter(x=>x.starter===true)))+tr('Śr. z ławki',r=>cell(r.filter(x=>x.starter===false)))+tr('Minuty (średnia, tylko znane)',r=>{const x=summary(r,'minutes');return x.n?fmt(x.mean)+' (n='+x.n+')':'—';})+tr('Silniejsi rywale (Elo ≥ 1550)',r=>cell(r.filter(x=>{const a=opp(x);return a&&a.n>=5&&a.rating>=1550;})))+tr('Słabsi rywale (Elo ≤ 1450)',r=>cell(r.filter(x=>{const a=opp(x);return a&&a.n>=5&&a.rating<=1450;})))+tr('Szansa na ≥1 gola',r=>{const p=playerPredict(r,'goals');return p?pct(1-(p.p[0]||0)):'—';})+tr('Szansa na ≥1 asystę',r=>{const p=playerPredict(r,'assists');return p?pct(1-(p.p[0]||0)):'—';})+'</table></div>';
  html+='<h4>Korelacje w historii występów</h4>';
  for(let i=0;i<rows.length;i++){
   const r=rows[i].map(x=>[x.stats?.[key],x.stats?.minutes]).filter(x=>x.every(Number.isFinite));
   let corr=null;
   if(r.length>=5){const x=advMean(r.map(x=>x[0])),y=advMean(r.map(x=>x[1]));let a=0,b=0,c=0;for(const [v,w] of r){a+=(v-x)*(w-y);b+=(v-x)**2;c+=(w-y)**2;}if(b*c>0)corr=a/Math.sqrt(b*c);}
   html+=pair(esc(picked[i]?.name||'—')+' · statystyka vs minuty',corr===null?'—':fmt(corr)+' (n='+r.length+')');
  }
  const rank=all.map(p=>({p,s:summary(p.history.slice(0,n),key)})).filter(x=>x.s.n>=3).sort((a,b)=>b.s.mean-a.s.mean).slice(0,15);
  html+='<h4>Ranking formy obu drużyn</h4><div class="tablewrap"><table><tr><th>Zawodnik</th><th>Drużyna</th><th>Średnia</th><th>n</th></tr>'+rank.map(x=>'<tr><td>'+esc(x.p.name)+'</td><td>'+esc(x.p.team)+'</td><td>'+fmt(x.s.mean)+'</td><td>'+x.s.n+'</td></tr>').join('')+'</table></div><p class="muted">Rankingi na występ, nie ocena wartości zawodnika. Elo rywala sprzed historycznego spotkania; próg opisowy. Prognozy goli i asyst warunkowe na udział w meczu. Korelacje nie oznaczają związku przyczynowego.</p>';
  $('advPOut').innerHTML=html;
 }
 for(const id of ['advP1','advP2','advPKey','advPN'])$(id).onchange=draw;draw();
}
