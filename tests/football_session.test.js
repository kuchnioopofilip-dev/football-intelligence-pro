/* Simulate quote expiry, partial/failed refresh, filtering and reload. */
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
const start=Date.parse('2026-12-23T12:00:00Z'),day='2026-12-23',kickoff=start/1000+3600;
const fixture={id:'1',date:day,time:'14:00',leagueId:'gre.1',league:'Super League',home:'Home',away:'Away',homeId:'h',awayId:'a',kickoff,status:'STATUS_SCHEDULED',finished:false};
const history=Array.from({length:20},(_,i)=>({own:{Goals:i%5===0?0:2,'Corner Kicks':6},opp:{Goals:1,'Corner Kicks':5}}));
const analysis={fixture,historyH:history,historyA:history,players:{teams:[]}};
const goals={market:'goals',side:'over',line:2.5,price:2,marketName:'Liczba goli',selection:'Powyżej 2.5'};
const corners={market:'corners',side:'over',line:9.5,price:2.1,marketName:'Liczba rzutów rożnych',selection:'Powyżej 9.5'};
function view(clock,session,behavior={}){
 const nodes=new Map(),values={fcLeague:'all',fcN:'10',fcMin:'60',fcStat:'all',fcMatch:'all',fcVenue:'all',fcMinutes:'0',fcCoverage:'100'},calls={offers:0,history:0};let tick;
 const store=map=>({getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)});
 class FakeDate extends Date{constructor(...a){super(...(a.length?a:[clock.now]));}static now(){return clock.now;}}
 const $=id=>{if(['couponTracker','nba','nbaCoupons'].includes(id))return null;if(!nodes.has(id)){
  const el={value:values[id]||'',hidden:id==='fcNavigator',options:[],dataset:{},addEventListener(){},querySelectorAll(){return []},replaceChildren(...opts){this.options=opts;this.value=opts[0]?.value||'';},add(o){this.options.push(o);},insertAdjacentHTML(pos,html){this.innerHTML+=html;},textContent:'',get innerHTML(){return this.html||'';},set innerHTML(html){this.html=html;if(id==='fcCards')$('fcAllLinesRows').html='';}};nodes.set(id,el);
 }return nodes.get(id);};
 const ctx=vm.createContext({$,Date:FakeDate,esc:s=>String(s),sbName:s=>String(s||'').toLowerCase(),espnLeagues:{'gre.1':'Super League'},archiveToday:()=>day,archiveDateShift:(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10),Option:function(text,value){this.text=text;this.value=value;this.remove=()=>{};},document:{hidden:false,body:{dataset:{view:'footballCoupons'}},head:{append(){}},createElement:()=>({}),addEventListener(){}},sessionStorage:store(session),localStorage:store(new Map()),setInterval:f=>{tick=f},setTimeout,clearTimeout,innerHeight:800,window:{scrollBy(){}},callApi:async path=>{
  if(path==='football/coupon-fixtures'){if(behavior.scheduleFail)throw Error('offline');return {matches:[fixture]};}
  if(path==='football/coupon-history'){calls.history++;if(behavior.historyAdvance)clock.now+=behavior.historyAdvance;return analysis;}
  if(path==='superbet/quotes'){calls.offers++;if(behavior.fail||behavior.failAfterFirst&&calls.offers>1)throw Error('offline');return {matched:!behavior.missing,live:false,offerKickoff:kickoff,fetchedAt:new Date(clock.now).toISOString(),quotes:behavior.missing?[]:behavior.partial?[corners]:[goals,corners]};}
  throw Error(path);
 }});
 for(const name of ['coupon_tools.js','nba_coupons.js','football_coupons.js'])vm.runInContext(fs.readFileSync(name,'utf8'),ctx);
 return {$,calls,tick:()=>tick(),flush:()=>new Promise(r=>setImmediate(r))};
}
test('football ranking survives expiration, failed auto refresh, reload and partial/complete refresh',async()=>{
 const clock={now:start},session=new Map(),initial=view(clock,session);
 await initial.$('fcStart').onclick();
 assert.match(initial.$('fcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);assert.equal(initial.calls.history,1);
 clock.now+=181000;const offline=view(clock,session,{fail:true});
 assert.match(offline.$('fcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.match(offline.$('fcAllLinesRows').innerHTML,/kurs nieaktualny/);
 assert.doesNotMatch(offline.$('fcCards').innerHTML,/class="nbc-odds"/);
 offline.tick();await offline.flush();assert.equal(offline.calls.offers,1);assert.equal(offline.calls.history,0);
 assert.match(offline.$('fcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 offline.tick();await offline.flush();assert.equal(offline.calls.offers,1);
 offline.$('fcMin').value='90';offline.$('fcMin').onchange();
 assert.match(offline.$('fcCards').innerHTML,/Wszystkie typy od 90% \(1\)/);
 offline.$('fcMin').value='60';offline.$('fcMin').onchange();
 assert.match(offline.$('fcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 const partial=view(clock,session,{partial:true});await partial.$('fcRefresh').onclick();
 assert.equal(partial.calls.history,0);assert.match(partial.$('fcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.equal((partial.$('fcAllLinesRows').innerHTML.match(/kurs nieaktualny/g)||[]).length,1);
 assert.match(partial.$('fcCards').innerHTML,/class="nbc-odds"/);
 const recovered=view(clock,session);await recovered.$('fcRefresh').onclick();
 assert.equal(recovered.calls.history,0);assert.doesNotMatch(recovered.$('fcAllLinesRows').innerHTML,/kurs nieaktualny/);
 clock.now=kickoff*1000;recovered.tick();assert.match(recovered.$('fcCards').innerHTML,/Wszystkie typy od 60% \(0\)/);
});
test('football re-run and missing offers never erase previously analysed pre-match rows',async()=>{
 const clock={now:start},session=new Map(),initial=view(clock,session);
 await initial.$('fcStart').onclick();const rerun=view(clock,session,{scheduleFail:true});
 await rerun.$('fcStart').onclick();assert.match(rerun.$('fcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 const missing=view(clock,session,{missing:true});await missing.$('fcRefresh').onclick();
 assert.match(missing.$('fcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.match(missing.$('fcAllLinesRows').innerHTML,/kurs nieaktualny/);assert.doesNotMatch(missing.$('fcCards').innerHTML,/class="nbc-odds"/);
});
test('long football history load preserves observations even if quote expires while fetching',async()=>{
 const clock={now:start},session=new Map(),initial=view(clock,session,{historyAdvance:181000,failAfterFirst:true});
 await initial.$('fcStart').onclick();
 assert.equal(initial.calls.offers,2);assert.equal(initial.calls.history,1);assert.match(initial.$('fcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.match(initial.$('fcAllLinesRows').innerHTML,/kurs nieaktualny/);assert.doesNotMatch(initial.$('fcCards').innerHTML,/class="nbc-odds"/);
});

test('football updates quotes before expiration without downloading history again',async()=>{
 const clock={now:start},session=new Map(),initial=view(clock,session);
 await initial.$('fcStart').onclick();clock.now+=121000;initial.tick();await initial.flush();
 assert.equal(initial.calls.offers,2);assert.equal(initial.calls.history,1);assert.match(initial.$('fcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.doesNotMatch(initial.$('fcAllLinesRows').innerHTML,/kurs nieaktualny/);
});

test('football applies both thresholds to ranking, coupon sets and match navigator, and restores them on reload',async()=>{
 const clock={now:start},session=new Map(),v=view(clock,session);
 await v.$('fcStart').onclick();
 v.$('fcMinOdds').value='2,10';v.$('fcMinOdds').oninput();
 assert.match(v.$('fcCards').innerHTML,/Wszystkie typy od 60% \(1\)/);
 assert.match(v.$('fcAllLinesRows').innerHTML,/2,10/);
 assert.doesNotMatch(v.$('fcCandidates').innerHTML,/Liczba goli/);
 v.$('fcMin').value='100';v.$('fcMin').onchange();
 assert.match(v.$('fcCards').innerHTML,/Wszystkie typy od 100% \(1\)/);
 v.$('fcMinOdds').value='2.11';v.$('fcMinOdds').onchange();
 assert.match(v.$('fcCards').innerHTML,/Wszystkie typy od 100% \(0\)/);
 assert.doesNotMatch(v.$('fcCards').innerHTML,/class="nbc-odds"/);
 assert.doesNotMatch(v.$('fcCandidates').innerHTML,/data-fc-leg=/);
 const restored=view(clock,session);
 assert.equal(restored.$('fcMinOdds').value,'2,11');
 assert.match(restored.$('fcCards').innerHTML,/Wszystkie typy od 100% \(0\)/);
 restored.$('fcMinOdds').value='1,00';restored.$('fcMinOdds').onchange();
 assert.match(restored.$('fcCards').innerHTML,/Wszystkie typy od 100% \(1\)/);
 restored.$('fcMin').value='80';restored.$('fcMin').onchange();
 assert.match(restored.$('fcCards').innerHTML,/Wszystkie typy od 80% \(2\)/);
 assert.equal(v.calls.history,1);assert.equal(v.calls.offers,1);assert.equal(restored.calls.history,0);assert.equal(restored.calls.offers,0);
});
