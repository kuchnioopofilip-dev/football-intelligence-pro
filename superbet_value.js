/* Superbet PL read-only comparison. Activated only on user request. */
const sbSupported=new Set(['1x2','ht','second','htft','btts','btts1','btts2','score','goals','goals1','goals2','corners','corners1','corner1x2','shots','player:shots','player:shotsOnTarget','player:goals','player:assists','player:tackles']);
const sbName=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/ł/g,'l').replace(/ø/g,'o').replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,' ').trim();
function sbRowKey(r){
    if(r.lineMarket&&sbSupported.has(r.lineMarket)&&Number.isFinite(r.line)&&['over','under'].includes(r.direction))
        return JSON.stringify([r.lineMarket,r.line,r.direction,sbName(r.player)]);
    if(r.player)return null;
    const match=scannerMatchMarkets.find(x=>r.event.startsWith(x[1]+' — '));
    if(!match||!sbSupported.has(match[0]))return null;
    return JSON.stringify([match[0],null,r.event.slice(match[1].length+3),'']);
}
function sbQuoteKey(q){return JSON.stringify([q.market,q.line??null,q.side,sbName(q.player)]);}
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
    panel.innerHTML='<h2>Superbet PL · porównanie kursów</h2><p class="muted">Bezpośrednia publiczna oferta Superbet PL, bez konta i klucza API. Porównujemy tylko zgodny mecz, rynek, linię i wynik. Modele mogą się mylić. Zawodnicy: porównanie po potwierdzeniu pierwszego składu; historia obejmuje wszystkie występy.</p><label class="sb-check"><input id="sbAuto" type="checkbox" checked disabled> Automatycznie porównuj po skanowaniu dnia (maks. 24 mecze naraz)</label><div class="sb-controls"><div><label for="sbNetFactor">Stawka mnożona przez kurs (%)</label><input id="sbNetFactor" type="number" min="1" max="100" step="1" value="88"></div><div><label for="sbMinimum">Min. nadwyżka modelowa (%)</label><input id="sbMinimum" type="number" min="-100" max="1000" step="1" value="0"></div><div><label class="sb-check"><input id="sbPositive" type="checkbox" checked> Tylko nadwyżka powyżej minimum</label></div></div><div class="sb-actions"><button type="button" class="primary" id="sbLoad" disabled>Pobierz kursy Superbet</button><button type="button" id="sbStop" disabled>Przerwij pobieranie</button></div><p id="sbStatus" class="muted" role="status">Sprawdzanie trybu źródła…</p><div id="sbMatches"></div><button id="sbMore" type="button" hidden>Pokaż więcej wyników</button><p class="muted">Obliczenie: p × kurs × część stawki − 1. Domyślne 88% uwzględnia standardowe potrącenie 12% od stawki; bez promocji, zwrotów i podatku od wysokiej wygranej. Kursy zmieniają się — sprawdź aktualną ofertę. Porównanie nie składa zakładów.</p>';
    $('scanner').firstElementChild.insertAdjacentElement('afterend',panel);
    // Avoid provider quota usage unless asked; one batch is capped at twelve matches.
    const BATCH=24, MAX_AGE=300000;
    let enabled=false,busy=false,token=0,context=null,state=new Map(),count=50,detail='';
    function reset(){
        token++;busy=false;context=scanContext;state=new Map();count=50;detail='';
        $('sbStop').disabled=true;$('sbMatches').replaceChildren();$('sbMore').hidden=true;
        if(enabled)$('sbStatus').textContent='Po skanowaniu wczytaj ofertę dla maks. 24 meczów naraz. Kolejne partie możesz pobrać tym samym przyciskiem.';
    }
    function sourceGroups(){
        if(!scanContext)return [];
        const byFixture=new Map();
        for(const r of scanRows)if(r.player){
            const fk=JSON.stringify([String(r.fixture.id),String(r.league||r.fixture.leagueId||'')]);
            const ids=byFixture.get(fk)||new Map(),k=sbName(r.player),set=ids.get(k)||new Set();
            set.add(String(r.playerId||r.teamId||r.team));ids.set(k,set);byFixture.set(fk,ids);
        }
        return scanVisibleGroups().map(g=>{
            const ids=byFixture.get(g.key);
            return {...g,rows:g.rows.filter(r=>sbRowKey(r)&&(!r.player||(r.roster==='Pierwszy skład'&&ids?.get(sbName(r.player))?.size===1)))};
        }).filter(g=>g.rows.length);
    }
    function eligible(){
        const groups=sourceGroups(),now=Date.now();
        return groups.filter(g=>{const s=state.get(g.key);return !s||!s.at||now-s.at>=MAX_AGE;});
    }
    function updateButtons(){
        if(!enabled||scanBusy){$('sbLoad').disabled=true;$('sbStop').disabled=!busy;return;}
        const can=!busy&&!!scanContext&&sourceGroups().length>0;
        $('sbLoad').disabled=!can;$('sbStop').disabled=!busy;
        $('sbLoad').textContent=eligible().length?'Pobierz kursy Superbet ('+Math.min(BATCH,eligible().length)+' meczów)':'Odśwież kursy Superbet';
    }
    function pairs(groups,factor,min){
        const only=$('sbPositive').checked,now=Date.now();
        return groups.map(g=>{
            const s=state.get(g.key);
            if(!s?.data?.matched||now-s.at>=MAX_AGE||!Number.isFinite(s.at))return {...g,rows:[]};
            const quotes=new Map();
            for(const q of s.data.quotes||[]){
                const k=sbQuoteKey(q);
                if(quotes.has(k)){quotes.set(k,null);continue;}
                quotes.set(k,q);
            }
            const rows=g.rows.flatMap(r=>{
                const q=quotes.get(sbRowKey(r));if(!q)return [];
                if(r.player){const side=String(r.teamId)===String(g.fixture.homeId)?'1':String(r.teamId)===String(g.fixture.awayId)?'2':null;if(!side||q.teamSide!==side)return [];}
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
        const matched=groups.filter(g=>state.get(g.key)?.data?.matched).length;
        const done=groups.filter(g=>state.has(g.key)).length;
        const rows=pairs(groups,factor,min),n=rows.reduce((s,g)=>s+g.rows.length,0);
        if(!busy)$('sbStatus').textContent=(detail?detail+' · ':'')+(!groups.length?'Brak porównywalnych rynków lub potwierdzonego pierwszego składu. · ':'')+done+'/'+groups.length+' meczów sprawdzonych · '+matched+' dopasowanych · '+n+' zdarzeń spełnia filtry. Kursy starsze niż 5 minut są ukrywane.';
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
    async function load(){
        if(!enabled||busy||scanBusy||!scanContext)return;
        const now=Date.now(),groups=sourceGroups();
        let todo=eligible();
        if(!todo.length)todo=groups.filter(g=>now-(state.get(g.key)?.at||0)>=120000);
        if(!todo.length){detail='Kursy były pobrane niedawno. Odświeżanie możliwe po 2 minutach.';render();return;}
        const t=++token;busy=true;detail='';const batch=todo.slice(0,BATCH);let checked=0,errors=0,notes=[];
        updateButtons();
        try{
            for(const g of batch){
                if(t!==token)break;
                const f=g.fixture,l=g.rows[0].league||f.leagueId;
                $('sbStatus').textContent='Pobieranie kursów Superbet: '+(checked+1)+'/'+batch.length+' · '+f.home+' – '+f.away;
                try{
                    const d=await callApi('superbet/quotes',{date:scanContext.date,league:l,id:f.id});
                    if(t!==token)break;
                    const at=d.fetchedAt?Date.parse(d.fetchedAt):Date.now();
                    state.set(g.key,{data:d,at:Number.isFinite(at)?at:0});
                    if(d.reason)notes.push(d.reason);
                }catch(e){
                    if(t!==token)break;
                    errors++;notes.push(e.message);
                    // A quota/auth failure is shared by all requests; do not burn further calls.
                    if(/limit|HTTP (401|403|429)/i.test(e.message)){detail=e.message;break;}
                    state.set(g.key,{data:null,at:Date.now()});
                }
                checked++;render();
            }
        }finally{
            if(t===token){busy=false;detail=detail||('Pobrano partię '+checked+'/'+batch.length+'; błędy: '+errors+(notes.length?' · '+[...new Set(notes)].slice(0,2).join(' • '):''));render();}
        }
    }
    $('sbLoad').onclick=load;
    $('sbStop').onclick=()=>{token++;busy=false;detail='Przerwano pobieranie. Ukończone odpowiedzi zachowano.';render();};
    $('sbNetFactor').oninput=$('sbMinimum').oninput=$('sbPositive').onchange=()=>{count=50;render();};
    $('sbMore').onclick=()=>{count+=50;render();};
    const originalRender=scanRender;
    scanRender=function(){originalRender();render();};
    // Existing scanner remains independent: no extra calls until the checkbox is enabled.
    $('scanStart').onclick=async()=>{if(busy){token++;busy=false;}await scanRun();if($('sbAuto').checked&&enabled&&scanContext&&$('scanStatus').textContent.startsWith('Skan zakończony.'))await load();};
    // Selection changes clear the results without calling scanRender in the original app.
    for(const id of ['scanMode','scanMarket','scanExactScore','scanDate','scanLeague','scanRoster']){
        $(id).addEventListener('change',()=>{if(context!==scanContext)reset();updateButtons();});
    }
    async function status(){
        try{
            const r=await callApi('superbet/status',{});
            enabled=r.configured===true;$('sbAuto').disabled=!enabled;
            $('sbStatus').textContent=enabled?'Tryb bez konta aktywny. Uruchom skan dnia — kursy zostaną pobrane automatycznie.':'Źródło kursów jest niedostępne. Nie wyświetlamy fikcyjnych kursów.';
            updateButtons();
        }catch(e){$('sbStatus').textContent='Źródło kursów niedostępne: '+e.message;}
    }
    status();
    setInterval(()=>{if(document.body.dataset.view==='scanner'&&state.size&&!busy)render();},30000);
})();
