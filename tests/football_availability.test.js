const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({console,routeMarginal:(mu)=>{
 let p=Math.exp(-mu),a=[p],s=p;for(let i=1;i<40;i++){p*=mu/i;a.push(p);s+=p;}return a.map(v=>v/s);
}});
vm.runInContext(fs.readFileSync('football_availability.js','utf8'),ctx);
const now=1798888800;
const history=Array.from({length:10},(_,i)=>({id:String(i),venue:'H',own:{Goals:1},opp:{Goals:1}}));
const rows=history.map(()=>({v:'H',gf:1,ga:1}));
function team(id,side){
 const xi=Array.from({length:11},(_,i)=>String(id*100+i));
 const players=xi.map((pid,i)=>({id:pid,name:'Player '+pid,position:i===0?'Forward':i===1?'Defender':'Midfielder',history:history.map(x=>({id:x.id,starter:true,stats:{minutes:90,goals:i===0?1:0,assists:0,tackles:2}}))}));
 return {players,source:{id:String(id),side,name:side,reportAvailable:true,asOf:now,entries:[],history:history.map(x=>({id:x.id,starters:xi.slice()}))},id:String(id),side};
}
function example(){
 const h=team(1,'home'),a=team(2,'away');
 const d={fixture:{kickoff:now+600,homeId:'1',awayId:'2',home:'Home',away:'Away'},historyH:history,historyA:history,players:{teams:[h,a],availability:{source:'ESPN',available:true,asOf:now,teams:[h.source,a.source]}}};
 const m={h:rows,a:rows,lh:1.5,la:1.2,home:.45,draw:.28,away:.27,goalModel:'Poisson'};
 const run=()=>ctx.footballAvailabilityApply(m,d,{half:8,s:3},now);
 return {h,a,d,m,run};
}
test('missing regular forward lowers scoring and 1X2 is normalized',()=>{
 const {h,run,m}=example();h.source.entries=[{id:'100',name:'Player 100',status:'Out',weight:1}];
 const x=run();assert.equal(x.availability.applied,true);assert.ok(x.lh<m.lh);assert.ok(x.la>=m.la);
 assert.ok(Math.abs(x.home+x.draw+x.away-1)<1e-10);
 assert.ok(Math.abs(x.prob(c=>c.i>0&&c.j>0)-x.btts)<1e-10);
});
test('absent defender worsens goals conceded, no duplicate injury and lineup penalty',()=>{
 const {h,run,m}=example();h.source.entries=[{id:'101',name:'Player 101',status:'Suspended',weight:1}];
 const x=run();assert.ok(x.la>m.la);
 h.source.lineup=h.source.history[0].starters.filter(v=>v!=='101').concat('999');h.source.lineupAsOf=now;h.source.roster=h.source.lineup;
 const y=run();assert.equal(x.la,y.la);assert.equal(x.lh,y.lh);
});
test('verified starting lineup overrides absence notice',()=>{
 const {h,run,m}=example();h.source.entries=[{id:'100',status:'Out',weight:1}];h.source.lineup=h.source.history[0].starters;h.source.lineupAsOf=now;h.source.roster=h.source.lineup;
 const x=run();assert.equal(x.availability.applied,false);assert.equal(x.lh,m.lh);
});
test('missing source, incomplete XI, historical match, mismatched samples leave original probabilities',()=>{
 const {h,d,m,run}=example();
 h.source.entries=[{id:'100',status:'Out',weight:1}];h.source.history=h.source.history.slice(0,4);
 assert.equal(run().lh,m.lh);h.source.history=[];d.fixture.kickoff=now-1;assert.equal(run().lh,m.lh);
 d.fixture.kickoff=now+600;d.historyH=history.slice(0,5);assert.equal(run().lh,m.lh);
});
test('a long-term absence already largely in the recent history is not double counted',()=>{
 const {h,run,m}=example();const s=h.source.history;
 for(let i=0;i<7;i++)s[i].starters=s[i].starters.filter(x=>x!=='100').concat('999');
 h.source.entries=[{id:'100',status:'Questionable',weight:.5}];
 assert.equal(run().lh,m.lh);
});
