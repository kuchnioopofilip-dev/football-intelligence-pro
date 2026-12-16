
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
const playerGroups=[
 ['Atak',['goals','assists','shots','shotsOnTarget','xG','xA','offsides','keyPasses']],
 ['Faule i kartki',['fouls','foulsDrawn','yellowCards','redCards']],
 ['Podania',['passes','accuratePasses','passAccuracy']],
 ['Obrona',['tackles','interceptions','clearances','blockedShots']],
 ['Bramkarz',['saves','goalsConceded']],
 ['Czas gry',['minutes']]
];
const playerDefaultStats=['goals','assists','shots','shotsOnTarget'];
const playerFilterKey='football-player-display-v1';
let playerPrefs={keys:[...playerDefaultStats],all:false,summary:true,forecasts:true,history:false,trends:true,opponent:true};
try{
    const v=JSON.parse(localStorage.getItem(playerFilterKey)||'null');
    if(v&&Array.isArray(v.keys))playerPrefs={keys:v.keys.filter(k=>typeof k==='string'),all:v.all===true,summary:v.summary!==false,forecasts:v.forecasts!==false,history:v.history===true,trends:v.trends!==false,opponent:v.opponent!==false};
}catch(e){}
function savePlayerPrefs(){try{localStorage.setItem(playerFilterKey,JSON.stringify(playerPrefs));}catch(e){}}
const playerFilters=document.createElement('div');
playerFilters.id='playerFilters';playerFilters.className='card';playerFilters.hidden=true;
$('playerOutput').before(playerFilters);
function playerFilterControl(keys,labels){
    playerFilters.hidden=false;
    playerFilters.replaceChildren();
    const h=document.createElement('h3');h.textContent='Wybierz statystyki do wyświetlenia';playerFilters.append(h);
    const note=document.createElement('p');note.className='muted';note.textContent='Filtr dotyczy średnich, prognoz i historii. Nie usuwa danych z ESPN.';playerFilters.append(note);
    const toolbar=document.createElement('div');toolbar.className='actions';playerFilters.append(toolbar);
    function button(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{fn();savePlayerPrefs();playerView();};toolbar.append(b);}
    button('Najważniejsze',()=>{playerPrefs.keys=[...playerDefaultStats];playerPrefs.all=false;});
    button('Zaznacz wszystkie',()=>{playerPrefs.all=true;});
    button('Odznacz wszystkie',()=>{playerPrefs.keys=[];playerPrefs.all=false;});
    const selected=k=>playerPrefs.all||playerPrefs.keys.includes(k);
    const change=(list,on)=>{
        const set=new Set(playerPrefs.all?keys:playerPrefs.keys);
        for(const k of list){if(on)set.add(k);else set.delete(k);}
        playerPrefs.keys=[...set];playerPrefs.all=false;savePlayerPrefs();playerView();
    };
    function checkbox(parent,label,checked,fn,indeterminate=false){
        const l=document.createElement('label');l.style.cssText='display:flex;align-items:center;gap:8px;margin:6px 0;cursor:pointer;line-height:1.35;';
        const c=document.createElement('input');c.type='checkbox';c.checked=checked;c.indeterminate=indeterminate;c.style.cssText='width:18px;height:18px;margin:0;flex:0 0 18px;';c.onchange=()=>fn(c.checked);
        const t=document.createElement('span');t.textContent=label;l.append(c,t);parent.append(l);
    }
    const box=document.createElement('details');box.open=playerFilters.dataset.expanded!=='0';box.ontoggle=()=>{playerFilters.dataset.expanded=box.open?'1':'0';};
    const sum=document.createElement('summary');sum.style.cursor='pointer';sum.textContent='Statystyki ('+keys.filter(selected).length+' / '+keys.length+')';box.append(sum);
    const grid=document.createElement('div');grid.className='grid';grid.style.marginTop='8px';box.append(grid);playerFilters.append(box);
    const grouped=new Set(playerGroups.flatMap(x=>x[1]));
    for(const [name,all] of [...playerGroups,['Pozostałe',keys.filter(k=>!grouped.has(k))]]){
        const list=all.filter(k=>keys.includes(k));if(!list.length)continue;
        const part=document.createElement('div');part.style.cssText='padding:8px 10px;border:1px solid rgba(140,160,185,.25);border-radius:8px;';
        const n=list.filter(selected).length;
        checkbox(part,name+' ('+n+'/'+list.length+')',n===list.length,on=>change(list,on),n>0&&n<list.length);
        const items=document.createElement('div');items.style.paddingLeft='14px';part.append(items);
        for(const k of list)checkbox(items,labels[k]||k,selected(k),on=>change([k],on));
        grid.append(part);
    }
    const views=document.createElement('div');views.style.marginTop='12px';
    const title=document.createElement('strong');title.textContent='Pokaż sekcje';views.append(title);
    for(const [key,label] of [['summary','Średnie statystyki'],['forecasts','Prawdopodobieństwa'],['history','Historia występów'],['trends','Wykres formy'],['opponent','Korekta względem rywala']]){
        checkbox(views,label,playerPrefs[key],on=>{playerPrefs[key]=on;savePlayerPrefs();playerView();});
    }
    playerFilters.append(views);
    if(!keys.length){const p=document.createElement('p');p.className='muted';p.textContent='Brak statystyk w wybranej próbie.';playerFilters.append(p);}
    return keys.filter(selected);
}
function renderPlayers(report){
    playerReport=report;
    playerFilters.hidden=true;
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
function playerPositionGroup(position){
    const p=String(position||'').trim().toLowerCase();
    if(/^(g|gk|goal\s*keeper|goalie|bramkarz)$/.test(p))return 'GK';
    if(/^(d|df|cb|lb|rb|lwb|rwb)$/.test(p)||/defend|back/.test(p))return 'DF';
    if(/^(m|mf|cm|dm|am|lm|rm|cdm|cam)$/.test(p)||/midfield/.test(p))return 'MF';
    if(/^(f|fw|st|cf|lw|rw|att)$/.test(p)||/forward|striker|winger|attack/.test(p))return 'FW';
    return '';
}
function playerContext(team,p,key){return team?.opponentContext?.[playerPositionGroup(p.position)]?.[key]||null;}
function playerPredict(rows,key,context=null){
    const raw=playerObs(rows,key).filter(x=>Number.isInteger(x.v));
    if(raw.length<3)return null;
    const minObs=raw.filter(x=>Number.isFinite(x.min)&&x.min>0&&x.min<=130);
    // Forecast per appearance; when minutes are observed, estimate the exposure
    // using the player's own recent appearances, never assume a full match.
    const useMinutes=minObs.length>=3&&minObs.length>=Math.ceil(raw.length*.6);
    const obs=useMinutes?minObs:raw;
    const W=obs.reduce((s,x)=>s+x.w,0);
    const expectedMinutes=useMinutes?Math.min(90,obs.reduce((s,x)=>s+x.w*x.min,0)/W):null;
    const baseMu=useMinutes?expectedMinutes*obs.reduce((s,x)=>s+x.w*x.v,0)/obs.reduce((s,x)=>s+x.w*x.min,0):obs.reduce((s,x)=>s+x.w*x.v,0)/W;
    const correction=context&&Number.isFinite(context.factor)&&context.targetN>=5&&context.referenceN>=5?Math.max(.8,Math.min(1.2,context.factor)):1;
    const mu=baseMu*correction;
    if(!Number.isFinite(mu)||mu<0||mu>200)return null;
    const avg=obs.reduce((s,x)=>s+x.v,0)/obs.length;
    const variance=obs.length>1?obs.reduce((s,x)=>s+(x.v-avg)**2,0)/(obs.length-1):0;
    // Use observed overdispersion only for comparable per-appearance data.
    let p,model='Poisson';
    try{
        if(!useMinutes&&variance>mu+1e-8&&mu>0&&obs.length>=5){p=nb(mu,variance);model='Ujemny dwumianowy';}
        else p=poisson(mu);
    }catch(e){return null;}
    return {n:obs.length,mu,baseMu,correction,context:context||null,expectedMinutes,model,p,empirical:obs.map(x=>x.v)};
}
function playerForecastRows(rows,keys,team=null,player=null){
    const result=[];
    for(const [key,name,lines] of playerMarkets){
        if(!keys.includes(key))continue;
        const ctx=player&&playerPrefs.opponent?playerContext(team,player,key):null;const pred=typeof routePlayerPredict==='function'?routePlayerPredict(rows,key,ctx):playerPredict(rows,key,ctx);
        if(!pred)continue;
        for(const line of lines){
            const over=pred.p.reduce((s,x,i)=>s+(i>line?x:0),0);
            const freq=pred.empirical.filter(x=>x>line).length/pred.n;
            result.push({key,name,line,over,under:1-over,freq,n:pred.n,mu:pred.mu,minutes:pred.expectedMinutes,model:pred.model,correction:pred.correction,context:pred.context});
        }
    }
    return result;
}
let playerTrendKey='',playerTrendLines={};
function playerTrendMount(el,rows,keys,labels){
    const card=document.createElement('div');card.className='card';
    const title=document.createElement('h3');title.textContent='Wykres formy zawodnika';card.append(title);
    const grid=document.createElement('div');grid.className='grid';card.append(grid);
    const field=(label,control)=>{const d=document.createElement('div'),l=document.createElement('label');l.textContent=label;d.append(l,control);grid.append(d);};
    const select=document.createElement('select');for(const k of keys)select.add(new Option(labels[k]||k,k));
    select.value=keys.includes(playerTrendKey)?playerTrendKey:keys[0];
    const input=document.createElement('input');input.type='number';input.min='0';input.max='10000';input.step='.5';
    const defaultLine=k=>playerMarkets.find(x=>x[0]===k)?.[2]?.[0]??.5;
    const setLine=()=>{input.value=playerTrendLines[select.value]??defaultLine(select.value);};
    setLine();field('Statystyka',select);field('Linia porównania',input);
    const chart=document.createElement('div');card.append(chart);el.append(card);
    function draw(){
        const k=select.value,line=Number(input.value);
        playerTrendKey=k;chart.replaceChildren();
        const validLine=input.value!==''&&Number.isFinite(line)&&line>=0&&line<=10000;
        const values=rows.slice().reverse().map(r=>({row:r,v:r.stats?.[k]}));
        const obs=values.filter(x=>Number.isFinite(x.v)&&x.v>=0);
        const info=document.createElement('p');info.className='muted';
        if(!obs.length){info.textContent='Brak obserwacji.';chart.append(info);return;}
        const n=obs.length,over=obs.filter(x=>x.v>line).length,eq=obs.filter(x=>x.v===line).length;
        info.textContent='Dostępne: '+n+'/'+values.length+' • Średnia: '+playerNumber(obs.reduce((s,x)=>s+x.v,0)/n)+(validLine?' • Powyżej: '+over+'/'+n+' ('+pct(over/n)+') • Poniżej: '+(n-over-eq)+'/'+n+' ('+pct((n-over-eq)/n)+')'+(eq?' • Równo: '+eq:''):'');
        chart.append(info);
        const scroll=document.createElement('div');scroll.style.cssText='overflow-x:auto;padding:8px 0;';
        const bars=document.createElement('div');bars.style.cssText='display:flex;align-items:flex-end;gap:6px;min-width:'+Math.max(300,values.length*46)+'px;position:relative;';
        const max=Math.max(1,...obs.map(x=>x.v),validLine?line:0);
        for(const x of values){
            const item=document.createElement('div');item.style.cssText='flex:1;min-width:40px;text-align:center;';
            const plot=document.createElement('div');plot.style.cssText='height:140px;position:relative;display:flex;align-items:flex-end;justify-content:center;border-bottom:1px solid #718096;';
            if(validLine){const marker=document.createElement('div');marker.style.cssText='position:absolute;width:100%;border-top:1px dashed #eab308;bottom:'+(line/max*100)+'%;';plot.append(marker);}
            const val=document.createElement('div');val.style.cssText='position:relative;width:65%;border-radius:4px 4px 0 0;background:'+(!Number.isFinite(x.v)?'#64748b':validLine&&x.v>line?'#4ce1b3':validLine&&x.v<line?'#e26d74':'#77aaff')+';height:'+(Number.isFinite(x.v)?Math.max(1,x.v/max*100):0)+'%;';plot.append(val);
            const num=document.createElement('strong');num.textContent=Number.isFinite(x.v)?playerNumber(x.v):'—';num.style.cssText='display:block;font-size:12px;';
            const date=document.createElement('small');date.textContent=String(x.row.date||'').slice(5);date.title=String(x.row.opponent||'');date.style.cssText='font-size:10px;display:block;';
            item.append(num,plot,date);item.title=String(x.row.opponent||'')+' • '+String(x.row.date||'');bars.append(item);
        }
        scroll.append(bars);chart.append(scroll);
        const legend=document.createElement('small');legend.textContent='Od najstarszego do najnowszego. Zielony = powyżej; czerwony = poniżej; niebieski = równo. — = brak danych. Żółta linia = wybrany próg.';chart.append(legend);
    }
    select.onchange=()=>{setLine();draw();};input.onchange=()=>{if(input.value!=='')playerTrendLines[select.value]=Number(input.value);draw();};draw();
}
function playerView(){
    const t=currentPlayerTeam(),p=t?.players.find(x=>x.id===$('playerPick').value),el=$('playerOutput');
    if(!p){playerFilters.hidden=true;el.textContent=t?'Brak wybranego zawodnika.':'Najpierw przeanalizuj mecz.';return;}
    const rows=selectedPlayerRows(p,Number($('playerN').value),$('playerVenue').value);
    const labels=playerReport.labels||{};
    const goalkeeper=/^(g|gk|goal\s*keeper|goalie|bramkarz)$/i.test(String(p.position||'').trim());
    const concededKey=k=>/^(goals?conceded|goals?against|goals?allowed|totalgoalsconceded|totalgoalsagainst|totalgoalsallowed|bramkistracone|straconebramki)$/i.test(String(k).replace(/[^a-z]/gi,''));
    const availableKeys=[...new Set(rows.flatMap(r=>Object.keys(r.stats||{})))].filter(k=>goalkeeper||(!concededKey(k)&&!concededKey(labels[k]||''))).sort((a,b)=>(a==='minutes'?-1:b==='minutes'?1:0)||String(labels[a]||a).localeCompare(labels[b]||b,'pl'));
    const keys=playerFilterControl(availableKeys,labels);
    const roster=p.matchRoster?(p.starter===true?'Pierwszy skład wg ESPN':'Zawodnik w składzie meczowym ESPN'):p.inSquad?'Kadra klubowa ESPN — skład na mecz niepotwierdzony':'Występował w historii drużyny — obecny skład niepotwierdzony';
    let html='<div class="card"><h2>'+esc(p.name)+'</h2><p class="muted">'+esc(t.name)+' • '+esc(p.position||'Pozycja nieznana')+(p.jersey?' • nr '+esc(p.jersey):'')+'</p><p>'+esc(roster)+'</p><p class="muted">Dane indywidualne z '+t.sourceMatches+' / '+t.historyMatches+' przeanalizowanych spotkań drużyny. Wybrana próba: '+rows.length+' występów. Większy zakres drużynowy wybierzesz w ustawieniach analizy meczu.</p></div>';
    if(!rows.length){el.innerHTML=html+'<div class="notice">Brak potwierdzonych historycznych występów w tym zakresie.</div>';return;}
    if(!keys.length){el.innerHTML=html+'<div class="notice">Wybierz statystyki w filtrze powyżej. Jeśli wybrany zawodnik ich nie ma, zaznacz dostępne pozycje.</div>';return;}
    if(!playerPrefs.summary&&!playerPrefs.forecasts&&!playerPrefs.history&&!playerPrefs.trends){el.innerHTML=html+'<div class="notice">Włącz przynajmniej jedną sekcję w filtrze.</div>';return;}
    if(playerPrefs.summary&&keys.length){
        html+='<div class="card"><h3>Wybrane statystyki</h3><div class="tablewrap"><table><tr><th>Statystyka</th><th>Średnia / występ</th><th>Na 90 min</th><th>Próba</th></tr>'+keys.map(k=>{
            const x=playerSummary(rows,k);const per90=k==='minutes'||/accuracy|pct|percent|percentage/i.test(k)?null:x.rate90;
            return '<tr><td>'+esc(labels[k]||k)+'</td><td>'+playerNumber(x.mean)+'</td><td>'+playerNumber(per90)+'</td><td>'+x.n+' / '+rows.length+'</td></tr>';
        }).join('')+'</table></div></div>';
    }
    if(playerPrefs.forecasts){
    const preds=playerForecastRows(rows,keys,t,p);
    html+='<div class="card"><h3>Prawdopodobieństwa indywidualne</h3><p class="muted">Warunkowo, jeśli zawodnik zagra; nie uwzględniają szansy wejścia na boisko. Poisson lub ujemny dwumianowy, waga ostatnich występów; model jeszcze nieskalibrowany. Korekta rywala (jeśli włączona): porównanie graczy tej samej pozycji w dostępnej historii, ograniczenie do ±20%; co najmniej 5 meczów rywala i 5 meczów odniesienia. Minimum 3 obserwacje dla każdej statystyki.</p>';
    if(preds.length){
        html+='<div class="tablewrap"><table><tr><th>Statystyka</th><th>Linia</th><th>Powyżej</th><th>Poniżej</th><th>Historycznie powyżej</th><th>n</th><th>Korekta rywala</th></tr>'+preds.map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+playerNumber(x.line)+'</td><td>'+pct(x.over)+'</td><td>'+pct(x.under)+'</td><td>'+pct(x.freq)+'</td><td>'+x.n+'</td><td>'+(x.context?((x.correction-1)*100).toLocaleString('pl-PL',{maximumFractionDigits:1})+'% (n='+x.context.targetN+'/'+x.context.referenceN+')':'—')+'</td></tr>').join('')+'</table></div>';
    }else html+='<p>Brak wystarczających danych lub modelu dla wybranych statystyk.</p>';
    html+='</div>';
    }
    if(playerPrefs.history)html+='<div class="card"><h3>Historia występów</h3><div class="tablewrap"><table><tr><th>Data</th><th>Rywal</th><th>Miejsce</th><th>Skład</th>'+keys.map(k=>'<th>'+esc(labels[k]||k)+'</th>').join('')+'</tr>'+rows.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.opponent)+'</td><td>'+esc(r.venue)+'</td><td>'+(r.starter===true?'Wyjściowy':r.starter===false?'Z ławki':'')+'</td>'+keys.map(k=>'<td>'+playerNumber(r.stats?.[k])+'</td>').join('')+'</tr>').join('')+'</table></div></div>';
    el.innerHTML=html;
    if(playerPrefs.trends)playerTrendMount(el,rows,keys,labels);
}
$('playerTeam').onchange=populatePlayerList;
for(const id of ['playerPick','playerN','playerVenue'])$(id).onchange=playerView;
