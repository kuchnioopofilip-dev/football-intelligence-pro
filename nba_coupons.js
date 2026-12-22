/* Daily NBA player milestones, read-only verified Superbet quotes. */
const nbcStats=['PTS','REB','AST','3PTMade','STL','BLK','PR','PA','RA','PRA'];
const nbcLabel={PTS:'punktów',REB:'zbiórek',AST:'asyst','3PTMade':'trafionych trójek',STL:'przechwytów',BLK:'bloków',PR:'punktów + zbiórek',PA:'punktów + asyst',RA:'zbiórek + asyst',PRA:'punktów + zbiórek + asyst'};
const nbcLadders={PTS:[5,10,15,20,25,30,35,40,45,50],REB:[3,5,7,10,12,15,20],AST:[3,5,7,10,12,15,20],'3PTMade':[1,2,3,4,5,6,7],STL:[1,2,3],BLK:[1,2,3],PR:[10,15,20,25,30,35,40,45,50],PA:[10,15,20,25,30,35,40,45,50],RA:[5,7,10,12,15,20,25],PRA:[15,20,25,30,35,40,45,50,55,60]};
function nbcNorm(s){return String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/ł/g,'l').replace(/[^a-z0-9]+/g,' ').trim();}
function nbcPlayerRows(p,n,key){
 const rows=(Array.isArray(p?.history)?p.history:[]).slice(0,n);
 const values=rows.map(r=>r.stats?.[key]).filter(v=>Number.isFinite(v)&&v>=0&&Number.isInteger(v));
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
 return {fixture:f,player:String(p.name),playerId:String(p.id),stat,threshold,mean:chosen.mean,n:chosen.n,hits,p:(hits+1)/(chosen.n+2),l5:a.mean,l10:b.mean,n5:a.n,n10:b.n,team:team.name,odds:quote?.price??null,market:quote?.market??null,selection:quote?.selection??null,fetchedAt:quote?.fetchedAt??null};
}
function nbcCollect(d,offer,n,minHit,now=Date.now()){
 const f=d?.fixture;if(!f||f.finished||f.kickoff*1000<=now||!Array.isArray(d.teams))return {verified:[],stats:[]};
 const verified=[],stats=[],all=[];
 for(const t of d.teams)for(const p of t.players||[]){if(p.inRoster&&t.rosterAvailable)all.push({t,p,side:String(t.id)===String(f.homeId)?'1':String(t.id)===String(f.awayId)?'2':null});}
 // Read-only statistical fallback: highest historical-average milestone, no price.
 for(const {t,p} of all)for(const stat of nbcStats){
  const avg=nbcPlayerRows(p,n,stat).mean;if(avg===null)continue;
  const lines=nbcLadders[stat].filter(x=>x<=avg).reverse();
  const c=lines.map(k=>nbcCandidate(p,t,f,stat,k,n,null,minHit)).find(Boolean);if(c)stats.push(c);
 }
 const fetchTime=Date.parse(offer?.fetchedAt);
 if(!offer?.matched||!Number.isFinite(fetchTime)||fetchTime>now+60000||now-fetchTime>180000)return {verified,stats};
 const map=new Map();
 for(const q of offer.quotes||[]){
  if(!Number.isFinite(q.price)||q.price<=1||q.price>10000||!nbcStats.includes(q.stat))continue;
  const matches=all.filter(x=>x.side&&nbcNorm(x.p.name)===nbcNorm(q.player)&&(!q.teamSide||q.teamSide===x.side));
  if(matches.length!==1)continue;
  const {p,t}=matches[0];
  const c=nbcCandidate(p,t,f,q.stat,q.threshold,n,{...q,fetchedAt:offer.fetchedAt},minHit);
  if(!c)continue;
  const id=[c.playerId,c.stat,c.threshold].join('|');
  map.set(id,map.has(id)?null:c);
 }
 for(const v of map.values())if(v)verified.push(v);
 return {verified,stats};
}
function nbcFresh(c,now=Date.now()){const at=Date.parse(c.fetchedAt);return Number.isFinite(c.odds)&&c.odds>1&&Number.isFinite(at)&&at<=now+60000&&now-at<=180000&&c.fixture.kickoff*1000>now;}
function nbcBuild(rows,target,now=Date.now()){
 const grouped=new Map();
 for(const r of rows.filter(c=>nbcFresh(c,now))){
  const k=String(r.fixture.id);if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(r);
 }
 // Disallow same-match multiplication: ordinary AKO product only.
 const max=target>=100?14:6,lo=target>=100?100:target*.90,hi=target>=100?250:target*1.12;
 const limit=Math.log(hi),goal=Math.log(target);
 let states=[{rows:[],log:0,quality:0}];
 for(const group of grouped.values()){
  // Preserve odds diversity, select the better historical rate in each bin.
  const bins=new Map();
  for(const r of group){const key=Math.round(Math.log(r.odds)*20);const old=bins.get(key);if(!old||r.p>old.p||(r.p===old.p&&r.threshold>old.threshold))bins.set(key,r);}
  const options=[...bins.values()].sort((a,b)=>b.p-a.p||a.odds-b.odds).slice(0,42);
  const expanded=states.slice();
  for(const st of states){if(st.rows.length>=max)continue;for(const r of options){
   const log=st.log+Math.log(r.odds);if(log>limit+1e-10)continue;
   expanded.push({rows:[...st.rows,r],log,quality:st.quality+Math.log(r.p)});
  }}
  // Keep the most reliable path for a narrow log-price bucket and count.
  const best=new Map();
  for(const st of expanded){const k=st.rows.length+'|'+Math.round(st.log*160);const old=best.get(k);if(!old||st.quality>old.quality)best.set(k,st);}
  states=[...best.values()].sort((a,b)=>Math.abs(a.log-goal)-Math.abs(b.log-goal)||b.quality-a.quality).slice(0,4200);
 }
 const valid=states.filter(s=>s.rows.length>=2&&Math.exp(s.log)>=lo-1e-9&&Math.exp(s.log)<=hi+1e-9);
 const best=valid.sort((a,b)=>Math.abs(a.log-goal)-Math.abs(b.log-goal)||b.quality-a.quality||a.rows.length-b.rows.length)[0];
 return best?{legs:best.rows,odds:Math.exp(best.log)}:null;
}
(function(){
 const root=$('nbaCoupons');if(!root)return;
 const html='<div class="card nbc-head"><h2>Kupony NBA</h2><p class="muted">Przykładowe zestawy na dzień w Polsce. Linie nie wyższe od średniej zawodnika, wymagany udział trafień w ostatnich występach. Kursy tylko z aktywnej oferty Superbet PL.</p><div class="grid"><div><label>Data meczów (Polska)</label><input id="nbcDate" type="date"></div><div><label>Ostatnie występy</label><select id="nbcN"><option value="5">5</option><option value="10" selected>10</option></select></div><div><label>Minimum trafień historycznych (%)</label><select id="nbcMin"><option value="50">50%</option><option value="60" selected>60%</option><option value="70">70%</option><option value="80">80%</option><option value="90">90%</option></select></div><div><label>Statystyka</label><select id="nbcStat"><option value="all">Wszystkie statystyki</option>'+nbcStats.map(k=>'<option value="'+k+'">'+esc(nbcLabel[k])+'</option>').join('')+'</select></div></div><div class="actions"><button id="nbcStart" class="primary" type="button">Generuj zestawy</button><button id="nbcStop" type="button" disabled>Przerwij</button></div><progress id="nbcProgress" value="0" max="1"></progress><p id="nbcStatus" class="muted" role="status" aria-live="polite">Wybierz dzień i uruchom analizę.</p></div><div id="nbcCards"></div><div id="nbcCandidates"></div>';
 root.innerHTML=html;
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
 #nbaCoupons .nbc-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 18px}
 #nbaCoupons .nbc-notice{margin:10px 0;color:#e5c798;font-size:12px}
 #nbaCoupons .nbc-time{font-size:11px;color:#bbb3c9}
 @media(max-width:900px){#nbaCoupons .nbc-grid{grid-template-columns:1fr}#nbaCoupons .nbc-list{grid-template-columns:1fr}}
 `;document.head.append(style);
 const today=archiveToday();$('nbcDate').value=today;$('nbcDate').min=today;$('nbcDate').max=archiveDateShift(today,7);
 const nba=$('nba');if(nba){const jump=document.createElement('button');jump.className='primary';jump.type='button';jump.textContent='Kupony NBA · zestawy dnia';jump.dataset.fiGo='nbaCoupons';jump.style.cssText='width:100%;margin-bottom:12px';nba.prepend(jump);}
 let seq=0,running=false,verified=[],stats=[],coverage=[],config=null,stamp=null;
 const money=x=>Number.isFinite(x)?x.toFixed(2).replace('.',','):'—';
 const mean=(v,n)=>Number.isFinite(v)?money(v)+' ('+n+' wyst.)':'—';
 const label=c=>esc(c.player)+' · '+c.threshold+'+ '+esc(nbcLabel[c.stat]);
 function leg(c,isVerified){
  return '<div class="nbc-leg"><div class="nbc-leg-title"><strong>'+label(c)+'</strong><span class="nbc-price">'+(isVerified?money(c.odds):'brak kursu')+'</span></div><small>'+esc(c.fixture.home)+' – '+esc(c.fixture.away)+' · '+esc(c.fixture.time)+'</small><small>Śr. L5: '+mean(c.l5,c.n5)+' · Śr. L10: '+mean(c.l10,c.n10)+'</small><div class="nbc-hit"><span><i style="width:'+Math.round(c.hits/c.n*100)+'%"></i></span><span>'+c.hits+'/'+c.n+' trafień</span></div>'+(isVerified?'<small>'+esc(c.market)+' · '+esc(c.selection)+'</small>':'')+'</div>';
 }
 function render(){
  if(!config)return;
  const selected=$('nbcStat').value,filter=c=>selected==='all'||c.stat===selected,now=Date.now();
  const fresh=verified.filter(c=>filter(c)&&nbcFresh(c,now)),statList=stats.filter(c=>filter(c)&&c.fixture.kickoff*1000>now);
  const targets=[{v:2,title:'Kurs około 2,00'},{v:3,title:'Kurs około 3,00'},{v:100,title:'Tasiemka 100+'}];
  $('nbcCards').innerHTML='<div class="card"><h2>Zestawy dnia</h2><p class="muted">Data '+esc(config.date)+' · L'+config.n+' · min. '+Math.round(config.hit*100)+'% trafień. Jeden typ z jednego meczu, aby nie mnożyć zależnych kursów. Łączny kurs to iloczyn cen, nie potwierdzenie przyjęcia kuponu.</p><div class="nbc-grid">'+targets.map(t=>{
   const b=nbcBuild(fresh,t.v,now);
   return '<div class="nbc-card" data-risk="'+(t.v===100?'long':'normal')+'"><h3>'+t.title+'</h3>'+(b?'<div class="nbc-odds">'+money(b.odds)+'</div><p class="nbc-time">'+b.legs.length+' niezależnych meczów · kursy publiczne (zmienne)</p>'+b.legs.map(c=>leg(c,true)).join(''):'<p class="muted">Nie znaleziono zestawu z potwierdzonych kursów w tym zakresie.</p>')+(t.v===100?'<p class="nbc-notice">Bardzo wysoka wariancja. Jeden nietrafiony typ wystarczy do przegranej całego AKO.</p>':'')+'</div>';
  }).join('')+'</div><p class="muted">To przykłady statystyczne, nie gwarancje wyniku. Kadra ESPN nie potwierdza udziału zawodnika w meczu. Kursy mogą zmienić się w każdej chwili; sprawdź je u bukmachera.</p></div>';
  const list=fresh.sort((a,b)=>b.hits/b.n-a.hits/a.n||b.odds-a.odds).slice(0,100);
  const sorted=statList.sort((a,b)=>b.hits/b.n-a.hits/a.n||a.player.localeCompare(b.player)).slice(0,80);
  const stale=verified.filter(filter).length-fresh.length;
  $('nbcCandidates').innerHTML='<div class="card"><h2>Potwierdzone linie · '+fresh.length+'</h2>'+(stale?'<p class="nbc-notice">Część kursów wygasła. Uruchom ponownie generowanie.</p>':'')+(list.length?'<div class="nbc-list">'+list.map(c=>leg(c,true)).join('')+'</div>':'<p class="muted">Nie ma aktualnie potwierdzonych linii w tym filtrze.</p>')+'</div>'+(sorted.length?'<div class="card"><h2>Analiza średnich · bez cen</h2><p class="muted">Milestony statystyczne, niezweryfikowana dostępność na Superbet. Nie liczymy z nich kursu AKO.</p><div class="nbc-list">'+sorted.map(c=>leg(c,false)).join('')+'</div></div>':'')+(coverage.length?'<div class="card"><h3>Pokrycie danych</h3>'+coverage.map(x=>'<p class="nbc-time">'+esc(x)+'</p>').join('')+'</div>':'');
 }
 function invalidate(){if(!running){config=null;verified=[];stats=[];coverage=[];$('nbcCards').innerHTML='';$('nbcCandidates').innerHTML='';$('nbcStatus').textContent='Zmieniono ustawienia. Uruchom analizę ponownie.';}}
 for(const id of ['nbcDate','nbcN','nbcMin'])$(id).onchange=invalidate;
 $('nbcStat').onchange=render;
 $('nbcStop').onclick=()=>{seq++;running=false;$('nbcStart').disabled=false;$('nbcStop').disabled=true;$('nbcStatus').textContent='Przerwano. Pokazano tylko pobrane dane.';for(const id of ['nbcDate','nbcN','nbcMin'])$(id).disabled=false;render();};
 $('nbcStart').onclick=async()=>{
  if(running)return;const my=++seq;running=true;
  const day=$('nbcDate').value,n=Number($('nbcN').value),hit=Number($('nbcMin').value)/100;
  config={date:day,n,hit};verified=[];stats=[];coverage=[];render();
  $('nbcStart').disabled=true;$('nbcStop').disabled=false;for(const id of ['nbcDate','nbcN','nbcMin'])$(id).disabled=true;
  $('nbcStatus').textContent='Pobieranie terminarza NBA…';$('nbcProgress').value=0;
  try{
   const schedule=await callApi('nba/fixtures',{date:day});if(my!==seq)return;
   const games=(schedule.matches||[]).filter(f=>!f.finished&&f.kickoff*1000>Date.now()&&!/postpon|cancel|suspend/i.test(f.status||'')).slice(0,16);
   $('nbcProgress').max=Math.max(1,games.length);
   if(!games.length){$('nbcStatus').textContent='Brak jeszcze nierozpoczętych meczów na wybraną datę (czas Polski).';return;}
   // History first; quote refresh after all analyses avoids stale odds for early games.
   const analyses=[];
   for(let i=0;i<games.length;i++){
    const f=games[i];$('nbcStatus').textContent='Historia '+(i+1)+'/'+games.length+' · '+f.home+' – '+f.away;
    try{const d=await callApi('nba/analysis',{date:day,id:f.id,n:Math.max(10,n+5)});if(my!==seq)return;if(String(d.fixture?.id)!==String(f.id))throw Error('Niespójny mecz.');analyses.push(d);const c=nbcCollect(d,null,n,hit);stats.push(...c.stats);}
    catch(e){if(my!==seq)return;coverage.push(f.home+' – '+f.away+': historia niedostępna ('+e.message+').');}
    $('nbcProgress').value=i+1;
   }
   $('nbcProgress').max=Math.max(1,analyses.length);$('nbcProgress').value=0;
   for(let i=0;i<analyses.length;i++){
    const d=analyses[i],f=d.fixture;if(my!==seq)return;
    $('nbcStatus').textContent='Sprawdzam Superbet '+(i+1)+'/'+analyses.length+' · '+f.home;
    try{const q=await callApi('nba/coupon-quotes',{date:day,id:f.id});if(my!==seq)return;const c=nbcCollect(d,q,n,hit);verified.push(...c.verified);coverage.push(f.home+' – '+f.away+': '+c.verified.length+' zgodnych linii'+(q.reason?' · '+q.reason:'')+'.');}
    catch(e){if(my!==seq)return;coverage.push(f.home+' – '+f.away+': kursy niedostępne ('+e.message+').');}
    $('nbcProgress').value=i+1;render();
   }
   stamp=Date.now();$('nbcStatus').textContent='Gotowe: '+analyses.length+'/'+games.length+' meczów z historią, '+verified.filter(c=>nbcFresh(c,stamp)).length+' aktualnych linii. '+(verified.length?'':'Brak zweryfikowanych kursów — pokazano tylko statystyki.');
  }catch(e){if(my===seq)$('nbcStatus').textContent=e.message;}
  finally{if(my===seq){running=false;$('nbcStart').disabled=false;$('nbcStop').disabled=true;for(const id of ['nbcDate','nbcN','nbcMin'])$(id).disabled=false;render();}}
 };
 // Automatically remove expired prices while the panel is visible; no new calls.
 setInterval(()=>{if(config&&document.body.dataset.view==='nbaCoupons'&&!running)render();},30000);
})();
