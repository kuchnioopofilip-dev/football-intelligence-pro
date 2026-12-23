const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const context=vm.createContext({$:()=>null,console});
for(const f of ['coupon_tools.js','nba_coupons.js','football_coupons.js','hockey_coupons.js']){
 let s=fs.readFileSync(f,'utf8').replace('__HOCKEY_LEAGUES_JSON__','{}');
 vm.runInContext(s,context);
}
const evaluate=s=>vm.runInContext(s,context);
test('regulation and OT separated',()=>{
 assert.equal(evaluate("hcTeamHit({own:{reg:2,full:3},opp:{reg:2,full:2}},{market:'reg:result',side:'X'},'home')"),true);
 assert.equal(evaluate("hcTeamHit({own:{reg:2,full:3},opp:{reg:2,full:2}},{market:'full:result',side:'X'},'home')"),false);
 assert.equal(evaluate("hcTeamHit({own:{reg:2},opp:{reg:2}},{market:'p1:total',side:'over',line:.5},'home')"),null);
 assert.equal(evaluate("hcTeamHit({own:{reg:2},opp:{reg:3}},{market:'reg:team1',side:'over',line:2.5},'away')"),true);
});
test('both team samples enforce minimum and contain 60-100%',()=>{
 const counts=evaluate(`(()=>{const now=Date.now(),fixture={id:'sb-9',leagueId:'hockey.del',home:'A',away:'B',kickoff:now/1000+3600,state:'pre',status:'STATUS_SCHEDULED'},rows=Array.from({length:10},(_,i)=>({own:{reg:i<6?3:1},opp:{reg:1}})),offers={matched:true,fetchedAt:new Date(now).toISOString(),offerKickoff:fixture.kickoff,quotes:[{market:'reg:total',line:3.5,side:'over',price:1.75},{market:'reg:total',line:.5,side:'over',price:1.2}]},data={fixture,historyH:rows,historyA:rows};return [hcCollect(data,offers,10,.6,now).length,hcCollect(data,offers,10,.7,now).length,hcCollect(data,offers,10,1,now).length]})()`);
 assert.deepEqual(Array.from(counts),[2,1,1]);
});
