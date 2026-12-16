
/* Day scanner. All probabilities use only historical ESPN observations. */
const scannerModes=[
 ['match','Mecze'],['player','Zawodnicy']
];
const scannerMatchMarkets=[
 ['1x2','Wynik meczu (1X2)','choice',['1','X','2']],
 ['htft','Połowa / mecz (HT/FT)','choice',['1/1','1/X','1/2','X/1','X/X','X/2','2/1','2/X','2/2']],
 ['ht','Wynik I połowy','choice',['1','X','2']],['second','Wynik II połowy','choice',['1','X','2']],
 ['btts','Obie drużyny strzelą','choice',['Tak','Nie']],['btts1','BTTS I połowa','choice',['Tak','Nie']],['btts2','BTTS II połowa','choice',['Tak','Nie']],
 ['goals','Gole w meczu','line',2.5],['goals1','Gole I połowa','line',.5],['goals2','Gole II połowa','line',.5],
 ['score','Dokładny wynik','score','1:0'],
 ['corners','Rzuty rożne','line',8.5],['corner1x2','Kto wykona więcej rożnych (1X2)','choice',['1','X','2']],['cards','Żółte kartki','line',3.5],['shots','Strzały','line',20.5]
];
const scannerPlayerMarkets=playerMarkets.map(([k,n,lines])=>[k,n,'line',lines[0]]);
const scannerAdvanced=new Set(['corners','corner1x2','cards','shots']);
let scanToken=0,scanBusy=false,scanRows=[],scanContext=null,scanErrors=[],scanSkipped=0,scanMissing=0,scanScheduled=0;
const scanToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const scanUI=$('scanner');
scanUI.innerHTML='<div class="card"><h2>Skaner dnia</h2><p class="muted">Tylko spotkania przed rozpoczęciem. Dane ESPN, szacunki modelowe, nie gwarancje wyniku. Skanowanie zawodników i rynków szczegółowych wymaga pobrania historii każdego meczu.</p><div class="grid"><div><label>Tryb</label><select id="scanMode"></select></div><div><label>Data</label><input id="scanDate" type="date"></div><div><label>Liga</label><select id="scanLeague"><option value="all">Wszystkie ligi</option></select></div><div><label>Statystyka</label><select id="scanMarket"></select></div><div id="scanChoiceBox"><label>Wybierz zdarzenie</label><select id="scanChoice"></select></div><div id="scanLineBox"><label>Linia</label><input id="scanLine" type="number" min="0.5" max="199.5" step="1" value="2.5"></div><div id="scanDirectionBox"><label>Kierunek</label><select id="scanDirection"><option value="over">Powyżej</option><option value="under">Poniżej</option></select></div><div id="scanScoreBox"><label>Dokładny wynik (gospodarze:goście)</label><input id="scanScore" value="1:0" placeholder="1:0"></div><div><label>Minimum prawdopodobieństwa (%)</label><input id="scanMin" type="number" min="0" max="100" step="1" value="60"></div><div><label>Minimum obserwacji</label><select id="scanSample"><option>3</option><option selected>5</option><option>8</option><option>10</option></select></div><div id="scanRosterBox"><label>Zakres zawodników</label><select id="scanRoster"><option value="known">Kadra lub skład potwierdzony</option><option value="all">Także zawodnicy z historii</option><option value="starters">Tylko pierwszy skład ESPN</option></select></div></div><div class="actions"><button id="scanStart" class="primary">Skanuj dzień</button><button id="scanStop" disabled>Przerwij</button></div><p id="scanStatus" class="muted" role="status">Ustaw filtry i uruchom skaner.</p><progress id="scanProgress" max="1" value="0" style="width:100%;display:none"></progress></div><div id="scanResults"></div>';
for(const [id,n] of scannerModes)$('scanMode').add(new Option(n,id));
for(const [id,n] of Object.entries(espnLeagues))$('scanLeague').add(new Option(n,id));
$('scanDate').value=scanToday();
$('scanDate').min=scanToday();
function scannerMarket(){return ($('scanMode').value==='player'?scannerPlayerMarkets:scannerMatchMarkets).find(x=>x[0]===$('scanMarket').value);}
function scannerFields(reset){
    const player=$('scanMode').value==='player';
    if(reset){
        $('scanMarket').replaceChildren();
        for(const [id,name] of player?scannerPlayerMarkets:scannerMatchMarkets)$('scanMarket').add(new Option(name,id));
        if(player)$('scanMarket').value='shotsOnTarget';
    }
    const m=scannerMarket();if(!m)return;
    $('scanChoiceBox').style.display=m[2]==='choice'?'':'none';
    $('scanLineBox').style.display=m[2]==='line'?'':'none';
    $('scanDirectionBox').style.display=m[2]==='line'?'':'none';
    $('scanScoreBox').style.display=m[2]==='score'?'':'none';
    $('scanRosterBox').style.display=player?'':'none';
    if(m[2]==='choice'){
        $('scanChoice').replaceChildren();for(const k of m[3])$('scanChoice').add(new Option(k,k));
    }
    if(m[2]==='line')$('scanLine').value=m[3];
}
function scannerConfig(){
    const m=scannerMarket(),date=$('scanDate').value,league=$('scanLeague').value,mode=$('scanMode').value;
    if(!m||!date||date<scanToday())throw Error('Wybierz dzisiejszą lub przyszłą datę.');
    const line=Number($('scanLine').value),choice=$('scanChoice').value,score=$('scanScore').value.trim(),direction=$('scanDirection').value;
    if(m[2]==='line'&&(!Number.isFinite(line)||line<.5||line>199.5||!Number.isInteger(line-.5)))throw Error('Linia musi kończyć się na ,5 (np. 1,5).');
    if(['goals1','goals2'].includes(m[0])&&line>2.5)throw Error('Dla goli w połowach dostępne są linie 0,5; 1,5; 2,5.');
    if(m[2]==='score'&&!/^\d{1,2}:\d{1,2}$/.test(score))throw Error('Podaj wynik, np. 2:1.');
    return {mode,date,league,key:m[0],name:m[1],type:m[2],choice,line,score,direction,roster:$('scanRoster').value};
}
function scanDescribe(c){
    return c.name+' — '+(c.type==='choice'?c.choice:c.type==='score'?c.score:(c.direction==='over'?'powyżej ':'poniżej ')+c.line.toLocaleString('pl-PL'));
}
function scanUpcoming(f){
    return Number.isFinite(f.kickoff)&&f.kickoff>Date.now()/1000&&!f.finished&&['STATUS_SCHEDULED','STATUS_PRE_GAME','STATUS_DELAYED',''].includes(f.status||'');
}
function scanModel(d){
    if(!(d.baseH>0&&d.baseA>0))return null;
    const h=parse(d.h.join('\n')),a=parse(d.a.join('\n'));
    if(h.length<3||a.length<3)return null;
    const opt={strength:strengthPrepare(d,h,a),bh:d.baseH,ba:d.baseA,w:0,half:8,s:3,defaultHistory:true};const m=make(h,a,opt);return typeof routeApply==='function'?routeAttachCounts(routeApply(m,d,opt,d.fixture.leagueId),d,d.fixture.leagueId):m;
}
function scanProbability(c,d,m){
    const n=Math.min(m.h.length,m.a.length),k=c.key;
    let p=null,observations=n,model=m.goalModel||(m.strength?.active?'Poisson + SOS':'Poisson');
    if(k==='1x2')p={'1':m.home,'X':m.draw,'2':m.away}[c.choice];
    else if(k==='btts')p=c.choice==='Tak'?m.btts:1-m.btts;
    else if(k==='score'){
        const [i,j]=c.score.split(':').map(Number);p=(m.hp[i]||0)*(m.ap[j]||0);
    }else if(k==='goals'){
        p=m.prob(x=>x.i+x.j>c.line);if(c.direction==='under')p=1-p;
    }else if(k==='corner1x2'){
        const r=cornerForecast(m);
        observations=r.n;p={'1':r.home,'X':r.draw,'2':r.away}[c.choice];model=r.modelH+' / '+r.modelA;
    }else if(scannerAdvanced.has(k)){
        const [kf,ka]=({corners:['cf','ca'],cards:['yf','ya'],shots:['sf','sa']})[k];
        observations=Math.min(stat(m.h,kf).n,stat(m.h,ka).n,stat(m.a,kf).n,stat(m.a,ka).n);
        if(observations<3)return null;
        const h=countDist(m.h,m.a,kf,ka),a=countDist(m.a,m.h,kf,ka);
        p=conv(h.p,a.p).reduce((s,v,i)=>s+(i>c.line?v:0),0);
        if(c.direction==='under')p=1-p;model=h.model+' / '+a.model;
    }else{
        const h=renderHalves(d,m,8,false);
        if(!h)return null;
        observations=Math.min(h.nH,h.nA);
        model='Poisson + stan HT';
        if(k==='htft'||k==='ht'||k==='second')p=h[k][c.choice];
        else if(k==='btts1'||k==='btts2'){p=h.probs[k];if(c.choice==='Nie')p=1-p;}
        else if(k==='goals1'||k==='goals2'){
            p=h.probs[(k==='goals1'?'h1over':'h2over')+Math.floor(c.line)];
            if(c.direction==='under')p=1-p;
        }
    }
    return Number.isFinite(p)?{p:Math.max(0,Math.min(1,p)),n:observations,model:model+(m.strength?.active&&['corners','corner1x2','shots'].includes(k)?' + SOS':'')}:null;
}
function scanAddMatch(c,d,league){
    if(!scanUpcoming(d.fixture))return false;
    const model=scanModel(d);if(!model)return false;
    const r=scanProbability(c,d,model);if(!r)return false;
    scanRows.push({...r,fixture:d.fixture,league,player:null});return true;
}
function scanAddPlayers(c,d,league){
    if(!scanUpcoming(d.fixture))return 0;
    let added=0;
    if(typeof routeRemember==='function')try{routeRemember(d,league);}catch(e){}
    for(const t of d.players?.teams||[])for(const p of t.players||[]){
        if(c.roster==='known'&&!p.inSquad&&!p.matchRoster)continue;
        if(c.roster==='starters'&&!(p.matchRoster&&p.starter===true))continue;
        const ctx=playerPrefs.opponent?playerContext(t,p,c.key):null;const pred=typeof routePlayerPredict==='function'?routePlayerPredict(p.history||[],c.key,ctx,d,league):playerPredict(p.history||[],c.key,ctx);if(!pred)continue;
        const over=pred.p.reduce((s,v,i)=>s+(i>c.line?v:0),0);
        const freq=pred.empirical.filter(v=>c.direction==='over'?v>c.line:v<c.line).length/pred.n;
        scanRows.push({fixture:d.fixture,league,player:p.name,team:t.name,position:p.position||'',roster:p.matchRoster?(p.starter===true?'Pierwszy skład':'Skład meczowy'):p.inSquad?'Kadra':'Historia – niepotwierdzony',p:c.direction==='over'?over:1-over,n:pred.n,freq,model:pred.model+(pred.context?' · rywal '+((pred.correction-1)*100).toFixed(0)+'%':'')});
        added++;
    }
    return added;
}
function scanRender(){
    const el=$('scanResults');el.replaceChildren();if(!scanContext)return;
    const min=Math.max(0,Math.min(100,Number($('scanMin').value)||0))/100, n=Number($('scanSample').value);
    const rows=scanRows.filter(r=>r.p>=min&&r.n>=n&&scanUpcoming(r.fixture)).sort((a,b)=>b.p-a.p||b.n-a.n||a.fixture.kickoff-b.fixture.kickoff);
    const card=document.createElement('div');card.className='card';el.append(card);
    const h=document.createElement('h3');h.textContent=scanDescribe(scanContext);card.append(h);
    const note=document.createElement('p');note.className='muted';note.textContent=rows.length+' wyników spełnia filtry • '+scanRows.length+' obliczonych • '+scanScheduled+' przyszłych meczów • '+scanMissing+' meczów bez wymaganych danych. Prawdopodobieństwa zawodników są warunkowe względem występu. Automatyczny wybór modelu tylko przy wystarczającej próbie; szacunki nie są gwarancją.';card.append(note);
    if(!rows.length){const p=document.createElement('p');p.textContent='Brak wyników spełniających filtry. Zmień próg lub liczbę obserwacji.';card.append(p);return;}
    const table=document.createElement('table'),wrap=document.createElement('div');wrap.className='tablewrap';wrap.append(table);card.append(wrap);
    const head=document.createElement('tr');for(const label of ['Mecz / zawodnik','Szansa','Próba','Historycznie','Model']){const th=document.createElement('th');th.textContent=label;head.append(th);}table.append(head);
    for(const r of rows.slice(0,250)){
        const tr=document.createElement('tr'),f=r.fixture,td=document.createElement('td');
        const strong=document.createElement('strong');strong.textContent=r.player?r.player+' · '+r.team:f.home+' – '+f.away;td.append(strong);
        const detail=document.createElement('div');detail.className='muted';detail.textContent=f.time+' | '+f.league+(r.player?' | '+f.home+' – '+f.away+' | '+r.roster:'');td.append(detail);tr.append(td);
        for(const v of [pct(r.p),String(r.n),Number.isFinite(r.freq)?pct(r.freq):'—',r.model]){const cell=document.createElement('td');cell.textContent=v;tr.append(cell);}
        table.append(tr);
    }
    if(rows.length>250){const p=document.createElement('p');p.className='muted';p.textContent='Wyświetlono pierwsze 250 wyników; zawęź filtry, aby zobaczyć pozostałe.';card.append(p);}
}
function scanLock(on){
    scanBusy=on;for(const id of ['scanMode','scanDate','scanLeague','scanMarket','scanChoice','scanLine','scanDirection','scanScore','scanRoster','scanStart'])$(id).disabled=on;
    $('scanStop').disabled=!on;$('scanProgress').style.display=on?'':'none';
}
async function scanRun(){
    if(scanBusy)return;
    let c;try{c=scannerConfig();}catch(e){$('scanStatus').textContent=e.message;return;}
    const token=++scanToken;
    scanContext=c;scanRows=[];scanErrors=[];scanMissing=0;scanSkipped=0;scanScheduled=0;scanLock(true);scanRender();
    const leagues=c.league==='all'?Object.keys(espnLeagues):[c.league];
    $('scanProgress').max=leagues.length;$('scanProgress').value=0;
    let completed=0;
    try{
        for(const league of leagues){
            if(token!==scanToken)break;
            $('scanStatus').textContent='Pobieranie: '+espnLeagues[league]+' ('+(completed+1)+'/'+leagues.length+')';
            try{
                const detailed=c.mode==='player'||scannerAdvanced.has(c.key);
                const res=await callApi('archive/day',{date:c.date,league,predict:detailed?'0':'1'});
                if(token!==scanToken)break;
                if(res.warning)scanErrors.push(espnLeagues[league]+': '+res.warning);
                const fixtures=(res.matches||[]).filter(x=>scanUpcoming(x.fixture));
                scanScheduled+=fixtures.length;
                for(let i=0;i<fixtures.length;i++){
                    if(token!==scanToken)break;
                    const item=fixtures[i],f=item.fixture;
                    if(!scanUpcoming(f)){scanSkipped++;continue;}
                    $('scanStatus').textContent=espnLeagues[league]+' · mecz '+(i+1)+'/'+fixtures.length+' · '+(completed+1)+'/'+leagues.length+' lig';
                    try{
                        const d=detailed?await callApi('analysis',{date:c.date,league,id:f.id,nh:10,na:10,vh:'all',va:'all'}):item.data;
                        if(token!==scanToken)break;
                        if(!d||!scanUpcoming(d.fixture)){scanMissing++;continue;}
                        if(c.mode==='player'){if(!scanAddPlayers(c,d,league))scanMissing++;}
                        else if(!scanAddMatch(c,d,league))scanMissing++;
                    }catch(e){scanMissing++;scanErrors.push(f.home+' – '+f.away+': '+e.message);}
                    scanRender();
                    await new Promise(resolve=>setTimeout(resolve,25));
                }
            }catch(e){scanErrors.push(espnLeagues[league]+': '+e.message);}
            completed++;$('scanProgress').value=completed;
            scanRender();
        }
    }finally{
        const stopped=token!==scanToken;
        scanLock(false);
        $('scanStatus').textContent=(stopped?'Przerwano. ':'Skan zakończony. ')+completed+'/'+leagues.length+' lig. '+(scanErrors.length?'Niepełne dane: '+[...new Set(scanErrors)].slice(0,8).join(' • '):'');
        scanRender();
    }
}
$('scanMode').onchange=()=>scannerFields(true);
$('scanMarket').onchange=()=>scannerFields(false);
$('scanStart').onclick=scanRun;
$('scanStop').onclick=()=>{scanToken++;$('scanStop').disabled=true;$('scanStatus').textContent='Przerwanie po zakończeniu bieżącego pobrania…';};
for(const id of ['scanMin','scanSample'])$(id).onchange=scanRender;
scannerFields(true);
