const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('scanner.js','utf8');
const calls=[];
const ctx=vm.createContext({Date,scannerBackupLeagues:{'sb.alg.1':'backup'},scannerHalfMarkets:new Set(['ht','htft','goals1','goals2','btts1','btts2','second']),scannerAdvanced:new Set(['corners']),callApi:async (path,params)=>{calls.push(params);return ctx.response;}});
vm.runInContext(src.slice(src.indexOf('function scanNeedsDetail'),src.indexOf('function scanUpcoming')),ctx);
const fixture={id:123,leagueId:'eng.1',homeId:'1',awayId:'2',kickoff:Date.now()/1000+3600,date:'2027-01-02'};
const rows=Array.from({length:10},(_,i)=>({id:i,venue:'H',own:{Goals:1,'Goals 1H':1,'Goals 2H':0},opp:{Goals:0,'Goals 1H':0,'Goals 2H':0}}));
const data={fixture,historyH:rows,historyA:rows};
test('goal and draw scanner automatically request verified availability; counts do not',async()=>{
 calls.length=0;ctx.response={...data,players:{availability:{available:true}}};
 for(const market of ['1x2','score','goals','btts','ht','htft']){
  const r=await ctx.scanLoadMatch({date:fixture.date,markets:[[market]]},{fixture,data},'eng.1',false);
  assert.equal(calls.at(-1).availability,'1');assert.equal(calls.at(-1).compact,'1');assert.equal(r.players.availability.available,true);
 }
 const n=calls.length;
 assert.equal(await ctx.scanLoadMatch({markets:[['corners']]},{fixture,data},'eng.1',false),data);assert.equal(calls.length,n);
});
test('wrong fixture or absent source retains the verified base model with an explicit limitation',async()=>{
 ctx.response={...data,fixture:{...fixture,homeId:'999'}};
 const r=await ctx.scanLoadMatch({date:fixture.date,markets:[['1x2']]},{fixture,data},'eng.1',false);
 assert.equal(r.players.availability.available,false);assert.equal(r.fixture.homeId,'1');
 const status=ctx.scanAvailabilitySummary(data,{});
 assert.match(status.label,/Brak potwierdzonych/);
});
test('half markets fill missing period scores and use the same availability report',async()=>{
 const compact={...data,historyH:[],historyA:[]};ctx.response={...data,players:{availability:{available:true}}};
 const r=await ctx.scanLoadMatch({date:fixture.date,markets:[['ht']]},{fixture,data:compact},'eng.1',false);
 assert.equal(calls.at(-1).halves,'1');assert.equal(calls.at(-1).availability,'1');assert.equal(r.players.availability.available,true);
});
