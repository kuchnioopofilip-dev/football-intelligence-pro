/* Run with node --test tests/coupons.test.js. No network or provider account needed. */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ctx=vm.createContext({$:()=>null,sbName:s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()});
for(const f of ['coupon_tools.js','nba_coupons.js','football_coupons.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
const now=Date.now(),kickoff=Math.floor(now/1000)+3600;
const date=new Date(now).toISOString();
const nbaFixture={id:'1',homeId:'h',awayId:'a',home:'Home',away:'Away',kickoff,state:'pre',statusName:'STATUS_SCHEDULED',finished:false};
const fbFixture={id:'2',leagueId:'eng.1',homeId:'h',awayId:'a',home:'Home',away:'Away',kickoff,status:'STATUS_SCHEDULED',finished:false};
const offer=(quotes,extra={})=>({matched:true,live:false,offerKickoff:kickoff,fetchedAt:date,quotes,...extra});
const nbaRow=(PTS,REB)=>({stats:{PTS,REB}});
const nbaData={fixture:nbaFixture,teams:[{id:'h',name:'Home',rosterAvailable:true,players:[{id:'p',name:'Player',inRoster:true,history:[nbaRow(20,7),nbaRow(10,4),nbaRow(20,7),nbaRow(0,0),nbaRow(20,7)]}]}]};
const nbaQuote=(stat,threshold)=>({stat,threshold,player:'Player',teamSide:'1',price:2,market:'Test '+stat,marketId:stat,selection:'Test'});
const fbRow=(own,opp)=>({own,opp});
const homeRows=Array.from({length:5},(_,i)=>fbRow({Goals:i<4?2:0,'Goals 1H':1,'Goals 2H':1,'Corner Kicks':6,'Total Shots':10},{Goals:1,'Goals 1H':0,'Goals 2H':1,'Corner Kicks':4,'Total Shots':8}));
const awayRows=Array.from({length:5},()=>fbRow({Goals:1,'Goals 1H':0,'Goals 2H':1,'Corner Kicks':4,'Total Shots':8},{Goals:2,'Goals 1H':1,'Goals 2H':1,'Corner Kicks':6,'Total Shots':10}));
const playerHistory=Array.from({length:5},(_,i)=>({stats:{goals:i<4?1:0,shots:3}}));
const fbData={fixture:fbFixture,historyH:homeRows,historyA:awayRows,players:{teams:[{id:'h',name:'Home',rosterAvailable:true,players:[{id:'1',name:'Player',inSquad:true,history:playerHistory}]}]}};
const fbQuote=(market,side,line=null,extra={})=>({market,side,line,price:2,...extra});
test('NBA future-only, actual hit rate and stat classification',()=>{
 const rows=ctx.nbcCollect(nbaData,offer([nbaQuote('PTS',20),{...nbaQuote('REB',7),player:'Player'}]),5,.6,now).verified;
 assert.equal(rows.length,2);
 assert.equal(rows[0].hits,3);
 assert.equal(rows[1].stat,'REB');
 assert.equal(ctx.nbcCollect(nbaData,offer([nbaQuote('PTS',20)]),5,.61,now).verified.length,0);
 assert.equal(ctx.nbcCollect(nbaData,offer([nbaQuote('PTS',20)]),10,.5,now).verified.length,0);
 assert.equal(ctx.nbcCollect({...nbaData,fixture:{...nbaFixture,kickoff:now/1000-1}},offer([nbaQuote('PTS',20)]),5,.5,now).verified.length,0);
 assert.equal(ctx.nbcCollect(nbaData,offer([nbaQuote('PTS',20)],{live:true}),5,.5,now).verified.length,0);
 assert.equal(ctx.nbcCollect(nbaData,offer([nbaQuote('PTS',20)],{offerKickoff:now/1000-1}),5,.5,now).verified.length,0);
 assert.equal(ctx.nbcFresh(rows[0],now+3601000),false);
});
test('NBA accepts exact reversed provider names and handles under lines',()=>{
 const named={...nbaData,teams:[{...nbaData.teams[0],players:[{...nbaData.teams[0].players[0],name:'Test Player'}]}]};
 const q={...nbaQuote('PTS',20),player:'Player, Test',direction:'under',line:20.5};
 const rows=ctx.nbcCollect(named,offer([q]),5,1,now).verified;
 assert.equal(rows.length,1);assert.equal(rows[0].hits,5);
 assert.equal(rows[0].direction,'under');
});
test('football team markets verify the chosen threshold on both historical samples',()=>{
 const qs=[fbQuote('goals','over',2.5),fbQuote('corners','over',9.5),fbQuote('shots','under',18.5),fbQuote('1x2','1'),fbQuote('btts','Tak')];
 const rows=ctx.fcCollect(fbData,offer(qs),5,.8,now);
 assert.equal(rows.length,5);
 assert.equal(rows.find(c=>c.market==='goals').samples[0].hits,4);
 assert.equal(rows.find(c=>c.market==='goals').samples[1].hits,5);
 assert.equal(rows.find(c=>c.market==='1x2').samples[1].hits,5);
 assert.equal(ctx.fcCategory('corners1'),'corners');
 assert.equal(ctx.fcCollect(fbData,offer([qs[0]]),5,.81,now).length,0);
 assert.equal(ctx.fcCollect(fbData,offer([qs[0]]),10,.5,now).length,0);
 const missing={...fbData,historyH:[...homeRows.slice(0,4),{own:{},opp:{Goals:1}},homeRows[0]]};
 assert.equal(ctx.fcCollect(missing,offer([qs[0]]),5,.5,now).length,0);
});
test('football player matching and missing or stale odds',()=>{
 const q=fbQuote('player:goals','over',.5,{player:'Player',teamSide:'1'});
 assert.equal(ctx.fcCollect(fbData,offer([q]),5,.8,now).length,1);
 assert.equal(ctx.fcCollect(fbData,offer([{...q,teamSide:'2'}]),5,.5,now).length,0);
 assert.equal(ctx.fcCollect(fbData,offer([q,q]),5,.5,now).length,0);
 assert.equal(ctx.fcCollect(fbData,offer([q],{fetchedAt:new Date(now-181000).toISOString()}),5,.5,now).length,0);
 assert.equal(ctx.fcCollect(fbData,offer([q],{live:true}),5,.5,now).length,0);
 assert.equal(ctx.fcCollect({...fbData,fixture:{...fbFixture,status:'STATUS_IN_PROGRESS'}},offer([q]),5,.5,now).length,0);
 assert.equal(ctx.fcCollect(fbData,offer([q],{offerKickoff:now/1000-1}),5,.5,now).length,0);
});
test('shared builder never selects a started match or multiplies prices from one match',()=>{
 const base=ctx.fcCollect(fbData,offer([fbQuote('goals','over',2.5),fbQuote('corners','over',9.5)]),5,.8,now);
 const started={...base[0],fixture:{...fbFixture,id:'3',kickoff:now/1000-1},odds:100};
 const result=ctx.nbcBuild([...base,started],100,now);
 assert.equal(result.legs.length,1);
 assert.equal(result.odds,2);
 assert.equal(result.reached,false);
});

test('both 2.00 and 3.00 always return the closest eligible single or combination',()=>{
 const make=(id,odds,p=.75)=>({fixture:{...nbaFixture,id},odds,p,offerKickoff:kickoff,fetchedAt:date});
 const one=make('single',3.04);
 assert.equal(ctx.nbcBuild([one],3,now).odds,3.04);
 assert.equal(ctx.nbcBuild([one],2,now).odds,3.04);
 assert.equal(ctx.nbcBuild([one],2,now).nearTarget,false);
 assert.equal(ctx.nbcBuild([one],3,now).nearTarget,true);
 const rows=[make('a',1.5),make('a',2.4),make('b',2),make('c',1.2)];
 assert.equal(ctx.nbcBuild(rows,2,now).odds,2);
 const three=ctx.nbcBuild(rows,3,now);
 assert.equal(three.odds,3);
 assert.equal(new Set(three.legs.map(x=>x.fixture.id)).size,three.legs.length);
 assert.equal(ctx.nbcBuild([],2,now),null);
 assert.equal(ctx.nbcBuild([],3,now),null);
 const onlyLow=[make('a',1.1),make('b',1.1)];
 assert.ok(Math.abs(ctx.nbcBuild(onlyLow,3,now).odds-1.21)<1e-10);
 assert.equal(ctx.nbcBuild(onlyLow,3,now).nearTarget,false);
 const onlySame=[make('a',1.5),make('a',2)];
 assert.equal(ctx.nbcBuild(onlySame,3,now).odds,2);
 const low=Array.from({length:12},(_,i)=>make('low-'+i,1.1));
 assert.equal(ctx.nbcBuild(low,3,now).legs.length,12);
});
test('10 to 100 percent thresholds are enforced without rounding missing observations',()=>{
 const quote=nbaQuote('PTS',20);
 const sparse={...nbaData,teams:[{...nbaData.teams[0],players:[{...nbaData.teams[0].players[0],history:Array.from({length:10},(_,i)=>nbaRow(i===0?20:0,0))}]}]};
 assert.equal(ctx.nbcCollect(sparse,offer([quote]),10,.1,now).verified.length,1);
 assert.equal(ctx.nbcCollect(sparse,offer([quote]),10,.2,now).verified.length,0);
 assert.equal(ctx.nbcCollect(sparse,offer([quote]),10,1,now).verified.length,0);
 const q=fbQuote('player:goals','over',.5,{player:'Player',teamSide:'1'});
 const varied={...fbData,players:{teams:[{...fbData.players.teams[0],players:[{...fbData.players.teams[0].players[0],history:Array.from({length:10},(_,i)=>({stats:{goals:i===0?1:0}}))}]}]}};
 assert.equal(ctx.fcCollect(varied,offer([q]),10,.1,now).length,1);
 assert.equal(ctx.fcCollect(varied,offer([q]),10,.2,now).length,0);
});
test('advanced sample filters respect venue, minimum minutes and data coverage',()=>{
 const rows=Array.from({length:10},(_,i)=>({venue:i%2?'A':'H',date:'2026-12-01',stats:{MIN:i===0?8:30,PTS:i===2?null:21}}));
 const hit=r=>({value:r.stats.PTS,hit:r.stats.PTS==null?null:r.stats.PTS>=20});
 assert.equal(ctx.ctSample(rows,5,hit,{venue:'H',minutes:20,coverage:100},true,'home'),null);
 const sample=ctx.ctSample(rows,5,hit,{venue:'same',minutes:20,coverage:100},true,'away');
 assert.equal(sample.hits,5);assert.equal(sample.n,5);assert.equal(sample.observations[0].minutes,30);
 assert.equal(ctx.ctSample(rows,10,hit,{venue:'all',minutes:0,coverage:100},true),null);
 const partial=ctx.ctSample(rows,10,hit,{venue:'all',minutes:0,coverage:80},true);
 assert.equal(partial.n,9);assert.equal(partial.hits,9);assert.equal(partial.observations[2].hit,null);
});
test('settlement requires exact finished fixture and observed player stat',()=>{
 const r={sport:'nba',fixture:{id:'1',homeId:'h',awayId:'a'},teamId:'h',playerId:'p',stat:'PTS',side:'over',threshold:20};
 const out={fixture:{...nbaFixture,finished:true},summaryAvailable:true,players:{h:{p:{stats:{PTS:20}}}}};
 assert.equal(ctx.ctSettle(r,out).status,'won');
 assert.equal(ctx.ctSettle({...r,threshold:21},out).status,'lost');
 assert.equal(ctx.ctSettle({...r,playerId:'absent'},out),null);
 assert.equal(ctx.ctSettle(r,{...out,fixture:{...out.fixture,finished:false}}),null);
 assert.equal(ctx.ctSettle(r,{...out,fixture:{...out.fixture,homeId:'other'}}),null);
 const fb={sport:'football',fixture:{id:'2',homeId:'h',awayId:'a'},market:'goals2',side:'over',threshold:1.5};
 const result={fixture:{...fbFixture,finished:true,score:[3,1],ht:[1,0]},summaryAvailable:true,stats:{}};
 assert.equal(ctx.ctSettle(fb,result).status,'won');
 assert.equal(ctx.ctSettle(fb,{...result,fixture:{...result.fixture,ht:null}}),null);
});
test('threshold summary counts all verified lines, not just displayed coupon legs',()=>{
 const make=(id,hits,n=10)=>({fixture:{...nbaFixture,id},hits,n});
 const rows=[make('a',6),make('a',7),make('b',8),make('c',9),make('d',10),make('e',2,3)];
 const counts=ctx.ctHitSummary(rows,.6);
 assert.deepEqual(Array.from(counts,t=>[t.pct,t.count,t.matches]),[[10,6,5],[20,6,5],[30,6,5],[40,6,5],[50,6,5],[60,6,5],[70,4,4],[80,3,3],[90,2,2],[100,1,1]]);
 assert.equal(ctx.ctPass(make('x',2,3),.7),false);
});
test('prefer higher hit-rate tiers when a target is achievable, preserve target fallback',()=>{
 const make=(id,odds,hits)=>({fixture:{...nbaFixture,id},odds,hits,n:10,p:(hits+1)/12,offerKickoff:kickoff,fetchedAt:date});
 const rows=[make('a',2,6),make('a',1.98,9),make('b',3,6),make('b',3.09,8)];
 assert.equal(ctx.nbcBuildPreferred(rows,2,now,.6).legs[0].hits,9);
 assert.equal(ctx.nbcBuildPreferred(rows,3,now,.6).legs[0].hits,8);
 assert.equal(ctx.nbcBuildPreferred(rows,3,now,.9).legs[0].hits,9);
 const long=[make('a',6,6),make('b',6,6),make('c',6,6),make('a',5,7),make('b',5,7),make('c',4,7)];
 const enough=ctx.nbcBuildPreferred(long,100,now,.6);
 assert.equal(enough.reached,true);assert.ok(enough.legs.every(c=>c.hits===7));assert.equal(enough.odds,100);
 const short=ctx.nbcBuildPreferred(rows,100,now,.6);
 assert.equal(short.reached,false);assert.equal(short.odds,2*3.09);
 const stricter=ctx.nbcBuildPreferred(rows,100,now,.8);
 assert.ok(stricter.legs.every(c=>c.hits>=8));
 assert.equal(ctx.nbcBuildPreferred(rows,100,now,1),null);
});

test('every threshold stays available after selecting a different minimum',()=>{
 const rows=[{fixture:nbaFixture,hits:6,n:10},{fixture:fbFixture,hits:7,n:10}];
 for(const selected of [.1,.6,.7,.9,1]){
  const panel=ctx.ctHitPanel(rows,selected,false);
  const buttons=Array.from(panel.matchAll(/data-ct-hit="(\d+)" aria-pressed="(true|false)"/g),m=>[Number(m[1]),m[2]]);
  assert.deepEqual(buttons.map(b=>b[0]),[10,20,30,40,50,60,70,80,90,100]);
  assert.deepEqual(buttons.filter(b=>b[1]==='true'),[[Math.round(selected*100),'true']]);
  assert.ok(panel.includes('data-ct-hit="60"'));
 }
});
