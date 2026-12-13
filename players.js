
/* ESPN individual player report. No zero imputation. */
var playerReport=null;
const playerMarkets=[
    ['goals','Bramki',[.5,1.5,2.5]],['assists','Asysty',[.5,1.5]],['shots','Strzały',[.5,1.5,2.5,3.5,4.5]],
    ['shotsOnTarget','Strzały celne',[.5,1.5,2.5,3.5]],['fouls','Faule popełnione',[.5,1.5,2.5,3.5]],
    ['foulsDrawn','Faule na zawodniku',[.5,1.5,2.5,3.5]],['yellowCards','Żółte kartki',[.5]],
    ['redCards','Czerwone kartki',[.5]],['offsides','Spalone',[.5,1.5,2.5]],['saves','Obrony',[.5,1.5,2.5,3.5,4.5,5.5]],
    ['tackles','Odbiory',[.5,1.5,2.5,3.5]],['interceptions','Przechwyty',[.5,1.5,2.5]],
    ['clearances','Wybicia',[.5,1.5,2.5,3.5]],['keyPasses','Kluczowe podania',[.5,1.5,2.5]],
    ['passes','Podania',[14.5,24.5,34.5,44.5,54.5]],['accuratePasses','Celne podania',[14.5,24.5,34.5,44.5]]
];
function renderPlayers(report){
    playerReport=report;
    $('playerTeam').replaceChildren();$('playerPick').replaceChildren();$('playerOutput').innerHTML='';
    if(!report||!Array.isArray(report.teams)){
        $('playerStatus').textContent='Najpierw wybierz i przeanalizuj mecz.';return;
    }
    for(const t of report.teams)$('playerTeam').add(new Option(t.name,t.id));
    const total=report.teams.reduce((n,t)=>n+t.players.length,0);
    $('playerStatus').textContent=total+' zawodników w dostępnych danych ESPN. '+(report.warnings||[]).join(' ');
    populatePlayerList();
}
function currentPlayerTeam(){return playerReport?.teams?.find(t=>String(t.id)===$('playerTeam').value);}
function populatePlayerList(){
    const t=currentPlayerTeam();
    $('playerPick').replaceChildren(new Option('Wybierz zawodnika…',''));
    if(!t){$('playerOutput').innerHTML='';return;}
    for(const p of t.players){
        let status=p.matchRoster?(p.starter===true?' • pierwszy skład':' • skład meczowy'):p.inSquad?' • kadra':' • historia';
        $('playerPick').add(new Option(p.name+status+' ('+p.history.length+' wyst.)',p.id));
    }
    if(t.players.length)$('playerPick').selectedIndex=1;
    playerView();
}
function selectedPlayerRows(p,n,venue){
    return (p.history||[]).filter(r=>venue==='all'||r.venue===venue).slice(0,n);
}
function playerObs(rows,key){
    return rows.map((r,i)=>({v:r.stats?.[key],min:r.stats?.minutes,w:2**(-i/8)})).filter(x=>Number.isFinite(x.v)&&x.v>=0);
}
function playerNumber(v){return Number.isFinite(v)?v.toLocaleString('pl-PL',{maximumFractionDigits:2}):'';}
function playerSummary(rows,key){
    const obs=playerObs(rows,key);
    if(!obs.length)return {n:0,mean:null,rate90:null,minutesN:0};
    const withMin=obs.filter(x=>Number.isFinite(x.min)&&x.min>0&&x.min<=130);
    return {n:obs.length,mean:obs.reduce((s,x)=>s+x.v,0)/obs.length,
        rate90:withMin.length?90*withMin.reduce((s,x)=>s+x.v,0)/withMin.reduce((s,x)=>s+x.min,0):null,minutesN:withMin.length};
}
function playerPredict(rows,key){
    const raw=playerObs(rows,key).filter(x=>Number.isInteger(x.v));
    if(raw.length<3)return null;
    const minObs=raw.filter(x=>Number.isFinite(x.min)&&x.min>0&&x.min<=130);
    // Forecast per appearance; when minutes are observed, estimate the exposure
    // using the player's own recent appearances, never assume a full match.
    const useMinutes=minObs.length>=3&&minObs.length>=Math.ceil(raw.length*.6);
    const obs=useMinutes?minObs:raw;
    const W=obs.reduce((s,x)=>s+x.w,0);
    const expectedMinutes=useMinutes?Math.min(90,obs.reduce((s,x)=>s+x.w*x.min,0)/W):null;
    const mu=useMinutes?expectedMinutes*obs.reduce((s,x)=>s+x.w*x.v,0)/obs.reduce((s,x)=>s+x.w*x.min,0):obs.reduce((s,x)=>s+x.w*x.v,0)/W;
    if(!Number.isFinite(mu)||mu<0||mu>200)return null;
    const avg=obs.reduce((s,x)=>s+x.v,0)/obs.length;
    const variance=obs.length>1?obs.reduce((s,x)=>s+(x.v-avg)**2,0)/(obs.length-1):0;
    // Use observed overdispersion only for comparable per-appearance data.
    let p,model='Poisson';
    try{
        if(!useMinutes&&variance>mu+1e-8&&mu>0&&obs.length>=5){p=nb(mu,variance);model='Ujemny dwumianowy';}
        else p=poisson(mu);
    }catch(e){return null;}
    return {n:obs.length,mu,expectedMinutes,model,p,empirical:obs.map(x=>x.v)};
}
function playerForecastRows(rows){
    const result=[];
    for(const [key,name,lines] of playerMarkets){
        const pred=playerPredict(rows,key);
        if(!pred)continue;
        for(const line of lines){
            const over=pred.p.reduce((s,x,i)=>s+(i>line?x:0),0);
            const freq=pred.empirical.filter(x=>x>line).length/pred.n;
            result.push({key,name,line,over,under:1-over,freq,n:pred.n,mu:pred.mu,minutes:pred.expectedMinutes,model:pred.model});
        }
    }
    return result;
}
function playerView(){
    const t=currentPlayerTeam(),p=t?.players.find(x=>x.id===$('playerPick').value),el=$('playerOutput');
    if(!p){el.textContent=t?'Brak wybranego zawodnika.':'Najpierw przeanalizuj mecz.';return;}
    const rows=selectedPlayerRows(p,Number($('playerN').value),$('playerVenue').value);
    const labels=playerReport.labels||{};
    const goalkeeper=/^(g|gk|goal\s*keeper|goalie|bramkarz)$/i.test(String(p.position||'').trim());
    const concededKey=k=>/^(goals?conceded|goals?against|goals?allowed|totalgoalsconceded|totalgoalsagainst|totalgoalsallowed|bramkistracone|straconebramki)$/i.test(String(k).replace(/[^a-z]/gi,''));
    const keys=[...new Set(rows.flatMap(r=>Object.keys(r.stats||{})))].filter(k=>goalkeeper||(!concededKey(k)&&!concededKey(labels[k]||''))).sort((a,b)=>(a==='minutes'?-1:b==='minutes'?1:0)||String(labels[a]||a).localeCompare(labels[b]||b,'pl'));
    const roster=p.matchRoster?(p.starter===true?'Pierwszy skład wg ESPN':'Zawodnik w składzie meczowym ESPN'):p.inSquad?'Kadra klubowa ESPN — skład na mecz niepotwierdzony':'Występował w historii drużyny — obecny skład niepotwierdzony';
    let html='<div class="card"><h2>'+esc(p.name)+'</h2><p class="muted">'+esc(t.name)+' • '+esc(p.position||'Pozycja nieznana')+(p.jersey?' • nr '+esc(p.jersey):'')+'</p><p>'+esc(roster)+'</p><p class="muted">Dane indywidualne z '+t.sourceMatches+' / '+t.historyMatches+' przeanalizowanych spotkań drużyny. Wybrana próba: '+rows.length+' występów. Większy zakres drużynowy wybierzesz w ustawieniach analizy meczu.</p></div>';
    if(!rows.length){el.innerHTML=html+'<div class="notice">Brak potwierdzonych historycznych występów w tym zakresie.</div>';return;}
    const minutes=playerSummary(rows,'minutes');
    html+='<div class="grid">'+metric('Występy w próbie',String(rows.length))+metric('Średnie minuty',minutes.mean===null?'—':playerNumber(minutes.mean))+metric('Gole / 90 min',playerNumber(playerSummary(rows,'goals').rate90)||'—')+metric('Strzały celne / 90 min',playerNumber(playerSummary(rows,'shotsOnTarget').rate90)||'—')+'</div>';
    if(keys.length){
        html+='<div class="card"><h3>Wszystkie dostępne statystyki</h3><div class="tablewrap"><table><tr><th>Statystyka</th><th>Średnia / występ</th><th>Na 90 min</th><th>Próba</th></tr>'+keys.map(k=>{
            const x=playerSummary(rows,k);const per90=k==='minutes'||/accuracy|pct|percent|percentage/i.test(k)?null:x.rate90;
            return '<tr><td>'+esc(labels[k]||k)+'</td><td>'+playerNumber(x.mean)+'</td><td>'+playerNumber(per90)+'</td><td>'+x.n+' / '+rows.length+'</td></tr>';
        }).join('')+'</table></div></div>';
    }
    const preds=playerForecastRows(rows);
    html+='<div class="card"><h3>Prawdopodobieństwa indywidualne</h3><p class="muted">Warunkowo, jeśli zawodnik zagra; nie uwzględniają szansy wejścia na boisko. Poisson lub ujemny dwumianowy, waga ostatnich występów; brak backtestingu i korekty rywala. Minimum 3 obserwacje dla każdej statystyki.</p>';
    if(preds.length){
        html+='<div class="tablewrap"><table><tr><th>Statystyka</th><th>Linia</th><th>Powyżej</th><th>Poniżej</th><th>Historycznie powyżej</th><th>n</th></tr>'+preds.map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+playerNumber(x.line)+'</td><td>'+pct(x.over)+'</td><td>'+pct(x.under)+'</td><td>'+pct(x.freq)+'</td><td>'+x.n+'</td></tr>').join('')+'</table></div>';
    }else html+='<p>Brak wystarczających danych do prognoz indywidualnych.</p>';
    html+='</div>';
    html+='<div class="card"><h3>Historia występów</h3><div class="tablewrap"><table><tr><th>Data</th><th>Rywal</th><th>Miejsce</th><th>Skład</th>'+keys.map(k=>'<th>'+esc(labels[k]||k)+'</th>').join('')+'</tr>'+rows.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.opponent)+'</td><td>'+esc(r.venue)+'</td><td>'+(r.starter===true?'Wyjściowy':r.starter===false?'Z ławki':'')+'</td>'+keys.map(k=>'<td>'+playerNumber(r.stats?.[k])+'</td>').join('')+'</tr>').join('')+'</table></div></div>';
    el.innerHTML=html;
}
$('playerTeam').onchange=populatePlayerList;
for(const id of ['playerPick','playerN','playerVenue'])$(id).onchange=playerView;
