const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({console,Date,Map,Set,$:()=>null,document:{addEventListener(){}},localStorage:{getItem(){return '[]';}}});
const src=fs.readFileSync('tennis_coupons.js','utf8').split('(function(){')[0].replace('__TENNIS_LEAGUES_JSON__','{}');
vm.runInContext(fs.readFileSync('coupon_tools.js','utf8')+'\n'+fs.readFileSync('nba_coupons.js','utf8').split('(function(){')[0]+'\n'+src+'\nfunction fcLineHit(v,q){return Number.isFinite(v)&&Number.isFinite(q.line)?(q.side==="over"?v>q.line:v<q.line):null;}\nthis.x={tcEvaluate,tcCollect,ctPass,ctPassOdds,nbcAllEligible,ctSettle};',ctx);
const {tcEvaluate,tcCollect,ctPass,ctPassOdds,nbcAllEligible,ctSettle}=ctx.x;
const row={sets:[[6,4],[4,6],[7,6]],won:true,date:'2026-12-01',stats:{own:{},opp:{}}};
test('tennis scoring handles reversal, sets, games and missing service stats',()=>{
 assert.equal(tcEvaluate(row,{market:'match:games',side:'over',line:30.5}).hit,true);
 assert.equal(tcEvaluate(row,{market:'match:games1',side:'over',line:16.5}).value,17);
 assert.equal(tcEvaluate(row,{market:'match:winner',side:'2'},'away').hit,true);
 assert.equal(tcEvaluate(row,{market:'match:setshcp',side:'1',line:-1.5}).hit,false);
 assert.equal(tcEvaluate(row,{market:'s2:winner',side:'1'}).hit,false);
 assert.equal(tcEvaluate(row,{market:'match:tiebreaks',side:'over',line:.5}).hit,true);
 assert.equal(tcEvaluate(row,{market:'match:aces',side:'under',line:8.5}).hit,null);
});
test('samples respect minimum, odds, known/current expiry and both perspectives',()=>{
 const now=Date.now(),f={id:'sb-1',leagueId:'atp',kickoff:now/1000+3600,home:'Player One',away:'Player Two',state:'pre'};
 const loses={...row,sets:[[4,6],[6,7]],won:false};
 const d={fixture:f,historyH:Array(10).fill(row),historyA:Array(10).fill(loses)};
 const offer={matched:true,fetchedAt:new Date(now).toISOString(),offerKickoff:f.kickoff,quotes:[{market:'match:winner',side:'1',price:1.75},{market:'match:winner',side:'2',price:2.2},{market:'match:aces',side:'under',line:8.5,price:1.9}]};
 const rows=tcCollect(d,offer,10,.6,now);
 assert.equal(rows.length,1);assert.equal(rows[0].hits,10);
 assert.equal(ctPass(rows[0],.9),true);assert.equal(ctPassOdds(rows[0],1.8),false);
 assert.equal(nbcAllEligible(rows,.6,now+181000).length,0);
 assert.equal(nbcAllEligible(rows,.6,now+181000,true).length,1);
 assert.equal(nbcAllEligible(rows,.6,now+3700000,true).length,0);
 assert.equal(tcCollect(d,offer,10,.6,now+181000).length,0);
});
test('tennis outcome settlement uses exact fixture and scores',()=>{
 const fixture={id:'sb-1',homeId:'1',awayId:'2',finished:true};
 const out={fixture,summaryAvailable:true,tennis:row};
 assert.equal(ctSettle({sport:'tennis',fixture,market:'match:games',side:'over',threshold:30.5},out).status,'won');
 assert.equal(ctSettle({sport:'tennis',fixture,market:'match:aces',side:'over',threshold:9.5},out),null);
});
test('ace lines distinguish player, opponent, sum and handicap; a recorded zero is valid',()=>{
 const r={...row,stats:{own:{aces:0,df:1},opp:{aces:8,df:3}}};
 assert.deepEqual(tcEvaluate(r,{market:'match:aces1',side:'under',line:.5}).value,0);
 assert.equal(tcEvaluate(r,{market:'match:aces2',side:'over',line:7.5}).hit,true);
 assert.equal(tcEvaluate(r,{market:'match:aces',side:'over',line:7.5}).value,8);
 assert.equal(tcEvaluate(r,{market:'match:aceshcp',side:'2',line:-7.5}).hit,true);
 assert.equal(tcEvaluate(r,{market:'match:aces1',side:'over',line:7.5},'away').hit,true);
 assert.equal(tcEvaluate(r,{market:'s1:aces',side:'over',line:7.5}).hit,null);
 assert.equal(tcEvaluate({...r,stats:{own:{aces:0}}},{market:'match:aces',side:'under',line:2.5}).hit,null);
});
