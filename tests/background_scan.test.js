const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('coupon_tools.js','utf8').split('/* A scan belongs to this tab')[1];
function setup(){
 const values=new Map(),storage=new Map(),requests=[],plan={sport:'nba',date:'2027-01-02',days:1,league:'nba',n:20};
 const params={date:plan.date,id:'1'},path='nba/coupon-quotes';
 const offer={matched:true,quotes:[{odds:1.75}],fetchedAt:'2027-01-02T00:10:00Z'};
 const key=JSON.stringify([path,Object.entries(params)]);
 const ctx=vm.createContext({$:(id)=>{if(!values.has(id))values.set(id,{textContent:'',value:''});return values.get(id);},console,URLSearchParams,crypto:{getRandomValues:a=>a.fill(7)},sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},setTimeout:(fn)=>setTimeout(fn,0),archiveToday:()=>plan.date,
  callApi:async(p,q)=>{requests.push('foreground:'+p);return {direct:true};},
  fetch:async(url,opt)=>{requests.push(url);return {ok:true,status:200,json:async()=>url.endsWith('/start')?{state:'queued'}:url.endsWith('/cancel')?{cancelled:true}:{state:'done',message:'Gotowe',total:1,processed:1,cursor:1,more:false,entries:[{key,data:offer}]}};}
 });
 vm.runInContext('/* A scan belongs to this tab'+source,ctx);
 return {ctx,plan,params,path,offer,requests,storage,values};
}
test('recover server result after background job is complete, preserve quote timestamp',async()=>{
 const {ctx,plan,params,path,offer,requests,storage}=setup();
 const job=await ctx.fiBgOpen('nbc',plan);
 assert.equal(requests.length,1);assert.equal(storage.size,1);
 const result=await job.get(path,params);
 assert.deepEqual(result,offer);
 assert.match(requests[1],/status/);
 job.finish();assert.equal(storage.size,0);
});
test('resume the same token after reload, and cancel explicitly',async()=>{
 const {ctx,plan,requests,storage}=setup();
 await ctx.fiBgOpen('nbc',plan);
 const previous=JSON.parse([...storage.values()][0]);
 const job=await ctx.fiBgOpen('nbc',plan);
 assert.equal(JSON.parse([...storage.values()][0]).token,previous.token);
 job.cancel();assert.equal(storage.size,0);assert.ok(requests.at(-1).endsWith('/cancel'));
 await assert.rejects(()=>job.get('nba/fixtures',{date:plan.date}),/Przerwano/);
});
test('expired server job falls back to original API instead of inventing data',async()=>{
 const {ctx,plan,params,path,requests}=setup();
 const fetch=ctx.fetch;ctx.fetch=async(url,opt)=>url.includes('/status?')?{ok:false,status:404}:fetch(url,opt);
 const job=await ctx.fiBgOpen('nbc',plan);
 assert.equal((await job.get(path,params)).direct,true);
 assert.ok(requests.includes('foreground:'+path));
 job.finish();
});
