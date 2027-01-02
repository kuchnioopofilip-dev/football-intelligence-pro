/* Pre-match football coupons: exact public Superbet markets and empirical ESPN histories. */
const fcBackupLeagues={'sb.egy.1':'Premier League (Egipt)','sb.sco.3':'League One (Szkocja)','sb.sco.4':'League Two (Szkocja)','sb.ksa.supercup':'Superpuchar (Arabia Saudyjska)','sb.tur.cup':'Puchar Turcji','sb.gre.cup':'Puchar Grecji'};
const fcExtraLeagues=typeof __FOOTBALL_BACKUP_JSON__==='undefined'?{}:__FOOTBALL_BACKUP_JSON__;
Object.assign(fcBackupLeagues,fcExtraLeagues);
const fcDynamicLeagues={};
const fcLeagues=()=>({...espnLeagues,...fcBackupLeagues,...fcDynamicLeagues});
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
   const side=String(t.id)===String(f.homeId)?'home':'away',history=ctSafePlayerHistory(p.history,side==='home'?d.historyH:d.historyA,filters,side),k=q.market.slice(7),sample=fcSample(history,n,r=>({value:r.stats?.[k],hit:fcLineHit(r.stats?.[k],q)}),filters,true,String(t.id)===String(f.homeId)?'home':'away');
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
   playerId:player?String(player.id):null,player:player?.name||null,team,teamId,marketKey:q.market,marketId:q.market,side:q.side,threshold:q.line??0,odds:q.price,n:weakest.n,hits,p,samples,
   fetchedAt:offer.fetchedAt,offerKickoff:offer.offerKickoff};
  const key=JSON.stringify([q.market,q.side,q.line??null,player?.id??null,q.teamSide??null]);
  items.set(key,items.has(key)?null:c);
 }
 return [...items.values()].filter(Boolean);
}
(function(){
 const root=$('footballCoupons');if(!root)return;
 const options=(values,current)=>values.map(v=>'<option value="'+esc(String(v))+'" '+(v===current?'selected':'')+'>'+v+'</option>').join('');
 root.innerHTML='<div class="card nbc-head"><h2>Kupony piłkarskie</h2><p class="muted">Historia ESPN i zapasowe <a href="https://github.com/oladeeayo/open-matchday" target="_blank" rel="noopener noreferrer">open-matchday</a> i <a href="https://lnfa.dz/en/calendar" target="_blank" rel="noopener noreferrer">LNFA (Algieria)</a> · kursy Superbet PL. Ostatnie odczyty pozostają widoczne po wygaśnięciu kursu.</p><div class="grid">'+
  '<div><label for="fcDate">Data meczów (Polska)</label><input id="fcDate" type="date"></div>'+
  '<div><label for="fcRange">Zakres meczów</label><select id="fcRange"><option value="1">Wybrany dzień</option><option value="3" selected>3 dni od daty</option><option value="7">7 dni od daty</option></select></div>'+
  '<div><label for="fcLeague">Liga</label><select id="fcLeague"><option value="all">Wszystkie dostępne ligi</option>'+Object.entries(fcLeagues()).map(([v,n])=>'<option value="'+esc(v)+'">'+esc(n)+(Object.hasOwn(fcBackupLeagues,v)?' (historia ligowa)':'')+'</option>').join('')+'</select></div>'+
  '<div><label for="fcN">Ostatnie mecze / występy</label><select id="fcN">'+options([5,10,15,20,25,30],10)+'</select></div>'+
  '<div><label for="fcMin">Minimum trafień historycznych (%)</label><select id="fcMin">'+[10,20,30,40,50,60,70,80,90,100].map(v=>'<option value="'+v+'" '+(v===60?'selected':'')+'>'+v+'%</option>').join('')+'</select></div>'+
  ctOddsControl('fc')+
  '<div><label for="fcStat">Rodzaj statystyki</label><select id="fcStat">'+Object.entries(fcCategories).map(([v,l])=>'<option value="'+esc(v)+'">'+esc(l)+'</option>').join('')+'</select></div></div>'+
  ctControls('fc','football')+'<div class="actions"><button id="fcStart" class="primary" type="button">Pobierz mecze i generuj</button><button id="fcLeaguePreview" type="button">Sprawdź dostępne ligi</button><button id="fcRefresh" type="button" disabled>Odśwież same kursy</button><button id="fcStop" type="button" disabled>Przerwij</button></div><progress id="fcProgress" max="1" value="0"></progress><p id="fcBackground" class="muted" role="status">Skan w tle: możesz przełączyć aplikację po rozpoczęciu.</p><p id="fcStatus" role="status" aria-live="polite" class="muted">Wybierz datę i zakres. Wyszukamy wszystkie ligi z aktywnej oferty Superbet.</p></div>'+
  '<div id="fcDataStatus" class="card fi-data-status"><div class="fi-data-head"><strong>Status danych</strong><span>Przed pobraniem</span></div><small>Uruchom analizę, aby sprawdzić aktualność i dostępność historii.</small></div><div id="fcCards"></div><div id="fcNavigator" class="card" hidden><h2>Typy spełniające filtr</h2><div class="grid"><div><label for="fcMatch">Mecz</label><select id="fcMatch"><option value="all">Wszystkie mecze</option></select></div><div><label for="fcSearch">Szukaj typu / zawodnika</label><input id="fcSearch" type="search" placeholder="np. gole, rożne, zawodnik"></div></div><p id="fcTotals" class="muted"></p><div id="fcCandidates"></div></div>';
 ctRestoreOdds('fc');
 const today=archiveToday();$('fcDate').min=today;$('fcDate').max=archiveDateShift(today,7);$('fcDate').value=today;
 let bg=null;
 const scanCall=(path,params)=>bg?bg.get(path,params):callApi(path,params);
 let seq=0,running=false,autoBusy=false,autoRetryAt=0,config=null,games=[],details=new Map(),fingerprint='',lastLegs=[],matchFingerprint='',navigatorFingerprint='',nextExpiry=Infinity,searchTimer=null,opened=new Set(),scheduleWarning='',allLines=[],allShown=0;
 const lastAttempt=new Map(),cacheKey='fi-football-scan-v1',viewKey=cacheKey+'-view';
 let previewSeq=0;
 const rangeOf=c=>[1,3,7].includes(Number(c?.days))?Number(c.days):1;
 const inRange=(f,c)=>f.date>=c.date&&f.date<=archiveDateShift(c.date,rangeOf(c)-1);
 const validLeague=k=>Object.hasOwn(fcLeagues(),k)||/^football[.]sb[.][1-9]\d{0,8}[.][1-9]\d{0,8}$/.test(String(k));
 function fillLeagues(active=[],choice=$('fcLeague').value){
  const found=new Map();
  for(const x of active){if(!validLeague(x.id)||typeof x.label!=='string')continue;fcDynamicLeagues[x.id]=x.label;found.set(x.id,x);}
  const options=[new Option('Wszystkie dostępne ligi','all')];
  for(const x of found.values())options.push(new Option(x.label+' · '+x.count+' meczów'+(x.analysisAvailable===false?' (bez historii)':''),x.id));
  for(const [k,v] of Object.entries(fcLeagues()))if(!found.has(k))options.push(new Option(v,k));
  $('fcLeague').replaceChildren(...options);if(validLeague(choice)||choice==='all')$('fcLeague').value=choice;
 }
 const item=f=>details.get(fcKey(f));
 const money=v=>Number.isFinite(v)?v.toFixed(2).replace('.',','):'—';
 const eligible=(f,now=Date.now())=>fcUpcoming(f,now)&&(!Number.isFinite(item(f)?.offer?.offerKickoff)||item(f).offer.offerKickoff*1000>now);
 const knownRows=(f,now)=>((item(f)?.rows)||[]).filter(c=>nbcKnown(c,now)&&fcUpcoming(c.fixture,now));
 const rowKey=c=>JSON.stringify([c.market,c.side,c.threshold,c.playerId,c.teamId]);
 function leg(c){
  const pct=Math.round(c.hits/c.n*100),current=nbcFresh(c);
  return '<div class="nbc-leg" data-fc-leg="'+esc(nbcRankKey(c))+'"><div class="nbc-leg-title"><strong>'+esc(c.label)+'</strong><span class="nbc-price">'+money(c.odds)+'</span></div>'+(!current?'<small class="nbc-notice">Ostatni odczyt · kurs nieaktualny</small>':'')+
   '<small>'+esc(c.fixture.home)+' – '+esc(c.fixture.away)+' · '+esc(c.fixture.date||'')+' '+esc(c.fixture.time)+' · '+esc(c.fixture.league||'')+'</small>'+(c.fixture.historySource?'<small>Źródło: '+esc(c.fixture.historySource)+' · '+esc(c.fixture.historyScope||'historia ligowa')+'</small>':'')+
   '<div class="nbc-hit"><span><i style="width:'+pct+'%"></i></span><span>'+pct+'% '+(c.samples.length>1?'minimum z obu prób':'trafień')+'</span></div>'+
   '<small>'+c.samples.map(x=>esc(x.label)+': '+x.hits+'/'+x.n).join(' · ')+'</small><small>Superbet: '+esc(c.marketName)+' · '+esc(c.selection)+'</small>'+ctHistory(c.samples)+'</div>';
 }
 function render(){
  if(!config)return;
  const now=Date.now(),stat=$('fcStat').value,query=sbName($('fcSearch').value);
  const oldNavRows=[...$('fcCandidates').querySelectorAll('[data-fc-leg]')],navAnchor=oldNavRows.find(el=>el.getBoundingClientRect().bottom>80&&el.getBoundingClientRect().top<innerHeight),navKey=navAnchor?.dataset.fcLeg,navTop=navAnchor?.getBoundingClientRect().top;
  const openedHistory=new Set(oldNavRows.filter(el=>el.querySelector('details.ct-history')?.open).map(el=>el.dataset.fcLeg));
  for(const node of $('fcCandidates').querySelectorAll('details[data-fc-match]')){if(node.open)opened.add(node.dataset.fcMatch);else opened.delete(node.dataset.fcMatch);}
  const upcoming=games.filter(f=>eligible(f,now));
  nextExpiry=Math.min(Infinity,...upcoming.flatMap(f=>[f.kickoff*1000,(item(f)?.offer?.offerKickoff||0)*1000,Date.parse(item(f)?.offer?.fetchedAt)+180001]).filter(t=>t>now));
  const keys=upcoming.map(fcKey).join('|'),choice=$('fcMatch').value;
  if(keys!==matchFingerprint){
   matchFingerprint=keys;$('fcMatch').replaceChildren(new Option('Wszystkie mecze','all'),...upcoming.map(f=>new Option(f.date+' '+f.time+' · '+f.home+' – '+f.away,fcKey(f))));
   if(upcoming.some(f=>fcKey(f)===choice))$('fcMatch').value=choice;
  }
  const picked=$('fcMatch').value;
  const filter=c=>(stat==='all'||c.stat===stat)&&ctPassOdds(c,config.minOdds);
  const pool=upcoming.flatMap(f=>knownRows(f,now).filter(filter));
  const fresh=nbcAllEligible(pool,config.hit,now),saved=nbcAllEligible(pool,config.hit,now,true);
  ctDataStatus('fc',upcoming,item,config.n,running,now);
  const sig=JSON.stringify([config.date,rangeOf(config),config.n,config.hit,config.minOdds,stat,running,upcoming.map(f=>[fcKey(f),f.historySource,item(f)?.error,item(f)?.status]),pool.map(c=>[fcKey(c.fixture),rowKey(c),c.label,c.odds,c.fetchedAt,c.hits,c.n,nbcFresh(c,now)])]);
  if(sig!==fingerprint){
   const oldRows=[...$('fcCards').querySelectorAll('[data-rank-key]')],anchor=oldRows.find(el=>el.getBoundingClientRect().bottom>80&&el.getBoundingClientRect().top<innerHeight),anchorKey=anchor?.dataset.rankKey,anchorTop=anchor?.getBoundingClientRect().top;
   const focus=nbcRankFocus('fc'),filtered=nbcRankMatches(saved,fiRankQueries.fc);
   const count=Math.max(40,allShown,anchorKey?filtered.findIndex(c=>nbcRankKey(c)===anchorKey)+1:0);
   fingerprint=sig;lastLegs=[];allLines=saved;allShown=0;ctHistoryReset('fcCards');
   const targets=[{v:2,title:'Kurs około 2,00'},{v:3,title:'Kurs około 3,00'}];
   const backup=upcoming.filter(f=>f.historySource).length, withData=upcoming.filter(f=>item(f)?.analysis).length;
   $('fcCards').innerHTML='<div class="card">'+ctHitPanel(pool,config.hit,running,true)+'<p class="muted">'+fresh.length+' aktualnych · '+(saved.length-fresh.length)+' ostatnich odczytów. '+upcoming.length+' meczów w terminarzu, '+withData+' z pobraną historią'+(backup?' · '+backup+' meczów ze źródła zapasowego':'')+'. Oferta odświeża się podczas przeglądania.</p>'+nbcAllLinesJump(saved,'fc')+'<h2 id="fcSets">Zestawy dnia</h2><p class="muted">'+esc(config.date+(rangeOf(config)>1?' – '+archiveDateShift(config.date,rangeOf(config)-1):''))+' · L'+config.n+' · min. '+Math.round(config.hit*100)+'% · kurs od '+ctOddsLabel(config.minOdds)+' · '+esc(fcCategories[stat])+'. Łączny kurs to iloczyn cen, nie potwierdzenie przyjęcia kuponu.</p><div class="nbc-grid">'+targets.map(t=>{
    const b=nbcBuildFiltered(fresh,t.v,now,config.hit);if(b)lastLegs.push(...b.legs);
    return '<div class="nbc-card"><h3>'+esc(t.title)+'</h3>'+(b?'<div class="nbc-odds">'+money(b.odds)+'</div>'+ctTicketFloor(b)+'<p class="nbc-time">'+(b.legs.length===1?'Singiel · 1 mecz':b.legs.length+' różnych meczów')+'</p>'+
     (b.nearTarget===false?'<p class="nbc-notice">Najbliższy znaleziony kurs poza zakresem '+money(t.v*.90)+'–'+money(t.v*1.12)+'.</p>':'')+b.legs.map(leg).join(''):'<p class="muted">Brak aktualnych typów do zestawu z wybranymi filtrami.</p>')+'</div>';
   }).join('')+'</div>'+nbcAllLinesSummary(saved,config.hit,'fc',true,config.minOdds)+'<p class="muted">Dla rynku meczowego wymagamy wybranego pokrycia danych i odsetka trafień w ostatnich '+config.n+' meczach każdej drużyny. Dla zawodnika: ostatnie '+config.n+' potwierdzonych występów. Kadra nie gwarantuje udziału. Źródła zapasowe open-matchday i LNFA obejmują dostępne mecze ligowe, również przed pucharami. Nie zawiera zweryfikowanej historii zawodników ani automatycznego rozliczenia tych spotkań w rejestrze ESPN. Zachowujemy poprzednie odczyty do rozpoczęcia meczu. Do zestawów trafiają wyłącznie potwierdzone, aktualne kursy. Trafienia historyczne nie gwarantują wyniku, a kurs łączny jest iloczynem cen.</p></div>';
   while(allShown<Math.min(count,filtered.length))showMoreLines();
   if(!filtered.length)showMoreLines();
   nbcRankRestoreFocus('fc',focus);
   if(anchorKey){const replacement=[...$('fcCards').querySelectorAll('[data-rank-key]')].find(el=>el.dataset.rankKey===anchorKey);if(replacement)window.scrollBy(0,replacement.getBoundingClientRect().top-anchorTop);}
  }
  if(!running)ctRecord('football',lastLegs,config);
  $('fcNavigator').hidden=false;
  const count=upcoming.filter(f=>item(f)?.analysis).length;
  $('fcTotals').textContent=upcoming.length+' meczów przed rozpoczęciem · '+count+' z historią · '+fresh.length+' aktualnych typów · '+(saved.length-fresh.length)+' ostatnich odczytów.'+(scheduleWarning?' '+scheduleWarning:'');
  const navSig=JSON.stringify([sig,picked,query,upcoming.map(f=>[fcKey(f),item(f)?.error,item(f)?.status,nbcOfferFresh(item(f)?.offer,f,now)])]);
  if(navSig===navigatorFingerprint)return;
  navigatorFingerprint=navSig;
  ctHistoryReset('fcList');
  $('fcCandidates').innerHTML=upcoming.filter(f=>picked==='all'||picked===fcKey(f)).map((f,i)=>{
   const it=item(f)||{},k=fcKey(f);
   const rows=knownRows(f,now).filter(c=>filter(c)&&ctPass(c,config.hit)&&(!query||sbName(c.label+' '+c.marketName+' '+c.selection).includes(query))).sort((a,b)=>b.hits/b.n-a.hits/a.n||b.odds-a.odds);
   if(query&&!rows.length)return '';
   const active=nbcOfferFresh(it.offer,f,now);
   const reason=it.error||(f.analysisAvailable===false?'Brak potwierdzonej darmowej historii lub zgodnego dopasowania meczu — mecz w ofercie, bez analizy.':active&&it.analysis&&!rows.length?'Brak typów spełniających jednocześnie minimum trafień i kursu.':!active&&it.rows?.length?'Kursy wymagają ponownego potwierdzenia.':it.status||'Oczekiwanie na dane.');
   return '<details class="nbc-match" data-fc-match="'+esc(k)+'" '+(opened.has(k)||picked===k||i===0&&!opened.size?'open':'')+'><summary><span class="nbc-match-title">'+esc(f.home)+' – '+esc(f.away)+'</span><span class="nbc-match-meta">'+esc(f.date)+' '+esc(f.time)+' czasu PL · '+esc(f.league||'')+' · Przed meczem'+(f.historySource?' · '+esc(f.historySource)+' (historia ligowa)':'')+'</span><span class="nbc-chip '+(rows.length?'good':'')+'">'+rows.length+' typów zgodnych z filtrem</span></summary><div class="nbc-match-content">'+
    (rows.length?(!active?'<p class="nbc-notice">Kursy nieaktualne — zachowano historię.</p>':'')+rows.map(leg).join(''):'<p class="muted">'+esc(reason)+'</p>')+'</div></details>';
  }).join('')||'<p class="muted">Brak meczów przed rozpoczęciem lub wyników dla filtra.</p>';
  const updated=[...$('fcCandidates').querySelectorAll('[data-fc-leg]')];
  for(const el of updated)if(openedHistory.has(el.dataset.fcLeg)){const d=el.querySelector('details.ct-history');if(d){d.open=true;const box=d.querySelector('.ct-history-content'),samples=ctHistoryMaps.get(d.dataset.ctGroup)?.[Number(d.dataset.ctId)];if(box&&samples)box.innerHTML=ctHistoryContent(samples);}}
  if(navKey){const replacement=updated.find(el=>el.dataset.fcLeg===navKey);if(replacement)window.scrollBy(0,replacement.getBoundingClientRect().top-navTop);}
 }
 function recompute(f){
  const it=item(f);if(!it?.analysis)return;
  const now=Date.now(),offer=it.offer,at=Date.parse(offer?.fetchedAt);
  // History may finish after the quote TTL. Analyse the genuine recorded
  // quote at its observation time, never label it current at the actual time.
  const asOf=Number.isFinite(at)&&at<=now+60000&&fcUpcoming(f,now)?Math.min(now,at+180000):now;
  const rows=fcCollect(it.analysis,offer,config.n,0,asOf,config.filters);
  // Retain unavailable lines for reference; they cannot enter current sets.
  const merged=new Map((it.rows||[]).filter(c=>nbcKnown(c,now)&&fcUpcoming(c.fixture,now)).map(c=>[rowKey(c),{...c,unconfirmed:true}]));
  if(nbcOfferFresh(offer,f,asOf))for(const c of rows)merged.set(rowKey(c),c);
  it.rows=[...merged.values()];
 }
 function markUnconfirmed(it){it.rows=(it.rows||[]).map(r=>({...r,unconfirmed:true}));}
 function setBusy(b){running=b;for(const id of ['fcDate','fcRange','fcLeague','fcN','fcMin','fcMinOdds','fcVenue','fcMinutes','fcCoverage','fcStart','fcLeaguePreview'])$(id).disabled=b;$('fcStop').disabled=!b;$('fcRefresh').disabled=b||!games.length;}
 // Session storage is enough for ordinary reloads. Very large scans use
 // IndexedDB; a compact immediate fallback keeps at least the ranking visible.
 function dbOpen(){return new Promise((resolve,reject)=>{
  if(typeof indexedDB==='undefined')return reject(Error('Storage unavailable'));
  const r=indexedDB.open('fi-football-scans',1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('scans'))r.result.createObjectStore('scans');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });}
 async function dbWrite(key,value){try{const db=await dbOpen();await new Promise((resolve,reject)=>{const tx=db.transaction('scans','readwrite');if(value===null)tx.objectStore('scans').delete(key);else tx.objectStore('scans').put(value,key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});db.close();}catch{}}
 async function dbRead(key){try{const db=await dbOpen();const result=await new Promise((resolve,reject)=>{const r=db.transaction('scans').objectStore('scans').get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});db.close();return result;}catch{return null;}}
 let storageId='';try{storageId=sessionStorage.getItem(cacheKey+'-id')||'';if(!storageId){storageId=String(Date.now())+'-'+Math.random().toString(36).slice(2);sessionStorage.setItem(cacheKey+'-id',storageId);}}catch{}
 function clearScanCache(){try{sessionStorage.setItem(cacheKey,JSON.stringify({cleared:true}));sessionStorage.removeItem(viewKey);}catch{}if(storageId)writeQueue=writeQueue.then(()=>dbWrite(storageId,null));}
 function saveView(){if(!config)return;try{sessionStorage.setItem(viewKey,JSON.stringify({date:config.date,days:rangeOf(config),league:config.league,n:config.n,hit:config.hit,minOdds:config.minOdds,stat:$('fcStat').value,match:$('fcMatch').value,search:$('fcSearch').value,rankQuery:fiRankQueries.fc,shown:allShown}));}catch{}}
 let snapshotVersion=0,writeQueue=Promise.resolve(),lastSavedAt=0;
 function saveScan(){
  if(!config||!games.length)return;
  saveView();lastSavedAt=Date.now();
  const version=++snapshotVersion,entries=games.filter(f=>fcUpcoming(f)).map(f=>{
   const it=item(f)||{};return [f,{offer:it.offer,analysis:it.analysis,error:it.error,status:it.status,rows:it.rows||[]}];
  });
  const snapshot={config:{...config},entries,scheduleWarning,version};
  try{
   const json=JSON.stringify(snapshot);
   // Limit synchronous session storage to a reasonable size; persist full
   // large results in IndexedDB and keep lightweight rows for immediate UI.
   if(json.length<1700000){sessionStorage.setItem(cacheKey,json);return;}
  }catch{}
  if(storageId)writeQueue=writeQueue.then(()=>dbWrite(storageId,snapshot));
  try{
   const compact={...snapshot,compact:true,entries:entries.map(([f,it])=>[f,{status:it.status,error:it.error,offer:it.offer?{...it.offer,quotes:[],matched:false}:null,rows:it.rows.map(c=>({...c,unconfirmed:true,samples:(c.samples||[]).map(({observations,...sample})=>({...sample,observations:[]}))}))}])};
   sessionStorage.setItem(cacheKey,JSON.stringify(compact));
  }catch{try{sessionStorage.removeItem(cacheKey);}catch{}/* Full snapshot remains in IndexedDB or memory. */}
 }
 function validSnapshot(snapshot){
  const c=snapshot?.config,today=archiveToday();
  return c&&Array.isArray(snapshot.entries)&&archiveDateShift(c.date,rangeOf(c)-1)>=today&&c.date<=archiveDateShift(today,7)&&(c.league==='all'||validLeague(c.league))&&[5,10,15,20,25,30].includes(c.n)&&Number.isFinite(c.hit)&&c.hit>=.1&&c.hit<=1&&c.filters;
 }
 function applySnapshot(snapshot,view){
  if(!validSnapshot(snapshot))return false;
  const c=snapshot.config,entries=snapshot.entries.filter(([f])=>fcUpcoming(f)&&inRange(f,c)&&validLeague(f.leagueId));
  if(!entries.length)return false;
  config={...c,days:rangeOf(c)};games=entries.map(([f])=>f);details=new Map(entries.map(([f,it])=>[fcKey(f),it]));scheduleWarning=snapshot.scheduleWarning||'';snapshotVersion=Math.max(snapshotVersion,Number(snapshot.version)||0);
  const sameView=view?.date===c.date&&rangeOf(view)===rangeOf(c)&&view?.league===c.league&&view?.n===c.n;
  if(sameView&&Number.isFinite(view.hit)&&view.hit>=.1&&view.hit<=1)config.hit=view.hit;
  config.minOdds=ctRestoreOdds('fc',sameView&&Object.hasOwn(view,'minOdds')?view.minOdds:c.minOdds);
  $('fcDate').value=c.date;$('fcRange').value=String(rangeOf(c));for(const f of games)if(!Object.hasOwn(fcLeagues(),f.leagueId))fcDynamicLeagues[f.leagueId]=f.league;fillLeagues([],c.league);$('fcN').value=String(c.n);$('fcMin').value=String(Math.round(config.hit*100));$('fcStat').value=sameView&&Object.hasOwn(fcCategories,view.stat)?view.stat:'all';$('fcVenue').value=c.filters.venue;$('fcMinutes').value=String(c.filters.minutes);$('fcCoverage').value=String(c.filters.coverage);
  $('fcSearch').value=sameView?String(view.search||''):'';fiRankQueries.fc=sameView?String(view.rankQuery||''):'';allShown=sameView?Math.min(5000,Math.max(0,Number(view.shown)||0)):0;
  fingerprint='';matchFingerprint='';navigatorFingerprint='';for(const f of games){const it=item(f);if(it.analysis&&it.offer)recompute(f);}
  setBusy(false);done();render();if(sameView&&games.some(f=>fcKey(f)===view.match)){$('fcMatch').value=view.match;render();}
  return true;
 }
 function restoreScan(){
  try{
   const snapshot=JSON.parse(sessionStorage.getItem(cacheKey)||'null'),view=JSON.parse(sessionStorage.getItem(viewKey)||'null');
   if(snapshot?.cleared)return;
   if(snapshot&&!validSnapshot(snapshot)){clearScanCache();return;}
   if(snapshot)applySnapshot(snapshot,view);
   if(storageId&&(!snapshot||snapshot.compact)){
    const my=seq;
    dbRead(storageId).then(full=>{if(my!==seq||running||autoBusy||!validSnapshot(full)||snapshot&&full.version<snapshot.version)return;applySnapshot(full,view);});
   }
  }catch{/* Invalid cache must never prevent loading or scanning the page. */}
 }
 function reset(){
  if(running)return;ctClearDataStatus('fc');seq++;previewSeq++;fiRankQueries.fc='';config=null;games=[];details.clear();lastAttempt.clear();opened.clear();fingerprint='';matchFingerprint='';navigatorFingerprint='';scheduleWarning='';allShown=0;nextExpiry=Infinity;clearScanCache();
  $('fcCards').innerHTML='';$('fcCandidates').innerHTML='';$('fcMatch').replaceChildren(new Option('Wszystkie mecze','all'));$('fcNavigator').hidden=true;$('fcRefresh').disabled=true;$('fcStatus').textContent='Zmieniono ustawienia. Pobierz mecze ponownie.';
 }
 for(const id of ['fcDate','fcRange','fcLeague','fcN','fcVenue','fcMinutes','fcCoverage'])$(id).onchange=reset;
 $('fcMin').onchange=()=>{if(!config||running)return;config.hit=Number($('fcMin').value)/100;render();saveView();};
 function oddsChanged(){
  if(running)return;
  const minOdds=ctReadOdds('fc');
  if(config){config.minOdds=minOdds;render();saveView();}
 }
 $('fcMinOdds').oninput=oddsChanged;
 $('fcMinOdds').onchange=oddsChanged;
 function showMoreLines(){allShown=nbcRankPageForQuery(allLines,allShown,config.hit,Date.now(),'fc',true);}
 $('fcCards').addEventListener('input',e=>{if(e.target.id!=='fcRankSearch'||!config)return;fiRankQueries.fc=e.target.value;allShown=0;showMoreLines();saveView();});
 $('fcCards').addEventListener('click',e=>{if(e.target.closest('[data-rank-jump]')){nbcJumpToRank('fc');return;}if(e.target.closest('#fcAllMore')&&config){showMoreLines();saveView();return;}const b=e.target.closest('button[data-ct-hit]');if(!b||running||!config)return;$('fcMin').value=b.dataset.ctHit;$('fcMin').onchange();});
 $('fcStat').onchange=()=>{render();saveView();};$('fcMatch').onchange=()=>{render();saveView();};$('fcSearch').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{render();saveView();},160);};
 $('fcStop').onclick=()=>{seq++;if(bg){bg.cancel();bg=null;}setBusy(false);$('fcStatus').textContent='Przerwano. Zachowano już pobrane wyniki.';render();saveScan();};
 async function refresh(f,my){
  const it=item(f);if(!it||!fcUpcoming(f)||my!==seq)return false;
  lastAttempt.set(fcKey(f),Date.now());
  try{
   const offer=await scanCall('superbet/quotes',{date:f.date,id:f.id,league:f.leagueId});
   if(my!==seq)return false;
   if(!offer||typeof offer.matched!=='boolean'||offer.matched&&!Array.isArray(offer.quotes))throw Error('Niekompletna odpowiedź.');
   it.offer=offer;it.error='';it.status=offer.matched?(offer.quotes||[]).length+' zweryfikowanych kursów · '+(it.analysis?'Historia gotowa.':'Oczekiwanie na historię '+(f.historySource||'ESPN')+'.'):(offer.reason||'Brak aktywnej oferty.');
   if(it.analysis)recompute(f);else markUnconfirmed(it);
   return bg?!!offer.matched&&!!offer.quotes?.length:nbcOfferFresh(offer,f);
  }catch(e){if(my===seq){if(it.offer)it.offer={...it.offer,matched:false};markUnconfirmed(it);it.error='Superbet: '+e.message;autoRetryAt=Date.now()+90000;}return false;}
 }
 async function fetchHistory(f,my){
  const it=item(f);if(!it||it.analysis||my!==seq||!fcUpcoming(f)||!it.offer?.matched||!it.offer.quotes?.length)return;
  try{
   const d=await scanCall('football/coupon-history',{date:f.date,league:f.leagueId,id:f.id,n:ctDepth(config.n,config.filters)});
   if(my!==seq)return;
   if(!ctFixtureSame(d.fixture,f)||!Array.isArray(d.historyH)||!Array.isArray(d.historyA))throw Error('Niespójna historia meczu.');
   d.fiHistoryFetchedAt=d.fiHistoryFetchedAt||new Date().toISOString();it.analysis=d;it.error='';it.status=f.historySource?'Historia ligowa '+f.historySource+': '+d.historyH.length+'/'+d.historyA.length+' meczów.':'Historia gotowa.';recompute(f);
  }catch(e){if(my===seq)it.error=(f.historySource||'Historia ESPN')+': '+e.message;}
 }
 function done(){
  const now=Date.now(),eligibleGames=games.filter(f=>eligible(f,now)),verified=eligibleGames.filter(f=>nbcOfferFresh(item(f)?.offer,f,now)).length,saved=eligibleGames.flatMap(f=>knownRows(f,now)),count=saved.filter(c=>!nbcFresh(c,now)).length;
  $('fcStatus').textContent='Gotowe: '+eligibleGames.length+' meczów przed rozpoczęciem · '+verified+' z aktualną ofertą. '+(count?count+' zachowanych nieaktualnych linii. ':'')+scheduleWarning;
 }
 async function refreshGames(my,fs,quiet=false,history=false){
  if(!quiet){$('fcProgress').max=Math.max(1,fs.length);$('fcProgress').value=0;}
  for(let i=0;i<fs.length&&my===seq;i++){
   const f=fs[i];if(!quiet)$('fcStatus').textContent='Superbet '+(i+1)+'/'+fs.length+' · '+f.home+' – '+f.away;
   if(f.analysisAvailable===false){if(!quiet)$('fcProgress').value=i+1;render();continue;}
   const available=await refresh(f,my);if(my!==seq)return;
   if(history&&available&&!item(f)?.analysis){if(!quiet)$('fcStatus').textContent='Historia '+(f.historySource||'ESPN')+' '+(i+1)+'/'+fs.length+' · '+f.home+' – '+f.away;await fetchHistory(f,my);}
   if(my!==seq)return;if(!quiet)$('fcProgress').value=i+1;render();if(!quiet&&Date.now()-lastSavedAt>=5000)saveScan();
  }
 }
 $('fcRefresh').onclick=async()=>{if(running||!config)return;const my=++seq;setBusy(true);try{await refreshGames(my,games.filter(f=>eligible(f)),false,true);if(my===seq)done();}finally{if(my===seq){setBusy(false);render();saveScan();}}};
 $('fcLeaguePreview').onclick=async()=>{
  if(running)return;
  const my=++previewSeq,day=$('fcDate').value,days=rangeOf({days:$('fcRange').value});
  $('fcLeaguePreview').disabled=true;$('fcStatus').textContent='Sprawdzanie lig i terminów Superbet…';
  try{
   const schedule=await callApi('football/coupon-fixtures',{date:day,league:'all',days,preview:1});
   if(my!==previewSeq||running)return;
   if(!Array.isArray(schedule.leagueOptions))throw Error('Brak listy lig.');
   fillLeagues(schedule.leagueOptions);$('fcStatus').textContent=schedule.leagueOptions.length+' aktywnych lig · '+schedule.matches.length+' meczów. Wybierz ligę lub wszystkie i uruchom analizę.';
  }catch(e){if(my===previewSeq&&!running)$('fcStatus').textContent=e.message;}
  finally{if(!running)$('fcLeaguePreview').disabled=false;}
 };
 $('fcStart').onclick=async()=>{
  if(running)return;
  const minOdds=ctReadOdds('fc');if(minOdds===null)return;
  const requested={date:$('fcDate').value,days:rangeOf({days:$('fcRange').value}),league:$('fcLeague').value,n:Number($('fcN').value),hit:Number($('fcMin').value)/100,minOdds,filters:ctRead('fc')};
  // Re-running the same scan must not wipe the previous results while the
  // schedule or odds server is temporarily unreachable.
  const same=config&&config.date===requested.date&&rangeOf(config)===requested.days&&config.league===requested.league&&config.n===requested.n&&JSON.stringify(config.filters)===JSON.stringify(requested.filters);
  if(!same)reset();
  const my=++seq;config=requested;setBusy(true);render();$('fcStatus').textContent='Pobieranie terminarza ESPN i Superbet…';$('fcProgress').value=0;
  try{
   const job=await fiBgOpen('fc',{sport:'football',date:config.date,days:rangeOf(config),league:config.league,n:ctDepth(config.n,config.filters)});if(my!==seq){job?.cancel();return;}bg=job;
   const schedule=await scanCall('football/coupon-fixtures',{date:config.date,league:config.league,days:rangeOf(config)});if(my!==seq)return;
   if(!Array.isArray(schedule.matches))throw Error('Niekompletny terminarz.');
   scheduleWarning=schedule.unavailable?.length?'Niepełne dane z '+schedule.unavailable.length+' lig.':'';
   if(Array.isArray(schedule.leagueOptions))fillLeagues(schedule.leagueOptions,config.league);
   const upcoming=schedule.matches.filter(f=>fcUpcoming(f)&&inRange(f,config));
   if(typeof archiveAutoSchedule==='function')archiveAutoSchedule(upcoming).catch(e=>console.warn('Automatyczna analiza:',e.message));
   // Keep previously observed fixtures on a partial or empty offer scan.
   // Their quotes must be confirmed again; never include a started match.
   const byKey=new Map(games.filter(f=>eligible(f)).map(f=>[fcKey(f),f]));
   for(const f of upcoming){
    const sameOffer=f.sbEventId&&[...byKey.values()].find(old=>old.sbEventId===f.sbEventId&&fcKey(old)!==fcKey(f));
    if(sameOffer){
     if(f.analysisAvailable===false&&item(sameOffer)?.analysis)continue;
     byKey.delete(fcKey(sameOffer));details.delete(fcKey(sameOffer));
    }
    byKey.set(fcKey(f),f);
   }
   games=[...byKey.values()].sort((a,b)=>a.kickoff-b.kickoff);
   for(const f of games)if(!item(f))details.set(fcKey(f),{status:f.analysisAvailable===false?'Brak potwierdzonej historii.':'Oczekuje na kursy Superbet…',rows:[]});
   render();if(!games.length){done();return;}
   await refreshGames(my,games,false,true);if(my!==seq)return;
   if(bg){bg.finish();bg=null;}
   const stale=games.filter(f=>eligible(f)&&item(f)?.analysis&&item(f)?.offer?.matched&&Date.now()-Date.parse(item(f).offer.fetchedAt)>120000);
   if(stale.length)await refreshGames(my,stale);
   if(my===seq)done();
  }catch(e){if(my===seq)$('fcStatus').textContent=e.message+(games.length?' Zachowano poprzednią analizę.':'');}
  finally{if(my===seq){if(bg){bg.finish();bg=null;}setBusy(false);render();saveScan();}}
 };
 async function autoRefresh(){
  if(!config||running||autoBusy||document.hidden||document.body.dataset.view!=='footballCoupons')return;
  const now=Date.now();if(now<autoRetryAt)return;
  const due=games.filter(f=>eligible(f,now)&&!!(item(f)?.analysis||item(f)?.rows?.length)&&now-(lastAttempt.get(fcKey(f))||0)>=90000&&(!nbcOfferFresh(item(f)?.offer,f,now)||now-Date.parse(item(f).offer.fetchedAt)>=120000));
  if(!due.length)return;
  const my=seq;autoBusy=true;
  try{await refreshGames(my,due,true,true);if(my===seq){done();render();saveScan();}}finally{autoBusy=false;}
 }
 setInterval(()=>{if(config&&!document.hidden&&document.body.dataset.view==='footballCoupons'){if(Date.now()>=nextExpiry){render();if(!running&&!autoBusy)done();}autoRefresh();}},1000);
 document.addEventListener('visibilitychange',()=>{if(config){if(document.hidden){saveView();saveScan();}else{render();autoRefresh();}}});
 if(typeof window!=='undefined'&&window.addEventListener)window.addEventListener('pagehide',saveScan);
 restoreScan();
 fiBgRestore('fc',()=>safelyResume());
 function safelyResume(){if(!running)$('fcStart').onclick();}
})();
