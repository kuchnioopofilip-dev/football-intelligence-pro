/* NBA and European basketball, verified Superbet quotes. */
const nbcLeagues={nba:'NBA',euroleague:'Euroliga',eurocup:'EuroCup',all:'Wszystkie rozgrywki'};
function nbcLeague(f){return ['euroleague','eurocup'].includes(f?.leagueId)?f.leagueId:'nba';}
function nbcEndpoint(league,suffix){return (league==='nba'?'nba/':'eurobasket/')+suffix;}
function nbcParams(f,extra={}){const league=nbcLeague(f);return {date:f.date,id:f.id,...(league==='nba'?{}:{league}),...extra};}
function nbcEuroForm(games,get,n,filters){
 if(!games.length)return '';
 const avg=(rows,k)=>rows.length?(rows.reduce((v,r)=>v+r[k],0)/rows.length).toFixed(1).replace('.',','):'—';
 return '<div class="card"><h2>Forma drużyn europejskich</h2><p class="muted">Ostatnie L'+n+' meczów tych samych rozgrywek · oficjalne EuroLeague Basketball. Bez meczów krajowych; brak historii nie oznacza zera.</p>'+games.map(f=>{
  const item=get(f)||{},history=item.analysis;
  return '<details class="nbc-match"><summary><span class="nbc-match-title">'+esc(f.home)+' – '+esc(f.away)+'</span><span class="nbc-match-meta">'+esc(nbcLeagues[nbcLeague(f)])+' · '+esc(f.date)+' · '+esc(f.time)+'</span></summary><div class="nbc-match-content">'+(history?history.teams.map(t=>{
   const rows=ctRows(t.history,n,filters,false,String(t.id)===String(f.homeId)?'home':'away').filter(r=>Number.isFinite(r.pf)&&Number.isFinite(r.pa));
   return '<div class="nbc-leg"><strong>'+esc(t.name)+'</strong><p>Wygrane: '+rows.filter(r=>r.pf>r.pa).length+'/'+rows.length+' · Śr. pkt: '+avg(rows,'pf')+' · Stracone: '+avg(rows,'pa')+'</p>'+rows.map(r=>'<small>'+esc(r.date)+' · '+esc(r.opponent)+' · '+(r.venue==='H'?'Dom':'Wyjazd')+' · '+r.pf+':'+r.pa+'</small>').join('')+(rows.length<n?'<small>Niepełna próba.</small>':'')+'</div>';
  }).join('')+(history.warnings||[]).map(w=>'<p class="nbc-notice">'+esc(w)+'</p>').join(''):'<p class="muted">'+esc(item.historyStatus||'Oczekuje na historię.')+'</p>')+'</div></details>';
 }).join('')+'</div>';
}

const nbcStats=['PTS','REB','AST','3PTMade','3PTAttempted','FGMade','FGAttempted','FTMade','FTAttempted','2PTMade','2PTAttempted','PF','DD','TD','TO','STL','BLK','PR','PA','RA','PRA'];
const nbcLabel={PTS:'punktów',REB:'zbiórek',AST:'asyst','3PTMade':'trafionych trójek','3PTAttempted':'prób za trzy',FGMade:'trafień z gry',FGAttempted:'rzutów z gry',FTMade:'trafionych wolnych',FTAttempted:'prób rzutów wolnych','2PTMade':'trafionych rzutów za dwa','2PTAttempted':'prób za dwa',PF:'fauli',DD:'double-double',TD:'triple-double',TO:'strat',STL:'przechwytów',BLK:'bloków',PR:'punktów + zbiórek',PA:'punktów + asyst',RA:'zbiórek + asyst',PRA:'punktów + zbiórek + asyst'};
const nbcStatName={PTS:'Punkty',REB:'Zbiórki',AST:'Asysty','3PTMade':'Trafione trójki','3PTAttempted':'Rzuty za trzy (próby)',FGMade:'Trafienia z gry',FGAttempted:'Rzuty z gry (próby)',FTMade:'Trafione rzuty wolne',FTAttempted:'Rzuty wolne (próby)','2PTMade':'Trafione rzuty za dwa','2PTAttempted':'Rzuty za dwa (próby)',PF:'Faule',DD:'Double-double',TD:'Triple-double',TO:'Straty',STL:'Przechwyty',BLK:'Bloki',PR:'Punkty + zbiórki',PA:'Punkty + asysty',RA:'Zbiórki + asysty',PRA:'Punkty + zbiórki + asysty'};
const nbcLadders={PTS:[5,10,15,20,25,30,35,40,45,50],REB:[3,5,7,10,12,15,20],AST:[3,5,7,10,12,15,20],'3PTMade':[1,2,3,4,5,6,7],'3PTAttempted':[3,5,7,10],FGMade:[3,5,7,10],FGAttempted:[5,10,15,20,25],FTMade:[1,2,3,5,7,10],FTAttempted:[1,2,3,5,7,10],'2PTMade':[1,3,5,7,10],'2PTAttempted':[3,5,7,10,15],PF:[1,2,3,4,5],DD:[1],TD:[1],TO:[1,2,3,4,5],STL:[1,2,3],BLK:[1,2,3],PR:[10,15,20,25,30,35,40,45,50],PA:[10,15,20,25,30,35,40,45,50],RA:[5,7,10,12,15,20,25],PRA:[15,20,25,30,35,40,45,50,55,60]};
function nbcNorm(s){return String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/ł/g,'l').replace(/[^a-z0-9]+/g,' ').trim();}
function nbcPlayerName(s){
 const parts=String(s??'').split(',');
 return nbcNorm(parts.length===2&&parts.every(x=>x.trim())?parts[1]+' '+parts[0]:s);
}
function nbcPlayerRows(p,n,key){
 const rows=(Array.isArray(p?.history)?p.history:[]).slice(0,n);
 const values=rows.map(r=>r.stats?.[key]??(key==='TO'?r.stats?.TOV:undefined)).filter(v=>Number.isFinite(v)&&v>=0&&Number.isInteger(v));
 const mean=values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
 return {values,n:values.length,mean};
}
function nbcUpcoming(f,now=Date.now()){
 return !!f&&Number.isFinite(f.kickoff)&&f.kickoff*1000>now&&!f.finished&&(!f.state||f.state==='pre')&&!/live|in.progress|postpon|cancel|suspend|final|complete|halftime|end/i.test(f.statusName||f.status||'');
}
function nbcDateRange(start,count,today){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||start<today||![1,3,7].includes(count))return [];
 const last=archiveDateShift(today,7);
 return Array.from({length:count},(_,i)=>archiveDateShift(start,i)).filter(d=>d<=last);
}
function nbcUniqueFixtures(schedules,now=Date.now()){
 const unique=new Map();
 for(const schedule of schedules)for(const f of schedule.matches||[])if(f.date===schedule.date&&nbcUpcoming(f,now)&&f.id!=null)unique.set(String(f.id),f);
 return [...unique.values()].sort((a,b)=>a.kickoff-b.kickoff);
}
function nbcLegName(c){const name=nbcLabel[c.stat]||c.stat;return ['DD','TD'].includes(c.stat)?name+' — '+(c.direction==='under'?'nie':'tak'):(c.direction==='under'?'maks. '+c.threshold:c.threshold+'+')+' '+name;}
function nbcCandidate(p,team,f,stat,threshold,n,quote,minHit,filters=ctDefault){
 const direction=quote?.direction||'over';
 if(!p?.inRoster||!team?.rosterAvailable||!nbcStats.includes(stat)||!Number.isInteger(threshold)||threshold<0||!['over','under'].includes(direction)||(threshold===0&&direction==='over'))return null;
 const side=String(team.id)===String(f.homeId)?'home':'away';
 p={...p,history:ctSafePlayerHistory(p.history,team.history,filters,side)};
 const sample=ctSample(p.history,n,r=>{const value=r.stats?.[stat]??(stat==='TO'?r.stats?.TOV:undefined);return {value,hit:Number.isInteger(value)&&value>=0?(direction==='under'?value<=threshold:value>=threshold):null};},filters,true,side);
 if(!sample)return null;
 const chosen=nbcPlayerRows({history:ctRows(p.history,n,filters,true,side)},n,stat),hits=sample.hits;
 if(hits/chosen.n+1e-10<minHit)return null;
 const a=nbcPlayerRows({history:ctRows(p.history,5,filters,true,side)},5,stat),b=nbcPlayerRows({history:ctRows(p.history,10,filters,true,side)},10,stat);
 return {fixture:f,player:String(p.name),playerId:String(p.id),stat,threshold,direction,line:quote?.line??null,mean:chosen.mean,n:chosen.n,hits,p:(hits+1)/(chosen.n+2),l5:a.mean,l10:b.mean,n5:a.n,n10:b.n,team:team.name,teamId:String(team.id),samples:[{...sample,label:p.name}],odds:quote?.price??null,market:quote?.market??null,marketId:quote?.marketId??null,selection:quote?.selection??null,fetchedAt:quote?.fetchedAt??null,offerKickoff:quote?.offerKickoff??null};
}
function nbcCollect(d,offer,n,minHit,now=Date.now(),filters=ctDefault){
 const f=d?.fixture;if(!nbcUpcoming(f,now)||!Array.isArray(d.teams))return {verified:[],stats:[]};
 const verified=[],stats=[],all=[];
 if(nbcLeague(f)!=='nba'&&d.summaryCovered<d.requested&&d.teams.some(t=>t.history?.some(r=>typeof r.playerBoxComplete!=='boolean')))return {verified,stats};
 for(const t of d.teams)for(const p of t.players||[]){if(p.inRoster&&t.rosterAvailable)all.push({t,p,side:String(t.id)===String(f.homeId)?'1':String(t.id)===String(f.awayId)?'2':null});}
 // Read-only statistical fallback: highest historical-average milestone, no price.
 for(const {t,p} of all)for(const stat of nbcStats){
  const avg=nbcPlayerRows(p,n,stat).mean;if(avg===null)continue;
  const lines=nbcLadders[stat].filter(x=>x<=avg).reverse();
  const c=lines.map(k=>nbcCandidate(p,t,f,stat,k,n,null,minHit,filters)).find(Boolean);if(c)stats.push(c);
 }
 if(!nbcOfferFresh(offer,f,now))return {verified,stats};
 const map=new Map();
 for(const q of offer.quotes||[]){
  if(!Number.isFinite(q.price)||q.price<=1||q.price>10000||!nbcStats.includes(q.stat))continue;
  const matches=all.filter(x=>x.side&&nbcPlayerName(x.p.name)===nbcPlayerName(q.player)&&(!q.teamSide||q.teamSide===x.side));
  if(matches.length!==1)continue;
  const {p,t}=matches[0];
  const c=nbcCandidate(p,t,f,q.stat,q.threshold,n,{...q,fetchedAt:offer.fetchedAt,offerKickoff:offer.offerKickoff},minHit,filters);
  if(!c)continue;
  const id=[c.playerId,c.stat,c.direction,c.threshold,c.marketId,c.market,c.selection].join('|');
  map.set(id,map.has(id)?null:c);
 }
 for(const v of map.values())if(v)verified.push(v);
 return {verified,stats};
}
// Past observations can still be browsed after the quote expires. Never use
// those observations as a current offer or in an active coupon.
function nbcKnown(c,now=Date.now()){const at=Date.parse(c.fetchedAt);return Number.isFinite(c.odds)&&c.odds>1&&Number.isFinite(at)&&at<=now+60000&&!c.live&&Number.isFinite(c.offerKickoff)&&c.offerKickoff*1000>now&&Math.abs(c.offerKickoff-c.fixture.kickoff)<=900&&nbcUpcoming(c.fixture,now);}
function nbcFresh(c,now=Date.now()){return nbcKnown(c,now)&&!c.unconfirmed&&now-Date.parse(c.fetchedAt)<=180000;}
// One ordinary AKO quote per distinct fixture. ALL rows passing the
// selected minimum compete by price. Do not silently raise the minimum or
// trade a higher attainable total for a higher historical percentage.
function nbcGroupRows(rows){
 const grouped=new Map();
 for(const c of rows){const key=String(c.fixture.id);if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(c);}
 return grouped;
}
function nbcRate(c){return Number.isFinite(c.hits)&&Number.isFinite(c.n)&&c.n>0?c.hits/c.n:0;}
// The same nearest-price search is used for BOTH 2.00 and 3.00.
// Seed with every valid single, then consider ordinary AKO combinations
// with at most one selection from each distinct match. No range-based
// rejection: a non-empty eligible pool must produce a result for each target.
function nbcBuild(rows,target,now=Date.now()){
 const grouped=nbcGroupRows(rows.filter(c=>nbcFresh(c,now)));
 if(!grouped.size||!Number.isFinite(target)||target<=1)return null;
 const quality=r=>Number.isFinite(r.p)&&r.p>0?Math.log(Math.min(1,r.p)):Math.log(.000001);
 const epsilon=1e-10,scale=2000;
 let best=null,bestDist=Infinity;
 function consider(odds,q,count,prev,leg){
  const dist=Math.abs(odds-target);
  if(!best||dist<bestDist-epsilon||(Math.abs(dist-bestDist)<=epsilon&&(q>best.quality+epsilon||Math.abs(q-best.quality)<=epsilon&&count<best.count))){
   best={odds,quality:q,count,prev,leg};bestDist=dist;
  }
 }
 for(const group of grouped.values())for(const r of group)consider(r.odds,quality(r),1,null,r);
 // A product above the best known distance can never be improved by
 // multiplying additional odds (>1). Keep only partial products below
 // target, bucketed to 0.0005 for bounded work on a full day's football offer.
 const initial={odds:1,quality:0,count:0,prev:null,leg:null};
 let states=new Map([[scale,initial]]);
 for(const group of grouped.values()){
  const byPrice=new Map();
  for(const r of group){
   const old=byPrice.get(r.odds);
   if(!old||quality(r)>quality(old))byPrice.set(r.odds,r);
  }
  const opts=[...byPrice.values()].sort((a,b)=>a.odds-b.odds).map(r=>({r,q:quality(r)}));
  const next=new Map(states);
  for(const st of states.values())for(const {r,q} of opts){
   const odds=st.odds*r.odds;
   if(odds>target+bestDist+epsilon)break;
   const score=st.quality+q,count=st.count+1;
   consider(odds,score,count,st,r);
   if(odds>=target-epsilon)continue;
   const k=Math.round(odds*scale),old=next.get(k);
   if(!old||score>old.quality+epsilon||(Math.abs(score-old.quality)<=epsilon&&odds>old.odds)){
    next.set(k,{odds,quality:score,count,prev:st,leg:r});
   }
  }
  states=next;
 }
 const legs=[];for(let s=best;s?.leg;s=s.prev)legs.push(s.leg);legs.reverse();
 const odds=legs.reduce((a,r)=>a*r.odds,1);
 return {legs,odds,nearTarget:odds>=target*.90-epsilon&&odds<=target*1.12+epsilon};
}
// The user-selected minimum is the only historical-rate cutoff.
function nbcBuildFiltered(rows,target,now=Date.now(),minimum=0.6){
 return nbcBuild(rows.filter(r=>ctPass(r,minimum)&&nbcFresh(r,now)),target,now);
}
// Rank every eligible, fresh line by historical hit rate, highest first.
function nbcAllEligible(rows,minimum,now,keepLast=false){
 return rows.filter(r=>ctPass(r,minimum)&&(keepLast?nbcKnown(r,now):nbcFresh(r,now))).slice().sort((a,b)=>nbcRate(b)-nbcRate(a)||b.odds-a.odds);
}
// Top-level <section> elements are reserved for app views and hidden unless active.
function nbcAllLinesJump(rows,prefix='nbc'){
 return '<button type="button" class="nbc-rank-jump primary" data-rank-jump aria-controls="'+prefix+'AllLines">Zobacz wszystkie typy ('+rows.length+') ↓</button>';
}
// A local search changes only the ranking display, never the statistical filter or coupons.
const fiRankQueries={nbc:'',fc:'',hc:''};
function nbcRankMatches(rows,query){
 const tokens=nbcNorm(query).split(' ').filter(Boolean);
 if(!tokens.length)return rows;
 return rows.filter(c=>{const haystack=nbcNorm([c.label,c.player,c.team,c.market,c.selection,c.stat,nbcLabel[c.stat],nbcStatName[c.stat],c.fixture.home,c.fixture.away,c.fixture.league,c.fixture.historyScope,c.label||nbcLegName(c)].join(' '));return tokens.every(t=>haystack.includes(t));});
}
function nbcRankFocus(prefix){const active=document.activeElement;return active?.id===prefix+'RankSearch'?{start:active.selectionStart,end:active.selectionEnd}:null;}
function nbcRankRestoreFocus(prefix,saved){const input=$(prefix+'RankSearch');if(saved&&input){input.focus({preventScroll:true});input.setSelectionRange(saved.start,saved.end);}}
function nbcAllLinesSummary(rows,minimum,prefix='nbc',keepLast=false,minOdds=1){
 return '<div class="nbc-all-lines" role="region" aria-labelledby="'+prefix+'AllLinesHeading" tabindex="-1" id="'+prefix+'AllLines"><h3 id="'+prefix+'AllLinesHeading">Wszystkie typy od '+Math.round(minimum*100)+'% ('+rows.length+')</h3><p class="muted">Od najwyższej trafialności historycznej do wybranego minimum. Kurs od '+ctOddsLabel(minOdds)+'.'+(keepLast?' Kursy niepotwierdzone pozostają na liście jako ostatni odczyt.':'')+'</p><div class="fi-rank-search"><label for="'+prefix+'RankSearch">Szukaj na liście typów</label><input id="'+prefix+'RankSearch" type="search" value="'+esc(fiRankQueries[prefix]||'')+'" placeholder="Zawodnik, drużyna, statystyka" autocomplete="off" aria-controls="'+prefix+'AllLinesRows"></div><p id="'+prefix+'RankCount" class="muted fi-rank-count" role="status"></p><div id="'+prefix+'AllLinesRows"></div><button id="'+prefix+'AllMore" type="button" class="ct-link" hidden>Pokaż kolejne</button></div>';
}
function nbcRankPageForQuery(rows,shown,minimum,now,prefix,keepLast=false){
 const filtered=nbcRankMatches(rows,fiRankQueries[prefix]);
 const box=$(prefix+'AllLinesRows'),count=$(prefix+'RankCount');
 if(shown===0&&box){box.innerHTML='';if(!filtered.length)box.innerHTML='<p class="muted">'+(rows.length?'Brak wyników wyszukiwania. Wyczyść pole, aby wrócić do pełnej listy.':'Brak typów spełniających jednocześnie minimum trafień i kursu.')+'</p>';}
 if(count)count.textContent=fiRankQueries[prefix]?filtered.length+' z '+rows.length+' typów':'Dostępne typy: '+rows.length;
 return nbcRankPage(filtered,shown,minimum,now,prefix,keepLast);
}
function nbcJumpToRank(prefix='nbc'){
 const list=$(prefix+'AllLines');if(!list)return;
 list.focus({preventScroll:true});list.scrollIntoView({block:'start',behavior:'smooth'});
}
function nbcRankKey(c){return JSON.stringify([c.fixture.leagueId||'',c.fixture.id,c.playerId,c.stat,c.direction||c.side,c.threshold,c.marketId,c.selection]);}
function nbcRankPage(rows,shown,minimum,now,prefix='nbc',keepLast=false){
 const box=$(prefix+'AllLinesRows'),button=$(prefix+'AllMore');if(!box||!button)return shown;
 const next=rows.slice(shown,shown+40).filter(c=>(keepLast?nbcKnown(c,now):nbcFresh(c,now))&&ctPass(c,minimum));
 box.insertAdjacentHTML('beforeend',next.map(c=>{const current=nbcFresh(c,now);return '<div class="nbc-all-line" data-rank-key="'+esc(nbcRankKey(c))+'"><div><strong>'+esc(c.label||c.player+' · '+nbcLegName(c))+'</strong><small>'+esc(c.fixture.home)+' – '+esc(c.fixture.away)+(c.fixture.date?' · '+esc(c.fixture.date):'')+'</small>'+(c.fixture.historySource?'<small>'+esc(c.fixture.historySource)+' · '+esc(c.fixture.historyScope||'historia ligowa')+'</small>':'')+'<small>'+c.hits+'/'+c.n+' · <b class="nbc-rank-rate">'+Math.round(nbcRate(c)*100)+'%</b> '+(c.samples?.length>1?'minimum z obu prób':'trafień')+'</small>'+(!current?'<small class="nbc-notice">Ostatni odczyt · kurs nieaktualny</small>':'')+(typeof fiRankActions==='function'?fiRankActions(c,prefix,current):'')+'</div><b class="nbc-price"'+(!current?' title="Kurs niepotwierdzony" style="opacity:.65"':'')+'>'+c.odds.toFixed(2).replace('.',',')+'</b></div>';}).join(''));
 shown=Math.min(shown+40,rows.length);button.hidden=shown>=rows.length;button.textContent='Pokaż kolejne ('+(rows.length-shown)+')';return shown;
}
function nbcOfferFresh(offer,f,now=Date.now()){
 const at=Date.parse(offer?.fetchedAt);return !!offer?.matched&&Number.isFinite(at)&&at<=now+60000&&now-at<=180000&&!offer.live&&Number.isFinite(offer.offerKickoff)&&offer.offerKickoff*1000>now&&Math.abs(offer.offerKickoff-f.kickoff)<=900&&nbcUpcoming(f,now);
}
function nbcGroupOffer(offer,stat='all',search=''){
 const query=nbcNorm(search);
 return (Array.isArray(offer?.markets)?offer.markets:[]).filter(m=>stat==='all'||m.stat===stat).map(m=>{
  if(!query||nbcNorm(m.name).includes(query))return m;
  return {...m,odds:(m.odds||[]).filter(q=>nbcNorm(q.selection+' '+Object.values(q.details||{}).join(' ')).includes(query))};
 }).filter(m=>Array.isArray(m.odds)&&m.odds.length);
}
(function(){
 const root=$('nbaCoupons');if(!root)return;
 root.innerHTML='<div class="card nbc-head"><h2>Kupony koszykówki</h2><p class="muted">Wybierz statystykę i minimalny odsetek trafień. Wyłącznie aktualne kursy Superbet na mecze przed rozpoczęciem.</p><div class="grid"><div><label for="nbcLeague">Rozgrywki</label><select id="nbcLeague"><option value="nba">NBA</option><option value="euroleague">Euroliga</option><option value="eurocup">EuroCup</option><option value="all">Wszystkie trzy</option></select></div><div><label for="nbcDate">Data od (Polska)</label><input id="nbcDate" type="date"></div><div><label for="nbcRange">Zakres meczów</label><select id="nbcRange"><option value="1">Tylko wybrany dzień</option><option value="3">3 dni od daty</option><option value="7">7 dni od daty</option></select></div><div><label>Ostatnie występy</label><select id="nbcN"><option value="5">5</option><option value="10" selected>10</option><option value="15">15</option><option value="20">20</option><option value="25">25</option><option value="30">30</option></select></div><div><label>Minimum trafień historycznych (%)</label><select id="nbcMin"><option value="10">10%</option><option value="20">20%</option><option value="30">30%</option><option value="40">40%</option><option value="50">50%</option><option value="60" selected>60%</option><option value="70">70%</option><option value="80">80%</option><option value="90">90%</option><option value="100">100%</option></select></div>'+ctOddsControl('nbc')+'<div><label for="nbcStat">Rodzaj statystyki zawodnika</label><select id="nbcStat"><option value="all">Wszystkie statystyki</option>'+nbcStats.map(k=>'<option value="'+k+'">'+esc(nbcStatName[k]||nbcLabel[k])+'</option>').join('')+'</select></div></div>'+ctControls('nbc','nba')+'<div class="actions"><button id="nbcStart" class="primary" type="button">Pobierz mecze i generuj</button><button id="nbcRefresh" type="button" disabled>Odśwież kursy i brakujące dane</button><button id="nbcStop" type="button" disabled>Przerwij</button></div><progress id="nbcProgress" value="0" max="1"></progress><p id="nbcBackground" class="muted" role="status">Skan w tle: możesz przełączyć aplikację po rozpoczęciu.</p><p id="nbcStatus" class="muted" role="status" aria-live="polite">Wybierz datę i zakres, a następnie uruchom analizę.</p></div>'+ctValueMarkup('nbc','koszykówki')+'<div id="nbcDataStatus" class="card fi-data-status"><div class="fi-data-head"><strong>Status danych</strong><span>Przed pobraniem</span></div><small>Uruchom analizę, aby sprawdzić aktualność i dostępność historii.</small></div><div id="nbcCards"></div><div id="nbcEuroForm"></div><div id="nbcNavigator" class="card" hidden><h2>Mecze NBA</h2><div class="nbc-segment" role="group" aria-label="Widok kursów"><button data-nbc-mode="filtered" aria-pressed="true" type="button">Spełniające filtr</button><button data-nbc-mode="offer" aria-pressed="false" type="button">Pełna oferta</button><button data-nbc-mode="stats" aria-pressed="false" type="button">Średnie</button></div><div class="grid"><div><label>Mecz</label><select id="nbcMatch"><option value="all">Wszystkie mecze</option></select></div><div><label>Szukaj zawodnika lub rynku</label><input id="nbcSearch" type="search" placeholder="np. Jokić, punkty"></div></div><p id="nbcTotals" class="muted"></p><div id="nbcCandidates"></div></div>';
 const valueView=ctValuePanel('nbc');
 const style=document.createElement('style');style.textContent=`
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-head{background:linear-gradient(125deg,#282138,#191824);border-color:#4b4066}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) progress{width:100%;height:8px;accent-color:#b4a5ff;margin:8px 0}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-card{min-width:0;border:1px solid #49405f;background:#201d2b;border-radius:16px;padding:15px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-card h3{margin:0 0 6px;font-size:17px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-card .nbc-odds{font-size:30px;font-weight:800;letter-spacing:-.03em;color:#cec3ff}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-leg{padding:10px 0;border-top:1px solid #40394c;overflow-wrap:anywhere}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-leg-title{display:flex;justify-content:space-between;align-items:start;gap:8px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-leg-title strong{font-size:14px;min-width:0}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-price{font-weight:750;color:#c6b8ff;white-space:nowrap;align-self:start}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-leg small{display:block;color:#b9b0cc;font-size:11px;line-height:1.45;margin:4px 0}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-hit{display:flex;align-items:center;gap:8px;margin:6px 0}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-hit>span:first-child{height:5px;border-radius:8px;background:#51465e;flex:1;overflow:hidden}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-hit i{display:block;height:100%;border-radius:8px;background:#91deb9}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-hit>span:last-child{font-size:11px;color:#b9b0cc;white-space:nowrap}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-notice{margin:10px 0;color:#e5c798;font-size:12px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-time{font-size:11px;color:#bbb3c9}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-segment{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:14px 0}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-segment button{padding:10px 6px;min-width:0;font-size:12px;white-space:normal}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-segment button[aria-pressed=true]{background:#b4a5ff;color:#211738;border-color:#b4a5ff;font-weight:800}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-match{border:1px solid #514465;border-radius:15px;background:#201d2b;margin:14px 0;overflow:hidden}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-match>summary{list-style:none;padding:14px;cursor:pointer;background:#2a2438}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-match>summary::-webkit-details-marker,:is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-market>summary::-webkit-details-marker{display:none}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-match>summary::after,:is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-market>summary::after{content:'＋';color:#b4a5ff;float:right}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-match[open]>summary::after,:is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-market[open]>summary::after{content:'−'}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-match-title{font-size:16px;display:block;font-weight:800;padding-right:24px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-match-meta{display:block;color:#b9b0cc;font-size:12px;margin:5px 0}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-counts{display:flex;gap:7px;flex-wrap:wrap;margin-top:8px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-chip{display:inline-block;font-size:11px;color:#d9cff6;background:#3a304b;border-radius:8px;padding:5px 8px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-chip.good{background:#193a30;color:#a6e9c9} :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-chip.old{background:#483b2d;color:#edca91}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-match-content{padding:12px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-market{border:1px solid #41384e;border-radius:10px;margin:8px 0;background:#191723}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-market>summary{padding:12px;list-style:none;cursor:pointer;font-size:13px;font-weight:650}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-market>summary small{display:inline;color:#b9b0cc;margin-left:6px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-market-rows{padding:0 10px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-raw-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 2px;border-top:1px solid #383244}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-raw-row>div{min-width:0;overflow-wrap:anywhere;font-size:13px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-raw-row small{display:block;font-size:11px;color:#b9b0cc;margin-top:4px}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-raw-row .nbc-price{font-size:15px;align-self:center}
 :is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-match[open]>.nbc-match-content{display:block}
 @media(max-width:900px){:is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-grid{grid-template-columns:1fr}:is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-match-title{font-size:15px}:is(#nbaCoupons,#footballCoupons,#hockeyCoupons) .nbc-segment button{font-size:11px;padding:10px 4px}}
 .sv-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
 .sv-tabs button{min-height:44px;font-weight:700}
 .sv-panel[hidden]{display:none!important}
 #nbcValuePanel:not([hidden])~#nbcEuroForm,#nbcValuePanel:not([hidden])~#nbcCards,#hcValuePanel:not([hidden])~#hcCards,#hcValuePanel:not([hidden])~#hcNavigator{display:none!important}
 .sv-controls{margin:12px 0}.sv-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:12px 0}
 .sv-tile{min-width:0;padding:12px 4px!important;display:flex;flex-direction:column;align-items:center;gap:6px;border:1px solid currentColor!important;border-radius:12px;opacity:.72;background:transparent!important;white-space:normal!important}
 .sv-tile[aria-pressed=true]{opacity:1;box-shadow:inset 0 0 0 2px currentColor;background:#292536!important}
 .sv-tile strong{font-size:clamp(11px,3vw,15px);line-height:1.2}.sv-tile span{font-size:24px;font-weight:800}
 .sv-positive{color:#a1e2bb!important}.sv-neutral{color:#eed09c!important}.sv-negative{color:#ffb1b8!important}
 .sv-row{border:1px solid #49405f;background:#201d2b;padding:14px;border-radius:14px;margin:12px 0;overflow-wrap:anywhere}
 .sv-match,.sv-source,.sv-samples{font-size:12px;margin:0 0 8px}.sv-source{margin:10px 0 0}
 .sv-row-head{display:flex;align-items:start;justify-content:space-between;gap:12px}.sv-row-head>div{text-align:right;flex-shrink:0}.sv-row-head b{font-size:23px;color:#c6b8ff}
 .sv-row small{display:block;color:#b9b0cc;font-size:11px}.sv-net{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #49405f;padding:10px 0;margin-bottom:10px}.sv-net strong{font-size:23px}
 .sv-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.sv-metrics b{display:block;font-size:14px}.sv-samples{margin:10px 0 0}
 `;document.head.append(style);
 ctRestoreOdds('nbc');
 const today=archiveToday();$('nbcDate').value=today;$('nbcDate').min=today;$('nbcDate').max=archiveDateShift(today,7);
 const nba=$('nba');if(nba){const jump=document.createElement('button');jump.className='primary';jump.type='button';jump.textContent='Kupony koszykówki · zestawy dnia';jump.dataset.fiGo='nbaCoupons';jump.style.cssText='width:100%;margin-bottom:12px';nba.prepend(jump);}
 let bg=null;
 const scanCall=(path,params)=>bg?bg.get(path,params):callApi(path,params);
 let seq=0,running=false,autoBusy=false,autoRetryAt=0,config=null,games=[],details=new Map(),mode='filtered',rawIndex=new Map(),ticketCache='',lastLegs=[],nextExpiry=Infinity,searchTimer=null,openedMatches=new Set(),openedMarkets=new Set(),allLines=[],allShown=0;
 const lastAttempt=new Map();
 const cacheKey='fi-nba-scan-v1';
 const money=x=>Number.isFinite(x)?x.toFixed(2).replace('.',','):'—';
 const mean=(v,n)=>Number.isFinite(v)?money(v)+' ('+n+' wyst.)':'—';
 const label=c=>esc(c.player)+' · '+esc(nbcLegName(c));
 const get=f=>details.get(String(f.id));
 function leg(c,isVerified){
  return '<div class="nbc-leg"><div class="nbc-leg-title"><strong>'+label(c)+'</strong><span class="nbc-price">'+(isVerified?money(c.odds):'brak kursu')+'</span></div><small>'+esc(c.team||'')+' · '+esc(nbcLeagues[nbcLeague(c.fixture)])+' · '+esc(c.fixture.date||'')+' · '+esc(c.fixture.time)+'</small><small>Śr. L5: '+mean(c.l5,c.n5)+' · Śr. L10: '+mean(c.l10,c.n10)+'</small><div class="nbc-hit"><span><i style="width:'+Math.round(c.hits/c.n*100)+'%"></i></span><span>'+c.hits+'/'+c.n+' · '+Math.round(c.hits/c.n*100)+'% trafień</span></div>'+(isVerified?'<small>'+esc(c.market)+' · '+esc(c.selection)+'</small>':'')+ctHistory(c.samples)+'</div>';
 }
 function rawRows(m){return m.odds.map(q=>{
  const d=q.details||{},parts=[];
  const player=d.player_name||d.player;if(player&&!nbcNorm(q.selection).includes(nbcNorm(player)))parts.push(player);
  for(const k of ['total','handicap','points','line'])if(d[k]!==undefined&&!String(q.selection).includes(String(d[k])))parts.push(k==='handicap'?'Handicap '+d[k]:'Linia '+d[k]);
  if(q.boost)parts.push('Kurs promocyjny');
  return '<div class="nbc-raw-row"><div>'+esc(q.selection)+(parts.length?'<small>'+esc(parts.join(' · '))+'</small>':'')+'</div><span class="nbc-price">'+money(q.price)+'</span></div>';
 }).join('');}
 function recordOpen(){
  for(const q of $('nbcCandidates').querySelectorAll('details[data-nbc-match]')){if(q.open)openedMatches.add(q.dataset.nbcMatch);else openedMatches.delete(q.dataset.nbcMatch);}
  for(const q of $('nbcCandidates').querySelectorAll('details[data-nbc-market]')){if(q.open)openedMarkets.add(q.dataset.nbcMarket);else openedMarkets.delete(q.dataset.nbcMarket);}
 }
 function render(){
  if(!config)return;
  recordOpen();
  const stat=$('nbcStat').value,query=$('nbcSearch').value,search=nbcNorm(query),chosen=$('nbcMatch').value,now=Date.now();
  const upcoming=games.filter(f=>nbcUpcoming(f,now)&&(!Number.isFinite(get(f)?.offer?.offerKickoff)||get(f).offer.offerKickoff*1000>now));
  nextExpiry=Math.min(Infinity,...upcoming.flatMap(f=>[f.kickoff*1000,(get(f)?.offer?.offerKickoff||0)*1000,Date.parse(get(f)?.offer?.fetchedAt)+180001]).filter(t=>t>now));
  const available=new Set(upcoming.map(f=>String(f.id)));
  for(const opt of Array.from($('nbcMatch').options))if(opt.value!=='all'&&!available.has(opt.value))opt.remove();
  const matchFilter=available.has(chosen)?chosen:'all';
  if(!available.has(chosen)&&chosen!=='all')$('nbcMatch').value='all';
  const filter=c=>(stat==='all'||c.stat===stat)&&ctPassOdds(c,config.minOdds),find=c=>!search||nbcNorm(c.player+' '+(nbcLabel[c.stat]||'')+' '+c.market).includes(search);
  const pool=upcoming.flatMap(f=>(get(f)?.verified||[]).filter(c=>filter(c)&&nbcKnown(c,now)));
  const fresh=nbcAllEligible(pool,config.hit,now),saved=nbcAllEligible(pool,config.hit,now,true);
  ctDataStatus('nbc',upcoming,get,config.n,running,now);
  valueView.update(fresh,config,running);
  const fingerprint=JSON.stringify([config.league,config.dates,config.n,config.hit,config.minOdds,stat,running,upcoming.map(f=>[f.id,get(f)?.offer?.matched,get(f)?.offerStatus,get(f)?.historyStatus]),pool.map(c=>[c.fixture.id,c.playerId,c.stat,c.direction,c.threshold,c.odds,c.marketId,c.fetchedAt,c.hits,c.n,nbcFresh(c,now)])]);
  if(fingerprint!==ticketCache){
   // Preserve pagination and the visible row across expiration/refresh.
   const oldRows=[...$('nbcCards').querySelectorAll('[data-rank-key]')],anchor=oldRows.find(el=>el.getBoundingClientRect().bottom>80&&el.getBoundingClientRect().top<innerHeight),anchorKey=anchor?.dataset.rankKey,anchorTop=anchor?.getBoundingClientRect().top;
   const focus=nbcRankFocus('nbc'),filtered=nbcRankMatches(saved,fiRankQueries.nbc);
   const count=Math.max(40,allShown,anchorKey?(filtered.findIndex(c=>nbcRankKey(c)===anchorKey)+1):0);
   ticketCache=fingerprint;lastLegs=[];allLines=saved;allShown=0;ctHistoryReset('nbcCards');
   const targets=[{v:2,title:'Kurs około 2,00'},{v:3,title:'Kurs około 3,00'}];
   const matches=new Set(fresh.map(c=>String(c.fixture.id))).size,rangeLabel=config.dates.length>1?config.dates[0]+' – '+config.dates.at(-1):config.date;
   const coverage='<p class="muted">'+matches+' z '+upcoming.length+' nadchodzących meczów ma aktualne linie zgodne z filtrem. '+fresh.length+' aktualnych · '+(saved.length-fresh.length)+' ostatnich odczytów.</p>';
   $('nbcCards').innerHTML='<div class="card">'+ctHitPanel(pool,config.hit,running,true)+coverage+nbcAllLinesJump(saved)+'<h2 id="nbcSets">Zestawy z wybranego okresu</h2><p class="muted">'+esc(nbcLeagues[config.league]||'NBA')+' · '+esc(rangeLabel)+' · L'+config.n+' · min. '+Math.round(config.hit*100)+ '% trafień · kurs od '+ctOddsLabel(config.minOdds)+' · '+esc(stat==='all'?'Wszystkie statystyki':nbcStatName[stat]) +'. Łączny kurs to iloczyn cen, nie potwierdzenie przyjęcia kuponu.</p><div class="nbc-grid">'+targets.map(t=>{
    const b=nbcBuildFiltered(fresh,t.v,now,config.hit);if(b)lastLegs.push(...b.legs);
    return '<div class="nbc-card"><h3>'+t.title+'</h3>'+(b?'<div class="nbc-odds">'+money(b.odds)+'</div>'+ctTicketFloor(b)+(b.nearTarget===false?'<p class="nbc-notice">Najbliższy znaleziony kurs przy aktualnych filtrach, poza zakresem '+money(t.v*.90)+'–'+money(t.v*1.12)+'.</p>':'')+'<p class="nbc-time">'+(b.legs.length===1?'Singiel · 1 mecz':b.legs.length+' różnych meczów')+' · kursy publiczne (zmienne)</p>'+b.legs.map(c=>'<small>'+esc(c.fixture.home)+' – '+esc(c.fixture.away)+'</small>'+leg(c,true)).join(''):'<p class="muted">Brak aktualnych potwierdzonych typów spełniających wybrane filtry.</p>')+'</div>';
   }).join('')+'</div>'+nbcAllLinesSummary(saved,config.hit,'nbc',true,config.minOdds)+'<p class="muted">Trafienia historyczne nie są gwarancją wyniku. Kursy wymagają ponownego potwierdzenia po 3 minutach. Statystyki pozostają widoczne; tylko aktualne kursy trafiają do zestawów. Oferta odświeża się podczas przeglądania.</p></div>';
   while(allShown<Math.min(count,filtered.length))showMoreLines();
   if(!filtered.length)showMoreLines();
   nbcRankRestoreFocus('nbc',focus);
   if(anchorKey){const replacement=[...$('nbcCards').querySelectorAll('[data-rank-key]')].find(el=>el.dataset.rankKey===anchorKey);if(replacement)window.scrollBy(0,replacement.getBoundingClientRect().top-anchorTop);}
  }
  const euroGames=upcoming.filter(f=>nbcLeague(f)!=='nba'),form=$('nbcEuroForm');
  const formKey=JSON.stringify([config.n,config.filters,euroGames.map(f=>[f.id,get(f)?.historyStatus,!!get(f)?.analysis])]);
  if(form.dataset.formKey!==formKey){form.dataset.formKey=formKey;form.innerHTML=nbcEuroForm(euroGames,get,config.n,config.filters);}
  if(!running)ctRecord('nba',lastLegs,config);
  // User-facing NBA view contains the coupon cards only. Keep the candidate
  // data and controls available internally, but never render the hidden list.
  if($('nbcNavigator').hidden)return;
  rawIndex=new Map();
  let total=0,live=0;for(const f of upcoming){const item=get(f);total+=item?.offer?.offerCount||0;if(nbcOfferFresh(item?.offer,f,now))live+=item.offer.offerCount||0;}
  $('nbcTotals').textContent=upcoming.length+' meczów przed rozpoczęciem · '+total+' pobranych kursów · '+live+' aktualnych · '+fresh.length+' typów zgodnych z filtrem. '+(mode==='offer'?'Pełna oferta obejmuje również rynki nieobsługiwane przez modele.':mode==='filtered'?'Wyłącznie aktualne linie spełniające wybrane minimum trafień.':'Średnie bez przypisywania niepotwierdzonych cen.');
  ctHistoryReset('nbcList');
  $('nbcCandidates').innerHTML=upcoming.filter(f=>matchFilter==='all'||String(f.id)===matchFilter).map((f,i)=>{
   const item=get(f)||{},id=String(f.id),offer=item.offer,active=nbcOfferFresh(offer,f,now),raw=active?nbcGroupOffer(offer,stat,query):[],good=(item.verified||[]).filter(c=>filter(c)&&ctPass(c,config.hit)&&find(c)&&nbcFresh(c,now)),statList=(item.stats||[]).filter(c=>(stat==='all'||c.stat===stat)&&find(c));
   const expanded=openedMatches.has(id)||chosen===id||i===0&&!openedMatches.size;
   const count=offer?.offerCount||0,rawCount=raw.reduce((s,m)=>s+m.odds.length,0);
   let content='';
   if(mode==='offer'){
    content=(offer&&!active&&count?'<p class="nbc-notice">Kursy wygasły. Odśwież ofertę.</p>':'')+(rawCount?raw.map((m,k)=>{
     const key=id+':'+m.id+':'+k;rawIndex.set(key,m);const open=openedMarkets.has(key);
     return '<details class="nbc-market" data-nbc-market="'+esc(key)+'" '+(open?'open':'')+'><summary>'+esc(m.name)+' <small>('+m.odds.length+')</small></summary><div class="nbc-market-rows">'+(open?rawRows(m):'')+'</div></details>';
    }).join(''):'<p class="muted">'+esc(item.offerStatus||'Nie ma kursów dla wybranego filtra.')+'</p>');
   }else if(mode==='filtered')content=good.length?good.sort((a,b)=>b.hits/b.n-a.hits/a.n||b.odds-a.odds).map(c=>leg(c,true)).join(''):'<p class="muted">'+esc(item.historyStatus==='Historia gotowa.'?(offer?.matched&&!active?'Kursy wygasły. Odśwież ofertę.':'Brak aktualnych typów spełniających filtr.'):item.historyStatus||'Pobieranie historii…')+'</p>';
   else content=statList.length?statList.sort((a,b)=>b.hits/b.n-a.hits/a.n||a.player.localeCompare(b.player)).map(c=>leg(c,false)).join(''):'<p class="muted">'+esc(item.historyStatus||'Brak danych statystycznych.')+'</p>';
   return '<details class="nbc-match" data-nbc-match="'+esc(id)+'" '+(expanded?'open':'')+'><summary><span class="nbc-match-title">'+esc(f.home)+' – '+esc(f.away)+'</span><span class="nbc-match-meta">'+esc(f.date)+' · '+esc(f.time)+' czasu PL · '+'Przed meczem'+'</span><span class="nbc-counts"><span class="nbc-chip '+(active?'good':'old')+'">'+count+' kursów '+(active?'aktywnych':count?'zapisanych':'')+'</span><span class="nbc-chip">'+(offer?.markets?.length||0)+' rynków</span><span class="nbc-chip">'+(item.verified||[]).filter(c=>filter(c)&&ctPass(c,config.hit)&&nbcFresh(c,now)).length+' typów z filtrem</span></span></summary><div class="nbc-match-content">'+(item.offerStatus?'<p class="nbc-time">'+esc(item.offerStatus)+'</p>':'')+content+'</div></details>';
  }).join('')||'<p class="muted">Brak meczów przed rozpoczęciem w wybranym dniu.</p>';
 }
 function showMoreLines(){allShown=nbcRankPageForQuery(allLines,allShown,config.hit,Date.now(),'nbc',true);}
 function updateItem(f){
  const item=get(f);if(!item?.analysis)return;
  const now=Date.now(),offer=item.offer,at=Date.parse(offer?.fetchedAt);
  // Compute the historical snapshot even if the request took longer than
  // the quote's lifetime, but display it as expired at the actual time.
  const asOf=Number.isFinite(at)&&at<=now+60000&&nbcUpcoming(f,now)?Math.min(now,at+180000):now;
  const c=nbcCollect(item.analysis,offer,config.n,0,asOf,config.filters);item.stats=c.stats;
  if(nbcOfferFresh(offer,f,asOf)&&offer.quotes?.length)item.verified=c.verified;
  else item.verified=(item.verified||[]).map(r=>({...r,unconfirmed:true}));
 }
 function setBusy(b){running=b;$('nbcStart').disabled=b;$('nbcStop').disabled=!b;$('nbcRefresh').disabled=b||!games.length;for(const id of ['nbcLeague','nbcDate','nbcRange','nbcN','nbcMin','nbcMinOdds','nbcVenue','nbcMinutes','nbcCoverage'])$(id).disabled=b;}
 function clearScanCache(){try{sessionStorage.removeItem(cacheKey);}catch{}}
 function saveScan(){
  if(!config||!games.length)return;
  try{
   const entries=games.filter(f=>nbcUpcoming(f)).map(f=>{const it=get(f)||{},offer=it.offer?{...it.offer,markets:[]}:null;return [f,{offer,analysis:it.analysis,offerStatus:it.offerStatus,historyStatus:it.historyStatus,verified:!offer?.matched||!offer.quotes?.length?(it.verified||[]).map(({samples,...row})=>row):[]}];});
   sessionStorage.setItem(cacheKey,JSON.stringify({config,entries,stat:$('nbcStat').value,range:$('nbcRange').value,shown:allShown}));
  }catch{/* Storage is optional; the live scan still works. */}
 }
 function restoreScan(){
  try{
   const snapshot=JSON.parse(sessionStorage.getItem(cacheKey)||'null'),c=snapshot?.config;
   if(!c||!Array.isArray(c.dates)||!c.dates.some(d=>d>=archiveToday())||![1,3,7].includes(Number(snapshot.range))||!Array.isArray(snapshot.entries))return;
   const entries=snapshot.entries.filter(([f])=>nbcUpcoming(f)&&c.dates.includes(f.date));if(!entries.length)return;
   config=c;config.league=Object.hasOwn(nbcLeagues,c.league)?c.league:'nba';$('nbcLeague').value=config.league;config.minOdds=ctRestoreOdds('nbc',c.minOdds);games=entries.map(([f])=>f);details=new Map(entries.map(([f,it])=>[String(f.id),it]));
   $('nbcDate').value=c.date;$('nbcRange').value=snapshot.range;$('nbcN').value=String(c.n);$('nbcMin').value=String(Math.round(c.hit*100));$('nbcStat').value=snapshot.stat||'all';$('nbcVenue').value=c.filters.venue;$('nbcMinutes').value=String(c.filters.minutes);$('nbcCoverage').value=String(c.filters.coverage);
   for(const f of games){$('nbcMatch').add(new Option(f.date+' · '+f.time+' · '+f.home+' – '+f.away,String(f.id)));updateItem(f);}
   allShown=Math.min(1000,Math.max(0,Number(snapshot.shown)||0));setBusy(false);finishStatus();render();
  }catch{config=null;games=[];details.clear();clearScanCache();}
 }
 function invalidate(){if(!running){ctClearDataStatus('nbc');valueView.clear();fiRankQueries.nbc='';seq++;config=null;games=[];details.clear();lastAttempt.clear();clearScanCache();allShown=0;openedMatches.clear();openedMarkets.clear();rawIndex.clear();ticketCache='';$('nbcCards').innerHTML='';$('nbcEuroForm').innerHTML='';$('nbcEuroForm').dataset.formKey='';$('nbcCandidates').innerHTML='';$('nbcNavigator').hidden=true;$('nbcRefresh').disabled=true;$('nbcStatus').textContent='Zmieniono ustawienia. Pobierz mecze ponownie.';}}
 for(const id of ['nbcLeague','nbcDate','nbcRange','nbcN','nbcVenue','nbcMinutes','nbcCoverage'])$(id).onchange=invalidate;
 for(const id of ['nbcMin'])$(id).onchange=()=>{if(!config||running)return;config.n=Number($('nbcN').value);config.hit=Number($('nbcMin').value)/100;render();saveScan();};
 function oddsChanged(save=false){
  if(running)return;
  const minOdds=ctReadOdds('nbc');
  if(config){config.minOdds=minOdds;render();if(save)saveScan();}
 }
 $('nbcMinOdds').oninput=()=>oddsChanged();
 $('nbcMinOdds').onchange=()=>oddsChanged(true);
 $('nbcCards').addEventListener('input',e=>{if(e.target.id!=='nbcRankSearch'||!config)return;fiRankQueries.nbc=e.target.value;allShown=0;showMoreLines();});
 $('nbcCards').addEventListener('click',e=>{if(e.target.closest('[data-rank-jump]')){nbcJumpToRank();return;}if(e.target.closest('#nbcAllMore')&&config){showMoreLines();saveScan();return;}const b=e.target.closest('button[data-ct-hit]');if(!b||running||!config)return;$('nbcMin').value=b.dataset.ctHit;$('nbcMin').onchange();});
 $('nbcStat').onchange=()=>{render();saveScan();};$('nbcMatch').onchange=render;
 $('nbcSearch').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(render,180);};
 root.addEventListener('click',e=>{const b=e.target.closest('button[data-nbc-mode]');if(!b)return;mode=b.dataset.nbcMode;for(const x of root.querySelectorAll('button[data-nbc-mode]'))x.setAttribute('aria-pressed',String(x.dataset.nbcMode===mode));render();});
 $('nbcCandidates').addEventListener('toggle',e=>{const t=e.target;if(t?.dataset?.nbcMarket&&t.open){const m=rawIndex.get(t.dataset.nbcMarket),box=t.querySelector('.nbc-market-rows');if(m&&box&&!box.innerHTML)box.innerHTML=rawRows(m);}},true);
 $('nbcStop').onclick=()=>{seq++;if(bg){bg.cancel();bg=null;}autoRetryAt=Date.now()+180000;setBusy(false);$('nbcStatus').textContent='Przerwano. Pokazano tylko pobrane dane.';render();saveScan();};
 async function fetchOffers(my,fs,quiet=false){
  if(!quiet){$('nbcProgress').max=Math.max(1,fs.length);$('nbcProgress').value=0;}
  for(let i=0;i<fs.length;i++){
   const f=fs[i],item=get(f);if(my!==seq)return;
   if(!quiet)$('nbcStatus').textContent='Superbet '+(i+1)+'/'+fs.length+' · '+f.home+' – '+f.away;
   if(!nbcUpcoming(f)){item.verified=[];item.offerStatus='Mecz rozpoczęty lub niedostępny.';if(!quiet){$('nbcProgress').value=i+1;render();}continue;}
   lastAttempt.set(String(f.id),Date.now());
   try{const offer=await scanCall(nbcEndpoint(nbcLeague(f),'coupon-quotes'),nbcParams(f));if(my!==seq)return;item.offer=offer;item.offerStatus=offer.matched?(offer.offerCount||0)+' aktywnych kursów w chwili pobrania · '+(offer.fetchedAt?new Date(offer.fetchedAt).toLocaleTimeString('pl-PL',{hour:'2-digit',minute:'2-digit'}):'')+(offer.reason?' · '+offer.reason:''):(offer.reason||'Brak oferty.');updateItem(f);}
   catch(e){if(my!==seq)return;item.offer=null;item.verified=(item.verified||[]).map(r=>({...r,unconfirmed:true}));item.offerStatus='Nie udało się odświeżyć: '+e.message;if(quiet){autoRetryAt=Date.now()+180000;return;}}
   if(!quiet){$('nbcProgress').value=i+1;render();}
  }
 }
 function incompleteHistory(d){return !!d&&(d.summaryCovered<d.requested||d.teams?.some(t=>t.history?.some(r=>r.playerBoxComplete===false)));}
 async function fetchHistory(my,fs,retryIncomplete=false){
  const pending=fs.filter(f=>nbcUpcoming(f)&&(nbcLeague(f)!=='nba'||get(f)?.offer?.matched&&get(f).offer.quotes?.length)&&(!get(f).analysis||retryIncomplete&&incompleteHistory(get(f).analysis)));
  $('nbcProgress').max=Math.max(1,pending.length);$('nbcProgress').value=0;
  for(let i=0;i<pending.length;i++){
   if(my!==seq)return;
   const f=pending[i],item=get(f);if(!nbcUpcoming(f))continue;
   $('nbcStatus').textContent='Historia '+(nbcLeague(f)==='nba'?'ESPN':'EuroLeague Basketball')+' '+(i+1)+'/'+pending.length+' · '+f.home;
   try{const d=await scanCall(nbcEndpoint(nbcLeague(f),'coupon-history'),nbcParams(f,{n:ctDepth(config.n,config.filters)}));if(my!==seq)return;if(!ctFixtureSame(d.fixture,f))throw Error('Niespójny mecz.');d.fiHistoryFetchedAt=d.fiHistoryFetchedAt||new Date().toISOString();if(!item.analysis||!incompleteHistory(d)||Number(d.summaryCovered)>=Number(item.analysis.summaryCovered)||item.analysis.teams?.some(t=>t.history?.some(r=>typeof r.playerBoxComplete!=='boolean')))item.analysis=d;item.historyStatus=incompleteHistory(item.analysis)?'Historia niepełna — brakujące protokoły nie są liczone.':'Historia gotowa.';updateItem(f);}
   catch(e){if(my!==seq)return;item.historyStatus='Historia niedostępna: '+e.message;}
   $('nbcProgress').value=i+1;render();
  }
 }
 async function refreshStale(my){
  if(my!==seq)return;
  const stale=games.filter(f=>nbcUpcoming(f)&&get(f)?.analysis&&get(f)?.offer?.matched&&Date.now()-Date.parse(get(f).offer.fetchedAt)>120000);
  if(stale.length)await fetchOffers(my,stale);
 }
 function finishStatus(){
  const eligible=games.filter(f=>nbcUpcoming(f)),ready=eligible.filter(f=>get(f)?.analysis).length,active=eligible.filter(f=>nbcOfferFresh(get(f)?.offer,f)),total=active.reduce((s,f)=>s+(get(f).offer.offerCount||0),0),withProps=active.filter(f=>get(f).offer.quotes?.length).length,missing=eligible.length-withProps;
  const errors=eligible.filter(f=>!get(f)?.offer||get(f)?.historyStatus?.startsWith('Historia niedostępna')).length,partial=eligible.filter(f=>incompleteHistory(get(f)?.analysis)).length;
  $('nbcStatus').textContent='Gotowe: '+eligible.length+' meczów przed rozpoczęciem · '+total+' aktualnych kursów · '+withProps+' meczów z kursami zawodników · '+ready+' meczów z historią.'+(missing?' '+missing+' meczów bez aktualnych rozpoznanych kursów zawodników.':'')+(errors?' Niekompletne dane dla '+errors+' meczów; odśwież.':'')+(partial?' '+partial+' meczów z brakami w protokołach; nie przeskakujemy ich przy liczeniu występów. Możesz ponowić pobranie.':'')+(config.scheduleErrors.length?' Nie udało się pobrać terminarza: '+config.scheduleErrors.join(', ')+'. Uruchom skan ponownie.':'');
 }
 $('nbcRefresh').onclick=async()=>{if(running||!config)return;const my=++seq;setBusy(true);try{await fetchOffers(my,games);if(my!==seq)return;await fetchHistory(my,games,true);if(my!==seq)return;await refreshStale(my);if(my===seq)finishStatus();}finally{if(my===seq){setBusy(false);render();saveScan();}}};
 $('nbcStart').onclick=async()=>{
  if(running)return;
  const minOdds=ctReadOdds('nbc');if(minOdds===null)return;
  const dates=nbcDateRange($('nbcDate').value,Number($('nbcRange').value),archiveToday());
  if(!dates.length){$('nbcStatus').textContent='Wybierz datę od dziś do 7 dni naprzód.';return;}
  const my=++seq;
  config={league:Object.hasOwn(nbcLeagues,$('nbcLeague').value)?$('nbcLeague').value:'nba',date:dates[0],dates,n:Number($('nbcN').value),hit:Number($('nbcMin').value)/100,minOdds,filters:ctRead('nbc'),scheduleErrors:[]};games=[];details.clear();lastAttempt.clear();clearScanCache();allShown=0;openedMatches.clear();openedMarkets.clear();ticketCache='';$('nbcMatch').replaceChildren(new Option('Wszystkie mecze','all'));$('nbcSearch').value='';setBusy(true);render();
  const leagues=config.league==='all'?['nba','euroleague','eurocup']:[config.league];$('nbcProgress').max=dates.length*leagues.length;$('nbcProgress').value=0;
  try{
   const job=await fiBgOpen('nbc',{sport:'nba',date:dates[0],days:Number($('nbcRange').value),league:config.league,n:ctDepth(config.n,config.filters)});if(my!==seq){job?.cancel();return;}bg=job;
   const schedules=[];
   let fetched=0;
   for(const date of dates)for(const league of leagues){
    if(my!==seq)return;
    $('nbcStatus').textContent='Terminarz '+nbcLeagues[league]+' '+(fetched+1)+'/'+(dates.length*leagues.length)+' · '+date;
    try{const schedule=await scanCall(nbcEndpoint(league,'fixtures'),{date,...(league==='nba'?{}:{league})});if(my!==seq)return;if(!Array.isArray(schedule.matches))throw Error('Niekompletny terminarz.');schedules.push({date,matches:schedule.matches.filter(f=>nbcLeague(f)===league)});}
    catch(e){if(my!==seq)return;config.scheduleErrors.push(date+' · '+nbcLeagues[league]);}
    $('nbcProgress').value=++fetched;
   }
   games=nbcUniqueFixtures(schedules);
   for(const f of games){details.set(String(f.id),{offerStatus:'Oczekuje na ofertę Superbet…',historyStatus:'Oczekuje na historię '+(nbcLeague(f)==='nba'?'ESPN':'EuroLeague Basketball')+'…',verified:[],stats:[]});$('nbcMatch').add(new Option(f.date+' · '+f.time+' · '+f.home+' – '+f.away,String(f.id)));}
   render();if(!games.length){$('nbcStatus').textContent='Brak potwierdzonych meczów przed rozpoczęciem w wybranym okresie.'+(config.scheduleErrors.length?' Błąd terminarza: '+config.scheduleErrors.join(', ')+'.':'');return;}
   await fetchOffers(my,games);if(my!==seq)return;
   await fetchHistory(my,games);if(my!==seq)return;
   if(bg){bg.finish();bg=null;}
   await refreshStale(my);
   if(my===seq)finishStatus();
  }catch(e){if(my===seq)$('nbcStatus').textContent=e.message;}
  finally{if(my===seq){if(bg){bg.finish();bg=null;}setBusy(false);render();saveScan();}}
 };
 async function autoRefresh(){
  if(!config||running||autoBusy||document.hidden||document.body.dataset.view!=='nbaCoupons')return;
  const now=Date.now();if(now<autoRetryAt)return;
  const due=games.filter(f=>nbcUpcoming(f,now)&&get(f)?.analysis&&(nbcLeague(f)!=='nba'||get(f).offer?.matched||get(f).verified?.length)&&now-(lastAttempt.get(String(f.id))||0)>=90000&&(!nbcOfferFresh(get(f).offer,f,now)||now-Date.parse(get(f).offer.fetchedAt)>=120000));
  if(!due.length)return;
  const my=seq;autoBusy=true;
  try{await fetchOffers(my,due,true);if(my===seq){finishStatus();render();saveScan();}}finally{autoBusy=false;}
 }
 setInterval(()=>{if(config&&!document.hidden&&document.body.dataset.view==='nbaCoupons'){if(Date.now()>=nextExpiry){render();if(!running&&!autoBusy)finishStatus();}autoRefresh();}},1000);
 document.addEventListener('visibilitychange',()=>{if(config&&!document.hidden){render();autoRefresh();}});
 restoreScan();
 fiBgRestore('nbc',()=>safelyResume());
 function safelyResume(){if(!running)$('nbcStart').onclick();}
})();

