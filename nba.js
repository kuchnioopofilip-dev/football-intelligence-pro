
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
 html+=nbaInjuryCard(d);
 html+='<div class="card"><h3>Statystyki drużyn</h3><p class="muted">Tylko zaobserwowane dane ESPN; średnia i liczba obserwacji.</p>';
 const keys=[...new Set([...H,...A].flatMap(r=>Object.keys(r.own||{})))].sort();
 if(keys.length)html+='<div class="tablewrap"><table><tr><th>Statystyka</th><th>'+esc(home.name)+'</th><th>n</th><th>'+esc(away.name)+'</th><th>n</th></tr>'+keys.map(k=>{const h=nbaMean(H.map(r=>r.own?.[k])),a=nbaMean(A.map(r=>r.own?.[k]));return '<tr><td>'+esc(nbaLabels[k]||k)+'</td><td>'+nbaNum(h.mean)+'</td><td>'+h.n+'</td><td>'+nbaNum(a.mean)+'</td><td>'+a.n+'</td></tr>';}).join('')+'</table></div>';
 else html+='<p>Brak szczegółowych statystyk drużyn.</p>';html+='</div>';
 for(const t of d.teams)html+='<div class="card"><h3>Historia — '+esc(t.name)+'</h3><div class="tablewrap"><table><tr><th>Data</th><th>Rywal</th><th>Wynik (własne:rywal)</th><th>I kw.</th><th>II kw.</th><th>III kw.</th><th>IV kw.</th></tr>'+t.history.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.opponent)+'</td><td>'+r.pf+':'+r.pa+'</td>'+[0,1,2,3].map(i=>'<td>'+(r.qFor&&r.qAgainst?r.qFor[i]+':'+r.qAgainst[i]:'—')+'</td>').join('')+'</tr>').join('')+'</table></div></div>';
 out.innerHTML=html;
 $('nbaPeriod').onchange=()=>nbaPrediction(true);
 for(const id of ['nbaTotal','nbaSpread','nbaHomeLine','nbaAwayLine'])$(id).onchange=()=>nbaPrediction(false);
 nbaPrediction(true);nbaPlayersMount();
 const jump=document.createElement('button');jump.className='primary';jump.textContent='Przejdź do statystyk zawodników NBA';jump.style.marginBottom='14px';jump.onclick=()=>$('nbaPlayerOutput').scrollIntoView({block:'start'});out.prepend(jump);
 if(typeof nbpRender==='function'){try{nbpRender(d);}catch(e){console.warn('NBA PRO',e.message);}}
}
const nbaInjuryStamp=x=>Number.isFinite(x)?new Date(x*1000).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw',dateStyle:'short',timeStyle:'short'}):'—';
function nbaInjuryCard(d){
 const r=d.injuryReport;
 if(!r)return '';
 const statuses={Out:'Out · nie gra',Doubtful:'Doubtful · mało prawdopodobny występ',Questionable:'Questionable · niepewny',Probable:'Probable · prawdopodobny występ','Day-To-Day':'Day-To-Day · decyzja przed meczem'};
 const signed=v=>Number.isFinite(v)?(v>0?'+':'')+nbaNum(v):'—';
 let html='<div class="card"><h3>Kontuzje i dostępność zawodników</h3><p class="muted">Raport ESPN przed meczem'+(Number.isFinite(r.asOf)?' · '+esc(nbaInjuryStamp(r.asOf))+' czasu PL':'')+'. Status nie jest potwierdzeniem składu na mecz.</p>';
 if(r.available)html+='<p><b>Korekta przewagi gospodarzy: '+signed(r.marginDelta)+' pkt</b>'+(r.partial?' · częściowa (nie wszystkie absencje można oszacować)':'')+'</p>';
 else html+='<p class="muted">'+esc(r.reason||'Brak danych do korekty.')+'</p>';
 for(const team of r.teams||[]){
  html+='<h4>'+esc(team.name)+'</h4>';
  if(!team.available){html+='<p class="muted">'+esc(team.reason||'Raport niedostępny.')+'</p>';continue;}
  html+='<p class="muted">Raport: '+esc(nbaInjuryStamp(team.asOf))+' · '+(Number.isFinite(team.loss)?'Szacowana dodatkowa strata: '+nbaNum(team.loss)+' pkt':'Brak oszacowania')+(team.uncappedLoss>team.loss?' (limit korekty)':'')+'</p>';
  if(!team.entries?.length){html+='<p>Brak zgłoszonych nieobecności w raporcie ESPN.</p>';continue;}
  for(const a of team.entries){
   const color=a.status==='Out'?'#ff929a':a.status==='Probable'?'#9ef2ce':'#f4cb8a';
   html+='<div class="pair" style="align-items:flex-start;gap:12px"><div style="min-width:0;flex:1"><b>'+esc(a.name)+'</b><div style="font-size:13px;font-weight:650;color:'+color+'">'+esc(statuses[a.status]||a.status)+(a.reason?' · '+esc(a.reason):'')+'</div><small>'+esc(a.matchSpecific?'Status z notatki o tym meczu. ':'')+(Number.isFinite(a.played)?'Występy w zweryfikowanej próbie: '+a.played+'/'+a.sample+'. ':'')+(Number.isFinite(a.avgMinutes)?'Śr. '+nbaNum(a.avgMinutes)+' min · '+nbaNum(a.avgPoints)+' pkt. ':'')+(a.limitation?esc(a.limitation):'')+'</small>'+(a.note?'<details style="margin-top:5px"><summary class="muted">Źródłowa notatka ESPN</summary><p class="muted">'+esc(a.note)+'</p><small>Aktualizacja: '+esc(nbaInjuryStamp(a.updatedAt))+'</small></details>':'')+'</div><b style="white-space:nowrap">'+(Number.isFinite(a.impact)?(a.impact>0?'−':'')+nbaNum(a.impact)+' pkt':'—')+'</b></div>';
  }
 }
 html+='<details><summary>Jak wyliczana jest korekta?</summary><p class="muted">To eksperymentalna korekta przewagi punktowej dla całego meczu, nie sprawdzony historycznie rating. Wpływ roli = 18% średnich punktów + 0,06 × średnie minuty (maks. 8 pkt na zawodnika), pomnożony przez dodatkową oczekiwaną nieobecność względem próbki. Wagi scenariusza: Out 100%, Doubtful 75%, Questionable / Day-To-Day 50%, Probable 25%; to założenia, nie zmierzone prawdopodobieństwa opuszczenia meczu. Nie odejmujemy ponownie absencji już zawartych w historii, nie dopisujemy premii za niepotwierdzony powrót. Limit 15 pkt na drużynę. Brak danych nie jest zerem. Korekta nie obejmuje sum punktów, handicapu ani statystyk okresów. Odśwież analizę przed meczem, ponieważ raport może się zmienić.</p></details></div>';
 return html;
}
function nbaWinChances(m){
 if(!m)return null;
 const h=nbaOver(m,.5),a=1-nbaOver(m,-.5),sum=h+a;
 return Number.isFinite(sum)&&sum>0?{home:h/sum,away:a/sum}:null;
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
  if(period==='FT'){
   const baseline=nbaWinChances(p.margin),inj=nbaData.injuryReport;
   const adjusted=inj?.available&&Number.isFinite(inj.marginDelta)?nbaWinChances({...p.margin,mean:p.margin.mean+inj.marginDelta}):null;
   if(adjusted&&baseline){
    html+='<div class="grid">'+metric('Wygrana gospodarzy · po korekcie',fmtp(adjusted.home))+metric('Wygrana gości · po korekcie',fmtp(adjusted.away))+'</div>';
    html+='<div class="grid">'+metric('Gospodarze · przed korektą',fmtp(baseline.home))+metric('Goście · przed korektą',fmtp(baseline.away))+'</div>';
    html+=pair('Zmiana szansy gospodarzy',(adjusted.home>=baseline.home?'+':'')+nbaNum((adjusted.home-baseline.home)*100)+' p.p.')+pair('Oczekiwana przewaga po korekcie',nbaNum(p.margin.mean+inj.marginDelta)+' pkt');
    html+='<p class="muted">Scenariusz na podstawie raportu ESPN'+(inj.partial?' (częściowa korekta)':'')+'. Korekta heurystyczna, bez kalibracji. Szczegóły absencji poniżej.</p>';
   }else{
    html+='<div class="grid">'+metric('Wygrana gospodarzy · model bazowy',fmtp(baseline?.home))+metric('Wygrana gości · model bazowy',fmtp(baseline?.away))+'</div>';
    html+='<p class="muted">Bez korekty o aktualne kontuzje: '+esc(inj?.reason||'brak raportu')+'</p>';
   }
  }else html+='<div class="grid">'+metric('Wygrana gospodarzy',fmtp(hWin))+metric('Remis okresu',fmtp(draw))+metric('Wygrana gości',fmtp(aWin))+'</div><p class="muted">Korekta kontuzji dotyczy tylko całego meczu.</p>';
  html+=pair('Oczekiwana przewaga gospodarzy (model bazowy)',nbaNum(p.margin.mean))+pair('Handicap gospodarzy (bazowy) '+nbaNum(line('nbaSpread')),fmtp(prob(p.margin,'nbaSpread',true)));
 }
 for(const [name,m,id] of [['Suma punktów',p.total,'nbaTotal'],['Punkty gospodarzy',p.home,'nbaHomeLine'],['Punkty gości',p.away,'nbaAwayLine']]){
  if(!m){html+=pair(name,'Za mało danych');continue;}
  const over=prob(m,id);html+='<h4>'+name+'</h4>'+pair('Oczekiwana liczba',nbaNum(m.mean))+pair('Powyżej '+nbaNum(line(id)),fmtp(over))+pair('Poniżej '+nbaNum(line(id)),fmtp(Number.isFinite(over)?1-over:null))+pair('Próba',m.nH+' / '+m.nA);
 }
 $('nbaPrediction').innerHTML=html+'<p class="muted">Linie muszą kończyć się na ,5 (bez zwrotów). Brak prognozy oznacza niewystarczającą próbę lub nieprawidłową linię.</p>';
}

Object.assign(nbaLabels,{PRA:'Punkty + zbiórki + asysty (PRA)',PR:'Punkty + zbiórki',PA:'Punkty + asysty',RA:'Zbiórki + asysty',STOCKS:'Przechwyty + bloki',DD:'Double-double',TD:'Triple-double',FGP:'Skuteczność z gry (%)','3PP':'Skuteczność trójek (%)',FTP:'Skuteczność wolnych (%)'});
const nbaCoreStats=['PTS','REB','AST','PRA','3PTMade','MIN','STL','BLK','TO','PF','DD','TD'];
const nbaPercentStats=new Set(['FGP','3PP','FTP']);
const nbaBinaryStats=new Set(['DD','TD']);
function nbaPlayerEstimate(rows,key,line){
 const values=rows.map(r=>r.stats?.[key]).filter(Number.isFinite),m=nbaMean(values);
 if(!Number.isFinite(line)||m.n<5||nbaPercentStats.has(key)||!Number.isInteger(line-.5))return null;
 const hits=values.filter(v=>v>line).length;
 // Empirical binary probability, smoothed to avoid artificial certainty.
 if(nbaBinaryStats.has(key))return {p:(hits+1)/(m.n+2),model:'Częstość wygładzona',n:m.n};
 if(values.every(v=>Number.isInteger(v)&&v>=0)&&m.mean<=10&&m.mean>0){
    try{const p=nb(m.mean,m.variance);return {p:p.reduce((s,v,i)=>s+(i>line?v:0),0),model:m.variance>m.mean?'Ujemny dwumianowy':'Poisson',n:m.n};}catch(e){}
 }
 if(!(m.variance>0))return {p:(hits+1)/(m.n+2),model:'Częstość wygładzona',n:m.n};
 return {p:nbaOver({mean:m.mean,sd:Math.sqrt(m.variance)},line),model:'Normalny (przybliżenie)',n:m.n};
}
function nbaPlayersMount(){
 const d=nbaData,el=$('nbaPlayerOutput');
 el.innerHTML='<div class="card"><h2>Zawodnicy NBA — obie drużyny</h2><p class="muted">ESPN: tylko potwierdzone występy sprzed analizowanego meczu. Kadra klubowa, jeśli dostępna, nie jest gwarancją gry. Brak danych oznacza „—”.</p><div class="grid"><div><label>Zakres występów</label><select id="nbaPlayerN"><option value="5">5</option><option value="10" selected>10</option><option value="15">15</option><option value="20">20</option><option value="30">30</option></select></div><div><label>Miejsce</label><select id="nbaPlayerVenue"><option value="all">Wszystkie</option><option value="H">Home</option><option value="A">Away</option></select></div><div><label>Szukaj zawodnika</label><input id="nbaPlayerSearch" placeholder="Nazwisko"></div><div><label>Sortuj według średniej</label><select id="nbaPlayerSort"></select></div></div><details><summary>Wybierz kolumny tabeli</summary><div id="nbaPlayerColumns" class="grid"></div></details><div id="nbaRosterTables"></div></div><div class="card" id="nbaPlayerDetailCard"><h2>Analiza indywidualna</h2><div class="grid"><div><label>Drużyna</label><select id="nbaPlayerTeam"></select></div><div><label>Zawodnik</label><select id="nbaPlayer"></select></div><div><label>Statystyka</label><select id="nbaPlayerStat"></select></div><div><label>Linia (np. 24,5)</label><input id="nbaPlayerLine" type="number" step="1"></div></div><div id="nbaPlayerStats"></div></div>';
 const allKeys=[...new Set(d.teams.flatMap(t=>t.players.flatMap(p=>p.history.flatMap(r=>Object.keys(r.stats||{})))))].sort((a,b)=>(nbaCoreStats.indexOf(a)<0?999:nbaCoreStats.indexOf(a))-(nbaCoreStats.indexOf(b)<0?999:nbaCoreStats.indexOf(b))||a.localeCompare(b));
 let cols=allKeys.filter(k=>nbaCoreStats.slice(0,6).includes(k));
 if(!cols.length)cols=allKeys.slice(0,5);
 for(const k of allKeys){
   $('nbaPlayerSort').add(new Option(nbaLabels[k]||k,k));
   const lab=document.createElement('label'),cb=document.createElement('input');cb.type='checkbox';cb.checked=cols.includes(k);cb.style.cssText='width:18px;margin-right:8px;vertical-align:middle';lab.append(cb,document.createTextNode(nbaLabels[k]||k));$('nbaPlayerColumns').append(lab);
   cb.onchange=()=>{cols=allKeys.filter(x=>x===k?cb.checked:cols.includes(x));tables();};
 }
 if(allKeys.includes('PTS'))$('nbaPlayerSort').value='PTS';
 for(const t of d.teams)$('nbaPlayerTeam').add(new Option(t.name,t.id));
 function team(){return d.teams.find(t=>t.id===$('nbaPlayerTeam').value);}
 function player(){return team()?.players.find(p=>p.id===$('nbaPlayer').value);}
 function rows(p){return (p?.history||[]).filter(r=>$('nbaPlayerVenue').value==='all'||r.venue===$('nbaPlayerVenue').value).slice(0,Number($('nbaPlayerN').value));}
 function average(p,k){return nbaMean(rows(p).map(r=>r.stats?.[k])).mean;}
 function tables(){
  const target=$('nbaRosterTables');target.replaceChildren();const sort=$('nbaPlayerSort').value,search=$('nbaPlayerSearch').value.toLocaleLowerCase('pl');
  for(const t of d.teams){
   const wrap=document.createElement('div');wrap.className='tablewrap';
   const list=t.players.filter(p=>p.name.toLocaleLowerCase('pl').includes(search)).sort((a,b)=>(average(b,sort)??-Infinity)-(average(a,sort)??-Infinity)||a.name.localeCompare(b.name));
   const h=document.createElement('h3');h.style.marginTop='16px';h.textContent=t.name+' — '+list.length+' zawodników';target.append(h);
   wrap.innerHTML='<table><tr><th>Zawodnik</th><th>Wyst.</th>'+cols.map(k=>'<th title="'+esc(nbaLabels[k]||k)+'">'+esc(k)+'</th>').join('')+'</tr>'+list.map(p=>'<tr><td><button class="nba-player-open" type="button" data-team="'+esc(t.id)+'" data-player="'+esc(p.id)+'" style="text-align:left;padding:5px 8px">'+esc(p.name)+(p.position?' ('+esc(p.position)+')':'')+'</button><br><small>'+ (p.inRoster?'Kadra ESPN':t.rosterAvailable?'Poza potwierdzoną kadrą / historia':'Historia')+'</small></td><td>'+rows(p).length+'</td>'+cols.map(k=>'<td>'+nbaNum(average(p,k))+'</td>').join('')+'</tr>').join('')+'</table>';
   if(!list.length)wrap.innerHTML='<p class="muted">Brak zawodników w tym zakresie.</p>';
   target.append(wrap);
   wrap.querySelectorAll('.nba-player-open').forEach(b=>b.onclick=()=>{$('nbaPlayerTeam').value=b.dataset.team;chooseTeam();$('nbaPlayer').value=b.dataset.player;choosePlayer();$('nbaPlayerDetailCard').scrollIntoView({block:'start'});});
  }
 }
 function chooseTeam(){
  $('nbaPlayer').replaceChildren();for(const p of team()?.players||[])$('nbaPlayer').add(new Option(p.name+' ('+p.history.length+' wyst.)',p.id));choosePlayer();
 }
 function choosePlayer(){
  const p=player(),keys=allKeys.filter(k=>p?.history.some(r=>Number.isFinite(r.stats?.[k])));
  const previous=$('nbaPlayerStat').value;
  $('nbaPlayerStat').replaceChildren();for(const k of keys)$('nbaPlayerStat').add(new Option(nbaLabels[k]||k,k));
  if(keys.includes(previous))$('nbaPlayerStat').value=previous;else if(keys.includes('PTS'))$('nbaPlayerStat').value='PTS';draw(true);
 }
 function draw(reset){
  const p=player(),key=$('nbaPlayerStat').value,out=$('nbaPlayerStats');
  if(!p||!key){out.textContent='Brak potwierdzonych statystyk wybranego zawodnika.';return;}
  const rr=rows(p),values=rr.map(r=>r.stats?.[key]).filter(Number.isFinite),m=nbaMean(values);
  if(reset)$('nbaPlayerLine').value=nbaBinaryStats.has(key)?.5:m.n?Math.floor(m.mean)+.5:'';
  const l=Number($('nbaPlayerLine').value),lineOk=$('nbaPlayerLine').value!==''&&Number.isInteger(l-.5);
  const pred=lineOk?nbaPlayerEstimate(rr,key,l):null;
  const last5=nbaMean(rr.slice(0,5).map(r=>r.stats?.[key])),minutes=nbaMean(rr.map(r=>r.stats?.MIN));
  const paired=rr.filter(r=>Number.isFinite(r.stats?.[key])&&Number.isFinite(r.stats?.MIN)&&r.stats.MIN>0);
  const rate=paired.length&&!nbaPercentStats.has(key)&&!nbaBinaryStats.has(key)&&key!=='MIN'&&key!=='+/-'?36*paired.reduce((s,r)=>s+r.stats[key],0)/paired.reduce((s,r)=>s+r.stats.MIN,0):null;
  let html='<h3>'+esc(p.name)+' — '+esc(nbaLabels[key]||key)+'</h3><div class="grid">'+metric('Średnia',nbaNum(m.mean))+metric('Ostatnie 5',nbaNum(last5.mean))+metric('Odchylenie SD',nbaNum(m.variance===null?null:Math.sqrt(m.variance)))+metric('Próba',m.n+' / '+rr.length)+metric('Średnie minuty',nbaNum(minutes.mean))+metric('Na 36 minut',nbaNum(rate))+metric('Powyżej linii',pred?pct(pred.p):'—')+metric('Poniżej linii',pred?pct(1-pred.p):'—')+'</div>';
  if(lineOk&&m.n)html+=pair('Historycznie powyżej',pct(values.filter(v=>v>l).length/m.n));
  html+='<p class="muted">'+(pred?'Model: '+esc(pred.model)+'. ':'Brak modelu lub minimum 5 obserwacji nieosiągnięte. ')+'Prognozy warunkowe na występ; bez korekty rywala i przyszłych minut. Skuteczność rzutów to średnia meczowa, nie ważona liczbą prób. Na 36 minut tylko z obserwacji z potwierdzonymi minutami.</p>';
  if(m.n&&values.every(x=>x>=0)){
   const max=Math.max(1,...values,lineOk?l:0);html+='<h3>Forma — od najstarszego występu</h3><div style="overflow-x:auto"><div style="display:flex;align-items:flex-end;gap:6px;min-width:'+Math.max(280,rr.length*46)+'px">';
   for(const r of rr.slice().reverse()){const v=r.stats?.[key];html+='<div title="'+esc(r.opponent+' '+r.date)+'" style="flex:1;min-width:40px;text-align:center"><strong>'+nbaNum(v)+'</strong><div style="height:110px;position:relative;display:flex;align-items:flex-end;justify-content:center">'+(lineOk&&l>=0?'<span style="position:absolute;bottom:'+100*l/max+'%;width:100%;border-top:1px dashed #eab308"></span>':'')+'<span style="width:60%;height:'+(Number.isFinite(v)?Math.max(1,100*v/max):0)+'%;background:'+(lineOk&&v>l?'#4ce1b3':lineOk&&v<l?'#e26d74':'#77aaff')+';border-radius:3px"></span></div><small>'+esc(r.date.slice(5))+'</small></div>';}
   html+='</div></div><p class="muted">Zielony: powyżej linii; czerwony: poniżej; żółta linia: próg.</p>';
  }
  html+='<div class="tablewrap"><table><tr><th>Data</th><th>Rywal</th><th>H/A</th><th>Minuty</th><th>'+esc(nbaLabels[key]||key)+'</th></tr>'+rr.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.opponent)+'</td><td>'+esc(r.venue||'—')+'</td><td>'+nbaNum(r.stats?.MIN)+'</td><td>'+nbaNum(r.stats?.[key])+'</td></tr>').join('')+'</table></div>';out.innerHTML=html;
 }
 $('nbaPlayerTeam').onchange=chooseTeam;$('nbaPlayer').onchange=choosePlayer;$('nbaPlayerStat').onchange=()=>draw(true);$('nbaPlayerLine').onchange=()=>draw(false);
 for(const id of ['nbaPlayerN','nbaPlayerVenue'])$(id).onchange=()=>{tables();draw(true);};
 $('nbaPlayerSearch').oninput=tables;$('nbaPlayerSort').onchange=tables;tables();chooseTeam();
}
$('nbaLoad').onclick=nbaLoad;$('nbaDate').onchange=nbaLoad;$('nbaAnalyze').onclick=nbaAnalyze;
$('nbaFixture').onchange=()=>{++nbaAnalysisSeq;nbaClear();$('nbaAnalyze').disabled=false;};
$('nbaN').onchange=()=>{++nbaAnalysisSeq;nbaClear();$('nbaAnalyze').disabled=false;};
document.querySelector('[data-tab="nba"]').addEventListener('click',()=>{if(!nbaLoaded)nbaLoad();});

