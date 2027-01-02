/* Friendly navigation, local favorites and prospective report controls.
   The original analytical modules and their DOM stay mounted. */
const fiSportsUI={fc:{tab:'footballCoupons',sport:'football',label:'Piłka nożna',icon:'⚽'},nbc:{tab:'nbaCoupons',sport:'nba',label:'Koszykówka',icon:'🏀'},hc:{tab:'hockeyCoupons',sport:'hockey',label:'Hokej',icon:'🏒'},tc:{tab:'tennisCoupons',sport:'tennis',label:'Tenis',icon:'🎾'}};
const fiFavoriteKey='fi-favorites-v1';
function fiFavoriteValid(v){
 return !!v&&Object.hasOwn(fiSportsUI,v.prefix)&&['league','team','player'].includes(v.kind)&&typeof v.id==='string'&&v.id.length>0&&v.id.length<=200&&typeof v.name==='string'&&v.name.trim().length>0&&v.name.length<=220;
}
function fiFavoriteId(v){return JSON.stringify([v.prefix,v.kind,v.id,v.kind==='league'?'':v.name.trim().toLowerCase()]);}
function fiFavoriteRead(){try{const rows=JSON.parse(localStorage.getItem(fiFavoriteKey)||'[]');return Array.isArray(rows)?rows.filter(fiFavoriteValid).slice(0,200):[];}catch{return [];}}
function fiFavoriteToggle(v){if(!fiFavoriteValid(v))return {ok:false};let rows=fiFavoriteRead();const key=fiFavoriteId(v),saved=rows.some(x=>fiFavoriteId(x)===key);if(!saved&&rows.length>=200)return {ok:false};rows=saved?rows.filter(x=>fiFavoriteId(x)!==key):[...rows,v];try{localStorage.setItem(fiFavoriteKey,JSON.stringify(rows));return {ok:true,saved:!saved};}catch{return {ok:false};}}
function fiFavAttr(v){return esc(JSON.stringify(v));}
function fiRankActions(c,prefix,current){
 const f=c.fixture,items=[];
 if(!fiSportsUI[prefix]||!f)return '';
 if(c.playerId&&c.player)items.push({prefix,kind:'player',id:String(c.playerId),name:String(c.player)});
 for(const side of ['home','away'])if(f[side+'Id']!=null&&f[side])items.push({prefix,kind:prefix==='tc'?'player':'team',id:String(f[side+'Id']),name:String(f[side])});
 const favorites=items.filter(fiFavoriteValid).map(v=>'<button type="button" class="fi-mini-action" data-fi-favorite="'+fiFavAttr(v)+'">☆ '+esc(v.name)+'</button>').join('');
 // Store only the data used by the prospective audit, not the whole rendered history.
 const small={fixture:f,player:c.player,playerId:c.playerId,teamId:c.teamId,stat:c.stat,marketKey:c.marketKey,side:c.side,direction:c.direction,threshold:c.threshold,label:c.label,odds:c.odds,hits:c.hits,n:c.n,fetchedAt:c.fetchedAt,offerKickoff:c.offerKickoff,unconfirmed:c.unconfirmed,live:c.live};
 return '<details class="fi-row-actions"><summary>Ulubione / raport</summary><div>'+favorites+(current&&f.auditAvailable!==false?'<button type="button" class="fi-mini-action fi-audit-save" data-fi-audit="'+fiFavAttr({prefix,row:small})+'">Zapisz typ w raporcie</button>':'')+'</div></details>';
}
(function(){
 function boot(){
  const nav=$('nav'),root=$('favorites'),home=$('dashboard'),dock=$('fiMobileDock');if(!nav||!root)return;
  // Contextual navigation exposes everything that previously lived in separate main-menu entries.
  function rail(id,links,label){
   const el=$(id);if(!el)return;
   const box=document.createElement('div');box.className='fi-context-rail';box.setAttribute('role','group');box.setAttribute('aria-label',label);
   for(const [key,name] of links){const b=document.createElement('button');b.type='button';b.dataset.fiGo=key;b.textContent=name;if(key===id){b.classList.add('selected');b.setAttribute('aria-current','page');}box.append(b);}
   el.prepend(box);
  }
  const foot=[['footballCoupons','Statystyki i Value'],['analysis','Analiza meczu'],['data','Forma'],['markets','Szanse'],['halves','Połowy'],['players','Zawodnicy'],['context','H2H / sędzia'],['advanced','Szczegóły PRO']];
  for(const [id] of foot)rail(id,foot,'Analiza piłkarska');
  rail('models',[['analysis','Analiza meczu'],['advanced','Szczegóły PRO'],['models','Modele'],['simulation','Monte Carlo']],'Modele analityczne');
  rail('simulation',[['analysis','Analiza meczu'],['advanced','Szczegóły PRO'],['models','Modele'],['simulation','Monte Carlo']],'Modele analityczne');
  const more=$('advanced')?.querySelector('.fi-context-rail');if(more)for(const [id,label] of [['models','Modele'],['simulation','Monte Carlo']]){const b=document.createElement('button');b.type='button';b.dataset.fiGo=id;b.textContent=label;more.append(b);}
  const hoops=[['nbaCoupons','Statystyki i Value'],['nba','Analiza meczu / NBA']];for(const [id] of hoops)rail(id,hoops,'Analiza koszykówki');
  const reports=[['backtest','Prognozy meczów'],['couponTracker','Raport typów'],['archive','Archiwum piłkarskie']];
  for(const [id] of reports)rail(id,reports,'Raport i archiwum');
  // Preserve the selected date when moving directly between reports.
  document.addEventListener('click',e=>{
   const target=e.target.closest('.fi-context-rail [data-fi-go]');
   if(!target)return;
   const source=target.closest('section')?.id,dest=target.dataset.fiGo;
   if(!reports.some(([id])=>id===source)||!reports.some(([id])=>id===dest)||source===dest)return;
   const all=source==='couponTracker'?$('ctPeriod').value==='all':source==='backtest'?$('btPeriod').value==='all':false;
   const date=source==='couponTracker'?$('ctDate').value:source==='backtest'?$('btDay').value:$('archiveDate').value;
   if(dest==='backtest'){$('btPeriod').value=all?'all':'day';$('btDay').value=date;btChange();}
   if(dest==='couponTracker'){$('ctPeriod').value=all?'all':'day';$('ctDate').value=date;$('ctDate').disabled=all;window.fiRenderReport?.();}
   if(dest==='archive'&&!all){$('archiveDate').value=date;archiveRender().catch(e=>console.warn(e));}
  });
  // Bottom navigation: the five most useful actions.
  if(dock){
   const defs=[['dashboard','⌂','Start'],['scanner','⌕','Skaner'],['backtest','▥','Wyniki'],['journal','▧','Dziennik']];
   const buttons=[...dock.querySelectorAll('button[data-fi-go]')];
   for(let i=0;i<Math.min(buttons.length,defs.length);i++){const [key,icon,label]=defs[i],b=buttons[i];b.dataset.fiGo=key;b.removeAttribute('aria-current');b.replaceChildren();const glyph=document.createElement('span');glyph.className='dock-icon';glyph.setAttribute('aria-hidden','true');glyph.textContent=icon;b.append(glyph,label);}
   const refresh=()=>{const tab=document.body.dataset.view,key=['archive','backtest','couponTracker'].includes(tab)?'backtest':defs.some(x=>x[0]===tab)?tab:'menu';for(const b of dock.querySelectorAll('button')){const active=(b.dataset.fiGo||'menu')===key;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}};
   nav.addEventListener('click',refresh);refresh();
  }
  // Home: four disciplines first, plus report and favorite shortcuts.
  const quick=$('ctHomeQuick');if(quick){
   const mapping={footballCoupons:['⚽','Piłka nożna','Statystyki · Value'],nbaCoupons:['🏀','Koszykówka','NBA · Euroliga · EuroCup'],hockeyCoupons:['🏒','Hokej','Ligi · statystyki'],tennisCoupons:['🎾','Tenis','ATP · WTA · turnieje'],couponTracker:['▥','Raport typów','Trafione i nietrafione'],backtest:['▥','Wyniki meczów','Prognozy piłkarskie'],scanner:['⌕','Skaner meczów','Analiza wielu spotkań'],favorites:['☆','Ulubione','Zapisane ligi i zawodnicy']};
   const existing=new Map([...quick.querySelectorAll('button[data-fi-go]')].map(b=>[b.dataset.fiGo,b]));
   for(const key of Object.keys(mapping)){
    const b=existing.get(key)||document.createElement('button');b.type='button';b.dataset.fiGo=key;
    const [icon,name,sub]=mapping[key];b.replaceChildren();const i=document.createElement('span');i.className='fi-quick-icon';i.setAttribute('aria-hidden','true');i.textContent=icon;const copy=document.createElement('div'),strong=document.createElement('strong'),small=document.createElement('small');strong.textContent=name;small.textContent=sub;copy.append(strong,small);b.append(i,copy);quick.append(b);
   }
   const head=quick.parentElement?.querySelector('h2');if(head)head.textContent='Wybierz sport';
  }
  if(home){const hero=home.querySelector('.hero');if(hero){hero.querySelector('h1').textContent='Start';hero.querySelector('p').textContent='Wybierz dyscyplinę, sprawdź statystyki i zobacz wyniki zapisanych analiz.';}
   const tools=home.querySelector('.dash-tool-grid'),head=home.querySelector('.fi-home-heading');
   if(tools)tools.classList.add('fi-advanced-home');if(head)head.classList.add('fi-advanced-home');
   const daily=document.createElement('div');daily.className='card fi-home-report';daily.innerHTML='<div><h2>Dzisiejszy raport</h2><div id="fiHomeReportStats">Brak zapisów.</div></div><button type="button" data-fi-go="couponTracker">Zobacz raport</button>';
   home.querySelector('.dash-hero-grid')?.append(daily);
   const report=()=>{const t=ctReportCounts(ctReportRows(ctLoad(),archiveToday()));$('fiHomeReportStats').textContent=t.won+t.lost+t.pending?t.won+' trafionych · '+t.lost+' nietrafionych · '+t.pending+' oczekuje':'Nie ma jeszcze zapisanych typów na dziś.';};
   nav.addEventListener('click',()=>{if(document.body.dataset.view==='dashboard')report();});report();
  }
  root.innerHTML='<div class="card"><h2>Ulubione</h2><p class="muted">Przypnij ligi, drużyny i zawodników. Otwórz ligę bezpośrednio lub wyszukaj zapisaną nazwę na liście statystyk. Dane pozostają na tym urządzeniu.</p><div id="fiFavoritesList"></div></div>';
  function renderFavorites(){
   const rows=fiFavoriteRead(),list=$('fiFavoritesList');list.replaceChildren();
   if(!rows.length){list.innerHTML='<p class="muted">Nie masz jeszcze ulubionych. Wybierz ligę i kliknij ☆ lub rozwiń „Ulubione / raport” pod typem.</p>';return;}
   for(const [prefix,s] of Object.entries(fiSportsUI)){
    const group=rows.filter(v=>v.prefix===prefix);if(!group.length)continue;
    const h=document.createElement('h3');h.textContent=s.icon+' '+s.label;list.append(h);
    for(const v of group){
     const row=document.createElement('div');row.className='fi-favorite-row';
     const open=document.createElement('button');open.type='button';open.className='fi-favorite-open';open.dataset.fiFavOpen=JSON.stringify(v);
     const strong=document.createElement('strong'),small=document.createElement('small');strong.textContent=v.name;small.textContent=v.kind==='league'?'Rozgrywki':v.kind==='team'?'Drużyna':'Zawodnik';open.append(strong,small);
     const remove=document.createElement('button');remove.type='button';remove.dataset.fiFavorite=JSON.stringify(v);remove.textContent='Usuń';remove.setAttribute('aria-label','Usuń '+v.name);row.append(open,remove);list.append(row);
    }
   }
  }
  function showFav(v){
   if(!fiFavoriteValid(v))return;
   const s=fiSportsUI[v.prefix],prefix=v.prefix;window.fiNavigate(s.tab);
   if(v.kind==='league'){
    const sel=$(prefix+'League');if(!sel)return;
    if(!$(prefix+'Stop')?.disabled){fiToast('Najpierw zakończ bieżący skan.');return;}
    if(![...sel.options].some(o=>o.value===v.id)){fiToast('Liga zapisana, ale nie jest dostępna na tej liście. Sprawdź dostępne ligi.');return;}
    if(sel.value!==v.id){sel.value=v.id;sel.dispatchEvent(new Event('change'));}
    fiToast('Wybrano '+v.name+'. Uruchom analizę.');return;
   }
   fiRankQueries[prefix]=v.name;
   const input=$(prefix+'RankSearch');if(input){input.value=v.name;input.dispatchEvent(new Event('input',{bubbles:true}));nbcJumpToRank(prefix);}
   else fiToast('Wyszukiwanie ustawione: '+v.name+'. Pobierz mecze i przejdź do listy typów.');
  }
  for(const [prefix,s] of Object.entries(fiSportsUI)){
   const select=$(prefix+'League');if(!select)continue;
   const b=document.createElement('button');b.type='button';b.className='fi-save-league';b.textContent='☆ Zapisz ligę';select.after(b);
   const sync=()=>{let v=select.value;b.disabled=!v||v==='all';const saved=fiFavoriteRead().some(x=>x.prefix===prefix&&x.kind==='league'&&x.id===v);b.textContent=saved?'★ Usuń z ulubionych':'☆ Zapisz ligę';};
   select.addEventListener('change',sync);new MutationObserver(sync).observe(select,{childList:true});
   b.onclick=()=>{if(b.disabled)return;const v={prefix,kind:'league',id:select.value,name:select.selectedOptions[0].textContent.split(' · ')[0]};const result=fiFavoriteToggle(v);fiToast(result.ok?(result.saved?'Dodano ligę do ulubionych.':'Usunięto ligę z ulubionych.'):'Nie udało się zapisać ulubionych.');sync();renderFavorites();};sync();
  }
  document.addEventListener('click',e=>{
   const b=e.target.closest('[data-fi-favorite],[data-fi-fav-open],[data-fi-audit]');if(!b)return;
   try{
    if(b.dataset.fiFavOpen){showFav(JSON.parse(b.dataset.fiFavOpen));return;}
    if(b.dataset.fiFavorite){const v=JSON.parse(b.dataset.fiFavorite),r=fiFavoriteToggle(v);fiToast(r.ok?(r.saved?'Dodano: ':'Usunięto: ')+v.name:'Nie udało się zapisać ulubionych.');renderFavorites();return;}
    const {prefix,row}=JSON.parse(b.dataset.fiAudit),sport=fiSportsUI[prefix]?.sport;
    if(!sport||!nbcFresh(row)||row.fixture.auditAvailable===false){fiToast('Typ nie ma już aktualnego potwierdzenia lub możliwości rozliczenia.');return;}
    const saved=ctRecord(sport,[row],{filters:ctRead(prefix)});
    fiToast(saved?'Zapisano typ przed meczem.':ctStorageError?'Pamięć raportu jest pełna lub niedostępna.':'Typ jest już zapisany w raporcie.');if(saved){b.textContent='Zapisano ✓';b.disabled=true;window.fiRenderReport?.();}
   }catch{fiToast('Nie udało się wykonać tej czynności.');}
  });
  nav.addEventListener('click',()=>{if(document.body.dataset.view==='favorites')renderFavorites();});
  renderFavorites();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
