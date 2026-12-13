
/* Additional walk-forward market tests. Historical data, never retrospective lineup forecasts. */
const mtMarkets=[
 ['1x2','1X2 — zwycięstwo / remis'],
 ['goals','Gole — Over/Under'],['btts','BTTS — obie drużyny strzelą'],['score','Dokładny wynik'],
 ['htft','HT/FT — połowa / mecz'],['ht','1X2 do przerwy'],['second','1X2 II połowy'],
 ['h1goals','Gole I połowy — Over/Under'],['h2goals','Gole II połowy — Over/Under'],
 ['h1btts','BTTS I połowy'],['h2btts','BTTS II połowy'],
 ['corners','Rzuty rożne — suma'],['cards','Żółte kartki — suma'],['shots','Strzały — suma'],
 ...playerMarkets.map(([k,name])=>['player:'+k,'Zawodnicy — '+name])
];
const mtCounts={corners:['Corner Kicks','cf','ca',8.5],cards:['Yellow Cards','yf','ya',3.5],shots:['Total Shots','sf','sa',20.5]};
const mtBar=document.createElement('div');mtBar.className='grid';mtBar.style.marginTop='12px';
mtBar.innerHTML='<div><label>Testowany rynek</label><select id="mtMarket"></select></div><div id="mtLineWrap"><label>Linia (np. 2,5)</label><input id="mtLine" type="number" min="0.5" max="199.5" step="1" value="2.5"></div><div><label>Minimum wcześniejszych obserwacji</label><select id="mtMin"><option>3</option><option selected>5</option><option>8</option><option>10</option></select></div><div><label>Zakres szczegółowych danych ESPN</label><select id="mtLimit"><option value="60">60 najnowszych meczów</option><option value="120" selected>120 najnowszych meczów</option><option value="240">240 najnowszych meczów</option></select></div>';
$('proRun').before(mtBar);
for(const [k,n] of mtMarkets)$('mtMarket').add(new Option(n,k));
function mtMarketChanged(){
 const k=$('mtMarket').value,player=k.startsWith('player:');
 const line=player?playerMarkets.find(x=>x[0]===k.slice(7))?.[2]?.[0]:mtCounts[k]?.[3]??(k==='goals'?2.5:.5);
 $('mtLine').value=line??.5;$('mtLineWrap').style.display=player||mtCounts[k]||['goals','h1goals','h2goals'].includes(k)?'':'none';
}
$('mtMarket').onchange=mtMarketChanged;mtMarketChanged();
const mtLabel=(h,a)=>h>a?'1':h<a?'2':'X';
const mtBinary=(p,actual)=>({prob:actual?p:1-p,hit:(p>=.5)===actual,confidence:Math.max(p,1-p),brier:2*(p-Number(actual))**2});
function mtCategorical(p,actual){
 const entries=Object.entries(p);if(!entries.length)return null;
 const sum=entries.reduce((s,[,v])=>s+v,0);if(!Number.isFinite(sum)||sum<=0||Math.abs(sum-1)>1e-5)return null;
 const best=entries.reduce((a,b)=>a[1]>=b[1]?a:b);
 const q=(p[actual]??0)/sum;
 return {prob:q,hit:best[0]===actual,confidence:best[1]/sum,brier:entries.reduce((s,[,v])=>s+(v/sum)**2,0)-2*q+1};
}
function mtAppend(out,model,score){
 if(!score||!Number.isFinite(score.prob)||score.prob< -1e-8||score.prob>1+1e-8||!Number.isFinite(score.brier))return;
 (out[model]??=[]).push({...score,prob:Math.max(0,Math.min(1,score.prob))});
}
function mtScoreModels(p,x,key,line){
 const lh=p.detail.lh,la=p.detail.la,rho=p.detail.rho;
 if(!Number.isFinite(rho))return null;
 const hp=poisson(lh),ap=poisson(la),cells=[],dc=[];
 let mass=0;
 for(let h=0;h<hp.length;h++)for(let a=0;a<ap.length;a++){
  const v=hp[h]*ap[a],w=v*proTau(h,a,lh,la,rho);
  cells.push([h,a,v]);dc.push([h,a,w]);mass+=w;
 }
 if(!(mass>0))return null;
 const evaluate=(rows,z)=>{
  if(key==='score')return mtCategorical(Object.fromEntries(rows.map(([h,a,v])=>[h+':'+a,v/z])),x.hg+':'+x.ag);
  const event=(h,a)=>key==='btts'?h>0&&a>0:h+a>line;
  return mtBinary(Math.max(0,Math.min(1,rows.reduce((s,[h,a,v])=>s+(event(h,a)?v/z:0),0))),event(x.hg,x.ag));
 };
 return {'Poisson':evaluate(cells,1),'Dixon-Coles':evaluate(dc,mass)};
}
function mtHalfRows(x,side){
 if(!Array.isArray(x.ht)||x.ht.length!==2||!x.ht.every((v,i)=>Number.isInteger(v)&&v>=0&&v<=[x.hg,x.ag][i]))return null;
 const h={'Goals':x.hg,'Goals 1H':x.ht[0],'Goals 2H':x.hg-x.ht[0]},a={'Goals':x.ag,'Goals 1H':x.ht[1],'Goals 2H':x.ag-x.ht[1]};
 return side==='H'?{own:h,opp:a}:{own:a,opp:h};
}
function mtHalfTest(history,cutoff,from,key,line,min){
 const out={},prior=[],teams=new Map(),pending=[];let head=0,n=0,eligible=0;
 const split={home:{first:0,total:0},away:{first:0,total:0}};
 let halfN=0;const actualCounts={};
 function actual(x){
  const h=mtHalfRows(x,'H');if(!h)return null;
  const i=x.ht[0],j=x.ht[1],a=x.hg-i,b=x.ag-j;
  if(key==='htft')return mtLabel(i,j)+'/'+mtLabel(x.hg,x.ag);
  if(key==='ht')return mtLabel(i,j);if(key==='second')return mtLabel(a,b);
  if(key==='h1goals')return i+j>line;if(key==='h2goals')return a+b>line;
  if(key==='h1btts')return i>0&&j>0;return a>0&&b>0;
 }
 function flush(t){while(head<pending.length&&pending[head].t+10800<=t){
  const x=pending[head++];prior.push(x);
  for(const [id,side] of [[x.h,'H'],[x.a,'A']]){
   const r=mtHalfRows(x,side),list=teams.get(id)||[];
   list.unshift({v:side,gf:side==='H'?x.hg:x.ag,ga:side==='H'?x.ag:x.hg,xg:null,xa:null,half:r});teams.set(id,list);
  }
  if(mtHalfRows(x,'H')){halfN++;split.home.first+=x.ht[0];split.home.total+=x.hg;split.away.first+=x.ht[1];split.away.total+=x.ag;const a=actual(x);actualCounts[a]=(actualCounts[a]||0)+1;}
 }}
 for(const x of history){
  flush(x.t);
  if(x.t>=from&&x.t+10800<=cutoff){
   eligible++;
   const a=actual(x),H=(teams.get(x.h)||[]).slice(0,10),A=(teams.get(x.a)||[]).slice(0,10);
   if(a!==null&&prior.length>=50&&H.filter(v=>v.half).length>=min&&A.filter(v=>v.half).length>=min&&halfN>=20){
    try{
     const bh=prior.reduce((s,v)=>s+v.hg,0)/prior.length,ba=prior.reduce((s,v)=>s+v.ag,0)/prior.length;
     const m=make(H,A,{bh,ba,w:0,half:8,s:3});
     const h=renderHalves({historyH:H.map(v=>v.half).filter(Boolean),historyA:A.map(v=>v.half).filter(Boolean),halfLeague:{n:halfN,sides:split}},m,8,false);
     if(h){
      let pred,base;
      if(['htft','ht','second'].includes(key)){
       const keys=key==='htft'?proKeys.flatMap(i=>proKeys.map(j=>i+'/'+j)):proKeys;
       pred=mtCategorical(h[key],a);base=mtCategorical(Object.fromEntries(keys.map(k=>[k,((actualCounts[k]||0)+1)/(halfN+keys.length)])),a);
      }else{
       const p=h.probs[key==='h1goals'?'h1over'+Math.floor(line):key==='h2goals'?'h2over'+Math.floor(line):key==='h1btts'?'btts1':'btts2'];
       pred=mtBinary(p,a);base=mtBinary(((actualCounts.true||0)+1)/(halfN+2),a);
      }
      if(pred&&base&&[pred,base].every(v=>Number.isFinite(v.prob)&&Number.isFinite(v.brier))){mtAppend(out,'Poisson + stan HT',pred);mtAppend(out,'Częstość historyczna ligi',base);n++;}
     }
    }catch(e){}
   }
  }
  pending.push(x);
 }
 return {out,n,eligible};
}
function mtTeamTest(history,details,cutoff,from,key,line,min){
 const out={},teams=new Map(),pending=[];let head=0,n=0,eligible=0,observed=0;
 const [name,kf,ka]=mtCounts[key],priorTotals=[];
 function values(x){
  const s=details.get(String(x.id))?.stats;
  const h=s?.[x.h]?.[name],a=s?.[x.a]?.[name];
  return [h,a].every(v=>Number.isInteger(v)&&v>=0)?[h,a]:null;
 }
 function flush(t){while(head<pending.length&&pending[head].t+10800<=t){
  const x=pending[head++],v=values(x);if(v)priorTotals.push(v[0]+v[1]);
  for(const [id,side] of [[x.h,0],[x.a,1]]){
   const list=teams.get(id)||[];list.unshift({[kf]:v?v[side]:null,[ka]:v?v[1-side]:null});teams.set(id,list);
  }
 }}
 for(const x of history){
  flush(x.t);
  if(x.t>=from&&x.t+10800<=cutoff){eligible++;
   const v=values(x);if(v){observed++;
    const H=(teams.get(x.h)||[]).slice(0,10),A=(teams.get(x.a)||[]).slice(0,10);
    if(Math.min(stat(H,kf).n,stat(H,ka).n,stat(A,kf).n,stat(A,ka).n)>=min&&priorTotals.length>=10){
     try{
      const h=countDist(H,A,kf,ka),a=countDist(A,H,kf,ka),actual=v[0]+v[1]>line;
      const p=conv(h.p,a.p).reduce((s,v,i)=>s+(i>line?v:0),0);
      const q=poisson(h.mu+a.mu).reduce((s,v,i)=>s+(i>line?v:0),0);
      const base=(priorTotals.filter(v=>v>line).length+1)/(priorTotals.length+2);
      if([p,q,base].every(Number.isFinite)){mtAppend(out,'Poisson',mtBinary(q,actual));mtAppend(out,'Poisson / ujemny dwumianowy',mtBinary(p,actual));mtAppend(out,'Częstość historyczna ligi',mtBinary(base,actual));n++;}
     }catch(e){}
    }
   }
  }
  pending.push(x);
 }
 return {out,n,eligible,observed};
}
function mtPlayerTest(history,details,cutoff,from,key,line,min){
 const out={},players=new Map(),pending=[];let head=0,n=0,eligible=0,observed=0;
 function participants(x){const p=details.get(String(x.id))?.players||{};return [x.h,x.a].flatMap(t=>(p[t]||[]).map(v=>({...v,team:t})));}
 function flush(t){while(head<pending.length&&pending[head].t+10800<=t){
  const x=pending[head++];for(const p of participants(x)){const id=p.team+':'+p.id,list=players.get(id)||[];list.unshift({stats:p.stats});players.set(id,list);}
 }}
 for(const x of history){
  flush(x.t);
  if(x.t>=from&&x.t+10800<=cutoff){eligible++;
   for(const p of participants(x)){
    const value=p.stats?.[key];if(!Number.isInteger(value)||value<0)continue;observed++;
    const rows=(players.get(p.team+':'+p.id)||[]).slice(0,10);
    const pred=playerPredict(rows,key);if(!pred||pred.n<min)continue;
    const over=pred.p.reduce((s,v,i)=>s+(i>line?v:0),0),q=poisson(pred.mu).reduce((s,v,i)=>s+(i>line?v:0),0);
    const base=(pred.empirical.filter(v=>v>line).length+1)/(pred.n+2),actual=value>line;
    if([over,q,base].every(Number.isFinite)){mtAppend(out,'Model zawodnika (bez korekty rywala)',mtBinary(over,actual));mtAppend(out,'Poisson',mtBinary(q,actual));mtAppend(out,'Częstość historyczna zawodnika',mtBinary(base,actual));n++;}
   }
  }
  pending.push(x);
 }
 return {out,n,eligible,observed};
}
function mtSummary(rows){
 const n=rows.length;if(!n)return null;
 const mean=fn=>rows.reduce((s,r)=>s+fn(r),0)/n;
 return {n,hit:mean(r=>Number(r.hit)),confidence:mean(r=>r.confidence),brier:mean(r=>r.brier),log:mean(r=>-Math.log(Math.max(1e-15,r.prob)))};
}
function mtRender(result,label,note){
 const output=$('proResults'),n=result.n;
 if(!n){output.innerHTML='<div class="card"><h3>'+esc(label)+'</h3><p>Za mało danych z ESPN do rzetelnej oceny wybranego rynku.</p><p class="muted">'+esc(note)+'</p></div>';return;}
 const scores=Object.entries(result.out).map(([name,rows])=>({name,...mtSummary(rows)})).filter(x=>x.n===n).sort((a,b)=>a.log-b.log);
 if(!scores.length){output.textContent='Brak wspólnej próby modeli.';return;}
 output.innerHTML='<div class="card"><h3>'+esc(label)+'</h3><p class="muted">'+esc(note)+'</p><p>Najniższy log loss w tej próbie: <b>'+esc(scores[0].name)+'</b>. '+(n<50?'Mała próba — wynik niestabilny.':'')+'</p></div>'+scores.map(x=>'<div class="card"><h3>'+esc(x.name)+'</h3><div class="grid">'+metric('Próba',String(x.n))+metric('Trafność',pct(x.hit))+metric('Średnia szansa',pct(x.confidence))+metric('Brier',x.brier.toFixed(4))+metric('Log loss',x.log.toFixed(4))+'</div></div>').join('')+'<div class="card"><p class="muted">Trafność: wybór zdarzenia o najwyższym prawdopodobieństwie (Over/Under: próg 50%). Brier i log loss: mniej = lepiej. Porównuj wyłącznie wyniki w obrębie tego samego rynku. Test retrospektywny, nie archiwum rzeczywistych predykcji. Nie jest miarą zysku.</p></div>';
}
async function mtRun(){
 const key=$('mtMarket').value;
 if(key==='1x2'){await proTest();return;}
 if(proBusy)return;proBusy=true;$('proRun').disabled=true;$('proResults').replaceChildren();$('proStatus').textContent='Pobieranie historii ESPN…';
 const controls=['mtMarket','mtLine','mtMin','mtLimit','proLeague','proDate','proDays'];
 for(const id of controls)$(id).disabled=true;
 try{
  const date=$('proDate').value,league=$('proLeague').value,days=Number($('proDays').value),line=Number($('mtLine').value),min=Number($('mtMin').value);
  if(!date||date>archiveToday())throw Error('Wybierz prawidłową datę.');
  const isLine=key.startsWith('player:')||mtCounts[key]||['goals','h1goals','h2goals'].includes(key);
  if(isLine&&(!Number.isFinite(line)||line<.5||line>199.5||!Number.isInteger(line-.5)))throw Error('Linia musi kończyć się na ,5.');
  if(['h1goals','h2goals'].includes(key)&&line>2.5)throw Error('Dostępne linie dla połów: 0,5; 1,5; 2,5.');
  const d=await callApi('model/history',{league,date}),from=d.cutoff-days*86400;
  const history=d.history.slice().sort((a,b)=>a.t-b.t||String(a.id).localeCompare(String(b.id)));
  const label=mtMarkets.find(x=>x[0]===key)[1]+(isLine?' '+playerNumber(line):'');
  let result,note='';
  if(['goals','btts','score'].includes(key)){
   const w=proWalk(history,d.cutoff,from),out={};let n=0;
   for(const r of w.results){if(Math.min(r.p.detail.nH,r.p.detail.nA)<min)continue;const q=mtScoreModels(r.p,r.x,key,line);if(q&&Object.values(q).every(v=>v&&Number.isFinite(v.prob)&&Number.isFinite(v.brier))){for(const [k,v] of Object.entries(q))mtAppend(out,k,v);n++;}}
   result={out,n,eligible:history.filter(x=>x.t>=from).length};note='Poisson i Dixon-Coles na wspólnych meczach. Elo nie prognozuje liczby goli ani dokładnego wyniku.';
  }else if(!mtCounts[key]&&!key.startsWith('player:')){
   result=mtHalfTest(history,d.cutoff,from,key,line,min);note='Model połów z korektą stanu HT vs historyczna częstość ligi. Tylko potwierdzone wyniki połów ESPN.';
  }else{
   const limit=Number($('mtLimit').value),subset=history.slice(-limit),details=new Map(),kind=key.startsWith('player:')?'player':'team';
   let failed=0;
   for(let i=0;i<subset.length;i+=12){
    $('proStatus').textContent='ESPN — szczegóły '+i+'/'+subset.length+' meczów…';
    try{const r=await callApi('model/details',{league,ids:subset.slice(i,i+12).map(x=>x.id).join(','),kind});for(const x of r.details)details.set(String(x.id),x);failed+=r.requested-r.received;}
    catch(e){failed+=subset.slice(i,i+12).length;}
   }
   const actualFrom=Math.max(from,subset[0]?.t??from);
   result=kind==='player'?mtPlayerTest(subset,details,d.cutoff,actualFrom,key.slice(7),line,min):mtTeamTest(subset,details,d.cutoff,actualFrom,key,line,min);
   note='Szczegóły ESPN: '+details.size+'/'+subset.length+' pobranych meczów; '+failed+' niedostępnych. Limit '+limit+' najnowszych meczów obejmuje trening i ocenę. '+(kind==='player'?'Próba to występy zawodników, nie mecze. Warunkowo na faktycznie potwierdzonym występie, bez przewidywania składu i bez korekty rywala.':'Tylko kompletne statystyki obu drużyn.');
  }
  $('proStatus').textContent=history.length+' meczów w historii • '+result.eligible+' meczów w analizowanym zakresie • '+result.n+' wspólnych obserwacji'+(result.observed!==undefined?' • '+result.observed+' z dostępną statystyką':'')+'.';
  mtRender(result,label,note);
 }catch(e){$('proStatus').textContent='Test niedostępny: '+e.message;}
 finally{for(const id of controls)$(id).disabled=false;proBusy=false;$('proRun').disabled=false;}
}
$('proRun').onclick=mtRun;
