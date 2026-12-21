/* Private local journal. Accounting only, no betting recommendations. */
const bjKey='football-bet-journal-v1';
const bjStatusNames={pending:'Oczekuje',won:'Wygrany',lost:'Przegrany',void:'Zwrot',cashout:'Cash out'};
const bjMoney=v=>Number.isFinite(v)?v.toLocaleString('pl-PL',{style:'currency',currency:'PLN'}):'—';
const bjRound=v=>Math.round((v+Number.EPSILON)*100)/100;
function bjNumber(s){if(typeof s==='number')return Number.isFinite(s)?s:null;const v=String(s??'').trim().replace(/[\s\u00a0]/g,'').replace(',','.');return /^\d+(?:\.\d+)?$/.test(v)&&Number.isFinite(Number(v))?Number(v):null;}
function bjProduct(legs){return legs.length&&legs.every(l=>Number.isFinite(l.odds)&&l.odds>=1&&l.odds<=10000)?legs.reduce((p,l)=>p*l.odds,1):null;}
function bjProfit(b){return b.status==='pending'||!Number.isFinite(b.payout)?null:bjRound(b.payout-b.stake);}
function bjValidDate(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;}
const bjCapitalEmpty=()=>({opening:null,transfers:[]});
function bjAmount(v,allowZero=false){
 if(!Number.isFinite(v)||v<0||(!allowZero&&v<=0)||v>1e9||(!allowZero&&bjRound(v)<=0))throw Error('Podaj prawidłową kwotę w złotych.');
 return bjRound(v);
}
function bjValidateTransfer(t){
 if(!t||typeof t!=='object'||!bjValidDate(t.date)||!['deposit','withdrawal'].includes(t.kind))throw Error('Nieprawidłowa operacja kapitałowa.');
 return {id:String(t.id||crypto.randomUUID()).slice(0,100),date:t.date,kind:t.kind,amount:bjAmount(t.amount)};
}
function bjValidateCapital(c){
 if(!c||typeof c!=='object'||!Array.isArray(c.transfers)||c.transfers.length>10000)throw Error('Nieprawidłowy rejestr kapitału.');
 const opening=c.opening===null?null:bjAmount(c.opening,true);
 const transfers=c.transfers.map(bjValidateTransfer);
 if(new Set(transfers.map(t=>t.id)).size!==transfers.length)throw Error('Zduplikowane operacje kapitałowe.');
 return {opening,transfers};
}
function bjCapitalStats(c,rows){
 const a=bjStats(rows),deposits=bjRound(c.transfers.filter(t=>t.kind==='deposit').reduce((s,t)=>s+t.amount,0)),withdrawals=bjRound(c.transfers.filter(t=>t.kind==='withdrawal').reduce((s,t)=>s+t.amount,0));
 const net=c.opening===null?null:bjRound(c.opening+deposits-withdrawals);
 return {opening:c.opening,deposits,withdrawals,net,equity:net===null?null:bjRound(net+a.profit),available:net===null?null:bjRound(net+a.profit-a.open),open:a.open,profit:a.profit};
}
function bjReadBackup(d,local=false){
 if(Array.isArray(d))return {bets:d.map(bjValidate),capital:bjCapitalEmpty()};
 if(!d||![1,2].includes(d.version)||!Array.isArray(d.bets)||(!local&&d.bets.length>10000))throw Error('Nieprawidłowy format kopii.');
 return {bets:d.bets.map(bjValidate),capital:d.version===2?bjValidateCapital(d.capital):bjCapitalEmpty()};
}
function bjMergeBackup(currentBets,currentCapital,backup){
 const bets=new Map(currentBets.map(b=>[b.id,b])),transfers=new Map(currentCapital.transfers.map(t=>[t.id,t]));
 let addedBets=0,addedTransfers=0;
 for(const b of backup.bets)if(!bets.has(b.id)){bets.set(b.id,b);addedBets++;}
 for(const t of backup.capital.transfers)if(!transfers.has(t.id)){transfers.set(t.id,t);addedTransfers++;}
 const conflict=currentCapital.opening!==null&&backup.capital.opening!==null&&currentCapital.opening!==backup.capital.opening;
 return {bets:[...bets.values()],capital:bjValidateCapital({opening:currentCapital.opening??backup.capital.opening,transfers:[...transfers.values()]}),addedBets,addedTransfers,conflict};
}
function bjValidateLegResult(r){
 if(!r||!['waiting','review','won','lost','push'].includes(r.state)||typeof r.detail!=='string')return null;
 return {state:r.state,detail:r.detail.slice(0,250),checked:typeof r.checked==='string'?r.checked.slice(0,40):'',fixtureId:Number.isInteger(r.fixtureId)&&r.fixtureId>0?r.fixtureId:null,league:typeof r.league==='string'?r.league.slice(0,40):null};
}
function bjValidate(b){
 if(!b||typeof b!=='object'||!bjValidDate(b.date)||!Object.hasOwn(bjStatusNames,b.status)||!Number.isFinite(b.stake)||b.stake<=0||b.stake>1e8||!Number.isFinite(b.odds)||b.odds<1||b.odds>1e9)throw Error('Nieprawidłowa data, stawka, kurs lub status.');
 if(b.status!=='pending'&&(!bjValidDate(b.settled)||b.settled<b.date||!Number.isFinite(b.payout)||b.payout<0||b.payout>1e12))throw Error('Uzupełnij prawidłową datę rozliczenia i faktyczną wypłatę.');
 return {id:String(b.id||crypto.randomUUID()).slice(0,100),date:b.date,settled:b.status==='pending'?null:b.settled,book:String(b.book||'').slice(0,100),ref:String(b.ref||'').slice(0,100),sport:String(b.sport||'').slice(0,50),kind:b.kind==='single'?'single':'multi',stake:bjRound(b.stake),odds:b.odds,potential:Number.isFinite(b.potential)&&b.potential>=0?bjRound(b.potential):null,status:b.status,payout:b.status==='pending'?null:bjRound(b.payout),legs:(Array.isArray(b.legs)?b.legs:[]).slice(0,100).map(l=>({name:String(l.name||'').slice(0,500),odds:Number.isFinite(l.odds)&&l.odds>=1&&l.odds<=10000?l.odds:null,matchDate:bjValidDate(l.matchDate)?l.matchDate:null,autoResult:bjValidateLegResult(l.autoResult)})),note:String(b.note||'').slice(0,3000),auto:b.auto!==false,autoSource:['result','receipt'].includes(b.autoSource)&&b.status!=='pending'?b.autoSource:null};
}
// Compare normalized event identity, not just its odds or the match name.
function bjOCRNameKey(name){
 return String(name??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/ł/g,'l')
  .replace(/(\d),(?=\d)/g,'$1.').replace(/\s*[-–—−]\s*/g,' - ').replace(/[·•|]/g,' ').replace(/\s+/g,' ').trim();
}
function bjOCRMatchLine(name){return /\S\s+(?:[-–—]|vs\.?|v)\s+\S/i.test(name);}
function bjOCRGeneric(name){const k=bjOCRNameKey(name);return !bjOCRMatchLine(name)&&/^(?:powyzej|ponizej|over|under|tak\b|nie\b|yes\b|no\b|remis\b|draw\b|btts\b|obie druzyny|dokladny wynik|wynik\b|gole\b|total\b|rzuty rozne\b|rogi\b|kartki\b|handicap\b|[12x](?:\s|$))/.test(k);}
function bjOCREventKey(leg){return bjOCRNameKey(leg.name)+'|'+leg.odds;}
function bjParse(raw){
 const lines=String(raw).split(/\r?\n/).map(x=>x.trim()).filter(Boolean),out={legs:[],notes:[],stake:null,odds:null,potential:null,payout:null,status:'pending',book:'',date:null,ref:''};
 const money='(\\d+(?:[ \\u00a0]\\d{3})*(?:[.,]\\d{1,2})?)';
 function read(label,pattern=money){const re=new RegExp('(?:'+label+')\\s*[:=]?\\s*(?:PLN|zł)?\\s*'+pattern,'iu');for(let i=0;i<lines.length;i++){const m=(lines[i]+' '+(lines[i+1]||'')).match(re);if(m){const v=bjNumber(m[1]);if(v!==null)return v;}}return null;}
 out.stake=read('stawka(?:\\s+zakładu)?|kwota zakładu|stake|bet amount');
 out.odds=read('kurs\\s*(?:całkowity|łączny|sumaryczny|AKO)|łączny kurs|total odds|combined odds|kurs kuponu','(\\d+(?:[.,]\\d{1,4})?)');
 out.potential=read('możliwa wygrana|potencjalna wygrana|potencjalna wypłata|ewentualna wygrana|do wygrania|potential (?:return|payout|win)|possible win');
 out.payout=read('wypłacono|wypłata faktyczna|kwota wypłaty|actual payout|paid out');
 for(const book of ['STS','Fortuna','Superbet','Betclic','LV BET','forBET','ETOTO','Totalbet','Betfan','Fuksiarz','Betters','Bet365','PZBuk','eWinner'])if(new RegExp('\\b'+book+'\\b','i').test(raw)){out.book=book;break;}
 const ref=String(raw).match(/(?:nr\.?|numer|id)\s*(?:kuponu|zakładu)\s*[:#]?\s*([A-Z0-9-]{5,})/i);if(ref)out.ref=ref[1];
 const dm=String(raw).match(/(?:data\s*(?:zawarcia|zakładu|kuponu)|placed)\s*[: ]\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})/i);
 if(dm){const d=dm[3]+'-'+dm[2].padStart(2,'0')+'-'+dm[1].padStart(2,'0');if(bjValidDate(d))out.date=d;}
 const ignored=/stawka|kwota|saldo|wypłata|wypłacono|(?:możliwa|potencjalna|ewentualna)\s+wygrana|kurs.*(?:łączny|całkowity|sumaryczny|kuponu|ako)|total odds|combined odds|potential|podatek|bonus|pln|zł|data zawarcia|nr kuponu|numer kuponu/i;
 for(let i=0;i<lines.length;i++){
  const l=lines[i];if(ignored.test(l))continue;
  const m=l.match(/^(.*?)\s+(\d{1,3}[.,]\d{2,3})\s*$/);
  const solo=l.match(/^(?:(?:kurs|odds)\s*[:=]?\s*)?(\d{1,3}[.,]\d{2,3})$/i);
  // A line such as "Powyżej 2.50" followed by a price is the selection,
  // not another event at odds 2.50.
  const marketValue=m&&/(?:powyżej|poniżej|over|under|handicap|gole|rożne|kartki|strzały|total)/i.test(m[1]);
  if(!solo&&marketValue&&/^(?:(?:kurs|odds)\s*[:=]?\s*)?\d{1,3}[.,]\d{2,3}$/i.test(lines[i+1]||''))continue;
  let name='',v=null,nameIndex=i;
  if(solo&&i>0&&!ignored.test(lines[i-1])&&/[a-ząćęłńóśźż]/i.test(lines[i-1])&&!/^(?:kurs|odds)$/i.test(lines[i-1])){
   name=lines[i-1];v=bjNumber(solo[1]);nameIndex=i-1;
  }else if(m&&/[a-ząćęłńóśźż]/i.test(m[1])&&(!/\d{1,2}[:.]\d{2}\s*$/.test(m[1])||marketValue)){
   name=m[1].replace(/\b(?:kurs|odds)\s*[:=]?\s*$/i,'').trim();v=bjNumber(m[2]);
  }
  if(name&&v!==null&&v>=1&&v<=1000){
   // A selection may be printed below its match. Attach the nearest explicit
   // pairing, but never borrow a match across an earlier odds line or metadata.
   if(!bjOCRMatchLine(name))for(let k=nameIndex-1;k>=Math.max(0,nameIndex-3);k--){
    const prev=lines[k];
    if(ignored.test(prev)||/(?:^|\s)\d{1,3}[.,]\d{2,3}\s*$/.test(prev))break;
    if(bjOCRMatchLine(prev)){name=prev+' · '+name;break;}
   }
   const leg={name,odds:v};
   if(bjOCRGeneric(name)||!out.legs.some(x=>bjOCREventKey(x)===bjOCREventKey(leg)))out.legs.push(leg);
  }
 }
  const statusLine=lines.find(l=>/^(?:status\s*[:=]?\s*)?(?:wygrany|przegrany|zwrot|cash\s*out|won|lost|void)$/i.test(l));
 if(statusLine){
 const z=statusLine.toLowerCase();
 if(/przegrany|lost/.test(z))out.status='lost';
 else if(/wygrany|won/.test(z))out.status='won';
 else if(/zwrot|void/.test(z))out.status='void';
 else if(/cash\s*out/.test(z))out.status='cashout';
 }
 out.notes.push('Rozpoznanie automatyczne może pomylić kurs z inną liczbą. Zweryfikuj zdarzenia i kwoty przed zapisaniem.');
 return out;
}
// Superbet mobile receipts have one card per selection: kickoff, two teams,
// selection, market and odds. Parse the card instead of arbitrary nearby numbers.
function bjSuperbetLayout(raw){
 const s=bjOCRNameKey(raw);
 return (/aktywny\s*kupon|rozliczony\s*kupon/.test(s)&&/\b(?:komentarze|dodaj|superbonus|gotowka)\b/.test(s))||
  (/\bgotowka\b/.test(s)&&/\b(?:wklad|superbonus|pot\.?\s*wyplata)\b/.test(s))||
  (/\bsuperbet\b/.test(s)&&/\bdodaj\b/.test(s)&&/\b(?:dzis|jutro)\b/.test(s));
}
const bjSBMonths={sty:1,lut:2,mar:3,kwi:4,maj:5,cze:6,lip:7,sie:8,wrz:9,paz:10,lis:11,gru:12};
const bjSBRef=/\b([A-Z0-9]{3,8}-[A-Z0-9]{4,12})\b/i;
function bjSBTime(line){
 const s=bjOCRNameKey(line);
 return /^(?:(?:dzis|dzisiaj|jutro|pojutrze)[,.\s]+|\d{1,2}\s+(?:sty|lut|mar|kwi|maj|cze|lip|sie|wrz|paz|lis|gru)[a-z]*[,.\s]+|\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?[,.\s]+)\d{1,2}:\d{2}\b/.test(s);
}
function bjSBBoundary(line){
 const s=bjOCRNameKey(line);
 return bjSBTime(line)||bjSBRef.test(line)||/\bdodaj\s*$/.test(s)||/^(?:kurs(?:\s|$)|gotowka\b|wklad\b|superbonus\b|pot\.?\s*wyplata\b|kwota cash out\b|zysk\/strata\b|status\b|aktywny\s*kupon\b|rozliczony\s*kupon\b|home\s+live|wyzwania\b)/.test(s);
}
function bjSBTeam(line){
 if(!line)return '';
 const result=String(line).replace(/\s+(?:cx|ex|c[><\[\]]+|[©®™])\s*$/i,'').trim(),key=bjOCRNameKey(result);
 if(!/\p{L}/u.test(result)||result.length>90||bjSBBoundary(result)||bjOCRGeneric(result)||/^(?:liczba|suma|komentarze|zaklady|home|live|sport|kupony|gry|wyzwania)\b/.test(key)||/\b(?:home live|live sport|sport kupony)\b/.test(key))return '';
 return result.replace(/^[^\p{L}\p{N}]+/u,'').trim();
}
function bjSBPolish(s){
 return String(s).replace(/\bponizej\b/gi,'poniżej').replace(/\bpowyzej\b/gi,'powyżej').replace(/\brzutow\b/gi,'rzutów').replace(/\broznych\b/gi,'rożnych').replace(/\bzoltych\b/gi,'żółtych').replace(/\bzolte\b/gi,'żółte').replace(/\bdruzyn(y|a)?\b/gi,m=>m.replace(/druzyn/i,'drużyn')).replace(/\s+[.,;·]\s*$/,'').trim();
}
function bjSBMarket(line){
 return /^(?:liczba|suma|dokladna liczba|wynik meczu|wynik polowy|wynik [12i.]+ polow|dokladny wynik|podwojna szansa|zwyciezca meczu|strzeli|rzuty rozne|gole w |kartki w |obie druzyny|handicap|strzaly|strzaly celne)\b/.test(bjOCRNameKey(line));
}
function bjSBOdds(line){
 const m=String(line).match(/^(?:(.*?)\s+)?(\d{1,4}[.,]\d{2,4})\s*[.,;·]?\s*$/);
 if(!m)return null;
 const odds=bjNumber(m[2]),prefix=(m[1]||'').trim();
 if(odds===null||odds<1||odds>10000)return null;
 // "Poniżej 2.50" alone is a selection, not an offered price.
 if(/^(?:ponizej|powyzej|over|under|handicap)$/.test(bjOCRNameKey(prefix)))return null;
 return {odds,prefix};
}
function bjSBCard(lines){
 if(lines.length<2)return null;
 let match='',start=0;
 const a=bjSBTeam(lines[0]),b=bjSBTeam(lines[1]);
 if(a&&bjOCRMatchLine(a)){match=a;start=1;}
 else if(a&&b){match=a+' – '+b;start=2;}
 else return null;
 const body=lines.slice(start),candidates=[];
 for(let i=0;i<body.length;i++){
  const p=bjSBOdds(body[i]);
  if(p)candidates.push({...p,index:i});
 }
 if(candidates.length!==1)return null;
 const {odds,prefix,index}=candidates[0];
 const others=body.filter((_,i)=>i!==index).filter(l=>!bjSBBoundary(l)&&!bjSBOdds(l)&&/\p{L}|\d/u.test(l));
 let selection=prefix,market='';
 if(prefix&&bjSBMarket(prefix)){
  market=prefix;selection=others.find(x=>!bjSBMarket(x))||'';
 }else{
  if(!selection)selection=others.find(x=>!bjSBMarket(x))||'';
  market=others.find(x=>x!==selection&&bjSBMarket(x))||'';
 }
 if(!selection&&!market)return null;
 // Only a named, complete match/market is accepted; footer and totals never are legs.
 const name=[match,bjSBPolish(market),bjSBPolish(selection)].filter(Boolean).join(' · ');
 return {name,odds};
}
function bjParseSuperbet(raw){
 const lines=String(raw).split(/\r?\n/).map(x=>x.trim()).filter(Boolean),keys=lines.map(bjOCRNameKey);
 const out={legs:[],notes:[],stake:null,odds:null,potential:null,payout:null,status:'pending',book:'Superbet',date:null,ref:'',superbet:true,statusKnown:keys.some(s=>/aktywny\s*kupon/.test(s))};
 let summary=lines.findIndex((l,i)=>bjSBRef.test(l)&&(/\b\d{1,2}\s+(?:sty|lut|mar|kwi|maj|cze|lip|sie|wrz|paz|lis|gru)\s+20\d{2}\b/.test(keys[i]+' '+(keys[i+1]||''))||keys.slice(i+1,i+5).some(s=>/^kurs\b|^gotowka\b/.test(s))));
 if(summary>=0){
  out.ref=lines[summary].match(bjSBRef)[1].toUpperCase();
  const dm=(keys[summary]+' '+(keys[summary+1]||'')).match(/\b(\d{1,2})\s+(sty|lut|mar|kwi|maj|cze|lip|sie|wrz|paz|lis|gru)\s+(20\d{2})\b/);
  if(dm){const d=dm[3]+'-'+String(bjSBMonths[dm[2]]).padStart(2,'0')+'-'+dm[1].padStart(2,'0');if(bjValidDate(d))out.date=d;}
 }
 if(summary<0){
  const cash=keys.findIndex(s=>/^gotowka\b/.test(s));
  if(cash>=0){summary=cash;for(let i=cash-1;i>=Math.max(0,cash-4);i--)if(/^kurs\b/.test(keys[i])){summary=i;break;}}
 }
 const stop=summary<0?lines.length:summary;
 let incomplete=0;
 for(let i=0;i<stop;i++){
  if(!bjSBTime(lines[i]))continue;
  let end=i+1;
  while(end<stop&&end<i+15&&!bjSBBoundary(lines[end]))end++;
  const leg=bjSBCard(lines.slice(i+1,end));
  if(leg)leg.kickoffLabel=lines[i];
  if(leg){if(!out.legs.some(x=>bjOCREventKey(x)===bjOCREventKey(leg)))out.legs.push(leg);}
  else incomplete++;
  i=end-1;
 }
 // Financial values are read only from labelled fields in the footer.
 if(summary>=0){
  function value(label,price=false){
   const pattern=price?/\d{1,7}(?:[.,]\d{1,4})?/:/\d{1,3}(?:[ .]\d{3})+(?:,\d{2})|\d+(?:[.,]\d{1,2})?/;
   for(let i=summary;i<lines.length;i++){
    const m=keys[i].match(label);if(!m)continue;
    // Find digits in the raw labelled row to preserve decimal punctuation.
    let number=lines[i].match(pattern);
    if(!number&&lines[i+1]&&/^[\s\d.,]+(?:PLN|zł)?\s*$/i.test(lines[i+1]))number=lines[i+1].match(pattern);
    if(number){
     const n=bjNumber(number[0].includes(',')?number[0].replace(/\.(?=\d{3}(?:[. ,]|$))/g,''):number[0]);
     if(n!==null&&(price?n>=1&&n<=1e9:n>=0&&n<=1e12))return n;
    }
   }
   return null;
  }
  out.stake=value(/^gotowka(?:\s|:|$)/);
  out.odds=value(/^kurs(?:\s*(?:laczny|calkowity|kuponu))?(?:\s|:|$)/,true);
  out.potential=value(/^pot(?:\.|\s)?\s*wyplata(?:\s|:|$)|^potencjalna\s*wyplata(?:\s|:|$)/);
  // A Cash Out offer is NOT a paid payout. Require an explicit settled status.
  if(!keys.some(s=>/aktywny\s*kupon/.test(s))){
   const si=keys.findIndex((s,i)=>i>=summary&&/^status(?:\s|:|$)/.test(s));
   const status=si>=0?(keys[si]+' '+(keys[si+1]||'')):'';
   if(/\bprzegrany\b/.test(status)){out.status='lost';out.payout=0;}
   else if(/\bwygrany\b/.test(status))out.status='won';
   else if(/\bzwrot\b/.test(status))out.status='void';
   else if(/\bcash\s*out\b/.test(status))out.status='cashout';
   if(out.status!=='pending')out.statusKnown=true;
   if(out.status!=='pending'&&out.status!=='lost')out.payout=value(/^wyplacono(?:\s|:|$)|^faktyczna\s*wyplata(?:\s|:|$)|^wyplata\s*faktyczna(?:\s|:|$)/);
  }
 }
 if(incomplete)out.notes.push('Pominięto '+incomplete+' niepełnych kart meczu. Dołącz zdjęcie, na którym widać obie drużyny, typ i kurs.');
 else if(summary<0&&!out.legs.length)out.notes.push('Na jednym ze zdjęć nie znaleziono pełnej karty meczu. Sprawdź, czy widać datę, obie drużyny, typ i kurs.');
 return out;
}
function bjParseMany(pages){
 const sb=pages.some(bjSuperbetLayout);
 const parts=pages.map(p=>sb?bjParseSuperbet(p):bjParse(p)),out={legs:[],notes:[],stake:null,odds:null,potential:null,payout:null,status:'pending',book:'',date:null,ref:'',duplicates:0,conflicts:[],statusKnown:false};
 const fields={stake:'stawka',odds:'kurs łączny',potential:'potencjalna wypłata',payout:'faktyczna wypłata',book:'bukmacher',ref:'numer kuponu',date:'data',status:'status'};
 for(const [key,label] of Object.entries(fields)){
  const values=parts.filter(p=>key!=='status'||p.statusKnown||p.status!=='pending').map(p=>p[key]).filter(v=>v!==null&&v!=='');
  const unique=[...new Map(values.map(v=>[typeof v==='string'?v.toLowerCase():v,v])).values()];
  if(unique.length===1){out[key]=unique[0];if(key==='status')out.statusKnown=true;}
  else if(unique.length>1)out.conflicts.push(label);
 }
 const seen=new Set(),byName=new Map();let genericRepeat=false,differentOdds=false;
 for(const part of parts)for(const leg of part.legs){
  const key=bjOCREventKey(leg),name=bjOCRNameKey(leg.name),generic=bjOCRGeneric(leg.name);
  if(seen.has(key)&&!generic){out.duplicates++;continue;}
  if(seen.has(key)&&generic)genericRepeat=true;
  const previous=byName.get(name);
  if(previous!==undefined&&previous!==leg.odds)differentOdds=true;
  seen.add(key);byName.set(name,leg.odds);out.legs.push(leg);
 }
 if(sb){
  for(const note of new Set(parts.filter(p=>p.superbet).flatMap(p=>p.notes)))out.notes.push(note);
  const product=bjProduct(out.legs);
  if(out.odds!==null&&product!==null&&Number.isFinite(product)&&Math.abs(product-out.odds)>Math.max(.02,.005*out.odds))out.notes.push('Iloczyn kursów zdarzeń różni się od kursu kuponu. Sprawdź, czy przesłano wszystkie karty i czy kursy są poprawne.');
 }
 if(out.conflicts.length)out.notes.push('Sprzeczne dane na zdjęciach: '+out.conflicts.join(', ')+'. Sprawdź te pola; nie zastąpiono ich niepewną wartością.');
 if(genericRepeat)out.notes.push('Powtórzone ogólne typy bez nazwy meczu pozostawiono do ręcznej weryfikacji.');
 if(differentOdds)out.notes.push('Niektóre podobne zdarzenia mają różne kursy — sprawdź, czy są osobnymi typami.');
 out.notes.push('Rozpoznanie automatyczne może pomylić kurs z inną liczbą. Zweryfikuj zdarzenia i kwoty przed zapisaniem.');
 return out;
}
function bjOCRTextPages(raw){return String(raw??'').split(/^--- Zdjęcie \d+ ---\s*$/m).map(s=>s.trim()).filter(Boolean);}
function bjOCRMatchDate(label,placed,today){
 if(!label)return '';
 const k=bjOCRNameKey(label);
 let m=k.match(/^(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/);
 if(m){const d=m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');return bjValidDate(d)?d:'';}
 // Relative dates in screenshots are safe defaults only for a receipt
 // explicitly dated today; older screenshots need manual date confirmation.
 if(bjValidDate(placed)&&placed===today){
  m=k.match(/^(dzis(?:iaj)?|jutro|pojutrze)\b/);
  if(m)return archiveDateShift(today,m[1]==='jutro'?1:m[1]==='pojutrze'?2:0);
 }
 m=k.match(/^(\d{1,2})\s+(sty|lut|mar|kwi|maj|cze|lip|sie|wrz|paz|lis|gru)[a-z]*\b/)||k.match(/^(\d{1,2})[./-](\d{1,2})(?=[,\s])/);
 if(m&&bjValidDate(placed)){const mm=bjSBMonths[m[2]]||Number(m[2]);if(!Number.isInteger(mm)||mm<1||mm>12)return '';
  let y=Number(placed.slice(0,4));let d=y+'-'+String(mm).padStart(2,'0')+'-'+m[1].padStart(2,'0');
  if(bjValidDate(d)&&d<placed&&placed.slice(5,7)==='12'&&mm===1)d=(y+1)+d.slice(4);
  return bjValidDate(d)&&d>=placed?d:'';
 }
 return '';
}
const bjSection=$('journal');
bjSection.innerHTML='<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><div><h2 style="margin-bottom:4px">Bet Journal</h2><small>Twój prywatny rejestr kuponów</small></div><button id="bjNew" class="primary" type="button">+ Dodaj kupon</button></div><p class="muted">Dane zapisane na tym urządzeniu. Ręczne rozliczenia według faktycznej wypłaty; automatyczne są oznaczone jako wynik sportowy / kwota z kuponu. Zrób kopię JSON przed czyszczeniem danych przeglądarki.</p><div id="bjCapitalOverview"></div><div id="bjTotals"></div></div><div class="card"><h2>Kapitał i operacje</h2><p class="muted">Saldo początkowe to kwota przed pierwszym zapisanym kuponem. Wpłaty zapisuj tylko te późniejsze, żeby nie policzyć tej samej kwoty dwa razy.</p><div class="bj-capital-opening"><div><label for="bjOpening">Saldo początkowe (zł)</label><input id="bjOpening" inputmode="decimal" placeholder="np. 100,00"></div><button id="bjSaveOpening" class="primary" type="button">Zapisz saldo</button></div><div class="bj-transfer-form"><h3 id="bjTransferTitle">Dodaj operację</h3><div class="grid"><div><label for="bjTransferKind">Rodzaj</label><select id="bjTransferKind"><option value="deposit">Wpłata na konto</option><option value="withdrawal">Wypłata z konta</option></select></div><div><label for="bjTransferDate">Data</label><input id="bjTransferDate" type="date"></div><div><label for="bjTransferAmount">Kwota (zł)</label><input id="bjTransferAmount" inputmode="decimal" placeholder="np. 50,00"></div></div><div class="actions"><button id="bjSaveTransfer" class="primary" type="button">Dodaj operację</button><button id="bjCancelTransfer" type="button" hidden>Anuluj edycję</button></div></div><p id="bjCapitalStatus" class="muted" role="status"></p><h3>Historia wpłat i wypłat</h3><div id="bjTransferList"></div></div><div class="card"><h2 style="color:#67d0cb">Kalendarz zysków i strat</h2><small>Dotknij dnia, aby zobaczyć rozliczenia.</small><div class="bj-month"><button id="bjPrev" aria-label="Poprzedni miesiąc">‹</button><strong id="bjMonth"></strong><button id="bjNext" aria-label="Następny miesiąc">›</button></div><div id="bjMonthStats"></div><div id="bjTrend"></div><div id="bjCalendar"></div><div id="bjDay"></div></div><div class="card" id="bjFormCard" hidden><h2 id="bjFormTitle">Nowy kupon</h2><label for="bjImage">Zdjęcia jednego kuponu (możesz dodać kilka)</label><input id="bjImage" type="file" accept="image/png,image/jpeg,image/webp,image/bmp" multiple><div id="bjOCRQueue"></div><div class="actions"><button id="bjRead" type="button" class="primary" disabled>Odczytaj wszystkie zdjęcia</button><button id="bjClearImages" type="button" hidden>Wyczyść zdjęcia</button></div><p class="muted" id="bjOCRStatus" role="status" aria-live="polite">Wybierz wszystkie zrzuty razem lub dodawaj je po kolei. Odczyt uzupełnia jeden kupon. Zdjęcia są przetwarzane w przeglądarce.</p><details><summary>Tekst odczytany / wklejony</summary><textarea id="bjOCRText" placeholder="Tutaj pojawi się odczyt OCR. Możesz również wkleić tekst kuponu."></textarea><button id="bjParse" type="button">Wypełnij pola z tekstu</button></details><div class="grid"><div><label>Data zawarcia</label><input id="bjDate" type="date"></div><div><label>Bukmacher</label><input id="bjBook" maxlength="100"></div><div><label>Numer kuponu (opcjonalnie)</label><input id="bjRef" maxlength="100"></div><div><label>Sport</label><select id="bjSport"><option>Piłka nożna</option><option>NBA / koszykówka</option><option>Inny / mieszany</option></select></div><div><label>Rodzaj kuponu</label><select id="bjKind"><option value="multi">AKO</option><option value="single">Singiel</option></select></div><div><label>Stawka faktycznie zapłacona (zł)</label><input id="bjStake" inputmode="decimal" placeholder="np. 20,00"></div></div><h3 style="margin-top:16px">Zdarzenia i kursy</h3><p class="muted" style="font-size:12px">Do automatycznego rozliczenia podaj obie drużyny, rynek, typ i datę meczu. Format: Drużyna A – Drużyna B · Gole w meczu · powyżej 2.5.</p><label class="bj-auto-check"><input id="bjAutoTicket" type="checkbox" checked> Automatycznie rozlicz ten kupon</label><div id="bjLegs"></div><div class="actions"><button id="bjFillDates" type="button">Ustaw brakujące daty na dzień kuponu</button></div><button id="bjAddLeg" type="button">+ Dodaj zdarzenie</button><div class="grid"><div><label>Kurs łączny z kuponu</label><input id="bjOdds" inputmode="decimal" placeholder="Automatyczny z kursów"></div><div><label>Potencjalna wypłata z kuponu (opcjonalnie)</label><input id="bjPotential" inputmode="decimal"></div></div><div id="bjCalc"></div><div class="grid"><div><label>Status</label><select id="bjStatus"></select></div><div><label>Data rozliczenia</label><input id="bjSettled" type="date"></div><div><label>Faktyczna wypłata (zł)</label><input id="bjPayout" inputmode="decimal" placeholder="Kwota otrzymana"></div></div><label>Notatka</label><textarea id="bjNote" style="min-height:60px"></textarea><div class="actions"><button id="bjSave" class="primary" type="button">Zapisz kupon</button><button id="bjCancel" type="button">Anuluj</button></div><p id="bjFormError" class="error" role="status"></p></div><div class="card"><h2>Historia kuponów</h2><div class="grid bj-history-filter"><div><label for="bjFilter">Status</label><select id="bjFilter"><option value="all">Wszystkie</option></select></div><div><label for="bjPeriod">Okres</label><select id="bjPeriod"><option value="all">Cała historia</option><option value="month">Miesiąc z kalendarza</option><option value="30d">Ostatnie 30 dni</option></select></div><div><label for="bjSearch">Szukaj</label><input id="bjSearch" type="search" placeholder="Bukmacher, mecz, numer"></div></div><div id="bjHistorySummary"></div><div id="bjList"></div></div><div class="card"><h3>Kopia danych</h3><div class="actions"><button id="bjExport">Eksport JSON</button><button id="bjCsv">Eksport kuponów CSV</button></div><label>Import kopii JSON (kupony i kapitał; scala bez nadpisywania)</label><input id="bjImport" type="file" accept=".json,application/json"><p id="bjBackupStatus" class="muted"></p></div>';
const bjStyle=document.createElement('style');bjStyle.textContent='.bj-month{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:18px 0}.bj-month strong{font-size:20px;text-align:center}.bj-month button{padding:8px 15px;font-size:22px}.bj-calendar-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}.bj-day{min-width:0;padding:7px 1px;min-height:55px;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:3px;font-size:13px;border-radius:10px;font-variant-numeric:tabular-nums}.bj-day small{font-size:clamp(9px,2.1vw,12px);color:inherit;max-width:100%;overflow:hidden;text-overflow:ellipsis}.bj-day.bj-positive{background:#236e5a;color:#c5ffe8}.bj-day.bj-negative{background:#79343e;color:#ffe0e4}.bj-day.bj-neutral{background:#29384b}.bj-day[aria-pressed=true]{outline:2px solid #67d0cb}.bj-day.bj-out{opacity:.35}.bj-leg{display:grid;grid-template-columns:minmax(0,1fr) 85px 40px;gap:6px;margin:7px 0}.bj-leg textarea{min-height:84px;resize:vertical;line-height:1.35;overflow-wrap:anywhere}.bj-leg{align-items:center}.bj-leg button{padding:8px 0}.bj-ticket{border:1px solid var(--line);border-radius:11px;padding:12px;margin:10px 0}.bj-ticket h4{margin:0 0 8px;overflow-wrap:anywhere}.bj-ticket details{margin:10px 0}.bj-capital-opening{display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap;margin:12px 0 20px}.bj-capital-opening>div{flex:1;min-width:170px}.bj-capital-opening>button{flex:0 0 auto}.bj-transfer-form{border-top:1px solid var(--line);padding-top:12px}.bj-transfer-row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;border-top:1px solid var(--line);padding:11px 0}.bj-transfer-row .actions{margin:0;gap:7px}.bj-transfer-row button{font-size:12px;padding:7px 10px}.bj-transfer-name{font-weight:650}.bj-capital-note{margin-top:5px;margin-bottom:14px}.bj-ocr-file{display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid var(--line);padding:8px 0}.bj-ocr-file>div{min-width:0;overflow-wrap:anywhere;flex:1}.bj-ocr-file button{flex:none;padding:6px 10px;font-size:12px}.bj-ocr-count{margin:8px 0 3px}#journal [hidden]{display:none!important}';document.head.append(bjStyle);
let bjBets=[],bjCapital=bjCapitalEmpty(),bjTransferEdit=null,bjStorageOk=true,bjEdit=null,bjMonthDate=archiveToday().slice(0,7),bjSelectedDay=null,bjOCRBusy=false,bjOCRLoad=null,bjOCRQueue=[],bjOCRSequence=0;
try{const raw=localStorage.getItem(bjKey);if(raw){const d=bjReadBackup(JSON.parse(raw),true);bjBets=d.bets;bjCapital=d.capital;}}catch(e){bjStorageOk=false;$('bjBackupStatus').textContent='Nie można odczytać lokalnych danych. Zapis wyłączony, aby nie nadpisać kopii.';}
function bjPersist(next,capital=bjCapital){if(!bjStorageOk)throw Error('Zapis lokalny niedostępny. Wyeksportuj dane i sprawdź ustawienia przeglądarki.');const valid=bjValidateCapital(capital);try{localStorage.setItem(bjKey,JSON.stringify({version:2,bets:next,capital:valid}));bjBets=next;bjCapital=valid;}catch(e){throw Error('Nie udało się zapisać. Pamięć przeglądarki może być pełna lub zablokowana.');}}
for(const [k,v] of Object.entries(bjStatusNames)){ $('bjStatus').add(new Option(v,k));$('bjFilter').add(new Option(v,k));}
function bjStats(rows){const settled=rows.filter(b=>bjProfit(b)!==null),pending=rows.filter(b=>b.status==='pending'),stake=settled.reduce((s,b)=>s+b.stake,0),profit=bjRound(settled.reduce((s,b)=>s+bjProfit(b),0));return {settled:settled.length,profit,stake:bjRound(stake),roi:stake?profit/stake:null,pending:pending.length,open:bjRound(pending.reduce((s,b)=>s+b.stake,0)),won:settled.filter(b=>b.status==='won').length,lost:settled.filter(b=>b.status==='lost').length};}
const bjColored=v=>'<span class="'+(v>0?'positive':v<0?'negative':'')+'">'+bjMoney(v)+'</span>';
function bjTicket(b){const p=bjProfit(b),autoSummary=typeof bjAutoTicketBadge==='function'?bjAutoTicketBadge(b):'';return '<div class="bj-ticket"><h4>'+esc(b.book||'Kupon')+' · '+esc(bjStatusNames[b.status])+'</h4><small>'+esc(b.date)+' · '+esc(b.kind==='multi'?'AKO':'Singiel')+' · '+esc(b.sport)+(b.ref?' · '+esc(b.ref):'')+'</small>'+pair('Stawka',bjMoney(b.stake))+pair('Kurs łączny',String(b.odds.toFixed(3).replace(/0+$/,'').replace(/\.$/,'')).replace('.',','))+pair('Wypłata',bjMoney(b.payout))+pair('Zysk / strata',p===null?'Oczekuje':bjColored(p))+autoSummary+(b.legs.length?'<details><summary>Zdarzenia ('+b.legs.length+')</summary>'+b.legs.map(l=>typeof bjAutoLegHTML==='function'&&(b.status==='pending'||b.autoSource)?bjAutoLegHTML(l):pair(esc(l.name||'Zdarzenie'),l.odds===null?'—':String(l.odds))).join('')+'</details>':'')+(b.note?'<p class="muted">'+esc(b.note)+'</p>':'')+'<div class="actions">'+(b.status==='pending'?'<button type="button" class="bj-loss-btn" data-bj-quick-loss="'+esc(b.id)+'">Przegrany · 0 zł</button>':'')+'<button data-bj-edit="'+esc(b.id)+'">Edytuj / rozlicz</button><button data-bj-delete="'+esc(b.id)+'">Usuń</button></div></div>';}
function bjRenderCapital(){
 const a=bjCapitalStats(bjCapital,bjBets);
 $('bjCapitalOverview').innerHTML='<div class="grid">'+metric('Saldo dostępne (z dziennika)',a.available===null?'—':bjColored(a.available))+metric('Saldo początkowe',bjMoney(a.opening))+metric('Wpłaty po starcie',bjMoney(a.deposits))+metric('Wypłaty z konta',bjMoney(a.withdrawals))+'</div><p class="muted bj-capital-note">'+(a.opening===null?'Ustaw saldo początkowe (może być 0 zł), aby zobaczyć saldo dostępne.':'Saldo = początkowe + wpłaty − wypłaty + wynik kuponów − stawki oczekujące ('+bjMoney(a.open)+'). Nie jest to saldo pobrane od bukmachera.')+'</p>';
 const rows=[...bjCapital.transfers].sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
 $('bjTransferList').innerHTML=rows.length?rows.map(t=>'<div class="bj-transfer-row"><div><div class="bj-transfer-name">'+(t.kind==='deposit'?'Wpłata':'Wypłata')+' · '+bjMoney(t.amount)+'</div><small>'+esc(t.date)+'</small></div><div class="actions"><button type="button" data-bj-transfer-edit="'+esc(t.id)+'">Edytuj</button><button type="button" data-bj-transfer-delete="'+esc(t.id)+'">Usuń</button></div></div>').join(''):'<p class="muted">Nie zapisano jeszcze wpłat ani wypłat.</p>';
}
function bjResetTransfer(){
 bjTransferEdit=null;$('bjTransferKind').value='deposit';$('bjTransferDate').value=archiveToday();$('bjTransferAmount').value='';$('bjTransferTitle').textContent='Dodaj operację';$('bjSaveTransfer').textContent='Dodaj operację';$('bjCancelTransfer').hidden=true;
}
function bjEditTransfer(t){
 bjTransferEdit=t.id;$('bjTransferKind').value=t.kind;$('bjTransferDate').value=t.date;$('bjTransferAmount').value=t.amount;$('bjTransferTitle').textContent='Edytuj operację';$('bjSaveTransfer').textContent='Zapisz zmiany';$('bjCancelTransfer').hidden=false;$('bjTransferTitle').scrollIntoView({block:'center'});
}
$('bjOpening').value=bjCapital.opening??'';
bjResetTransfer();
$('bjSaveOpening').onclick=()=>{try{
 const amount=bjAmount(bjNumber($('bjOpening').value),true);
 bjPersist(bjBets,{...bjCapital,opening:amount});$('bjOpening').value=String(amount);bjRenderCapital();$('bjCapitalStatus').textContent='Zapisano saldo początkowe.';
 }catch(e){$('bjCapitalStatus').textContent=e.message;}};
$('bjSaveTransfer').onclick=()=>{try{
 const t=bjValidateTransfer({id:bjTransferEdit||crypto.randomUUID(),date:$('bjTransferDate').value,kind:$('bjTransferKind').value,amount:bjNumber($('bjTransferAmount').value)});
 if(t.date>archiveToday())throw Error('Wpisz datę wykonanej operacji, nie przyszłą.');
 const editing=Boolean(bjTransferEdit);
 bjPersist(bjBets,{...bjCapital,transfers:[...bjCapital.transfers.filter(x=>x.id!==t.id),t]});
 bjResetTransfer();bjRenderCapital();$('bjCapitalStatus').textContent=editing?'Zapisano zmiany operacji.':'Zapisano operację.';
 }catch(e){$('bjCapitalStatus').textContent=e.message;}};
$('bjCancelTransfer').onclick=bjResetTransfer;
function bjRenderTrend(month){
 const first=new Date(bjMonthDate+'-01T12:00:00Z'),last=new Date(first);
 last.setUTCMonth(last.getUTCMonth()+1);last.setUTCDate(0);const days=last.getUTCDate();
 const values=Array.from({length:days},(_,i)=>{const date=bjMonthDate+'-'+String(i+1).padStart(2,'0');return {date,profit:bjStats(month.filter(b=>b.settled===date)).profit};});
 const max=Math.max(0,...values.map(x=>Math.abs(x.profit)));
 if(!month.some(b=>bjProfit(b)!==null)){$('bjTrend').innerHTML='';return;}
 const bars=values.map(x=>{const h=max?Math.abs(x.profit)/max*49:0,negative=x.profit<0;
 return '<div class="bj-trend-day" title="'+esc(x.date+' · '+bjMoney(x.profit))+'">'+(h?'<span class="bj-trend-bar '+(negative?'loss':'')+'" style="height:'+h.toFixed(2)+'%;'+(negative?'top:50%':'bottom:50%')+'"></span>':'')+'</div>';}).join('');
 $('bjTrend').innerHTML='<div class="bj-trend-panel"><div class="bj-trend-title"><h3>Dzienny wynik</h3><small>'+esc(bjMoney(bjStats(month).profit))+'</small></div><div class="bj-trend-chart" role="img" aria-label="'+esc('Dzienny zysk i strata. '+values.map(x=>x.date+': '+bjMoney(x.profit)).join(', '))+'">'+bars+'</div><div class="bj-trend-axis"><span>1</span><span>15</span><span>'+days+'</span></div></div>';
}
function bjRender(){
 bjRenderCapital();
 const a=bjStats(bjBets),month=bjBets.filter(b=>b.settled?.slice(0,7)===bjMonthDate),s=bjStats(month);
 $('bjTotals').innerHTML='<div class="grid">'+metric('Zysk / strata łącznie',bjColored(a.profit))+metric('Rozliczone stawki',bjMoney(a.stake))+metric('ROI historyczne',a.roi===null?'—':pct(a.roi))+metric('Nierozliczone stawki',bjMoney(a.open))+'</div>'+pair('Kupony rozliczone / oczekujące',a.settled+' / '+a.pending);
 $('bjMonth').textContent=new Intl.DateTimeFormat('pl-PL',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(bjMonthDate+'-01T12:00:00Z'));
 $('bjMonthStats').innerHTML='<div class="grid">'+metric('Wynik miesiąca',bjColored(s.profit))+metric('Wygrane / przegrane',s.won+' / '+s.lost)+'</div>';
 bjRenderTrend(month);
 const start=new Date(bjMonthDate+'-01T12:00:00Z');start.setUTCDate(1-(start.getUTCDay()+6)%7);
 let html='<div class="bj-calendar-grid">'+['P','W','Ś','C','P','S','N'].map(x=>'<small style="text-align:center">'+x+'</small>').join('');
 for(let i=0;i<42;i++){const d=new Date(start);d.setUTCDate(start.getUTCDate()+i);const iso=d.toISOString().slice(0,10),r=bjStats(bjBets.filter(b=>b.settled===iso)),open=bjBets.filter(b=>b.date===iso&&b.status==='pending').length;
 const cl=r.settled?(r.profit>0?'bj-positive':r.profit<0?'bj-negative':'bj-neutral'):'';
 html+='<button type="button" class="bj-day '+cl+(iso.slice(0,7)!==bjMonthDate?' bj-out':'')+'" data-bj-day="'+iso+'" aria-pressed="'+(bjSelectedDay===iso)+'" title="'+iso+' · '+bjMoney(r.profit)+'"><strong>'+d.getUTCDate()+'</strong>'+(r.settled?'<small>'+esc((r.profit>0?'+':'')+r.profit.toLocaleString('pl-PL',{maximumFractionDigits:2}))+' zł</small>':open?'<small>'+open+' ocz.</small>':'')+'</button>';}
 $('bjCalendar').innerHTML=html+'</div><p class="muted">Zielony: dodatni wynik dnia · czerwony: strata · szary: zero · ocz.: nierozliczone. Dzień wyniku = data rozliczenia.</p>';
 bjRenderDay();bjRenderList();if(typeof window!=='undefined'&&typeof window.bjRefreshRepairPanel==='function')window.bjRefreshRepairPanel();
}
function bjRenderDay(){const d=bjSelectedDay;if(!d){$('bjDay').textContent='Wybierz dzień.';return;}const r=bjBets.filter(b=>b.settled===d||(b.status==='pending'&&b.date===d));$('bjDay').innerHTML='<h3>'+esc(d)+'</h3>'+(r.length?r.map(bjTicket).join(''):'<p class="muted">Brak zapisów tego dnia.</p>');}
function bjRenderList(){
 const f=$('bjFilter').value,q=String($('bjSearch').value||'').trim().toLowerCase(),period=$('bjPeriod').value||'all';
 const cutoff=new Date(archiveToday()+'T12:00:00Z');cutoff.setUTCDate(cutoff.getUTCDate()-29);const since=cutoff.toISOString().slice(0,10);
 const rows=bjBets.filter(b=>{
  const day=b.settled||b.date;
  return (f==='all'||f===b.status)&&(period==='all'||period==='month'&&day.slice(0,7)===bjMonthDate||period==='30d'&&day>=since&&day<=archiveToday())&&[b.book,b.ref,b.sport,b.note,...b.legs.map(l=>l.name)].join(' ').toLowerCase().includes(q);
 }).sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
 const stats=bjStats(rows);
 $('bjHistorySummary').innerHTML='<div class="bj-history-summary"><span>Kupony w widoku: <strong>'+rows.length+'</strong></span><span>Wynik rozliczonych: '+bjColored(stats.profit)+'</span><span>Stawki oczekujące: '+esc(bjMoney(stats.open))+'</span></div>';
 $('bjList').innerHTML=rows.length?rows.map(bjTicket).join(''):'<p class="muted">Nie ma jeszcze kuponów w tym widoku.</p>';
}
function bjAddLeg(name='',odds=null,matchDate=undefined){const d=document.createElement('div');d.className='bj-leg';d.innerHTML='<textarea aria-label="Zdarzenie / typ" placeholder="Mecz i typ" rows="3" maxlength="500"></textarea><input aria-label="Kurs zdarzenia" inputmode="decimal" placeholder="Kurs"><button type="button" aria-label="Usuń zdarzenie">×</button><label class="bj-leg-date">Data meczu<input type="date" aria-label="Data meczu"></label>';d.children[0].value=name;d.children[1].value=odds??'';d.querySelector('input[type=date]').value=matchDate===undefined?($('bjDate').value||archiveToday()):(matchDate||'');d.children[1].oninput=bjCalc;d.children[2].onclick=()=>{d.remove();bjCalc();};$('bjLegs').append(d);}
function bjLegValues(){return [...$('bjLegs').children].map(d=>({name:d.children[0].value.trim(),odds:bjNumber(d.children[1].value),raw:d.children[1].value.trim(),matchDate:d.querySelector('input[type=date]').value||null})).filter(x=>x.name||x.raw);}
function bjCalc(){const legs=bjLegValues(),p=bjProduct(legs),o=bjNumber($('bjOdds').value)??p,s=bjNumber($('bjStake').value);$('bjCalc').innerHTML=pair('Liczba zdarzeń',String(legs.length))+pair('Iloczyn kursów zdarzeń',p!==null&&Number.isFinite(p)?p.toLocaleString('pl-PL',{maximumFractionDigits:4}):'—')+pair('Teoretyczna wypłata brutto',o!==null&&s!==null&&Number.isFinite(o*s)?bjMoney(s*o):'—')+'<small>AKO = iloczyn, nie suma kursów. Rzeczywista wypłata może być inna (podatek, bonus, zwroty, cash out). '+(p!==null&&o!==null&&Math.abs(o-p)>Math.max(.02,.005*p)?'Uwaga: kurs wpisany różni się od iloczynu. Zachowamy kurs z kuponu.':'')+'</small>';}
function bjStatusChange(){const k=$('bjStatus').value,p=k==='pending';$('bjPayout').disabled=p;$('bjSettled').disabled=p;if(!p&&!$('bjSettled').value)$('bjSettled').value=archiveToday();if(k==='lost')$('bjPayout').value='0';}
function bjOpen(b=null){bjEdit=b?.id||null;$('bjFormTitle').textContent=b?'Edytuj / rozlicz kupon':'Nowy kupon';$('bjFormCard').hidden=false;$('bjDate').value=b?.date||archiveToday();$('bjBook').value=b?.book||'';$('bjRef').value=b?.ref||'';$('bjSport').value=b?.sport||'Piłka nożna';$('bjKind').value=b?.kind||'multi';$('bjStake').value=b?.stake??'';$('bjOdds').value=b?.odds??'';$('bjPotential').value=b?.potential??'';$('bjStatus').value=b?.status||'pending';$('bjSettled').value=b?.settled||'';$('bjPayout').value=b?.payout??'';$('bjNote').value=b?.note||'';$('bjAutoTicket').checked=b?.auto!==false;bjResetImages();$('bjOCRText').value='';$('bjFormError').textContent='';$('bjLegs').replaceChildren();for(const l of b?.legs||[])bjAddLeg(l.name,l.odds,l.matchDate||null);if(!$('bjLegs').children.length)bjAddLeg();bjStatusChange();bjCalc();$('bjFormCard').scrollIntoView({block:'start'});}
$('bjNew').onclick=()=>{if(!bjOCRBusy)bjOpen();};$('bjCancel').onclick=()=>{if(!bjOCRBusy){$('bjFormCard').hidden=true;if(typeof bjAutoSchedule==='function')bjAutoSchedule(500);}};$('bjAddLeg').onclick=()=>bjAddLeg();$('bjFillDates').onclick=()=>{const d=$('bjDate').value;if(bjValidDate(d)&&confirm('Czy wszystkie zdarzenia bez daty odbywają się w dniu zawarcia kuponu?'))for(const x of $('bjLegs').querySelectorAll('input[type=date]'))if(!x.value)x.value=d;};for(const id of ['bjStake','bjOdds','bjPotential'])$(id).oninput=bjCalc;$('bjStatus').onchange=bjStatusChange;$('bjFilter').onchange=bjRenderList;$('bjPeriod').onchange=bjRenderList;$('bjSearch').oninput=bjRenderList;
$('bjSave').onclick=()=>{if(bjOCRBusy)return;try{
 const legs=bjLegValues();if(legs.some(l=>l.raw&&l.odds===null||l.odds!==null&&(l.odds<1||l.odds>10000)))throw Error('Sprawdź kursy zdarzeń.');
 const typed=$('bjOdds').value.trim(),o=typed?bjNumber(typed):bjProduct(legs),stake=bjNumber($('bjStake').value),status=$('bjStatus').value,actual=bjNumber($('bjPayout').value);
 const b=bjValidate({id:bjEdit||crypto.randomUUID(),date:$('bjDate').value,settled:$('bjSettled').value,book:$('bjBook').value,ref:$('bjRef').value,sport:$('bjSport').value,kind:$('bjKind').value,stake,odds:o,potential:bjNumber($('bjPotential').value),status,payout:actual,legs,note:$('bjNote').value,auto:$('bjAutoTicket').checked});
 if(b.kind==='single'&&b.legs.length>1)throw Error('Singiel powinien zawierać jedno zdarzenie. Zmień rodzaj kuponu.');
 const dup=bjBets.some(x=>x.id!==b.id&&b.ref&&x.ref===b.ref&&x.book.toLowerCase()===b.book.toLowerCase());if(dup&&!confirm('Kupon o tym numerze już istnieje. Zapisać mimo to?'))return;
 bjPersist([...bjBets.filter(x=>x.id!==b.id),b]);$('bjFormCard').hidden=true;bjSelectedDay=b.settled||b.date;bjMonthDate=bjSelectedDay.slice(0,7);bjRender();if(typeof bjAutoSchedule==='function')bjAutoSchedule(500);
 }catch(e){$('bjFormError').textContent=e.message;}};
bjSection.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.dataset.bjOcrRemove&&!bjOCRBusy){bjOCRQueue=bjOCRQueue.filter(x=>String(x.id)!==b.dataset.bjOcrRemove);bjRenderOCRQueue();$('bjOCRStatus').textContent='Lista zdjęć zmieniona. Uruchom odczyt, aby uzupełnić kupon na nowo.';return;}
 if(b.dataset.bjTransferEdit){const t=bjCapital.transfers.find(x=>x.id===b.dataset.bjTransferEdit);if(t)bjEditTransfer(t);return;}
 if(b.dataset.bjTransferDelete){if(confirm('Usunąć tę operację z rejestru kapitału?'))try{bjPersist(bjBets,{...bjCapital,transfers:bjCapital.transfers.filter(t=>t.id!==b.dataset.bjTransferDelete)});if(bjTransferEdit===b.dataset.bjTransferDelete)bjResetTransfer();bjRenderCapital();$('bjCapitalStatus').textContent='Usunięto operację.';}catch(e){$('bjCapitalStatus').textContent=e.message;}return;}
 if(b.dataset.bjDay){bjSelectedDay=b.dataset.bjDay;bjRender();}if(b.dataset.bjEdit&&!bjOCRBusy){const row=bjBets.find(x=>x.id===b.dataset.bjEdit);if(row)bjOpen(row);}if(b.dataset.bjDelete&&confirm('Usunąć ten zapis z dziennika?')){try{bjPersist(bjBets.filter(x=>x.id!==b.dataset.bjDelete));bjRender();}catch(e){$('bjBackupStatus').textContent=e.message;}}});
function bjMove(n){const d=new Date(bjMonthDate+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);bjMonthDate=d.toISOString().slice(0,7);bjSelectedDay=null;bjRender();}$('bjPrev').onclick=()=>bjMove(-1);$('bjNext').onclick=()=>bjMove(1);
function bjFillText(prefix=''){
 const r=bjParseMany(bjOCRTextPages($('bjOCRText').value));
 if(r.stake!==null)$('bjStake').value=r.stake;
 if(r.odds!==null)$('bjOdds').value=r.odds;
 if(r.potential!==null)$('bjPotential').value=r.potential;
 if(r.book)$('bjBook').value=r.book;
 if(r.ref)$('bjRef').value=r.ref;
 if(r.date)$('bjDate').value=r.date;
 if(r.status!=='pending'||(r.statusKnown&&!bjEdit)){$('bjStatus').value=r.status;bjStatusChange();if(r.status==='pending'){$('bjSettled').value='';$('bjPayout').value='';}}
 if(r.payout!==null)$('bjPayout').value=r.payout;
 if(r.legs.length){
  $('bjLegs').replaceChildren();for(const l of r.legs)bjAddLeg(l.name,l.odds,bjOCRMatchDate(l.kickoffLabel,r.date,archiveToday()));$('bjKind').value=r.legs.length===1?'single':'multi';
 }
 bjCalc();$('bjOCRStatus').textContent=prefix+'Odczytano '+r.legs.length+' możliwych zdarzeń.'+(r.duplicates?' Pominięto '+r.duplicates+' powtórzonych zdarzeń.':'')+' '+(r.stake!==null?'Stawka odczytana. ':'Sprawdź stawkę. ')+(r.odds!==null?'Kurs łączny odczytany. ':'Sprawdź kurs łączny. ')+r.notes.join(' ');
 return r;
}
$('bjParse').onclick=()=>{if(!bjOCRBusy)bjFillText();};
function bjFileSignature(f){return [f.name,f.size,f.lastModified,f.type].join('|');}
function bjValidImage(f){return !!f&&f.size>0&&f.size<=15*1024*1024&&(['image/png','image/jpeg','image/webp','image/bmp'].includes(f.type)||(!f.type&&/\.(?:png|jpe?g|webp|bmp)$/i.test(f.name)));}
function bjRenderOCRQueue(){
 $('bjOCRQueue').innerHTML=bjOCRQueue.length?'<div class="muted bj-ocr-count">Zdjęcia: '+bjOCRQueue.length+' / 12</div>'+bjOCRQueue.map((x,i)=>'<div class="bj-ocr-file"><div><strong>'+ (i+1)+'. '+esc(x.file.name)+'</strong><br><small>'+ (x.text!==null?'Odczytane':x.error?'Nie odczytano — spróbuj ponownie':'Do odczytu')+'</small></div><button type="button" data-bj-ocr-remove="'+x.id+'" '+(bjOCRBusy?'disabled':'')+'>Usuń</button></div>').join(''):'';
 $('bjRead').disabled=bjOCRBusy||!bjOCRQueue.length;$('bjClearImages').hidden=!bjOCRQueue.length;$('bjClearImages').disabled=bjOCRBusy;$('bjImage').disabled=bjOCRBusy;
}
function bjResetImages(){
 bjOCRQueue=[];$('bjImage').value='';bjRenderOCRQueue();$('bjOCRStatus').textContent='Wybierz wszystkie zrzuty razem lub dodawaj je po kolei. Odczyt uzupełnia jeden kupon. Zdjęcia są przetwarzane w przeglądarce.';
}
$('bjImage').onchange=()=>{
 if(bjOCRBusy)return;
 const files=[...($('bjImage').files||[])];let rejected=0,duplicates=0,added=0;
 for(const file of files){
  if(!bjValidImage(file)){rejected++;continue;}
  if(bjOCRQueue.some(x=>bjFileSignature(x.file)===bjFileSignature(file))){duplicates++;continue;}
  if(bjOCRQueue.length>=12){rejected++;continue;}
  bjOCRQueue.push({id:++bjOCRSequence,file,text:null,error:''});added++;
 }
 $('bjImage').value='';bjRenderOCRQueue();
 $('bjOCRStatus').textContent='Dodano '+added+' zdjęć. W kolejce: '+bjOCRQueue.length+'.'+(duplicates?' Pominięto ponownie wybrane pliki: '+duplicates+'.':'')+(rejected?' Pominięto '+rejected+' plików (maks. 12 zdjęć PNG/JPG/WebP/BMP, 15 MB każde).':'')+(bjOCRQueue.length?' Kliknij „Odczytaj wszystkie zdjęcia”.':'');
};
$('bjClearImages').onclick=()=>{if(!bjOCRBusy){bjResetImages();$('bjOCRText').value='';$('bjOCRStatus').textContent='Usunięto zdjęcia z kolejki. Wypełnione pola kuponu pozostały bez zmian.';}};
function bjLoadOCR(){if(window.Tesseract)return Promise.resolve(window.Tesseract);if(!bjOCRLoad)bjOCRLoad=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';s.crossOrigin='anonymous';s.onload=()=>window.Tesseract?resolve(window.Tesseract):reject(Error('Biblioteka OCR niedostępna.'));s.onerror=()=>{s.remove();reject(Error('Nie udało się pobrać biblioteki OCR.'));};document.head.append(s);}).catch(e=>{bjOCRLoad=null;throw e;});return bjOCRLoad;}
$('bjRead').onclick=async()=>{
 if(bjOCRBusy||!bjOCRQueue.length)return;
 bjOCRBusy=true;let worker=null,current=0;const queue=[...bjOCRQueue];
 $('bjSave').disabled=true;$('bjParse').disabled=true;bjRenderOCRQueue();$('bjOCRStatus').textContent='Przygotowanie odczytu '+queue.length+' zdjęć…';
 try{
  if(queue.some(x=>x.text===null)){
   const lib=await bjLoadOCR();
   worker=await lib.createWorker(['pol','eng'],1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',logger:m=>{$('bjOCRStatus').textContent='Zdjęcie '+ (current||1)+' / '+queue.length+' · '+String(m.status||'')+(Number.isFinite(m.progress)?' '+Math.round(m.progress*100)+'%':'');}});
   for(let i=0;i<queue.length;i++){
    const x=queue[i];current=i+1;if(x.text!==null)continue;
    $('bjOCRStatus').textContent='Odczyt zdjęcia '+current+' / '+queue.length+'…';
    try{const r=await worker.recognize(x.file);const value=String(r.data?.text||'').trim();if(!value)throw Error('Brak czytelnego tekstu.');x.text=value;x.error='';}
    catch(e){x.error=String(e.message||e);x.text=null;}
    bjRenderOCRQueue();
   }
  }
  const done=queue.filter(x=>x.text!==null),failed=queue.length-done.length;
  if(!done.length)throw Error('Nie udało się odczytać żadnego zdjęcia. Spróbuj ponownie lub wklej tekst.');
  $('bjOCRText').value=queue.map((x,i)=>x.text===null?'':'--- Zdjęcie '+(i+1)+' ---\n'+x.text).filter(Boolean).join('\n\n');
  bjFillText('Odczytane zdjęcia: '+done.length+'/'+queue.length+'. '+(failed?'Nie odczytano zdjęć: '+queue.map((x,i)=>x.text===null?i+1:null).filter(Boolean).join(', ')+'. Możesz ponowić próbę. ':''));
 }catch(e){$('bjOCRStatus').textContent=String(e.message||e)+' Możesz spróbować ponownie lub uzupełnić pola ręcznie.';}
 finally{try{if(worker)await worker.terminate();}catch(e){}bjOCRBusy=false;$('bjSave').disabled=false;$('bjParse').disabled=false;bjRenderOCRQueue();}
};
function bjDownload(name,data,type){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
$('bjExport').onclick=()=>bjDownload('bet-journal-'+archiveToday()+'.json',JSON.stringify({version:2,bets:bjBets,capital:bjCapital},null,2),'application/json');
$('bjCsv').onclick=()=>{const safe=v=>{let s=String(v??'');if(/^[=+@\-\t\r]/.test(s)&&typeof v!=='number')s="'"+s;return '"'+s.replaceAll('"','""')+'"';};const rows=[['data','rozliczenie','bukmacher','numer','sport','stawka','kurs','status','wypłata','wynik'],...bjBets.map(b=>[b.date,b.settled,b.book,b.ref,b.sport,b.stake,b.odds,bjStatusNames[b.status],b.payout,bjProfit(b)])];bjDownload('bet-journal-'+archiveToday()+'.csv','\ufeff'+rows.map(r=>r.map(safe).join(';')).join('\n'),'text/csv;charset=utf-8');};
$('bjImport').onchange=async()=>{const f=$('bjImport').files?.[0];if(!f)return;try{if(f.size>5*1024*1024)throw Error('Za duża kopia.');const d=JSON.parse(await f.text());if(Array.isArray(d))throw Error('Nieprawidłowy format kopii.');const merged=bjMergeBackup(bjBets,bjCapital,bjReadBackup(d));bjPersist(merged.bets,merged.capital);$('bjOpening').value=bjCapital.opening??'';bjResetTransfer();bjRender();if(typeof bjAutoSchedule==='function')bjAutoSchedule(500);$('bjBackupStatus').textContent='Dodano '+merged.addedBets+' kuponów i '+merged.addedTransfers+' operacji. Istniejące zapisy bez zmian.'+(merged.conflict?' Zachowano lokalne saldo początkowe.':'');}catch(e){$('bjBackupStatus').textContent=e.message;}finally{$('bjImport').value='';}};
bjRender();

