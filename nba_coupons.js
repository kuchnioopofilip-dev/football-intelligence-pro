/* Daily NBA player milestones, read-only verified Superbet quotes. */
const nbcStats=['PTS','REB','AST','3PTMade','3PTAttempted','FGMade','FGAttempted','TO','STL','BLK','PR','PA','RA','PRA'];
const nbcLabel={PTS:'punktów',REB:'zbiórek',AST:'asyst','3PTMade':'trafionych trójek','3PTAttempted':'prób za trzy',FGMade:'trafień z gry',FGAttempted:'rzutów z gry',TO:'strat',STL:'przechwytów',BLK:'bloków',PR:'punktów + zbiórek',PA:'punktów + asyst',RA:'zbiórek + asyst',PRA:'punktów + zbiórek + asyst'};
const nbcLadders={PTS:[5,10,15,20,25,30,35,40,45,50],REB:[3,5,7,10,12,15,20],AST:[3,5,7,10,12,15,20],'3PTMade':[1,2,3,4,5,6,7],'3PTAttempted':[3,5,7,10],FGMade:[3,5,7,10],FGAttempted:[5,10,15,20,25],TO:[1,2,3,4,5],STL:[1,2,3],BLK:[1,2,3],PR:[10,15,20,25,30,35,40,45,50],PA:[10,15,20,25,30,35,40,45,50],RA:[5,7,10,12,15,20,25],PRA:[15,20,25,30,35,40,45,50,55,60]};
function nbcNorm(s){return String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/ł/g,'l').replace(/[^a-z0-9]+/g,' ').trim();}
function nbcPlayerRows(p,n,key){
 const rows=(Array.isArray(p?.history)?p.history:[]).slice(0,n);
 const values=rows.map(r=>r.stats?.[key]??(key==='TO'?r.stats?.TOV:undefined)).filter(v=>Number.isFinite(v)&&v>=0&&Number.isInteger(v));
 const mean=values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
 return {values,n:values.length,mean};
}
function nbcCandidate(p,team,f,stat,threshold,n,quote,minHit){
 if(!p?.inRoster||!team?.rosterAvailable||!nbcStats.includes(stat)||!Number.isInteger(threshold)||threshold<1)return null;
 const chosen=nbcPlayerRows(p,n,stat);
 if(chosen.n<n||chosen.mean<threshold)return null;
 const hits=chosen.values.filter(x=>x>=threshold).length;
 if(hits/chosen.n+1e-10<minHit)return null;
 const a=nbcPlayerRows(p,5,stat),b=nbcPlayerRows(p,10,stat);
 return {fixture:f,player:String(p.name),playerId:String(p.id),stat,threshold,mean:chosen.mean,n:chosen.n,hits,p:(hits+1)/(chosen.n+2),l5:a.mean,l10:b.mean,n5:a.n,n10:b.n,team:team.name,odds:quote?.price??null,market:quote?.market??null,marketId:quote?.marketId??null,selection:quote?.selection??null,fetchedAt:quote?.fetchedAt??null};
}
function nbcCollect(d,offer,n,minHit,now=Date.now()){
 const f=d?.fixture;if(!f||f.finished||!Array.isArray(d.teams))return {verified:[],stats:[]};
 const live=f.kickoff*1000<=now;
 const verified=[],stats=[],all=[];
 for(const t of d.teams)for(const p of t.players||[]){if((p.inRoster&&t.rosterAvailable)||(live&&offer?.live&&Array.isArray(p.history)&&p.history.length))all.push({t,p,side:String(t.id)===String(f.homeId)?'1':String(t.id)===String(f.awayId)?'2':null});}
 // Read-only statistical fallback: highest historical-average milestone, no price.
 for(const {t,p} of all)for(const stat of nbcStats){
  const avg=nbcPlayerRows(p,n,stat).mean;if(avg===null)continue;
  const lines=nbcLadders[stat].filter(x=>x<=avg).reverse();
  const c=lines.map(k=>nbcCandidate(p,t,f,stat,k,n,null,minHit)).find(Boolean);if(c)stats.push(c);
 }
 const fetchTime=Date.parse(offer?.fetchedAt);
 if(!offer?.matched||!!offer.live!==live||!Number.isFinite(fetchTime)||fetchTime>now+60000||now-fetchTime>(live?30000:180000))return {verified,stats};
 const map=new Map();
 for(const q of offer.quotes||[]){
  if(!Number.isFinite(q.price)||q.price<=1||q.price>10000||!nbcStats.includes(q.stat))continue;
  const matches=all.filter(x=>x.side&&nbcNorm(x.p.name)===nbcNorm(q.player)&&(!q.teamSide||q.teamSide===x.side));
  if(matches.length!==1)continue;
  const {p,t}=matches[0];
  const c=nbcCandidate(live?{...p,inRoster:true}:p,live?{...t,rosterAvailable:true}:t,f,q.stat,q.threshold,n,{...q,fetchedAt:offer.fetchedAt},minHit);
  if(c)c.live=live;
  if(!c)continue;
  const id=[c.playerId,c.stat,c.threshold,c.marketId,c.market,c.selection].join('|');
  map.set(id,map.has(id)?null:c);
 }
 for(const v of map.values())if(v)verified.push(v);
 return {verified,stats};
}
function nbcFresh(c,now=Date.now()){const at=Date.parse(c.fetchedAt);return Number.isFinite(c.odds)&&c.odds>1&&Number.isFinite(at)&&at<=now+60000&&now-at<=(c.live?30000:180000)&&!c.fixture.finished&&(c.live?c.fixture.kickoff*1000<=now:c.fixture.kickoff*1000>now);}
// 100+ has no upper price or leg-count cap. Start from the greatest
// possible ordinary AKO across all eligible matches; if it reaches the
// goal, reduce the excess without ever moving below the target.
function nbcBuildLong(grouped,target){
 const groups=[...grouped.values()].map(g=>g.slice().sort((a,b)=>b.odds-a.odds||b.p-a.p));
 const chosen=groups.map(g=>g[0]);
 if(!chosen.length)return null;
 const goal=Math.log(target);
 let total=chosen.reduce((a,r)=>a+Math.log(r.odds),0);
 if(total<goal-1e-10)return {legs:chosen,odds:chosen.reduce((a,r)=>a*r.odds,1),reached:false};
 for(;;){
  let best=null;
  for(let i=0;i<chosen.length;i++){
   const prev=chosen[i];if(!prev)continue;
   for(const next of [null,...groups[i]]){
    const reduction=Math.log(prev.odds)-(next?Math.log(next.odds):0);
    if(reduction<=1e-10||total-reduction<goal-1e-10)continue;
    if(!best||reduction>best.reduction)best={i,next,reduction};
   }
  }
  if(!best)break;
  chosen[best.i]=best.next;total-=best.reduction;
 }
 const legs=chosen.filter(Boolean);
 return {legs,odds:legs.reduce((a,r)=>a*r.odds,1),reached:true};
}
function nbcBuild(rows,target,now=Date.now()){
 const grouped=new Map();
 for(const r of rows.filter(c=>nbcFresh(c,now))){
  const k=String(r.fixture.id);if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(r);
 }
 // Disallow same-match multiplication: ordinary AKO product only.
 if(target>=100)return nbcBuildLong(grouped,target);
 const isTwo=target===2;
 // A single quoted selection is a valid result for odds around 2.00.
 // Consider every current single first; it also provides a fallback and
 // a safe upper bound for subsequent multi-match combinations.
 const singles=isTwo?[...grouped.values()].flat().map(r=>({rows:[r],log:Math.log(r.odds),quality:Math.log(r.p),odds:r.odds})):[];
 const distance=s=>Math.abs((s.odds??Math.exp(s.log))-target);
 const rankTwo=(a,b)=>distance(a)-distance(b)||b.quality-a.quality||a.rows.length-b.rows.length;
 const nearestSingle=singles.sort(rankTwo)[0];
 const max=6,lo=target*.90,hi=isTwo&&nearestSingle?target+distance(nearestSingle):target*1.12;
 const limit=Math.log(hi),goal=Math.log(target);
 let states=[{rows:[],log:0,quality:0}];
 for(const group of grouped.values()){
  // Preserve odds diversity, select the better historical rate in each bin.
  const bins=new Map();
  for(const r of group){const key=Math.round(Math.log(r.odds)*(isTwo?2000:20));const old=bins.get(key);if(!old||r.p>old.p||(r.p===old.p&&r.threshold>old.threshold))bins.set(key,r);}
  const ordered=[...bins.values()].sort((a,b)=>b.p-a.p||a.odds-b.odds);
  const options=isTwo?ordered:ordered.slice(0,42);
  const expanded=states.slice();
  for(const st of states){if(st.rows.length>=max)continue;for(const r of options){
   const log=st.log+Math.log(r.odds);if(log>limit+1e-10)continue;
   expanded.push({rows:[...st.rows,r],log,quality:st.quality+Math.log(r.p)});
  }}
  // Keep the most reliable path for a narrow log-price bucket and count.
  const best=new Map();
  for(const st of expanded){const k=st.rows.length+'|'+Math.round(st.log*(isTwo?2000:160));const old=best.get(k);if(!old||st.quality>old.quality)best.set(k,st);}
  states=[...best.values()].sort((a,b)=>Math.abs(a.log-goal)-Math.abs(b.log-goal)||b.quality-a.quality).slice(0,4200);
 }
 if(isTwo){
  const best=[...singles,...states.filter(s=>s.rows.length>=2)].sort(rankTwo)[0];
  if(!best)return null;
  const odds=best.rows.reduce((a,r)=>a*r.odds,1);
  return {legs:best.rows,odds,nearTarget:odds>=target*.90&&odds<=target*1.12};
 }
 const valid=states.filter(s=>s.rows.length>=2&&Math.exp(s.log)>=lo-1e-9&&Math.exp(s.log)<=hi+1e-9);
 const best=valid.sort((a,b)=>Math.abs(a.log-goal)-Math.abs(b.log-goal)||b.quality-a.quality||a.rows.length-b.rows.length)[0];
 return best?{legs:best.rows,odds:Math.exp(best.log)}:null;
}
function nbcOfferFresh(offer,f,now=Date.now()){
 const at=Date.parse(offer?.fetchedAt);return !!offer?.matched&&Number.isFinite(at)&&at<=now+60000&&now-at<=(offer.live?30000:180000)&&!f.finished&&(offer.live?f.kickoff*1000<=now:f.kickoff*1000>now);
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
 root.innerHTML='<div class="card nbc-head"><h2>Kupony NBA</h2><p class="muted">Dzienna oferta Superbet według meczów. Zestawy korzystają tylko z potwierdzonych kursów i zgodnych statystyk zawodników.</p><div class="grid"><div><label>Data meczów (Polska)</label><input id="nbcDate" type="date"></div><div><label>Ostatnie występy</label><select id="nbcN"><option value="5">5</option><option value="10" selected>10</option></select></div><div><label>Minimum trafień historycznych (%)</label><select id="nbcMin"><option value="50">50%</option><option value="60" selected>60%</option><option value="70">70%</option><option value="80">80%</option><option value="90">90%</option></select></div><div><label>Statystyka</label><select id="nbcStat"><option value="all">Wszystkie statystyki / rynki</option>'+nbcStats.map(k=>'<option value="'+k+'">'+esc(nbcLabel[k])+'</option>').join('')+'</select></div></div><div class="actions"><button id="nbcStart" class="primary" type="button">Pobierz mecze i generuj</button><button id="nbcRefresh" type="button" disabled>Odśwież same kursy</button><button id="nbcStop" type="button" disabled>Przerwij</button></div><progress id="nbcProgress" value="0" max="1"></progress><p id="nbcStatus" class="muted" role="status" aria-live="polite">Wybierz dzień i uruchom analizę.</p></div><div id="nbcCards"></div><div id="nbcNavigator" class="card" hidden><h2>Mecze NBA</h2><div class="nbc-segment" role="group" aria-label="Widok kursów"><button data-nbc-mode="offer" aria-pressed="true" type="button">Pełna oferta</button><button data-nbc-mode="filtered" aria-pressed="false" type="button">Spełniające filtr</button><button data-nbc-mode="stats" aria-pressed="false" type="button">Średnie</button></div><div class="grid"><div><label>Mecz</label><select id="nbcMatch"><option value="all">Wszystkie mecze</option></select></div><div><label>Szukaj zawodnika lub rynku</label><input id="nbcSearch" type="search" placeholder="np. Jokić, punkty"></div></div><p id="nbcTotals" class="muted"></p><div id="nbcCandidates"></div></div>';
 const style=document.createElement('style');style.textContent=`
 #nbaCoupons .nbc-head{background:linear-gradient(125deg,#282138,#191824);border-color:#4b4066}
 #nbaCoupons progress{width:100%;height:8px;accent-color:#b4a5ff;margin:8px 0}
 #nbaCoupons .nbc-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
 #nbaCoupons .nbc-card{min-width:0;border:1px solid #49405f;background:#201d2b;border-radius:16px;padding:15px}
 #nbaCoupons .nbc-card h3{margin:0 0 6px;font-size:17px}
 #nbaCoupons .nbc-card .nbc-odds{font-size:30px;font-weight:800;letter-spacing:-.03em;color:#cec3ff}
 #nbaCoupons .nbc-card[data-risk=long] .nbc-odds{color:#f3be84}
 #nbaCoupons .nbc-leg{padding:10px 0;border-top:1px solid #40394c;overflow-wrap:anywhere}
 #nbaCoupons .nbc-leg-title{display:flex;justify-content:space-between;align-items:start;gap:8px}
 #nbaCoupons .nbc-leg-title strong{font-size:14px;min-width:0}
 #nbaCoupons .nbc-price{font-weight:750;color:#c6b8ff;white-space:nowrap;align-self:start}
 #nbaCoupons .nbc-leg small{display:block;color:#b9b0cc;font-size:11px;line-height:1.45;margin:4px 0}
 #nbaCoupons .nbc-hit{display:flex;align-items:center;gap:8px;margin:6px 0}
 #nbaCoupons .nbc-hit>span:first-child{height:5px;border-radius:8px;background:#51465e;flex:1;overflow:hidden}
 #nbaCoupons .nbc-hit i{display:block;height:100%;border-radius:8px;background:#91deb9}
 #nbaCoupons .nbc-hit>span:last-child{font-size:11px;color:#b9b0cc;white-space:nowrap}
 #nbaCoupons .nbc-notice{margin:10px 0;color:#e5c798;font-size:12px}
 #nbaCoupons .nbc-time{font-size:11px;color:#bbb3c9}
 #nbaCoupons .nbc-segment{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:14px 0}
 #nbaCoupons .nbc-segment button{padding:10px 6px;min-width:0;font-size:12px;white-space:normal}
 #nbaCoupons .nbc-segment button[aria-pressed=true]{background:#b4a5ff;color:#211738;border-color:#b4a5ff;font-weight:800}
 #nbaCoupons .nbc-match{border:1px solid #514465;border-radius:15px;background:#201d2b;margin:14px 0;overflow:hidden}
 #nbaCoupons .nbc-match>summary{list-style:none;padding:14px;cursor:pointer;background:#2a2438}
 #nbaCoupons .nbc-match>summary::-webkit-details-marker,#nbaCoupons .nbc-market>summary::-webkit-details-marker{display:none}
 #nbaCoupons .nbc-match>summary::after,#nbaCoupons .nbc-market>summary::after{content:'＋';color:#b4a5ff;float:right}
 #nbaCoupons .nbc-match[open]>summary::after,#nbaCoupons .nbc-market[open]>summary::after{content:'−'}
 #nbaCoupons .nbc-match-title{font-size:16px;display:block;font-weight:800;padding-right:24px}
 #nbaCoupons .nbc-match-meta{display:block;color:#b9b0cc;font-size:12px;margin:5px 0}
 #nbaCoupons .nbc-counts{display:flex;gap:7px;flex-wrap:wrap;margin-top:8px}
 #nbaCoupons .nbc-chip{display:inline-block;font-size:11px;color:#d9cff6;background:#3a304b;border-radius:8px;padding:5px 8px}
 #nbaCoupons .nbc-chip.good{background:#193a30;color:#a6e9c9} #nbaCoupons .nbc-chip.old{background:#483b2d;color:#edca91}
 #nbaCoupons .nbc-match-content{padding:12px}
 #nbaCoupons .nbc-market{border:1px solid #41384e;border-radius:10px;margin:8px 0;background:#191723}
 #nbaCoupons .nbc-market>summary{padding:12px;list-style:none;cursor:pointer;font-size:13px;font-weight:650}
 #nbaCoupons .nbc-market>summary small{display:inline;color:#b9b0cc;margin-left:6px}
 #nbaCoupons .nbc-market-rows{padding:0 10px}
 #nbaCoupons .nbc-raw-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 2px;border-top:1px solid #383244}
 #nbaCoupons .nbc-raw-row>div{min-width:0;overflow-wrap:anywhere;font-size:13px}
 #nbaCoupons .nbc-raw-row small{display:block;font-size:11px;color:#b9b0cc;margin-top:4px}
 #nbaCoupons .nbc-raw-row .nbc-price{font-size:15px;align-self:center}
 #nbaCoupons .nbc-match[open]>.nbc-match-content{display:block}
 @media(max-width:900px){#nbaCoupons .nbc-grid{grid-template-columns:1fr}#nbaCoupons .nbc-match-title{font-size:15px}#nbaCoupons .nbc-segment button{font-size:11px;padding:10px 4px}}
 `;document.head.append(style);
 const today=archiveToday();$('nbcDate').value=today;$('nbcDate').min=today;$('nbcDate').max=archiveDateShift(today,7);
 const nba=$('nba');if(nba){const jump=document.createElement('button');jump.className='primary';jump.type='button';jump.textContent='Kupony NBA · zestawy dnia';jump.dataset.fiGo='nbaCoupons';jump.style.cssText='width:100%;margin-bottom:12px';nba.prepend(jump);}
 let seq=0,running=false,config=null,games=[],details=new Map(),mode='offer',rawIndex=new Map(),ticketCache='',searchTimer=null,openedMatches=new Set(),openedMarkets=new Set();
 const money=x=>Number.isFinite(x)?x.toFixed(2).replace('.',','):'—';
 const mean=(v,n)=>Number.isFinite(v)?money(v)+' ('+n+' wyst.)':'—';
 const label=c=>esc(c.player)+' · '+c.threshold+'+ '+esc(nbcLabel[c.stat]);
 const get=f=>details.get(String(f.id));
 function leg(c,isVerified){
  return '<div class="nbc-leg"><div class="nbc-leg-title"><strong>'+label(c)+'</strong><span class="nbc-price">'+(isVerified?money(c.odds):'brak kursu')+'</span></div><small>'+esc(c.team||'')+' · '+esc(c.fixture.time)+(c.live?' · LIVE (trafienia historyczne, nie szansa na żywo)':'')+'</small><small>Śr. L5: '+mean(c.l5,c.n5)+' · Śr. L10: '+mean(c.l10,c.n10)+'</small><div class="nbc-hit"><span><i style="width:'+Math.round(c.hits/c.n*100)+'%"></i></span><span>'+c.hits+'/'+c.n+' trafień</span></div>'+(isVerified?'<small>'+esc(c.market)+' · '+esc(c.selection)+'</small>':'')+'</div>';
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
  const filter=c=>(stat==='all'||c.stat===stat),find=c=>!search||nbcNorm(c.player+' '+(nbcLabel[c.stat]||'')+' '+c.market).includes(search);
  const fresh=games.flatMap(f=>(get(f)?.verified||[]).filter(c=>filter(c)&&nbcFresh(c,now)));
  const fingerprint=JSON.stringify([config.date,config.n,config.hit,stat,fresh.map(c=>[c.fixture.id,c.playerId,c.stat,c.threshold,c.odds,c.marketId,c.fetchedAt])]);
  if(fingerprint!==ticketCache){
   ticketCache=fingerprint;
   const targets=[{v:2,title:'Kurs około 2,00'},{v:3,title:'Kurs około 3,00'},{v:100,title:'Tasiemka 100+'}];
   $('nbcCards').innerHTML='<div class="card"><h2>Zestawy dnia</h2><p class="muted">Data '+esc(config.date)+' · L'+config.n+' · min. '+Math.round(config.hit*100)+'% trafień. 100+ bez limitu liczby meczów i bez górnego limitu kursu. Jeden typ z meczu, ponieważ kurs łączony w tym samym meczu wymaga wyceny bukmachera. Łączny kurs to iloczyn cen, nie potwierdzenie przyjęcia kuponu.</p><div class="nbc-grid">'+targets.map(t=>{
    const b=nbcBuild(fresh,t.v,now);
    return '<div class="nbc-card" data-risk="'+(t.v===100?'long':'normal')+'"><h3>'+t.title+'</h3>'+(b?'<div class="nbc-odds">'+money(b.odds)+'</div>'+(b.nearTarget===false?'<p class="nbc-notice">Najbliższy dostępny kurs przy aktualnych filtrach, poza zakresem 1,80–2,24.</p>':'')+(b.reached===false?'<p class="nbc-notice">Nie osiągnięto 100. To najwyższy możliwy kurs z aktualnych typów spełniających filtr (różne mecze).</p>':'')+'<p class="nbc-time">'+(b.legs.length===1?'Singiel · 1 mecz':b.legs.length+' różnych meczów')+' · kursy publiczne (zmienne)</p>'+b.legs.map(c=>'<small>'+esc(c.fixture.home)+' – '+esc(c.fixture.away)+'</small>'+leg(c,true)).join(''):'<p class="muted">Nie znaleziono zestawu z aktualnych potwierdzonych kursów w tym zakresie.</p>')+(t.v===100?'<p class="nbc-notice">Bardzo wysokie ryzyko przegranej całego AKO.</p>':'')+'</div>';
   }).join('')+'</div><p class="muted">Przykłady statystyczne, nie gwarancje wyniku. Kadra ESPN nie potwierdza udziału zawodnika w meczu. Kursy LIVE szybko się zmieniają; trafienia historyczne nie uwzględniają aktualnego przebiegu meczu i nie są prawdopodobieństwem LIVE.</p></div>';
  }
  $('nbcNavigator').hidden=false;
  rawIndex=new Map();
  let total=0,live=0;for(const f of games){const item=get(f);total+=item?.offer?.offerCount||0;if(nbcOfferFresh(item?.offer,f,now))live+=item.offer.offerCount||0;}
  $('nbcTotals').textContent=games.length+' meczów · '+total+' pobranych kursów · '+live+' aktualnych · '+fresh.length+' typów zgodnych z filtrem. '+(mode==='offer'?'Pełna oferta obejmuje również rynki nieobsługiwane przez modele.':mode==='filtered'?'Wyłącznie aktualne linie zgodne ze średnią i progiem.':'Średnie bez przypisywania niepotwierdzonych cen.');
  $('nbcCandidates').innerHTML=games.filter(f=>chosen==='all'||String(f.id)===chosen).map((f,i)=>{
   const item=get(f)||{},id=String(f.id),offer=item.offer,active=nbcOfferFresh(offer,f,now),raw=nbcGroupOffer(offer,stat,query),good=(item.verified||[]).filter(c=>filter(c)&&find(c)&&nbcFresh(c,now)),statList=(item.stats||[]).filter(c=>filter(c)&&find(c));
   const expanded=openedMatches.has(id)||chosen===id||i===0&&!openedMatches.size;
   const count=offer?.offerCount||0,rawCount=raw.reduce((s,m)=>s+m.odds.length,0);
   let content='';
   if(mode==='offer'){
    content=(offer&&!active&&count?'<p class="nbc-notice">Kursy archiwalne (ostatnie pobranie). Odśwież przed użyciem; nie są używane w zestawach.</p>':'')+(rawCount?raw.map((m,k)=>{
     const key=id+':'+m.id+':'+k;rawIndex.set(key,m);const open=openedMarkets.has(key);
     return '<details class="nbc-market" data-nbc-market="'+esc(key)+'" '+(open?'open':'')+'><summary>'+esc(m.name)+' <small>('+m.odds.length+')</small></summary><div class="nbc-market-rows">'+(open?rawRows(m):'')+'</div></details>';
    }).join(''):'<p class="muted">'+esc(item.offerStatus||'Nie ma kursów dla wybranego filtra.')+'</p>');
   }else if(mode==='filtered')content=good.length?good.sort((a,b)=>b.hits/b.n-a.hits/a.n||b.odds-a.odds).map(c=>leg(c,true)).join(''):'<p class="muted">'+esc(item.historyStatus==='Historia gotowa.'?'Brak aktualnych typów spełniających filtr.':item.historyStatus||'Pobieranie historii…')+'</p>';
   else content=statList.length?statList.sort((a,b)=>b.hits/b.n-a.hits/a.n||a.player.localeCompare(b.player)).map(c=>leg(c,false)).join(''):'<p class="muted">'+esc(item.historyStatus||'Brak danych statystycznych.')+'</p>';
   return '<details class="nbc-match" data-nbc-match="'+esc(id)+'" '+(expanded?'open':'')+'><summary><span class="nbc-match-title">'+esc(f.home)+' – '+esc(f.away)+'</span><span class="nbc-match-meta">'+esc(f.date)+' · '+esc(f.time)+' czasu PL · '+(f.finished?'Zakończony':f.kickoff*1000<=now?'LIVE / rozpoczęty':'Przed meczem')+'</span><span class="nbc-counts"><span class="nbc-chip '+(active?'good':'old')+'">'+count+' kursów '+(active?'aktywnych':count?'zapisanych':'')+'</span><span class="nbc-chip">'+(offer?.markets?.length||0)+' rynków</span><span class="nbc-chip">'+(item.verified||[]).filter(c=>nbcFresh(c,now)).length+' typów z filtrem</span></span></summary><div class="nbc-match-content">'+(item.offerStatus?'<p class="nbc-time">'+esc(item.offerStatus)+'</p>':'')+content+'</div></details>';
  }).join('')||'<p class="muted">Brak meczów w wybranym dniu.</p>';
 }
 function updateItem(f){
  const item=get(f);if(!item?.analysis)return;
  const c=nbcCollect(item.analysis,item.offer,config.n,config.hit);item.stats=c.stats;item.verified=c.verified;
 }
 function setBusy(b){running=b;$('nbcStart').disabled=b;$('nbcStop').disabled=!b;$('nbcRefresh').disabled=b||!games.length;for(const id of ['nbcDate','nbcN','nbcMin'])$(id).disabled=b;}
 function invalidate(){if(!running){config=null;games=[];details.clear();openedMatches.clear();openedMarkets.clear();rawIndex.clear();ticketCache='';$('nbcCards').innerHTML='';$('nbcCandidates').innerHTML='';$('nbcNavigator').hidden=true;$('nbcRefresh').disabled=true;$('nbcStatus').textContent='Zmieniono ustawienia. Pobierz mecze ponownie.';}}
 for(const id of ['nbcDate','nbcN','nbcMin'])$(id).onchange=invalidate;
 $('nbcStat').onchange=render;$('nbcMatch').onchange=render;
 $('nbcSearch').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(render,180);};
 root.addEventListener('click',e=>{const b=e.target.closest('button[data-nbc-mode]');if(!b)return;mode=b.dataset.nbcMode;for(const x of root.querySelectorAll('button[data-nbc-mode]'))x.setAttribute('aria-pressed',String(x.dataset.nbcMode===mode));render();});
 $('nbcCandidates').addEventListener('toggle',e=>{const t=e.target;if(t?.dataset?.nbcMarket&&t.open){const m=rawIndex.get(t.dataset.nbcMarket),box=t.querySelector('.nbc-market-rows');if(m&&box&&!box.innerHTML)box.innerHTML=rawRows(m);}},true);
 $('nbcStop').onclick=()=>{seq++;setBusy(false);$('nbcStatus').textContent='Przerwano. Pokazano tylko pobrane dane.';render();};
 async function fetchOffers(my,fs){
  $('nbcProgress').max=Math.max(1,fs.length);$('nbcProgress').value=0;
  for(let i=0;i<fs.length;i++){
   const f=fs[i],item=get(f);if(my!==seq)return;
   $('nbcStatus').textContent='Superbet '+(i+1)+'/'+fs.length+' · '+f.home+' – '+f.away;
   if(f.finished){item.offerStatus='Mecz zakończony.';continue;}
   try{const offer=await callApi('nba/coupon-quotes',{date:config.date,id:f.id});if(my!==seq)return;item.offer=offer;item.offerStatus=offer.matched?(offer.live?'LIVE · ':'')+(offer.offerCount||0)+' aktywnych kursów w chwili pobrania · '+(offer.fetchedAt?new Date(offer.fetchedAt).toLocaleTimeString('pl-PL',{hour:'2-digit',minute:'2-digit'}):'')+(offer.reason?' · '+offer.reason:''):(offer.reason||'Brak oferty.');updateItem(f);}
   catch(e){if(my!==seq)return;item.offerStatus='Nie udało się odświeżyć: '+e.message;}
   $('nbcProgress').value=i+1;render();
  }
 }
 function finishStatus(){const ready=games.filter(f=>get(f)?.analysis).length,active=games.reduce((s,f)=>s+(nbcOfferFresh(get(f)?.offer,f)?get(f).offer.offerCount||0:0),0);$('nbcStatus').textContent='Gotowe: '+games.length+' meczów · '+active+' aktualnych kursów · '+ready+' meczów z historią.';}
 $('nbcRefresh').onclick=async()=>{if(running||!config)return;const my=++seq;setBusy(true);try{await fetchOffers(my,games);if(my===seq)finishStatus();}finally{if(my===seq){setBusy(false);render();}}};
 $('nbcStart').onclick=async()=>{
  if(running)return;const my=++seq;
  config={date:$('nbcDate').value,n:Number($('nbcN').value),hit:Number($('nbcMin').value)/100};games=[];details.clear();openedMatches.clear();openedMarkets.clear();ticketCache='';$('nbcMatch').replaceChildren(new Option('Wszystkie mecze','all'));$('nbcSearch').value='';setBusy(true);render();
  $('nbcStatus').textContent='Pobieranie terminarza NBA…';$('nbcProgress').value=0;
  try{
   const schedule=await callApi('nba/fixtures',{date:config.date});if(my!==seq)return;
   games=(schedule.matches||[]).filter(f=>!f.finished&&!/postpon|cancel|suspend/i.test(f.status||'')).sort((a,b)=>a.kickoff-b.kickoff);
   for(const f of games){details.set(String(f.id),{offerStatus:'Oczekuje na ofertę Superbet…',historyStatus:'Oczekuje na historię ESPN…',verified:[],stats:[]});$('nbcMatch').add(new Option(f.time+' · '+f.home+' – '+f.away,String(f.id)));}
   render();if(!games.length){$('nbcStatus').textContent='Brak niezakończonych meczów na wybraną datę (czas Polski).';return;}
   // Offer is independent of historical coverage; show all markets first.
   await fetchOffers(my,games);if(my!==seq)return;
   $('nbcProgress').max=games.length;$('nbcProgress').value=0;
   for(let i=0;i<games.length;i++){
    const f=games[i],item=get(f);$('nbcStatus').textContent='Historia ESPN '+(i+1)+'/'+games.length+' · '+f.home;
    try{const d=await callApi('nba/analysis',{date:config.date,id:f.id,n:Math.max(10,config.n+5)});if(my!==seq)return;if(String(d.fixture?.id)!==String(f.id))throw Error('Niespójny mecz.');item.analysis=d;item.historyStatus='Historia gotowa.';updateItem(f);}
    catch(e){if(my!==seq)return;item.historyStatus='Historia niedostępna: '+e.message;}
    $('nbcProgress').value=i+1;render();
   }
   const stale=games.filter(f=>!f.finished&&get(f)?.offer?.matched&&Date.now()-Date.parse(get(f).offer.fetchedAt)>(get(f).offer.live?15000:120000));
   if(stale.length)await fetchOffers(my,stale);
   if(my===seq)finishStatus();
  }catch(e){if(my===seq)$('nbcStatus').textContent=e.message;}
  finally{if(my===seq){setBusy(false);render();}}
 };
 setInterval(()=>{if(config&&document.body.dataset.view==='nbaCoupons'&&!running)render();},5000);
})();
