
/* Private device-local archive; snapshots are never replaced with later probabilities. */
const archiveDB=new Promise((resolve,reject)=>{
    const req=indexedDB.open('football-intelligence-archive',1);
    req.onupgradeneeded=()=>{req.result.createObjectStore('matches',{keyPath:'key'});};
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
});
let archiveBusy=false,archiveSelected='',archiveRecords=[];
function archiveDateShift(day,offset){
    const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);
}
function archiveToday(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function archiveKey(league,id){return league+':'+String(id);}
async function archiveAll(){
    const db=await archiveDB;
    return new Promise((resolve,reject)=>{
        const req=db.transaction('matches','readonly').objectStore('matches').getAll();
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
}
function archiveIdentity(f,league=f?.leagueId){
    if(!f||!league||f.id==null||f.homeId==null||f.awayId==null||!Number.isFinite(f.kickoff))return null;
    return JSON.stringify([league,String(f.id),String(f.homeId),String(f.awayId),f.kickoff]);
}
function archiveEligible(p,f,league=f?.leagueId){
    return !!(p&&Number.isFinite(p.at)&&Number.isFinite(f?.kickoff)&&p.at<f.kickoff&&
        (!p.fixtureIdentity||p.fixtureIdentity===archiveIdentity(f,league)));
}
function archiveMergeRecord(old,item,snapshot,kind){
    const f={...item.fixture,leagueId:item.leagueId},identity=archiveIdentity(f),prev=old?.fixture;
    const previousIdentity=archiveIdentity(prev,item.leagueId),same=!prev||previousIdentity===identity;
    const merged={...old,key:archiveKey(item.leagueId,f.id),leagueId:item.leagueId,fixture:{...(same?prev:{}),...f},lastSeen:new Date().toISOString()};
    // A changed fixture identity or kickoff must not inherit another result or forecast.
    for(const k of ['basic','detailed'])if(merged[k]&&!merged[k].fixtureIdentity&&previousIdentity)merged[k]={...merged[k],fixtureIdentity:previousIdentity};
    if(same&&prev?.finished&&!f.finished&&!/CANCEL|POSTPON|ABANDON|CONFLICT|SUSPEND/i.test(f.status||'')){
        merged.fixture={...merged.fixture,finished:true,score:prev.score,ht:prev.ht,status:prev.status};
    }
    if(same&&f.finished&&prev?.finished&&JSON.stringify(f.score)===JSON.stringify(prev.score)&&!f.ht)merged.fixture.ht=prev.ht||null;
    if(!same){merged.settlementIssue='Zmieniono termin lub uczestników spotkania.';merged.resultAttempt=0;merged.forecastAttempt=0;merged.analysisIssue='';}
    if(item.settlementIssue!==undefined)merged.settlementIssue=item.settlementIssue;
    if(item.resultAttempt!==undefined)merged.resultAttempt=item.resultAttempt;
    if(item.analysisIssue!==undefined)merged.analysisIssue=item.analysisIssue;
    if(item.forecastAttempt!==undefined)merged.forecastAttempt=item.forecastAttempt;
    if(archiveEligible(snapshot,f)&&identity&&!archiveEligible(merged[kind],f)){
        merged[kind]={...snapshot,fixtureIdentity:identity};merged.analysisIssue='';
    }
    if(archiveEligible(merged.basic,f)||archiveEligible(merged.detailed,f))merged.analysisIssue='';
    return merged;
}
async function archiveMerge(item,snapshot=null,kind='basic'){
    const f=item.fixture,key=archiveKey(item.leagueId,f.id),db=await archiveDB;
    return new Promise((resolve,reject)=>{
        const tx=db.transaction('matches','readwrite'),store=tx.objectStore('matches'),req=store.get(key);
        req.onsuccess=()=>store.put(archiveMergeRecord(req.result,item,snapshot,kind));
        tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
}
async function archiveMark(key,patch){
    const db=await archiveDB;
    return new Promise((resolve,reject)=>{
        const tx=db.transaction('matches','readwrite'),store=tx.objectStore('matches'),req=store.get(key);
        req.onsuccess=()=>{if(req.result)store.put({...req.result,...patch});};
        tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
}
function archiveSnapshot(d,model,halves,at,kind,params){
    if(!model||!Number.isFinite(at)||at>=d.fixture.kickoff||Date.now()/1000>=d.fixture.kickoff||d.fixture.finished||!['STATUS_SCHEDULED','STATUS_PRE_GAME','STATUS_DELAYED',''].includes(d.fixture.status||''))return null;
    const o={at:Math.max(at,Date.now()/1000),kind,modelVersion:model.availability?.applied?'auto-router-availability-v1':model.goalModel?'auto-router-v1':model.strength?.active?'2026-12-15-sos-v1':'2026-12-13-v1',availability:model.availability?{applied:model.availability.applied,partial:model.availability.partial,baseline:model.availability.baseline,scaleH:model.availability.scaleH,scaleA:model.availability.scaleA,asOf:model.availability.asOf}:null,strength:model.strength||null,goalModel:model.goalModel||'Poisson',goalPolicy:model.goalPolicy||null,goalHP:model.hp,goalAP:model.ap,countPolicies:model.countPolicies||null,params,lambdaH:model.lh,lambdaA:model.la,
        oneXTwo:{'1':model.home,'X':model.draw,'2':model.away},btts:model.btts,
        totals:Object.fromEntries([.5,1.5,2.5,3.5,4.5,5.5].map(k=>[k,model.prob(c=>c.i+c.j>k)])),
        scores:model.cells.slice().sort((x,y)=>y.p-x.p).slice(0,20).map(c=>[c.i+':'+c.j,c.p]),
        halves:halves||null,nH:model.h.length,nA:model.a.length,leagueN:d.leagueN};
    if(kind==='detailed'){
        o.extra=d.extra||[];
        o.countMarkets=[];
        try{o.corners=cornerForecast(model);}catch(e){/* no sufficient data */}
        for(const [name,kf,ka,lines] of [
            ['Rzuty rożne','cf','ca',[5.5,7.5,8.5,9.5,10.5,11.5,12.5]],
            ['Żółte kartki','yf','ya',[1.5,2.5,3.5,4.5,5.5,6.5]],
            ['Strzały','sf','sa',[10.5,15.5,20.5,25.5,30.5,35.5]]
        ]){
            try{
                const h=countDist(model.h,model.a,kf,ka).p,a=countDist(model.a,model.h,kf,ka).p;
                const p=conv(h,a);
                o.countMarkets.push({name,totals:lines.map(k=>[k,p.reduce((v,x,i)=>v+(i>k?x:0),0)])});
            }catch(e){/* insufficient source observations: omit market */}
        }
    }
    return Number.isFinite(o.lambdaH)&&Number.isFinite(o.lambdaA)?o:null;
}
async function archiveSaveDetailed(d,model,halves){
    const league=d.fixture.leagueId||$('espnLeague').value;
    const p=archiveSnapshot(d,model,halves,d.generatedAt,'detailed',
        Object.fromEntries(['nh','na','vh','va','half','shrink','xw'].map(k=>[k,$(k).value])));
    await archiveMerge({fixture:d.fixture,leagueId:league},p,'detailed');
    if($('archive').classList.contains('active'))await archiveRender();
}
function archiveBasic(item,at,source='archive'){
    if(!item.data||!archiveAutoUpcoming(item.fixture))return null;
    const d=item.data;
    const identity=archiveIdentity(item.fixture,item.leagueId);
    if(!identity||identity!==archiveIdentity(d.fixture,item.leagueId)||!archiveAutoUpcoming(d.fixture))return null;
    const h=parse(d.h.join('\n')),a=parse(d.a.join('\n'));
    const params={bh:d.baseH,ba:d.baseA,w:0,half:8,s:3};
    if(!(params.bh>0&&params.ba>0)||h.length<3||a.length<3)return null;
    let m=make(h,a,{...params,strength:strengthPrepare(d,h,a)});
    if(typeof scannerBackupLeagues!=='undefined'&&Object.hasOwn(scannerBackupLeagues,item.leagueId))m.goalModel='Poisson · '+(d.provider||'historia ligowa');
    else if(typeof routeApply==='function')m=routeApply(m,d,{...params,defaultHistory:true},item.leagueId);
    let halves=null;try{halves=renderHalves(d,m,8,false);}catch(e){}
    const probs=[m.home,m.draw,m.away,m.btts];if(!probs.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||Math.abs(m.home+m.draw+m.away-1)>1e-5)return null;
    return archiveSnapshot(d,m,halves,at,'basic',{source,lastMatches:10,venue:'all',halfLife:8,shrink:3,xgWeight:0});
}
function archivePct(v){return Number.isFinite(v)?(100*v).toLocaleString('pl-PL',{minimumFractionDigits:1,maximumFractionDigits:2})+'%':'—';}
function archiveActualProbability(p,f){
    if(!f.score||!p)return null;
    const x=Array.isArray(p.goalHP)?p.goalHP:poisson(p.lambdaH),y=Array.isArray(p.goalAP)?p.goalAP:poisson(p.lambdaA);
    return (x[f.score[0]]??0)*(y[f.score[1]]??0);
}
function archiveResult(s){return s[0]>s[1]?'1':s[0]<s[1]?'2':'X';}
function archivePreferred(r){return [r.basic,r.detailed].filter(p=>archiveEligible(p,r.fixture,r.leagueId)).sort((a,b)=>a.at-b.at)[0]||null;}
function archiveDetails(key){
    archiveSelected=key;
    const r=archiveRecords.find(x=>x.key===key),el=$('archiveDetail');
    if(!r){el.innerHTML='';return;}
    const f=r.fixture;
    let html='<div class="card"><h2>'+esc(f.home)+' – '+esc(f.away)+'</h2><p class="muted">'+esc(f.date)+' '+esc(f.time)+' • '+esc(f.league)+'</p>';
    html+=f.score?'<h3>Rzeczywisty wynik: '+esc(f.score.join(':'))+(f.ht?' (HT '+esc(f.ht.join(':'))+')':'')+'</h3>':'<p>Brak potwierdzonego wyniku końcowego ESPN.</p>';
    if(!archivePreferred(r))html+='<p class="muted">Brak zapisanej prognozy sprzed rozpoczęcia. Nie rekonstruujemy jej po fakcie.</p>';
    html+='</div>';
    for(const [kind,p] of [['detailed',r.detailed],['basic',r.basic]]){
        if(!archiveEligible(p,f,r.leagueId))continue;
        const actual=f.score?archiveActualProbability(p,f):null;
        const result=f.score?archiveResult(f.score):null, htft=f.score&&f.ht?archiveResult(f.ht)+'/'+result:null;
        html+='<div class="card"><h3>'+(kind==='detailed'?'Prognoza szczegółowa — zapisana po analizie':'Prognoza automatyczna — model bramkowy')+'</h3><p class="muted">Zapis: '+esc(new Date(p.at*1000).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw'}))+' • '+esc(p.nH)+' / '+esc(p.nA)+' meczów. '+(kind==='basic'?'Bez xG i szczegółowych statystyk.':'Ustawienia z chwili analizy.')+'</p>';
        html+='<div class="grid">'+metric('Oczekiwane gole',fmt(p.lambdaH)+' : '+fmt(p.lambdaA))+(actual!==null?metric('Szansa na rzeczywisty wynik',archivePct(actual)):'')+'</div>';
        html+='<h3>1X2</h3>'+['1','X','2'].map(k=>pair(k+(k===result?' ✓':'') ,archivePct(p.oneXTwo[k]))).join('');
        html+=pair('BTTS – tak',archivePct(p.btts))+pair('BTTS – nie',archivePct(1-p.btts));
        html+='<h3>Powyżej / poniżej liczby goli</h3><table><tr><th>Linia</th><th>Powyżej</th><th>Poniżej</th></tr>'+Object.entries(p.totals).map(([k,v])=>'<tr><td>'+esc(k)+'</td><td>'+archivePct(v)+'</td><td>'+archivePct(1-v)+'</td></tr>').join('')+'</table>';
        html+='<h3>Dokładne wyniki — 20 najwyższych prawdopodobieństw</h3>'+p.scores.map(([k,v])=>pair(esc(k)+(f.score&&k===f.score.join(':')?' ✓':''),archivePct(v))).join('');
        if(p.corners){
            const c=p.corners;
            html+='<h3>Rzuty rożne — zapisana predykcja</h3>'+pair('λ gospodarzy',fmt(c.lambdaH))+pair('λ gości',fmt(c.lambdaA))+pair('λ łącznie',fmt(c.lambdaTotal))+pair('Gospodarze więcej',archivePct(c.home))+pair('Tyle samo',archivePct(c.draw))+pair('Goście więcej',archivePct(c.away));
        }
        if(Array.isArray(p.countMarkets)&&p.countMarkets.length){
            html+='<h3>Pozostałe rynki — zapisane szanse</h3>'+p.countMarkets.map(m=>'<h4>'+esc(m.name)+'</h4><table><tr><th>Linia łączna</th><th>Powyżej</th><th>Poniżej</th></tr>'+m.totals.map(([k,v])=>'<tr><td>'+esc(k)+'</td><td>'+archivePct(v)+'</td><td>'+archivePct(1-v)+'</td></tr>').join('')+'</table>').join('');
        }
        if(p.halves){
            const h=p.halves;
            html+='<h3>HT/FT</h3>'+Object.entries(h.htft).sort((a,b)=>b[1]-a[1]).map(([k,v])=>pair(esc(k)+(k===htft?' ✓':''),archivePct(v))).join('');
            html+='<h3>1X2 do przerwy / druga połowa</h3><table><tr><th>Typ</th><th>I połowa</th><th>II połowa</th></tr>'+['1','X','2'].map(k=>'<tr><td>'+k+'</td><td>'+archivePct(h.ht[k])+'</td><td>'+archivePct(h.second[k])+'</td></tr>').join('')+'</table>';
            html+='<h3>Gole w połowach</h3><table><tr><th>Linia</th><th>I over</th><th>I under</th><th>II over</th><th>II under</th></tr>'+[0,1,2].map(k=>'<tr><td>'+(k+.5)+'</td><td>'+archivePct(h.probs['h1over'+k])+'</td><td>'+archivePct(1-h.probs['h1over'+k])+'</td><td>'+archivePct(h.probs['h2over'+k])+'</td><td>'+archivePct(1-h.probs['h2over'+k])+'</td></tr>').join('')+'</table>';
            html+=pair('BTTS I połowa',archivePct(h.probs.btts1))+pair('BTTS II połowa',archivePct(h.probs.btts2));
            if(f.ht){const hp=poisson(h.l1h),ap=poisson(h.l1a);html+=pair('Szansa na rzeczywisty wynik HT',archivePct((hp[f.ht[0]]??0)*(ap[f.ht[1]]??0)));}
            html+='<h3>Dokładne wyniki HT</h3>'+h.htScores.map(([k,v])=>pair(esc(k),archivePct(v))).join('');
        }else html+='<p class="muted">HT/FT: brak wystarczających danych historycznych.</p>';
        html+='</div>';
    }
    el.innerHTML=html;
}
async function archiveRender(){
    archiveRecords=await archiveAll();
    const day=$('archiveDate').value,league=$('archiveLeague').value,filter=$('archiveFilter').value;
    const rows=archiveRecords.filter(r=>r.fixture.date===day&&(league==='all'||r.leagueId===league)&&(filter==='all'||filter==='predicted'&&archivePreferred(r)||filter==='finished'&&r.fixture.finished)).sort((a,b)=>a.fixture.kickoff-b.fixture.kickoff);
    const list=$('archiveList');list.replaceChildren();
    const note=document.createElement('p');note.className='muted';note.textContent=rows.length+' spotkań w widoku • '+archiveRecords.length+' w archiwum urządzenia';list.append(note);
    if(!rows.length){const p=document.createElement('p');p.textContent='Brak zapisanych meczów dla wybranych filtrów.';list.append(p);}
    for(const r of rows){
        const f=r.fixture,button=document.createElement('button');button.type='button';button.style.cssText='display:block;width:100%;text-align:left;margin:6px 0;padding:12px;';
        const p=archivePreferred(r);
        button.textContent=f.time+' | '+f.league+' | '+f.home+' – '+f.away+(f.score?' | '+f.score.join(':'):'')+' | '+(p?'Prognoza zapisana':'Bez prognozy');
        button.onclick=()=>archiveDetails(r.key);list.append(button);
    }
    if(!rows.some(r=>r.key===archiveSelected)){$('archiveDetail').innerHTML='';archiveSelected='';}else archiveDetails(archiveSelected);
}
async function archiveSync(days){
    if(archiveBusy)return;
    archiveBusy=true;$('archiveSync').disabled=true;
    const leagues=$('archiveLeague').value==='all'?Object.keys(espnLeagues):[$('archiveLeague').value];
    let done=0,errors=[],total=days.length*leagues.length;
    try{
        for(const day of days){
            for(let i=0;i<leagues.length;i+=1){
                await Promise.all(leagues.slice(i,i+1).map(async league=>{
                    try{
                        const d=await callApi('archive/day',{date:day,league,predict:day>=archiveToday()?'1':'0'});
                        for(const item of d.matches){
                            let snapshot=null;
                            try{snapshot=archiveBasic(item,d.generatedAt);}catch(e){errors.push(espnLeagues[league]+': model niedostępny');}
                            await archiveMerge(item,snapshot);
                        }
                        if(d.warning)errors.push(espnLeagues[league]+': '+d.warning);
                    }catch(e){errors.push(espnLeagues[league]+': '+e.message);}
                    finally{done++;$('archiveStatus').textContent='Synchronizacja: '+done+' / '+total+' lig i dat.';}
                }));
                if($('archive').classList.contains('active'))await archiveRender();
                while(typeof apiBusy!=='undefined'&&apiBusy)await new Promise(r=>setTimeout(r,500));
            }
        }
        $('archiveStatus').textContent=errors.length?'Zapisano dostępne dane. Problemy: '+[...new Set(errors)].join(' • '):'Synchronizacja zakończona. Dane zapisane na tym urządzeniu.';
        await archiveRender();
    }catch(e){$('archiveStatus').textContent='Błąd zapisu archiwum: '+e.message;}
    finally{archiveBusy=false;$('archiveSync').disabled=false;}
}
$('archiveDate').value=archiveToday();
for(const [id,name] of Object.entries(espnLeagues))$('archiveLeague').add(new Option(name,id));
for(const id of ['archiveDate','archiveLeague','archiveFilter'])$(id).onchange=()=>archiveRender().catch(e=>$('archiveStatus').textContent=e.message);
$('archiveSync').onclick=()=>archiveSync([$('archiveDate').value]);
$('archiveExport').onclick=async()=>{
    try{
        const records=await archiveAll(),url=URL.createObjectURL(new Blob([JSON.stringify({version:1,records},null,2)],{type:'application/json'}));
        const a=document.createElement('a');a.href=url;a.download='football-archive-'+archiveToday()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){$('archiveStatus').textContent=e.message;}
};
$('archiveImport').onclick=()=>$('archiveFile').click();
$('archiveFile').onchange=async()=>{
    try{
        const file=$('archiveFile').files[0];if(!file)return;
        if(file.size>100*1024*1024)throw Error('Plik kopii jest za duży.');
        const d=JSON.parse(await file.text());
        if(d.version!==1||!Array.isArray(d.records))throw Error('Nieprawidłowy format kopii.');
        for(const r of d.records){
            if(!r.fixture||!Object.hasOwn(espnLeagues,r.leagueId)||!Number.isFinite(r.fixture.kickoff)||!Number.isFinite(r.fixture.id))continue;
            // Accept only structurally valid saved snapshots; they are user-imported, not independently verified.
            await archiveMerge({fixture:r.fixture,leagueId:r.leagueId});
            for(const k of ['basic','detailed']){
                const p=r[k];
                if(p&&archiveEligible(p,r.fixture)&&Number.isFinite(p.lambdaH)&&p.lambdaH>=0&&p.lambdaH<=100&&Number.isFinite(p.lambdaA)&&p.lambdaA>=0&&p.lambdaA<=100&&p.oneXTwo&&Array.isArray(p.scores)&&p.totals)await archiveMerge({fixture:r.fixture,leagueId:r.leagueId},p,k);
            }
        }
        $('archiveStatus').textContent='Wczytano kopię użytkownika. Nie zweryfikowano niezależnie jej zawartości.';await archiveRender();
    }catch(e){$('archiveStatus').textContent='Błąd importu: '+e.message;}
    finally{$('archiveFile').value='';}
};
document.querySelector('[data-tab="archive"]').addEventListener('click',()=>archiveRender().catch(e=>$('archiveStatus').textContent=e.message));

/* Automatic prospective forecast queue. One request per league/day, no all-leagues
   history fan-out and no changes to the user's filters. A missing/failed forecast
   is retried in five minutes; saved forecasts and completed matches are immutable. */
let archiveAutoBusy=false,archiveAutoTimer=null,archiveAutoActive='',archiveAutoLastNotice='',archiveAutoRequests=new Map();
function archiveAutoUpcoming(f,now=Date.now()/1000){
    return !!(f&&Number.isFinite(f.kickoff)&&f.kickoff>now&&!f.finished&&
        ['STATUS_SCHEDULED','STATUS_PRE_GAME','STATUS_DELAYED',''].includes(f.status||'')&&
        (!f.state||f.state==='pre'));
}
function archiveAutoSupported(league){return Object.hasOwn(espnLeagues,league)||(typeof scannerBackupLeagues!=='undefined'&&Object.hasOwn(scannerBackupLeagues,league));}
function archiveAutoGroups(records,requested=[],now=Date.now()){
    const groups=new Map();
    for(const r of records){
        const f=r.fixture;
        if(!f||!archiveAutoSupported(r.leagueId)||!archiveIdentity(f,r.leagueId)||!archiveAutoUpcoming(f,now/1000)||archivePreferred(r)||now-(r.forecastAttempt||0)<300000)continue;
        const key=r.leagueId+'|'+f.date;
        if(!groups.has(key))groups.set(key,{key,league:r.leagueId,day:f.date,first:f.kickoff,records:[]});
        const g=groups.get(key);g.first=Math.min(g.first,f.kickoff);g.records.push(r);
    }
    for(const q of requested){
        if(!archiveAutoSupported(q.league)||q.day<archiveToday()||q.day>archiveDateShift(archiveToday(),7)||now-(q.at||0)<300000)continue;
        const key=q.league+'|'+q.day;
        if(!groups.has(key))groups.set(key,{key,league:q.league,day:q.day,first:Infinity,records:[]});
    }
    return [...groups.values()].sort((a,b)=>a.first-b.first||a.day.localeCompare(b.day)||a.league.localeCompare(b.league));
}
function archiveAutoNotice(value){
    archiveAutoLastNotice=value;
    for(const id of ['btAutoStatus','fiDashForecastStatus']){const el=$(id);if(el)el.textContent=value;}
}
function archiveAutoKick(delay=1200){
    if(archiveAutoTimer!==null||archiveAutoBusy)return;
    archiveAutoTimer=setTimeout(()=>{archiveAutoTimer=null;archiveAutoRun().catch(e=>{archiveAutoNotice('Automatyczne prognozy: '+e.message);});},delay);
}
async function archiveAutoSchedule(fixtures){
    for(const f of fixtures||[]){
        const league=f?.leagueId;
        if(!archiveAutoSupported(league)||!archiveIdentity(f,league)||!f.date)continue;
        // Coupon/dash fixture data may be a leaner projection. Preserve
        // originally confirmed results rather than replacing them with nulls.
        await archiveMerge({fixture:f,leagueId:league});
    }
    archiveAutoKick();
}
function archiveAutoRequest(league,day){
    if(!archiveAutoSupported(league)||day<archiveToday()||day>archiveDateShift(archiveToday(),7))return;
    const key=league+'|'+day;
    if(!archiveAutoRequests.has(key))archiveAutoRequests.set(key,{league,day,at:0});
    archiveAutoKick();
}
function archiveAutoOtherBusy(){
    return archiveBusy||(typeof apiBusy!=='undefined'&&apiBusy)||(typeof scanBusy!=='undefined'&&scanBusy)||(typeof btRefreshing!=='undefined'&&btRefreshing)||
        ['nbcStop','fcStop','hcStop','tcStop'].some(id=>$(id)&&!$(id).disabled);
}
async function archiveAutoRun(){
    if(archiveAutoBusy||document.hidden)return;
    if(archiveAutoOtherBusy()){archiveAutoKick(3500);return;}
    archiveAutoBusy=true;let next=false;
    try{
        const records=await archiveAll(),now=Date.now();
        const groups=archiveAutoGroups(records,[...archiveAutoRequests.values()],now);
        if(!groups.length){
            const waiting=records.filter(r=>r.fixture&&archiveAutoSupported(r.leagueId)&&archiveAutoUpcoming(r.fixture,now/1000)&&!archivePreferred(r));
            archiveAutoNotice(waiting.length?'Automatyczne prognozy: '+waiting.length+' spotkań oczekuje na ponowienie pobrania danych.':'Automatyczne prognozy włączone · brak oczekujących meczów w pobranym terminarzu.');
            return;
        }
        // Process a single league at a time, then yield to the UI/other tools.
        const g=groups[0],at=Date.now();archiveAutoActive=g.key;
        archiveAutoNotice('Automatyczna analiza: '+(espnLeagues[g.league]||(typeof scanLeagues!=='undefined'?scanLeagues[g.league]:g.league)||g.league)+' · '+g.day+' · '+groups.length+' grup w kolejce.');
        const req=archiveAutoRequests.get(g.key);if(req)req.at=at;
        // Persist attempt timestamps before a request so a reload cannot create
        // a waterfall of duplicate requests.
        for(const r of g.records)await archiveMark(r.key,{forecastAttempt:at});
        const known=new Map(records.filter(r=>r.leagueId===g.league&&r.fixture?.date===g.day).map(r=>[String(r.fixture.id),r]));
        const returned=new Set();let made=0,missing=0;
        try{
            const isESPN=Object.hasOwn(espnLeagues,g.league);
            const res=await callApi(isESPN?'archive/day':'football/scanner-day',{date:g.day,league:g.league,predict:'1'});
            if(!Array.isArray(res?.matches))throw Error('Niekompletna odpowiedź źródła.');
            for(const item of res.matches){
                const f=item?.fixture;
                if(!f||f.date!==g.day||String(item.leagueId||f.leagueId)!==g.league||!archiveIdentity(f,g.league))continue;
                returned.add(String(f.id));
                const old=known.get(String(f.id));
                const has=old&&archiveIdentity(old.fixture,g.league)===archiveIdentity(f,g.league)&&archivePreferred(old);
                let p=null,issue='';
                if(archiveAutoUpcoming(f)&&!has){
                    try{p=archiveBasic({...item,leagueId:g.league},item.data?.generatedAt||res.generatedAt,'automatyczny terminarz');}catch(e){issue='Nie udało się obliczyć modelu z dostępnych danych.';}
                    if(!p){missing++;issue=issue||res.warning||'Za mało potwierdzonych danych historycznych do prognozy.';}
                    else made++;
                }
                await archiveMerge({fixture:f,leagueId:g.league,forecastAttempt:at,...(issue?{analysisIssue:issue}:{})},p,'basic');
                await new Promise(resolve=>setTimeout(resolve,0));
            }
            for(const r of g.records)if(!returned.has(String(r.fixture.id)))await archiveMark(r.key,{forecastAttempt:at,analysisIssue:'Źródło nie potwierdziło spotkania w aktualnym terminarzu.'});
            archiveAutoRequests.delete(g.key);
            archiveAutoNotice('Automatyczna analiza: zapisano '+made+' nowych prognoz'+(missing?' · '+missing+' bez wystarczających danych.':'.'));
        }catch(e){
            for(const r of g.records)await archiveMark(r.key,{forecastAttempt:at,analysisIssue:'Źródło chwilowo niedostępne — ponowienie automatyczne.'});
            archiveAutoNotice('Automatyczna analiza: chwilowy brak danych. Spróbujemy ponownie.');
        }
        next=true;
        if($('backtest')?.classList.contains('active')&&typeof btRender==='function')await btRender();
        if($('archive')?.classList.contains('active'))await archiveRender();
    }finally{
        archiveAutoBusy=false;archiveAutoActive='';
        if(next)archiveAutoKick(1700);
    }
}
archiveRender().catch(e=>$('archiveStatus').textContent='Pamięć przeglądarki niedostępna: '+e.message);
$('archiveStatus').textContent='Automatyczny zapis prognoz z pobranego terminarza jest włączony. Pełna synchronizacja na żądanie.';
document.addEventListener('visibilitychange',()=>{if(!document.hidden)archiveAutoKick(300);});
setInterval(()=>archiveAutoKick(100),60000);
setTimeout(()=>archiveAutoKick(100),3500);
