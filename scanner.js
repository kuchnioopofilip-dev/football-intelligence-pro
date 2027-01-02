
/* Day scanner: verified ESPN and supported backup histories. */
const scannerBackupLeagues={'sb.alg.1':'Ligue 1 (Algieria)','sb.alg.2':'Ligue 2 (Algieria – obie grupy)'};
const scanLeagues={...scannerBackupLeagues,...espnLeagues};
const scannerModes=[
 ['match','Mecze'],['player','Zawodnicy'],['both','Mecze i zawodnicy']
];
const scannerMatchMarkets=[
 ['1x2','Wynik meczu (1X2)','choice',['1','X','2']],
 ['htft','Połowa / mecz (HT/FT)','choice',['1/1','1/X','1/2','X/1','X/X','X/2','2/1','2/X','2/2']],
 ['ht','Wynik I połowy','choice',['1','X','2']],['second','Wynik II połowy','choice',['1','X','2']],
 ['btts','Obie drużyny strzelą','choice',['Tak','Nie']],['btts1','BTTS I połowa','choice',['Tak','Nie']],['btts2','BTTS II połowa','choice',['Tak','Nie']],
 ['goals','Gole w meczu','line',2.5],['goals1','Gole I połowa','line',.5],['goals2','Gole II połowa','line',.5],
 ['score','Dokładny wynik','score','1:0'],
 ['corners','Rzuty rożne','line',8.5],['corners1','Rzuty rożne I połowa','line',4.5],['corner1x2','Kto wykona więcej rożnych (1X2)','choice',['1','X','2']],['cards','Żółte kartki','line',3.5],['shots','Strzały','line',20.5]
];
// Outcome-specific rankings use the same validated models as the original markets.
const scanRankLabels={
 '1x2':{'X':'Remis (X) — cały mecz','1':'Wygrana gospodarzy (1)','2':'Wygrana gości (2)'},
 'ht':{'X':'Remis (X) — I połowa','1':'Wygrana gospodarzy — I połowa','2':'Wygrana gości — I połowa'},
 'second':{'X':'Remis (X) — II połowa','1':'Wygrana gospodarzy — II połowa','2':'Wygrana gości — II połowa'},
 'btts':{'Tak':'Obie drużyny strzelą — Tak','Nie':'Obie drużyny strzelą — Nie'},
 'btts1':{'Tak':'BTTS I połowa — Tak','Nie':'BTTS I połowa — Nie'},
 'btts2':{'Tak':'BTTS II połowa — Tak','Nie':'BTTS II połowa — Nie'},
 'corner1x2':{'1':'Więcej rożnych — gospodarze','X':'Tyle samo rzutów rożnych','2':'Więcej rożnych — goście'}
};
const scanRankOptions=['1x2','ht','second','btts','btts1','btts2','corner1x2','htft'].flatMap(k=>{
    const market=scannerMatchMarkets.find(x=>x[0]===k);
    const outcomes=k==='1x2'||k==='ht'||k==='second'?['X','1','2']:market[3];
    return outcomes.map(outcome=>({id:'rank:'+k+':'+outcome,market:k,outcome,label:scanRankLabels[k]?.[outcome]||market[1]+' — '+outcome,event:market[1]+' — '+outcome}));
});
// Separate the score modes from the individual score picker.
const scanScoreOutcomes=Array.from({length:7},(_,i)=>Array.from({length:7},(_,j)=>({i,j}))).flat()
    .sort((a,b)=>(a.i+a.j)-(b.i+b.j)||Math.abs(a.i-a.j)-Math.abs(b.i-b.j)||b.i-a.i);
const scanScoreRankOptions=[
    {id:'rank:score:all',market:'score',allScores:true,label:'Dokładne wyniki — wszystkie w każdym meczu'},
    {id:'rank:score:best',market:'score',bestScore:true,label:'Najbardziej prawdopodobny wynik każdego meczu'},
    {id:'rank:score:exact',market:'score',exactScore:true,label:'Konkretny dokładny wynik — wybierz wynik'}
];
const scanRankById=new Map([...scanRankOptions,...scanScoreRankOptions].map(r=>[r.id,r]));
let scanRankActive=false,scanRegularMinimum='80';
const scannerPlayerMarkets=playerMarkets.map(([k,n,lines])=>['player:'+k,n,'line',lines]);
const scanLines=(a,b)=>Array.from({length:Math.round(b-a)+1},(_,i)=>a+i);
const scannerLines={goals:scanLines(.5,5.5),goals1:scanLines(.5,2.5),goals2:scanLines(.5,2.5),corners:scanLines(5.5,12.5),corners1:scanLines(.5,8.5),cards:scanLines(.5,6.5),shots:scanLines(10.5,35.5)};
const scannerExtraCounts={corners1:'Corner Kicks 1H'};
const scannerHalfMarkets=new Set(['htft','ht','second','btts1','btts2','goals1','goals2']);
const scannerAdvanced=new Set(['corners','corner1x2','cards','shots',...Object.keys(scannerExtraCounts)]);
let scanCoverage={};
let scanToken=0,scanBusy=false,scanRows=[],scanContext=null,scanErrors=[],scanSkipped=0,scanMissing=0,scanScheduled=0;
const scanToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const scanUI=$('scanner');
const scanGroupStyle=document.createElement('style');scanGroupStyle.textContent=`#scanResults .scan-availability{margin:0 0 12px;padding:9px 12px;font-size:13px;border:1px solid var(--line);border-radius:10px}#scanResults .scan-availability summary{cursor:pointer;font-weight:650}#scanResults .scan-availability p{margin:7px 0;overflow-wrap:anywhere}.scan-offer-filter{display:flex;align-items:center;gap:10px;font-weight:650;margin-top:12px}.scan-offer-filter input{width:18px;height:18px;min-height:0;flex:0 0 18px;accent-color:#87f1b4}#scanResults .scan-offer-price{display:block;color:#9ef2ce;font-size:12px;margin-top:4px}#scanResults .scan-match-group{margin:18px 0;padding-top:14px;border-top:1px solid var(--line)}#scanResults .scan-match-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 10px}#scanResults .scan-match-head h4{font-size:16px;margin:0 0 3px;color:var(--text);font-weight:760}#scanResults .scan-match-head .scan-match-count{white-space:nowrap;color:var(--green);font-size:12px;font-weight:650}#scanResults .scan-match-table td:first-child{min-width:185px;white-space:normal}#scanResults .scan-match-table td:nth-child(3){color:inherit;font-weight:inherit}#scanResults .scan-match-table td.scan-chance{color:#9ef2ce;font-weight:800}#scanResults .scan-match-table .scan-player-name{display:block;color:var(--muted);font-size:11px;line-height:1.45;margin-bottom:3px}#scanResults .scan-match-table .scan-event{font-weight:620}#scanResults .scan-match-table th:nth-child(2){min-width:76px}`;document.head.append(scanGroupStyle);
scanUI.innerHTML='<div class="card"><h2>Skaner dnia</h2><p class="muted">Wybierz statystykę lub ranking i minimalne prawdopodobieństwo. Wszystkie pasujące zdarzenia są pogrupowane według meczu, od najwyższej do najniższej wartości. Tylko przyszłe spotkania; Prognozy modelowe z ESPN lub potwierdzonej historii ligowej (Algieria: open-matchday i LNFA); domyślnie pokazujemy wyłącznie zdarzenia potwierdzone w publicznej ofercie Superbet.</p><div class="grid"><div><label>Tryb</label><select id="scanMode"></select></div><div><label>Data</label><input id="scanDate" type="date"></div><div><label>Liga</label><select id="scanLeague"><option value="all">Wszystkie ligi</option></select></div><div><label>Statystyka / ranking zdarzenia</label><select id="scanMarket"></select></div><div id="scanExactScoreBox" hidden><label for="scanExactScore">Szukany dokładny wynik (gospodarze : goście)</label><select id="scanExactScore"></select></div><div><label>Minimum prawdopodobieństwa (%)</label><input id="scanMin" type="number" min="0" max="100" step="1" value="80"></div><div><label>Minimum obserwacji</label><select id="scanSample"><option>3</option><option selected>5</option><option>8</option><option>10</option></select></div><div id="scanRosterBox"><label>Zakres zawodników</label><select id="scanRoster"><option value="known">Kadra lub skład potwierdzony</option><option value="all">Także zawodnicy z historii</option><option value="starters">Tylko pierwszy skład ESPN</option></select></div></div><label class="scan-offer-filter"><input id="sbOnlyOffer" type="checkbox" checked> Tylko zdarzenia dostępne w Superbet</label><p class="muted" id="scanOfferHint">Sprawdzamy konkretny mecz, statystykę, linię i kierunek. Odznacz, aby zobaczyć pełne prognozy modelu bez weryfikacji oferty.</p><p id="scanRankHint" class="muted" hidden>Ranking: domyślnie próg 0%. Mecze są sortowane według najwyższej szansy; przy wszystkich dokładnych wynikach każdy mecz zawiera wyniki od największej do najmniejszej szansy.</p><div class="actions"><button id="scanStart" class="primary">Skanuj dzień</button><button id="scanStop" disabled>Przerwij</button></div><p id="scanStatus" class="muted" role="status">Ustaw filtry i uruchom skaner.</p><progress id="scanProgress" max="1" value="0" style="width:100%;display:none"></progress></div><div class="card scan-filter-card" id="scanResultFilters" hidden><div class="scan-filter-controls"><div><label for="scanQuery">Szukaj w wynikach</label><input id="scanQuery" type="search" placeholder="Mecz, zawodnik, zdarzenie…"></div><div><label for="scanSort">Sortuj mecze</label><select id="scanSort"><option value="probability">Najwyższa szansa</option><option value="time">Godzina rozpoczęcia</option><option value="name">Alfabetycznie</option></select></div><button id="scanExportCsv" type="button" disabled>Eksport CSV</button></div></div><div id="scanResults"></div>';
for(const {i,j} of scanScoreOutcomes){const score=i+':'+j;$('scanExactScore').add(new Option(score,score));}
$('scanExactScore').value='1:1';
for(const [id,n] of scannerModes)$('scanMode').add(new Option(n,id));
for(const [id,n] of Object.entries(scanLeagues))$('scanLeague').add(new Option(n,id));
$('scanDate').value=scanToday();
$('scanDate').min=scanToday();
function scannerMarkets(mode){
    return mode==='player'?scannerPlayerMarkets:mode==='both'?[...scannerMatchMarkets,...scannerPlayerMarkets.map(([k,n,...rest])=>[k,'Zawodnicy — '+n,...rest])]:scannerMatchMarkets;
}
function scannerFields(reset){
    const mode=$('scanMode').value;
    if(reset){
        const select=$('scanMarket');
        select.replaceChildren(new Option('Wszystkie statystyki','all'));
        if(mode!=='player'){
            const ranks=document.createElement('optgroup');ranks.label='Rankingi konkretnych zdarzeń';
            for(const r of scanRankOptions)ranks.append(new Option(r.label,r.id));
            select.append(ranks);
            const scores=document.createElement('optgroup');scores.label='Rankingi dokładnych wyników (gospodarze : goście)';
            for(const r of scanScoreRankOptions)scores.append(new Option(r.label,r.id));
            select.append(scores);
        }
        const general=document.createElement('optgroup');general.label='Statystyki — wszystkie zdarzenia';
        for(const [id,name] of scannerMarkets(mode))if(id!=='score')general.append(new Option(name,id));
        select.append(general);
    }
    const ranking=mode!=='player'&&scanRankById.has($('scanMarket').value);
    if(ranking&&!scanRankActive){
        scanRegularMinimum=$('scanMin').value;
        $('scanMin').value='0';
    }else if(!ranking&&scanRankActive){
        $('scanMin').value=scanRegularMinimum;
    }
    $('scanExactScoreBox').hidden=mode==='player'||$('scanMarket').value!=='rank:score:exact';
    scanRankActive=ranking;
    $('scanRankHint').hidden=!ranking;
    $('scanRosterBox').style.display=!ranking&&(mode==='player'||mode==='both')?'':'none';
}
function scannerConfig(){
    const date=$('scanDate').value,league=$('scanLeague').value,mode=$('scanMode').value,key=$('scanMarket').value;
    let rank=mode!=='player'?scanRankById.get(key)||null:null;
    if(rank?.exactScore){
        const outcome=$('scanExactScore').value;
        if(!/^[0-6]:[0-6]$/.test(outcome))throw Error('Wybierz dokładny wynik.');
        rank={...rank,outcome,label:'Dokładny wynik '+outcome,event:'Dokładny wynik — '+outcome};
    }
    const markets=scannerMarkets(mode).filter(x=>rank?x[0]===rank.market:key==='all'||x[0]===key);
    if(!markets.length||!date||date<scanToday())throw Error('Wybierz dzisiejszą lub przyszłą datę.');
    const min=Number($('scanMin').value);
    if($('scanMin').value===''||!Number.isFinite(min)||min<0||min>100)throw Error('Podaj minimalne prawdopodobieństwo od 0 do 100%.');
    return {mode,date,league,key,name:rank?rank.label:key==='all'?'Wszystkie statystyki':markets[0][1],markets,rank,roster:$('scanRoster').value};
}
function scanDescribe(c){return c.rank?'Ranking — '+c.rank.label:c.name+' — automatyczny dobór linii i zdarzeń';}
function scanNeedsDetail(c){return c.markets.some(m=>m[0].startsWith('player:')||scannerAdvanced.has(m[0]));}
function scanNeedsHalves(c){return c.markets.some(m=>scannerHalfMarkets.has(m[0]));}
function scanGoalMarket(k){return ['1x2','btts','goals','score'].includes(k)||scannerHalfMarkets.has(k);}
function scanNeedsAvailability(c){return c.markets.some(m=>scanGoalMarket(m[0]));}
function scanAvailabilitySummary(d,m){
    const r=m.availability;
    if(!r)return {label:'Brak potwierdzonych danych o absencjach',reason:Object.hasOwn(scannerBackupLeagues,d.fixture.leagueId)?'Źródło zapasowe nie udostępnia zweryfikowanych absencji.':d.fixture.kickoff-Date.now()/1000>36*3600?'Raport dostępności jest sprawdzany od 36 godzin przed meczem.':'Raport dostępności niedostępny; model bazowy.'};
    const available=!!r.baseline&&(r.teams||[]).some(t=>t.reportAvailable||t.lineupAvailable||(t.entries||[]).some(e=>e.matchSpecific));
    const label=r.applied?(r.partial?'Absencje / składy: korekta częściowa':'Absencje / składy: korekta uwzględniona'):available?'Dane dostępności: bez dodatkowej korekty':'Brak potwierdzonych danych o absencjach';
    return {label,reason:r.reason,teams:(r.baseline?r.teams||[]:[]).map(t=>({name:t.name,reportAvailable:t.reportAvailable,lineupAvailable:t.lineupAvailable,entries:(t.entries||[]).filter(e=>e.status||Number.isFinite(e.delta)&&e.delta!==0).map(e=>({name:e.name,status:e.status,lineupStatus:e.lineupStatus,limitation:e.limitation,delta:e.delta}))})),baseline:r.applied?r.baseline:null,after:r.applied?{home:m.home,draw:m.draw,away:m.away}:null};
}
function scanSameFixture(a,b){return a&&b&&['id','leagueId','homeId','awayId','kickoff','date'].every(k=>a[k]!=null&&b[k]!=null&&String(a[k])===String(b[k]));}
function scanSameHistory(a,b){return ['historyH','historyA'].every(k=>Array.isArray(a?.[k])&&Array.isArray(b?.[k])&&a[k].length===b[k].length&&a[k].every((r,i)=>String(r.id)===String(b[k][i].id)&&r.venue===b[k][i].venue&&r.own?.Goals===b[k][i].own?.Goals&&r.opp?.Goals===b[k][i].opp?.Goals));}
function scanHalfSample(d){
    const count=rows=>(rows||[]).filter(r=>['Goals 1H','Goals 2H'].every(k=>Number.isFinite(r.own?.[k])&&Number.isFinite(r.opp?.[k]))).length;
    return Math.min(count(d?.historyH),count(d?.historyA));
}
async function scanLoadMatch(c,item,league,detailed){
    if(Object.hasOwn(scannerBackupLeagues,league))return item.data||null;
    const params={date:c.date,league,id:item.fixture.id,nh:10,na:10,vh:'all',va:'all'};
    if(detailed)return callApi('analysis',params);
    const compact=item.data;
    const halves=scanNeedsHalves(c)&&scanHalfSample(compact)<10;
    const availability=scanNeedsAvailability(c)&&item.fixture.kickoff-Date.now()/1000<=36*3600;
    if(!halves&&!availability)return compact;
    // Per fixture, not per league: keep showing results as the verified
    // availability comes in. Only request historical player boxes when useful.
    try{
        const enriched=await callApi('analysis',{...params,...(halves?{halves:'1'}:{compact:'1'}),availability:availability?'1':'0'});
        if(!scanSameFixture(item.fixture,enriched?.fixture))throw Error('Niezgodna tożsamość analizy meczu.');
        if(!compact||!halves||scanHalfSample(enriched)>=scanHalfSample(compact))return enriched;
        // Never attach an availability report to a different history sample.
        if(scanSameHistory(compact,enriched))return {...compact,players:enriched.players,generatedAt:enriched.generatedAt};
        return compact;
    }catch(e){
        if(compact&&(!halves||scanHalfSample(compact)>=3))return {...compact,players:{availability:{source:'ESPN',available:false,reason:'Nie udało się potwierdzić raportu dostępności; zachowano model bazowy.'}}};
        throw e;
    }
}
function scanUpcoming(f){
    return Number.isFinite(f.kickoff)&&f.kickoff>Date.now()/1000&&!f.finished&&['STATUS_SCHEDULED','STATUS_PRE_GAME','STATUS_DELAYED',''].includes(f.status||'');
}
function scanModel(d){
    if(!(d.baseH>0&&d.baseA>0))return null;
    const h=parse(d.h.join('\n')),a=parse(d.a.join('\n'));
    if(h.length<3||a.length<3)return null;
    const opt={strength:strengthPrepare(d,h,a),bh:d.baseH,ba:d.baseA,w:0,half:8,s:3,defaultHistory:true};const m=make(h,a,opt);if(Object.hasOwn(scannerBackupLeagues,d.fixture.leagueId)){m.goalModel='Poisson · '+d.provider+' (bez backtestu)';return m;}return typeof routeApply==='function'?routeAttachCounts(routeApply(m,d,opt,d.fixture.leagueId),d,d.fixture.leagueId):m;
}
// Fit new count markets using confirmed, paired observations only.
// No SOS or extrapolation from full-time statistics, and no fabricated zeroes.
function scanExtraCount(d,key){
    const valid=v=>Number.isInteger(v)&&v>=0&&v<=500;
    const rows=rs=>(rs||[]).filter(r=>valid(r.own?.[key])&&valid(r.opp?.[key])).map(r=>({id:r.id,own:r.own[key],opp:r.opp[key]}));
    const h=rows(d.historyH),a=rows(d.historyA),n=Math.min(h.length,a.length);
    if(n<3)return null;
    const home=countDist(h,a,'own','opp'),away=countDist(a,h,'own','opp'),p=conv(home.p,away.p);
    if(!p.every(Number.isFinite)||Math.abs(p.reduce((s,v)=>s+v,0)-1)>1e-6)return null;
    return {p,n,model:home.model+' / '+away.model+' ('+(d.provider||'ESPN')+'; bez backtestu)'};
}
// Generate a market's probabilities once from its full distribution.
function scanEntries(markets,d,m,rank=null){
    const out=[],n=Math.min(m.h.length,m.a.length),goalModel=m.goalModel||(m.strength?.active?'Poisson + SOS':'Poisson');
    let half,halfAttempted=false;
    const halves=()=>{if(!halfAttempted){halfAttempted=true;half=renderHalves(d,m,8,false);}return half;};
    function put(event,p,sample,model,extra={}){if(Number.isFinite(p)&&Number.isFinite(sample)&&sample>=3)out.push({event,p:Math.max(0,Math.min(1,p)),n:sample,model:Object.hasOwn(scannerBackupLeagues,d.fixture?.leagueId)&&!model.includes(d.provider)?model+' · '+d.provider+' (bez backtestu)':model,...extra});}
    function binary(k,name,lines,over,sample,model){for(const l of lines){const p=over(l);if(Number.isFinite(p)){const label=l.toLocaleString('pl-PL');put(name+' — powyżej '+label,p,sample,model,{lineMarket:k,line:l,direction:'over'});put(name+' — poniżej '+label,1-p,sample,model,{lineMarket:k,line:l,direction:'under'});}}}
    let start=0,availabilitySummary;
    for(const [k,name,type,choices] of markets){
        start=out.length;
        if(k.startsWith('player:'))continue;
        try{
            if(k==='1x2'){for(const [v,p] of Object.entries({'1':m.home,'X':m.draw,'2':m.away}))put(name+' — '+v,p,n,goalModel);}
            else if(k==='btts'){put(name+' — Tak',m.btts,n,goalModel);put(name+' — Nie',1-m.btts,n,goalModel);}
            else if(k==='score'){
                // Never rank zero/invalid cells; the distribution, not the picker
                // order, determines the best result for each individual match.
                const cells=m.cells.filter(x=>Number.isFinite(x.p)&&x.p>0&&x.p<=1&&Number.isInteger(x.i)&&Number.isInteger(x.j)&&x.i>=0&&x.j>=0);
                if(rank?.bestScore){
                    const best=cells.reduce((best,x)=>!best||x.p>best.p||(x.p===best.p&&(x.i+x.j<best.i+best.j||x.i+x.j===best.i+best.j&&x.i<best.i))?x:best,null);
                    if(best)put(name+' — '+best.i+':'+best.j,best.p,n,goalModel);
                }else if(rank?.exactScore){
                    const cell=cells.find(x=>x.i+':'+x.j===rank.outcome);
                    if(cell)put(name+' — '+rank.outcome,cell.p,n,goalModel);
                }else{
                    for(const x of cells)if(x.i<=6&&x.j<=6)put(name+' — '+x.i+':'+x.j,x.p,n,goalModel);
                }
            }
            else if(k==='goals')binary(k,name,scannerLines[k],l=>m.prob(x=>x.i+x.j>l),n,goalModel);
            else if(k==='corner1x2'){
                const r=cornerForecast(m);for(const [v,p] of Object.entries({'1':r.home,'X':r.draw,'2':r.away}))put(name+' — '+v,p,r.n,r.modelH+' / '+r.modelA);
            }else if(Object.hasOwn(scannerExtraCounts,k)){
                const r=scanExtraCount(d,scannerExtraCounts[k]);if(!r)continue;
                binary(k,name,scannerLines[k],l=>r.p.reduce((s,v,i)=>s+(i>l?v:0),0),r.n,r.model);
            }else if(scannerAdvanced.has(k)){
                const [kf,ka]=({corners:['cf','ca'],cards:['yf','ya'],shots:['sf','sa']})[k];
                const sample=Math.min(stat(m.h,kf).n,stat(m.h,ka).n,stat(m.a,kf).n,stat(m.a,ka).n);
                if(sample<3)continue;
                const h=countDist(m.h,m.a,kf,ka),a=countDist(m.a,m.h,kf,ka),p=conv(h.p,a.p);
                binary(k,name,scannerLines[k],l=>p.reduce((s,v,i)=>s+(i>l?v:0),0),sample,h.model+' / '+a.model+(m.strength?.active&&k!=='cards'?' + SOS':''));
            }else{
                const h=halves();if(!h)continue;const sample=Math.min(h.nH,h.nA),model='Poisson + stan HT';
                if(k==='htft'||k==='ht'||k==='second')for(const v of choices)put(name+' — '+v,h[k][v],sample,model);
                else if(k==='btts1'||k==='btts2'){const p=h.probs[k];if(Number.isFinite(p)){put(name+' — Tak',p,sample,model);put(name+' — Nie',1-p,sample,model);}}
                else if(k==='goals1'||k==='goals2')binary(k,name,scannerLines[k],l=>h.probs[(k==='goals1'?'h1over':'h2over')+Math.floor(l)],sample,model);
            }
        }catch(e){/* Missing data in one market must not hide valid predictions in another. */}
        if(scanGoalMarket(k))for(let i=start;i<out.length;i++)out[i].availability=availabilitySummary||(availabilitySummary=scanAvailabilitySummary(d,m));
    }
    return out;
}
function scanAddMatch(c,d,league,model=scanModel(d)){
    if(!scanUpcoming(d.fixture)||!model)return 0;
    const entries=scanEntries(c.markets,d,model,c.rank).filter(r=>!c.rank||c.rank.bestScore||c.rank.allScores||r.event===c.rank.event);
    for(const [k,name] of c.markets)if(Object.hasOwn(scannerExtraCounts,k)||scannerHalfMarkets.has(k)){
        const v=scanCoverage[k]||(scanCoverage[k]={matches:0,available:0,name});v.matches++;
        if(entries.some(r=>r.event.startsWith(name+' — ')))v.available++;
    }
    for(const r of entries)scanRows.push({...r,fixture:d.fixture,league,player:null});
    return entries.length;
}
function scanAddPlayers(c,d,league){
    if(!scanUpcoming(d.fixture))return 0;
    let added=0;
    if(typeof routeRemember==='function')try{routeRemember(d,league);}catch(e){}
    const markets=c.markets.filter(m=>m[0].startsWith('player:'));
    for(const t of d.players?.teams||[])for(const p of t.players||[]){
        if(c.roster==='known'&&!p.inSquad&&!p.matchRoster)continue;
        if(c.roster==='starters'&&!(p.matchRoster&&p.starter===true))continue;
        for(const [id,name,,lines] of markets){
            const key=id.slice(7);
            try{
                const ctx=playerPrefs.opponent?playerContext(t,p,key):null;
                const pred=typeof routePlayerPredict==='function'?routePlayerPredict(p.history||[],key,ctx,d,league):playerPredict(p.history||[],key,ctx);
                if(!pred||pred.n<3)continue;
                const common={fixture:d.fixture,league,player:p.name,playerId:p.id,team:t.name,teamId:t.id,lineMarket:id,position:p.position||'',roster:p.matchRoster?(p.starter===true?'Pierwszy skład':'Skład meczowy'):p.inSquad?'Kadra':'Historia – niepotwierdzony',n:pred.n,model:pred.model+(pred.context?' · rywal '+((pred.correction-1)*100).toFixed(0)+'%':'')};
                for(const l of lines){
                    const over=pred.p.reduce((s,v,i)=>s+(i>l?v:0),0),freq=pred.empirical.filter(v=>v>l).length/pred.n;
                    if(!Number.isFinite(over))continue;
                    const label=l.toLocaleString('pl-PL'),q=Math.max(0,Math.min(1,over));
                    scanRows.push({...common,event:name+' — powyżej '+label,p:q,freq,line:l,direction:'over'},{...common,event:name+' — poniżej '+label,p:1-q,freq:1-freq,line:l,direction:'under'});added+=2;
                }
            }catch(e){}
        }
    }
    return added;
}
// Keep every qualifying candidate; order by probability only within its match.
// Sorting and grouping are rebuilt when thresholds change, with no new API request.
function scanGroupRows(raw,min,minN){
    const map=new Map();
    for(const r of raw){
        if(!Number.isFinite(r.p)||r.p<min||!Number.isFinite(r.n)||r.n<minN||!scanUpcoming(r.fixture))continue;
        const f=r.fixture,key=JSON.stringify([String(f.id),String(r.league||f.leagueId||'')]);
        if(!map.has(key))map.set(key,{key,fixture:f,rows:[]});
        map.get(key).rows.push(r);
    }
    const groups=[...map.values()];
    for(const g of groups)g.rows.sort((a,b)=>b.p-a.p||b.n-a.n||a.event.localeCompare(b.event,'pl')||String(a.player||'').localeCompare(String(b.player||''),'pl'));
    return groups.sort((a,b)=>b.rows[0].p-a.rows[0].p||a.fixture.kickoff-b.fixture.kickoff||a.key.localeCompare(b.key));
}
// Keep a whole match together, even if an individual match exceeds the page target.
function scanGroupPages(groups,target=100){
    const pages=[];let page=[],n=0;
    for(const g of groups){
        if(page.length&&n+g.rows.length>target){pages.push(page);page=[];n=0;}
        page.push(g);n+=g.rows.length;
    }
    if(page.length)pages.push(page);
    return pages;
}
let scanPage=0;
function scanSearchKey(v){return String(v??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/ł/g,'l');}
let scanOfferSummary=()=>"";
function scanVisibleGroups(){
    const value=Number($('scanMin').value),min=Number.isFinite(value)&&$('scanMin').value!==''?Math.max(0,Math.min(100,value))/100:1,n=Number($('scanSample').value);
    const words=scanSearchKey($('scanQuery').value.trim()).split(/\s+/).filter(Boolean);
    let groups=scanGroupRows(scanRows,min,n);
    if(words.length)groups=groups.map(g=>{
        const f=g.fixture,base=[f.home,f.away,f.league,f.time].filter(Boolean).join(' ');
        const rows=g.rows.filter(r=>{const hay=scanSearchKey([base,r.event,r.player,r.team,r.model].filter(Boolean).join(' '));return words.every(w=>hay.includes(w));});
        return {...g,rows};
    }).filter(g=>g.rows.length);
    const sort=$('scanSort').value;
    if(sort==='time')groups.sort((a,b)=>a.fixture.kickoff-b.fixture.kickoff||b.rows[0].p-a.rows[0].p);
    else if(sort==='name')groups.sort((a,b)=>a.fixture.home.localeCompare(b.fixture.home,'pl')||a.fixture.away.localeCompare(b.fixture.away,'pl'));
    else groups.sort((a,b)=>b.rows[0].p-a.rows[0].p||a.fixture.kickoff-b.fixture.kickoff||a.key.localeCompare(b.key));
    return groups;
}
function scanCsv(){
    const groups=scanVisibleGroups();
    if(!groups.length)return;
    const safe=v=>{let s=String(v??'');if(typeof v!=='number'&&/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
    const all=[['data','godzina','liga','gospodarze','goście','zdarzenie','zawodnik','prawdopodobieństwo (%)','obserwacje','historycznie (%)','model','kurs Superbet','pobrano kurs (UTC)']];
    for(const g of groups)for(const r of g.rows)all.push([g.fixture.date||scanContext.date,g.fixture.time,g.fixture.league,g.fixture.home,g.fixture.away,r.event,r.player||'',Number((r.p*100).toFixed(4)),r.n,Number.isFinite(r.freq)?Number((r.freq*100).toFixed(4)):'',r.model,r.sbPrice??'',r.sbFetchedAt?new Date(r.sbFetchedAt).toISOString():'']);
    const url=URL.createObjectURL(new Blob(['\ufeff'+all.map(r=>r.map(safe).join(';')).join('\n')],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='football-skaner-'+scanContext.date+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function scanRender(){
    const el=$('scanResults'),filters=$('scanResultFilters');el.replaceChildren();filters.hidden=!scanContext;if(!scanContext)return;
    const groups=scanVisibleGroups(),rowCount=groups.reduce((sum,g)=>sum+g.rows.length,0);
    $('scanExportCsv').disabled=!rowCount;
    const card=document.createElement('div');card.className='card';el.append(card);
    const h=document.createElement('h3');h.textContent=scanDescribe(scanContext);card.append(h);
    const summary=document.createElement('div');summary.className='scan-summary-grid';
    for(const [label,value] of [['Wyniki',rowCount],['Mecze',groups.length],['Sprawdzone warianty',scanRows.length]]){
        const tile=document.createElement('div');tile.className='scan-summary-tile';
        const k=document.createElement('small'),v=document.createElement('strong');k.textContent=label;v.textContent=value.toLocaleString('pl-PL');tile.append(k,v);summary.append(tile);
    }
    card.append(summary);
    const note=document.createElement('p');note.className='muted';note.textContent=scanScheduled+' przyszłych meczów • '+scanMissing+' meczów bez wymaganych danych. Prawdopodobieństwa zawodników są warunkowe względem występu. Szacunki modelowe, nie gwarancja wyniku.';card.append(note);
    const offerNote=scanOfferSummary();if(offerNote){const p=document.createElement('p');p.className='muted';p.textContent=offerNote;card.append(p);}
    const coverage=Object.values(scanCoverage);if(coverage.length){const p=document.createElement('p');p.className='muted';p.textContent='Dostępność danych (min. 3 potwierdzone mecze każdej drużyny): '+coverage.map(x=>x.name+' '+x.available+'/'+x.matches).join(' • ')+'. Brakujące statystyki nie są liczone jako zero.';card.append(p);}
    if(!groups.length){
        const p=document.createElement('div');p.className='dash-empty';
        p.textContent=scanBusy?'Skan w toku. Wyniki pojawią się po pobraniu wymaganych danych.':scanScheduled===0?'Brak przyszłych spotkań w wybranym dniu i ligach.':scanRows.length===0?'Brak wystarczających danych do wyliczenia wybranych zdarzeń.':$('sbOnlyOffer').checked?'Brak aktualnie potwierdzonych zdarzeń spełniających filtry. Zaczekaj na weryfikację oferty lub sprawdź jej status.':$('scanQuery').value.trim()?'Brak wyników dla wpisanego wyszukiwania i filtrów.':'Brak wyników spełniających filtry. Zmień próg lub liczbę obserwacji.';
        card.append(p);return;
    }
    const pages=scanGroupPages(groups);scanPage=Math.min(scanPage,pages.length-1);
    let matchIndex=pages.slice(0,scanPage).reduce((sum,page)=>sum+page.length,0);
    const ranked=scanContext.rank&&$('scanSort').value==='probability';
    for(const g of pages[scanPage]){
        const f=g.fixture,block=document.createElement('div');block.className='scan-match-group';card.append(block);
        const heading=document.createElement('div');heading.className='scan-match-head';
        const info=document.createElement('div'),name=document.createElement('h4');name.textContent=(ranked?(++matchIndex)+'. ':'')+f.home+' – '+f.away;info.append(name);
        const detail=document.createElement('div');detail.className='muted';detail.textContent=[f.time,f.league].filter(Boolean).join(' | ');info.append(detail);
        const tools=document.createElement('div');tools.className='scan-match-tools';
        const count=document.createElement('span');count.className='scan-match-count';count.textContent=g.rows.length+' '+(g.rows.length===1?'zdarzenie':g.rows.length%10>=2&&g.rows.length%10<=4&&!(g.rows.length%100>=12&&g.rows.length%100<=14)?'zdarzenia':'zdarzeń');tools.append(count);
        if(!Object.hasOwn(scannerBackupLeagues,f.leagueId)){const open=document.createElement('button');open.type='button';open.textContent='Otwórz analizę';open.onclick=()=>typeof fiOpenMatch==='function'&&fiOpenMatch({...f,date:f.date||scanContext.date},g.rows[0].league||f.leagueId);tools.append(open);}
        heading.append(info,tools);block.append(heading);
        const av=g.rows.find(r=>r.availability)?.availability;
        if(av){
            const details=document.createElement('details');details.className='scan-availability';const title=document.createElement('summary');title.textContent=av.label;details.append(title);
            const add=text=>{const p=document.createElement('p');p.className='muted';p.textContent=text;details.append(p);};
            add((av.reason||'')+' Dotyczy prognoz bramkowych, nie historycznego pokrycia.');
            if(av.baseline&&av.after)add('1X2 przed → po: '+['home','draw','away'].map((k,i)=>['1','X','2'][i]+': '+pct(av.baseline[k])+' → '+pct(av.after[k])).join(' · '));
            for(const t of av.teams||[]){
                add((t.name||'Drużyna')+' · '+(t.lineupAvailable?'Opublikowany skład':'Skład niepotwierdzony')+' · '+(t.reportAvailable?'Raport absencji dostępny':'Raport absencji niepotwierdzony'));
                for(const e of t.entries||[])add(e.name+' · '+[typeof faStatus!=='undefined'?(faStatus[e.status]||e.status):e.status,e.lineupStatus,Number.isFinite(e.delta)?e.delta===0?'Bez dodatkowego wpływu':e.delta<0?'Osłabienie':'Wzmocnienie':e.limitation||'Wpływ nieoszacowany'].filter(Boolean).join(' · '));
            }
            block.append(details);
        }
        const table=document.createElement('table'),wrap=document.createElement('div');table.className='scan-match-table';wrap.className='tablewrap';wrap.append(table);block.append(wrap);
        const head=document.createElement('tr');for(const label of ['Zdarzenie','Szansa','Próba','Historycznie','Model']){const th=document.createElement('th');th.textContent=label;th.scope='col';head.append(th);}table.append(head);
        for(const r of g.rows){
            const tr=document.createElement('tr'),td=document.createElement('td');
            if(r.player){const who=document.createElement('span');who.className='scan-player-name';who.textContent=[r.player,r.team,r.roster].filter(Boolean).join(' · ');td.append(who);}
            const event=document.createElement('span');event.className='scan-event';event.textContent=r.event;td.append(event);if(Number.isFinite(r.sbPrice)){const price=document.createElement('small');price.className='scan-offer-price';price.textContent='Superbet '+r.sbPrice.toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})+(r.player&&r.roster!=='Pierwszy skład'?' · skład niepotwierdzony':'');td.append(price);}tr.append(td);
            const prob=document.createElement('td');prob.className='scan-chance';prob.dataset.label='Szansa';
            const pwrap=document.createElement('div');pwrap.className='scan-prob-wrap';
            const rate=document.createElement('span');rate.textContent=r.event.startsWith('Dokładny wynik — ')&&r.p>0&&r.p<.00005?'<0,01%':pct(r.p);
            const track=document.createElement('div');track.className='scan-prob-track';track.setAttribute('aria-hidden','true');
            const fill=document.createElement('span');fill.className='scan-prob-fill';fill.style.width=Math.max(0,Math.min(100,r.p*100))+'%';track.append(fill);pwrap.append(rate,track);prob.append(pwrap);tr.append(prob);
            for(const [label,v] of [['Próba',String(r.n)],['Historycznie',Number.isFinite(r.freq)?pct(r.freq):'—'],['Model',r.model]]){const cell=document.createElement('td');cell.dataset.label=label;cell.textContent=v;tr.append(cell);}
            table.append(tr);
        }
    }
    if(pages.length>1){const bar=document.createElement('div');bar.className='actions scan-pager';const prev=document.createElement('button'),next=document.createElement('button'),label=document.createElement('span');prev.textContent='Poprzednia';next.textContent='Następna';label.textContent='Strona '+(scanPage+1)+' / '+pages.length;prev.disabled=scanPage===0;next.disabled=scanPage>=pages.length-1;const jump=()=>{scanRender();$('scanResults').scrollIntoView({block:'start'});};prev.onclick=()=>{scanPage--;jump();};next.onclick=()=>{scanPage++;jump();};bar.append(prev,label,next);card.append(bar);}
}
function scanLock(on){
    scanBusy=on;for(const id of ['scanMode','scanDate','scanLeague','scanMarket','scanExactScore','scanRoster','scanStart'])$(id).disabled=on;
    $('scanStop').disabled=!on;$('scanProgress').style.display=on?'':'none';
}
async function scanRun(){
    if(scanBusy)return;
    let c;try{c=scannerConfig();}catch(e){$('scanStatus').textContent=e.message;return;}
    const token=++scanToken;
    scanContext=c;scanPage=0;$('scanQuery').value='';scanCoverage={};scanRows=[];scanErrors=[];scanMissing=0;scanSkipped=0;scanScheduled=0;scanLock(true);scanRender();
    const leagues=c.league==='all'?Object.keys(scanLeagues):[c.league];
    $('scanProgress').max=leagues.length;$('scanProgress').value=0;
    let completed=0;
    try{
        for(const league of leagues){
            if(token!==scanToken)break;
            $('scanStatus').textContent='Pobieranie: '+scanLeagues[league]+' ('+(completed+1)+'/'+leagues.length+')';
            try{
                const detailed=scanNeedsDetail(c);
                const res=await callApi(Object.hasOwn(scannerBackupLeagues,league)?'football/scanner-day':'archive/day',{date:c.date,league,predict:detailed?'0':'1'});
                if(token!==scanToken)break;
                if(res.warning)scanErrors.push(scanLeagues[league]+': '+res.warning);
                // Save the calendar independently of ranking/odds/percentage filters.
                for(const item of res.matches||[])try{await archiveMerge({fixture:item.fixture,leagueId:league});}catch(e){console.warn('Archiwum:',e.message);}
                const fixtures=(res.matches||[]).filter(x=>scanUpcoming(x.fixture));
                scanScheduled+=fixtures.length;
                for(let i=0;i<fixtures.length;i++){
                    if(token!==scanToken)break;
                    const item=fixtures[i],f=item.fixture;
                    if(!scanUpcoming(f)){scanSkipped++;continue;}
                    $('scanStatus').textContent=scanLeagues[league]+' · mecz '+(i+1)+'/'+fixtures.length+' · '+(completed+1)+'/'+leagues.length+' lig';
                    try{
                        const d=await scanLoadMatch(c,item,league,detailed);
                        if(token!==scanToken)break;
                        if(!d||!scanUpcoming(d.fixture)){
                            scanMissing++;
                            try{await archiveMark(archiveKey(league,f.id),{analysisIssue:d?'Spotkanie rozpoczęło się w trakcie skanowania.':'Brak wystarczającej historii do modelu.'});}catch(e){}
                            continue;
                        }
                        let model=null;try{model=scanModel(d);}catch(e){console.warn('Model:',e.message);}
                        // Capture exactly the same pre-match model used by the scanner,
                        // even if the user's selected probability filter hides every row.
                        try{
                            const kind=detailed&&!Object.hasOwn(scannerBackupLeagues,league)?'detailed':'basic';
                            let halves=null;if(model)try{halves=renderHalves(d,model,8,false);}catch(e){}
                            const p=model?archiveSnapshot(d,model,halves,d.generatedAt||res.generatedAt||Date.now()/1000,kind,{source:'scanner',lastMatches:10,venue:'all',halfLife:8,shrink:3,xgWeight:0}):null;
                            await archiveMerge({fixture:d.fixture,leagueId:league,analysisIssue:p?'':'Brak pełnych danych modelu przed meczem.'},p,kind);
                        }catch(e){console.warn('Archiwum:',e.message);}
                        let added=0;
                        if(c.markets.some(x=>!x[0].startsWith('player:')))added+=scanAddMatch(c,d,league,model);
                        if(!Object.hasOwn(scannerBackupLeagues,league)&&c.markets.some(x=>x[0].startsWith('player:')))added+=scanAddPlayers(c,d,league);
                        if(!added)scanMissing++;
                    }catch(e){scanMissing++;scanErrors.push(f.home+' – '+f.away+': '+e.message);try{await archiveMark(archiveKey(league,f.id),{analysisIssue:'Analiza nieukończona: '+e.message});}catch(err){}}
                    scanRender();
                    await new Promise(resolve=>setTimeout(resolve,25));
                }
            }catch(e){scanErrors.push(scanLeagues[league]+': '+e.message);}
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
function scanChangeSelection(reset){scannerFields(reset);scanContext=null;scanPage=0;$('scanQuery').value='';$('scanResultFilters').hidden=true;$('scanResults').replaceChildren();$('scanStatus').textContent='Ustaw filtry i uruchom skaner.';}
$('scanMode').onchange=()=>scanChangeSelection(true);
$('scanMarket').onchange=()=>scanChangeSelection(false);
$('scanExactScore').onchange=()=>scanChangeSelection(false);
$('scanDate').onchange=()=>scanChangeSelection(false);$('scanLeague').onchange=()=>scanChangeSelection(false);$('scanRoster').onchange=()=>scanChangeSelection(false);
$('scanQuery').oninput=()=>{scanPage=0;scanRender();};$('scanSort').onchange=()=>{scanPage=0;scanRender();};$('scanExportCsv').onclick=scanCsv;
$('scanStart').onclick=scanRun;
$('scanStop').onclick=()=>{scanToken++;$('scanStop').disabled=true;$('scanStatus').textContent='Przerwanie po zakończeniu bieżącego pobrania…';};
for(const id of ['scanMin','scanSample'])$(id).oninput=()=>{scanPage=0;scanRender();};
scannerFields(true);


