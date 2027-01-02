/* Tennis singles: confirmed match/set scores only, with the shared coupon and value tools. */
const tcLeagueLabels=__TENNIS_LEAGUES_JSON__;
const tcLeagues=()=>tcLeagueLabels;
const tcCategories={all:'Wszystkie statystyki',winner:'Zwycięzca meczu',sets:'Sety i wygranie seta',games:'Liczba gemów',playerGames:'Gemy zawodnika',period:'1. i 2. set',handicap:'Handicapy gemowe / setowe',score:'Dokładny wynik',tiebreak:'Tie-breaki',aces:'Asy serwisowe',df:'Podwójne błędy'};
function tcCategory(k){
 const [scope,market]=String(k).split(':');
 if(!['match','s1','s2'].includes(scope))return null;
 if(/^aces/.test(market))return 'aces';if(/^df/.test(market))return 'df';
 if(/hcp$/.test(market))return 'handicap';
 if(/^tiebreak/.test(market))return 'tiebreak';
 if(scope!=='match')return 'period';
 return ({winner:'winner',sets:'sets',setwin1:'sets',setwin2:'sets',games:'games',games1:'playerGames',games2:'playerGames',score:'score'})[market]||null;
}
const tcUpcoming=(f,now=Date.now())=>nbcUpcoming(f,now);
const tcKey=f=>String(f.leagueId)+':'+String(f.id);
function tcEvaluate(row,q,side='home'){
 const [scope,k]=String(q.market).split(':');
 if(scope!=='match'&&/^(aces|df)/.test(k))return {value:null,hit:null};
 if(!['match','s1','s2'].includes(scope)||!Array.isArray(row?.sets)||!row.sets.length)return {value:null,hit:null};
 const sets=(scope==='match'?row.sets:row.sets.slice(Number(scope.slice(1))-1,Number(scope.slice(1)))).map(s=>side==='home'?s:[s[1],s[0]]);
 if(!sets.length||sets.some(s=>!Array.isArray(s)||s.length!==2||!s.every(Number.isInteger)||s[0]===s[1]))return {value:null,hit:null};
 const games=[0,0],won=[0,0];let tiebreak=0;
 for(const [a,b] of sets){games[0]+=a;games[1]+=b;won[a>b?0:1]++;if(Math.max(a,b)===7&&Math.min(a,b)===6)tiebreak++;}
 const own=row.stats?.own||{},opp=row.stats?.opp||{};
 const [st1,st2]=side==='home'?[own,opp]:[opp,own];
 const vals=k.startsWith('aces')?[st1.aces,st2.aces]:k.startsWith('df')?[st1.df,st2.df]:k.startsWith('sets')?won:games;
 const num=x=>Number.isFinite(x)?x:null,idx=q.side==='1'?0:q.side==='2'?1:-1;
 let value=null,hit=null;
 if(k==='winner'){value=won[0]>won[1]?'1':'2';if(idx>=0)hit=value===q.side;}
 else if(k==='score'){value=won.join(':');hit=value===q.side;}
 else if(k==='setwin1'||k==='setwin2'){value=won[k.endsWith('1')?0:1];if(['yes','no'].includes(q.side))hit=q.side==='yes'?value>0:value===0;}
 else if(k==='tiebreak'){value=tiebreak;if(['yes','no'].includes(q.side))hit=q.side==='yes'?value>0:value===0;}
 else if(k.endsWith('hcp')&&idx>=0&&vals.every(Number.isFinite)&&Number.isFinite(q.line)){value=vals[idx]-vals[1-idx];hit=value+q.line>0;}
 else {
  if(k==='tiebreaks')value=tiebreak;
  else if(/^(games|aces|df)[12]$/.test(k))value=num(vals[Number(k.slice(-1))-1]);
  else if(['games','sets','aces','df'].includes(k)&&vals.every(Number.isFinite))value=vals[0]+vals[1];
  if(value!==null)hit=fcLineHit(value,q);
 }
 return {value,hit};
}
function tcQuoteLabel(q,f){
 const [scope,k]=q.market.split(':');
 const suffix=scope==='match'?'':' · '+scope.slice(1)+'. set';
 const label=({winner:'Zwycięzca',sets:'Suma setów',games:'Suma gemów',games1:f.home+' · gemy',games2:f.away+' · gemy',setwin1:f.home+' · wygra seta',setwin2:f.away+' · wygra seta',score:'Dokładny wynik',gameshcp:'Handicap gemów',setshcp:'Handicap setów',tiebreak:'Tie-break',tiebreaks:'Suma tie-breaków',aces:'Suma asów',aces1:f.home+' · asy',aces2:f.away+' · asy',aceshcp:'Handicap asów',df:'Suma podwójnych błędów',df1:f.home+' · podwójne błędy',df2:f.away+' · podwójne błędy',dfhcp:'Handicap podwójnych błędów'})[k]||q.marketName;
 const selection=q.side==='over'?'powyżej '+q.line:q.side==='under'?'poniżej '+q.line:q.side==='yes'?'tak':q.side==='no'?'nie':q.side==='1'||q.side==='2'?(q.side==='1'?f.home:f.away)+(k.endsWith('hcp')?' ('+(q.line>0?'+':'')+q.line+')':''):q.side;
 return label+' · '+selection+suffix;
}
function tcCollect(d,offer,n,minHit,now=Date.now(),filters=ctDefault){
 const f=d?.fixture;if(!tcUpcoming(f,now)||!nbcOfferFresh(offer,f,now)||!Number.isInteger(n)||n<1)return [];
 const items=new Map();
 for(const q of offer.quotes||[]){
  const group=tcCategory(q.market);if(!group||!Number.isFinite(q.price)||q.price<=1||q.price>10000)continue;
  const k=q.market.split(':')[1],playerSide=/^(games|aces|df|setwin)[12]$/.test(k)?k.slice(-1):null;
  const sample=(rows,side,label)=>{const s=ctSample(rows,n,r=>tcEvaluate(r,q,side),filters,false,side);return s?{...s,label}:null;};
  const samples=playerSide==='1'?[sample(d.historyH,'home',f.home)]:playerSide==='2'?[sample(d.historyA,'away',f.away)]:[sample(d.historyH,'home',f.home),sample(d.historyA,'away',f.away)];
  if(samples.some(x=>!x||x.hits/x.n+1e-10<minHit))continue;
  const weakest=samples.reduce((a,b)=>a.hits/a.n<=b.hits/b.n?a:b),hits=weakest.hits;
  const c={fixture:f,stat:group,label:tcQuoteLabel(q,f),market:q.market,selection:q.selection||q.side,marketName:q.marketName,marketKey:q.market,marketId:q.market,side:q.side,threshold:q.line??0,odds:q.price,n:weakest.n,hits,p:(hits+1)/(weakest.n+2),samples,fetchedAt:offer.fetchedAt,offerKickoff:offer.offerKickoff};
  const key=JSON.stringify([q.market,q.side,q.line??null]);items.set(key,items.has(key)?null:c);
 }
 return [...items.values()].filter(Boolean);
}
function tcServiceCoverage(rows,n){
 const recent=(rows||[]).slice(0,n),count=test=>recent.filter(test).length;
 return {aces:count(r=>Number.isFinite(r.stats?.own?.aces)),total:count(r=>Number.isFinite(r.stats?.own?.aces)&&Number.isFinite(r.stats?.opp?.aces)),df:count(r=>Number.isFinite(r.stats?.own?.df))};
}
function tcServiceSummary(fixtures,get,n){
 let h=0,own=0,total=0;
 for(const f of fixtures){const d=get(f)?.analysis;if(!d)continue;h+=2*n;for(const rows of [d.historyH,d.historyA]){const c=tcServiceCoverage(rows,n);own+=c.aces;total+=c.total;}}
 if(!h)return '';
 return '<div class="ct-filter"><strong>Dostępność asów</strong><small>Asy zawodnika: '+own+'/'+h+' · suma asów obojga: '+total+'/'+h+' obserwacji w pobranych historiach. Braki nie są zerami. Źródło uzupełniające: <a href="https://stats.tennismylife.org/tennis-match-database" target="_blank" rel="noopener noreferrer">TennisMyLife</a> (użytek osobisty, niekomercyjny).</small></div>';
}
function tcForm(d,n){
 if(!d)return '';
 const h=(d.historyH||[]).slice(0,n),a=(d.historyA||[]).slice(0,n);
 const wins=rows=>rows.filter(r=>r.won===true).length;
 const rates=rows=>rows.length?wins(rows)/rows.length:null;
 const hr=rates(h),ar=rates(a);
 const min=Math.min(h.length,a.length);
 const p=min>=Math.max(5,n)?((wins(h)+1)/(h.length+2)+(a.length-wins(a)+1)/(a.length+2))/2:null;
 const details=(rows,label)=>'<p><strong>'+esc(label)+'</strong> · '+wins(rows)+' / '+rows.length+' zwycięstw'+(rows.length?' · średnia gemów '+(rows.reduce((s,r)=>s+r.sets.reduce((t,x)=>t+x[0],0),0)/rows.length).toFixed(1):'')+'</p><small>Asy zawodnika: '+tcServiceCoverage(rows,n).aces+'/'+n+' · suma asów: '+tcServiceCoverage(rows,n).total+'/'+n+' · podwójne błędy: '+tcServiceCoverage(rows,n).df+'/'+n+'</small>'+
   '<div class="ct-history-list">'+rows.map(r=>'<div class="ct-history-row"><div><strong>'+esc(r.opponent)+'</strong><small>'+esc(r.date)+' · '+esc(r.tournament||'')+'</small><small>Asy: '+(Number.isFinite(r.stats?.own?.aces)?r.stats.own.aces:'—')+' : '+(Number.isFinite(r.stats?.opp?.aces)?r.stats.opp.aces:'—')+' · podwójne błędy: '+(Number.isFinite(r.stats?.own?.df)?r.stats.own.df:'—')+' : '+(Number.isFinite(r.stats?.opp?.df)?r.stats.opp.df:'—')+'</small></div><b>'+esc(r.sets.map(s=>s.join(':')).join(' '))+'</b><span class="'+(r.won?'ct-good':'ct-bad')+'">'+(r.won?'W':'P')+'</span></div>').join('')+'</div>';
 const h2h=d.h2h||[];
 return '<div class="card"><h3>Analiza meczu · forma zawodników</h3><div class="ct-metrics"><div><small>'+esc(d.fixture.home)+'</small><strong>'+(hr===null?'—':Math.round(hr*100)+'%')+'</strong><small>'+wins(h)+' / '+h.length+' wygranych</small></div><div><small>'+esc(d.fixture.away)+'</small><strong>'+(ar===null?'—':Math.round(ar*100)+'%')+'</strong><small>'+wins(a)+' / '+a.length+' wygranych</small></div></div>'+
 (p===null?'<p class="muted">Za mało meczów do oszacowania szans.</p>':'<p><strong>Szacunek z ostatniej formy: '+esc(d.fixture.home)+' '+Math.round(p*100)+'% · '+esc(d.fixture.away)+' '+(100-Math.round(p*100))+'%</strong></p><small>Prosty model formy, bez korekt siły przeciwników, nawierzchni lub kontuzji. Nie jest skalibrowaną prognozą.</small>')+
 '<details class="ct-history"><summary>Ostatnie mecze i wyniki setów</summary>'+details(h,d.fixture.home)+details(a,d.fixture.away)+'</details><details class="ct-history"><summary>H2H · '+h2h.length+' znalezionych spotkań</summary>'+(h2h.length?details(h2h,d.fixture.home):'<p class="muted">Brak bezpośrednich spotkań w pobranym okresie.</p>')+'</details></div>';
}
(function(){
 const root=$('tennisCoupons');if(!root)return;
 const options=(values,current)=>values.map(v=>'<option value="'+esc(String(v))+'" '+(v===current?'selected':'')+'>'+v+'</option>').join('');
 root.innerHTML='<div class="card nbc-head"><h2>Tenis ziemny · ATP / WTA</h2><p class="muted">ATP, WTA, United Cup, Challenger i dostępne turnieje · kursy Superbet PL · zakończone single ESPN, asy i podwójne błędy z TennisMyLife po potwierdzeniu meczu. Listy zachowują ostatni odczyt po wygaśnięciu kursu.</p><div class="grid">'+
  '<div><label for="tcDate">Data meczów (Polska)</label><input id="tcDate" type="date"></div>'+
  '<div><label for="tcRange">Zakres meczów</label><select id="tcRange"><option value="1">Wybrany dzień</option><option value="3">3 dni od daty</option><option value="7" selected>7 dni od daty</option></select></div>'+
  '<div><label for="tcLeague">Cykl / rozgrywki</label><select id="tcLeague"><option value="all">Wszystkie dostępne cykle</option>'+Object.entries(tcLeagues()).map(([v,n])=>'<option value="'+esc(v)+'">'+esc(n)+'</option>').join('')+'</select></div>'+
  '<div><label for="tcN">Ostatnie mecze zawodnika</label><select id="tcN">'+options([5,10,15,20,25,30],10)+'</select></div>'+
  '<div><label for="tcMin">Minimum trafień historycznych (%)</label><select id="tcMin">'+[10,20,30,40,50,60,70,80,90,100].map(v=>'<option value="'+v+'" '+(v===60?'selected':'')+'>'+v+'%</option>').join('')+'</select></div>'+
  ctOddsControl('tc')+
  '<div><label for="tcStat">Rodzaj statystyki</label><select id="tcStat">'+Object.entries(tcCategories).map(([v,l])=>'<option value="'+esc(v)+'">'+esc(l)+'</option>').join('')+'</select></div></div>'+
  '<details class="ct-filter"><summary>Filtry zaawansowane</summary><input type="hidden" id="tcVenue" value="all"><input type="hidden" id="tcMinutes" value="0"><label for="tcCoverage">Pokrycie danych</label><select id="tcCoverage"><option value="100">100% — pełna próba</option><option value="80">80% — dopuszczaj braki</option></select><small>Historia tylko zakończonych singli, w tym samym formacie (do dwóch albo trzech wygranych setów). Brak danych nie jest zerem.</small></details><button class="ct-link" type="button" data-fi-go="couponTracker">Moja skuteczność →</button>' +'<div class="actions"><button id="tcStart" class="primary" type="button">Pobierz mecze i generuj</button><button id="tcLeaguePreview" type="button">Sprawdź dostępne turnieje</button><button id="tcRefresh" type="button" disabled>Odśwież same kursy</button><button id="tcStop" type="button" disabled>Przerwij</button></div><progress id="tcProgress" max="1" value="0"></progress><p id="tcBackground" class="muted" role="status">Skan w tle: możesz przełączyć aplikację po rozpoczęciu.</p><p id="tcStatus" role="status" aria-live="polite" class="muted">Wybierz datę i zakres. Wyszukamy wszystkie turnieje z aktywnej oferty Superbet.</p></div>'+
  ctValueMarkup('tc','tenisa')+'<div id="tcDataStatus" class="card fi-data-status"><div class="fi-data-head"><strong>Status danych</strong><span>Przed pobraniem</span></div><small>Uruchom analizę, aby sprawdzić aktualność i dostępność historii.</small></div><div id="tcCards"></div><div id="tcNavigator" class="card" hidden><h2>Typy spełniające filtr</h2><div class="grid"><div><label for="tcMatch">Mecz</label><select id="tcMatch"><option value="all">Wszystkie mecze</option></select></div><div><label for="tcSearch">Szukaj typu / zawodnika</label><input id="tcSearch" type="search" placeholder="np. gemy, sety, Świątek"></div></div><p id="tcTotals" class="muted"></p><div id="tcCandidates"></div></div>';
 const valueView=ctValuePanel('tc');
 ctRestoreOdds('tc');
 const today=archiveToday();$('tcDate').min=today;$('tcDate').max=archiveDateShift(today,7);$('tcDate').value=today;
 let bg=null;
 const scanCall=(path,params)=>bg?bg.get(path,params):callApi(path,params);
 let seq=0,running=false,autoBusy=false,autoRetryAt=0,config=null,games=[],details=new Map(),fingerprint='',lastLegs=[],matchFingerprint='',navigatorFingerprint='',nextExpiry=Infinity,searchTimer=null,opened=new Set(),scheduleWarning='',allLines=[],allShown=0;
 const lastAttempt=new Map(),cacheKey='fi-tennis-scan-v1',viewKey=cacheKey+'-view';
 let previewSeq=0;
 const rangeOf=c=>[1,3,7].includes(Number(c?.days))?Number(c.days):1;
 const inRange=(f,c)=>f.date>=c.date&&f.date<=archiveDateShift(c.date,rangeOf(c)-1);
 const validLeague=k=>Object.hasOwn(tcLeagues(),k);
 function fillLeagues(active=[],choice=$('tcLeague').value){
  const found=new Map();
  for(const x of active){if(!validLeague(x.id)||typeof x.label!=='string')continue;tcLeagueLabels[x.id]=x.label;found.set(x.id,x);}
  const options=[new Option('Wszystkie dostępne cykle','all')];
  for(const x of found.values())options.push(new Option(x.label+' · '+x.count+' meczów'+(x.analysisAvailable===false?' (bez historii)':''),x.id));
  for(const [k,v] of Object.entries(tcLeagues()))if(!found.has(k))options.push(new Option(v,k));
  $('tcLeague').replaceChildren(...options);if(validLeague(choice)||choice==='all')$('tcLeague').value=choice;
 }
 const item=f=>details.get(tcKey(f));
 const money=v=>Number.isFinite(v)?v.toFixed(2).replace('.',','):'—';
 const eligible=(f,now=Date.now())=>tcUpcoming(f,now)&&(!Number.isFinite(item(f)?.offer?.offerKickoff)||item(f).offer.offerKickoff*1000>now);
 const knownRows=(f,now)=>((item(f)?.rows)||[]).filter(c=>nbcKnown(c,now)&&tcUpcoming(c.fixture,now));
 const rowKey=c=>JSON.stringify([c.market,c.side,c.threshold,c.playerId,c.teamId]);
 function leg(c){
  const pct=Math.round(c.hits/c.n*100),current=nbcFresh(c);
  return '<div class="nbc-leg" data-tc-leg="'+esc(nbcRankKey(c))+'"><div class="nbc-leg-title"><strong>'+esc(c.label)+'</strong><span class="nbc-price">'+money(c.odds)+'</span></div>'+(!current?'<small class="nbc-notice">Ostatni odczyt · kurs nieaktualny</small>':'')+
   '<small>'+esc(c.fixture.home)+' – '+esc(c.fixture.away)+' · '+esc(c.fixture.date||'')+' '+esc(c.fixture.time)+' · '+esc(c.fixture.league||'')+'</small>'+(c.fixture.historySource?'<small>Źródło: '+esc(c.stat==='aces'||c.stat==='df'?'ESPN / TennisMyLife':c.fixture.historySource)+' · '+esc(c.fixture.historyScope||'historia singli')+'</small>':'')+
   '<div class="nbc-hit"><span><i style="width:'+pct+'%"></i></span><span>'+pct+'% '+(c.samples.length>1?'minimum z obu prób':'trafień')+'</span></div>'+
   '<small>'+c.samples.map(x=>esc(x.label)+': '+x.hits+'/'+x.n).join(' · ')+'</small><small>Superbet: '+esc(c.marketName)+' · '+esc(c.selection)+'</small>'+ctHistory(c.samples)+'</div>';
 }
 function render(){
  if(!config)return;
  const now=Date.now(),stat=$('tcStat').value,query=sbName($('tcSearch').value);
  const oldNavRows=[...$('tcCandidates').querySelectorAll('[data-tc-leg]')],navAnchor=oldNavRows.find(el=>el.getBoundingClientRect().bottom>80&&el.getBoundingClientRect().top<innerHeight),navKey=navAnchor?.dataset.tcLeg,navTop=navAnchor?.getBoundingClientRect().top;
  const openedHistory=new Set(oldNavRows.filter(el=>el.querySelector('details.ct-history')?.open).map(el=>el.dataset.tcLeg));
  for(const node of $('tcCandidates').querySelectorAll('details[data-tc-match]')){if(node.open)opened.add(node.dataset.tcMatch);else opened.delete(node.dataset.tcMatch);}
  const upcoming=games.filter(f=>eligible(f,now));
  nextExpiry=Math.min(Infinity,...upcoming.flatMap(f=>[f.kickoff*1000,(item(f)?.offer?.offerKickoff||0)*1000,Date.parse(item(f)?.offer?.fetchedAt)+180001]).filter(t=>t>now));
  const keys=upcoming.map(tcKey).join('|'),choice=$('tcMatch').value;
  if(keys!==matchFingerprint){
   matchFingerprint=keys;$('tcMatch').replaceChildren(new Option('Wszystkie mecze','all'),...upcoming.map(f=>new Option(f.date+' '+f.time+' · '+f.home+' – '+f.away,tcKey(f))));
   if(upcoming.some(f=>tcKey(f)===choice))$('tcMatch').value=choice;
  }
  const picked=$('tcMatch').value;
  const filter=c=>(stat==='all'||c.stat===stat)&&ctPassOdds(c,config.minOdds);
  const pool=upcoming.flatMap(f=>knownRows(f,now).filter(filter));
  const fresh=nbcAllEligible(pool,config.hit,now),saved=nbcAllEligible(pool,config.hit,now,true);
  ctDataStatus('tc',upcoming,item,config.n,running,now);
  valueView.update(fresh,config,running);
  const sig=JSON.stringify([config.date,rangeOf(config),config.n,config.hit,config.minOdds,stat,running,upcoming.map(f=>[tcKey(f),f.historySource,item(f)?.error,item(f)?.status,item(f)?.analysis?.fiHistoryFetchedAt]),pool.map(c=>[tcKey(c.fixture),rowKey(c),c.label,c.odds,c.fetchedAt,c.hits,c.n,nbcFresh(c,now)])]);
  if(sig!==fingerprint){
   const oldRows=[...$('tcCards').querySelectorAll('[data-rank-key]')],anchor=oldRows.find(el=>el.getBoundingClientRect().bottom>80&&el.getBoundingClientRect().top<innerHeight),anchorKey=anchor?.dataset.rankKey,anchorTop=anchor?.getBoundingClientRect().top;
   const focus=nbcRankFocus('tc'),filtered=nbcRankMatches(saved,fiRankQueries.tc);
   const count=Math.max(40,allShown,anchorKey?filtered.findIndex(c=>nbcRankKey(c)===anchorKey)+1:0);
   fingerprint=sig;lastLegs=[];allLines=saved;allShown=0;ctHistoryReset('tcCards');
   const targets=[{v:2,title:'Kurs około 2,00'},{v:3,title:'Kurs około 3,00'}];
   const withData=upcoming.filter(f=>item(f)?.analysis).length;
   $('tcCards').innerHTML='<div class="card">'+ctHitPanel(pool,config.hit,running,true)+tcServiceSummary(upcoming,item,config.n)+'<p class="muted">'+fresh.length+' aktualnych · '+(saved.length-fresh.length)+' ostatnich odczytów. '+upcoming.length+' meczów w terminarzu, '+withData+' z pobraną historią'+'. Oferta odświeża się podczas przeglądania.</p>'+nbcAllLinesJump(saved,'tc')+'<h2 id="tcSets">Zestawy dnia</h2><p class="muted">'+esc(config.date+(rangeOf(config)>1?' – '+archiveDateShift(config.date,rangeOf(config)-1):''))+' · L'+config.n+' · min. '+Math.round(config.hit*100)+'% · kurs od '+ctOddsLabel(config.minOdds)+' · '+esc(tcCategories[stat])+'. Łączny kurs to iloczyn cen, nie potwierdzenie przyjęcia kuponu.</p><div class="nbc-grid">'+targets.map(t=>{
    const b=nbcBuildFiltered(fresh,t.v,now,config.hit);if(b)lastLegs.push(...b.legs);
    return '<div class="nbc-card"><h3>'+esc(t.title)+'</h3>'+(b?'<div class="nbc-odds">'+money(b.odds)+'</div>'+ctTicketFloor(b)+'<p class="nbc-time">'+(b.legs.length===1?'Singiel · 1 mecz':b.legs.length+' różnych meczów')+'</p>'+
     (b.nearTarget===false?'<p class="nbc-notice">Najbliższy znaleziony kurs poza zakresem '+money(t.v*.90)+'–'+money(t.v*1.12)+'.</p>':'')+b.legs.map(leg).join(''):'<p class="muted">Brak aktualnych typów do zestawu z wybranymi filtrami.</p>')+'</div>';
   }).join('')+'</div>'+nbcAllLinesSummary(saved,config.hit,'tc',true,config.minOdds)+'<p class="muted">Dla rynku meczowego analizujemy obie próby (pokazujemy niższy odsetek trafień). Dla linii zawodnika analizujemy jego własne ostatnie '+config.n+' zakończonych singli. Nie wliczamy kreczów, walkowerów ani niepotwierdzonych statystyk. Asy i podwójne błędy pojawiają się tylko przy wystarczających danych. Zachowujemy poprzednie odczyty do rozpoczęcia spotkania; do zestawów i Value trafiają wyłącznie potwierdzone, aktualne kursy. Trafienia historyczne nie gwarantują wyniku, a kurs łączny jest iloczynem cen.</p></div>';
   while(allShown<Math.min(count,filtered.length))showMoreLines();
   if(!filtered.length)showMoreLines();
   nbcRankRestoreFocus('tc',focus);
   if(anchorKey){const replacement=[...$('tcCards').querySelectorAll('[data-rank-key]')].find(el=>el.dataset.rankKey===anchorKey);if(replacement)window.scrollBy(0,replacement.getBoundingClientRect().top-anchorTop);}
  }
  if(!running)ctRecord('tennis',lastLegs,config);
  $('tcNavigator').hidden=false;
  const count=upcoming.filter(f=>item(f)?.analysis).length;
  $('tcTotals').textContent=upcoming.length+' meczów przed rozpoczęciem · '+count+' z historią · '+fresh.length+' aktualnych typów · '+(saved.length-fresh.length)+' ostatnich odczytów.'+(scheduleWarning?' '+scheduleWarning:'');
  const navSig=JSON.stringify([sig,picked,query,upcoming.map(f=>[tcKey(f),item(f)?.error,item(f)?.status,nbcOfferFresh(item(f)?.offer,f,now)])]);
  if(navSig===navigatorFingerprint)return;
  navigatorFingerprint=navSig;
  ctHistoryReset('tcList');
  $('tcCandidates').innerHTML=upcoming.filter(f=>picked==='all'||picked===tcKey(f)).map((f,i)=>{
   const it=item(f)||{},k=tcKey(f);
   const rows=knownRows(f,now).filter(c=>filter(c)&&ctPass(c,config.hit)&&(!query||sbName(c.label+' '+c.marketName+' '+c.selection).includes(query))).sort((a,b)=>b.hits/b.n-a.hits/a.n||b.odds-a.odds);
   if(query&&!rows.length)return '';
   const active=nbcOfferFresh(it.offer,f,now);
   const reason=it.error||(f.analysisAvailable===false?'Brak potwierdzonej darmowej historii tej ligi — mecz w ofercie, bez analizy.':active&&it.analysis&&!rows.length?'Brak typów spełniających jednocześnie minimum trafień i kursu.':!active&&it.rows?.length?'Kursy wymagają ponownego potwierdzenia.':it.status||'Oczekiwanie na dane.');
   return '<details class="nbc-match" data-tc-match="'+esc(k)+'" '+(opened.has(k)||picked===k||i===0&&!opened.size?'open':'')+'><summary><span class="nbc-match-title">'+esc(f.home)+' – '+esc(f.away)+'</span><span class="nbc-match-meta">'+esc(f.date)+' '+esc(f.time)+' czasu PL · '+esc(f.league||'')+' · Przed meczem'+(f.historySource?' · '+esc(f.historySource)+' (historia singli)':'')+'</span><span class="nbc-chip '+(rows.length?'good':'')+'">'+rows.length+' typów zgodnych z filtrem</span></summary><div class="nbc-match-content">'+
    (picked===k?tcForm(it.analysis,config.n):it.analysis?'<button type="button" class="ct-link" data-tc-analyze="'+esc(k)+'">Analiza meczu · forma i H2H →</button>':'')+(rows.length?(!active?'<p class="nbc-notice">Kursy nieaktualne — zachowano historię.</p>':'')+rows.map(leg).join(''):'<p class="muted">'+esc(reason)+'</p>')+'</div></details>';
  }).join('')||'<p class="muted">Brak meczów przed rozpoczęciem lub wyników dla filtra.</p>';
  const updated=[...$('tcCandidates').querySelectorAll('[data-tc-leg]')];
  for(const el of updated)if(openedHistory.has(el.dataset.tcLeg)){const d=el.querySelector('details.ct-history');if(d){d.open=true;const box=d.querySelector('.ct-history-content'),samples=ctHistoryMaps.get(d.dataset.ctGroup)?.[Number(d.dataset.ctId)];if(box&&samples)box.innerHTML=ctHistoryContent(samples);}}
  if(navKey){const replacement=updated.find(el=>el.dataset.tcLeg===navKey);if(replacement)window.scrollBy(0,replacement.getBoundingClientRect().top-navTop);}
 }
 function recompute(f){
  const it=item(f);if(!it?.analysis)return;
  const now=Date.now(),offer=it.offer,at=Date.parse(offer?.fetchedAt);
  // History may finish after the quote TTL. Analyse the genuine recorded
  // quote at its observation time, never label it current at the actual time.
  const asOf=Number.isFinite(at)&&at<=now+60000&&tcUpcoming(f,now)?Math.min(now,at+180000):now;
  const rows=tcCollect(it.analysis,offer,config.n,0,asOf,config.filters);
  // Retain unavailable lines for reference; they cannot enter current sets.
  const merged=new Map((it.rows||[]).filter(c=>nbcKnown(c,now)&&tcUpcoming(c.fixture,now)).map(c=>[rowKey(c),{...c,unconfirmed:true}]));
  if(nbcOfferFresh(offer,f,asOf))for(const c of rows)merged.set(rowKey(c),c);
  it.rows=[...merged.values()];
 }
 function markUnconfirmed(it){it.rows=(it.rows||[]).map(r=>({...r,unconfirmed:true}));}
 function setBusy(b){running=b;for(const id of ['tcDate','tcRange','tcLeague','tcN','tcMin','tcMinOdds','tcVenue','tcMinutes','tcCoverage','tcStart','tcLeaguePreview'])$(id).disabled=b;$('tcStop').disabled=!b;$('tcRefresh').disabled=b||!games.length;}
 // Session storage is enough for ordinary reloads. Very large scans use
 // IndexedDB; a compact immediate fallback keeps at least the ranking visible.
 function dbOpen(){return new Promise((resolve,reject)=>{
  if(typeof indexedDB==='undefined')return reject(Error('Storage unavailable'));
  const r=indexedDB.open('fi-tennis-scans',1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('scans'))r.result.createObjectStore('scans');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });}
 async function dbWrite(key,value){try{const db=await dbOpen();await new Promise((resolve,reject)=>{const tx=db.transaction('scans','readwrite');if(value===null)tx.objectStore('scans').delete(key);else tx.objectStore('scans').put(value,key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});db.close();}catch{}}
 async function dbRead(key){try{const db=await dbOpen();const result=await new Promise((resolve,reject)=>{const r=db.transaction('scans').objectStore('scans').get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});db.close();return result;}catch{return null;}}
 let storageId='';try{storageId=sessionStorage.getItem(cacheKey+'-id')||'';if(!storageId){storageId=String(Date.now())+'-'+Math.random().toString(36).slice(2);sessionStorage.setItem(cacheKey+'-id',storageId);}}catch{}
 function clearScanCache(){try{sessionStorage.setItem(cacheKey,JSON.stringify({cleared:true}));sessionStorage.removeItem(viewKey);}catch{}if(storageId)writeQueue=writeQueue.then(()=>dbWrite(storageId,null));}
 function saveView(){if(!config)return;try{sessionStorage.setItem(viewKey,JSON.stringify({date:config.date,days:rangeOf(config),league:config.league,n:config.n,hit:config.hit,minOdds:config.minOdds,stat:$('tcStat').value,match:$('tcMatch').value,search:$('tcSearch').value,rankQuery:fiRankQueries.tc,shown:allShown}));}catch{}}
 let snapshotVersion=0,writeQueue=Promise.resolve(),lastSavedAt=0;
 function saveScan(){
  if(!config||!games.length)return;
  saveView();lastSavedAt=Date.now();
  const version=++snapshotVersion,entries=games.filter(f=>tcUpcoming(f)).map(f=>{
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
  const c=snapshot.config,entries=snapshot.entries.filter(([f])=>tcUpcoming(f)&&inRange(f,c)&&validLeague(f.leagueId));
  if(!entries.length)return false;
  config={...c,days:rangeOf(c)};games=entries.map(([f])=>f);details=new Map(entries.map(([f,it])=>[tcKey(f),it]));scheduleWarning=snapshot.scheduleWarning||'';snapshotVersion=Math.max(snapshotVersion,Number(snapshot.version)||0);
  const sameView=view?.date===c.date&&rangeOf(view)===rangeOf(c)&&view?.league===c.league&&view?.n===c.n;
  if(sameView&&Number.isFinite(view.hit)&&view.hit>=.1&&view.hit<=1)config.hit=view.hit;
  config.minOdds=ctRestoreOdds('tc',sameView&&Object.hasOwn(view,'minOdds')?view.minOdds:c.minOdds);
  $('tcDate').value=c.date;$('tcRange').value=String(rangeOf(c));for(const f of games)if(!Object.hasOwn(tcLeagueLabels,f.leagueId))tcLeagueLabels[f.leagueId]=f.league;fillLeagues([],c.league);$('tcN').value=String(c.n);$('tcMin').value=String(Math.round(config.hit*100));$('tcStat').value=sameView&&Object.hasOwn(tcCategories,view.stat)?view.stat:'all';$('tcVenue').value=c.filters.venue;$('tcMinutes').value=String(c.filters.minutes);$('tcCoverage').value=String(c.filters.coverage);
  $('tcSearch').value=sameView?String(view.search||''):'';fiRankQueries.tc=sameView?String(view.rankQuery||''):'';allShown=sameView?Math.min(5000,Math.max(0,Number(view.shown)||0)):0;
  fingerprint='';matchFingerprint='';navigatorFingerprint='';for(const f of games){const it=item(f);if(it.analysis&&it.offer)recompute(f);}
  setBusy(false);done();render();if(sameView&&games.some(f=>tcKey(f)===view.match)){$('tcMatch').value=view.match;render();}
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
  if(running)return;ctClearDataStatus('tc');valueView.clear();seq++;previewSeq++;fiRankQueries.tc='';config=null;games=[];details.clear();lastAttempt.clear();opened.clear();fingerprint='';matchFingerprint='';navigatorFingerprint='';scheduleWarning='';allShown=0;nextExpiry=Infinity;clearScanCache();
  $('tcCards').innerHTML='';$('tcCandidates').innerHTML='';$('tcMatch').replaceChildren(new Option('Wszystkie mecze','all'));$('tcNavigator').hidden=true;$('tcRefresh').disabled=true;$('tcStatus').textContent='Zmieniono ustawienia. Pobierz mecze ponownie.';
 }
 for(const id of ['tcDate','tcRange','tcLeague','tcN','tcVenue','tcMinutes','tcCoverage'])$(id).onchange=reset;
 $('tcMin').onchange=()=>{if(!config||running)return;config.hit=Number($('tcMin').value)/100;render();saveView();};
 function oddsChanged(){
  if(running)return;
  const minOdds=ctReadOdds('tc');
  if(config){config.minOdds=minOdds;render();saveView();}
 }
 $('tcMinOdds').oninput=oddsChanged;
 $('tcMinOdds').onchange=oddsChanged;
 function showMoreLines(){allShown=nbcRankPageForQuery(allLines,allShown,config.hit,Date.now(),'tc',true);}
 $('tcCards').addEventListener('input',e=>{if(e.target.id!=='tcRankSearch'||!config)return;fiRankQueries.tc=e.target.value;allShown=0;showMoreLines();saveView();});
 $('tcCards').addEventListener('click',e=>{if(e.target.closest('[data-rank-jump]')){nbcJumpToRank('tc');return;}if(e.target.closest('#tcAllMore')&&config){showMoreLines();saveView();return;}const b=e.target.closest('button[data-ct-hit]');if(!b||running||!config)return;$('tcMin').value=b.dataset.ctHit;$('tcMin').onchange();});
 $('tcCandidates').addEventListener('click',e=>{const b=e.target.closest('[data-tc-analyze]');if(!b)return;$('tcMatch').value=b.dataset.tcAnalyze;render();saveView();});
 $('tcStat').onchange=()=>{render();saveView();};$('tcMatch').onchange=()=>{render();saveView();};$('tcSearch').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{render();saveView();},160);};
 $('tcStop').onclick=()=>{seq++;if(bg){bg.cancel();bg=null;}setBusy(false);$('tcStatus').textContent='Przerwano. Zachowano już pobrane wyniki.';render();saveScan();};
 async function refresh(f,my){
  const it=item(f);if(!it||!tcUpcoming(f)||my!==seq)return false;
  lastAttempt.set(tcKey(f),Date.now());
  try{
   const offer=await scanCall('tennis/coupon-quotes',{date:f.date,id:f.id,league:f.leagueId});
   if(my!==seq)return false;
   if(!offer||typeof offer.matched!=='boolean'||offer.matched&&!Array.isArray(offer.quotes))throw Error('Niekompletna odpowiedź.');
   it.offer=offer;it.error='';it.status=offer.matched?(offer.quotes||[]).length+' zweryfikowanych kursów · '+(it.analysis?'Historia gotowa.':'Oczekiwanie na historię ligową.'):(offer.reason||'Brak aktywnej oferty.');
   if(it.analysis)recompute(f);else markUnconfirmed(it);
   return bg?!!offer.matched&&!!offer.quotes?.length:nbcOfferFresh(offer,f);
  }catch(e){if(my===seq){if(it.offer)it.offer={...it.offer,matched:false};markUnconfirmed(it);it.error='Superbet: '+e.message;autoRetryAt=Date.now()+90000;}return false;}
 }
 async function fetchHistory(f,my){
  const it=item(f);if(!it||it.analysis?.fiServiceStatsChecked===true||my!==seq||!tcUpcoming(f)||!it.offer?.matched||!it.offer.quotes?.length)return;
  try{
   const d=await scanCall('tennis/coupon-history',{date:f.date,league:f.leagueId,id:f.id,n:config.n});
   if(my!==seq)return;
   if(!ctFixtureSame(d.fixture,f)||!Array.isArray(d.historyH)||!Array.isArray(d.historyA))throw Error('Niespójna historia meczu.');
   d.fiHistoryFetchedAt=d.fiHistoryFetchedAt||new Date().toISOString();d.fiServiceStatsChecked=true;it.analysis=d;it.error='';it.status=f.historySource?'Historia singli: '+d.historyH.length+'/'+d.historyA.length+' meczów.':'Historia gotowa.';recompute(f);
  }catch(e){if(my===seq)it.error=(f.historySource||'Historia singli')+': '+e.message;}
 }
 function done(){
  const now=Date.now(),eligibleGames=games.filter(f=>eligible(f,now)),verified=eligibleGames.filter(f=>nbcOfferFresh(item(f)?.offer,f,now)).length,saved=eligibleGames.flatMap(f=>knownRows(f,now)),count=saved.filter(c=>!nbcFresh(c,now)).length;
  $('tcStatus').textContent='Gotowe: '+eligibleGames.length+' meczów przed rozpoczęciem · '+verified+' z aktualną ofertą. '+(count?count+' zachowanych nieaktualnych linii. ':'')+scheduleWarning;
 }
 async function refreshGames(my,fs,quiet=false,history=false){
  if(!quiet){$('tcProgress').max=Math.max(1,fs.length);$('tcProgress').value=0;}
  for(let i=0;i<fs.length&&my===seq;i++){
   const f=fs[i];if(!quiet)$('tcStatus').textContent='Superbet '+(i+1)+'/'+fs.length+' · '+f.home+' – '+f.away;
   if(f.analysisAvailable===false){if(!quiet)$('tcProgress').value=i+1;render();continue;}
   const available=await refresh(f,my);if(my!==seq)return;
   if(history&&available&&item(f)?.analysis?.fiServiceStatsChecked!==true){if(!quiet)$('tcStatus').textContent='Historia '+(f.historySource||'ligowa')+' '+(i+1)+'/'+fs.length+' · '+f.home+' – '+f.away;await fetchHistory(f,my);}
   if(my!==seq)return;if(!quiet)$('tcProgress').value=i+1;render();if(!quiet&&Date.now()-lastSavedAt>=5000)saveScan();
  }
 }
 $('tcRefresh').onclick=async()=>{if(running||!config)return;const my=++seq;setBusy(true);try{await refreshGames(my,games.filter(f=>eligible(f)),false,true);if(my===seq)done();}finally{if(my===seq){setBusy(false);render();saveScan();}}};
 $('tcLeaguePreview').onclick=async()=>{
  if(running)return;
  const my=++previewSeq,day=$('tcDate').value,days=rangeOf({days:$('tcRange').value});
  $('tcLeaguePreview').disabled=true;$('tcStatus').textContent='Sprawdzanie turniejów i terminów Superbet…';
  try{
   const schedule=await callApi('tennis/coupon-fixtures',{date:day,league:'all',days});
   if(my!==previewSeq||running)return;
   if(!Array.isArray(schedule.leagueOptions))throw Error('Brak listy lig.');
   fillLeagues(schedule.leagueOptions);$('tcStatus').textContent=schedule.leagueOptions.length+' aktywnych cykli · '+schedule.matches.length+' meczów. Wybierz cykl lub wszystkie i uruchom analizę.';
  }catch(e){if(my===previewSeq&&!running)$('tcStatus').textContent=e.message;}
  finally{if(!running)$('tcLeaguePreview').disabled=false;}
 };
 $('tcStart').onclick=async()=>{
  if(running)return;
  const minOdds=ctReadOdds('tc');if(minOdds===null)return;
  const requested={date:$('tcDate').value,days:rangeOf({days:$('tcRange').value}),league:$('tcLeague').value,n:Number($('tcN').value),hit:Number($('tcMin').value)/100,minOdds,filters:ctRead('tc')};
  // Re-running the same scan must not wipe the previous results while the
  // schedule or odds server is temporarily unreachable.
  const same=config&&config.date===requested.date&&rangeOf(config)===requested.days&&config.league===requested.league&&config.n===requested.n&&JSON.stringify(config.filters)===JSON.stringify(requested.filters);
  if(!same)reset();
  const my=++seq;config=requested;setBusy(true);render();$('tcStatus').textContent='Pobieranie terminarza Superbet…';$('tcProgress').value=0;
  try{
   const job=await fiBgOpen('tc',{sport:'tennis',date:config.date,days:rangeOf(config),league:config.league,n:config.n});if(my!==seq){job?.cancel();return;}bg=job;
   const schedule=await scanCall('tennis/coupon-fixtures',{date:config.date,league:config.league,days:rangeOf(config)});if(my!==seq)return;
   if(!Array.isArray(schedule.matches))throw Error('Niekompletny terminarz.');
   scheduleWarning=schedule.unavailable?.length?'Niepełne dane z '+schedule.unavailable.length+' lig.':'';
   if(Array.isArray(schedule.leagueOptions))fillLeagues(schedule.leagueOptions,config.league);
   const upcoming=schedule.matches.filter(f=>tcUpcoming(f)&&inRange(f,config));
   // Keep previously observed fixtures on a partial or empty offer scan.
   // Their quotes must be confirmed again; never include a started match.
   const byKey=new Map(games.filter(f=>eligible(f)).map(f=>[tcKey(f),f]));
   for(const f of upcoming)byKey.set(tcKey(f),f);
   games=[...byKey.values()].sort((a,b)=>a.kickoff-b.kickoff);
   for(const f of games)if(!item(f))details.set(tcKey(f),{status:f.analysisAvailable===false?'Brak potwierdzonej historii.':'Oczekuje na kursy Superbet…',rows:[]});
   render();if(!games.length){done();return;}
   await refreshGames(my,games,false,true);if(my!==seq)return;
   if(bg){bg.finish();bg=null;}
   const stale=games.filter(f=>eligible(f)&&item(f)?.analysis&&item(f)?.offer?.matched&&Date.now()-Date.parse(item(f).offer.fetchedAt)>120000);
   if(stale.length)await refreshGames(my,stale);
   if(my===seq)done();
  }catch(e){if(my===seq)$('tcStatus').textContent=e.message+(games.length?' Zachowano poprzednią analizę.':'');}
  finally{if(my===seq){if(bg){bg.finish();bg=null;}setBusy(false);render();saveScan();}}
 };
 async function autoRefresh(){
  if(!config||running||autoBusy||document.hidden||document.body.dataset.view!=='tennisCoupons')return;
  const now=Date.now();if(now<autoRetryAt)return;
  const due=games.filter(f=>eligible(f,now)&&!!(item(f)?.analysis||item(f)?.rows?.length)&&now-(lastAttempt.get(tcKey(f))||0)>=90000&&(!nbcOfferFresh(item(f)?.offer,f,now)||now-Date.parse(item(f).offer.fetchedAt)>=120000));
  if(!due.length)return;
  const my=seq;autoBusy=true;
  try{await refreshGames(my,due,true,true);if(my===seq){done();render();saveScan();}}finally{autoBusy=false;}
 }
 setInterval(()=>{if(config&&!document.hidden&&document.body.dataset.view==='tennisCoupons'){if(Date.now()>=nextExpiry){render();if(!running&&!autoBusy)done();}autoRefresh();}},1000);
 document.addEventListener('visibilitychange',()=>{if(config){if(document.hidden){saveView();saveScan();}else{render();autoRefresh();}}});
 if(typeof window!=='undefined'&&window.addEventListener)window.addEventListener('pagehide',saveScan);
 restoreScan();
 fiBgRestore('tc',()=>safelyResume());
 function safelyResume(){if(!running)$('tcStart').onclick();}
})();
