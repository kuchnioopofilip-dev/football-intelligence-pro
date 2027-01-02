/* Hockey: exact pre-match Superbet markets, separately scored regulation, full game and periods. */
const hcLeagueLabels=__HOCKEY_LEAGUES_JSON__;
const hcLeagues=()=>hcLeagueLabels;
const hcCategories={all:'Wszystkie statystyki',goals:'Gole w meczu',teamGoals:'Gole drużyn',result:'Wyniki i podwójna szansa',period:'Tercje',handicap:'Handicapy',score:'Dokładny wynik','player:goals':'Gole zawodników (NHL)','player:assists':'Asysty zawodników (NHL)','player:points':'Punkty zawodników (NHL)','player:shots':'Strzały na bramkę (NHL)','player:blocks':'Bloki zawodników (NHL)','player:hits':'Hity zawodników (NHL)','player:saves':'Obrony bramkarzy (NHL)','player:penaltyMinutes':'Minuty kar (NHL)'};
function hcCategory(k){
 const [scope,market]=String(k).split(':');
 if(scope==='player')return Object.hasOwn(hcCategories,k)?k:null;
 if(/^p[123]$/.test(scope))return 'period';
 if(!['reg','full'].includes(scope))return null;
 return ({total:'goals',team1:'teamGoals',team2:'teamGoals',result:'result',dc:'result',handicap:'handicap',score:'score'})[market]||null;
}
const hcMarketLabels={};
const hcUpcoming=(f,now=Date.now())=>fcUpcoming(f,now);
const hcKey=f=>String(f.leagueId)+':'+String(f.id);
const hcLineHit=fcLineHit,hcSample=fcSample,hcPlayerName=fcPlayerName;
function hcTeamEval(row,q,side){
 const [scope,market]=q.market.split(':'),pair=fcPair(row,scope,side);
 if(!pair)return {value:null,hit:null};
 const [h,a]=pair,r=fcResult(pair),v=market==='total'?h+a:market==='team1'?h:market==='team2'?a:pair.join(':');
 let hit=null;
 if(['total','team1','team2'].includes(market))hit=hcLineHit(v,q);
 else if(market==='result'&&['1','X','2'].includes(q.side))hit=r===q.side;
 else if(market==='dc'&&['1X','X2','12'].includes(q.side))hit=q.side.includes(r);
 else if(market==='score'&&/^\d{1,2}:\d{1,2}$/.test(q.side))hit=v===q.side;
 else if(market==='handicap'&&['1','2'].includes(q.side)&&Number.isFinite(q.line)&&Math.abs(q.line)%1===.5)hit=(q.side==='1'?h-a:a-h)+q.line>0;
 return {value:v,hit};
}
function hcTeamHit(row,q,side){return hcTeamEval(row,q,side).hit;}
function hcTeamValue(row,q,side){return hcTeamEval(row,q,side).value;}
function hcQuoteLabel(q,f){
 const [scope,market]=q.market.split(':');
 const suffix=scope==='reg'?' · 60 min':scope==='full'?' · z dogrywką i karnymi':scope==='player'?' · z dogrywką':' · '+scope.slice(1)+'. tercja';
 if(q.player){const stat=({goals:'gole',assists:'asysty',points:'punkty',shots:'strzały na bramkę',blocks:'bloki',hits:'hity',saves:'obrony',penaltyMinutes:'minuty kar'})[market]||market;return q.player+' · '+stat+' '+(q.side==='over'?'powyżej ':'poniżej ')+q.line+suffix;}
 const label=({total:'Suma goli',team1:f.home+' · gole',team2:f.away+' · gole',result:'Wynik',dc:'Podwójna szansa',handicap:'Handicap',score:'Dokładny wynik'})[market]||q.market;
 const selection=q.side==='over'?'powyżej '+q.line:q.side==='under'?'poniżej '+q.line:market==='handicap'?(q.side==='1'?f.home:f.away)+' ('+(q.line>0?'+':'')+q.line+')':({'1':f.home,'2':f.away,'X':'remis'})[q.side]||q.side;
 return label+' · '+selection+suffix;
}
function hcCollect(d,offer,n,minHit,now=Date.now(),filters=ctDefault){
 const f=d?.fixture;if(!hcUpcoming(f,now)||!nbcOfferFresh(offer,f,now)||!Number.isInteger(n)||n<1)return [];
 const items=new Map();
 for(const q of offer.quotes||[]){
  const group=hcCategory(q.market);
  if(!group||!Number.isFinite(q.price)||q.price<=1||q.price>10000)continue;
  let samples,player=null,team=null,teamId=null;
  if(q.market.startsWith('player:')){
   if(!q.player||!['over','under'].includes(q.side))continue;
   const wanted=q.teamSide==='1'?String(f.homeId):q.teamSide==='2'?String(f.awayId):null;
   const name=hcPlayerName(q.player);
   const matches=(d.players?.teams||[]).filter(t=>!wanted||String(t.id)===wanted).flatMap(t=>(t.players||[]).filter(p=>
    name&&hcPlayerName(p.name)===name&&(t.matchRosterAvailable?p.matchRoster:t.rosterAvailable&&p.inSquad)).map(p=>({p,t})));
   if(matches.length!==1)continue;
   const {p,t}=matches[0];
   const side=String(t.id)===String(f.homeId)?'home':'away',history=ctSafePlayerHistory(p.history,side==='home'?d.historyH:d.historyA,filters,side),k=q.market.slice(7),sample=hcSample(history,n,r=>({value:r.stats?.[k],hit:hcLineHit(r.stats?.[k],q)}),filters,true,String(t.id)===String(f.homeId)?'home':'away');
   if(!sample)continue;
   samples=[{...sample,label:p.name}];player=p;team=t.name;teamId=String(t.id);
  }else{
   if(q.player)continue;
   const h=hcSample(d.historyH,n,r=>({value:hcTeamValue(r,q,'home'),hit:hcTeamHit(r,q,'home')}),filters,false,'home'),a=hcSample(d.historyA,n,r=>({value:hcTeamValue(r,q,'away'),hit:hcTeamHit(r,q,'away')}),filters,false,'away');
   if(!h||!a)continue;
   samples=[{...h,label:f.home},{...a,label:f.away}];
  }
  if(samples.some(x=>x.hits/x.n+1e-10<minHit))continue;
  const weakest=samples.reduce((a,b)=>a.hits/a.n<=b.hits/b.n?a:b),hits=weakest.hits,p=(hits+1)/(weakest.n+2);
  const c={fixture:f,stat:group,label:hcQuoteLabel(q,f),market:q.market,selection:q.selection||q.side,marketName:q.marketName||hcMarketLabels[q.market],
   playerId:player?String(player.id):null,player:player?.name||null,team,teamId,marketKey:q.market,marketId:q.market,side:q.side,threshold:q.line??0,odds:q.price,n:weakest.n,hits,p,samples,
   fetchedAt:offer.fetchedAt,offerKickoff:offer.offerKickoff};
  const key=JSON.stringify([q.market,q.side,q.line??null,player?.id??null,q.teamSide??null]);
  items.set(key,items.has(key)?null:c);
 }
 return [...items.values()].filter(Boolean);
}
(function(){
 const root=$('hockeyCoupons');if(!root)return;
 const options=(values,current)=>values.map(v=>'<option value="'+esc(String(v))+'" '+(v===current?'selected':'')+'>'+v+'</option>').join('');
 root.innerHTML='<div class="card nbc-head"><h2>Kupony hokejowe</h2><p class="muted">Ligi z całego świata · potwierdzone wyniki ligowe · kursy Superbet PL. Rynki po 60 minutach, z dogrywką lub na tercje liczone osobno. Ostatnie odczyty pozostają widoczne po wygaśnięciu kursu.</p><div class="grid">'+
  '<div><label for="hcDate">Data meczów (Polska)</label><input id="hcDate" type="date"></div>'+
  '<div><label for="hcRange">Zakres meczów</label><select id="hcRange"><option value="1">Wybrany dzień</option><option value="3" selected>3 dni od daty</option><option value="7">7 dni od daty</option></select></div>'+
  '<div><label for="hcLeague">Liga</label><select id="hcLeague"><option value="all">Wszystkie dostępne ligi</option>'+Object.entries(hcLeagues()).map(([v,n])=>'<option value="'+esc(v)+'">'+esc(n)+'</option>').join('')+'</select></div>'+
  '<div><label for="hcN">Ostatnie mecze / występy</label><select id="hcN">'+options([5,10,15,20,25,30],10)+'</select></div>'+
  '<div><label for="hcMin">Minimum trafień historycznych (%)</label><select id="hcMin">'+[10,20,30,40,50,60,70,80,90,100].map(v=>'<option value="'+v+'" '+(v===60?'selected':'')+'>'+v+'%</option>').join('')+'</select></div>'+
  ctOddsControl('hc')+
  '<div><label for="hcStat">Rodzaj statystyki</label><select id="hcStat">'+Object.entries(hcCategories).map(([v,l])=>'<option value="'+esc(v)+'">'+esc(l)+'</option>').join('')+'</select></div></div>'+
  ctControls('hc','hockey')+'<div class="actions"><button id="hcStart" class="primary" type="button">Pobierz mecze i generuj</button><button id="hcLeaguePreview" type="button">Sprawdź dostępne ligi</button><button id="hcRefresh" type="button" disabled>Odśwież same kursy</button><button id="hcStop" type="button" disabled>Przerwij</button></div><progress id="hcProgress" max="1" value="0"></progress><p id="hcBackground" class="muted" role="status">Skan w tle: możesz przełączyć aplikację po rozpoczęciu.</p><p id="hcStatus" role="status" aria-live="polite" class="muted">Wybierz datę i zakres. Wyszukamy wszystkie ligi z aktywnej oferty Superbet.</p></div>'+
  ctValueMarkup('hc','hokeja')+'<div id="hcDataStatus" class="card fi-data-status"><div class="fi-data-head"><strong>Status danych</strong><span>Przed pobraniem</span></div><small>Uruchom analizę, aby sprawdzić aktualność i dostępność historii.</small></div><div id="hcCards"></div><div id="hcNavigator" class="card" hidden><h2>Typy spełniające filtr</h2><div class="grid"><div><label for="hcMatch">Mecz</label><select id="hcMatch"><option value="all">Wszystkie mecze</option></select></div><div><label for="hcSearch">Szukaj typu / zawodnika</label><input id="hcSearch" type="search" placeholder="np. gole, tercja, zawodnik"></div></div><p id="hcTotals" class="muted"></p><div id="hcCandidates"></div></div>';
 const valueView=ctValuePanel('hc');
 ctRestoreOdds('hc');
 const today=archiveToday();$('hcDate').min=today;$('hcDate').max=archiveDateShift(today,7);$('hcDate').value=today;
 let bg=null;
 const scanCall=(path,params)=>bg?bg.get(path,params):callApi(path,params);
 let seq=0,running=false,autoBusy=false,autoRetryAt=0,config=null,games=[],details=new Map(),fingerprint='',lastLegs=[],matchFingerprint='',navigatorFingerprint='',nextExpiry=Infinity,searchTimer=null,opened=new Set(),scheduleWarning='',allLines=[],allShown=0;
 const lastAttempt=new Map(),cacheKey='fi-hockey-scan-v1',viewKey=cacheKey+'-view';
 let previewSeq=0;
 const rangeOf=c=>[1,3,7].includes(Number(c?.days))?Number(c.days):1;
 const inRange=(f,c)=>f.date>=c.date&&f.date<=archiveDateShift(c.date,rangeOf(c)-1);
 const validLeague=k=>Object.hasOwn(hcLeagues(),k)||/^hockey[.]sb[.][1-9]\d{0,8}[.][1-9]\d{0,8}$/.test(String(k));
 function fillLeagues(active=[],choice=$('hcLeague').value){
  const found=new Map();
  for(const x of active){if(!validLeague(x.id)||typeof x.label!=='string')continue;hcLeagueLabels[x.id]=x.label;found.set(x.id,x);}
  const options=[new Option('Wszystkie dostępne ligi','all')];
  for(const x of found.values())options.push(new Option(x.label+' · '+x.count+' meczów'+(x.analysisAvailable===false?' (bez historii)':''),x.id));
  for(const [k,v] of Object.entries(hcLeagues()))if(!found.has(k))options.push(new Option(v,k));
  $('hcLeague').replaceChildren(...options);if(validLeague(choice)||choice==='all')$('hcLeague').value=choice;
 }
 const item=f=>details.get(hcKey(f));
 const money=v=>Number.isFinite(v)?v.toFixed(2).replace('.',','):'—';
 const eligible=(f,now=Date.now())=>hcUpcoming(f,now)&&(!Number.isFinite(item(f)?.offer?.offerKickoff)||item(f).offer.offerKickoff*1000>now);
 const knownRows=(f,now)=>((item(f)?.rows)||[]).filter(c=>nbcKnown(c,now)&&hcUpcoming(c.fixture,now));
 const rowKey=c=>JSON.stringify([c.market,c.side,c.threshold,c.playerId,c.teamId]);
 function leg(c){
  const pct=Math.round(c.hits/c.n*100),current=nbcFresh(c);
  return '<div class="nbc-leg" data-hc-leg="'+esc(nbcRankKey(c))+'"><div class="nbc-leg-title"><strong>'+esc(c.label)+'</strong><span class="nbc-price">'+money(c.odds)+'</span></div>'+(!current?'<small class="nbc-notice">Ostatni odczyt · kurs nieaktualny</small>':'')+
   '<small>'+esc(c.fixture.home)+' – '+esc(c.fixture.away)+' · '+esc(c.fixture.date||'')+' '+esc(c.fixture.time)+' · '+esc(c.fixture.league||'')+'</small>'+(c.fixture.historySource?'<small>Źródło: '+esc(c.fixture.historySource)+' · '+esc(c.fixture.historyScope||'historia ligowa')+'</small>':'')+
   '<div class="nbc-hit"><span><i style="width:'+pct+'%"></i></span><span>'+pct+'% '+(c.samples.length>1?'minimum z obu prób':'trafień')+'</span></div>'+
   '<small>'+c.samples.map(x=>esc(x.label)+': '+x.hits+'/'+x.n).join(' · ')+'</small><small>Superbet: '+esc(c.marketName)+' · '+esc(c.selection)+'</small>'+ctHistory(c.samples)+'</div>';
 }
 function render(){
  if(!config)return;
  const now=Date.now(),stat=$('hcStat').value,query=sbName($('hcSearch').value);
  const oldNavRows=[...$('hcCandidates').querySelectorAll('[data-hc-leg]')],navAnchor=oldNavRows.find(el=>el.getBoundingClientRect().bottom>80&&el.getBoundingClientRect().top<innerHeight),navKey=navAnchor?.dataset.hcLeg,navTop=navAnchor?.getBoundingClientRect().top;
  const openedHistory=new Set(oldNavRows.filter(el=>el.querySelector('details.ct-history')?.open).map(el=>el.dataset.hcLeg));
  for(const node of $('hcCandidates').querySelectorAll('details[data-hc-match]')){if(node.open)opened.add(node.dataset.hcMatch);else opened.delete(node.dataset.hcMatch);}
  const upcoming=games.filter(f=>eligible(f,now));
  nextExpiry=Math.min(Infinity,...upcoming.flatMap(f=>[f.kickoff*1000,(item(f)?.offer?.offerKickoff||0)*1000,Date.parse(item(f)?.offer?.fetchedAt)+180001]).filter(t=>t>now));
  const keys=upcoming.map(hcKey).join('|'),choice=$('hcMatch').value;
  if(keys!==matchFingerprint){
   matchFingerprint=keys;$('hcMatch').replaceChildren(new Option('Wszystkie mecze','all'),...upcoming.map(f=>new Option(f.date+' '+f.time+' · '+f.home+' – '+f.away,hcKey(f))));
   if(upcoming.some(f=>hcKey(f)===choice))$('hcMatch').value=choice;
  }
  const picked=$('hcMatch').value;
  const filter=c=>(stat==='all'||c.stat===stat)&&ctPassOdds(c,config.minOdds);
  const pool=upcoming.flatMap(f=>knownRows(f,now).filter(filter));
  const fresh=nbcAllEligible(pool,config.hit,now),saved=nbcAllEligible(pool,config.hit,now,true);
  ctDataStatus('hc',upcoming,item,config.n,running,now);
  valueView.update(fresh,config,running);
  const sig=JSON.stringify([config.date,rangeOf(config),config.n,config.hit,config.minOdds,stat,running,upcoming.map(f=>[hcKey(f),f.historySource,item(f)?.error,item(f)?.status]),pool.map(c=>[hcKey(c.fixture),rowKey(c),c.label,c.odds,c.fetchedAt,c.hits,c.n,nbcFresh(c,now)])]);
  if(sig!==fingerprint){
   const oldRows=[...$('hcCards').querySelectorAll('[data-rank-key]')],anchor=oldRows.find(el=>el.getBoundingClientRect().bottom>80&&el.getBoundingClientRect().top<innerHeight),anchorKey=anchor?.dataset.rankKey,anchorTop=anchor?.getBoundingClientRect().top;
   const focus=nbcRankFocus('hc'),filtered=nbcRankMatches(saved,fiRankQueries.hc);
   const count=Math.max(40,allShown,anchorKey?filtered.findIndex(c=>nbcRankKey(c)===anchorKey)+1:0);
   fingerprint=sig;lastLegs=[];allLines=saved;allShown=0;ctHistoryReset('hcCards');
   const targets=[{v:2,title:'Kurs około 2,00'},{v:3,title:'Kurs około 3,00'}];
   const withData=upcoming.filter(f=>item(f)?.analysis).length;
   $('hcCards').innerHTML='<div class="card">'+ctHitPanel(pool,config.hit,running,true)+'<p class="muted">'+fresh.length+' aktualnych · '+(saved.length-fresh.length)+' ostatnich odczytów. '+upcoming.length+' meczów w terminarzu, '+withData+' z pobraną historią'+'. Oferta odświeża się podczas przeglądania.</p>'+nbcAllLinesJump(saved,'hc')+'<h2 id="hcSets">Zestawy dnia</h2><p class="muted">'+esc(config.date+(rangeOf(config)>1?' – '+archiveDateShift(config.date,rangeOf(config)-1):''))+' · L'+config.n+' · min. '+Math.round(config.hit*100)+'% · kurs od '+ctOddsLabel(config.minOdds)+' · '+esc(hcCategories[stat])+'. Łączny kurs to iloczyn cen, nie potwierdzenie przyjęcia kuponu.</p><div class="nbc-grid">'+targets.map(t=>{
    const b=nbcBuildFiltered(fresh,t.v,now,config.hit);if(b)lastLegs.push(...b.legs);
    return '<div class="nbc-card"><h3>'+esc(t.title)+'</h3>'+(b?'<div class="nbc-odds">'+money(b.odds)+'</div>'+ctTicketFloor(b)+'<p class="nbc-time">'+(b.legs.length===1?'Singiel · 1 mecz':b.legs.length+' różnych meczów')+'</p>'+
     (b.nearTarget===false?'<p class="nbc-notice">Najbliższy znaleziony kurs poza zakresem '+money(t.v*.90)+'–'+money(t.v*1.12)+'.</p>':'')+b.legs.map(leg).join(''):'<p class="muted">Brak aktualnych typów do zestawu z wybranymi filtrami.</p>')+'</div>';
   }).join('')+'</div>'+nbcAllLinesSummary(saved,config.hit,'hc',true,config.minOdds)+'<p class="muted">Dla rynku meczowego wymagamy wybranego pokrycia danych i odsetka trafień w ostatnich '+config.n+' meczach każdej drużyny. Dla zawodnika: ostatnie '+config.n+' potwierdzonych występów. Kadra nie gwarantuje udziału. Dane zawodników są analizowane wyłącznie w NHL, gdy dostępne są potwierdzone występy i odpowiedni rynek. Bez odpowiednich danych dany typ nie pojawi się na liście. Zachowujemy poprzednie odczyty do rozpoczęcia meczu. Do zestawów trafiają wyłącznie potwierdzone, aktualne kursy. Trafienia historyczne nie gwarantują wyniku, a kurs łączny jest iloczynem cen.</p></div>';
   while(allShown<Math.min(count,filtered.length))showMoreLines();
   if(!filtered.length)showMoreLines();
   nbcRankRestoreFocus('hc',focus);
   if(anchorKey){const replacement=[...$('hcCards').querySelectorAll('[data-rank-key]')].find(el=>el.dataset.rankKey===anchorKey);if(replacement)window.scrollBy(0,replacement.getBoundingClientRect().top-anchorTop);}
  }
  if(!running)ctRecord('hockey',lastLegs,config);
  $('hcNavigator').hidden=false;
  const count=upcoming.filter(f=>item(f)?.analysis).length;
  $('hcTotals').textContent=upcoming.length+' meczów przed rozpoczęciem · '+count+' z historią · '+fresh.length+' aktualnych typów · '+(saved.length-fresh.length)+' ostatnich odczytów.'+(scheduleWarning?' '+scheduleWarning:'');
  const navSig=JSON.stringify([sig,picked,query,upcoming.map(f=>[hcKey(f),item(f)?.error,item(f)?.status,nbcOfferFresh(item(f)?.offer,f,now)])]);
  if(navSig===navigatorFingerprint)return;
  navigatorFingerprint=navSig;
  ctHistoryReset('hcList');
  $('hcCandidates').innerHTML=upcoming.filter(f=>picked==='all'||picked===hcKey(f)).map((f,i)=>{
   const it=item(f)||{},k=hcKey(f);
   const rows=knownRows(f,now).filter(c=>filter(c)&&ctPass(c,config.hit)&&(!query||sbName(c.label+' '+c.marketName+' '+c.selection).includes(query))).sort((a,b)=>b.hits/b.n-a.hits/a.n||b.odds-a.odds);
   if(query&&!rows.length)return '';
   const active=nbcOfferFresh(it.offer,f,now);
   const reason=it.error||(f.analysisAvailable===false?'Brak potwierdzonej darmowej historii tej ligi — mecz w ofercie, bez analizy.':active&&it.analysis&&!rows.length?'Brak typów spełniających jednocześnie minimum trafień i kursu.':!active&&it.rows?.length?'Kursy wymagają ponownego potwierdzenia.':it.status||'Oczekiwanie na dane.');
   return '<details class="nbc-match" data-hc-match="'+esc(k)+'" '+(opened.has(k)||picked===k||i===0&&!opened.size?'open':'')+'><summary><span class="nbc-match-title">'+esc(f.home)+' – '+esc(f.away)+'</span><span class="nbc-match-meta">'+esc(f.date)+' '+esc(f.time)+' czasu PL · '+esc(f.league||'')+' · Przed meczem'+(f.historySource?' · '+esc(f.historySource)+' (historia ligowa)':'')+'</span><span class="nbc-chip '+(rows.length?'good':'')+'">'+rows.length+' typów zgodnych z filtrem</span></summary><div class="nbc-match-content">'+
    (rows.length?(!active?'<p class="nbc-notice">Kursy nieaktualne — zachowano historię.</p>':'')+rows.map(leg).join(''):'<p class="muted">'+esc(reason)+'</p>')+'</div></details>';
  }).join('')||'<p class="muted">Brak meczów przed rozpoczęciem lub wyników dla filtra.</p>';
  const updated=[...$('hcCandidates').querySelectorAll('[data-hc-leg]')];
  for(const el of updated)if(openedHistory.has(el.dataset.hcLeg)){const d=el.querySelector('details.ct-history');if(d){d.open=true;const box=d.querySelector('.ct-history-content'),samples=ctHistoryMaps.get(d.dataset.ctGroup)?.[Number(d.dataset.ctId)];if(box&&samples)box.innerHTML=ctHistoryContent(samples);}}
  if(navKey){const replacement=updated.find(el=>el.dataset.hcLeg===navKey);if(replacement)window.scrollBy(0,replacement.getBoundingClientRect().top-navTop);}
 }
 function recompute(f){
  const it=item(f);if(!it?.analysis)return;
  const now=Date.now(),offer=it.offer,at=Date.parse(offer?.fetchedAt);
  // History may finish after the quote TTL. Analyse the genuine recorded
  // quote at its observation time, never label it current at the actual time.
  const asOf=Number.isFinite(at)&&at<=now+60000&&hcUpcoming(f,now)?Math.min(now,at+180000):now;
  const rows=hcCollect(it.analysis,offer,config.n,0,asOf,config.filters);
  // Retain unavailable lines for reference; they cannot enter current sets.
  const merged=new Map((it.rows||[]).filter(c=>nbcKnown(c,now)&&hcUpcoming(c.fixture,now)).map(c=>[rowKey(c),{...c,unconfirmed:true}]));
  if(nbcOfferFresh(offer,f,asOf))for(const c of rows)merged.set(rowKey(c),c);
  it.rows=[...merged.values()];
 }
 function markUnconfirmed(it){it.rows=(it.rows||[]).map(r=>({...r,unconfirmed:true}));}
 function setBusy(b){running=b;for(const id of ['hcDate','hcRange','hcLeague','hcN','hcMin','hcMinOdds','hcVenue','hcMinutes','hcCoverage','hcStart','hcLeaguePreview'])$(id).disabled=b;$('hcStop').disabled=!b;$('hcRefresh').disabled=b||!games.length;}
 // Session storage is enough for ordinary reloads. Very large scans use
 // IndexedDB; a compact immediate fallback keeps at least the ranking visible.
 function dbOpen(){return new Promise((resolve,reject)=>{
  if(typeof indexedDB==='undefined')return reject(Error('Storage unavailable'));
  const r=indexedDB.open('fi-hockey-scans',1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('scans'))r.result.createObjectStore('scans');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });}
 async function dbWrite(key,value){try{const db=await dbOpen();await new Promise((resolve,reject)=>{const tx=db.transaction('scans','readwrite');if(value===null)tx.objectStore('scans').delete(key);else tx.objectStore('scans').put(value,key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});db.close();}catch{}}
 async function dbRead(key){try{const db=await dbOpen();const result=await new Promise((resolve,reject)=>{const r=db.transaction('scans').objectStore('scans').get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});db.close();return result;}catch{return null;}}
 let storageId='';try{storageId=sessionStorage.getItem(cacheKey+'-id')||'';if(!storageId){storageId=String(Date.now())+'-'+Math.random().toString(36).slice(2);sessionStorage.setItem(cacheKey+'-id',storageId);}}catch{}
 function clearScanCache(){try{sessionStorage.setItem(cacheKey,JSON.stringify({cleared:true}));sessionStorage.removeItem(viewKey);}catch{}if(storageId)writeQueue=writeQueue.then(()=>dbWrite(storageId,null));}
 function saveView(){if(!config)return;try{sessionStorage.setItem(viewKey,JSON.stringify({date:config.date,days:rangeOf(config),league:config.league,n:config.n,hit:config.hit,minOdds:config.minOdds,stat:$('hcStat').value,match:$('hcMatch').value,search:$('hcSearch').value,rankQuery:fiRankQueries.hc,shown:allShown}));}catch{}}
 let snapshotVersion=0,writeQueue=Promise.resolve(),lastSavedAt=0;
 function saveScan(){
  if(!config||!games.length)return;
  saveView();lastSavedAt=Date.now();
  const version=++snapshotVersion,entries=games.filter(f=>hcUpcoming(f)).map(f=>{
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
  const c=snapshot.config,entries=snapshot.entries.filter(([f])=>hcUpcoming(f)&&inRange(f,c)&&validLeague(f.leagueId));
  if(!entries.length)return false;
  config={...c,days:rangeOf(c)};games=entries.map(([f])=>f);details=new Map(entries.map(([f,it])=>[hcKey(f),it]));scheduleWarning=snapshot.scheduleWarning||'';snapshotVersion=Math.max(snapshotVersion,Number(snapshot.version)||0);
  const sameView=view?.date===c.date&&rangeOf(view)===rangeOf(c)&&view?.league===c.league&&view?.n===c.n;
  if(sameView&&Number.isFinite(view.hit)&&view.hit>=.1&&view.hit<=1)config.hit=view.hit;
  config.minOdds=ctRestoreOdds('hc',sameView&&Object.hasOwn(view,'minOdds')?view.minOdds:c.minOdds);
  $('hcDate').value=c.date;$('hcRange').value=String(rangeOf(c));for(const f of games)if(!Object.hasOwn(hcLeagueLabels,f.leagueId))hcLeagueLabels[f.leagueId]=f.league;fillLeagues([],c.league);$('hcN').value=String(c.n);$('hcMin').value=String(Math.round(config.hit*100));$('hcStat').value=sameView&&Object.hasOwn(hcCategories,view.stat)?view.stat:'all';$('hcVenue').value=c.filters.venue;$('hcMinutes').value=String(c.filters.minutes);$('hcCoverage').value=String(c.filters.coverage);
  $('hcSearch').value=sameView?String(view.search||''):'';fiRankQueries.hc=sameView?String(view.rankQuery||''):'';allShown=sameView?Math.min(5000,Math.max(0,Number(view.shown)||0)):0;
  fingerprint='';matchFingerprint='';navigatorFingerprint='';for(const f of games){const it=item(f);if(it.analysis&&it.offer)recompute(f);}
  setBusy(false);done();render();if(sameView&&games.some(f=>hcKey(f)===view.match)){$('hcMatch').value=view.match;render();}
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
  if(running)return;ctClearDataStatus('hc');valueView.clear();seq++;previewSeq++;fiRankQueries.hc='';config=null;games=[];details.clear();lastAttempt.clear();opened.clear();fingerprint='';matchFingerprint='';navigatorFingerprint='';scheduleWarning='';allShown=0;nextExpiry=Infinity;clearScanCache();
  $('hcCards').innerHTML='';$('hcCandidates').innerHTML='';$('hcMatch').replaceChildren(new Option('Wszystkie mecze','all'));$('hcNavigator').hidden=true;$('hcRefresh').disabled=true;$('hcStatus').textContent='Zmieniono ustawienia. Pobierz mecze ponownie.';
 }
 for(const id of ['hcDate','hcRange','hcLeague','hcN','hcVenue','hcMinutes','hcCoverage'])$(id).onchange=reset;
 $('hcMin').onchange=()=>{if(!config||running)return;config.hit=Number($('hcMin').value)/100;render();saveView();};
 function oddsChanged(){
  if(running)return;
  const minOdds=ctReadOdds('hc');
  if(config){config.minOdds=minOdds;render();saveView();}
 }
 $('hcMinOdds').oninput=oddsChanged;
 $('hcMinOdds').onchange=oddsChanged;
 function showMoreLines(){allShown=nbcRankPageForQuery(allLines,allShown,config.hit,Date.now(),'hc',true);}
 $('hcCards').addEventListener('input',e=>{if(e.target.id!=='hcRankSearch'||!config)return;fiRankQueries.hc=e.target.value;allShown=0;showMoreLines();saveView();});
 $('hcCards').addEventListener('click',e=>{if(e.target.closest('[data-rank-jump]')){nbcJumpToRank('hc');return;}if(e.target.closest('#hcAllMore')&&config){showMoreLines();saveView();return;}const b=e.target.closest('button[data-ct-hit]');if(!b||running||!config)return;$('hcMin').value=b.dataset.ctHit;$('hcMin').onchange();});
 $('hcStat').onchange=()=>{render();saveView();};$('hcMatch').onchange=()=>{render();saveView();};$('hcSearch').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{render();saveView();},160);};
 $('hcStop').onclick=()=>{seq++;if(bg){bg.cancel();bg=null;}setBusy(false);$('hcStatus').textContent='Przerwano. Zachowano już pobrane wyniki.';render();saveScan();};
 async function refresh(f,my){
  const it=item(f);if(!it||!hcUpcoming(f)||my!==seq)return false;
  lastAttempt.set(hcKey(f),Date.now());
  try{
   const offer=await scanCall('hockey/coupon-quotes',{date:f.date,id:f.id,league:f.leagueId});
   if(my!==seq)return false;
   if(!offer||typeof offer.matched!=='boolean'||offer.matched&&!Array.isArray(offer.quotes))throw Error('Niekompletna odpowiedź.');
   it.offer=offer;it.error='';it.status=offer.matched?(offer.quotes||[]).length+' zweryfikowanych kursów · '+(it.analysis?'Historia gotowa.':'Oczekiwanie na historię ligową.'):(offer.reason||'Brak aktywnej oferty.');
   if(it.analysis)recompute(f);else markUnconfirmed(it);
   return bg?!!offer.matched&&!!offer.quotes?.length:nbcOfferFresh(offer,f);
  }catch(e){if(my===seq){if(it.offer)it.offer={...it.offer,matched:false};markUnconfirmed(it);it.error='Superbet: '+e.message;autoRetryAt=Date.now()+90000;}return false;}
 }
 async function fetchHistory(f,my){
  const it=item(f);if(!it||it.analysis||my!==seq||!hcUpcoming(f)||!it.offer?.matched||!it.offer.quotes?.length)return;
  try{
   const d=await scanCall('hockey/coupon-history',{date:f.date,league:f.leagueId,id:f.id,n:ctDepth(config.n,config.filters)});
   if(my!==seq)return;
   if(!ctFixtureSame(d.fixture,f)||!Array.isArray(d.historyH)||!Array.isArray(d.historyA))throw Error('Niespójna historia meczu.');
   d.fiHistoryFetchedAt=d.fiHistoryFetchedAt||new Date().toISOString();it.analysis=d;it.error='';it.status=f.historySource?'Historia ligowa: '+d.historyH.length+'/'+d.historyA.length+' meczów.':'Historia gotowa.';recompute(f);
  }catch(e){if(my===seq)it.error=(f.historySource||'Historia ligowa')+': '+e.message;}
 }
 function done(){
  const now=Date.now(),eligibleGames=games.filter(f=>eligible(f,now)),verified=eligibleGames.filter(f=>nbcOfferFresh(item(f)?.offer,f,now)).length,saved=eligibleGames.flatMap(f=>knownRows(f,now)),count=saved.filter(c=>!nbcFresh(c,now)).length;
  $('hcStatus').textContent='Gotowe: '+eligibleGames.length+' meczów przed rozpoczęciem · '+verified+' z aktualną ofertą. '+(count?count+' zachowanych nieaktualnych linii. ':'')+scheduleWarning;
 }
 async function refreshGames(my,fs,quiet=false,history=false){
  if(!quiet){$('hcProgress').max=Math.max(1,fs.length);$('hcProgress').value=0;}
  for(let i=0;i<fs.length&&my===seq;i++){
   const f=fs[i];if(!quiet)$('hcStatus').textContent='Superbet '+(i+1)+'/'+fs.length+' · '+f.home+' – '+f.away;
   if(f.analysisAvailable===false){if(!quiet)$('hcProgress').value=i+1;render();continue;}
   const available=await refresh(f,my);if(my!==seq)return;
   if(history&&available&&!item(f)?.analysis){if(!quiet)$('hcStatus').textContent='Historia '+(f.historySource||'ligowa')+' '+(i+1)+'/'+fs.length+' · '+f.home+' – '+f.away;await fetchHistory(f,my);}
   if(my!==seq)return;if(!quiet)$('hcProgress').value=i+1;render();if(!quiet&&Date.now()-lastSavedAt>=5000)saveScan();
  }
 }
 $('hcRefresh').onclick=async()=>{if(running||!config)return;const my=++seq;setBusy(true);try{await refreshGames(my,games.filter(f=>eligible(f)),false,true);if(my===seq)done();}finally{if(my===seq){setBusy(false);render();saveScan();}}};
 $('hcLeaguePreview').onclick=async()=>{
  if(running)return;
  const my=++previewSeq,day=$('hcDate').value,days=rangeOf({days:$('hcRange').value});
  $('hcLeaguePreview').disabled=true;$('hcStatus').textContent='Sprawdzanie lig i terminów Superbet…';
  try{
   const schedule=await callApi('hockey/coupon-fixtures',{date:day,league:'all',days});
   if(my!==previewSeq||running)return;
   if(!Array.isArray(schedule.leagueOptions))throw Error('Brak listy lig.');
   fillLeagues(schedule.leagueOptions);$('hcStatus').textContent=schedule.leagueOptions.length+' aktywnych lig · '+schedule.matches.length+' meczów. Wybierz ligę lub wszystkie i uruchom analizę.';
  }catch(e){if(my===previewSeq&&!running)$('hcStatus').textContent=e.message;}
  finally{if(!running)$('hcLeaguePreview').disabled=false;}
 };
 $('hcStart').onclick=async()=>{
  if(running)return;
  const minOdds=ctReadOdds('hc');if(minOdds===null)return;
  const requested={date:$('hcDate').value,days:rangeOf({days:$('hcRange').value}),league:$('hcLeague').value,n:Number($('hcN').value),hit:Number($('hcMin').value)/100,minOdds,filters:ctRead('hc')};
  // Re-running the same scan must not wipe the previous results while the
  // schedule or odds server is temporarily unreachable.
  const same=config&&config.date===requested.date&&rangeOf(config)===requested.days&&config.league===requested.league&&config.n===requested.n&&JSON.stringify(config.filters)===JSON.stringify(requested.filters);
  if(!same)reset();
  const my=++seq;config=requested;setBusy(true);render();$('hcStatus').textContent='Pobieranie terminarza Superbet…';$('hcProgress').value=0;
  try{
   const job=await fiBgOpen('hc',{sport:'hockey',date:config.date,days:rangeOf(config),league:config.league,n:ctDepth(config.n,config.filters)});if(my!==seq){job?.cancel();return;}bg=job;
   const schedule=await scanCall('hockey/coupon-fixtures',{date:config.date,league:config.league,days:rangeOf(config)});if(my!==seq)return;
   if(!Array.isArray(schedule.matches))throw Error('Niekompletny terminarz.');
   scheduleWarning=schedule.unavailable?.length?'Niepełne dane z '+schedule.unavailable.length+' lig.':'';
   if(Array.isArray(schedule.leagueOptions))fillLeagues(schedule.leagueOptions,config.league);
   const upcoming=schedule.matches.filter(f=>hcUpcoming(f)&&inRange(f,config));
   // Keep previously observed fixtures on a partial or empty offer scan.
   // Their quotes must be confirmed again; never include a started match.
   const byKey=new Map(games.filter(f=>eligible(f)).map(f=>[hcKey(f),f]));
   for(const f of upcoming)byKey.set(hcKey(f),f);
   games=[...byKey.values()].sort((a,b)=>a.kickoff-b.kickoff);
   for(const f of games)if(!item(f))details.set(hcKey(f),{status:f.analysisAvailable===false?'Brak potwierdzonej historii.':'Oczekuje na kursy Superbet…',rows:[]});
   render();if(!games.length){done();return;}
   await refreshGames(my,games,false,true);if(my!==seq)return;
   if(bg){bg.finish();bg=null;}
   const stale=games.filter(f=>eligible(f)&&item(f)?.analysis&&item(f)?.offer?.matched&&Date.now()-Date.parse(item(f).offer.fetchedAt)>120000);
   if(stale.length)await refreshGames(my,stale);
   if(my===seq)done();
  }catch(e){if(my===seq)$('hcStatus').textContent=e.message+(games.length?' Zachowano poprzednią analizę.':'');}
  finally{if(my===seq){if(bg){bg.finish();bg=null;}setBusy(false);render();saveScan();}}
 };
 async function autoRefresh(){
  if(!config||running||autoBusy||document.hidden||document.body.dataset.view!=='hockeyCoupons')return;
  const now=Date.now();if(now<autoRetryAt)return;
  const due=games.filter(f=>eligible(f,now)&&!!(item(f)?.analysis||item(f)?.rows?.length)&&now-(lastAttempt.get(hcKey(f))||0)>=90000&&(!nbcOfferFresh(item(f)?.offer,f,now)||now-Date.parse(item(f).offer.fetchedAt)>=120000));
  if(!due.length)return;
  const my=seq;autoBusy=true;
  try{await refreshGames(my,due,true,true);if(my===seq){done();render();saveScan();}}finally{autoBusy=false;}
 }
 setInterval(()=>{if(config&&!document.hidden&&document.body.dataset.view==='hockeyCoupons'){if(Date.now()>=nextExpiry){render();if(!running&&!autoBusy)done();}autoRefresh();}},1000);
 document.addEventListener('visibilitychange',()=>{if(config){if(document.hidden){saveView();saveScan();}else{render();autoRefresh();}}});
 if(typeof window!=='undefined'&&window.addEventListener)window.addEventListener('pagehide',saveScan);
 restoreScan();
 fiBgRestore('hc',()=>safelyResume());
 function safelyResume(){if(!running)$('hcStart').onclick();}
})();
