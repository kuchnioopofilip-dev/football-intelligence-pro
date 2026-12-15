
/* Comparison models with strictly chronological, shared evaluation samples.
   This module does not overwrite the primary predictions or frozen archive. */
const proKeys=['1','X','2'];
const proNames={poisson:'Poisson',dc:'Dixon-Coles',elo:'Elo–Davidson',ensemble:'Ensemble',calibrated:'Ensemble kalibrowany',baseline:'Częstość ligi'};
const proGrid=Array.from({length:31},(_,i)=>(i-15)/100);
const proTau=(h,a,lh,la,r)=>h===0&&a===0?1-lh*la*r:h===0&&a===1?1+lh*r:h===1&&a===0?1+la*r:h===1&&a===1?1-r:1;
function proValidRho(m,r){return [[0,0],[0,1],[1,0],[1,1]].every(([h,a])=>proTau(h,a,m.lh,m.la,r)>1e-8);}
function proDC(m,r){
    if(!proValidRho(m,r))return null;
    const scores=m.cells.map(x=>({i:x.i,j:x.j,p:x.p*proTau(x.i,x.j,m.lh,m.la,r)}));
    const total=scores.reduce((s,x)=>s+x.p,0);
    if(!(total>0&&Number.isFinite(total)))return null;
    const out={'1':0,'X':0,'2':0};let btts=0,over25=0;
    for(const x of scores){x.p/=total;out[x.i>x.j?'1':x.i===x.j?'X':'2']+=x.p;if(x.i>0&&x.j>0)btts+=x.p;if(x.i+x.j>2.5)over25+=x.p;}
    return {probs:out,btts,over25,scores:scores.sort((a,b)=>b.p-a.p).slice(0,8)};
}
function proRho(state,m){
    if(state.training.length<30)return null;
    let best=null,loss=Infinity;
    for(const rho of proGrid){
        if(!proValidRho(m,rho))continue;
        let l=10*rho*rho,valid=true;
        for(const x of state.training){
            if(!proValidRho(x,rho)){valid=false;break;}
            const t=proTau(x.hg,x.ag,x.lh,x.la,rho);l-=Math.log(t);
        }
        if(valid&&l<loss){loss=l;best=rho;}
    }
    return best;
}
const proComponents=['poisson','dc','elo'];
const proTemperatures=[.7,.85,1,1.15,1.3,1.5,1.75,2];
function proTemperature(p,t){
    const v=proKeys.map(k=>Math.max(1e-12,p[k])**(1/t)),z=v.reduce((a,b)=>a+b,0);
    return Object.fromEntries(proKeys.map((k,i)=>[k,v[i]/z]));
}
function proBlend(st,p){
    if(!p.dc)return null;
    const hist=st.blendHistory;
    // Exponential weighting of prior out-of-sample losses, shrunk toward equal weights.
    const n=hist.length;
    const weights=proComponents.map(k=>{
        const loss=hist.reduce((s,r)=>s-Math.log(Math.max(1e-12,r.p[k][r.actual])),0);
        return Math.exp(-Math.min(n,100)*loss/Math.max(1,n)*.12*n/(n+30));
    });
    const z=weights.reduce((a,b)=>a+b,0);
    const mix=Object.fromEntries(proKeys.map(k=>[k,proComponents.reduce((s,c,i)=>s+p[c][k]*(.1+.7*weights[i]/z),0)]));
    // Fit temperature only on earlier frozen blend forecasts, never on this event.
    let temperature=1,best=Infinity;
    if(st.calHistory.length>=40){
        for(const t of proTemperatures){
            const loss=st.calHistory.reduce((s,r)=>s-Math.log(Math.max(1e-12,proTemperature(r.mix,t)[r.actual])),0)+10*Math.log(t)**2;
            if(loss<best){best=loss;temperature=t;}
        }
    }
    return {mix,calibrated:proTemperature(mix,temperature),weights:Object.fromEntries(proComponents.map((k,i)=>[k,.1+.7*weights[i]/z])),temperature,n,calN:st.calHistory.length};
}
function proState(){return {teams:new Map(),ratings:new Map(),count:0,sumH:0,sumA:0,draws:0,homeWins:0,awayWins:0,training:[],blendHistory:[],calHistory:[]};}
function proTeam(st,id){return st.teams.get(id)||[];}
function proRating(st,id){return st.ratings.get(id)??1500;}
function proForecast(st,h,a){
    const H=proTeam(st,h),A=proTeam(st,a);
    if(st.count<50||H.length<5||A.length<5||st.sumH<=0||st.sumA<=0)return null;
    const m=make(H.slice(0,10),A.slice(0,10),{bh:st.sumH/st.count,ba:st.sumA/st.count,w:0,half:8,s:3});
    const p={'1':m.home,'X':m.draw,'2':m.away},rho=proRho(st,m);
    const dc=rho===null?null:proDC(m,rho);
    const rh=proRating(st,h),ra=proRating(st,a);
    // Davidson three-way extension; smoothed historical draw share, not fit on the test result.
    const draw=(st.draws+2)/(st.count+8);
    const nu=2*draw/(1-draw),w=10**((rh-ra+65)/400),d=nu*Math.sqrt(w),z=w+d+1;
    const forecast={poisson:p,dc:dc?.probs||null,elo:{'1':w/z,'X':d/z,'2':1/z},baseline:{'1':(st.homeWins+1)/(st.count+3),'X':(st.draws+1)/(st.count+3),'2':(st.awayWins+1)/(st.count+3)},detail:{rho,dc,lh:m.lh,la:m.la,eloH:rh,eloA:ra,nH:H.length,nA:A.length,leagueN:st.count,rhoN:st.training.length,draw}};
    const blend=proBlend(st,forecast);
    forecast.ensemble=blend?.mix||null;forecast.calibrated=blend?.calibrated||null;forecast.detail.blend=blend;
    return forecast;
}
function proObserve(st,x,p){
    const h=x.h,a=x.a,hg=x.hg,ag=x.ag;
    const rh=proRating(st,h),ra=proRating(st,a),expect=1/(1+10**((ra-rh-65)/400));
    const actual=hg>ag?1:hg===ag?.5:0;
    const change=20*(actual-expect);
    st.ratings.set(h,rh+change);st.ratings.set(a,ra-change);
    const H=proTeam(st,h),A=proTeam(st,a);
    st.teams.set(h,[{v:'H',gf:hg,ga:ag,xg:null,xa:null},...H]);
    st.teams.set(a,[{v:'A',gf:ag,ga:hg,xg:null,xa:null},...A]);
    st.count++;st.sumH+=hg;st.sumA+=ag;st.draws+=hg===ag?1:0;st.homeWins+=hg>ag?1:0;st.awayWins+=hg<ag?1:0;
    if(p?.detail?.blend){const actual=hg>ag?'1':hg===ag?'X':'2';st.blendHistory.push({p:Object.fromEntries(proComponents.map(k=>[k,p[k]])),actual});st.calHistory.push({mix:p.ensemble,actual});if(st.blendHistory.length>180)st.blendHistory.shift();if(st.calHistory.length>180)st.calHistory.shift();}
    if(p){st.training.push({lh:p.detail.lh,la:p.detail.la,hg,ag});if(st.training.length>250)st.training.shift();}
}
function proWalk(history,cutoff,evalFrom=Infinity,requireCalibration=false){
    const st=proState(),pending=[],seen=new Set(),results=[];
    const rows=(Array.isArray(history)?history:[]).filter(x=>x&&Number.isFinite(x.t)&&x.t+10800<=cutoff&&x.h&&x.a&&x.h!==x.a&&Number.isInteger(x.hg)&&x.hg>=0&&Number.isInteger(x.ag)&&x.ag>=0).sort((a,b)=>a.t-b.t||String(a.id).localeCompare(String(b.id)));
    let head=0;
    function flush(t){while(head<pending.length&&pending[head].x.t+10800<=t){const q=pending[head++];proObserve(st,q.x,q.p);}}
    for(const x of rows){
        if(seen.has(x.id))continue;seen.add(x.id);flush(x.t);
        let p=null;try{p=proForecast(st,x.h,x.a);}catch(e){}
        if(x.t>=evalFrom&&p&&p.dc&&(!requireCalibration||p.detail.blend?.calN>=40))results.push({x,p,actual:x.hg>x.ag?'1':x.hg===x.ag?'X':'2'});
        pending.push({x,p});
    }
    flush(cutoff);
    return {st,results,loaded:seen.size};
}
function proMetrics(results,key){
    const n=results.length;if(!n)return null;
    let brier=0,log=0,hits=0,confidence=0;
    for(const r of results){
        const p=r.p[key],best=proKeys.reduce((a,k)=>p[k]>p[a]?k:a,proKeys[0]);
        hits+=best===r.actual?1:0;confidence+=p[best];
        brier+=proKeys.reduce((s,k)=>s+(p[k]-(k===r.actual?1:0))**2,0);
        log-=Math.log(Math.max(1e-15,p[r.actual]));
    }
    return {n,brier:brier/n,log:log/n,hit:hits/n,confidence:confidence/n};
}
const proSection=$('models');
proSection.innerHTML='<div class="card"><h2>Modele PRO</h2><p class="muted">Porównanie niezależnych modeli bramkowych i rankingu siły. Modele porównawcze; główna analiza korzysta niezależnie z korekty SOS, gdy dostępna. Zapisane wcześniejsze prognozy pozostają bez zmian.</p><div id="proMatch"></div></div><div class="card"><h3>Test historyczny — walk-forward</h3><p class="muted">Każdy mecz prognozowany na podstawie wcześniejszych wyników ESPN. Minimum 50 meczów ligi, 5 na każdą drużynę, 30 wcześniejszych prognoz do dopasowania Dixon-Coles oraz 40 prognoz mieszanki przed oceną kalibracji. Wszystkie modele oceniane na identycznych meczach.</p><div class="grid"><div><label>Liga</label><select id="proLeague"></select></div><div><label>Data końcowa</label><input id="proDate" type="date"></div><div><label>Okres oceny</label><select id="proDays"><option value="30">30 dni</option><option value="60">60 dni</option><option value="90" selected>90 dni</option><option value="180">180 dni</option></select></div></div><button id="proRun" class="primary">Uruchom test historyczny</button><p class="muted" id="proStatus" role="status"></p></div><div id="proResults"></div>';
for(const [id,n] of Object.entries(espnLeagues))$('proLeague').add(new Option(n,id));
$('proDate').value=archiveToday();$('proDate').max=archiveToday();
function proMatchRender(){
    const out=$('proMatch'),d=espnReport;out.replaceChildren();
    if(!d?.modelHistory?.length||!d.fixture?.homeId){out.textContent='Wybierz mecz i uruchom analizę, aby porównać modele.';return;}
    try{
        const cut=Math.min(d.fixture.kickoff,d.generatedAt);
        const w=proWalk(d.modelHistory,cut),p=proForecast(w.st,d.fixture.homeId,d.fixture.awayId);
        if(!p){out.textContent='Za mało wcześniejszych wyników do porównania modeli.';return;}
        const q=p.detail;
        let html='<h3>'+esc(d.fixture.home)+' – '+esc(d.fixture.away)+'</h3><div class="grid">'+metric('Elo gospodarzy',String(Math.round(q.eloH)))+metric('Elo gości',String(Math.round(q.eloA)))+metric('Rho Dixon-Coles',q.rho===null?'Brak próby':q.rho.toFixed(2))+'</div>';
        html+='<div class="tablewrap"><table><tr><th>Model</th><th>1</th><th>X</th><th>2</th></tr>'+Object.keys(proNames).map(k=>'<tr><td>'+proNames[k]+'</td>'+proKeys.map(x=>'<td>'+(p[k]?pct(p[k][x]):'—')+'</td>').join('')+'</tr>').join('')+'</table></div>';
        if(q.blend)html+='<h3>Ensemble i kalibracja 1X2</h3>'+Object.entries(q.blend.weights).map(([k,v])=>pair(proNames[k],pct(v))).join('')+pair('Temperatura',q.blend.temperature.toFixed(2))+pair('Próba wag / kalibracji',q.blend.n+' / '+q.blend.calN)+'<p class="muted">Wagi wynikają z wcześniejszych błędów log loss. Kalibracja temperatury działa po 40 rozliczonych prognozach mieszanki. Wcześniej T=1. Nie jest to gwarancja poprawy.</p>';
        if(q.dc)html+='<h4>Dixon-Coles — najczęstsze wyniki</h4>'+q.dc.scores.map(x=>pair(x.i+':'+x.j,pct(x.p))).join('')+pair('BTTS',pct(q.dc.btts))+pair('Over 2,5',pct(q.dc.over25));
        const pool=[p.poisson,p.dc,p.elo].filter(Boolean),spread=Math.max(...proKeys.map(k=>Math.max(...pool.map(x=>x[k]))-Math.min(...pool.map(x=>x[k]))));
        html+='<h3>Jakość dostępnych danych</h3><div class="grid">'+metric('Próba drużyn',Math.min(q.nH,10)+' / '+Math.min(q.nA,10))+metric('Historia ligi',String(q.leagueN))+metric('Próba korekty DC',String(q.rhoN))+metric('Rozbieżność modeli',String((spread*100).toFixed(1))+' pp')+'</div><p class="muted">'+(Math.min(q.nH,q.nA)<10?'Ograniczona próba drużyn. ':'')+(pool.length<3?'Nie wszystkie modele dostępne. ':'')+'Rozbieżność to maksymalna różnica prawdopodobieństw dla 1/X/2, nie ocena gwarancji trafienia. Model porównawczy: 10 meczów, połowiczny zanik 8, regresja 3, bez xG. Elo: start 1500, K=20, przewaga domu 65, remisy Davidson. DC: rho dopasowane z wcześniejszych predykcji, zakres ±0,15.</p>';
        out.innerHTML=html;
    }catch(e){out.textContent='Porównanie niedostępne: '+e.message;}
}
let proBusy=false;
async function proTest(){
    if(proBusy)return;proBusy=true;$('proRun').disabled=true;$('proResults').replaceChildren();$('proStatus').textContent='Pobieranie historii ESPN…';
    try{
        const date=$('proDate').value,league=$('proLeague').value,days=Number($('proDays').value);
        if(!date||date>archiveToday())throw Error('Wybierz datę z przeszłości lub dzisiejszą.');
        const d=await callApi('model/history',{league,date});
        $('proStatus').textContent='Obliczanie modeli…';
        await new Promise(resolve=>setTimeout(resolve,25));
        const w=proWalk(d.history,d.cutoff,d.cutoff-days*86400,true),n=w.results.length;
        $('proStatus').textContent=w.loaded+' zakończonych meczów w historii • '+n+' wspólnych prognoz w okresie oceny.';
        if(!n){$('proResults').innerHTML='<div class="card">Za mało danych do wspólnego porównania. Wybierz inną ligę lub okres.</div>';return;}
        const ms=Object.keys(proNames).map(k=>({key:k,...proMetrics(w.results,k)})).sort((a,b)=>a.log-b.log);
        $('proResults').innerHTML='<div class="card"><h3>Porównanie modeli 1X2</h3><p class="muted">Wszystkie modele na tej samej próbie; wagi i temperatura uczone wyłącznie z wcześniejszych prognoz.</p></div>'+ms.map(x=>'<div class="card"><h3>'+proNames[x.key]+'</h3><div class="grid">'+metric('Próba',String(x.n))+metric('Trafność',pct(x.hit))+metric('Średnia szansa',pct(x.confidence))+metric('Brier',x.brier.toFixed(4))+metric('Log loss',x.log.toFixed(4))+'</div></div>').join('')+'<div class="card"><p class="muted">Najniższy log loss w tej próbie: '+proNames[ms[0].key]+'. '+(n<50?'Mała próba; wynik niestabilny. ':'')+'To retrospektywna symulacja, nie zapis rzeczywistych predykcji przed meczem. Parametry stałe, aktualizacja po upływie 3 godzin od rozpoczęcia. Dane ostateczne ESPN mogą podlegać późniejszym korektom. Brak automatycznej zmiany modelu produkcyjnego.</p></div>';
    }catch(e){$('proStatus').textContent='Test niedostępny: '+e.message;}
    finally{proBusy=false;$('proRun').disabled=false;}
}
$('proRun').onclick=proTest;
document.querySelector('[data-tab="models"]').addEventListener('click',proMatchRender);

/* Same-match walk-forward comparison: raw Poisson versus strength-adjusted Poisson. */
const strengthTestCard=document.createElement('div');strengthTestCard.className='card';
strengthTestCard.innerHTML='<h3>Backtest siły rywali (SOS)</h3><p class="muted">Porównanie 1X2 i błędów prognoz bramek. Używa ligi, daty i okresu oceny wybranych powyżej. W pucharach historia obejmuje ligi krajowe, ale ocena dotyczy tylko wybranego pucharu. Wyniki dostępne dopiero po wcześniejszych meczach, bez informacji z przyszłości.</p><button id="strengthTestRun" class="primary">Porównaj z modelem bez korekty</button><p class="muted" id="strengthTestStatus" role="status"></p><div id="strengthTestResults"></div>';
proSection.append(strengthTestCard);
function strengthTest(history,cutoff,evalFrom,league){
 const cross=strengthCups.has(league),fallback={'eng.league_cup':'eng.1','esp.copa_del_rey':'esp.1','ita.coppa_italia':'ita.1'};
 const totals={raw:{brier:0,log:0,hit:0,mae:0},adjusted:{brier:0,log:0,hit:0,mae:0}};let n=0,skipped=0;
 function add(k,m,x){
   const p=[m.home,m.draw,m.away],actual=x.hg>x.ag?0:x.hg===x.ag?1:2,t=totals[k];
   t.brier+=p.reduce((s,v,i)=>s+(v-(i===actual?1:0))**2,0);
   t.log-=Math.log(Math.max(1e-15,p[actual]));t.hit+=p.indexOf(Math.max(...p))===actual?1:0;
   t.mae+=(Math.abs(m.lh-x.hg)+Math.abs(m.la-x.ag))/2;
 }
 strengthWalk(history,cutoff,cross,(st,x,pre)=>{
  if(x.t<evalFrom||x.competition!==league)return;
  const c=st.competitions.get(league),base=c?.n>=10?c:cross?st.competitions.get(fallback[league]):c;
  const H=strengthTeam(st,x.h).rows.slice(0,10),A=strengthTeam(st,x.a).rows.slice(0,10);
  const meta=strengthMeta(H,A,pre.h,pre.a,cross);
  if(!base||base.n<10||base.sumH<=0||base.sumA<=0||H.length<5||A.length<5||!meta.active){skipped++;return;}
  const opt={bh:base.sumH/base.n,ba:base.sumA/base.n,w:0,half:8,s:3};
  try{
   const raw=make(H.map(({_strength,...r})=>r),A.map(({_strength,...r})=>r),opt);
   const adj=make(H,A,{...opt,strength:meta});
   add('raw',raw,x);add('adjusted',adj,x);n++;
  }catch(e){skipped++;}
 });
 return {n,skipped,models:Object.fromEntries(Object.entries(totals).map(([k,t])=>[k,Object.fromEntries(Object.entries(t).map(([m,v])=>[m,n?v/n:null]))]))};
}
$('strengthTestRun').onclick=async()=>{
 const b=$('strengthTestRun'),out=$('strengthTestResults'),status=$('strengthTestStatus');b.disabled=true;out.replaceChildren();status.textContent='Pobieranie historii ESPN…';
 try{
  const league=$('proLeague').value,date=$('proDate').value,days=Number($('proDays').value);
  if(!date||date>archiveToday())throw Error('Wybierz prawidłową datę.');
  const d=await callApi('strength/history',{league,date});
  const r=strengthTest(d.history,d.cutoff,d.cutoff-days*86400,league);
  status.textContent='Wspólna próba: '+r.n+' • pominięte przez niewystarczającą historię: '+r.skipped+'. '+(d.warnings||[]).join(' ');
  if(!r.n){out.textContent='Za mało danych do porównania na identycznej próbie.';return;}
  out.innerHTML=Object.entries(r.models).map(([k,m])=>'<div class="card"><h3>'+(k==='raw'?'Poisson — bez korekty':'Poisson + SOS / Elo')+'</h3><div class="grid">'+metric('Trafność 1X2',pct(m.hit))+metric('Brier',m.brier.toFixed(4))+metric('Log loss',m.log.toFixed(4))+metric('MAE bramek',m.mae.toFixed(3))+'</div></div>').join('')+'<p class="muted">Niższe Brier, log loss i MAE są lepsze. Porównanie dotyczy goli i 1X2 (bez xG), nie rożnych i strzałów. '+(r.n<50?'Mała próba — wnioski niepewne. ':'')+'Korekta jest eksperymentalna; wynik nie gwarantuje przewagi.</p>';
 }catch(e){status.textContent=e.message;}finally{b.disabled=false;}
};
