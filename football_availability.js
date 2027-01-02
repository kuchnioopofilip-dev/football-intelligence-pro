/* A conservative, uncalibrated scenario correction to the selected score
   distribution. Compare availability to the SAME weighted historical sample.
   Never change historical coverage or fabricate missing injury/minute data. */
const faClamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const faStatus={Out:'Nie zagra',Suspended:'Zawieszony',Doubtful:'Mało prawdopodobny występ',Questionable:'Niepewny występ','Day-To-Day':'Niepewny występ',Probable:'Prawdopodobny występ'};
function faPosition(value){
 const s=String(value||'').trim().toLowerCase();
 if(/^(g|gk)$|goalkeeper|bramkarz/.test(s))return 'G';
 if(/^(d|df|cb|lb|rb|lwb|rwb)$|defend|back|obroń/.test(s))return 'D';
 if(/^(m|mf|dm|cm|am|lm|rm|cdm|cam)$|midfield|pomoc/.test(s))return 'M';
 if(/^(f|fw|st|cf|lw|rw)$|forward|striker|winger|attack|napast/.test(s))return 'F';
 return null;
}
function faSampleMatches(rows,history){
 return Array.isArray(rows)&&Array.isArray(history)&&rows.length===history.length&&rows.every((r,i)=>{
  const x=history[i];return x&&r.v===x.venue&&r.gf===x.own?.Goals&&r.ga===x.opp?.Goals;
 });
}
function faMean(rows,key){
 const v=rows.map(r=>r.stats?.[key]).filter(x=>Number.isFinite(x)&&x>=0);
 return v.length>=3&&v.length>=.8*rows.length?v.reduce((s,x)=>s+x,0)/v.length:null;
}
function faRole(player,started){
 const roles=new Map();for(const r of started){const k=faPosition(r.position);if(k)roles.set(k,(roles.get(k)||0)+1);}
 const position=[...roles].sort((a,b)=>b[1]-a[1])[0]?.[0]||faPosition(player?.position);
 if(!position||started.length<3)return null;
 const mins=faMean(started,'minutes'),minutes=Number.isFinite(mins)&&mins>0&&mins<=120?mins:null;
 // All coefficients are intentionally small role proxies. A substitute
 // replaces a missing starter; a goal scorer's whole output is not lost.
 const weights={G:[0,.065],D:[.015,.05],M:[.04,.028],F:[.065,.01]}[position];
 const goals=faMean(started,'goals'),assists=faMean(started,'assists');
 const actions=['tackles','interceptions','clearances','blockedShots'].map(k=>faMean(started,k)).filter(Number.isFinite);
 const saves=faMean(started,'saves');
 const attackBonus=Math.min(.06,.08*((goals??0)+.7*(assists??0)));
 const defBonus=position==='G'?Math.min(.02,.004*(saves??0)):Math.min(.02,.004*actions.reduce((s,x)=>s+x,0));
 const scale=minutes===null?1:faClamp(minutes/90,.5,1.05);
 return {position,minutes,goals,assists,attack:(weights[0]+attackBonus)*scale,defence:(weights[1]+defBonus)*scale};
}
function faEstimateTeam(t,players,history,half,now){
 const model={id:t.id,name:t.name,side:t.side,reportAvailable:t.reportAvailable===true,asOf:t.asOf,lineupAsOf:t.lineupAsOf,
  reportReason:t.reportReason,entries:[],attackLog:0,defenceLog:0,covered:0,total:history.length,estimated:0,partial:false};
 const hs=Array.isArray(t.history)?t.history:[];
 const samples=history.map((h,i)=>({id:String(h.id),starters:hs.find(x=>String(x.id)===String(h.id))?.starters,q:half?2**(-i/half):1}))
  .filter(x=>Array.isArray(x.starters)&&x.starters.length===11&&new Set(x.starters).size===11);
 model.covered=samples.length;
 const full=samples.length>=5&&samples.length>=.8*history.length;
 const weights=samples.reduce((s,x)=>s+x.q,0);
 const map=new Map((players||[]).map(p=>[String(p.id),p]));
 const lineup=Array.isArray(t.lineup)&&t.lineup.length===11&&new Set(t.lineup).size===11&&Number.isFinite(t.lineupAsOf)&&now-t.lineupAsOf<=20*60?new Set(t.lineup):null;
 model.lineupAvailable=!!lineup;
 const reportFresh=model.reportAvailable&&Number.isFinite(t.asOf)&&now-t.asOf<=20*60&&t.asOf<=now+300;
 model.reportAvailable=reportFresh;
 const records=new Map();
 for(const entry of t.entries||[]){
  const id=entry.id==null?null:String(entry.id);
  if(!id){model.entries.push({...entry,delta:null});model.partial=true;continue;}
  if(records.has(id)){const old=records.get(id);records.set(id,{...old,weight:null,limitation:'Sprzeczne wpisy ESPN.'});}
  else records.set(id,entry);
 }
 const ids=new Set(records.keys());
 if(lineup)for(const id of map.keys())ids.add(id);
 if(lineup)for(const id of lineup)ids.add(id);
 for(const id of ids){
  const p=map.get(id),entry=records.get(id),starts=samples.filter(x=>x.starters.includes(id)),past=weights?starts.reduce((s,x)=>s+x.q,0)/weights:null;
  const isStarter=lineup?.has(id),onBench=lineup&&!isStarter&&(t.roster||[]).includes(id);
  const name=p?.name||entry?.name||'Zawodnik ESPN '+id;
  // Do not list every unchanged reserve. Unknown new starting players are
  // marked partial rather than assigned an invented skill.
  if(!entry&&(!lineup||!isStarter&&starts.length<3))continue;
  const row={...entry,id,name,position:p?.position||'',starts:starts.length,past,delta:null,minutes:null,attackLog:null,defenceLog:null,
     lineupStatus:lineup?(isStarter?'Pierwszy skład':onBench?'Ławka rezerwowych':'Poza opublikowanym składem'):null};
  if(!full){row.limitation='Za mało kompletnych pierwszych składów w historii.';model.partial=true;model.entries.push(row);continue;}
  if(!p||starts.length<3){
   row.limitation='Mniej niż 3 znane występy od początku — wpływ nieoszacowany.';model.partial=true;model.entries.push(row);continue;
  }
  let delta;
  if(lineup){
   // A selected XI takes precedence over an earlier injury notice. The
   // same absence is never subtracted twice. Bench is not a confirmed injury.
   delta=(isStarter?1:0)-past;
   if(onBench&&delta<0)delta*=.65;
  }else if(entry&&(reportFresh||entry.matchSpecific===true)&&Number.isFinite(entry.weight)&&entry.weight>=0&&entry.weight<=1){
   delta=-Math.max(0,entry.weight-(1-past));
  }else{
   row.limitation=entry?.limitation||'Brak aktualnego potwierdzenia nieobecności.';model.partial=true;model.entries.push(row);continue;
  }
  if(Math.abs(delta)<.005){row.delta=0;row.attackLog=0;row.defenceLog=0;row.limitation='Obecna dostępność jest już odzwierciedlona w historii.';model.estimated++;if(entry||lineup&&!isStarter)model.entries.push(row);continue;}
  const played=(p.history||[]).filter(r=>r.starter===true&&starts.some(x=>x.id===String(r.id)));
  const role=faRole(p,played);
  if(!role){row.limitation='Brak potwierdzonej pozycji lub statystyk występów.';model.partial=true;model.entries.push(row);continue;}
  row.delta=delta;row.minutes=role.minutes;row.goals=role.goals;row.assists=role.assists;row.position={G:'Bramkarz',D:'Obrońca',M:'Pomocnik',F:'Napastnik'}[role.position];
  row.attackLog=role.attack*delta;row.defenceLog=role.defence*delta;
  row.limitation=null;model.estimated++;model.attackLog+=row.attackLog;model.defenceLog+=row.defenceLog;model.entries.push(row);
 }
 model.attackLog=faClamp(model.attackLog,-.18,.18);model.defenceLog=faClamp(model.defenceLog,-.18,.18);
 if(!lineup&&!reportFresh&&!t.matchSpecificReport)model.partial=true;
 // Sort by influence, keeping unestimated reported absences visible.
 model.entries.sort((a,b)=>Math.abs(b.attackLog||0)+Math.abs(b.defenceLog||0)-Math.abs(a.attackLog||0)-Math.abs(a.defenceLog||0));
 return model;
}
function footballAvailabilityApply(m,d,opt,now=Date.now()/1000){
 const r=d?.players?.availability;
 if(!r)return m; // intentionally no current adjustments for lightweight or historical scans
 const unavailable=reason=>({...m,availability:{source:'ESPN',applied:false,reason,teams:(r.teams||[]).map(t=>({...t,reportAvailable:false,lineupAvailable:false})),asOf:r.asOf}});
 if(m.availability)return m; // never apply twice
 if(!Number.isFinite(d.fixture?.kickoff)||now>=d.fixture.kickoff||d.fixture.kickoff-now>36*3600||!r.available||
    !Number.isFinite(r.asOf)||now-r.asOf>20*60||r.asOf>now+300)return unavailable(r.available?'Raport jest już nieaktualny lub mecz nie jest przed rozpoczęciem. Pobierz analizę ponownie.':r.reason||'Brak aktualnego raportu przedmeczowego.');
 if(!faSampleMatches(m.h,d.historyH)||!faSampleMatches(m.a,d.historyA))return unavailable('Zmieniono próbę historii. Pobierz analizę ponownie dla tego zakresu.');
 const reports=Array.isArray(r.teams)?r.teams:[];
 const teams=['home','away'].map((side,i)=>{
  const id=String(d.fixture[side+'Id']),t=reports.find(t=>t.side===side&&String(t.id)===id),p=d.players.teams?.find(p=>p.side===side&&String(p.id)===id);
  if(!t)return {id,name:d.fixture[side],side,partial:true,estimated:0,attackLog:0,defenceLog:0,entries:[]};
  return faEstimateTeam(t,p?.players,i?d.historyA:d.historyH,opt.half,now);
 });
 const [h,a]=teams;
 // Stronger own attack raises own goals; stronger own defence lowers opponent goals.
 const scaleH=Math.exp(faClamp(h.attackLog-a.defenceLog,-.24,.24)),scaleA=Math.exp(faClamp(a.attackLog-h.defenceLog,-.24,.24));
 const baseline={lh:m.lh,la:m.la,home:m.home,draw:m.draw,away:m.away};
 const estimated=teams.some(t=>t.estimated>0);
 const applied=estimated&&(Math.abs(scaleH-1)>1e-8||Math.abs(scaleA-1)>1e-8);
 const partial=teams.some(t=>t.partial);
 const availability={source:'ESPN',applied,baseline,scaleH,scaleA,partial,teams,asOf:r.asOf,
  reason:applied?'Uwzględniono potwierdzone informacje o dostępności.':estimated?'Dane dostępności nie wymagają dodatkowej korekty względem historii.':'Brak danych pozwalających oszacować dodatkowy wpływ. Model bazowy bez zmian.'};
 if(!applied)return {...m,availability};
 const lh=m.lh*scaleH,la=m.la*scaleA,bayes=String(m.goalModel||'').includes('Gamma');
 const hp=routeMarginal(lh,m.h,opt.half,opt.s,bayes),ap=routeMarginal(la,m.a,opt.half,opt.s,bayes);
 const cells=[];for(let i=0;i<hp.length;i++)for(let j=0;j<ap.length;j++)cells.push({i,j,p:hp[i]*ap[j]});
 const prob=fn=>cells.reduce((s,c)=>s+(fn(c)?c.p:0),0);
 return {...m,lh,la,hp,ap,cells,prob,home:prob(c=>c.i>c.j),draw:prob(c=>c.i===c.j),away:prob(c=>c.i<c.j),btts:prob(c=>c.i>0&&c.j>0),availability};
}
function footballAvailabilityCard(m){
 const r=m.availability;if(!r)return '';
 const signed=v=>(v>=0?'+':'')+(100*v).toLocaleString('pl-PL',{maximumFractionDigits:1})+' pp';
 const ts=Number.isFinite(r.asOf)?new Date(r.asOf*1000).toLocaleTimeString('pl-PL',{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit'}):'—';
 let html='<div class="card"><h3>Dostępność zawodników i składy</h3><p class="muted">ESPN · '+esc(ts)+' czasu PL</p><p><strong>'+esc(r.applied?(r.partial?'Korekta uwzględniona częściowo':'Korekta uwzględniona'): 'Model bazowy bez dodatkowej korekty')+'</strong></p><p class="muted">'+esc(r.reason||'')+'</p>';
 if(r.applied&&r.baseline){
  html+=pair('Gospodarze: przed → po',pct(r.baseline.home)+' → '+pct(m.home)+' ('+signed(m.home-r.baseline.home)+')')
   +pair('Remis: przed → po',pct(r.baseline.draw)+' → '+pct(m.draw)+' ('+signed(m.draw-r.baseline.draw)+')')
   +pair('Goście: przed → po',pct(r.baseline.away)+' → '+pct(m.away)+' ('+signed(m.away-r.baseline.away)+')')
   +pair('Oczekiwane gole H / A',fmt(r.baseline.lh)+' / '+fmt(r.baseline.la)+' → '+fmt(m.lh)+' / '+fmt(m.la));
 }
 for(const t of r.teams||[]){
  const rows=t.entries||[],inj=rows.filter(x=>x.status);
  html+='<h4>'+esc(t.name||'Drużyna')+'</h4><small>'+esc(t.lineupAvailable?'Opublikowany pierwszy skład ESPN': 'Brak potwierdzonego pierwszego składu')+' · '+esc(t.reportAvailable?'Raport absencji dostępny':'Raport absencji niedostępny')+'</small>';
  if(Number.isFinite(t.covered))html+='<p class="muted">Kompletne składy historyczne: '+t.covered+'/'+t.total+'.</p>';
  if(!inj.length)html+='<p class="muted">Brak zgłoszonych absencji w dostępnych danych — nie oznacza braku kontuzji.</p>';
  if(rows.length){
   html+='<details><summary>Zmiany składu i wpływ zawodników ('+rows.length+')</summary>';
   for(const e of rows){
    const status=[e.status?(faStatus[e.status]||e.status):null,e.lineupStatus].filter(Boolean).join(' · ');
    const impact=Number.isFinite(e.delta)?e.delta===0?'Bez dodatkowego wpływu':(e.delta<0?'Osłabienie':'Wzmocnienie'):'Nieoszacowane';
    html+='<div class="pair" style="align-items:flex-start;gap:12px"><div style="min-width:0;flex:1"><b>'+esc(e.name)+'</b><div><small>'+esc(status)+'</small></div><small>'+esc([e.position,Number.isFinite(e.past)?'Udział w pierwszym składzie: '+Math.round(e.past*100)+'%':null,Number.isFinite(e.minutes)?'Śr. '+fmt(e.minutes)+' min':Number.isFinite(e.starts)&&e.starts>=3?'Minuty niepotwierdzone':null,e.limitation].filter(Boolean).join(' · '))+'</small></div><b style="text-align:right">'+esc(impact)+'</b></div>';
   }
   html+='</details>';
  }
 }
 return html+'<details><summary>Jak działa korekta?</summary><p class="muted">Ocenia zmianę względem tej samej historii drużyny, pozycji, potwierdzonych minut oraz występów od początku. Bramki, asysty i dostępne statystyki obronne uzupełniają ocenę roli. Nieznane dane nie są zerami. Pierwszy skład ma pierwszeństwo przed raportem i nie wnioskujemy o kontuzji z braku zawodnika. Zmiana intensywności goli jest ograniczona. To heurystyka bez potwierdzonej kalibracji historycznej, nie gwarancja wyniku. Nie zmienia historycznego pokrycia typów.</p></details></div>';
}
