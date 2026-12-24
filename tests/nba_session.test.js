/* Offline view lifecycle test with a simulated clock and API. */
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
const start=Date.parse('2026-12-23T12:00:00Z'),day='2026-12-23',kickoff=start/1000+3600;
const fixture={id:'1',date:day,time:'14:00',home:'Home',away:'Away',homeId:'h',awayId:'a',kickoff,state:'pre',finished:false};
const analysis={fixture,teams:[{id:'h',name:'Home',rosterAvailable:true,players:[{id:'p',name:'Player',inRoster:true,history:Array.from({length:20},(_,i)=>({stats:{PTS:i%5===0?15:20}}))}]}]};
const quote={stat:'PTS',threshold:10,player:'Player',teamSide:'1',price:2,market:'Points',marketId:'test',selection:'10+'};
const session=new Map();
function view(clock,fail=false,quotes=[quote]){
 const nodes=new Map(),values={nbcRange:'1',nbcN:'10',nbcMin:'60',nbcStat:'all',nbcMatch:'all',nbcVenue:'all',nbcMinutes:'0',nbcCoverage:'100'},calls={offers:0,history:0};let tick;
 const store=map=>({getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)});
 class FakeDate extends Date{constructor(...a){super(...(a.length?a:[clock.now]));}static now(){return clock.now;}}
 const $=id=>{if(id==='couponTracker'||id==='nba')return null;if(!nodes.has(id)){
  const el={value:values[id]||'',hidden:id==='nbcNavigator',options:[],dataset:{},addEventListener(){},querySelectorAll(){return []},replaceChildren(...opts){this.options=opts;this.value=opts[0]?.value||'';},add(o){this.options.push(o);},insertAdjacentHTML(pos,html){this.innerHTML+=html;},textContent:'',get innerHTML(){return this.html||'';},set innerHTML(html){this.html=html;if(id==='nbcCards')$('nbcAllLinesRows').html='';}};nodes.set(id,el);
 }return nodes.get(id);};
 const ctx=vm.createContext({$,Date:FakeDate,esc:s=>String(s),archiveToday:()=>day,archiveDateShift:(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10),Option:function(text,value){this.text=text;this.value=value;this.remove=()=>{};},document:{hidden:false,body:{dataset:{view:'nbaCoupons'}},head:{append(){}},createElement:()=>({}),addEventListener(){}},sessionStorage:store(session),localStorage:store(new Map()),setInterval:f=>{tick=f},setTimeout,clearTimeout,innerHeight:800,window:{scrollBy(){}},callApi:async path=>{
  if(path==='nba/fixtures')return {matches:[fixture]};if(path==='nba/coupon-history'){calls.history++;return analysis;}
  if(path==='nba/coupon-quotes'){calls.offers++;if(fail)throw Error('offline');return {matched:true,live:false,offerKickoff:kickoff,fetchedAt:new Date(clock.now).toISOString(),quotes,offerCount:quotes.length,markets:[]};}throw Error(path);
 }});
 for(const name of ['coupon_tools.js','nba_coupons.js'])vm.runInContext(fs.readFileSync(name,'utf8'),ctx);
 return {$,calls,tick:()=>tick(),flush:()=>new Promise(r=>setImmediate(r))};
}
test('NBA scan survives quote expiration, failed auto refresh, reload and successful refresh',async()=>{
 const clock={now:start},initial=view(clock);await initial.$('nbcStart').onclick();assert.match(initial.$('nbcCards').innerHTML,/Wszystkie typy od 60% \(1\)/);assert.equal(initial.calls.history,1);
 clock.now+=181000;
 // A new document restores the same scan, with prices visibly expired.
 const offline=view(clock,true);assert.match(offline.$('nbcCards').innerHTML,/Wszystkie typy od 60% \(1\)/);assert.match(offline.$('nbcAllLinesRows').innerHTML,/kurs nieaktualny/);assert.doesNotMatch(offline.$('nbcCards').innerHTML,/class="nbc-odds"/);
 offline.tick();await offline.flush();assert.equal(offline.calls.offers,1);assert.equal(offline.calls.history,0);assert.match(offline.$('nbcAllLinesRows').innerHTML,/kurs nieaktualny/);assert.match(offline.$('nbcCards').innerHTML,/Wszystkie typy od 60% \(1\)/);
 offline.tick();await offline.flush();assert.equal(offline.calls.offers,1,'provider errors have a retry delay');
 const recovered=view(clock);await recovered.$('nbcRefresh').onclick();assert.equal(recovered.calls.history,0);assert.match(recovered.$('nbcCards').innerHTML,/class="nbc-odds"/);assert.doesNotMatch(recovered.$('nbcAllLinesRows').innerHTML,/kurs nieaktualny/);
 clock.now=kickoff*1000;recovered.tick();assert.match(recovered.$('nbcCards').innerHTML,/Wszystkie typy od 60% \(0\)/);
});

test('NBA minimum odds and hit rate are inclusive AND filters; lowering either restores the scan',async()=>{
 session.clear();
 const clock={now:start},quotes=[quote,{...quote,threshold:20,price:2.5,selection:'20+'}],v=view(clock,false,quotes);
 await v.$('nbcStart').onclick();
 assert.match(v.$('nbcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 v.$('nbcMinOdds').value='2,50';v.$('nbcMinOdds').oninput();
 assert.match(v.$('nbcCards').innerHTML,/Wszystkie typy od 60% \(1\)/);
 assert.match(v.$('nbcAllLinesRows').innerHTML,/2,50/);
 v.$('nbcMin').value='90';v.$('nbcMin').onchange();
 assert.match(v.$('nbcCards').innerHTML,/Wszystkie typy od 90% \(0\)/);
 assert.doesNotMatch(v.$('nbcCards').innerHTML,/class="nbc-odds"/);
 v.$('nbcMin').value='80';v.$('nbcMin').onchange();
 assert.match(v.$('nbcAllLinesRows').innerHTML,/80%/);
 v.$('nbcMinOdds').value='2.01';v.$('nbcMinOdds').onchange();
 const restored=view(clock,false,quotes);
 assert.equal(restored.$('nbcMinOdds').value,'2,01');
 assert.match(restored.$('nbcCards').innerHTML,/Wszystkie typy od 80% \(1\)/);
 restored.$('nbcMinOdds').value='1,00';restored.$('nbcMinOdds').onchange();
 assert.match(restored.$('nbcCards').innerHTML,/Wszystkie typy od 80% \(2\)/);
 assert.equal(v.calls.history,1);assert.equal(v.calls.offers,1);assert.equal(restored.calls.history,0);assert.equal(restored.calls.offers,0);
 restored.$('nbcMinOdds').value='abc';restored.$('nbcMinOdds').oninput();
 assert.match(restored.$('nbcAllLinesRows').innerHTML,/Brak typów/);
 assert.doesNotMatch(restored.$('nbcCards').innerHTML,/class="nbc-odds"/);
});

test('NBA Value tabs use current quotes, preserve filters and can return to coupon list',async()=>{
 session.clear();const clock={now:start},v=view(clock,false,[quote,{...quote,price:1.1,selection:'10+ alternative',marketId:'test2'}]);
 await v.$('nbcStart').onclick();v.$('nbcValueTab').onclick();
 assert.equal(v.$('nbcValuePanel').hidden,false);assert.equal(v.$('nbcValuepositiveCount').textContent,'1');assert.equal(v.$('nbcValuenegativeCount').textContent,'1');assert.match(v.$('nbcValueRows').innerHTML,/Value netto/);
 v.$('nbcValuenegative').onclick();assert.match(v.$('nbcValueRows').innerHTML,/1,10/);
 v.$('nbcMinOdds').value='1,50';v.$('nbcMinOdds').oninput();assert.equal(v.$('nbcValuenegativeCount').textContent,'0');
 v.$('nbcMinOdds').value='1,00';v.$('nbcMinOdds').oninput();assert.equal(v.$('nbcValuenegativeCount').textContent,'1');
 v.$('nbcValueHome').onclick();assert.equal(v.$('nbcValuePanel').hidden,true);assert.match(v.$('nbcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 v.$('nbcValueTab').onclick();clock.now=kickoff*1000;v.tick();assert.equal(v.$('nbcValuepositiveCount').textContent,'0');assert.equal(v.$('nbcValuenegativeCount').textContent,'0');
 assert.equal(v.calls.history,1);
});
