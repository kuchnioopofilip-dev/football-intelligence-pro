/* Simulate quote expiry, partial/failed refresh, filtering and reload. */
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
const start=Date.parse('2026-12-23T12:00:00Z'),day='2026-12-23',kickoff=start/1000+3600;
const fixture={id:'1',date:day,time:'14:00',leagueId:'hockey.del',league:'DEL',home:'Home',away:'Away',homeId:'h',awayId:'a',kickoff,status:'STATUS_SCHEDULED',finished:false};
const history=Array.from({length:20},(_,i)=>({own:{reg:i%5===0?0:2,full:6},opp:{reg:1,full:5}}));
const analysis={fixture,historyH:history,historyA:history,players:{teams:[]}};
const goals={market:'reg:total',side:'over',line:2.5,price:2,marketName:'Liczba goli 60 minut',selection:'Powyżej 2.5'};
const corners={market:'full:total',side:'over',line:9.5,price:2.1,marketName:'Liczba goli z dogrywką',selection:'Powyżej 9.5'};
function view(clock,session,behavior={}){
 const nodes=new Map(),values={hcLeague:'all',hcN:'10',hcMin:'60',hcStat:'all',hcMatch:'all',hcVenue:'all',hcMinutes:'0',hcCoverage:'100'},calls={offers:0,history:0};let tick;
 const store=map=>({getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)});
 class FakeDate extends Date{constructor(...a){super(...(a.length?a:[clock.now]));}static now(){return clock.now;}}
 const $=id=>{if(['couponTracker','nba','nbaCoupons','footballCoupons'].includes(id))return null;if(!nodes.has(id)){
  const el={value:values[id]||'',hidden:id==='hcNavigator',options:[],dataset:{},addEventListener(){},querySelectorAll(){return []},replaceChildren(...opts){this.options=opts;this.value=opts[0]?.value||'';},add(o){this.options.push(o);},insertAdjacentHTML(pos,html){this.innerHTML+=html;},textContent:'',get innerHTML(){return this.html||'';},set innerHTML(html){this.html=html;if(id==='hcCards')$('hcAllLinesRows').html='';}};nodes.set(id,el);
 }return nodes.get(id);};
 const ctx=vm.createContext({$,Date:FakeDate,esc:s=>String(s),sbName:s=>String(s||'').toLowerCase(),espnLeagues:{'gre.1':'Super League'},archiveToday:()=>day,archiveDateShift:(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10),Option:function(text,value){this.text=text;this.value=value;this.remove=()=>{};},document:{hidden:false,body:{dataset:{view:'hockeyCoupons'}},head:{append(){}},createElement:()=>({}),addEventListener(){}},sessionStorage:store(session),localStorage:store(new Map()),setInterval:f=>{tick=f},setTimeout,clearTimeout,innerHeight:800,window:{scrollBy(){}},callApi:async path=>{
  if(path==='hockey/coupon-fixtures'){if(behavior.scheduleFail)throw Error('offline');return {matches:[fixture]};}
  if(path==='hockey/coupon-history'){calls.history++;if(behavior.historyAdvance)clock.now+=behavior.historyAdvance;return analysis;}
  if(path==='hockey/coupon-quotes'){calls.offers++;if(behavior.fail||behavior.failAfterFirst&&calls.offers>1)throw Error('offline');return {matched:!behavior.missing,live:false,offerKickoff:kickoff,fetchedAt:new Date(clock.now).toISOString(),quotes:behavior.missing?[]:behavior.partial?[corners]:[goals,corners]};}
  throw Error(path);
 }});
 for(const name of ['coupon_tools.js','nba_coupons.js','football_coupons.js','hockey_coupons.js'])vm.runInContext(fs.readFileSync(name,'utf8').replace('__HOCKEY_LEAGUES_JSON__','{"hockey.del":"DEL"}'),ctx);
 return {$,calls,tick:()=>tick(),flush:()=>new Promise(r=>setImmediate(r))};
}
test('hockey ranking survives expiration, failed auto refresh, reload and partial/complete refresh',async()=>{
 const clock={now:start},session=new Map(),initial=view(clock,session);
 await initial.$('hcStart').onclick();
 assert.match(initial.$('hcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);assert.equal(initial.calls.history,1);
 clock.now+=181000;const offline=view(clock,session,{fail:true});
 assert.match(offline.$('hcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.match(offline.$('hcAllLinesRows').innerHTML,/kurs nieaktualny/);
 assert.doesNotMatch(offline.$('hcCards').innerHTML,/class="nbc-odds"/);
 offline.tick();await offline.flush();assert.equal(offline.calls.offers,1);assert.equal(offline.calls.history,0);
 assert.match(offline.$('hcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 offline.tick();await offline.flush();assert.equal(offline.calls.offers,1);
 offline.$('hcMin').value='90';offline.$('hcMin').onchange();
 assert.match(offline.$('hcCards').innerHTML,/Wszystkie typy od 90% \(1\)/);
 offline.$('hcMin').value='60';offline.$('hcMin').onchange();
 assert.match(offline.$('hcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 const partial=view(clock,session,{partial:true});await partial.$('hcRefresh').onclick();
 assert.equal(partial.calls.history,0);assert.match(partial.$('hcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.equal((partial.$('hcAllLinesRows').innerHTML.match(/kurs nieaktualny/g)||[]).length,1);
 assert.match(partial.$('hcCards').innerHTML,/class="nbc-odds"/);
 const recovered=view(clock,session);await recovered.$('hcRefresh').onclick();
 assert.equal(recovered.calls.history,0);assert.doesNotMatch(recovered.$('hcAllLinesRows').innerHTML,/kurs nieaktualny/);
 clock.now=kickoff*1000;recovered.tick();assert.match(recovered.$('hcCards').innerHTML,/Wszystkie typy od 60% \(0\)/);
});
test('hockey re-run and missing offers never erase previously analysed pre-match rows',async()=>{
 const clock={now:start},session=new Map(),initial=view(clock,session);
 await initial.$('hcStart').onclick();const rerun=view(clock,session,{scheduleFail:true});
 await rerun.$('hcStart').onclick();assert.match(rerun.$('hcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 const missing=view(clock,session,{missing:true});await missing.$('hcRefresh').onclick();
 assert.match(missing.$('hcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.match(missing.$('hcAllLinesRows').innerHTML,/kurs nieaktualny/);assert.doesNotMatch(missing.$('hcCards').innerHTML,/class="nbc-odds"/);
});
test('long hockey history load preserves observations even if quote expires while fetching',async()=>{
 const clock={now:start},session=new Map(),initial=view(clock,session,{historyAdvance:181000,failAfterFirst:true});
 await initial.$('hcStart').onclick();
 assert.equal(initial.calls.offers,2);assert.equal(initial.calls.history,1);assert.match(initial.$('hcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.match(initial.$('hcAllLinesRows').innerHTML,/kurs nieaktualny/);assert.doesNotMatch(initial.$('hcCards').innerHTML,/class="nbc-odds"/);
});

test('hockey updates quotes before expiration without downloading history again',async()=>{
 const clock={now:start},session=new Map(),initial=view(clock,session);
 await initial.$('hcStart').onclick();clock.now+=121000;initial.tick();await initial.flush();
 assert.equal(initial.calls.offers,2);assert.equal(initial.calls.history,1);assert.match(initial.$('hcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.doesNotMatch(initial.$('hcAllLinesRows').innerHTML,/kurs nieaktualny/);
});

test('hockey applies both thresholds to ranking, coupon sets and match navigator, and restores them on reload',async()=>{
 const clock={now:start},session=new Map(),v=view(clock,session);
 await v.$('hcStart').onclick();
 v.$('hcMinOdds').value='2,10';v.$('hcMinOdds').oninput();
 assert.match(v.$('hcCards').innerHTML,/Wszystkie typy od 60% \(1\)/);
 assert.match(v.$('hcAllLinesRows').innerHTML,/2,10/);
 assert.doesNotMatch(v.$('hcCandidates').innerHTML,/Liczba goli 60 minut/);
 v.$('hcMin').value='100';v.$('hcMin').onchange();
 assert.match(v.$('hcCards').innerHTML,/Wszystkie typy od 100% \(1\)/);
 v.$('hcMinOdds').value='2.11';v.$('hcMinOdds').onchange();
 assert.match(v.$('hcCards').innerHTML,/Wszystkie typy od 100% \(0\)/);
 assert.doesNotMatch(v.$('hcCards').innerHTML,/class="nbc-odds"/);
 assert.doesNotMatch(v.$('hcCandidates').innerHTML,/data-hc-leg=/);
 const restored=view(clock,session);
 assert.equal(restored.$('hcMinOdds').value,'2,11');
 assert.match(restored.$('hcCards').innerHTML,/Wszystkie typy od 100% \(0\)/);
 restored.$('hcMinOdds').value='1,00';restored.$('hcMinOdds').onchange();
 assert.match(restored.$('hcCards').innerHTML,/Wszystkie typy od 100% \(1\)/);
 restored.$('hcMin').value='80';restored.$('hcMin').onchange();
 assert.match(restored.$('hcCards').innerHTML,/Wszystkie typy od 80% \(2\)/);
 assert.equal(v.calls.history,1);assert.equal(v.calls.offers,1);assert.equal(restored.calls.history,0);assert.equal(restored.calls.offers,0);
});

test('hockey Value uses both team histories, custom settings and live filter updates',async()=>{
 const clock={now:start},v=view(clock,new Map());await v.$('hcStart').onclick();v.$('hcValueTab').onclick();
 assert.equal(v.$('hcValuePanel').hidden,false);assert.equal(v.$('hcValuepositiveCount').textContent,'2');assert.match(v.$('hcValueRows').innerHTML,/użyto słabszej próby/);
 v.$('hcValueMin').value='100';v.$('hcValueMin').oninput();assert.equal(v.$('hcValuepositiveCount').textContent,'0');
 v.$('hcValueMin').value='0';v.$('hcValueMin').oninput();assert.equal(v.$('hcValuepositiveCount').textContent,'2');
 v.$('hcMin').value='100';v.$('hcMin').onchange();assert.equal(v.$('hcValuepositiveCount').textContent,'1');
 v.$('hcMin').value='60';v.$('hcMin').onchange();assert.equal(v.$('hcValuepositiveCount').textContent,'2');
 v.$('hcValueHome').onclick();assert.equal(v.$('hcValuePanel').hidden,true);assert.match(v.$('hcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);assert.equal(v.calls.history,1);
});
