const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=(name,start,end)=>{const s=fs.readFileSync(name,'utf8'),i=s.indexOf(start);return s.slice(i,s.indexOf(end,i));};
const source=read('archive.js','function archiveDateShift','async function archiveAll')+read('archive.js','function archiveIdentity','async function archiveMerge(')+read('archive.js','function archivePreferred','function archiveDetails')+read('archive.js','let archiveAutoBusy','archiveRender().catch(e=>')+read('backtest.js','function btPrediction','function btCounts');
function context(){
 const records=new Map(),apiCalls=[],now=Date.now(),day=new Date(now+3600000).toISOString().slice(0,10);
 const ctx=vm.createContext({console,Date,Math,JSON,Intl,Map,Set,espnLeagues:{'eng.1':'Premier League','esp.1':'La Liga'},document:{hidden:false},$:()=>null,archiveBusy:false,apiBusy:false,scanBusy:false,btRefreshing:false,setTimeout:(fn,delay)=>{if(delay===0)fn();return 1;},archiveAll:async()=>[...records.values()],
 callApi:async(path,p)=>{apiCalls.push([path,p]);return ctx.response;},archiveMark:async(key,patch)=>{if(records.has(key))records.set(key,{...records.get(key),...patch});},
 archiveMerge:async(item,p,kind)=>{const key=item.leagueId+':'+item.fixture.id;records.set(key,ctx.merge(records.get(key),item,p,kind));},
 archiveBasic:(item,at)=>item.data&&item.fixture.kickoff>Date.now()/1000?{at,oneXTwo:{'1':.6,'X':.2,'2':.2},btts:.5,totals:{2.5:.6}}:null});
 vm.runInContext(source+'\nthis.merge=archiveMergeRecord;this.group=archiveAutoGroups;this.runAuto=archiveAutoRun;this.classify=btClassify;',ctx);
 const fixture=(id,league='eng.1',delay=3600)=>({id,leagueId:league,homeId:'h'+id,awayId:'a'+id,kickoff:now/1000+delay,date:day,finished:false,status:'STATUS_SCHEDULED'});
 const add=(f,p=null,patch={})=>{const r={...ctx.merge(null,{fixture:f,leagueId:f.leagueId},p,'basic'),...patch};records.set(r.key,r);return r;};
 return {ctx,records,apiCalls,now,day,fixture,add};
}
test('queue includes only upcoming supported matches without a recorded forecast and retries after a delay',()=>{
 const {ctx,records,now,fixture,add}=context();
 add(fixture('1','eng.1',3600));add(fixture('2','eng.1',7200));add(fixture('3','esp.1',1800));
 add(fixture('4','eng.1',3600),{at:now/1000-1});add(fixture('5','eng.1',-1));add(fixture('6','esp.1',1000),null,{forecastAttempt:now-60000});
 add({...fixture('7'),finished:true});add(fixture('8','unknown'));add({...fixture('9'),status:'STATUS_POSTPONED'});
 const groups=ctx.group([...records.values()],[],now);
 assert.deepEqual(Array.from(groups,g=>[g.league,g.records.length]),[['esp.1',1],['eng.1',2]]);
 assert.equal(ctx.group([...records.values()],[],now+301000)[0].records.length,2);
});
test('one league request generates all missing valid forecasts, never duplicates or backfills',async()=>{
 const {ctx,records,apiCalls,fixture,add,now}=context();
 const a=fixture('1'),b=fixture('2'),c=fixture('3'),d=fixture('4','eng.1',-100);
 add(a);add(b);add(c,{at:now/1000-100,oneXTwo:{'1':.8,'X':.1,'2':.1}});add(d);
 ctx.response={generatedAt:now/1000,matches:[a,b,c,d].map(f=>({fixture:f,leagueId:f.leagueId,data:{fixture:f}}))};
 await ctx.runAuto();
 assert.equal(apiCalls.length,1);assert.equal(apiCalls[0][0],'archive/day');
 assert(records.get('eng.1:1').basic);assert(records.get('eng.1:2').basic);
 assert.equal(records.get('eng.1:3').basic.at,now/1000-100);
 assert(!records.get('eng.1:4').basic);
 const p=ctx.classify(records.get('eng.1:1'),'auto','1x2');
 assert.equal(p.state,'pending');assert.equal(p.best,'1');assert.equal(p.confidence,.6);
});
test('missing history records reason and retry time without inventing results',async()=>{
 const {ctx,records,fixture,add,now}=context();const f=fixture('1');add(f);
 ctx.response={generatedAt:now/1000,warning:'Za mało historii',matches:[{fixture:f,leagueId:f.leagueId}]};
 await ctx.runAuto();const r=records.get('eng.1:1');
 assert.equal(r.analysisIssue,'Za mało historii');assert(!r.basic);assert(r.forecastAttempt>=now);
 assert.equal(ctx.group([r],[],now+1000).length,0);
});
