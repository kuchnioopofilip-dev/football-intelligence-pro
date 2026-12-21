/* Superbet PL read-only offer verification and model comparison. */
const sbSupported=new Set(['1x2','ht','second','htft','btts','btts1','btts2','score','goals','goals1','goals2','corners','corners1','corner1x2','shots','player:shots','player:shotsOnTarget','player:goals','player:assists','player:tackles']);
const sbName=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/ł/g,'l').replace(/ø/g,'o').replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,' ').trim();
function sbPlayerSide(r){
    if(!r.player)return null;
    const id=String(r.teamId??''), home=String(r.fixture?.homeId??''), away=String(r.fixture?.awayId??'');
    if(!id||!home||!away||home===away)return null;
    return id===home?'1':id===away?'2':null;
}
function sbRowKey(r){
    const player=sbName(r.player),side=sbPlayerSide(r);
    if(r.player&&(!player||!side))return null;
    if(r.lineMarket&&sbSupported.has(r.lineMarket)&&Number.isFinite(r.line)&&['over','under'].includes(r.direction))
        return JSON.stringify([r.lineMarket,r.line,r.direction,player,side]);
    if(r.player)return null;
    const match=scannerMatchMarkets.find(x=>r.event.startsWith(x[1]+' — '));
    if(!match||!sbSupported.has(match[0]))return null;
    return JSON.stringify([match[0],null,r.event.slice(match[1].length+3),'',null]);
}
function sbQuoteKey(q){
    const player=sbName(q.player),side=q.player?String(q.teamSide??''):null;
    if(!sbSupported.has(q.market)||!Number.isFinite(q.price)||q.price<=1||q.player&&(!player||!['1','2'].includes(side)))return null;
    return JSON.stringify([q.market,q.line??null,q.side,player,side]);
}
function sbQuoteIndex(quotes){
    const result=new Map();
    for(const q of quotes||[]){
        const key=sbQuoteKey(q);
        if(key)result.set(key,result.has(key)?null:q);
    }
    return result;
}
function sbFixtureKey(r){return JSON.stringify([String(r.fixture.id),String(r.league||r.fixture.leagueId||'')]);}
function sbPlayerKey(r){return JSON.stringify([sbFixtureKey(r),sbPlayerSide(r),sbName(r.player)]);}
function sbPlayerAmbiguities(rows){
    const ids=new Map();
    for(const r of rows)if(r.player){
        const k=sbPlayerKey(r),set=ids.get(k)||new Set();set.add(String(r.playerId??''));ids.set(k,set);
    }
    return new Set([...ids].filter(([,set])=>set.size!==1||set.has('')).map(([k])=>k));
}
function sbRowQuote(r,index,ambiguous){
    const key=sbRowKey(r);
    if(!key||r.player&&ambiguous.has(sbPlayerKey(r)))return null;
    return index.get(key)||null;
}
function sbFresh(s,now,maxAge){return !!s&&Number.isFinite(s.at)&&s.at>0&&now-s.at<maxAge&&s.at<=now+60000;}
function sbMetrics(p,odds,factor){
    if(!Number.isFinite(p)||p<=0||p>1||!Number.isFinite(odds)||odds<=1||!Number.isFinite(factor)||factor<=0||factor>1)return null;
    return {fair:1/p,breakEven:1/(p*factor),implied:1/odds,ev:p*odds-1,net:p*odds*factor-1};
}
(function(){
    const style=document.createElement('style');style.textContent=`
    #sbPanel{border-color:#376054}#sbPanel h2{margin-bottom:4px}#sbPanel .sb-controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:10px;align-items:end;margin:12px 0}
    #sbPanel .sb-check{display:flex;align-items:center;gap:8px;line-height:1.4;margin:8px 0;font-size:13px}#sbPanel .sb-check input{width:18px;height:18px;min-height:0;flex:0 0 18px;accent-color:#87f1b4}
    #sbPanel .sb-match{margin:14px 0 0;border:1px solid #344857;border-radius:12px;overflow:hidden}#sbPanel .sb-match-title{padding:10px 12px;background:#1a2934;color:#eef8fc}#sbPanel .sb-match-title small{display:block;color:#a8b8c5;margin-top:3px}
    #sbPanel .sb-row{display:grid;grid-template-columns:minmax(0,2fr) repeat(4,minmax(0,1fr));gap:10px;padding:12px;border-top:1px solid #28394a;align-items:center}
    #sbPanel .sb-row small{display:block;color:#a5b7c8;font-size:11px;line-height:1.3;margin-bottom:3px}#sbPanel .sb-row strong{display:block;overflow-wrap:anywhere}#sbPanel .sb-event{font-size:13px;color:#e4edf5}#sbPanel .sb-pos{color:#8af2b8}#sbPanel .sb-neg{color:#ffabb2}#sbPanel .sb-meta{padding:8px 0;color:#a6bacb;font-size:12px}
    #sbPanel .sb-actions{display:flex;gap:8px;flex-wrap:wrap}#sbPanel .sb-actions button{flex:1}
    @media(max-width:650px){#sbPanel .sb-row{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}#sbPanel .sb-event{grid-column:1/-1}#sbPanel .sb-row strong{font-size:15px}}
    `;document.head.append(style);
    const panel=document.createElement('div');panel.className='card';panel.id='sbPanel';
    panel.innerHTML='<h2>Superbet PL · porównanie kursów</h2><p class="muted">Bezpośrednia publiczna oferta Superbet PL, bez konta i klucza API. Porównujemy tylko zgodny mecz, rynek, linię i wynik. Modele mogą się mylić. Główne wyniki skanera pokazują aktywne linie. Ranking nadwyżki dla zawodników wymaga potwierdzonego pierwszego składu; historia obejmuje wszystkie występy.</p><label class="sb-check"><input id="sbAuto" type="checkbox" checked disabled> Pobieraj kursy automatycznie także w trybie pełnych prognoz</label><div class="sb-controls"><div><label for="sbNetFactor">Stawka mnożona przez kurs (%)</label><input id="sbNetFactor" type="number" min="1" max="100" step="1" value="88"></div><div><label for="sbMinimum">Min. nadwyżka modelowa (%)</label><input id="sbMinimum" type="number" min="-100" max="1000" step="1" value="0"></div><div><label class="sb-check"><input id="sbPositive" type="checkbox" checked> Tylko nadwyżka powyżej minimum</label></div></div><div class="sb-actions"><button type="button" class="primary" id="sbLoad" disabled>Pobierz kursy Superbet</button><button type="button" id="sbStop" disabled>Przerwij pobieranie</button></div><p id="sbStatus" class="muted" role="status">Sprawdzanie trybu źródła…</p><div id="sbMatches"></div><button id="sbMore" type="button" hidden>Pokaż więcej wyników</button><p class="muted">Obliczenie: p × kurs × część stawki − 1. Domyślne 88% uwzględnia standardowe potrącenie 12% od stawki; bez promocji, zwrotów i podatku od wysokiej wygranej. Kursy zmieniają się — sprawdź aktualną ofertę. Porównanie nie składa zakładów.</p>';
    $('scanner').firstElementChild.insertAdjacentElement('afterend',panel);
    // Sequential requests; manual refresh in bounded batches. Automatic scan verifies every candidate fixture.
    const BATCH=24, MAX_AGE=300000;
    let enabled=false,busy=false,token=0,context=null,state=new Map(),count=50,detail='',sourceError='';
    const modelGroups=scanVisibleGroups, originalRender=scanRender;
    let memoRows=null,memoLength=-1,memoAmbiguous=new Set(),memoGroups=null;
    function ambiguities(){if(memoRows!==scanRows||memoLength!==scanRows.length){memoRows=scanRows;memoLength=scanRows.length;memoAmbiguous=sbPlayerAmbiguities(scanRows);memoGroups=null;}return memoAmbiguous;}
    function reset(){
        token++;busy=false;context=scanContext;state=new Map();count=50;detail='';
        $('sbStop').disabled=true;$('sbMatches').replaceChildren();$('sbMore').hidden=true;
        if(enabled)$('sbStatus').textContent='Po skanowaniu zweryfikujemy publiczną ofertę dla kandydatów.';
    }
    function candidateGroups(groups){
        const ambiguous=ambiguities();
        return groups.map(g=>({...g,rows:g.rows.filter(r=>sbRowKey(r)&&(!r.player||!ambiguous.has(sbPlayerKey(r))))})).filter(g=>g.rows.length);
    }
    // Never use filtered scanVisibleGroups here: unavailable rows must not prevent fetching their offer.
    function sourceGroups(){return scanContext?candidateGroups(modelGroups()):[];}
    function fetchGroups(){if(!scanContext)return [];ambiguities();if(!memoGroups)memoGroups=candidateGroups(scanGroupRows(scanRows,0,3));return memoGroups.filter(g=>scanUpcoming(g.fixture));}
    function eligible(groups=fetchGroups()){
        const now=Date.now();return groups.filter(g=>!sbFresh(state.get(g.key),now,MAX_AGE));
    }
    function currentQuote(g,r,ambiguous,now=Date.now()){
        const s=state.get(g.key);
        if(!s?.data?.matched||!sbFresh(s,now,MAX_AGE))return null;
        return sbRowQuote(r,s.index,ambiguous);
    }
    scanVisibleGroups=function(){
        const only=$('sbOnlyOffer').checked,now=Date.now();
        if(only&&scanBusy)return [];
        const groups=modelGroups();
        const ambiguous=ambiguities();
        const verified=groups.map(g=>({...g,rows:g.rows.flatMap(r=>{
            const q=currentQuote(g,r,ambiguous,now);
            if(!q)return only?[]:[r];
            return [{...r,sbPrice:q.price,sbFetchedAt:state.get(g.key).at}];
        })})).filter(g=>g.rows.length);
        if(only&&$('scanSort').value==='probability')verified.sort((a,b)=>b.rows[0].p-a.rows[0].p||a.fixture.kickoff-b.fixture.kickoff||a.key.localeCompare(b.key));
        return verified;
    };
    scanOfferSummary=function(){
        if(!$('sbOnlyOffer').checked)return 'Tryb pełnych prognoz: zdarzenia bez potwierdzonego kursu mogą nie występować u bukmachera.';
        if(scanBusy)return 'Filtr Superbet jest aktywny. Zdarzenia pojawią się po sprawdzeniu oferty.';
        if(!enabled)return 'Linie niepotwierdzone są ukryte. '+(sourceError||'Oczekiwanie na publiczne źródło Superbet.');
        const groups=fetchGroups(),now=Date.now();
        const done=groups.filter(g=>sbFresh(state.get(g.key),now,MAX_AGE));
        const matched=done.filter(g=>state.get(g.key)?.data?.matched).length;
        if(!groups.length)return 'Brak porównywalnych rynków w aktualnym zestawie modeli (np. żółte kartki). Wyłącz filtr Superbet, aby zobaczyć wszystkie prognozy.';
        return 'Tylko aktywna oferta Superbet: '+done.length+'/'+groups.length+' meczów sprawdzonych, '+matched+' dopasowanych. Niezweryfikowane i wygasłe linie są ukryte. '+(busy?'Trwa weryfikacja…':done.length<groups.length?'Użyj przycisku „Pobierz kursy Superbet”, aby sprawdzić pozostałe.':'');
    };
    function updateButtons(){
        if(!enabled||scanBusy){$('sbLoad').disabled=true;$('sbStop').disabled=!busy;return;}
        const groups=fetchGroups(),can=!busy&&!!scanContext&&groups.length>0,pending=eligible(groups).length;
        $('sbLoad').disabled=!can;$('sbStop').disabled=!busy;
        $('sbLoad').textContent=pending?'Pobierz kursy Superbet ('+Math.min(BATCH,pending)+' meczów)':'Odśwież kursy Superbet';
    }
    function pairs(groups,factor,min){
        const only=$('sbPositive').checked,now=Date.now(),ambiguous=ambiguities();
        return groups.map(g=>{
            const s=state.get(g.key);
            if(!s?.data?.matched||!sbFresh(s,now,MAX_AGE))return {...g,rows:[]};
            const rows=g.rows.flatMap(r=>{
                if(r.player&&r.roster!=='Pierwszy skład')return [];
                const q=currentQuote(g,r,ambiguous,now);if(!q)return [];
                const m=sbMetrics(r.p,q.price,factor);if(!m||only&&m.net<=min)return [];
                return [{r,q,m,at:s.at}];
            }).sort((a,b)=>b.m.net-a.m.net||b.r.p-a.r.p);
            return {...g,rows};
        }).filter(g=>g.rows.length).sort((a,b)=>b.rows[0].m.net-a.rows[0].m.net);
    }
    function render(){
        if(context!==scanContext)reset();
        updateButtons();
        if(!enabled||scanBusy)return;
        const el=$('sbMatches');el.replaceChildren();$('sbMore').hidden=true;
        if(!scanContext)return;
        const groups=sourceGroups(),factor=Number($('sbNetFactor').value)/100,min=Number($('sbMinimum').value)/100;
        if(!Number.isFinite(factor)||factor<=0||factor>1||$('sbMinimum').value===''||!Number.isFinite(min)||min< -1||min>10){el.textContent='Sprawdź zakres filtrów porównania.';return;}
        const all=fetchGroups(),now=Date.now(),done=all.filter(g=>sbFresh(state.get(g.key),now,MAX_AGE)).length;
        const matched=all.filter(g=>state.get(g.key)?.data?.matched&&sbFresh(state.get(g.key),now,MAX_AGE)).length;
        const rows=pairs(groups,factor,min),n=rows.reduce((s,g)=>s+g.rows.length,0);
        if(!busy)$('sbStatus').textContent=(detail?detail+' · ':'')+(!all.length?'Brak porównywalnych rynków. · ':'')+done+'/'+all.length+' meczów sprawdzonych · '+matched+' dopasowanych · '+n+' zdarzeń spełnia filtry. Kursy starsze niż 5 minut są ukrywane.';
        if(!state.size)return;
        if(!n){const p=document.createElement('p');p.className='muted';p.textContent='Brak aktualnych kursów zgodnych z filtrami lub brak dodatniej nadwyżki modelowej. Nieznane kursy nie są zastępowane szacunkami. Kursy zawodników są porównywane dopiero po potwierdzeniu pierwszego składu.';el.append(p);return;}
        let remaining=count;
        for(const g of rows){
            if(remaining<=0)break;
            const block=document.createElement('div');block.className='sb-match';
            const title=document.createElement('div');title.className='sb-match-title';
            title.innerHTML='<strong>'+esc(g.fixture.home+' – '+g.fixture.away)+'</strong><small>'+esc([g.fixture.time,g.fixture.league].filter(Boolean).join(' · '))+'</small>';block.append(title);
            for(const {r,q,m,at} of g.rows.slice(0,remaining)){
                const box=document.createElement('div');box.className='sb-row';
                const fmtNum=v=>v.toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2});
                const signed=v=>(v>0?'+':'')+(v*100).toLocaleString('pl-PL',{maximumFractionDigits:2})+'%';
                const label=r.player?r.player+' · '+r.event:r.event;
                const cell=(title,value,cls='')=>'<div><small>'+title+'</small><strong class="'+cls+'">'+esc(value)+'</strong></div>';
                box.innerHTML='<div class="sb-event"><strong>'+esc(label)+'</strong><small>p = '+esc(pct(r.p))+' · próba '+r.n+(r.player?' · pierwszy skład, model występów':'')+' · pobrano '+esc(new Date(at).toLocaleTimeString('pl-PL',{hour:'2-digit',minute:'2-digit'}))+'</small></div>'+cell('Kurs Superbet',fmtNum(q.price))+cell('Kurs uczciwy wg modelu',fmtNum(m.fair))+cell('Próg równowagi',fmtNum(m.breakEven))+cell('Nadwyżka modelowa',signed(m.net),m.net>0?'sb-pos':m.net<0?'sb-neg':'');
                block.append(box);remaining--;
            }
            el.append(block);
        }
        $('sbMore').hidden=n<=count;$('sbMore').textContent='Pokaż więcej ('+Math.min(50,n-count)+')';
    }
    function refresh(){if(context!==scanContext)reset();originalRender();render();}
    async function load(auto=false){
        if(!enabled||busy||scanBusy||!scanContext)return;
        const now=Date.now(),groups=fetchGroups();
        let todo=eligible(groups);
        if(!todo.length&&!auto)todo=groups.filter(g=>now-(state.get(g.key)?.at||0)>=120000);
        if(!todo.length){detail=groups.length?'Wszystkie aktualne kursy sprawdzono niedawno.':'Brak porównywalnych rynków.';refresh();return;}
        const t=++token;busy=true;detail='';const batch=auto?todo:todo.slice(0,BATCH);let checked=0,errors=0,notes=[];
        refresh();
        try{
            for(const g of batch){
                if(t!==token)break;
                const f=g.fixture,l=g.rows[0].league||f.leagueId;
                if(!scanUpcoming(f))continue;
                $('sbStatus').textContent='Weryfikacja oferty Superbet: '+(checked+1)+'/'+batch.length+' · '+f.home+' – '+f.away;
                try{
                    const d=await callApi('superbet/quotes',{date:scanContext.date,league:l,id:f.id});
                    if(t!==token)break;
                    const at=d.fetchedAt?Date.parse(d.fetchedAt):Date.now();
                    state.set(g.key,{data:d,at:Number.isFinite(at)?at:0,index:sbQuoteIndex(d.quotes)});
                    if(d.reason)notes.push(d.reason);
                }catch(e){
                    if(t!==token)break;
                    errors++;notes.push(e.message);
                    state.set(g.key,{data:null,at:Date.now(),index:new Map()});
                    // Access/rate failures are shared by all requests; stop rather than retrying.
                    if(/limit|HTTP (401|403|429)|Sesja logowania wygasła|Brak połączenia z serwerem/i.test(e.message)){detail=e.message;checked++;break;}
                }
                checked++;refresh();
            }
        }finally{
            if(t===token){busy=false;detail=detail||('Zweryfikowano '+checked+'/'+batch.length+'; błędy: '+errors+(notes.length?' · '+[...new Set(notes)].slice(0,2).join(' • '):''));refresh();}
        }
    }
    $('sbLoad').onclick=()=>load(false);
    $('sbStop').onclick=()=>{token++;busy=false;detail='Przerwano pobieranie. Ukończone odpowiedzi zachowano.';refresh();};
    $('sbOnlyOffer').onchange=()=>{scanPage=0;refresh();if($('sbOnlyOffer').checked&&enabled&&scanContext&&!scanBusy&&!busy&&eligible().length)void load(true);};
    $('sbNetFactor').oninput=$('sbMinimum').oninput=$('sbPositive').onchange=()=>{count=50;render();};
    $('sbMore').onclick=()=>{count+=50;render();};
    scanRender=refresh;
    $('scanStart').onclick=async()=>{
        if(busy){token++;busy=false;}
        await scanRun();await statusReady;
        if(($('sbOnlyOffer').checked||$('sbAuto').checked)&&enabled&&scanContext&&$('scanStatus').textContent.startsWith('Skan zakończony.'))await load(true);
    };
    // Selection changes clear the results without calling scanRender in the original app.
    for(const id of ['scanMode','scanMarket','scanExactScore','scanDate','scanLeague','scanRoster']){
        $(id).addEventListener('change',()=>{if(context!==scanContext)reset();updateButtons();});
    }
    async function status(){
        try{
            const r=await callApi('superbet/status',{});
            enabled=r.configured===true;$('sbAuto').disabled=!enabled;sourceError=enabled?'':'Publiczne źródło niedostępne.';
            $('sbStatus').textContent=enabled?'Tryb bez konta aktywny. Uruchom skan dnia — kursy zostaną pobrane automatycznie.':'Źródło kursów jest niedostępne. Nie wyświetlamy fikcyjnych kursów.';
            updateButtons();
        }catch(e){enabled=false;sourceError='Źródło kursów niedostępne: '+e.message;$('sbStatus').textContent=sourceError;}
        if(scanContext)refresh();
    }
    const statusReady=status();
    setInterval(()=>{if(document.body.dataset.view==='scanner'&&state.size&&!busy&&!scanBusy)refresh();},15000);
})();
