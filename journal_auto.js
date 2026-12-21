/* Local-only automatic sporting settlement. Never contact bookmaker accounts. */
function bjAutoNorm(s){return String(s??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/ł/g,'l').replace(/ø/g,'o').replace(/ß/g,'ss').replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();}
function bjAutoTeam(s){
 let words=bjAutoNorm(s).split(' '),strip=['fc','cf','sc','sk','afc'];
 if(strip.includes(words[0]))words.shift();
 if(strip.includes(words.at(-1)))words.pop();
 const k=words.join(' '),aliases={
 'man utd':'manchester united','man united':'manchester united','man city':'manchester city','brighton and hove albion':'brighton','brighton hove albion':'brighton','atletico madryt':'atletico madrid','real madryt':'real madrid','athletic bilbao':'athletic club','athletic bilbao club':'athletic club','internazionale':'inter milan','inter':'inter milan','ac milan':'milan','bayern munchen':'bayern munich','bayern monachium':'bayern munich','borussia monchengladbach':'borussia mgladbach','borussia m gladbach':'borussia mgladbach','paris saint germain':'psg','paris sg':'psg','paris st germain':'psg','wolverhampton wanderers':'wolves','wolverhampton':'wolves','tottenham hotspur':'tottenham','newcastle united':'newcastle','deportivo alaves':'alaves','real betis balompie':'real betis','rc celta de vigo':'celta vigo','celta de vigo':'celta vigo','celta':'celta vigo','red bull leipzig':'rb leipzig','bayer 04 leverkusen':'bayer leverkusen','sporting cp':'sporting lisbon','sporting clube de portugal':'sporting lisbon','ipswich town':'ipswich','genoa cfc':'genoa','hellas verona':'hellas verona','crystal palace':'crystal palace'
 };
 return Object.hasOwn(aliases,k)?aliases[k]:k;
}
function bjAutoParts(name){
 const v=String(name||'').trim().split(/\s*[·•|]\s*|\s*\n\s*/).filter(Boolean);
 if(v.length<2)return null;
 const pair=v.shift().split(/\s+(?:[-–—]|vs\.?|v)\s+/i);
 if(pair.length!==2)return null;
 const [home,away]=pair.map(x=>x.trim());
 if(!home||!away||bjAutoTeam(home)===bjAutoTeam(away)||!bjAutoTeam(home)||!bjAutoTeam(away))return null;
 return {home,away,text:v.join(' · ')};
}
function bjAutoMarket(parts){
 const normalize=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/ł/g,'l').replace(/,/g,'.').replace(/[–—]/g,'-').replace(/\s+/g,' ').trim();
 let text=normalize(parts.text),items=text.split(/\s*·\s*/).filter(Boolean);
 // Do not infer bet builders, handicaps, player bets, team-specific totals or extra time.
 if(/\b(?:handicap|azjatyck|asian|dogryw|karne|kwalifik|awans|zawodnik|bet builder|gracz|druzyny gospodarzy|druzyny gosci|gospodarze i|goscie i)\w*/.test(text))return null;
 const selections=items.filter(s=>/^(?:powyzej|ponizej|over|under)\s+\d+(?:\.\d+)?$/.test(s));
 let label=text,bound=null;
 if(selections.length===1){label=items.filter(x=>x!==selections[0]).join(' · ').trim();bound=selections[0];}
 else if(items.length===1){
  const m=text.match(/^(.*?)\s+(powyzej|ponizej|over|under)\s+(\d+(?:\.\d+)?)$/);
  if(m){label=m[1];bound=m[2]+' '+m[3];}
 }
 const periodOf=s=>{
  const one=/(?:\b(?:i|1\.?|pierwszej|pierwsza)\s*(?:polow[aey]|polowie)|\b(?:w )?pierwszej polowie|\bdo przerwy|\b1h\b)/.test(s);
  const two=/(?:\b(?:ii|2\.?|drugiej|druga)\s*(?:polow[aey]|polowie)|\b2h\b)/.test(s);
  return one&&two?null:one?'ht':two?'second':'ft';
 };
 const stripPeriod=s=>s.replace(/\b(?:w |na )?(?:i|ii|1\.?|2\.?|pierwszej|pierwsza|drugiej|druga)\s*(?:polow[aey]|polowie)\b/g,'').replace(/\bdo przerwy\b|\b[12]h\b|\bw meczu\b|\bcaly mecz\b|\b(90 minut|regulaminowy czas gry)\b/g,'').replace(/\s+/g,' ').trim();
 const choice=s=>{
  const k=normalize(s);
  if(['1','x','2','1x','x2','12'].includes(k))return k.toUpperCase();
  if(k==='remis'||k==='draw')return 'X';
  if(k==='gospodarze'||k==='wygrana gospodarzy'||bjAutoTeam(s)===bjAutoTeam(parts.home))return '1';
  if(k==='goscie'||k==='wygrana gosci'||bjAutoTeam(s)===bjAutoTeam(parts.away))return '2';
  return null;
 };
 if(bound){
  const m=bound.match(/^(powyzej|ponizej|over|under)\s+(\d+(?:\.\d+)?)$/);
  const line=Number(m?.[2]),dir=['powyzej','over'].includes(m?.[1])?'over':'under';
  if(!m||!Number.isFinite(line)||line<0||line>500||!Number.isInteger(line*2))return null;
  let p=periodOf(label);if(!p)return null;
  const early=/\bod 0:00 do 9:59(?: minuty| minut)?$/.test(label);
  if(early){label=label.replace(/\s+od 0:00 do 9:59(?: minuty| minut)?$/,'');p='early';}
  if(/\d+:\d+|\b(?:minut|minuty|przed|po|od|do)\b/.test(label.replace(/do przerwy|90 minut/g,''))&&!early)return null;
  let k=stripPeriod(label).replace(/^(?:liczba|suma|laczna liczba|lacznie)\s+/,'').replace(/\s+(?:obu druzyn|obydwu druzyn|obydwie druzyny|lacznie)$/,'').trim();
  const stats={'gole':'goals','goli':'goals','bramki':'goals','bramek':'goals','rzuty rozne':'corners','rzutow roznych':'corners','rogi':'corners','rogow':'corners','strzaly':'shots','strzalow':'shots','strzaly celne':'sot','strzalow celnych':'sot','zolte kartki':'yellow','zoltych kartek':'yellow','czerwone kartki':'red','czerwonych kartek':'red','faule':'fouls','fauli':'fouls','spalone':'offside','spalonych':'offside'};
  const stat=stats[k];if(!stat||p==='early'&&stat!=='corners'||p==='ht'&&!['goals','corners'].includes(stat)||p==='second'&&stat!=='goals')return null;
  return {kind:'total',stat,period:p,line,dir};
 }
 // Split explicit market/selection; accept a small grammar rather than guess.
 let s=items.at(-1),market=items.slice(0,-1).join(' · '),p=periodOf(market);
 if(items.length===1){
  const q=text.match(/^(wynik meczu(?: \(1x2\))?|1x2|btts|obie druzyny strzela|dokladny wynik)\s+(.+)$/);
  if(q){market=q[1];s=q[2];p=periodOf(market);}
  else if(['1','x','2','1x','x2','12','remis','draw'].includes(text)){market='wynik meczu';p='ft';}
  else return null;
 }
 if(!p)return null;
 if(/^(?:polowa \/ mecz(?: \(ht\/ft\))?|ht\s*\/\s*ft|htft|wynik do przerwy \/ wynik meczu)$/.test(market)){
  const m=s.match(/^([1x2])\s*\/\s*([1x2])$/);return m?{kind:'htft',choice:m[1].toUpperCase()+'/'+m[2].toUpperCase()}:null;
 }
 const k=stripPeriod(market);
 if(/^(?:wynik(?: meczu)?(?: \(1x2\))?|1x2|zwyciezca meczu|wynik koncowy|podwojna szansa)$/.test(k)){
  const c=choice(s);
  if(!c||k==='podwojna szansa'&&!['1X','X2','12'].includes(c))return null;
  return {kind:'choice',period:p,choice:c};
 }
 if(/^(?:dokladny wynik(?: meczu)?|wynik dokladny)$/.test(k)){
  const m=s.match(/^(\d{1,2})\s*:\s*(\d{1,2})$/);return m?{kind:'score',period:p,score:[+m[1],+m[2]]}:null;
 }
 if(/^(?:obie druzyny(?: strzela| strzela gola| zdobeda bramke)?|btts)$/.test(k))return ['tak','nie','yes','no'].includes(s)?{kind:'btts',period:p,yes:['tak','yes'].includes(s)}:null;
 if(p==='ft'&&/^(?:kto wykona wiecej roznych(?: \(1x2\))?|wiecej rzutow roznych|wynik rzutow roznych)$/.test(k)){
  const c=choice(s);return ['1','X','2'].includes(c)?{kind:'statChoice',stat:'corners',choice:c,period:p}:null;
 }
 return null;
}
function bjAutoMatch(parts,day,fixtures){
 const h=bjAutoTeam(parts.home),a=bjAutoTeam(parts.away);
 const rows=(Array.isArray(fixtures)?fixtures:[]).filter(f=>f.date===day&&(h===bjAutoTeam(f.home)||h===bjAutoTeam(f.homeKey))&&(a===bjAutoTeam(f.away)||a===bjAutoTeam(f.awayKey)));
 const unique=[...new Map(rows.map(f=>[String(f.leagueId)+':'+f.id,f])).values()];
 return unique.length===1?{fixture:unique[0]}:{fixture:null,detail:unique.length?'Kilka pasujących meczów — sprawdź nazwy i datę.':'Nie znaleziono jednoznacznego meczu w obsługiwanych ligach.'};
}
function bjAutoScoreValid(v){return Array.isArray(v)&&v.length===2&&v.every(n=>Number.isInteger(n)&&n>=0&&n<=500);}
function bjAutoUnfinished(f){
 const status=String(f?.status||'');
 return /POSTPON|CANCEL|ABANDON|SUSPEND|FINAL|FULL_TIME|PENALT|EXTRA_TIME/i.test(status)&&status!=='STATUS_CONFLICT'?{state:'review',detail:'Mecz przełożony, przerwany lub zakończony poza regulaminowym czasem. Sprawdź rozliczenie u bukmachera.'}:{state:'waiting',detail:status==='STATUS_CONFLICT'?'Niespójne dane — czekam na potwierdzenie.':'Mecz nie ma potwierdzonego wyniku po 90 minutach.'};
}
function bjAutoEvaluate(m,r){
 const f=r?.fixture;
 if(!f?.finished||!bjAutoScoreValid(f.score))return bjAutoUnfinished(f);
 const score=p=>p==='ft'?f.score:bjAutoScoreValid(f.ht)?p==='ht'?f.ht:f.score.map((n,i)=>n-f.ht[i]):null;
 const winner=v=>v[0]>v[1]?'1':v[0]<v[1]?'2':'X';
 const actual=(m)=>{if(m.stat==='goals')return score(m.period);
  if(m.period==='early')return r.corner10;
  const k=({corners:m.period==='ht'?'Corner Kicks 1H':'Corner Kicks',shots:'Total Shots',sot:'Shots on Goal',yellow:'Yellow Cards',red:'Red Cards',fouls:'Fouls',offside:'Offsides'})[m.stat];
  return ['home','away'].map(s=>r.stats?.[s]?.[k]);
 };
 const v=score(m.period||'ft');let ok=null,detail='';
 if(m.kind==='htft'){
  const ht=score('ht');if(bjAutoScoreValid(ht)){detail=winner(ht)+'/'+winner(f.score)+' (HT '+ht.join(':')+', FT '+f.score.join(':')+')';ok=m.choice===winner(ht)+'/'+winner(f.score);}
 }else if(m.kind==='total'||m.kind==='statChoice'){
  if(m.kind==='total'&&m.stat==='corners'&&m.period==='early'&&bjAutoScoreValid(r.corner10Bounds?.min)&&bjAutoScoreValid(r.corner10Bounds?.max)&&r.corner10Bounds.min.every((x,i)=>x<=r.corner10Bounds.max[i])){
   const lo=r.corner10Bounds.min.reduce((a,b)=>a+b,0),hi=r.corner10Bounds.max.reduce((a,b)=>a+b,0);
   if(lo!==hi){
    let state='review';
    if(m.dir==='over'){if(lo>m.line)state='won';else if(hi<m.line)state='lost';}
    else{if(hi<m.line)state='won';else if(lo>m.line)state='lost';}
    return {state,detail:'Potwierdzony przedział rożnych 0:00–9:59: '+lo+'–'+hi+(state==='review'?' · graniczna minuta niejednoznaczna.':' · wynik typu jednoznaczny.')};
   }
  }
  const a=actual(m);
  if(bjAutoScoreValid(a)){const sum=a[0]+a[1];detail='Potwierdzone: '+a.join(' + ')+' = '+sum;
   if(m.kind==='statChoice')ok=winner(a)===m.choice;
   else if(sum===m.line)return {state:'push',detail:detail+' · linia trafiona dokładnie, sprawdź zasady zwrotu.'};
   else ok=m.dir==='over'?sum>m.line:sum<m.line;
  }
 }else if(bjAutoScoreValid(v)){
  detail='Wynik '+v.join(':');
  if(m.kind==='choice')ok=m.choice.includes(winner(v));
  else if(m.kind==='score')ok=v[0]===m.score[0]&&v[1]===m.score[1];
  else if(m.kind==='btts')ok=(v[0]>0&&v[1]>0)===m.yes;
 }
 return ok===null?{state:'review',detail:'Mecz zakończony '+f.score.join(':')+', ale brak potwierdzonych danych dla tego rynku.'}:{state:ok?'won':'lost',detail};
}
function bjAutoOutcome(b,legs,today){
 // Never invent a cash-out, void, bonus, or payout not printed on the receipt.
 if(b.status!=='pending'||!legs.length)return {...b,legs};
 const states=legs.map(l=>l.autoResult?.state);
 if(states.includes('lost'))return {...b,legs,status:'lost',settled:today,payout:0,autoSource:'result'};
 if(states.every(s=>s==='won')){
  const prod=bjProduct(legs);
  if(Number.isFinite(b.potential)&&b.potential>0&&prod!==null&&Number.isFinite(prod)&&Math.abs(prod-b.odds)<=Math.max(.02,.005*b.odds))
   return {...b,legs,status:'won',settled:today,payout:b.potential,autoSource:'receipt'};
 }
 return {...b,legs};
}
function bjAutoLegHTML(l){
 const r=l.autoResult,labels={won:'Trafione',lost:'Nietrafione',push:'Sprawdź zwrot',review:'Do weryfikacji',waiting:'Oczekuje'};
 return '<div class="bj-auto-leg"><div><strong>'+esc(l.name||'Zdarzenie')+'</strong><span>'+esc(l.matchDate||'Brak daty meczu')+' · kurs '+esc(l.odds===null?'—':String(l.odds))+'</span></div><div class="bj-auto-state" data-state="'+esc(r?.state||'waiting')+'">'+esc(labels[r?.state]||'Oczekuje')+'</div>'+(r?.detail?'<small>'+esc(r.detail)+'</small>':'')+'</div>';
}
function bjAutoTicketBadge(b){
 if(b.status!=='pending'&&!b.autoSource)return '';
 const won=b.legs.filter(l=>l.autoResult?.state==='won').length,lost=b.legs.filter(l=>l.autoResult?.state==='lost').length,review=b.legs.filter(l=>['review','push'].includes(l.autoResult?.state)).length,missing=b.legs.filter(l=>!l.matchDate).length;
 let msg=b.autoSource==='receipt'?'Auto · wypłata przepisana z kuponu (niepotwierdzona przez bukmachera).':b.autoSource==='result'?'Auto · wynik sportowy; 0 zł, sprawdź ewentualny bonus/cash out.':!b.auto?'Automat wyłączony dla tego kuponu.':b.sport!=='Piłka nożna'?'Dyscyplina poza automatycznym rozliczaniem.':!b.legs.length?'Brak zdarzeń na kuponie.':missing?'Brakuje daty meczu: '+missing+' z '+b.legs.length+' zdarzeń. Uzupełnij daty lub rozlicz ręcznie.':won===b.legs.length?'Wszystkie typy trafione. Sprawdź potencjalną wypłatę i komplet kursów.':review?'Do weryfikacji: '+review+' z '+b.legs.length+' zdarzeń. Rozwiń „Zdarzenia”, aby zobaczyć powód.':'Automatyczne sprawdzanie wyników.';
 let needs= b.status==='pending'&&(!b.auto||b.sport!=='Piłka nożna'||!b.legs.length||missing||review||won===b.legs.length);
 return '<div class="bj-auto-progress'+(needs?' bj-attention':'')+'"><div class="bj-auto-progress-top"><strong>'+(needs?'Wymaga weryfikacji':'Wyniki zdarzeń')+'</strong><small>'+won+'/'+b.legs.length+' trafionych'+(lost?' · '+lost+' nietraf.':'')+'</small></div><div class="bj-auto-bar" aria-hidden="true">'+b.legs.map(l=>'<span data-state="'+esc(l.autoResult?.state||'waiting')+'"></span>').join('')+'</div><small>'+esc(msg)+'</small></div>';
}
const bjAutoSettingKey='football-bet-journal-auto-v1';
let bjAutoEnabled=true,bjAutoBusy=false,bjAutoTimer=null,bjAutoLastRun=0,bjAutoDayRotation=new Map();
try{bjAutoEnabled=localStorage.getItem(bjAutoSettingKey)!=='off';}catch(e){}
function bjAutoEligible(b){return b.auto!==false&&b.sport==='Piłka nożna'&&b.legs.length&&(b.status==='pending'||b.autoSource==='result'&&b.status==='lost'&&b.legs.some(l=>!['won','lost','push'].includes(l.autoResult?.state)));}
function bjAutoDue(l,force){
 if(['won','lost','push'].includes(l.autoResult?.state))return false;
 if(force||!l.autoResult?.checked)return true;
 const elapsed=Date.now()-Date.parse(l.autoResult.checked);
 return !Number.isFinite(elapsed)||elapsed>(l.autoResult.state==='review'?3600000:240000);
}
function bjAutoSchedule(delay=1000){
 if(!bjAutoEnabled)return;
 clearTimeout(bjAutoTimer);bjAutoTimer=setTimeout(()=>bjAutoCheck(false),delay);
}
async function bjAutoCheck(force=false){
 if(bjAutoBusy||!bjStorageOk||!force&&!bjAutoEnabled||document.hidden&&!force)return;
 if(!$('bjFormCard').hidden){if(force)$('bjAutoStatus').textContent='Zapisz lub zamknij edycję kuponu przed sprawdzeniem.';return;}
 const today=archiveToday(),since=archiveDateShift(today,-365),at=new Date().toISOString();
 const base=bjBets,targets=base.filter(bjAutoEligible);
 if(!targets.length){$('bjAutoStatus').textContent='Brak kuponów piłkarskich do automatycznej weryfikacji.';return;}
 let rawAtStart;try{rawAtStart=localStorage.getItem(bjKey);}catch(e){return;}
 // Avoid applying stale in-memory data after another browser tab edited the journal.
 try{if(rawAtStart){const persisted=bjReadBackup(JSON.parse(rawAtStart),true);if(JSON.stringify(persisted.bets)!==JSON.stringify(base)||JSON.stringify(persisted.capital)!==JSON.stringify(bjCapital)){ $('bjAutoStatus').textContent='Dziennik zmienił się w innej karcie. Odśwież stronę przed sprawdzeniem.';return;}}}catch(e){return;}
 bjAutoBusy=true;$('bjAutoNow').disabled=true;$('bjAutoStatus').textContent='Sprawdzam oficjalne wyniki ESPN…';
 let changes=0,settled=0,errors=0;
 const memo=new Map(),updated=new Map(),work=[];
 const result=(state,detail,fixture)=>({state,detail,checked:at,fixtureId:fixture?.id||null,league:fixture?.leagueId||null});
 try{
  for(const b of targets){
   const legs=b.legs.map(l=>({...l}));
   for(let i=0;i<legs.length;i++){
    const l=legs[i];
    if(!bjAutoDue(l,force))continue;
    if(!bjValidDate(l.matchDate)||l.matchDate<b.date||l.matchDate<since){l.autoResult=result('review','Uzupełnij prawidłową datę meczu (nie starszą niż rok).');continue;}
    const parts=bjAutoParts(l.name),market=parts&&bjAutoMarket(parts);
    if(!parts||!market){l.autoResult=result('review','Nierozpoznany lub nieobsługiwany rynek. Uzupełnij dokładny mecz i typ.');continue;}
    if(l.matchDate>today){l.autoResult=result('waiting','Mecz zaplanowany na '+l.matchDate);continue;}
    work.push({b,legs,i,l,parts,market});
   }
   updated.set(b.id,{b,legs});
  }
  // At most two dates per pass. Rotate oldest-checked dates so long
  // journals make progress without blocking the analysis server.
  const dates=[...new Set(work.map(x=>x.l.matchDate))].sort((a,b)=>(bjAutoDayRotation.get(a)||0)-(bjAutoDayRotation.get(b)||0)||b.localeCompare(a)).slice(0,2);
  let queries=0;
  for(const day of dates){
   if(document.hidden&&!force)break;
   bjAutoDayRotation.set(day,Date.now());
   let data;
   try{data=await callApi('journal/fixtures',{date:day});if(!Array.isArray(data?.fixtures)||data.date!==day)throw Error('Niekompletna lista meczów.');}
   catch(e){errors++;for(const w of work.filter(x=>x.l.matchDate===day))w.l.autoResult=result('waiting','Terminarz ESPN chwilowo niedostępny. Ponowimy sprawdzenie.');continue;}
   for(const w of work.filter(x=>x.l.matchDate===day)){
    const match=bjAutoMatch(w.parts,day,data.fixtures),f=match.fixture;
    if(!f){w.l.autoResult=result('review',match.detail+(data.unavailable?.length?' Część lig niedostępna.':''));continue;}
    if(!f.finished){const v=bjAutoUnfinished(f);w.l.autoResult=result(v.state,v.detail,f);continue;}
    const key=f.leagueId+':'+f.id;
    let r=memo.get(key);
    if(!memo.has(key)){
     if(queries>=20)continue;
     queries++;
     try{r=await callApi('journal/result',{date:day,id:f.id,league:f.leagueId});memo.set(key,r);}
     catch(e){errors++;memo.set(key,null);continue;}
    }
    if(!r){w.l.autoResult=result('waiting','Wynik lub statystyki ESPN chwilowo niedostępne. Ponowimy sprawdzenie.',f);continue;}
    if(r.fixture?.date!==day||String(r.fixture?.id)!==String(f.id)||r.fixture?.leagueId!==f.leagueId||bjAutoTeam(r.fixture?.home)!==bjAutoTeam(f.home)||bjAutoTeam(r.fixture?.away)!==bjAutoTeam(f.away)){w.l.autoResult=result('review','Niespójne dane meczu — wymaga weryfikacji.',f);continue;}
    const v=bjAutoEvaluate(w.market,r);w.l.autoResult=result(v.state,v.detail,f);
   }
  }
  if(!force&&!bjAutoEnabled||localStorage.getItem(bjKey)!==rawAtStart||bjBets!==base||!$('bjFormCard').hidden){$('bjAutoStatus').textContent='Kupony zmieniły się podczas sprawdzania. Ponów po zapisaniu.';return;}
  const next=base.map(b=>{
   const u=updated.get(b.id);if(!u)return b;
   const candidate=bjAutoOutcome(b,u.legs,today);
   const v=bjValidate(candidate);
   if(JSON.stringify(v)!==JSON.stringify(b)){changes++;if(b.status==='pending'&&v.status!=='pending')settled++;return v;}
   return b;
  });
  if(changes){bjPersist(next);bjRender();}
  bjAutoLastRun=Date.now();$('bjAutoStatus').textContent='Sprawdzono o '+new Date().toLocaleTimeString('pl-PL',{hour:'2-digit',minute:'2-digit'})+' · rozliczono: '+settled+(errors?' · Część danych niedostępna; ponowimy.':'.')+(work.some(w=>!dates.includes(w.l.matchDate))?' Pozostałe daty w kolejnych cyklach.':'');
 }catch(e){$('bjAutoStatus').textContent='Sprawdzanie przerwane: '+String(e.message||e)+'. Zapisanych rozliczeń nie nadpisano.';}
 finally{bjAutoBusy=false;$('bjAutoNow').disabled=false;if(bjAutoEnabled&&!document.hidden)bjAutoSchedule(300000);}
}
(function(){
 const box=document.createElement('div');box.id='bjAutoPanel';box.innerHTML='<div class="bj-auto-head"><div><h3>Automatyczne rozliczenia</h3><small>Wyniki ESPN · bez logowania do bukmachera</small></div><label class="bj-auto-check"><input id="bjAutoToggle" type="checkbox"> Auto</label></div><p class="muted">Sprawdzanie przy otwarciu strony i co 5 minut, kiedy jest otwarta. Zwykłe single / AKO: przegrana po potwierdzonym nietrafionym typie, wygrana z kwotą z kuponu tylko przy wszystkich trafionych zdarzeniach. Automatyczne kwoty wchodzą do salda dziennika, ale nie są potwierdzone przez bukmachera. Data rozliczenia = dzień sprawdzenia. Zwroty, cash out oraz rynki nieobsługiwane rozlicz ręcznie.</p><button id="bjAutoNow" type="button">Sprawdź teraz</button><small id="bjAutoStatus" role="status" aria-live="polite"></small>';
 const first=$('bjTotals');first.parentNode.insertBefore(box,first.nextSibling);
 const style=document.createElement('style');style.textContent=`
 #bjAutoPanel{margin:18px 0 0;padding:16px;border:1px solid #49405f;background:#201c2b;border-radius:16px}
 #bjAutoPanel .bj-auto-head,.bj-auto-progress-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
 #bjAutoPanel h3{margin:0 0 4px} #bjAutoPanel p{font-size:13px;margin:12px 0} #bjAutoNow{width:100%;margin-bottom:8px} #bjAutoStatus{display:block;color:#b8b2ca;min-height:16px}
 #journal .bj-auto-check{display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;flex-shrink:0;margin:6px 0}
 #journal .bj-auto-check input{width:20px!important;height:20px!important;min-height:0!important;margin:0;accent-color:#b4a5ff}
 #journal .bj-leg-date{grid-column:1/-1;display:grid;grid-template-columns:100px minmax(0,1fr);align-items:center;gap:8px;margin:0 0 4px;font-size:12px}
 #journal .bj-leg-date input{width:100%;min-width:0}
 #journal .bj-auto-progress{border:1px solid #3e354e;border-radius:12px; padding:10px;margin:10px 0;background:#211e2c}
 #journal .bj-auto-progress-top strong{font-size:12px} #journal .bj-auto-progress small{font-size:11px;line-height:1.45}
 #journal .bj-auto-bar{display:flex;gap:3px;margin:8px 0} #journal .bj-auto-bar span{height:5px;border-radius:5px;background:#514858;flex:1}
 #journal .bj-auto-bar span[data-state=won]{background:#71dfad} #journal .bj-auto-bar span[data-state=lost]{background:#ff899b} #journal .bj-auto-bar span[data-state=review],#journal .bj-auto-bar span[data-state=push]{background:#e2bd78}
 #journal .bj-auto-leg{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px 10px;padding:10px 0;border-top:1px solid #3e354e}
 #journal .bj-auto-leg strong,#journal .bj-auto-leg span{display:block;overflow-wrap:anywhere;font-size:13px;line-height:1.35}
 #journal .bj-auto-leg span,#journal .bj-auto-leg small{color:#b8b2ca;font-size:11px;margin-top:3px}
 #journal .bj-auto-leg small{grid-column:1/-1} #journal .bj-auto-state{align-self:start;padding:5px 7px;border-radius:7px;background:#3a3349;color:#ccc2e4;font-size:11px;font-weight:650;white-space:nowrap}
 #journal .bj-auto-state[data-state=won]{background:#193b31;color:#9cf3ce} #journal .bj-auto-state[data-state=lost]{background:#462b38;color:#ffb7c0}
 #journal .bj-auto-state[data-state=review],#journal .bj-auto-state[data-state=push]{background:#433925;color:#f1d39b}
 @media(max-width:600px){#bjAutoPanel{padding:12px}#journal .bj-leg-date{grid-template-columns:90px minmax(0,1fr)}}
 `;document.head.append(style);
 $('bjAutoToggle').checked=bjAutoEnabled;
 $('bjAutoToggle').onchange=()=>{bjAutoEnabled=$('bjAutoToggle').checked;try{localStorage.setItem(bjAutoSettingKey,bjAutoEnabled?'on':'off');}catch(e){}if(bjAutoEnabled)bjAutoSchedule(250);else{clearTimeout(bjAutoTimer);$('bjAutoStatus').textContent='Automatyczne sprawdzanie wyłączone.';}};
 $('bjAutoNow').onclick=()=>bjAutoCheck(true);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&bjAutoEnabled&&Date.now()-bjAutoLastRun>120000)bjAutoSchedule(500);});
 window.addEventListener('focus',()=>{if(bjAutoEnabled&&Date.now()-bjAutoLastRun>120000)bjAutoSchedule(500);});
 if(bjAutoEnabled)bjAutoSchedule(1500);else $('bjAutoStatus').textContent='Automatyczne sprawdzanie wyłączone.';
})();

/* Explicit, local manual reconciliation for existing tickets. Never infer that
   an unsupported bet was lost; only apply the user's confirmed selection. */
function bjRepairLossRows(bets,ids,day,today){
 const wanted=new Set(ids);
 if(!wanted.size)throw Error('Zaznacz co najmniej jeden kupon.');
 if(!bjValidDate(day)||day>today)throw Error('Wybierz prawidłową datę rozliczenia (nie przyszłą).');
 const chosen=bets.filter(b=>wanted.has(b.id)&&b.status==='pending');
 if(chosen.length!==wanted.size)throw Error('Lista oczekujących uległa zmianie. Sprawdź zaznaczenie.');
 if(chosen.some(b=>day<b.date))throw Error('Data rozliczenia nie może być wcześniejsza niż data zawarcia.');
 return {next:bets.map(b=>wanted.has(b.id)?bjValidate({...b,status:'lost',settled:day,payout:0,autoSource:null}):b),count:chosen.length,stake:bjRound(chosen.reduce((s,b)=>s+b.stake,0))};
}
function bjRepairDatesRows(bets,ids){
 const wanted=new Set(ids);
 let filled=0;
 const next=bets.map(b=>{
  if(b.status!=='pending'||!wanted.has(b.id)||!bjValidDate(b.date)||b.date>archiveToday())return b;
  const legs=b.legs.map(l=>{
   if(bjValidDate(l.matchDate))return l;
   filled++;return {...l,matchDate:b.date,autoResult:null};
  });
  return {...b,legs};
 });
 return {next,filled};
}
function bjRepairPersist(next){
 // A second tab may have changed the same journal. Refuse to overwrite.
 const raw=localStorage.getItem(bjKey);
 if(raw){const stored=bjReadBackup(JSON.parse(raw),true);if(JSON.stringify(stored.bets)!==JSON.stringify(bjBets)||JSON.stringify(stored.capital)!==JSON.stringify(bjCapital))throw Error('Dziennik zmienił się w innej karcie. Odśwież stronę.');}
 if(!$('bjFormCard').hidden)throw Error('Najpierw zapisz lub zamknij edytowany kupon.');
 bjPersist(next);
}
(function(){
 const box=document.createElement('div');box.id='bjRepairBox';
 box.innerHTML='<div class="bj-repair-top"><div><h3>Rozlicz oczekujące</h3><small id="bjRepairCount"></small></div><button id="bjRepairOpen" type="button" class="bj-loss-btn">Rozlicz ręcznie</button></div><div id="bjRepairPanel" hidden><p class="muted">Zaznacz tylko kupony, które rzeczywiście przegrały. Ustawimy wypłatę 0 zł i przeliczymy saldo. Nie zmienimy kuponów rozliczonych.</p><div class="bj-repair-actions"><button id="bjRepairAll" type="button">Zaznacz wszystkie</button><button id="bjRepairNone" type="button">Odznacz</button></div><div id="bjRepairRows"></div><label>Data rozliczenia<input id="bjRepairDate" type="date"></label><p id="bjRepairTotal"></p><button id="bjRepairApply" type="button" class="bj-loss-btn" disabled>Rozlicz zaznaczone jako przegrane</button></div><div id="bjRepairDatesBox" hidden><p class="muted" id="bjRepairDatesCount"></p><button id="bjRepairDates" type="button">Ustaw daty brakujących meczów</button><small>Użyj tylko, jeśli były w dniu zawarcia kuponu.</small></div><p id="bjRepairStatus" role="status" aria-live="polite"></p>';
 $('bjAutoPanel').insertAdjacentElement('afterend',box);
 const style=document.createElement('style');style.textContent=`
 #bjRepairBox{margin:12px 0 0;padding:14px;border:1px solid #49405f;background:#201c2b;border-radius:16px}
 #bjRepairBox .bj-repair-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
 #bjRepairBox h3{margin:0 0 4px;font-size:16px} #bjRepairBox p{font-size:13px;margin:12px 0} #bjRepairBox small{display:block;color:#b8b2ca}
 #bjRepairBox .bj-repair-actions{display:flex;gap:8px;margin:12px 0} #bjRepairBox .bj-repair-actions button{flex:1}
 #bjRepairBox .bj-repair-row{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid #3e354e}
 #bjRepairBox .bj-repair-row input{width:20px!important;height:20px!important;min-height:0!important;flex:0 0 20px;accent-color:#b4a5ff;margin:0}
 #bjRepairBox .bj-repair-row>span{min-width:0;flex:1;overflow-wrap:anywhere} #bjRepairBox .bj-repair-row strong{display:block;font-size:13px}
 #bjRepairBox .bj-repair-row small{font-size:11px;line-height:1.35}
 #bjRepairBox #bjRepairPanel{margin-top:12px} #bjRepairBox #bjRepairApply,#bjRepairBox #bjRepairDates{width:100%}
 #bjRepairBox #bjRepairDate{width:100%} #bjRepairBox #bjRepairRows{max-height:420px;overflow:auto}
 #journal .bj-loss-btn{border:1px solid #8e465d!important;background:#482939!important;color:#ffd2dc!important}
 #journal .bj-loss-btn:disabled{opacity:.42}
 #journal .bj-attention{border-color:#705c3f;background:#2c2630}
 #bjRepairDatesBox{border-top:1px solid #3e354e;padding-top:4px;margin-top:12px} #bjRepairDatesBox small{margin-top:6px}
 #bjRepairStatus{color:#d5c9ee;font-size:12px} #bjRepairStatus:empty{display:none}
 @media(max-width:600px){#bjRepairBox{padding:12px}#bjRepairOpen{font-size:12px;max-width:130px;white-space:normal}}
 `;document.head.append(style);
 const selected=new Set();
 const pending=()=>bjBets.filter(b=>b.status==='pending').sort((a,b)=>a.date.localeCompare(b.date));
 const missing=()=>pending().filter(b=>b.legs.some(l=>!bjValidDate(l.matchDate)));
 const total=()=>{
  const rows=pending().filter(b=>selected.has(b.id));$('bjRepairTotal').textContent='Zaznaczone: '+rows.length+' · strata '+bjMoney(bjRound(rows.reduce((s,b)=>s+b.stake,0)));
  $('bjRepairApply').disabled=!rows.length;
 };
 const refresh=()=>{
  const rows=pending(),ids=new Set(rows.map(b=>b.id));for(const id of selected)if(!ids.has(id))selected.delete(id);
  const review=rows.filter(b=>!b.auto||b.sport!=='Piłka nożna'||!b.legs.length||b.legs.some(l=>!l.matchDate||['review','push'].includes(l.autoResult?.state))).length;
  $('bjRepairCount').textContent=rows.length+' oczekujących'+(review?' · '+review+' wymaga weryfikacji':'');
  $('bjRepairOpen').disabled=!rows.length;
  if(!rows.length)$('bjRepairPanel').hidden=true;
  const old=missing();$('bjRepairDatesBox').hidden=!old.length;$('bjRepairDatesCount').textContent='Starsze kupony bez dat meczów: '+old.length+'.';
  if(!$('bjRepairPanel').hidden){
   $('bjRepairRows').innerHTML=rows.map(b=>'<label class="bj-repair-row"><input type="checkbox" data-bj-repair-id="'+esc(b.id)+'" '+(selected.has(b.id)?'checked':'')+'><span><strong>'+esc(b.book||'Kupon')+' · '+esc(b.date)+' · '+esc(bjMoney(b.stake))+'</strong><small>'+esc((b.ref?b.ref+' · ':'')+(b.legs[0]?.name||'Brak zdarzeń')+(b.legs.length>1?' + '+(b.legs.length-1)+' zd.':''))+'</small></span></label>').join('');
   total();
  }
 };
 const apply=(ids,day)=>{
  try{
   const r=bjRepairLossRows(bjBets,ids,day,archiveToday());
   if(!confirm('Potwierdzasz przegraną '+r.count+' kuponów i wypłatę 0 zł? Łączna strata: '+bjMoney(r.stake)+'.'))return;
   bjRepairPersist(r.next);for(const id of ids)selected.delete(id);
   bjSelectedDay=day;bjMonthDate=day.slice(0,7);bjRender();$('bjRepairStatus').textContent='Rozliczono '+r.count+' przegranych kuponów. Saldo i kalendarz zaktualizowane.';
  }catch(e){$('bjRepairStatus').textContent=e.message;}
 };
 window.bjRefreshRepairPanel=refresh;
 $('bjRepairDate').value=archiveToday();
 $('bjRepairOpen').onclick=()=>{$('bjRepairPanel').hidden=!$('bjRepairPanel').hidden;refresh();};
 $('bjRepairAll').onclick=()=>{pending().forEach(b=>selected.add(b.id));refresh();};
 $('bjRepairNone').onclick=()=>{selected.clear();refresh();};
 $('bjRepairRows').addEventListener('change',e=>{const c=e.target;if(c?.dataset?.bjRepairId){if(c.checked)selected.add(c.dataset.bjRepairId);else selected.delete(c.dataset.bjRepairId);total();}});
 $('bjRepairApply').onclick=()=>apply([...selected],$('bjRepairDate').value);
 $('bjRepairDates').onclick=()=>{
  try{
   const ids=missing().map(b=>b.id);
   if(!confirm('Ustawić datę zawarcia jako datę wszystkich brakujących meczów w '+ids.length+' oczekujących kuponach? Potwierdź WYŁĄCZNIE, jeśli wszystkie te mecze faktycznie odbywały się tego dnia.'))return;
   const r=bjRepairDatesRows(bjBets,ids);if(!r.filled)throw Error('Nie znaleziono brakujących dat.');
   bjRepairPersist(r.next);bjRender();$('bjRepairStatus').textContent='Uzupełniono '+r.filled+' dat. Sprawdzam wyniki…';
   if(!bjAutoBusy)bjAutoCheck(true);else bjAutoSchedule(500);
  }catch(e){$('bjRepairStatus').textContent=e.message;}
 };
 $('journal').addEventListener('click',e=>{const b=e.target.closest('button[data-bj-quick-loss]');if(!b)return;apply([b.dataset.bjQuickLoss],archiveToday());});
 refresh();
})();
