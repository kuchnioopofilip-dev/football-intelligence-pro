/* NBA PRO: observed boxscore metrics, matchups and chronological backtesting. */
function nbpPick(o,keys){for(const k of keys)if(Number.isFinite(o?.[k]))return o[k];return null;}
function nbpCounts(o){
 const fga=nbpPick(o,['fieldGoalsMadeAttempted','fieldGoalsAttempted','FGAttempted','FGA','fieldGoalsMade-fieldGoalsAttemptedAttempted','fieldGoalsMade-fieldGoalsAttempted','fieldGoalsMadeFieldGoalsAttemptedAttempted']);
 const fgm=nbpPick(o,['fieldGoalsMadeMade','fieldGoalsMade','FGMade','FGM','fieldGoalsMade-fieldGoalsAttemptedMade','fieldGoalsMadeFieldGoalsAttemptedMade']);
 const fta=nbpPick(o,['freeThrowsMadeAttempted','freeThrowsAttempted','FTAttempted','FTA','freeThrowsMade-freeThrowsAttemptedAttempted']);
 const ftm=nbpPick(o,['freeThrowsMadeMade','freeThrowsMade','FTMade','FTM','freeThrowsMade-freeThrowsAttemptedMade']);
 const three=nbpPick(o,['threePointFieldGoalsMadeMade','threePointFieldGoalsMade','3PTMade','3PM','threePointFieldGoalsMade-threePointFieldGoalsAttemptedMade']);
 const orb=nbpPick(o,['offensiveRebounds','OREB','offensiveReboundsTotal']);
 const tov=nbpPick(o,['turnovers','totalTurnovers','TO','TOV']);
 return {fga,fgm,fta,ftm,three,orb,tov};
}
function nbpPoss(o){
 const c=nbpCounts(o);
 return [c.fga,c.fta,c.orb,c.tov].every(Number.isFinite)&&c.fga+c.fta*.44-c.orb+c.tov>0?c.fga+c.fta*.44-c.orb+c.tov:null;
}
function nbpEff(r){
 const a=nbpPoss(r.own),b=nbpPoss(r.opp),c=nbpCounts(r.own);
 const periods=Array.isArray(r.qFor)&&Array.isArray(r.qAgainst)&&r.qFor.length>=4&&r.qFor.length===r.qAgainst.length?r.qFor.length:null;
 const pace=Number.isFinite(a)&&Number.isFinite(b)&&periods?(a+b)/2*48/(48+5*(periods-4)):null;
 return {pace,ortg:Number.isFinite(a)?100*r.pf/a:null,drtg:Number.isFinite(b)?100*r.pa/b:null,net:Number.isFinite(a)&&Number.isFinite(b)?100*(r.pf/a-r.pa/b):null,efg:c.fga>0&&Number.isFinite(c.fgm)&&Number.isFinite(c.three)?100*(c.fgm+.5*c.three)/c.fga:null,ts:[c.fga,c.fta].every(Number.isFinite)&&c.fga+.44*c.fta>0?100*r.pf/(2*(c.fga+.44*c.fta)):null};
}
function nbpRest(rows,kickoff){
 const rr=rows.filter(r=>Number.isFinite(r.kickoff)&&r.kickoff<kickoff).sort((a,b)=>b.kickoff-a.kickoff);
 return rr.length?{hours:(kickoff-rr[0].kickoff)/3600,n7:rr.filter(r=>kickoff-r.kickoff<=7*86400).length,n14:rr.filter(r=>kickoff-r.kickoff<=14*86400).length}:null;
}
function nbpRender(d){
 const el=document.createElement('div');el.className='card';el.id='nbpMatch';
 let html='<h3>NBA PRO — tempo, efektywność i zmęczenie</h3>';
 const labels={pace:'Pace / 48 min',ortg:'Offensive Rating',drtg:'Defensive Rating',net:'Net Rating',efg:'eFG%',ts:'TS%'};
 const sets=d.teams.map(t=>t.history.map(nbpEff));
 html+='<div class="tablewrap"><table><tr><th>Statystyka</th>'+d.teams.map(t=>'<th>'+esc(t.name)+'</th>').join('')+'</tr>'+Object.entries(labels).map(([k,label])=>'<tr><td>'+label+'</td>'+sets.map(rows=>{const m=nbaMean(rows.map(r=>r[k]));return '<td>'+nbaNum(m.mean)+' (n='+m.n+')</td>';}).join('')+'</tr>').join('')+'</table></div>';
 for(const t of d.teams){const r=nbpRest(t.history,d.fixture.kickoff);html+='<h4>'+esc(t.name)+'</h4>'+pair('Godziny od ostatniego meczu',r?nbaNum(r.hours):'—')+pair('Back-to-back (≤30 h)',r?r.hours<=30?'Tak':'Nie':'—')+pair('Mecze 7 / 14 dni',r?r.n7+' / '+r.n14:'—');}
 const h=sets[0],a=sets[1],get=(rows,k)=>nbaMean(rows.map(r=>r[k]));
 const ph=get(h,'pace'),pa=get(a,'pace'),oh=get(h,'ortg'),oa=get(a,'ortg'),dh=get(h,'drtg'),da=get(a,'drtg');
 if([ph,pa,oh,oa,dh,da].every(x=>x.n>=5)){
  const pace=(ph.mean+pa.mean)/2,H=pace*(oh.mean+da.mean)/200,A=pace*(oa.mean+dh.mean)/200;
  html+='<h4>Matchup tempa i skuteczności (48 minut)</h4>'+pair('Szacowane posiadania',nbaNum(pace))+pair('Oczekiwane punkty H / A',nbaNum(H)+' / '+nbaNum(A))+pair('Suma',nbaNum(H+A));
 }else html+='<p class="muted">Model matchup potrzebuje co najmniej 5 pełnych obserwacji każdej drużyny.</p>';
 html+='<p class="muted">Posiadania szacowane jako FGA + 0,44 × FTA − ORB + TO; Pace normalizowany do 48 minut tylko przy znanej liczbie kwart i dogrywek. Rating na 100 szacowanych posiadań. eFG i TS to średnie meczowe. Nieznane dane nie są zerami. Model tempa nie jest skalibrowany, nie obejmuje dogrywki; główny model NBA pozostaje osobny.</p>';
 el.innerHTML=html;$('nbaOutput').append(el);
}
function nbpWalk(matches,cutoff,evalFrom){
 const teams=new Map(),ratings=new Map(),last=new Map(),queue=[],seen=new Set();let head=0,n=0;
 const sums={raw:{brier:0,log:0,hit:0,mae:0,total:0},elo:{brier:0,log:0,hit:0},blend:{brier:0,log:0,hit:0}};
 const hist=id=>teams.get(id)||[],rating=id=>ratings.get(id)??1500;
 const add=(k,p,y)=>{const a=sums[k];a.brier+=(p-y)**2;a.log-=Math.log(Math.max(1e-12,y?p:1-p));a.hit+=(p>=.5)===(y===1)?1:0;};
 const flush=t=>{while(head<queue.length&&queue[head].kickoff+14400<=t){
  const x=queue[head++],[h,a]=x.score,y=h>a?1:0,rh=rating(x.homeId),ra=rating(x.awayId),p=1/(1+10**((ra-rh-(x.neutral?0:60))/400)),change=20*(y-p);
  ratings.set(x.homeId,rh+change);ratings.set(x.awayId,ra-change);
  for(const [id,pf,pa] of [[x.homeId,h,a],[x.awayId,a,h]]){teams.set(id,[{pf,pa,kickoff:x.kickoff},...hist(id)].slice(0,20));last.set(id,x.kickoff);}
 }};
 const rows=(matches||[]).filter(x=>x.finished&&x.kickoff+14400<=cutoff&&Array.isArray(x.score)&&x.score.length===2&&x.score.every(Number.isFinite)&&x.score[0]!==x.score[1]).sort((a,b)=>a.kickoff-b.kickoff||String(a.id).localeCompare(String(b.id)));
 for(const x of rows){if(seen.has(x.id))continue;seen.add(x.id);flush(x.kickoff);
  if(x.kickoff>=evalFrom){const H=hist(x.homeId).slice(0,10),A=hist(x.awayId).slice(0,10),m=nbaScope(H,A,'FT');
   if(m.margin&&m.total){
    const raw=nbaOver(m.margin,0),elo=1/(1+10**((rating(x.awayId)-rating(x.homeId)-(x.neutral?0:60))/400)),blend=(raw+elo)/2,y=x.score[0]>x.score[1]?1:0;
    add('raw',raw,y);add('elo',elo,y);add('blend',blend,y);sums.raw.mae+=Math.abs(x.score[0]-x.score[1]-m.margin.mean);sums.raw.total+=Math.abs(x.score[0]+x.score[1]-m.total.mean);n++;
   }
  }queue.push(x);
 }
 flush(cutoff);
 return {n,loaded:seen.size,metrics:sums};
}
const nbpCard=document.createElement('div');nbpCard.className='card';
nbpCard.innerHTML='<h2>NBA PRO — skaner i backtesting</h2><p class="muted">Skaner analizuje tylko mecze przed rozpoczęciem oraz potwierdzone historyczne występy. Nie pobiera kursów. Źródło: ESPN.</p><div class="grid"><div><label>Data skanowania</label><input id="nbpDate" type="date"></div><div><label>Statystyka zawodnika</label><select id="nbpKey"></select></div><div><label>Linia (np. 24,5)</label><input id="nbpLine" type="number" step="1" value="24.5"></div><div><label>Minimum występów</label><select id="nbpMin"><option>5</option><option>8</option><option>10</option></select></div></div><div class="actions"><button id="nbpScan" class="primary">Skanuj zawodników NBA</button><button id="nbpStop" disabled>Przerwij</button></div><p class="muted" id="nbpStatus"></p><div id="nbpResults"></div><h3>Backtest drużyn NBA</h3><div class="grid"><div><label>Data końcowa</label><input id="nbpTestDate" type="date"></div><div><label>Okres oceny</label><select id="nbpTestDays"><option value="30">30 dni + 45 rozgrzewki</option><option value="60">60 dni + 45 rozgrzewki</option></select></div></div><button id="nbpTest" class="primary">Porównaj modele NBA</button><p class="muted" id="nbpTestStatus"></p><div id="nbpTestResults"></div>';
nbaSection.append(nbpCard);
$('nbpDate').value=archiveToday();$('nbpDate').min=archiveToday();$('nbpTestDate').value=archiveToday();$('nbpTestDate').max=archiveToday();
for(const k of ['PTS','REB','AST','PRA','PR','PA','RA','3PTMade','STL','BLK','TO','MIN','DD','TD'])$('nbpKey').add(new Option(nbaLabels[k]||k,k));
$('nbpKey').onchange=()=>{$('nbpLine').value=({PTS:24.5,REB:5.5,AST:4.5,PRA:29.5,PR:19.5,PA:19.5,RA:9.5,'3PTMade':2.5,STL:.5,BLK:.5,TO:2.5,MIN:29.5,DD:.5,TD:.5})[$('nbpKey').value];};
let nbpScanToken=0;
$('nbpStop').onclick=()=>{nbpScanToken++;$('nbpStatus').textContent='Przerwano. Zachowano dotychczasowe wyniki.';$('nbpScan').disabled=false;$('nbpStop').disabled=true;};
$('nbpScan').onclick=async()=>{
 const token=++nbpScanToken,b=$('nbpScan'),out=$('nbpResults'),status=$('nbpStatus'),key=$('nbpKey').value,day=$('nbpDate').value,line=Number($('nbpLine').value),min=Number($('nbpMin').value);
 out.replaceChildren();if(!day||day<archiveToday()||$('nbpLine').value===''||!Number.isFinite(line)||line<0||!Number.isInteger(line-.5)){status.textContent='Wybierz datę i nieujemną linię zakończoną na ,5.';return;}
 b.disabled=true;$('nbpStop').disabled=false;status.textContent='Pobieranie terminarza…';
 try{
  const f=await callApi('nba/fixtures',{date:day});if(token!==nbpScanToken)return;
  const matches=f.matches.filter(x=>!x.finished&&x.kickoff>Date.now()/1000),results=[];let errors=0,done=0;
  function show(){
   out.innerHTML=results.length?'<div class="tablewrap"><table><tr><th>Zawodnik</th><th>Mecz</th><th>Śr.</th><th>n</th><th>Over '+nbaNum(line)+'</th><th>Under</th></tr>'+results.slice().sort((a,b)=>b.p-a.p).map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+esc(r.match)+'</td><td>'+nbaNum(r.mean)+'</td><td>'+r.n+'</td><td>'+pct(r.p)+'</td><td>'+pct(1-r.p)+'</td></tr>').join('')+'</table></div><p class="muted">Prognozy warunkowe na występ, nie prawdopodobieństwo udziału. Kadra lub skład mogą się zmienić.</p>':'Brak wystarczających danych.';
  }
  for(const x of matches){
   if(token!==nbpScanToken)return;
   status.textContent='Mecz '+(done+1)+'/'+matches.length+': '+x.home+' – '+x.away;
   try{
    const d=await callApi('nba/analysis',{date:day,id:x.id,n:15});if(token!==nbpScanToken)return;
    for(const t of d.teams)for(const p of t.players){
     if(t.rosterAvailable&&!p.inRoster)continue;
     const r=nbaPlayerEstimate(p.history,key,line);
     if(r&&r.n>=min)results.push({name:p.name,match:x.home+' – '+x.away,mean:nbaMean(p.history.map(v=>v.stats?.[key])).mean,n:r.n,p:r.p});
    }
   }catch(e){errors++;}
   done++;show();
  }
  if(token===nbpScanToken)status.textContent='Przeanalizowano '+done+'/'+matches.length+' • zawodnicy '+results.length+' • błędy '+errors;
 }catch(e){if(token===nbpScanToken)status.textContent=e.message;}finally{if(token===nbpScanToken){b.disabled=false;$('nbpStop').disabled=true;}}
};
$('nbpTest').onclick=async()=>{
 const b=$('nbpTest'),out=$('nbpTestResults'),status=$('nbpTestStatus'),date=$('nbpTestDate').value,days=Number($('nbpTestDays').value);
 if(!date||date>archiveToday()){status.textContent='Wybierz prawidłową datę.';return;}
 b.disabled=true;out.replaceChildren();status.textContent='Pobieranie wyników ESPN (z okresem rozgrzewki)…';
 try{
  const d=await callApi('nba/history',{date,days:days+45}),r=nbpWalk(d.matches,d.cutoff,d.cutoff-days*86400);
  status.textContent='Wczytano '+r.loaded+' • wspólna próba '+r.n+' • niepełne dni źródła: '+(d.warnings||[]).length;
  if(!r.n){out.textContent='Za mało danych do testu.';return;}
  out.innerHTML=Object.entries(r.metrics).map(([k,m])=>'<div class="card"><h3>'+({raw:'Model punktowy',elo:'Elo',blend:'Mieszanka 50/50'})[k]+'</h3>'+pair('Trafność',pct(m.hit/r.n))+pair('Brier',(m.brier/r.n).toFixed(4))+pair('Log loss',(m.log/r.n).toFixed(4))+(k==='raw'?pair('MAE różnicy punktów',nbaNum(m.mae/r.n))+pair('MAE sumy punktów',nbaNum(m.total/r.n)):'')+'</div>').join('')+'<p class="muted">Te same mecze, trening z wyników dostępnych co najmniej 4 godziny przed kolejnym rozpoczęciem. To test retrospektywny bez gwarancji; model tempa nie jest częścią testu punktowego.</p>';
 }catch(e){status.textContent=e.message;}finally{b.disabled=false;}
};
