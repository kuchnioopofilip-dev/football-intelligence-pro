/* Prospective, device-local evaluation: one pre-kickoff forecast per match. */
const bt=$('backtest');
bt.innerHTML='<div class="card ct-hero"><h2>Wyniki prognoz meczów</h2><p class="muted">Piłka nożna · liczba spotkań z pobranego terminarza i skuteczność prognoz zapisanych przed meczem. Typy z kuponów mają oddzielny raport.</p><div class="fi-report-filters"><div><label for="btDay">Data meczu</label><input id="btDay" type="date"></div><div><label for="btPeriod">Zakres</label><select id="btPeriod"><option value="day">Wybrany dzień</option><option value="all">Cała historia</option><option value="range">Zakres dat</option></select></div><div id="btFromBox" hidden><label for="btFrom">Od daty</label><input id="btFrom" type="date"></div><div id="btToBox" hidden><label for="btTo">Do daty</label><input id="btTo" type="date"></div><div><label for="btLeague">Liga</label><select id="btLeague"><option value="all">Wszystkie ligi z archiwum</option></select></div><div><label for="btMarket">Rynek</label><select id="btMarket"><option value="1x2">1X2 — wynik meczu</option><option value="htft">HT/FT</option><option value="ht">1X2 do przerwy</option><option value="btts">Obie strzelą</option><option value="over05">Gole 0,5</option><option value="over15">Gole 1,5</option><option value="over25">Gole 2,5</option><option value="over35">Gole 3,5</option></select></div></div><details><summary>Ustawienia modelu</summary><label for="btModel">Prognoza</label><select id="btModel"><option value="auto">Pierwsza zapisana przed meczem</option><option value="basic">Automatyczna — bramkowa</option><option value="detailed">Szczegółowa</option></select></details><div class="actions"><button id="btRefresh" class="primary" type="button">Pobierz mecze, prognozy i wyniki</button></div><p id="btStatus" role="status" class="muted"></p><p id="btAutoStatus" role="status" class="muted">Automatyczny zapis prognoz włączony.</p><small>Dla pobranych meczów prognozy bramkowe obliczą się automatycznie przed pierwszym gwizdkiem. Dane zapisują się na tym urządzeniu.</small></div><div id="btOutput"></div>';
for(const [id,n] of Object.entries(scanLeagues))$('btLeague').add(new Option(n,id));
$('btDay').value=$('btFrom').value=$('btTo').value=archiveToday();
function btPrediction(s,market){
    let probs,keys;
    if(market==='1x2'){probs=s.oneXTwo;keys=['1','X','2'];}
    else if(market==='htft'||market==='ht'){
        probs=s.halves?.[market];keys=market==='ht'?['1','X','2']:['1','X','2'].flatMap(a=>['1','X','2'].map(b=>a+'/'+b));
    }else{
        const line=({over05:.5,over15:1.5,over25:2.5,over35:3.5})[market];
        const p=market==='btts'?s.btts:s.totals?.[line];
        if(!Number.isFinite(p))return null;
        probs={'Tak':p,'Nie':1-p};keys=['Tak','Nie'];
    }
    if(!probs||!keys.every(k=>Number.isFinite(probs[k])&&probs[k]>=-1e-8&&probs[k]<=1+1e-8))return null;
    const sum=keys.reduce((a,k)=>a+probs[k],0);if(Math.abs(sum-1)>1e-5)return null;
    const pr=Object.fromEntries(keys.map(k=>[k,Math.max(0,Math.min(1,probs[k]))]));
    const best=keys.reduce((a,k)=>pr[k]>pr[a]?k:a,keys[0]);
    return {keys,pr,best,confidence:pr[best]};
}
function btOutcome(s,f,market){
    if(!Array.isArray(f.score)||f.score.length!==2||!f.score.every(x=>Number.isInteger(x)&&x>=0))return null;
    const prediction=btPrediction(s,market);if(!prediction)return null;
    const {keys,pr,best}=prediction,final=archiveResult(f.score),g=f.score[0]+f.score[1];
    let actual;
    if(market==='1x2')actual=final;
    else if(market==='htft'||market==='ht'){
        if(!Array.isArray(f.ht)||f.ht.length!==2||!f.ht.every((x,i)=>Number.isInteger(x)&&x>=0&&x<=f.score[i]))return null;
        const ht=archiveResult(f.ht);actual=market==='ht'?ht:ht+'/'+final;
    }else{
        const line=({over05:.5,over15:1.5,over25:2.5,over35:3.5})[market];
        actual=(market==='btts'?f.score.every(x=>x>0):g>line)?'Tak':'Nie';
    }
    return {...prediction,actual,correct:best===actual,brier:keys.reduce((a,k)=>a+(pr[k]-(k===actual?1:0))**2,0),logloss:-Math.log(Math.max(1e-15,pr[actual]))};
}

function btSnapshot(r,kind){
    if(kind==='auto')return archivePreferred(r);
    return archiveEligible(r[kind],r.fixture,r.leagueId)?r[kind]:null;
}
function btClassify(r,kind,market,now=Date.now()/1000){
    const f=r.fixture,s=btSnapshot(r,kind);
    if(!s)return {r,f,s,state:'missing',reason:archivePreferred(r)&&kind!=='auto'?'Nie zapisano prognozy w wybranym modelu.':r.analysisIssue||(!f.finished&&f.kickoff>now?'Oczekuje na automatyczną analizę przed meczem.':'Nie zapisano prognozy przed rozpoczęciem meczu.')};
    if(!f.finished)return {r,f,s,...(btPrediction(s,market)||{}),state:'pending',reason:r.settlementIssue||(!Object.hasOwn(espnLeagues,r.leagueId)&&f.kickoff<=now?'Brak potwierdzonego źródła rozliczania tej ligi według ID.':f.kickoff>now?'Mecz jeszcze się nie rozpoczął.':/POSTPON|CANCEL|ABANDON|SUSPEND/i.test(f.status||'')?'Mecz przełożony, odwołany lub przerwany.':'Brak potwierdzonego wyniku po 90 minutach.')};
    const score=btOutcome(s,f,market);
    if(!score)return {r,f,s,state:'pending',reason:'Brak wiarygodnych danych wyniku lub zapisanej prognozy dla wybranego rynku.'};
    return {r,f,s,state:score.correct?'won':'lost',...score};
}
function btCounts(rows){
    const n=rows.length,won=rows.filter(x=>x.state==='won').length,lost=rows.filter(x=>x.state==='lost').length,missing=rows.filter(x=>x.state==='missing').length;
    return {n,won,lost,missing,predicted:n-missing,pending:n-won-lost-missing,rate:won+lost?won/(won+lost):null};
}
function btSelection(){
    const period=$('btPeriod').value,day=$('btDay').value;
    return {league:$('btLeague').value,kind:$('btModel').value,market:$('btMarket').value,
        from:period==='day'?day:period==='range'?$('btFrom').value:'',to:period==='day'?day:period==='range'?$('btTo').value:''};
}
function btRelevant(r,c){return r.fixture&&(c.league==='all'||r.leagueId===c.league)&&(!c.from||r.fixture.date>=c.from)&&(!c.to||r.fixture.date<=c.to);}
function btSummary(rows,key){
    const groups=new Map();
    for(const row of rows){const k=key(row);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(row);}
    return [...groups].map(([label,group])=>{const c=btCounts(group);return '<div class="ct-report-row"><div><strong>'+esc(label)+'</strong><small>'+c.n+' meczów · '+c.predicted+' prognoz · '+c.pending+' oczekuje · '+c.missing+' bez prognozy</small></div><span>'+(c.rate===null?'—':pct(c.rate))+' · '+c.won+'/'+(c.won+c.lost)+'</span></div>';}).join('');
}
let btRenderToken=0,btLimit=40,btRows=[],btState='all';
function btLabel(m,k){return m==='1x2'||m==='ht'||m==='htft'?k:k==='Tak'?(m==='btts'?'Tak':'Powyżej'):m==='btts'?'Nie':'Poniżej';}
function btList(){
    const el=$('btList');if(!el)return;
    const rows=btRows.filter(r=>btState==='all'||r.state===btState);
    const names={won:'Trafiona',lost:'Nietrafiona',pending:'Nierozliczona',missing:'Bez prognozy'};
    el.innerHTML=rows.slice(0,btLimit).map(x=>{
        const f=x.f;
        return '<div class="ct-report-row"><div><strong>'+esc(f.home)+' – '+esc(f.away)+'</strong><small>'+esc(f.date)+' · '+esc(f.time||'')+' · '+esc(f.league||x.r.leagueId)+'</small>'+
            '<small>Wynik: '+(f.finished&&Array.isArray(f.score)?esc(f.score.join(':')):'—')+(f.ht&&f.finished?' · do przerwy '+esc(f.ht.join(':')):'')+'</small>'+
            (x.best?'<small>Prognoza: '+esc(btLabel($('btMarket').value,x.best))+' ('+pct(x.confidence)+')'+(x.actual!=null?' · rzeczywiste: '+esc(btLabel($('btMarket').value,x.actual)):'')+'</small>':'')+
            (x.reason?'<small>'+esc(x.reason)+'</small>':'')+
            (x.s?'<small>Zapisano: '+esc(new Date(x.s.at*1000).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw'}))+'</small>':'')+
            '</div><span class="'+(x.state==='won'?'ct-good':x.state==='lost'?'ct-bad':'ct-muted')+'">'+(x.state==='missing'&&!f.finished&&f.kickoff>Date.now()/1000&&!x.r.analysisIssue&&!archivePreferred(x.r)?'W kolejce':names[x.state])+'</span></div>';
    }).join('')||'<p class="muted">Brak spotkań w tym widoku.</p>';
    $('btMore').hidden=rows.length<=btLimit;
}
async function btRender(){
    const token=++btRenderToken;
    try{
        const c=btSelection();if(c.from&&c.to&&c.from>c.to)throw Error('Data początkowa jest późniejsza niż końcowa.');
        const relevant=(await archiveAll()).filter(r=>btRelevant(r,c));
        if(token!==btRenderToken)return;
        btRows=relevant.map(r=>btClassify(r,c.kind,c.market)).sort((a,b)=>b.f.kickoff-a.f.kickoff);
        const t=btCounts(btRows),rows=btRows.filter(x=>x.state==='won'||x.state==='lost');
        let html='<div class="card"><h3>Podsumowanie meczów</h3><div class="ct-metrics">'+[['Mecze w terminarzu',t.n],['Zapisane prognozy',t.predicted],['Skuteczność',t.rate===null?'—':pct(t.rate)],['Rozliczone',t.won+t.lost],['Trafione',t.won],['Nietrafione',t.lost],['Nierozliczone',t.pending],['Bez prognozy',t.missing]].map(([l,v])=>'<div><small>'+l+'</small><strong>'+v+'</strong></div>').join('')+'</div><p class="muted">Skuteczność = trafione / rozliczone. Brak prognozy nie jest porażką. Każdy mecz liczony raz dla wybranego rynku.</p></div>';
        if(t.n)html+='<div class="card"><h3>Według lig</h3>'+btSummary(btRows,x=>x.f.league||x.r.leagueId)+'</div><details class="card"><summary>Według dni</summary>'+btSummary(btRows,x=>x.f.date)+'</details>';
        html+='<div class="card"><h3>Wszystkie mecze</h3><label for="btState">Status prognozy</label><select id="btState"><option value="all">Wszystkie</option><option value="won">Trafione</option><option value="lost">Nietrafione</option><option value="pending">Nierozliczone</option><option value="missing">Bez prognozy</option></select><div id="btList"></div><button id="btMore" type="button">Pokaż więcej</button></div>';
        if(rows.length){
            const n=rows.length,mean=fn=>rows.reduce((s,r)=>s+fn(r),0)/n,hit=t.rate,z=1.96,d=1+z*z/n,mid=(hit+z*z/(2*n))/d,half=z*Math.sqrt((hit*(1-hit)+z*z/(4*n))/n)/d;
            const bins=Array.from({length:10},(_,i)=>({lo:i/10,hi:(i+1)/10,rows:[]}));
            for(const r of rows)bins[Math.min(9,Math.floor(r.confidence*10))].rows.push(r);
            html+='<details class="card"><summary>Szczegółowa ocena modelu i kalibracja</summary><div class="grid">'+metric('Średnia prognozowana szansa',pct(mean(r=>r.confidence)))+metric('Brier (mniej = lepiej)',fmt(mean(r=>r.brier)))+metric('Log loss (mniej = lepiej)',fmt(mean(r=>r.logloss)))+'</div><p class="muted">95% przedział Wilsona: '+pct(Math.max(0,mid-half))+' – '+pct(Math.min(1,mid+half))+'. '+(n<50?'Mała próba; nie wyciągaj mocnych wniosków. ':'')+'Porównuj te same rynki.</p><div class="tablewrap"><table><tr><th>Przedział</th><th>n</th><th>Prognoza</th><th>Trafność</th></tr>'+bins.filter(b=>b.rows.length).map(b=>'<tr><td>'+Math.round(b.lo*100)+'–'+Math.round(b.hi*100)+'%</td><td>'+b.rows.length+'</td><td>'+pct(b.rows.reduce((s,r)=>s+r.confidence,0)/b.rows.length)+'</td><td>'+pct(b.rows.filter(r=>r.correct).length/b.rows.length)+'</td></tr>').join('')+'</table></div></details>';
        }
        $('btOutput').innerHTML=html;$('btState').value=btState;$('btState').onchange=()=>{btState=$('btState').value;btLimit=40;btList();};$('btMore').onclick=()=>{btLimit+=40;btList();};btList();
        if(!btRefreshing&&! $('btStatus').textContent)$('btStatus').textContent=t.n?'Dane z archiwum urządzenia.':'Nie ma jeszcze meczów w archiwum dla wybranych filtrów.';
    }catch(e){if(token===btRenderToken)$('btStatus').textContent='Nie udało się odczytać raportu: '+e.message;}
}
let btRefreshing=false;
function btGroups(records,c,manual,now=Date.now()){
    const groups=new Map();
    for(const r of records){
        if(!r.fixture||!Object.hasOwn(espnLeagues,r.leagueId))continue;
        if(manual?!btRelevant(r,c):r.fixture.finished||r.fixture.kickoff*1000+2*3600000>now||now-(r.resultAttempt||0)<300000)continue;
        const key=r.leagueId+'|'+r.fixture.date;
        if(!groups.has(key))groups.set(key,{league:r.leagueId,day:r.fixture.date,records:[]});
        groups.get(key).records.push(r);
    }
    if(manual&&c.league!=='all'&&Object.hasOwn(espnLeagues,c.league)&&c.from&&c.from===c.to){
        const key=c.league+'|'+c.from;if(!groups.has(key))groups.set(key,{league:c.league,day:c.from,records:[]});
    }
    return [...groups.values()].sort((a,b)=>manual?b.day.localeCompare(a.day):Math.min(...a.records.map(r=>r.resultAttempt||0))-Math.min(...b.records.map(r=>r.resultAttempt||0)));
}
async function btRefresh(manual=false){
    if(btRefreshing||document.hidden||(!manual&&(archiveAutoBusy||archiveBusy||(typeof apiBusy!=='undefined'&&apiBusy)||(typeof scanBusy!=='undefined'&&scanBusy)||['nbcStop','fcStop','hcStop','tcStop'].some(id=>$(id)&&!$(id).disabled))))return;
    btRefreshing=true;$('btRefresh').disabled=true;
    try{
        const c=btSelection(),records=await archiveAll();
        if(c.from&&c.to&&c.from>c.to)throw Error('Od daty musi być nie później niż Do daty.');
        if(manual&&c.league!=='all'&&!Object.hasOwn(espnLeagues,c.league)){
            if(c.from&&c.from===c.to)archiveAutoRequest(c.league,c.from);
            $('btStatus').textContent='Ta liga ma alternatywne dane przedmeczowe. Zlecono dostępną analizę; brak potwierdzonego źródła rozliczania według ID.';return;
        }
        // A date selected with "all" can explicitly fetch the complete ESPN
        // calendar; subsequent automatic passes analyse its matches one league at a time.
        if(manual&&c.league==='all'&&c.from&&c.from===c.to){
            $('btStatus').textContent='Pobieranie pełnego terminarza ESPN…';
            try{
                const d=await callApi('football/schedule',{date:c.from});
                if(!Array.isArray(d?.fixtures))throw Error('Niekompletny terminarz.');
                await archiveAutoSchedule(d.fixtures.filter(f=>f.date===c.from));
                $('btStatus').textContent='Pobrano '+d.fixtures.length+' meczów. '+(d.unavailable?.length?'Brak terminarza '+d.unavailable.length+' lig. ':'')+'Nadchodzące mecze trafiły do automatycznej analizy.';
                return;
            }catch(e){$('btStatus').textContent='Nie udało się pobrać całego terminarza: '+e.message+' Wybierz konkretną ligę.';return;}
        }
        const groups=btGroups(records,c,manual);
        if(!groups.length){if(manual)$('btStatus').textContent='Brak zapisanych lig w tym zakresie. Wybierz konkretną ligę i dzień, aby pobrać terminarz.';return;}
        const due=groups.slice(0,manual?30:12);let errors=0,done=0;
        for(const g of due){
            const at=Date.now();
            if(manual)$('btStatus').textContent='Pobieranie terminarza i wyników: '+(done+1)+'/'+due.length+' lig i dni…';
            try{
                const fixtures=await callApi('fixtures',{date:g.day,league:g.league});
                if(!Array.isArray(fixtures))throw Error('Nieprawidłowa odpowiedź terminarza.');
                const returned=new Map();
                for(const f of fixtures){
                    if(f.date!==g.day||String(f.leagueId)!==g.league||!archiveIdentity(f,g.league))continue;
                    returned.set(String(f.id),f);
                    await archiveMerge({fixture:f,leagueId:g.league,resultAttempt:at,settlementIssue:f.finished?'':f.kickoff*1000>at?'':/POSTPON|CANCEL|ABANDON|SUSPEND/i.test(f.status||'')?'Mecz przełożony, odwołany lub przerwany.':'Źródło jeszcze nie potwierdziło końcowego wyniku po 90 minutach.'});
                }
                for(const r of g.records)if(!returned.has(String(r.fixture.id)))await archiveMark(r.key,{resultAttempt:at,settlementIssue:'Nie odnaleziono meczu w terminarzu źródłowym — możliwa zmiana daty.'});
            }catch(e){
                errors++;for(const r of g.records)await archiveMark(r.key,{resultAttempt:at,settlementIssue:'Nie udało się pobrać potwierdzonego wyniku ze źródła.'});
            }
            done++;
        }
        if(manual||bt.classList.contains('active'))$('btStatus').textContent='Zaktualizowano '+(done-errors)+'/'+done+' lig i dni.'+(errors?' Nie udało się pobrać '+errors+' grup; dane pozostają zapisane.':'')+(groups.length>due.length?' Pozostałe grupy zostaną sprawdzone przy następnej aktualizacji.':'');
    }catch(e){$('btStatus').textContent='Nie udało się sprawdzić wyników: '+e.message;}
    finally{btRefreshing=false;$('btRefresh').disabled=false;archiveAutoKick(350);if(manual||bt.classList.contains('active'))await btRender();}
}
function btChange(){
    const period=$('btPeriod').value;$('btDay').disabled=period!=='day';$('btFromBox').hidden=$('btToBox').hidden=period!=='range';btLimit=40;btState='all';$('btStatus').textContent='';btRender();
}
let btSelectionTimer=null;const btSelectionAttempts=new Map();
function btAutoSelected(){
    if(btSelectionTimer!==null)clearTimeout(btSelectionTimer);
    btSelectionTimer=setTimeout(()=>{
        btSelectionTimer=null;
        if(!bt.classList.contains('active')||document.hidden)return;
        const c=btSelection();
        if(c.league==='all'||!c.from||c.from!==c.to||c.from<archiveToday()||c.from>archiveDateShift(archiveToday(),7))return;
        const key=c.league+'|'+c.from,now=Date.now();
        if(now-(btSelectionAttempts.get(key)||0)<300000){archiveAutoKick(200);return;}
        if(btRefreshing){btAutoSelected();return;}
        btSelectionAttempts.set(key,now);btRefresh(true);
    },650);
}
for(const id of ['btLeague','btModel','btMarket','btFrom','btTo','btDay','btPeriod'])$(id).onchange=()=>{btChange();if(!['btModel','btMarket'].includes(id))btAutoSelected();};
$('btRefresh').onclick=()=>btRefresh(true);
document.querySelector('[data-tab="backtest"]').addEventListener('click',()=>{btRender();btRefresh();btAutoSelected();archiveAutoKick(100);});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){btRefresh();if(bt.classList.contains('active'))btRender();}});
setTimeout(()=>btRefresh(),5000);setInterval(()=>btRefresh(),300000);
