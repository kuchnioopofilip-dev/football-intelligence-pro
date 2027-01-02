/* Shared historical samples, local forecast audit and mobile shortcuts. */
const ctDefault={venue:'all',minutes:0,coverage:100};
function ctRows(rows,n,filter=ctDefault,player=false,side='home'){
 const venue=filter.venue==='same'?(side==='home'?'H':'A'):filter.venue;
 return (Array.isArray(rows)?rows:[]).filter(r=>(venue==='all'||r.venue===venue)&&(!player||!filter.minutes||Number.isFinite(r.stats?.MIN??r.stats?.minutes)&&(r.stats.MIN??r.stats.minutes)>=filter.minutes)).slice(0,n);
}
// A history response must still describe the exact scheduled fixture.
function ctFixtureSame(a,b){
 return !!a&&!!b&&a.id!=null&&b.id!=null&&String(a.id)===String(b.id)&&a.date===b.date&&String(a.leagueId||'')===String(b.leagueId||'')&&a.homeId!=null&&a.awayId!=null&&String(a.homeId)===String(b.homeId)&&String(a.awayId)===String(b.awayId)&&Number.isFinite(a.kickoff)&&a.kickoff===b.kickoff;
}
// When a recent boxscore is absent, do not jump over the unknown potential
// appearance to claim a complete sample of the player's last N appearances.
function ctSafePlayerHistory(history,teamHistory,filter=ctDefault,side='home'){
 const rows=Array.isArray(history)?history:[];
 if(!Array.isArray(teamHistory)||!teamHistory.length)return rows;
 const venue=filter.venue==='same'?(side==='home'?'H':'A'):filter.venue;
 const known=new Set(rows.filter(r=>r.id!=null).map(r=>String(r.id)));
 const gap=teamHistory.findIndex(r=>r.playerBoxComplete===false&&(venue==='all'||r.venue===venue)&&!known.has(String(r.id)));
 if(gap<0)return rows;
 const newer=new Set(teamHistory.slice(0,gap).filter(r=>r.id!=null).map(r=>String(r.id)));
 return rows.filter(r=>newer.has(String(r.id)));
}
function ctSample(rows,n,evaluate,filter=ctDefault,player=false,side='home'){
 const chosen=ctRows(rows,n,filter,player,side);
 const observations=chosen.map(r=>{const e=evaluate(r)||{};return {date:r.date,opponent:r.opponent,competition:r.competition||r.tournament||r.source,venue:r.venue,minutes:r.stats?.MIN??r.stats?.minutes,value:e.value??null,hit:typeof e.hit==='boolean'?e.hit:null};});
 const valid=observations.filter(r=>r.hit!==null);
 if(valid.length<Math.max(Math.min(n,5),Math.ceil(n*filter.coverage/100)))return null;
 return {n:valid.length,requested:n,hits:valid.filter(r=>r.hit).length,observations};
}
// Keep the full set of verified lines available for the threshold summary.
function ctPass(row,min){return Number.isFinite(row.hits)&&Number.isFinite(row.n)&&row.n>0&&row.hits/row.n+1e-10>=min;}
// Odds are a separate inclusive floor; never discard the unfiltered scan.
function ctParseOdds(value){
 const raw=String(value??'').trim();
 if(!/^\d+(?:[.,]\d{1,2})?$/.test(raw))return null;
 const n=Number(raw.replace(',','.'));
 return Number.isFinite(n)&&n>=1?n:null;
}
function ctPassOdds(row,minimum){return Number.isFinite(minimum)&&Number.isFinite(row.odds)&&row.odds>=minimum;}
function ctOddsLabel(minimum){return Number.isFinite(minimum)?minimum.toFixed(2).replace('.',','):'—';}
function ctOddsControl(prefix){
 return '<div><label for="'+prefix+'MinOdds">Minimalny kurs typu</label><input id="'+prefix+'MinOdds" type="text" inputmode="decimal" value="1,00" placeholder="np. 1,70" aria-describedby="'+prefix+'OddsHint" autocomplete="off"><small id="'+prefix+'OddsHint" role="status">Od 1,00 · razem z minimum trafień.</small></div>';
}
function ctReadOdds(prefix){
 const input=$(prefix+'MinOdds'),n=ctParseOdds(input.value);
 $(prefix+'OddsHint').textContent=n===null?'Podaj poprawny kurs od 1,00 (np. 1,70).':'Kurs '+ctOddsLabel(n)+' lub wyższy oraz wybrane minimum trafień.';
 return n;
}
function ctRestoreOdds(prefix,value=1){
 const n=value===null?null:ctParseOdds(value);
 $(prefix+'MinOdds').value=n===null?'':ctOddsLabel(n);
 return ctReadOdds(prefix);
}
function ctHitSummary(rows){
 const tiers=[10,20,30,40,50,60,70,80,90,100];
 return tiers.map(pct=>{
  const matching=rows.filter(r=>ctPass(r,pct/100));
  return {pct,count:matching.length,matches:new Set(matching.map(r=>(r.fixture.leagueId||'')+':'+r.fixture.id)).size};
 });
}
function ctHitPanel(rows,selected,loading,keepLast=false){
 const picked=rows.filter(r=>ctPass(r,selected));
 return '<div class="ct-coverage"><h3>Dostępne linie według trafień historycznych</h3><p class="muted">'+(loading?'Analiza w toku — na razie ': '')+picked.length+' z '+rows.length+(keepLast?' zachowanych linii':' zweryfikowanych linii')+' spełnia ustawione minimum. Dotknij procentu, aby zmienić filtr.</p><div class="ct-coverage-grid">'+ctHitSummary(rows).map(t=>'<button type="button" class="ct-coverage-tile" data-ct-hit="'+t.pct+'" aria-pressed="'+(t.pct===Math.round(selected*100))+'" '+(loading?'disabled':'')+'><span>'+t.pct+'%+</span><strong>'+t.count+'</strong><small>'+t.matches+' meczów</small></button>').join('')+'</div><small>'+(keepLast?'Obejmuje ostatni odczyt, także kursy nieaktualne. Aktualność podano osobno.':'Liczby dotyczą aktywnych kursów i wybranych filtrów historii. Wyższe progi zawierają mniej lub tyle samo linii.')+'</small></div>';
}
function ctLegFloor(legs){return legs.length?Math.min(...legs.map(r=>r.hits/r.n)):0;}
function ctTicketFloor(b){return '<p class="ct-ticket-floor">Najniższa trafialność historyczna w zestawie: <strong>'+Math.round(ctLegFloor(b.legs)*100)+'%</strong></p>';}
function ctControls(prefix,sport){
 const opts=(a)=>a.map(v=>'<option value="'+v+'">'+v+' min</option>').join('');
 return '<details class="ct-filter"><summary>Filtry zaawansowane</summary><div class="grid"><div><label>Miejsce występów</label><select id="'+prefix+'Venue"><option value="all">Wszystkie</option><option value="H">U siebie</option><option value="A">Na wyjeździe</option><option value="same">Jak w nadchodzącym meczu</option></select></div><div><label>Minimum minut zawodnika</label><select id="'+prefix+'Minutes"><option value="0">Bez ograniczeń</option>'+opts(sport==='nba'?[10,20,25,30,35]:sport==='hockey'?[5,10,15,20,25]:[15,30,45,60,75])+'</select></div><div><label>Pokrycie danych</label><select id="'+prefix+'Coverage"><option value="100">100% — pełna próba</option><option value="80">80% — dopuszczaj braki</option></select></div></div><small>Filtry minut dotyczą tylko zawodników. Brak danych nie jest zerem. Zmiana filtrów wymaga ponownego pobrania historii.</small></details><button class="ct-link" type="button" data-fi-go="couponTracker">Moja skuteczność →</button>';
}
function ctRead(prefix){return {venue:$(prefix+'Venue').value,minutes:Number($(prefix+'Minutes').value),coverage:Number($(prefix+'Coverage').value)};}
function ctDepth(n,f){return Math.min(60,Math.max(20,n*(f.venue==='all'?1:2)+(f.minutes?15:5)));}
const ctHistoryMaps=new Map();let ctHistoryScope='default';
function ctHistoryReset(scope){ctHistoryScope=scope;ctHistoryMaps.set(scope,[]);}
function ctHistory(samples){
 if(!samples?.length)return '';
 if(!ctHistoryMaps.has(ctHistoryScope))ctHistoryMaps.set(ctHistoryScope,[]);
 const rows=ctHistoryMaps.get(ctHistoryScope),id=rows.push(samples)-1;
 return '<details class="ct-history" data-ct-group="'+ctHistoryScope+'" data-ct-id="'+id+'"><summary>Historia i wyniki ostatnich występów</summary><div class="ct-history-content"></div></details>';
}
if(typeof document!=='undefined')document.addEventListener('toggle',e=>{
 const d=e.target;if(!d.open||!d.dataset?.ctGroup)return;
 const box=d.querySelector('.ct-history-content'),samples=ctHistoryMaps.get(d.dataset.ctGroup)?.[Number(d.dataset.ctId)];
 if(box&&!box.innerHTML&&samples)box.innerHTML=ctHistoryContent(samples);
},true);
function ctHistoryContent(samples){
 if(!samples?.length)return '';
 return samples.map(s=>{
 const nums=s.observations.filter(r=>typeof r.value==='number').map(r=>r.value);
 const avg=nums.length?nums.reduce((a,b)=>a+b,0)/nums.length:null;
 return '<p><strong>'+esc(s.label||'Historia')+'</strong> · '+s.hits+'/'+s.n+' trafień'+(avg!==null?' · śr. '+avg.toFixed(2).replace('.',','):'')+(s.n!==s.requested?' · próba niepełna ('+s.requested+' oczekiwanych)':'')+'</p>'+
 '<div class="ct-history-list">'+s.observations.map(r=>'<div class="ct-history-row"><div><strong>'+esc(r.opponent||'Mecz')+'</strong><small>'+esc(r.date||'')+(r.competition?' · '+esc(r.competition):'')+' · '+(r.venue==='H'?'Dom':r.venue==='A'?'Wyjazd':'—')+(Number.isFinite(r.minutes)?' · '+Number(r.minutes.toFixed(1))+' min':'')+'</small></div><b>'+esc(r.value??'—')+'</b><span class="'+(r.hit===true?'ct-good':r.hit===false?'ct-bad':'ct-muted')+'">'+(r.hit===true?'✓':r.hit===false?'✕':'—')+'</span></div>').join('')+'</div>';
 }).join('');
}
const ctStorage='fi-coupon-audit-v1';
function ctLoad(){try{const x=JSON.parse(localStorage.getItem(ctStorage)||'[]');return Array.isArray(x)?x:[];}catch{return [];}}
let ctStorageError=false;
function ctSave(rows){try{localStorage.setItem(ctStorage,JSON.stringify(rows));ctStorageError=false;return true;}catch{ctStorageError=true;return false;}}
function ctRecord(sport,legs,config){
 if(!legs.length)return 0;
 const rows=ctLoad(),seen=new Set(rows.map(r=>r.key));let changed=false,added=0;
 for(const c of legs){
  if(!nbcFresh(c)||!c.fixture.date||c.fixture.auditAvailable===false)continue;
  const f=c.fixture, key=JSON.stringify([sport,f.leagueId||'',String(f.id),c.playerId||'',c.stat,c.marketKey||c.stat,c.direction||c.side,c.threshold]);
  if(seen.has(key))continue;
  if(rows.length>=3000){ctStorageError=true;break;}
  seen.add(key);changed=true;added++;
  rows.push({key,sport,fixture:{id:String(f.id),leagueId:f.leagueId||'',date:f.date,kickoff:f.kickoff,home:f.home,away:f.away,league:f.league||'',homeId:String(f.homeId),awayId:String(f.awayId)},playerId:c.playerId||null,teamId:c.teamId?String(c.teamId):null,stat:c.stat,market:c.marketKey||c.stat,side:c.side||c.direction,threshold:c.threshold,label:sport==='nba'?c.player+' · '+nbcLegName(c):c.label,odds:c.odds,hits:c.hits,n:c.n,filters:config.filters||ctDefault,recordedAt:new Date().toISOString(),status:'pending'});
 }
 if(changed&&!ctSave(rows))return 0;
 return added;
}
function ctResultMatches(r,f){
 return !!(f&&String(f.id)===String(r.fixture.id)&&String(f.homeId)===String(r.fixture.homeId)&&String(f.awayId)===String(r.fixture.awayId)&&
  (!f.date||!r.fixture.date||f.date===r.fixture.date)&&(!Number.isFinite(f.kickoff)||!Number.isFinite(r.fixture.kickoff)||f.kickoff===r.fixture.kickoff));
}
function ctPendingReason(r,out,now=Date.now(),failed=false){
 const f=out?.fixture;
 if(r.fixture.kickoff*1000>now)return 'Mecz jeszcze się nie rozpoczął.';
 if(!out){if(failed)return 'Źródło nie zwróciło potwierdzonego wyniku.';return now<r.fixture.kickoff*1000+(r.sport==='football'?2:3)*3600000?'Mecz może jeszcze trwać.':'Oczekuje na sprawdzenie wyniku.';}
 if(!ctResultMatches(r,f))return 'Nie zgadza się identyfikator, termin lub uczestnicy meczu.';
 if(!f.finished)return /POSTPON|CANCEL|ABANDON|SUSPEND/i.test(f.status||f.statusName||'')?'Mecz przełożony, odwołany lub przerwany.':'Brak potwierdzonego końcowego wyniku.';
 if(!out.summaryAvailable)return 'Brak potwierdzonych szczegółów meczu.';
 if(r.playerId&&!out.players?.[r.teamId]?.[r.playerId]?.stats)return 'Niepotwierdzony występ lub brak statystyki zawodnika.';
 return 'Brak potwierdzonej wartości wybranej statystyki.';
}
function ctMatchCount(rows){return new Set(rows.map(r=>JSON.stringify([r.sport,r.fixture.leagueId||'',String(r.fixture.id)]))).size;}
function ctSettle(r,out){
 const f=out?.fixture;
 if(!out?.summaryAvailable||!f?.finished||!ctResultMatches(r,f))return null;
 let hit=null,value=null;
 if(r.playerId){
  const stats=out.players?.[r.teamId]?.[r.playerId]?.stats;
  if(!stats)return null;
  if(r.sport==='nba'){
   value=stats[r.stat]??(r.stat==='TO'?stats.TOV:undefined);
   if(Number.isInteger(value)&&value>=0)hit=r.side==='under'?value<=r.threshold:value>=r.threshold;
  }else{
   value=stats[r.market.slice(7)];hit=fcLineHit(value,{side:r.side,line:r.threshold});
  }
 }else if(r.sport==='tennis'){
  const e=tcEvaluate(out.tennis,{market:r.market,side:r.side,line:r.threshold},'home');hit=e.hit;value=e.value;
 }else if(r.sport==='hockey'){
  const q={market:r.market,side:r.side,line:r.threshold};
  const e=hcTeamEval({own:out.stats?.home,opp:out.stats?.away},q,'home');hit=e.hit;value=e.value;
 }else if(r.sport==='football'){
  const own={...out.stats?.home},opp={...out.stats?.away};
  if(f.score?.length===2){own.Goals=f.score[0];opp.Goals=f.score[1];}
  if(f.ht?.length===2&&f.score?.length===2){own['Goals 1H']=f.ht[0];opp['Goals 1H']=f.ht[1];own['Goals 2H']=f.score[0]-f.ht[0];opp['Goals 2H']=f.score[1]-f.ht[1];}
  const q={market:r.market,side:r.side,line:r.threshold};
  hit=fcTeamHit({own,opp},q,'home');value=fcTeamValue({own,opp},q,'home');
 }
 return typeof hit==='boolean'?{status:hit?'won':'lost',actual:value,checkedAt:new Date().toISOString()}:null;
}
// A daily report is based on the match date, not the date when it was checked.
function ctReportRows(rows,day,sport='all',league='all',stat='all'){
 return rows.filter(r=>r?.fixture&&(!day||r.fixture.date===day)&&(sport==='all'||r.sport===sport)&&(league==='all'||(r.fixture.leagueId||'nba')===league)&&(stat==='all'||r.stat===stat));
}
function ctReportCounts(rows){
 const won=rows.filter(r=>r.status==='won').length,lost=rows.filter(r=>r.status==='lost').length;
 return {won,lost,pending:rows.length-won-lost,rate:won+lost?Math.round(won/(won+lost)*100):null};
}
const ctSportName={nba:'Koszykówka',football:'Piłka nożna',hockey:'Hokej',tennis:'Tenis'};
function ctReportSport(r){return r.sport==='nba'?(r.fixture.leagueId==='euroleague'?'Euroliga':r.fixture.leagueId==='eurocup'?'EuroCup':'NBA'):ctSportName[r.sport]||r.sport;}
(function(){
 const root=$('couponTracker');if(!root)return;
 root.innerHTML='<div class="card ct-hero"><h2>Raport typów</h2><p class="muted">Tutaj liczymy zapisane typy ze wszystkich sportów, a nie wszystkie mecze z terminarza. Wyniki prognoz piłkarskich znajdziesz w zakładce obok.</p><div class="fi-report-filters"><div><label for="ctDate">Data meczu</label><input id="ctDate" type="date"></div><div><label for="ctPeriod">Zakres</label><select id="ctPeriod"><option value="day">Wybrany dzień</option><option value="all">Cała historia</option></select></div><div><label for="ctSport">Sport</label><select id="ctSport"><option value="all">Wszystkie</option><option value="nba">Koszykówka</option><option value="football">Piłka nożna</option><option value="hockey">Hokej</option><option value="tennis">Tenis</option></select></div><div><label for="ctLeague">Rozgrywki</label><select id="ctLeague"><option value="all">Wszystkie</option></select></div><div><label for="ctStat">Statystyka</label><select id="ctStat"><option value="all">Wszystkie</option></select></div></div><p id="ctMatchSummary" class="muted"></p><div id="ctMetrics" class="ct-metrics"></div><div class="actions"><button id="ctCheck" class="primary" type="button">Sprawdź wyniki</button><button id="ctExport" type="button">Eksport całej historii</button></div><p id="ctStatus" role="status" class="muted"></p><small>Historia tylko na tym urządzeniu. Weryfikacja podczas otwarcia aplikacji. Brak danych, niepotwierdzony występ lub nieukończony mecz pozostają nierozliczone.</small></div><div class="card"><h3>Według dyscypliny i rozgrywek</h3><div id="ctSports"></div></div><div class="card"><h3>Według statystyki</h3><div id="ctGroups"></div></div><div class="card"><h3>Historia</h3><div class="grid"><div><label>Wynik</label><select id="ctState"><option value="all">Wszystkie</option><option value="won">Trafione</option><option value="lost">Nietrafione</option><option value="pending">Nierozliczone</option></select></div></div><div id="ctList"></div><button id="ctMore" type="button">Pokaż więcej</button></div>';
 let busy=false,limit=40;
 const statLabel=r=>r.sport==='nba'?(nbcStatName[r.stat]||r.stat):r.sport==='hockey'?(hcCategories[r.stat]||r.stat):r.sport==='tennis'?(tcCategories[r.stat]||r.stat):(fcCategories[r.stat]||r.stat);
 function render(){
  const day=$('ctPeriod').value==='all'?'':($('ctDate').value||archiveToday()),sport=$('ctSport').value,rows=ctLoad(),base=ctReportRows(rows,day,sport);
  const fill=(id,options)=>{const sel=$(id),old=sel.value;const sig=JSON.stringify(options);if(sel.dataset.fiOptions!==sig){sel.replaceChildren(new Option('Wszystkie','all'),...options.map(([k,v])=>new Option(v,k)));sel.dataset.fiOptions=sig;if(options.some(([k])=>k===old))sel.value=old;}};
  fill('ctLeague',[...new Map(base.map(r=>[r.fixture.leagueId||'nba',r.fixture.league|| (r.sport==='nba'?ctReportSport(r):r.fixture.leagueId||'NBA')])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'pl')));
  const league=$('ctLeague').value;fill('ctStat',[...new Map(ctReportRows(base,'','all',league).map(r=>[r.stat,statLabel(r)])).entries()].sort((a,b)=>String(a[1]).localeCompare(String(b[1]),'pl')));
  const all=ctReportRows(base,'','all',league,$('ctStat').value),{won,lost,pending,rate}=ctReportCounts(all);
  $('ctMatchSummary').textContent=all.length+' zapisanych typów · '+ctMatchCount(all)+' różnych meczów.';
  $('ctMetrics').innerHTML=[['Skuteczność',rate===null?'—':rate+'%'],['Trafione',won],['Nietrafione',lost],['Nierozliczone',pending]].map(([l,v])=>'<div><small>'+l+'</small><strong>'+v+'</strong></div>').join('');
  const sports=new Map();for(const r of all){const k=ctReportSport(r);if(!sports.has(k))sports.set(k,[]);sports.get(k).push(r);}
  $('ctSports').innerHTML=[...sports].map(([k,v])=>{const x=ctReportCounts(v);return '<div class="ct-report-row"><strong>'+esc(k)+'</strong><span>'+(x.rate===null?'—':x.rate+'%')+' · '+x.won+'/'+(x.won+x.lost)+' · '+x.pending+' ocz.</span></div>';}).join('')||'<p class="muted">Brak zapisanych typów w tym zakresie.</p>';
  const groups=new Map();for(const r of all){const k=(r.sport==='nba'?((r.fixture.leagueId==='euroleague'?'Euroliga':r.fixture.leagueId==='eurocup'?'EuroCup':'NBA')+' · '):r.sport==='hockey'?'Hokej · ':r.sport==='tennis'?'Tenis · ':'Piłka · ')+statLabel(r),v=groups.get(k)||[0,0,0];v[r.status==='won'?0:r.status==='lost'?1:2]++;groups.set(k,v);}
  $('ctGroups').innerHTML=[...groups].map(([l,[w,b,p]])=>'<div class="ct-report-row"><strong>'+esc(l)+'</strong><span>'+(w+b?Math.round(w/(w+b)*100)+'%':'—')+' · '+w+'/'+(w+b)+' · '+p+' ocz.</span></div>').join('')||'<p class="muted">Brak zapisanych typów.</p>';
  const list=all.filter(r=>$('ctState').value==='all'||r.status===$('ctState').value).reverse();
  $('ctList').innerHTML=list.slice(0,limit).map(r=>'<div class="ct-report-row"><div><strong>'+esc(r.label)+'</strong><small>'+esc(r.fixture.date)+' · '+esc(r.fixture.home)+' – '+esc(r.fixture.away)+'</small><small>Historia '+r.hits+'/'+r.n+' · kurs '+r.odds.toFixed(2)+(r.actual!=null?' · wynik '+esc(r.actual):'')+'</small>'+(r.status==='pending'?'<small>'+esc(r.settlementReason||ctPendingReason(r,null))+'</small>':'')+'</div><span class="'+(r.status==='won'?'ct-good':r.status==='lost'?'ct-bad':'ct-muted')+'">'+(r.status==='won'?'Trafiony':r.status==='lost'?'Nietrafiony':'Oczekuje')+'</span></div>').join('')||'<p class="muted">Nie ma jeszcze typów w tej kategorii.</p>';
  $('ctMore').hidden=list.length<=limit;if(ctStorageError)$('ctStatus').textContent='Pamięć lokalna niedostępna lub pełna — wyeksportuj historię.';
 }
 async function check(){
  if(busy||document.hidden||['nbcStop','fcStop','hcStop','tcStop'].some(id=>$(id)&&!$(id).disabled))return;busy=true;$('ctCheck').disabled=true;render();
  try{
   const day=$('ctPeriod').value==='all'?'':$('ctDate').value;
   const pending=ctLoad().filter(r=>r.status==='pending'&&Date.now()>r.fixture.kickoff*1000+(r.sport==='football'?2:3)*3600000);
   const groups=new Map();for(const r of pending){const k=[r.sport,r.fixture.leagueId,r.fixture.id].join('|');if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
   const due=[...groups.values()].sort((a,b)=>(day?Number(b[0].fixture.date===day)-Number(a[0].fixture.date===day):0)||(a[0].lastAttempt||0)-(b[0].lastAttempt||0)).slice(0,15);
   for(const g of due){
    const r=g[0],f=r.fixture;let out=null,failed=false;
    try{out=await callApi(r.sport==='nba'?nbcEndpoint(nbcLeague(f),'coupon-result'):r.sport==='hockey'?'hockey/coupon-result':r.sport==='tennis'?'tennis/coupon-result':'football/coupon-result',{date:f.date,id:f.id,...(f.leagueId?{league:f.leagueId}:{}),...(['hockey','tennis'].includes(r.sport)?{home:f.home,away:f.away,homeId:f.homeId,awayId:f.awayId,kickoff:f.kickoff}:{})});}catch{failed=true;}
    const current=ctLoad(),keys=new Set(g.map(x=>x.key));for(const row of current)if(row.status==='pending'&&keys.has(row.key)){row.lastAttempt=Date.now();const settled=ctSettle(row,out);if(settled){Object.assign(row,settled);delete row.settlementReason;}else row.settlementReason=ctPendingReason(row,out,Date.now(),failed);}
    ctSave(current);
   }
   $('ctStatus').textContent='Ostatnie sprawdzenie: '+new Date().toLocaleString('pl-PL')+'. '+due.length+' meczów sprawdzonych.';
  }finally{busy=false;$('ctCheck').disabled=false;render();}
 }
 $('ctDate').value=archiveToday();$('ctDate').max=archiveToday();
 $('ctCheck').onclick=check;$('ctMore').onclick=()=>{limit+=40;render();};
 for(const id of ['ctDate','ctPeriod','ctSport','ctLeague','ctStat','ctState'])$(id).onchange=()=>{if(id==='ctDate')$('ctPeriod').value='day';$('ctDate').disabled=$('ctPeriod').value==='all';limit=40;render();};
 window.fiRenderReport=render;
 $('ctExport').onclick=()=>{const a=document.createElement('a'),u=URL.createObjectURL(new Blob([JSON.stringify(ctLoad(),null,2)],{type:'application/json'}));a.href=u;a.download='football-intelligence-historia.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 document.addEventListener('click',e=>{if(e.target.closest('[data-fi-go="couponTracker"],[data-tab="couponTracker"]')){render();check();}});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){render();check();}});
 setTimeout(()=>{render();check();},1200);setInterval(check,300000);
})();

/* Value for NBA and hockey: use the same net-EV convention as football.
   The estimate is the existing smoothed historical rate, not a calibrated forecast. */
const ctValueKinds=['positive','neutral','negative'];
const ctValueNames={positive:'Value dodatnie',neutral:'Value zerowe',negative:'Value ujemne'};
function ctValueMetrics(row,factor){
 if(!Number.isInteger(row.hits)||!Number.isInteger(row.n)||row.n<1||row.hits<0||row.hits>row.n||!Number.isFinite(row.odds)||row.odds<=1||!Number.isFinite(factor)||factor<=0||factor>1)return null;
 const p=(row.hits+1)/(row.n+2);
 return {p,fair:1/p,breakEven:1/(p*factor),implied:1/row.odds,ev:p*row.odds-1,net:p*row.odds*factor-1};
}
function ctValuePartition(rows,now,config,{factor,band,minPositive}){
 const result=Object.fromEntries(ctValueKinds.map(k=>[k,[]]));
 if(!config)return result;
 for(const row of rows){
  if(!nbcFresh(row,now)||!ctPass(row,config.hit)||!ctPassOdds(row,config.minOdds))continue;
  const m=ctValueMetrics(row,factor);if(!m)continue;
  const k=m.net>band+1e-12?'positive':m.net< -band-1e-12?'negative':'neutral';
  if(k==='positive'&&m.net+1e-12<minPositive)continue;
  result[k].push({row,m});
 }
 for(const k of ctValueKinds)result[k].sort((a,b)=>b.m.net-a.m.net||b.m.p-a.m.p||a.row.fixture.kickoff-b.row.fixture.kickoff);
 return result;
}
function ctValueMarkup(prefix,sport){
 const id=s=>prefix+'Value'+s;
 return '<div class="card sv-tabs" role="group" aria-label="Widok analizy"><button type="button" class="primary" id="'+id('Home')+'" aria-pressed="true">Kupony i lista</button><button type="button" id="'+id('Tab')+'" aria-pressed="false" aria-controls="'+id('Panel')+'">Value '+esc(sport)+'</button></div>'+
 '<div class="card sv-panel" id="'+id('Panel')+'" hidden><h2>Value '+esc(sport)+' · Superbet PL</h2><p class="muted">Przedmeczowe kursy zgodne z filtrami powyżej. Szansa szacunkowa z historii (trafienia + 1) / (próby + 2), nie gwarancja przyszłego wyniku.</p>'+
 '<div class="grid sv-controls"><div><label for="'+id('Factor')+'">Stawka mnożona przez kurs (%)</label><input id="'+id('Factor')+'" type="number" min="1" max="100" step="0.5" value="88"></div><div><label for="'+id('Min')+'">Min. value dodatnie (%)</label><input id="'+id('Min')+'" type="number" min="0" max="1000" step="0.5" value="0"></div><div><label for="'+id('Band')+'">Strefa zera (± p.p.)</label><input id="'+id('Band')+'" type="number" min="0" max="100" step="0.1" value="0.5"></div></div>'+
 '<div class="sv-tiles" role="group" aria-label="Kategoria Value">'+ctValueKinds.map(k=>'<button type="button" class="sv-tile sv-'+k+'" id="'+id(k)+'" aria-pressed="'+(k==='positive')+'"><strong>'+ctValueNames[k]+'</strong><span id="'+id(k+'Count')+'">0</span></button>').join('')+'</div>'+
 '<label for="'+id('Search')+'">Szukaj meczu, zawodnika lub rynku</label><input id="'+id('Search')+'" type="search" placeholder="np. punkty, gole, drużyna">'+
 '<p id="'+id('Status')+'" class="muted" role="status" aria-live="polite"></p><div id="'+id('Rows')+'"></div><div class="actions"><button type="button" id="'+id('More')+'" hidden>Pokaż kolejne 50</button></div></div>';
}
function ctValuePanel(prefix){
 const el=s=>$(prefix+'Value'+s),storageKey='fi-sports-value-v1-'+prefix;
 let rows=[],config=null,running=false,active=false,kind='positive',shown=50,lastSig='',search='';
 const defaults={Factor:88,Min:0,Band:0.5};
 let saved={};try{saved=JSON.parse(localStorage.getItem(storageKey)||'{}')||{};}catch{}
 active=saved.active===true;kind=ctValueKinds.includes(saved.kind)?saved.kind:'positive';
 for(const key of Object.keys(defaults))el(key).value=String(Number.isFinite(saved[key])?saved[key]:defaults[key]);
 function read(){
  const out={};for(const [key,lo,hi] of [['Factor',1,100],['Min',0,1000],['Band',0,100]]){const v=el(key).value;if(String(v).trim()===''||!Number.isFinite(Number(v))||Number(v)<lo||Number(v)>hi)return null;out[key]=Number(v);}return out;
 }
 function save(){try{const v=read();if(v)localStorage.setItem(storageKey,JSON.stringify({...v,active,kind}));}catch{}}
 function pressed(node,on){node.setAttribute?.('aria-pressed',String(on));}
 function visibility(){el('Panel').hidden=!active;pressed(el('Tab'),active);pressed(el('Home'),!active);el('Tab').className=active?'primary':'';el('Home').className=active?'':'primary';}
 const num=v=>v.toFixed(2).replace('.',','),pct=v=>num(v*100)+'%',signed=v=>(v>0?'+':'')+pct(v);
 function rowHtml({row:c,m}){
  const f=c.fixture,title=c.label||[c.player,nbcLegName(c)].filter(Boolean).join(' · '),when=new Date(c.fetchedAt).toLocaleTimeString('pl-PL',{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit'});
  const stats=[['Szansa szacunkowa',pct(m.p)],['Trafienia w historii',c.hits+'/'+c.n+' · '+pct(c.hits/c.n)],['Kurs modelowy',num(m.fair)],['Kurs rentowności',num(m.breakEven)],['Szansa z kursu',pct(m.implied)],['Value bez mnożnika',signed(m.ev)]];
  const sample=(c.samples||[]).length>1?'<p class="muted sv-samples">'+c.samples.map(s=>esc(s.label)+': '+s.hits+'/'+s.n).join(' · ')+' · użyto słabszej próby.</p>':'';
  return '<article class="sv-row"><p class="muted sv-match">'+esc(f.home)+' – '+esc(f.away)+' · '+esc(f.date||'')+' '+esc(f.time||'')+'</p><div class="sv-row-head"><strong>'+esc(title)+'</strong><div><small>Kurs Superbet</small><b>'+num(c.odds)+'</b></div></div><div class="sv-net sv-'+kind+'"><span>Value netto</span><strong>'+signed(m.net)+'</strong></div><div class="sv-metrics">'+stats.map(([name,value])=>'<div><small>'+name+'</small><b>'+value+'</b></div>').join('')+'</div>'+sample+'<p class="muted sv-source">'+esc(c.marketName||c.market||'')+' · '+esc(c.selection||'')+' · Odczyt '+esc(when)+' (PL)</p></article>';
 }
 function paint(force=false){
  const v=read(),now=Date.now(),buckets=v?ctValuePartition(rows,now,config,{factor:v.Factor/100,band:v.Band/100,minPositive:v.Min/100}):Object.fromEntries(ctValueKinds.map(k=>[k,[]]));
  const sig=JSON.stringify([v,config?.hit,config?.minOdds,config?.n,running,kind,shown,search,ctValueKinds.map(k=>buckets[k].map(({row:c})=>[c.fixture.kickoff,c.fixture.home,c.fixture.away,c.player,c.label,c.stat,c.threshold,c.direction,c.selection,c.odds,c.hits,c.n,c.fetchedAt]))]);
  if(!force&&sig===lastSig)return;lastSig=sig;
  for(const k of ctValueKinds){el(k+'Count').textContent=String(buckets[k].length);pressed(el(k),k===kind);}
  const q=search.trim().toLowerCase(),list=buckets[kind].filter(({row:c})=>!q||[c.fixture.home,c.fixture.away,c.player,c.label,c.market,c.marketName,c.selection,c.stat,c.label||nbcLegName(c)].filter(Boolean).join(' ').toLowerCase().includes(q));
  const total=ctValueKinds.reduce((n,k)=>n+buckets[k].length,0);
  el('Status').textContent=!v?'Uzupełnij prawidłowe ustawienia Value.':!config?'Uruchom analizę powyżej, aby zobaczyć Value.':(running?'Analiza trwa. ':'')+total+' aktualnych linii w kategoriach · '+ctValueNames[kind]+': '+list.length+' · min. '+Math.round(config.hit*100)+'% trafień · kurs od '+ctOddsLabel(config.minOdds)+'.'+(!total?' Brak aktualnych linii lub kursy wymagają odświeżenia.':'');
  if(active){el('Rows').innerHTML=list.slice(0,shown).map(rowHtml).join('')||'<p class="muted">Brak wyników w tej kategorii przy wybranych filtrach.</p>';el('More').hidden=list.length<=shown;}
 }
 for(const key of Object.keys(defaults))el(key).oninput=()=>{shown=50;save();paint(true);};
 for(const k of ctValueKinds)el(k).onclick=()=>{kind=k;shown=50;save();paint(true);};
 el('Search').oninput=()=>{search=el('Search').value;shown=50;paint(true);};el('More').onclick=()=>{shown+=50;paint(true);};
 el('Tab').onclick=()=>{active=true;visibility();save();paint(true);};el('Home').onclick=()=>{active=false;visibility();save();};
 visibility();paint(true);
 return {update(next,c,busy){rows=next;config=c;running=busy;paint();},clear(){rows=[];config=null;running=false;shown=50;paint(true);}};
}


// Status of the exact scan, independent of criteria selected for the ranked lines.
function ctDataSummary(fixtures,get,n,now=Date.now()){
 let histories=0,full=0,partialBoxes=0,fresh=0,seen=0,lastOdds=null,lastHistory=null;
 const sources=new Set();
 for(const f of fixtures){
  const it=get(f)||{},o=it.offer,d=it.analysis;
  const at=Date.parse(o?.fetchedAt);if(Number.isFinite(at)&&o?.matched){seen++;lastOdds=lastOdds===null?at:Math.max(lastOdds,at);}
  if(nbcOfferFresh(o,f,now))fresh++;
  if(!d)continue;histories++;
  const sides=Array.isArray(d.teams)?d.teams.map(t=>t.history||[]):[d.historyH||[],d.historyA||[]];
  const missing=sides.some(rows=>rows.some(r=>r.playerBoxComplete===false))||(Number.isFinite(d.requested)&&Number.isFinite(d.summaryCovered)&&d.summaryCovered<d.requested);
  if(missing)partialBoxes++;
  if(sides.length===2&&sides.every(rows=>rows.length>=n))full++;
  const fetched=Date.parse(d.fiHistoryFetchedAt);if(Number.isFinite(fetched))lastHistory=lastHistory===null?fetched:Math.max(lastHistory,fetched);
  if(d.provider||f.historySource)sources.add(d.provider||f.historySource);
 }
 return {total:fixtures.length,histories,full,partialBoxes,fresh,seen,lastOdds,lastHistory,sources:[...sources]};
}
function ctDataStatus(prefix,fixtures,get,n,running,now=Date.now()){
 const node=$(prefix+'DataStatus');if(!node)return;
 const q=ctDataSummary(fixtures,get,n,now),sig=JSON.stringify([q,running,n]);if(node.dataset.sig===sig)return;node.dataset.sig=sig;
 const time=x=>x===null?'Brak znacznika':new Date(x).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'});
 const state=running?'Pobieranie…':!q.total?'Brak nadchodzących meczów':q.histories===q.total&&q.full===q.total&&!q.partialBoxes&&q.fresh===q.total?'Dane meczowe pobrane':'Dane częściowe';
 node.innerHTML='<div class="fi-data-head"><strong>Status danych</strong><span class="'+(!running&&q.total&&q.fresh===q.total&&q.full===q.total&&!q.partialBoxes?'ct-good':'ct-muted')+'">'+state+'</span></div><div class="fi-data-grid"><div><small>Aktualne oferty</small><strong>'+q.fresh+'/'+q.total+'</strong><small>Superbet · '+time(q.lastOdds)+'</small></div><div><small>Historia co najmniej L'+n+'</small><strong>'+q.full+'/'+q.total+'</strong><small>Ostatnie pobranie · '+time(q.lastHistory)+'</small></div></div>'+(q.partialBoxes?'<small class="nbc-notice">'+q.partialBoxes+' meczów z brakami protokołów.</small>':'')+'<small>'+q.histories+' meczów z historią. '+(q.sources.length?'Źródło: '+esc(q.sources.join(' / '))+'. ':'')+'Pełna liczba meczów nie oznacza dostępności każdej statystyki. Kursy ważne przez 3 minuty.</small>';
}

function ctClearDataStatus(prefix){const el=$(prefix+'DataStatus');if(!el)return;delete el.dataset.sig;el.innerHTML='<div class="fi-data-head"><strong>Status danych</strong><span>Przed pobraniem</span></div><small>Uruchom analizę, aby sprawdzić aktualność i dostępność historii.</small>';}

/* A scan belongs to this tab, not its JavaScript timer. The server continues
   fetching while mobile Safari/Chrome suspends the tab. Never renew a quote's
   original timestamp just because its result has been downloaded. */
function fiBgKey(path,params){return JSON.stringify([path,Object.entries(params).map(([k,v])=>[k,String(v)]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0)]);}
function fiBgMessage(prefix,msg){const el=$(prefix+'Background');if(el)el.textContent=msg;}
const fiBgStorage=prefix=>'fi-background-scan-v1:'+prefix;
const fiBgFields=['League','Date','Range','N','Min','MinOdds','Stat','Venue','Minutes','Coverage'];
function fiBgRead(prefix){try{const x=JSON.parse(sessionStorage.getItem(fiBgStorage(prefix))||'null');return x&&/^[a-f0-9]{48}$/.test(x.token)&&Date.now()-x.created<57*60000?x:null;}catch{return null;}}
function fiBgClear(prefix,token){try{const x=fiBgRead(prefix);if(!x||x.token===token)sessionStorage.removeItem(fiBgStorage(prefix));}catch{}}
function fiBgRestore(prefix,start){
 const saved=fiBgRead(prefix);if(!saved||typeof fetch!=='function'||typeof crypto==='undefined')return;
 if(saved.plan?.date<archiveToday()){fiBgClear(prefix,saved.token);return;}
 // Restore settings from this tab only, including a dynamically discovered league.
 for(const field of fiBgFields){const el=$(prefix+field),v=saved.controls?.[field];if(!el||typeof v!=='string')continue;
  if(field==='League'&&el.options&&!Array.from(el.options).some(o=>o.value===v))el.add(new Option(v,v));
  el.value=v;
 }
 start();
}
async function fiBgOpen(prefix,plan){
 if(typeof fetch!=='function'||typeof crypto==='undefined'||typeof crypto.getRandomValues!=='function')return null;
 const saved=fiBgRead(prefix),resume=saved&&JSON.stringify(saved.plan)===JSON.stringify(plan);
 const token=resume?saved.token:Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
 const controls={};for(const field of fiBgFields){const el=$(prefix+field);if(el)controls[field]=String(el.value);}
 try{sessionStorage.setItem(fiBgStorage(prefix),JSON.stringify({token,plan,controls,created:resume?saved.created:Date.now()}));}catch{}
 const post=async(path,data)=>{const r=await fetch('/api/background-scan/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store'});const d=await r.json();if(!r.ok)throw Error(d.error||'Błąd serwera.');return d;};
 fiBgMessage(prefix,resume?'Skan w tle: odzyskiwanie postępu…':'Uruchamianie skanu na serwerze…');
 let state='queued',cursor=0,stopped=false,lost=false,failed=false,more=false,lastMessage='',errors=0;
 const entries=new Map();
 try{const d=await post('start',{token,plan});state=d.state;lastMessage=d.message;}catch(e){
  fiBgClear(prefix,token);fiBgMessage(prefix,'Skan w tle niedostępny: '+e.message+' Analiza w aktywnej aplikacji.');return null;
 }
 fiBgMessage(prefix,'Skan w tle uruchomiony — możesz przełączyć aplikację.');
 function report(d){state=d.state;more=!!d.more;lastMessage=d.message||'';errors=d.errors||0;fiBgMessage(prefix,'Skan w tle: '+(d.total?d.processed+'/'+d.total+' meczów · ':'')+lastMessage);}
 async function poll(){
  const r=await fetch('/api/background-scan/status?'+new URLSearchParams({token,cursor}),{cache:'no-store'});
  if(r.status===404){lost=true;fiBgMessage(prefix,'Skan na serwerze wygasł. Wznawiam pobieranie w aplikacji.');return;}
  if(!r.ok)throw Error('HTTP '+r.status);
  const d=await r.json();if(!Array.isArray(d.entries)||!Number.isInteger(d.cursor)||d.cursor<cursor)throw Error('Niekompletny postęp.');
  for(const entry of d.entries)entries.set(entry.key,entry);
  cursor=d.cursor;report(d);
 }
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function get(path,params){
  const key=fiBgKey(path,params);
  // Always make at least one status request, even when reattaching to a job
  // that already finished before the tab resumed.
  while(!stopped&&!lost){
   if(entries.has(key)){const e=entries.get(key);entries.delete(key);if(e.error)throw Error(e.error);return e.data;}
   if(cursor>0&&!more&&!['queued','running'].includes(state))break;
   try{await poll();failed=false;}catch(e){
    if(failed){lost=true;fiBgMessage(prefix,'Brak kontaktu ze skanem na serwerze. Wznawiam pobieranie w aplikacji.');break;}
    failed=true;await wait(2500);continue;
   }
   if(!entries.has(key)&&!more&&['queued','running'].includes(state))await wait(1200);
   else if(!entries.has(key)&&!more&&!['queued','running'].includes(state))break;
  }
  if(stopped)throw Error('Przerwano skan.');
  return callApi(path,params);
 }
 return {get,finish(){
   fiBgClear(prefix,token);entries.clear();
   if(lost)return;
   if(state==='partial'||state==='cancelled'||errors)fiBgMessage(prefix,'Skan w tle: '+lastMessage+' Kursy są sprawdzane ponownie po powrocie.');
   else fiBgMessage(prefix,'Pobrano dane ze skanu w tle. Aktualność kursów jest sprawdzana ponownie.');
   if(['queued','running'].includes(state))post('cancel',{token}).catch(()=>{});
  },cancel(){
   stopped=true;entries.clear();fiBgClear(prefix,token);fiBgMessage(prefix,'Skan w tle przerwany.');post('cancel',{token}).catch(()=>{});
  }};
}
