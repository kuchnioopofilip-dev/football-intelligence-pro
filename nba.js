
/* NBA — independent basketball model. No soccer Poisson for points. */
const nbaSection=$('nba');
nbaSection.innerHTML='<div class="card"><h2>NBA — analiza koszykówki</h2><p class="muted">ESPN • godziny w Polsce • wyniki końcowe obejmują dogrywki. Osobny model punktowy, jeszcze bez kalibracji historycznej.</p><div class="grid"><div><label>Data</label><input id="nbaDate" type="date"></div><div><label>Mecz NBA</label><select id="nbaFixture"><option value="">Wybierz mecz</option></select></div><div><label>Ostatnie mecze każdej drużyny</label><select id="nbaN"><option>5</option><option selected>10</option><option>15</option><option>20</option><option>30</option></select></div></div><div class="actions"><button id="nbaLoad">Pobierz mecze</button><button class="primary" id="nbaAnalyze">Analizuj mecz</button></div><p id="nbaStatus" class="muted" role="status"></p></div><div id="nbaOutput"></div><div id="nbaPlayerOutput"></div>';
$('nbaDate').value=archiveToday();
let nbaData=null,nbaFixtures=[],nbaLoadSeq=0,nbaAnalysisSeq=0,nbaLoaded=false;
const nbaLabels={MIN:'Minuty',PTS:'Punkty',REB:'Zbiórki',AST:'Asysty',STL:'Przechwyty',BLK:'Bloki',TO:'Straty',TOV:'Straty',OREB:'Zbiórki ofensywne',DREB:'Zbiórki defensywne',PF:'Faule',FGMade:'Trafienia z gry',FGAttempted:'Próby z gry','3PTMade':'Trafione trójki','3PTAttempted':'Próby za trzy',FTMade:'Trafione wolne',FTAttempted:'Próby wolnych','+/-':'Plus/minus',fieldGoalsMadeMade:'Trafienia z gry',fieldGoalsMadeAttempted:'Próby z gry',threePointFieldGoalsMadeMade:'Trafione trójki',threePointFieldGoalsMadeAttempted:'Próby za trzy',freeThrowsMadeMade:'Trafione wolne',freeThrowsMadeAttempted:'Próby wolnych',totalRebounds:'Zbiórki',assists:'Asysty',steals:'Przechwyty',blocks:'Bloki',turnovers:'Straty',fouls:'Faule'};
const nbaNum=x=>Number.isFinite(x)?x.toLocaleString('pl-PL',{maximumFractionDigits:2}):'—';
function nbaMean(values){
 const v=values.filter(Number.isFinite);if(!v.length)return {n:0,mean:null,variance:null};
 const mean=v.reduce((s,x)=>s+x,0)/v.length;
 return {n:v.length,mean,variance:v.length>1?v.reduce((s,x)=>s+(x-mean)**2,0)/(v.length-1):null};
}
function nbaNormal(z){
 const x=Math.abs(z),t=1/(1+.2316419*x),p=1-.3989422804014327*Math.exp(-x*x/2)*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
 return z<0?1-p:p;
}
function nbaOver(m,line){return m&&Number.isFinite(line)?Math.max(0,Math.min(1,1-nbaNormal((line-m.mean)/m.sd))):null;}
function nbaModel(H,A,homeFn,awayFn,min=5){
 const h=nbaMean(H.map(homeFn)),a=nbaMean(A.map(awayFn));
 if(Math.min(h.n,a.n)<min)return null;
 const variance=(h.variance+a.variance)/2;
 if(!(variance>0))return null;
 return {mean:(h.mean+a.mean)/2,sd:Math.sqrt(variance),nH:h.n,nA:a.n};
}
function nbaScope(H,A,period){
 const get=(r,side)=>{
  if(period==='FT')return r[side==='F'?'pf':'pa'];
  const q=r[side==='F'?'qFor':'qAgainst'];
  if(!Array.isArray(q)||q.length<4||!q.slice(0,4).every(Number.isFinite))return null;
  if(period==='H1')return q[0]+q[1];if(period==='H2')return q[2]+q[3];return q[Number(period.slice(1))-1];
 };
 const sum=r=>{const f=get(r,'F'),a=get(r,'A');return f===null||a===null?null:f+a;};
 const margin=(r,reverse=false)=>{const f=get(r,'F'),a=get(r,'A');return f===null||a===null?null:(f-a)*(reverse?-1:1);};
 return {total:nbaModel(H,A,sum,sum),margin:nbaModel(H,A,r=>margin(r),r=>margin(r,true)),home:nbaModel(H,A,r=>get(r,'F'),r=>get(r,'A')),away:nbaModel(H,A,r=>get(r,'A'),r=>get(r,'F'))};
}
function nbaClear(){nbaData=null;$('nbaOutput').replaceChildren();$('nbaPlayerOutput').replaceChildren();}
async function nbaLoad(){
 const seq=++nbaLoadSeq;++nbaAnalysisSeq;nbaClear();nbaFixtures=[];$('nbaFixture').replaceChildren(new Option('Pobieranie…',''));$('nbaAnalyze').disabled=true;$('nbaStatus').textContent='Pobieranie terminarza ESPN…';
 try{
  const day=$('nbaDate').value;if(!day)throw Error('Wybierz datę.');
  const d=await callApi('nba/fixtures',{date:day});if(seq!==nbaLoadSeq)return;
  nbaFixtures=d.matches||[];nbaLoaded=true;
  $('nbaFixture').replaceChildren(new Option(nbaFixtures.length?'Wybierz mecz…':'Brak meczów',''));
  for(const f of nbaFixtures)$('nbaFixture').add(new Option(f.time+' | '+f.home+' – '+f.away+(f.score?' ('+f.score.join(':')+')':''),f.id));
  $('nbaStatus').textContent=nbaFixtures.length+' meczów NBA w wybranym dniu (czas Polski).';$('nbaAnalyze').disabled=!nbaFixtures.length;
 }catch(e){if(seq===nbaLoadSeq){$('nbaFixture').replaceChildren(new Option('Brak danych',''));$('nbaStatus').textContent=e.message;}}
}
async function nbaAnalyze(){
 const id=$('nbaFixture').value;if(!id){$('nbaStatus').textContent='Wybierz mecz.';return;}
 const seq=++nbaAnalysisSeq;nbaClear();$('nbaAnalyze').disabled=true;$('nbaStatus').textContent='Pobieranie historii i statystyk NBA z ESPN…';
 try{
  const d=await callApi('nba/analysis',{date:$('nbaDate').value,id,n:$('nbaN').value});
  if(seq!==nbaAnalysisSeq)return;nbaData=d;nbaRender();
  $('nbaStatus').textContent='ESPN: '+d.summaryCovered+'/'+d.requested+' podsumowań meczów ze statystykami. '+(d.warnings||[]).join(' ');
 }catch(e){if(seq===nbaAnalysisSeq)$('nbaStatus').textContent=e.message;}
 finally{if(seq===nbaAnalysisSeq)$('nbaAnalyze').disabled=false;}
}
function nbaRender(){
 const d=nbaData;if(!d)return;const [home,away]=d.teams,H=home.history,A=away.history,f=d.fixture;
 const out=$('nbaOutput');
 let html='<div class="card"><h2>'+esc(f.home)+' – '+esc(f.away)+'</h2><p class="muted">'+esc(f.date)+' '+esc(f.time)+' • NBA'+(f.score?' • wynik '+esc(f.score.join(':')):'')+'</p><div class="grid">'+metric('Historia gospodarzy',String(H.length))+metric('Historia gości',String(A.length))+metric('Średnie punkty gospodarzy',nbaNum(nbaMean(H.map(r=>r.pf)).mean))+metric('Średnie punkty gości',nbaNum(nbaMean(A.map(r=>r.pf)).mean))+'</div></div>';
 html+='<div class="card"><h3>Prognozy punktowe</h3><div class="grid"><div><label>Okres</label><select id="nbaPeriod"><option value="FT">Cały mecz (z dogrywką)</option><option value="H1">I połowa</option><option value="H2">II połowa (bez dogrywki)</option>'+[1,2,3,4].map(q=>'<option value="Q'+q+'">Kwarta '+q+'</option>').join('')+'</select></div><div><label>Suma punktów — linia</label><input id="nbaTotal" type="number" step="1"></div><div><label>Handicap gospodarzy (+/-)</label><input id="nbaSpread" type="number" step="1" value="-3.5"></div><div><label>Punkty gospodarzy — linia</label><input id="nbaHomeLine" type="number" step="1"></div><div><label>Punkty gości — linia</label><input id="nbaAwayLine" type="number" step="1"></div></div><div id="nbaPrediction"></div><p class="muted">Model normalny: średnia z wyników własnych i przeciwnika, odchylenie z obserwowanych wyników. Minimum 5 obserwacji każdej drużyny. Linia automatyczna to zaokrąglona średnia modelu, nie kurs bukmachera. Model nie jest jeszcze skalibrowany.</p></div>';
 html+='<div class="card"><h3>Statystyki drużyn</h3><p class="muted">Tylko zaobserwowane dane ESPN; średnia i liczba obserwacji.</p>';
 const keys=[...new Set([...H,...A].flatMap(r=>Object.keys(r.own||{})))].sort();
 if(keys.length)html+='<div class="tablewrap"><table><tr><th>Statystyka</th><th>'+esc(home.name)+'</th><th>n</th><th>'+esc(away.name)+'</th><th>n</th></tr>'+keys.map(k=>{const h=nbaMean(H.map(r=>r.own?.[k])),a=nbaMean(A.map(r=>r.own?.[k]));return '<tr><td>'+esc(nbaLabels[k]||k)+'</td><td>'+nbaNum(h.mean)+'</td><td>'+h.n+'</td><td>'+nbaNum(a.mean)+'</td><td>'+a.n+'</td></tr>';}).join('')+'</table></div>';
 else html+='<p>Brak szczegółowych statystyk drużyn.</p>';html+='</div>';
 for(const t of d.teams)html+='<div class="card"><h3>Historia — '+esc(t.name)+'</h3><div class="tablewrap"><table><tr><th>Data</th><th>Rywal</th><th>Wynik (własne:rywal)</th><th>I kw.</th><th>II kw.</th><th>III kw.</th><th>IV kw.</th></tr>'+t.history.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.opponent)+'</td><td>'+r.pf+':'+r.pa+'</td>'+[0,1,2,3].map(i=>'<td>'+(r.qFor&&r.qAgainst?r.qFor[i]+':'+r.qAgainst[i]:'—')+'</td>').join('')+'</tr>').join('')+'</table></div></div>';
 out.innerHTML=html;
 $('nbaPeriod').onchange=()=>nbaPrediction(true);
 for(const id of ['nbaTotal','nbaSpread','nbaHomeLine','nbaAwayLine'])$(id).onchange=()=>nbaPrediction(false);
 nbaPrediction(true);nbaPlayersMount();
}
function nbaPrediction(reset){
 const [h,a]=nbaData.teams,period=$('nbaPeriod').value,p=nbaScope(h.history,a.history,period);
 const init=(id,m)=>{$(id).value=m?Math.floor(m.mean)+.5:'';};
 if(reset){init('nbaTotal',p.total);init('nbaHomeLine',p.home);init('nbaAwayLine',p.away);$('nbaSpread').value=p.margin?(-Math.floor(p.margin.mean)-.5):'';}
 const line=id=>$(id).value!==''?Number($(id).value):NaN;
 const prob=(m,id,neg=false)=>{
  const l=line(id);if(!Number.isFinite(l)||!Number.isInteger(l-.5))return null;
  return nbaOver(m,neg?-l:l);
 };
 const fmtp=v=>Number.isFinite(v)?pct(v):'—';
 let html='';
 if(p.margin){
  // The continuous model has no ties; for quarters/halves show an approximate 3-way distribution.
  const hWin=nbaOver(p.margin,.5),aWin=1-nbaOver(p.margin,-.5),draw=Math.max(0,1-hWin-aWin);
  if(period==='FT')html+='<div class="grid">'+metric('Wygrana gospodarzy',fmtp(hWin/(hWin+aWin)))+metric('Wygrana gości',fmtp(aWin/(hWin+aWin)))+'</div>';
  else html+='<div class="grid">'+metric('Wygrana gospodarzy',fmtp(hWin))+metric('Remis okresu',fmtp(draw))+metric('Wygrana gości',fmtp(aWin))+'</div>';
  html+=pair('Oczekiwana przewaga gospodarzy',nbaNum(p.margin.mean))+pair('Handicap gospodarzy '+nbaNum(line('nbaSpread')),fmtp(prob(p.margin,'nbaSpread',true)));
 }
 for(const [name,m,id] of [['Suma punktów',p.total,'nbaTotal'],['Punkty gospodarzy',p.home,'nbaHomeLine'],['Punkty gości',p.away,'nbaAwayLine']]){
  if(!m){html+=pair(name,'Za mało danych');continue;}
  const over=prob(m,id);html+='<h4>'+name+'</h4>'+pair('Oczekiwana liczba',nbaNum(m.mean))+pair('Powyżej '+nbaNum(line(id)),fmtp(over))+pair('Poniżej '+nbaNum(line(id)),fmtp(Number.isFinite(over)?1-over:null))+pair('Próba',m.nH+' / '+m.nA);
 }
 $('nbaPrediction').innerHTML=html+'<p class="muted">Linie muszą kończyć się na ,5 (bez zwrotów). Brak prognozy oznacza niewystarczającą próbę lub nieprawidłową linię.</p>';
}
function nbaPlayersMount(){
 const d=nbaData,el=$('nbaPlayerOutput');
 el.innerHTML='<div class="card"><h2>Zawodnicy NBA</h2><p class="muted">Zawodnicy z potwierdzonych wcześniejszych występów, nie potwierdzony skład przyszłego meczu. Prognoza warunkowa na występ.</p><div class="grid"><div><label>Drużyna</label><select id="nbaPlayerTeam"></select></div><div><label>Zawodnik</label><select id="nbaPlayer"></select></div><div><label>Statystyka</label><select id="nbaPlayerStat"></select></div><div><label>Linia</label><input id="nbaPlayerLine" type="number" step="1"></div></div><div id="nbaPlayerStats"></div></div>';
 for(const t of d.teams)$('nbaPlayerTeam').add(new Option(t.name,t.id));
 function team(){return d.teams.find(t=>t.id===$('nbaPlayerTeam').value);}
 function player(){return team()?.players.find(p=>p.id===$('nbaPlayer').value);}
 function chooseTeam(){
  $('nbaPlayer').replaceChildren();for(const p of team()?.players||[])$('nbaPlayer').add(new Option(p.name+' ('+p.history.length+' wyst.)',p.id));choosePlayer();
 }
 function choosePlayer(){
  const p=player(),keys=[...new Set((p?.history||[]).flatMap(r=>Object.keys(r.stats)))].sort((a,b)=>(a==='PTS'?-1:b==='PTS'?1:0)||a.localeCompare(b));
  $('nbaPlayerStat').replaceChildren();for(const k of keys)$('nbaPlayerStat').add(new Option(nbaLabels[k]||k,k));draw(true);
 }
 function draw(reset){
  const p=player(),key=$('nbaPlayerStat').value,out=$('nbaPlayerStats');
  if(!p||!key){out.textContent='Brak potwierdzonych statystyk zawodników w historii.';return;}
  const values=p.history.map(r=>r.stats[key]).filter(Number.isFinite),m=nbaMean(values);
  if(reset)$('nbaPlayerLine').value=m.n?Math.floor(m.mean)+.5:'';
  const l=Number($('nbaPlayerLine').value),lineOk=$('nbaPlayerLine').value!==''&&Number.isInteger(l-.5);
  const pred=m.n>=5&&m.variance>0&&lineOk?nbaOver({mean:m.mean,sd:Math.sqrt(m.variance)},l):null;
  let html='<h3>'+esc(p.name)+' — '+esc(nbaLabels[key]||key)+'</h3><div class="grid">'+metric('Średnia',nbaNum(m.mean))+metric('Próba',m.n+' / '+p.history.length)+metric('Powyżej linii',Number.isFinite(pred)?pct(pred):'—')+metric('Poniżej linii',Number.isFinite(pred)?pct(1-pred):'—')+'</div>';
  if(lineOk&&m.n)html+=pair('Historycznie powyżej',pct(values.filter(v=>v>l).length/m.n));
  html+='<p class="muted">Przybliżony model normalny na podstawie minimum 5 obserwacji i niezerowej wariancji; bez korekty rywala, minut i składu.</p><div class="tablewrap"><table><tr><th>Data</th><th>Rywal</th><th>'+esc(nbaLabels[key]||key)+'</th></tr>'+p.history.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.opponent)+'</td><td>'+nbaNum(r.stats[key])+'</td></tr>').join('')+'</table></div>';
  out.innerHTML=html;
 }
 $('nbaPlayerTeam').onchange=chooseTeam;$('nbaPlayer').onchange=choosePlayer;$('nbaPlayerStat').onchange=()=>draw(true);$('nbaPlayerLine').onchange=()=>draw(false);chooseTeam();
}
$('nbaLoad').onclick=nbaLoad;$('nbaDate').onchange=nbaLoad;$('nbaAnalyze').onclick=nbaAnalyze;
$('nbaFixture').onchange=()=>{++nbaAnalysisSeq;nbaClear();$('nbaAnalyze').disabled=false;};
$('nbaN').onchange=()=>{++nbaAnalysisSeq;nbaClear();$('nbaAnalyze').disabled=false;};
document.querySelector('[data-tab="nba"]').addEventListener('click',()=>{if(!nbaLoaded)nbaLoad();});
