/* Pre-match football coupons: exact public Superbet markets and empirical ESPN histories. */
const fcCategories={
 all:'Wszystkie statystyki',goals:'Bramki w meczu i połowach',btts:'Obie drużyny strzelą',
 result:'Wynik meczu / połowy',corners:'Rzuty rożne',shots:'Strzały w meczu',
 'player:goals':'Bramki zawodników','player:shots':'Strzały zawodników',
 'player:shotsOnTarget':'Celne strzały zawodników','player:assists':'Asysty zawodników','player:tackles':'Odbiory zawodników'
};
const fcMarketLabels={
 goals:'Liczba goli',goals1:'Gole w 1. połowie',goals2:'Gole w 2. połowie',btts:'Obie drużyny strzelą',
 btts1:'Obie drużyny strzelą w 1. połowie',btts2:'Obie drużyny strzelą w 2. połowie',
 '1x2':'Wynik meczu',ht:'Wynik 1. połowy',second:'Wynik 2. połowy',htft:'Wynik 1. połowy / meczu',
 score:'Dokładny wynik',corners:'Liczba rzutów rożnych',corners1:'Rożne w 1. połowie',
 corner1x2:'Więcej rzutów rożnych',shots:'Liczba strzałów',
 'player:goals':'Bramki','player:shots':'Strzały','player:shotsOnTarget':'Celne strzały',
 'player:assists':'Asysty','player:tackles':'Odbiory'
};
function fcCategory(k){
 if(['goals','goals1','goals2'].includes(k))return 'goals';
 if(['btts','btts1','btts2'].includes(k))return 'btts';
 if(['1x2','ht','second','htft','score'].includes(k))return 'result';
 if(['corners','corners1','corner1x2'].includes(k))return 'corners';
 return Object.hasOwn(fcCategories,k)&&k!=='all'?k:null;
}
function fcUpcoming(f,now=Date.now()){
 return nbcUpcoming(f,now)&&['STATUS_SCHEDULED','STATUS_PRE_GAME','STATUS_DELAYED',''].includes(f.status||'');
}
function fcKey(f){return String(f.leagueId)+':'+String(f.id);}
function fcCount(v){return Number.isFinite(v)&&v>=0&&Number.isInteger(v);}
function fcPair(row,stat,side){
 const a=row?.own?.[stat],b=row?.opp?.[stat];
 if(!fcCount(a)||!fcCount(b))return null;
 return side==='home'?[a,b]:[b,a];
}
function fcResult(pair){return pair[0]>pair[1]?'1':pair[0]<pair[1]?'2':'X';}
function fcLineHit(v,q){
 if(!fcCount(v)||!Number.isFinite(q.line)||q.line<.5||q.line%1!==.5)return null;
 return q.side==='over'?v>q.line:q.side==='under'?v<q.line:null;
}
// Translate each prior team match into the perspective of its upcoming side.
// For team markets use two separate N-match samples and require BOTH to pass.
function fcTeamHit(row,q,side){
 const m=q.market;
 const goalsKey=({goals1:'Goals 1H',btts1:'Goals 1H',ht:'Goals 1H',goals2:'Goals 2H',btts2:'Goals 2H',second:'Goals 2H'})[m]||'Goals';
 if(['goals','goals1','goals2','corners','corners1','shots'].includes(m)){
  const stat=({corners:'Corner Kicks',corners1:'Corner Kicks 1H',shots:'Total Shots'})[m]||goalsKey;
  const pair=fcPair(row,stat,side);return pair?fcLineHit(pair[0]+pair[1],q):null;
 }
 if(m==='htft'){
  const ht=fcPair(row,'Goals 1H',side),ft=fcPair(row,'Goals',side);
  return ht&&ft&&/^[1X2]\/[1X2]$/.test(q.side)?fcResult(ht)+'/'+fcResult(ft)===q.side:null;
 }
 const pair=fcPair(row,m==='corner1x2'?'Corner Kicks':goalsKey,side);
 if(!pair)return null;
 if(['1x2','ht','second','corner1x2'].includes(m))return ['1','X','2'].includes(q.side)?fcResult(pair)===q.side:null;
 if(['btts','btts1','btts2'].includes(m))return ['Tak','Nie'].includes(q.side)?(pair[0]>0&&pair[1]>0)===(q.side==='Tak'):null;
 if(m==='score')return /^\d{1,2}:\d{1,2}$/.test(q.side)?pair.join(':')===q.side:null;
 return null;
}
function fcTeamValue(row,q,side){
 const m=q.market, key=({goals1:'Goals 1H',btts1:'Goals 1H',ht:'Goals 1H',goals2:'Goals 2H',btts2:'Goals 2H',second:'Goals 2H',corners:'Corner Kicks',corners1:'Corner Kicks 1H',corner1x2:'Corner Kicks',shots:'Total Shots'})[m]||'Goals';
 const pair=fcPair(row,key,side);
 if(!pair)return null;
 if(['goals','goals1','goals2','corners','corners1','shots'].includes(m))return pair[0]+pair[1];
 if(m==='htft'){const ht=fcPair(row,'Goals 1H',side);return ht?fcResult(ht)+'/'+fcResult(pair):null;}
 return pair.join(':');
}
function fcSample(rows,n,evaluate,filters=ctDefault,player=false,side='home'){
 return ctSample(rows,n,r=>{const x=evaluate(r);return typeof x==='object'&&x!==null?x:{hit:x};},filters,player,side);
}
function fcPlayerName(s){const parts=String(s??'').split(',');return sbName(parts.length===2&&parts.every(x=>x.trim())?parts[1]+' '+parts[0]:s);}
function fcQuoteLabel(q,f){
 const title=fcMarketLabels[q.market]||q.market;
 if(q.player)return q.player+' · '+title+' '+(q.side==='over'?'powyżej ':'poniżej ')+String(q.line).replace('.',',');
 if(q.side==='over'||q.side==='under')return title+' '+(q.side==='over'?'powyżej ':'poniżej ')+String(q.line).replace('.',',');
 const answer=({1:f.home,2:f.away,X:'remis'})[q.side]||q.side;
 return title+' · '+answer;
}
function fcCollect(d,offer,n,minHit,now=Date.now(),filters=ctDefault){
 const f=d?.fixture;if(!fcUpcoming(f,now)||!nbcOfferFresh(offer,f,now)||!Number.isInteger(n)||n<1)return [];
 const items=new Map();
 for(const q of offer.quotes||[]){
  const group=fcCategory(q.market);
  if(!group||!Number.isFinite(q.price)||q.price<=1||q.price>10000)continue;
  let samples,player=null,team=null,teamId=null;
  if(q.market.startsWith('player:')){
   if(!q.player||!['1','2'].includes(String(q.teamSide))||!['over','under'].includes(q.side))continue;
   const wanted=String(q.teamSide)==='1'?String(f.homeId):String(f.awayId);
   const name=fcPlayerName(q.player);
   const matches=(d.players?.teams||[]).filter(t=>String(t.id)===wanted).flatMap(t=>(t.players||[]).filter(p=>
    name&&fcPlayerName(p.name)===name&&(t.matchRosterAvailable?p.matchRoster:t.rosterAvailable&&p.inSquad)).map(p=>({p,t})));
   if(matches.length!==1)continue;
   const {p,t}=matches[0];
   const k=q.market.slice(7),sample=fcSample(p.history,n,r=>({value:r.stats?.[k],hit:fcLineHit(r.stats?.[k],q)}),filters,true,String(t.id)===String(f.homeId)?'home':'away');
   if(!sample)continue;
   samples=[{...sample,label:p.name}];player=p;team=t.name;teamId=String(t.id);
  }else{
   if(q.player)continue;
   const h=fcSample(d.historyH,n,r=>({value:fcTeamValue(r,q,'home'),hit:fcTeamHit(r,q,'home')}),filters,false,'home'),a=fcSample(d.historyA,n,r=>({value:fcTeamValue(r,q,'away'),hit:fcTeamHit(r,q,'away')}),filters,false,'away');
   if(!h||!a)continue;
   samples=[{...h,label:f.home},{...a,label:f.away}];
  }
  if(samples.some(x=>x.hits/x.n+1e-10<minHit))continue;
  const weakest=samples.reduce((a,b)=>a.hits/a.n<=b.hits/b.n?a:b),hits=weakest.hits,p=(hits+1)/(weakest.n+2);
  const c={fixture:f,stat:group,label:fcQuoteLabel(q,f),market:q.market,selection:q.selection||q.side,marketName:q.marketName||fcMarketLabels[q.market],
   playerId:player?String(player.id):null,player:player?.name||null,team,teamId,marketKey:q.market,side:q.side,threshold:q.line??0,odds:q.price,n:weakest.n,hits,p,samples,
   fetchedAt:offer.fetchedAt,offerKickoff:offer.offerKickoff};
  const key=JSON.stringify([q.market,q.side,q.line??null,player?.id??null,q.teamSide??null]);
  items.set(key,items.has(key)?null:c);
 }
 return [...items.values()].filter(Boolean);
}
(function(){
 const root=$('footballCoupons');if(!root)return;
 const options=(values,current)=>values.map(v=>'<option value="'+esc(String(v))+'" '+(v===current?'selected':'')+'>'+v+'</option>').join('');
 root.innerHTML='<div class="card nbc-head"><h2>Kupony piłkarskie</h2><p class="muted">Tylko aktywne kursy przedmeczowe Superbet PL, sparowane z historią ESPN.</p><div class="grid">'+
  '<div><label for="fcDate">Data meczów (Polska)</label><input id="fcDate" type="date"></div>'+
  '<div><label for="fcLeague">Liga</label><select id="fcLeague"><option value="all">Wszystkie dostępne ligi</option>'+Object.entries(espnLeagues).map(([v,n])=>'<option value="'+esc(v)+'">'+esc(n)+'</option>').join('')+'</select></div>'+
  '<div><label for="fcN">Ostatnie mecze / występy</label><select id="fcN">'+options([5,10,15,20,25,30],10)+'</select></div>'+
  '<div><label for="fcMin">Minimum trafień historycznych (%)</label><select id="fcMin">'+[10,20,30,40,50,60,70,80,90,100].map(v=>'<option value="'+v+'" '+(v===60?'selected':'')+'>'+v+'%</option>').join('')+'</select></div>'+
  '<div><label for="fcStat">Rodzaj statystyki</label><select id="fcStat">'+Object.entries(fcCategories).map(([v,l])=>'<option value="'+esc(v)+'">'+esc(l)+'</option>').join('')+'</select></div></div>'+
  ctControls('fc','football')+'<div class="actions"><button id="fcStart" class="primary" type="button">Pobierz mecze i generuj</button><button id="fcRefresh" type="button" disabled>Odśwież same kursy</button><button id="fcStop" type="button" disabled>Przerwij</button></div><progress id="fcProgress" max="1" value="0"></progress><p id="fcStatus" role="status" aria-live="polite" class="muted">Wybierz dzień i uruchom analizę.</p></div>'+
  '<div id="fcCards"></div><div id="fcNavigator" class="card" hidden><h2>Typy spełniające filtr</h2><div class="grid"><div><label for="fcMatch">Mecz</label><select id="fcMatch"><option value="all">Wszystkie mecze</option></select></div><div><label for="fcSearch">Szukaj typu / zawodnika</label><input id="fcSearch" type="search" placeholder="np. gole, rożne, zawodnik"></div></div><p id="fcTotals" class="muted"></p><div id="fcCandidates"></div></div>';
 const today=archiveToday();$('fcDate').min=today;$('fcDate').max=archiveDateShift(today,7);$('fcDate').value=today;
 let seq=0,running=false,config=null,games=[],details=new Map(),fingerprint='',lastLegs=[],matchFingerprint='',nextExpiry=Infinity,searchTimer=null,opened=new Set(),scheduleWarning='',longChoice='auto';
 const item=f=>details.get(fcKey(f));
 const money=v=>Number.isFinite(v)?v.toFixed(2).replace('.',','):'—';
 const eligible=(f,now=Date.now())=>fcUpcoming(f,now)&&(!Number.isFinite(item(f)?.offer?.offerKickoff)||item(f).offer.offerKickoff*1000>now);
 const activeRows=(f,now)=>((item(f)?.rows)||[]).filter(c=>nbcFresh(c,now)&&fcUpcoming(c.fixture,now));
 function leg(c){
  const pct=Math.round(c.hits/c.n*100);
  return '<div class="nbc-leg"><div class="nbc-leg-title"><strong>'+esc(c.label)+'</strong><span class="nbc-price">'+money(c.odds)+'</span></div>'+
   '<small>'+esc(c.fixture.home)+' – '+esc(c.fixture.away)+' · '+esc(c.fixture.time)+' · '+esc(c.fixture.league||'')+'</small>'+
   '<div class="nbc-hit"><span><i style="width:'+pct+'%"></i></span><span>'+pct+'% '+(c.samples.length>1?'minimum z obu prób':'trafień')+'</span></div>'+
   '<small>'+c.samples.map(x=>esc(x.label)+': '+x.hits+'/'+x.n).join(' · ')+'</small><small>Superbet: '+esc(c.marketName)+' · '+esc(c.selection)+'</small>'+ctHistory(c.samples)+'</div>';
 }
 function render(){
  if(!config)return;
  const now=Date.now(),stat=$('fcStat').value,query=sbName($('fcSearch').value);
  for(const node of $('fcCandidates').querySelectorAll('details[data-fc-match]')){if(node.open)opened.add(node.dataset.fcMatch);else opened.delete(node.dataset.fcMatch);}
  const upcoming=games.filter(f=>eligible(f,now));
  nextExpiry=Math.min(Infinity,...upcoming.flatMap(f=>[f.kickoff*1000,(item(f)?.offer?.offerKickoff||0)*1000,Date.parse(item(f)?.offer?.fetchedAt)+180001]).filter(t=>t>now));
  const keys=upcoming.map(fcKey).join('|'),choice=$('fcMatch').value;
  if(keys!==matchFingerprint){
   matchFingerprint=keys;$('fcMatch').replaceChildren(new Option('Wszystkie mecze','all'),...upcoming.map(f=>new Option(f.time+' · '+f.home+' – '+f.away,fcKey(f))));
   if(upcoming.some(f=>fcKey(f)===choice))$('fcMatch').value=choice;
  }
  const picked=$('fcMatch').value;
  const filter=c=>stat==='all'||c.stat===stat;
  const pool=upcoming.flatMap(f=>activeRows(f,now).filter(filter));
  const fresh=pool.filter(c=>ctPass(c,config.hit));
  const sig=JSON.stringify([config.date,config.n,config.hit,stat,running,longChoice,pool.map(c=>[fcKey(c.fixture),c.label,c.odds,c.fetchedAt,c.hits,c.n])]);
  if(sig!==fingerprint){
   fingerprint=sig;lastLegs=[];ctHistoryReset('fcCards');
   const targets=[{v:2,title:'Kurs około 2,00'},{v:3,title:'Kurs około 3,00'},{v:100,title:'Tasiemka 100+'}];
   $('fcCards').innerHTML='<div class="card">'+ctHitPanel(pool,config.hit,running)+'<h2>Zestawy dnia</h2><p class="muted">'+esc(config.date)+' · L'+config.n+' · min. '+Math.round(config.hit*100)+'% · '+esc(fcCategories[stat])+' . Jeden typ z meczu. Jeśli cel jest osiągalny, preferujemy wyższą trafialność historyczną. Przy małej liczbie typów oba cele mogą wskazać ten sam najbliższy zestaw.</p><div class="nbc-grid">'+targets.map(t=>{
    const b=t.v===100?nbcLongChoice(fresh,now,config.hit,longChoice):nbcBuildPreferred(fresh,t.v,now,config.hit);if(b)lastLegs.push(...b.legs);
    return '<div class="nbc-card" data-risk="'+(t.v===100?'long':'normal')+'"><h3>'+esc(t.title)+'</h3>'+(t.v===100?nbcLongPanel(fresh,config.hit,longChoice,now):'')+(b?'<div class="nbc-odds">'+money(b.odds)+'</div>'+ctTicketFloor(b)+'<p class="nbc-time">'+(b.legs.length===1?'Singiel · 1 mecz':b.legs.length+' różnych meczów')+'</p>'+
     (b.nearTarget===false?'<p class="nbc-notice">Najbliższy znaleziony kurs poza zakresem '+money(t.v*.90)+'–'+money(t.v*1.12)+'.</p>':'')+(b.reached===false?'<p class="nbc-notice">Nie osiągnięto 100. '+(b.preferred?'Wariant preferuje wyższe trafienia; maksymalny iloczyn przy głównym filtrze: '+money(b.maxOdds)+'.':'Pokazano maksymalny iloczyn dla tego progu.')+'</p>':'')+b.legs.map(leg).join(''):'<p class="muted">Brak aktualnych typów do zestawu z wybranymi filtrami.</p>')+
     (t.v===100?'<p class="nbc-notice">Bardzo wysokie ryzyko przegranej całego AKO.</p>':'')+'</div>';
   }).join('')+'</div><p class="muted">Dla rynku meczowego wymagamy wybranego pokrycia danych i odsetka trafień w ostatnich '+config.n+' meczach każdej drużyny. Dla zawodnika: ostatnie '+config.n+' potwierdzonych występów. Kadra nie gwarantuje udziału. Nie pokazujemy rynków o niezgodnych zasadach lub bez aktualnego kursu. Trafienia historyczne nie gwarantują wyniku, a kurs łączny jest iloczynem cen.</p></div>';
  }
  if(!running)ctRecord('football',lastLegs,config);
  $('fcNavigator').hidden=false;
  const count=upcoming.filter(f=>item(f)?.analysis).length;
  $('fcTotals').textContent=upcoming.length+' meczów przed rozpoczęciem · '+count+' z historią · '+fresh.length+' aktualnych typów spełniających filtr.'+(scheduleWarning?' '+scheduleWarning:'');
  ctHistoryReset('fcList');
  $('fcCandidates').innerHTML=upcoming.filter(f=>picked==='all'||picked===fcKey(f)).map((f,i)=>{
   const it=item(f)||{},k=fcKey(f);
   const rows=activeRows(f,now).filter(c=>filter(c)&&ctPass(c,config.hit)&&(!query||sbName(c.label+' '+c.marketName+' '+c.selection).includes(query))).sort((a,b)=>b.hits/b.n-a.hits/a.n||b.odds-a.odds);
   if(query&&!rows.length)return '';
   const active=nbcOfferFresh(it.offer,f,now);
   const reason=it.error||(!active&&it.offer?.matched?'Kursy wygasły. Odśwież ofertę.':it.status||'Oczekiwanie na dane.');
   return '<details class="nbc-match" data-fc-match="'+esc(k)+'" '+(opened.has(k)||picked===k||i===0&&!opened.size?'open':'')+'><summary><span class="nbc-match-title">'+esc(f.home)+' – '+esc(f.away)+'</span><span class="nbc-match-meta">'+esc(f.time)+' czasu PL · '+esc(f.league||'')+' · Przed meczem</span><span class="nbc-chip '+(rows.length?'good':'')+'">'+rows.length+' typów zgodnych z filtrem</span></summary><div class="nbc-match-content">'+
    (rows.length?rows.map(leg).join(''):'<p class="muted">'+esc(reason)+'</p>')+'</div></details>';
  }).join('')||'<p class="muted">Brak meczów przed rozpoczęciem lub wyników dla filtra.</p>';
 }
 function recompute(f){const it=item(f);if(it)it.rows=it.analysis?fcCollect(it.analysis,it.offer,config.n,0,Date.now(),config.filters):[];}
 function setBusy(b){running=b;for(const id of ['fcDate','fcLeague','fcN','fcMin','fcVenue','fcMinutes','fcCoverage','fcStart'])$(id).disabled=b;$('fcStop').disabled=!b;$('fcRefresh').disabled=b||!games.length;}
 function reset(){
  if(running)return;config=null;longChoice='auto';games=[];details.clear();opened.clear();fingerprint='';matchFingerprint='';scheduleWarning='';
  $('fcCards').innerHTML='';$('fcCandidates').innerHTML='';$('fcMatch').replaceChildren(new Option('Wszystkie mecze','all'));$('fcNavigator').hidden=true;$('fcRefresh').disabled=true;$('fcStatus').textContent='Zmieniono ustawienia. Pobierz mecze ponownie.';
 }
 for(const id of ['fcDate','fcLeague','fcN','fcVenue','fcMinutes','fcCoverage'])$(id).onchange=reset;
 for(const id of ['fcMin'])$(id).onchange=()=>{if(!config||running)return;config.n=Number($('fcN').value);config.hit=Number($('fcMin').value)/100;longChoice='auto';render();};
 $('fcCards').addEventListener('click',e=>{const v=e.target.closest('button[data-ct-long]');if(v&&!running&&config){longChoice=v.dataset.ctLong;render();return;}const b=e.target.closest('button[data-ct-hit]');if(!b||running||!config)return;$('fcMin').value=b.dataset.ctHit;$('fcMin').onchange();});
 $('fcStat').onchange=render;$('fcMatch').onchange=render;$('fcSearch').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(render,160);};
 $('fcStop').onclick=()=>{seq++;setBusy(false);$('fcStatus').textContent='Przerwano. Pokazano tylko pobrane i aktualne dane.';render();};
 async function refresh(f,my){
  const it=item(f);if(!fcUpcoming(f)||my!==seq)return false;
  try{
   const offer=await callApi('superbet/quotes',{date:config.date,id:f.id,league:f.leagueId});
   if(my!==seq)return false;
   it.offer=offer;it.error='';it.status=offer.matched?(offer.quotes||[]).length+' zweryfikowanych kursów · '+(it.analysis?'Brak typów spełniających filtr.':'Oczekiwanie na historię ESPN.'):(offer.reason||'Brak aktywnej oferty.');
   recompute(f);return nbcOfferFresh(offer,f);
  }catch(e){if(my===seq){it.offer=null;it.rows=[];it.error='Superbet: '+e.message;}return false;}
 }
 function done(){
  const eligibleGames=games.filter(f=>eligible(f));
  const verified=eligibleGames.filter(f=>nbcOfferFresh(item(f)?.offer,f)).length;
  $('fcStatus').textContent='Gotowe: '+eligibleGames.length+' meczów przed rozpoczęciem · '+verified+' z aktualną ofertą. '+scheduleWarning;
 }
 async function refreshGames(my,fs){
  $('fcProgress').max=Math.max(1,fs.length);$('fcProgress').value=0;
  for(let i=0;i<fs.length&&my===seq;i++){
   const f=fs[i];$('fcStatus').textContent='Superbet '+(i+1)+'/'+fs.length+' · '+f.home+' – '+f.away;
   await refresh(f,my);if(my!==seq)return;$('fcProgress').value=i+1;render();
  }
 }
 $('fcRefresh').onclick=async()=>{if(running||!config)return;const my=++seq;setBusy(true);try{await refreshGames(my,games.filter(f=>eligible(f)));if(my===seq)done();}finally{if(my===seq){setBusy(false);render();}}};
 $('fcStart').onclick=async()=>{
  if(running)return;reset();const my=++seq;
  longChoice='auto';config={date:$('fcDate').value,league:$('fcLeague').value,n:Number($('fcN').value),hit:Number($('fcMin').value)/100,filters:ctRead('fc')};
  $('fcSearch').value='';setBusy(true);render();$('fcStatus').textContent='Pobieranie terminarza piłkarskiego ESPN…';$('fcProgress').value=0;
  try{
   const schedule=await callApi('football/coupon-fixtures',{date:config.date,league:config.league});if(my!==seq)return;
   scheduleWarning=schedule.unavailable?.length?'Niepełne dane z '+schedule.unavailable.length+' lig.':'';
   games=[...new Map((schedule.matches||[]).filter(f=>fcUpcoming(f)).map(f=>[fcKey(f),f])).values()].sort((a,b)=>a.kickoff-b.kickoff);
   for(const f of games)details.set(fcKey(f),{status:'Oczekuje na kursy Superbet…',rows:[]});
   render();if(!games.length){done();return;}
   $('fcProgress').max=games.length;
   for(let i=0;i<games.length;i++){
    const f=games[i],it=item(f);if(my!==seq)return;
    $('fcStatus').textContent='Superbet '+(i+1)+'/'+games.length+' · '+f.home+' – '+f.away;
    if(await refresh(f,my)&&my===seq&&fcUpcoming(f)&&it.offer.quotes?.length){
     $('fcStatus').textContent='Historia ESPN '+(i+1)+'/'+games.length+' · '+f.home+' – '+f.away;
     try{
      // Fetch a buffer so changing 5/10 matches requires no new request and
      // players who missed recent team fixtures may still have ten appearances.
      const d=await callApi('football/coupon-history',{date:config.date,league:f.leagueId,id:f.id,n:ctDepth(config.n,config.filters)});
      if(my!==seq)return;
      if(fcKey(d.fixture||{})!==fcKey(f))throw Error('Niespójny mecz.');
      it.analysis=d;it.error='';it.status='Brak aktualnych typów spełniających próg i pełną próbę.';
      if(!nbcOfferFresh(it.offer,f))await refresh(f,my);else recompute(f);
     }catch(e){if(my!==seq)return;it.error='Historia ESPN: '+e.message;it.rows=[];}
    }
    if(my!==seq)return;$('fcProgress').value=i+1;render();
   }
   const stale=games.filter(f=>eligible(f)&&item(f)?.analysis&&item(f)?.offer?.matched&&Date.now()-Date.parse(item(f).offer.fetchedAt)>120000);
   if(stale.length)await refreshGames(my,stale);
   if(my===seq)done();
  }catch(e){if(my===seq)$('fcStatus').textContent=e.message;}
  finally{if(my===seq){setBusy(false);render();}}
 };
 setInterval(()=>{if(config&&document.body.dataset.view==='footballCoupons'&&Date.now()>=nextExpiry)render();},1000);
 document.addEventListener('visibilitychange',()=>{if(config&&!document.hidden)render();});
})();
