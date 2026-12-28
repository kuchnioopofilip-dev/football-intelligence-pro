/* Simulate quote expiry, partial/failed refresh, filtering and reload. */
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
const start=Date.parse('2026-12-23T12:00:00Z'),day='2026-12-23',kickoff=start/1000+3600;
const fixture={id:'1',date:day,time:'14:00',leagueId:'atp',league:'ATP',home:'Player One',away:'Player Two',homeId:'h',awayId:'a',kickoff,status:'STATUS_SCHEDULED',finished:false};
const historyH=Array.from({length:20},(_,i)=>({sets:i%5===0?[[6,0],[6,0]]:[[6,4],[6,4]],won:true,date:day,opponent:'Player B'}));
const historyA=historyH.map(r=>({...r,sets:r.sets.map(([a,b])=>[b,a]),won:false,opponent:'Player A'}));
const analysis={fixture,historyH,historyA};
const goals={market:'match:games',side:'over',line:15.5,price:2,marketName:'Liczba gemów',selection:'Powyżej 15.5'};
const corners={market:'s1:winner',side:'1',line:null,price:2.1,marketName:'1. set - zwycięzca',selection:'1'};
function view(clock,session,behavior={}){
 const nodes=new Map(),values={tcLeague:'all',tcN:'10',tcMin:'60',tcStat:'all',tcMatch:'all',tcVenue:'all',tcMinutes:'0',tcCoverage:'100'},calls={offers:0,history:0};let tick;
 const store=map=>({getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)});
 class FakeDate extends Date{constructor(...a){super(...(a.length?a:[clock.now]));}static now(){return clock.now;}}
 const $=id=>{if(['couponTracker','nba','nbaCoupons','footballCoupons','hockeyCoupons'].includes(id))return null;if(!nodes.has(id)){
  const el={value:values[id]||'',hidden:id==='tcNavigator',options:[],dataset:{},addEventListener(){},querySelectorAll(){return []},replaceChildren(...opts){this.options=opts;this.value=opts[0]?.value||'';},add(o){this.options.push(o);},insertAdjacentHTML(pos,html){this.innerHTML+=html;},textContent:'',get innerHTML(){return this.html||'';},set innerHTML(html){this.html=html;if(id==='tcCards')$('tcAllLinesRows').html='';}};nodes.set(id,el);
 }return nodes.get(id);};
 const ctx=vm.createContext({$,Date:FakeDate,esc:s=>String(s),sbName:s=>String(s||'').toLowerCase(),espnLeagues:{'gre.1':'Super League'},archiveToday:()=>day,archiveDateShift:(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10),Option:function(text,value){this.text=text;this.value=value;this.remove=()=>{};},document:{hidden:false,body:{dataset:{view:'tennisCoupons'}},head:{append(){}},createElement:()=>({}),addEventListener(){}},sessionStorage:store(session),localStorage:store(new Map()),setInterval:f=>{tick=f},setTimeout,clearTimeout,innerHeight:800,window:{scrollBy(){}},callApi:async path=>{
  if(path==='tennis/coupon-fixtures'){if(behavior.scheduleFail)throw Error('offline');return {matches:[fixture]};}
  if(path==='tennis/coupon-history'){calls.history++;if(behavior.historyAdvance)clock.now+=behavior.historyAdvance;return analysis;}
  if(path==='tennis/coupon-quotes'){calls.offers++;if(behavior.fail||behavior.failAfterFirst&&calls.offers>1)throw Error('offline');return {matched:!behavior.missing,live:false,offerKickoff:kickoff,fetchedAt:new Date(clock.now).toISOString(),quotes:behavior.missing?[]:behavior.partial?[corners]:[goals,corners]};}
  throw Error(path);
 }});
 for(const name of ['coupon_tools.js','nba_coupons.js','football_coupons.js','tennis_coupons.js'])vm.runInContext(fs.readFileSync(name,'utf8').replace('__TENNIS_LEAGUES_JSON__','{"atp":"ATP"}'),ctx);
 return {$,calls,tick:()=>tick(),flush:()=>new Promise(r=>setImmediate(r))};
}
test('tennis ranking survives expiration, failed auto refresh, reload and partial/complete refresh',async()=>{
 const clock={now:start},session=new Map(),initial=view(clock,session);
 await initial.$('tcStart').onclick();
 assert.match(initial.$('tcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);assert.equal(initial.calls.history,1);
 clock.now+=181000;const offline=view(clock,session,{fail:true});
 assert.match(offline.$('tcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.match(offline.$('tcAllLinesRows').innerHTML,/kurs nieaktualny/);
 assert.doesNotMatch(offline.$('tcCards').innerHTML,/class="nbc-odds"/);
 offline.tick();await offline.flush();assert.equal(offline.calls.offers,1);assert.equal(offline.calls.history,0);
 assert.match(offline.$('tcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 offline.tick();await offline.flush();assert.equal(offline.calls.offers,1);
 offline.$('tcMin').value='90';offline.$('tcMin').onchange();
 assert.match(offline.$('tcCards').innerHTML,/Wszystkie typy od 90% \(1\)/);
 offline.$('tcMin').value='60';offline.$('tcMin').onchange();
 assert.match(offline.$('tcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 const partial=view(clock,session,{partial:true});await partial.$('tcRefresh').onclick();
 assert.equal(partial.calls.history,0);assert.match(partial.$('tcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.equal((partial.$('tcAllLinesRows').innerHTML.match(/kurs nieaktualny/g)||[]).length,1);
 assert.match(partial.$('tcCards').innerHTML,/class="nbc-odds"/);
 const recovered=view(clock,session);await recovered.$('tcRefresh').onclick();
 assert.equal(recovered.calls.history,0);assert.doesNotMatch(recovered.$('tcAllLinesRows').innerHTML,/kurs nieaktualny/);
 clock.now=kickoff*1000;recovered.tick();assert.match(recovered.$('tcCards').innerHTML,/Wszystkie typy od 60% \(0\)/);
});
test('tennis re-run and missing offers never erase previously analysed pre-match rows',async()=>{
 const clock={now:start},session=new Map(),initial=view(clock,session);
 await initial.$('tcStart').onclick();const rerun=view(clock,session,{scheduleFail:true});
 await rerun.$('tcStart').onclick();assert.match(rerun.$('tcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 const missing=view(clock,session,{missing:true});await missing.$('tcRefresh').onclick();
 assert.match(missing.$('tcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.match(missing.$('tcAllLinesRows').innerHTML,/kurs nieaktualny/);assert.doesNotMatch(missing.$('tcCards').innerHTML,/class="nbc-odds"/);
});
test('long tennis history load preserves observations even if quote expires while fetching',async()=>{
 const clock={now:start},session=new Map(),initial=view(clock,session,{historyAdvance:181000,failAfterFirst:true});
 await initial.$('tcStart').onclick();
 assert.equal(initial.calls.offers,2);assert.equal(initial.calls.history,1);assert.match(initial.$('tcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.match(initial.$('tcAllLinesRows').innerHTML,/kurs nieaktualny/);assert.doesNotMatch(initial.$('tcCards').innerHTML,/class="nbc-odds"/);
});

test('tennis updates quotes before expiration without downloading history again',async()=>{
 const clock={now:start},session=new Map(),initial=view(clock,session);
 await initial.$('tcStart').onclick();clock.now+=121000;initial.tick();await initial.flush();
 assert.equal(initial.calls.offers,2);assert.equal(initial.calls.history,1);assert.match(initial.$('tcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);
 assert.doesNotMatch(initial.$('tcAllLinesRows').innerHTML,/kurs nieaktualny/);
});

test('tennis applies both thresholds to ranking, coupon sets and match navigator, and restores them on reload',async()=>{
 const clock={now:start},session=new Map(),v=view(clock,session);
 await v.$('tcStart').onclick();
 v.$('tcMinOdds').value='2,10';v.$('tcMinOdds').oninput();
 assert.match(v.$('tcCards').innerHTML,/Wszystkie typy od 60% \(1\)/);
 assert.match(v.$('tcAllLinesRows').innerHTML,/2,10/);
 assert.doesNotMatch(v.$('tcCandidates').innerHTML,/Liczba gemów/);
 v.$('tcMin').value='100';v.$('tcMin').onchange();
 assert.match(v.$('tcCards').innerHTML,/Wszystkie typy od 100% \(1\)/);
 v.$('tcMinOdds').value='2.11';v.$('tcMinOdds').onchange();
 assert.match(v.$('tcCards').innerHTML,/Wszystkie typy od 100% \(0\)/);
 assert.doesNotMatch(v.$('tcCards').innerHTML,/class="nbc-odds"/);
 assert.doesNotMatch(v.$('tcCandidates').innerHTML,/data-tc-leg=/);
 const restored=view(clock,session);
 assert.equal(restored.$('tcMinOdds').value,'2,11');
 assert.match(restored.$('tcCards').innerHTML,/Wszystkie typy od 100% \(0\)/);
 restored.$('tcMinOdds').value='1,00';restored.$('tcMinOdds').onchange();
 assert.match(restored.$('tcCards').innerHTML,/Wszystkie typy od 100% \(1\)/);
 restored.$('tcMin').value='80';restored.$('tcMin').onchange();
 assert.match(restored.$('tcCards').innerHTML,/Wszystkie typy od 80% \(2\)/);
 assert.equal(v.calls.history,1);assert.equal(v.calls.offers,1);assert.equal(restored.calls.history,0);assert.equal(restored.calls.offers,0);
});

test('tennis Value uses both team histories, custom settings and live filter updates',async()=>{
 const clock={now:start},v=view(clock,new Map());await v.$('tcStart').onclick();v.$('tcValueTab').onclick();
 assert.equal(v.$('tcValuePanel').hidden,false);assert.equal(v.$('tcValuepositiveCount').textContent,'2');assert.match(v.$('tcValueRows').innerHTML,/użyto słabszej próby/);
 v.$('tcValueMin').value='100';v.$('tcValueMin').oninput();assert.equal(v.$('tcValuepositiveCount').textContent,'0');
 v.$('tcValueMin').value='0';v.$('tcValueMin').oninput();assert.equal(v.$('tcValuepositiveCount').textContent,'2');
 v.$('tcMin').value='100';v.$('tcMin').onchange();assert.equal(v.$('tcValuepositiveCount').textContent,'1');
 v.$('tcMin').value='60';v.$('tcMin').onchange();assert.equal(v.$('tcValuepositiveCount').textContent,'2');
 v.$('tcValueHome').onclick();assert.equal(v.$('tcValuePanel').hidden,true);assert.match(v.$('tcCards').innerHTML,/Wszystkie typy od 60% \(2\)/);assert.equal(v.calls.history,1);
});
