/* Run with node --test tests/coupons.test.js. No network or provider account needed. */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ctx=vm.createContext({esc:s=>String(s),$:()=>null,archiveDateShift:(day,offset)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10)},sbName:s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()});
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
 const result=ctx.nbcBuild([...base,started],3,now);
 assert.equal(result.legs.length,1);
 assert.equal(result.odds,2);
 assert.equal(result.nearTarget,false);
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
test('exact selected minimum is honored for every target, not silently raised',()=>{
 const make=(id,odds,hits)=>({fixture:{...nbaFixture,id},odds,hits,n:10,p:(hits+1)/12,offerKickoff:kickoff,fetchedAt:date});
 const rows=[make('a',2,6),make('a',1.98,9),make('b',3,6),make('b',3.09,8),make('x',100,5)];
 assert.equal(ctx.nbcBuildFiltered(rows,2,now,.6).legs[0].hits,6);
 assert.equal(ctx.nbcBuildFiltered(rows,3,now,.6).legs[0].hits,6);
 assert.equal(ctx.nbcBuildFiltered(rows,2,now,.8).odds,1.98);
 assert.equal(ctx.nbcBuildFiltered(rows,3,now,.8).odds,3.09);
 assert.equal(ctx.nbcBuildFiltered(rows,2,now,1),null);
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

test('multi-day selection deduplicates future fixtures and preserves their real date',()=>{
 assert.deepEqual(Array.from(ctx.nbcDateRange('2026-12-23',3,'2026-12-22')),['2026-12-23','2026-12-24','2026-12-25']);
 assert.deepEqual(Array.from(ctx.nbcDateRange('2026-12-28',7,'2026-12-22')),['2026-12-28','2026-12-29']);
 assert.equal(ctx.nbcDateRange('2026-12-21',3,'2026-12-22').length,0);
 const a={...nbaFixture,date:'2026-12-23'},b={...nbaFixture,id:'2',date:'2026-12-24',kickoff:kickoff+86400};
 const c={...a,id:'3',kickoff:now/1000-1};
 const rows=ctx.nbcUniqueFixtures([{date:a.date,matches:[a,a,c,b]},{date:b.date,matches:[b]}],now);
 assert.deepEqual(Array.from(rows,r=>r.id),['1','2']);
});
test('new NBA markets use actual observed complete-game stats and binary milestones',()=>{
 const stats={FTMade:3,FTAttempted:4,'2PTMade':5,'2PTAttempted':7,DD:1,TD:0};
 const data={...nbaData,teams:[{...nbaData.teams[0],players:[{...nbaData.teams[0].players[0],history:Array.from({length:5},()=>({stats}))}]}]};
 const qs=[nbaQuote('FTMade',3),nbaQuote('FTAttempted',4),nbaQuote('2PTMade',5),nbaQuote('2PTAttempted',7),nbaQuote('DD',1),{...nbaQuote('TD',0),direction:'under'}];
 const rows=ctx.nbcCollect(data,offer(qs),5,1,now).verified;
 assert.equal(rows.length,6);assert.ok(rows.every(r=>r.hits===5));assert.equal(ctx.nbcLegName(rows.at(-1)),'triple-double — nie');
});

test('all available lines are ranked from 100% down to the selected minimum in both sports',()=>{
 const make=(id,odds,hits,n=10)=>({fixture:{...nbaFixture,id},odds,hits,n,p:(hits+1)/(n+2),player:'Player',stat:'PTS',threshold:10,offerKickoff:kickoff,fetchedAt:date});
 const rows=[make('a',3,6),make('a',2,7),make('a',1.5,9),make('b',3,6),make('b',2,8),make('c',3,6),make('c',2,7),make('c',1.5,10),make('low',100,5),{...make('expired',99,10),fetchedAt:new Date(now-181000).toISOString()}];
 const all=ctx.nbcAllEligible(rows,.6,now);assert.equal(all.length,8);
 assert.deepEqual(Array.from(all,c=>c.hits),[10,9,8,7,7,6,6,6]);
 assert.equal(ctx.nbcAllEligible(rows,.7,now).length,5);
 assert.equal(ctx.nbcAllEligible(rows,1,now).length,1);
 assert.ok(ctx.nbcAllLinesSummary(all,.6).includes('Wszystkie typy od 60% (8)'));
 assert.ok(ctx.nbcAllLinesSummary(all,.6,'fc').includes('fcAllLinesRows'));
 assert.equal(ctx.nbcAllEligible([make('a',1.5,2,3),make('b',2,7,10)],.6,now)[0].hits,7);
});
test('ranked list is immediately visible, paginated and strictly respects the selected cutoff',()=>{
 const make=(id,hits)=>({fixture:{...nbaFixture,id},odds:2,hits,n:10,player:'Player '+id,stat:'PTS',threshold:10,offerKickoff:kickoff,fetchedAt:date});
 const rows=ctx.nbcAllEligible(Array.from({length:52},(_,i)=>make(i,i<50?10-Math.floor(i/10):5)),.6,now);
 const box={html:'',insertAdjacentHTML(pos,html){this.html+=html;}},button={hidden:true,textContent:''};
 const oldDollar=ctx.$;ctx.$=id=>id==='nbcAllLinesRows'?box:id==='nbcAllMore'?button:null;ctx.esc=x=>String(x);
 try{
  let shown=ctx.nbcRankPage(rows,0,.6,now);
  assert.equal(shown,40);assert.equal(button.hidden,false);assert.equal(button.textContent,'Pokaż kolejne (10)');
  assert.ok(box.html.indexOf('100%</b>')<box.html.indexOf('70%</b>'));assert.ok(!box.html.includes('60%</b>'));
  shown=ctx.nbcRankPage(rows,shown,.6,now);
  assert.equal(shown,50);assert.equal(button.hidden,true);assert.ok(box.html.includes('60%</b>'));assert.ok(!box.html.includes('50%</b>'));
 }finally{ctx.$=oldDollar;}
});
test('NBA expiration keeps the historical ranking but never feeds stale quotes to coupons',()=>{
 const row={...ctx.nbcCollect(nbaData,offer([nbaQuote('PTS',20)]),5,.6,now).verified[0]};
 const expired=now+181000;
 assert.equal(ctx.nbcAllEligible([row],.6,expired,true).length,1);
 assert.equal(ctx.nbcAllEligible([row],.6,expired).length,0);
 assert.equal(ctx.nbcBuild([row],2,expired),null);
 assert.equal(ctx.nbcFresh({...row,unconfirmed:true},now),false);
 assert.equal(ctx.nbcAllEligible([{...row,unconfirmed:true}],.6,now,true).length,1);
 assert.equal(ctx.nbcAllEligible([row],.7,expired,true).length,0);
 assert.equal(ctx.nbcAllEligible([row],.6,kickoff*1000,true).length,0);
 const box={html:'',insertAdjacentHTML(pos,html){this.html+=html;}},button={hidden:true,textContent:''};
 const oldDollar=ctx.$;ctx.$=id=>id==='nbcAllLinesRows'?box:id==='nbcAllMore'?button:null;ctx.esc=x=>String(x);
 try{ctx.nbcRankPage([row],0,.6,expired,'nbc',true);assert.ok(box.html.includes('kurs nieaktualny'));assert.ok(box.html.includes('60%</b>'));}finally{ctx.$=oldDollar;}
});
test('neither coupon screen renders the removed long coupon',()=>{
 for(const file of ['nba_coupons.js','football_coupons.js']){
  const code=fs.readFileSync(file,'utf8');
  assert.ok(!code.includes('Tasiemka 100+'));
  assert.ok(!code.includes('v:100,title'));
  assert.ok(/nbcAllLinesSummary\((fresh|saved),config.hit/.test(code));
 }
});

test('ranking is a visible region, not an app-view section hidden by global CSS',()=>{
 for(const prefix of ['nbc','fc']){
  const html=ctx.nbcAllLinesSummary([],0.6,prefix);
  assert.match(html,/^<div class="nbc-all-lines" role="region"/);
  assert.ok(html.includes('id="'+prefix+'AllLines"'));
  assert.ok(html.endsWith('</div>'));
  assert.ok(ctx.nbcAllLinesJump([],prefix).includes('aria-controls="'+prefix+'AllLines"'));
 }
});

 test('ranking search spans the complete list, preserves order and supports Polish names and stat labels',()=>{
 const base={fixture:{...nbaFixture,home:'Łódź',away:'Away'},stat:'PTS',threshold:10,odds:2,n:10,hits:10,player:'Nikola Jokić'};
 const rows=[base,{...base,player:'Other',hits:9},{...base,player:'Nikola Jokić',hits:8,stat:'REB'}];
 assert.deepEqual(Array.from(ctx.nbcRankMatches(rows,'jokic punkty'),r=>r.hits),[10]);
 assert.deepEqual(Array.from(ctx.nbcRankMatches(rows,'lodz'),r=>r.hits),[10,9,8]);
 assert.equal(ctx.nbcRankMatches(rows,'unknown').length,0);
 assert.equal(ctx.nbcRankMatches(rows,''),rows);
 const football={...base,player:null,stat:'corners',label:'Powyżej 8,5 rzutów rożnych'};
 assert.equal(ctx.nbcRankMatches([football],'rożnych').length,1);
 });

test('sports Value uses smoothed history, net stake factor and the same three categories as football',()=>{
 const make=(odds,hits=6,extra={})=>({fixture:nbaFixture,odds,hits,n:10,offerKickoff:kickoff,fetchedAt:date,...extra});
 const config={hit:.6,minOdds:1.5},options={factor:.88,band:.005,minPositive:0};
 const neutral=12/(7*.88),positive=make(2.5),negative=make(1.5);
 const m=ctx.ctValueMetrics(positive,.88);
 assert.ok(Math.abs(m.p-7/12)<1e-12);assert.ok(Math.abs(m.net-(7/12*2.5*.88-1))<1e-12);assert.ok(Math.abs(m.breakEven-neutral)<1e-12);
 const rows=[positive,make(neutral),negative,make(4,5),make(1.49),make(5,6,{unconfirmed:true}),make(5,6,{fetchedAt:new Date(now-181000).toISOString()}),make(5,6,{fixture:{...nbaFixture,kickoff:now/1000-1}})];
 const result=ctx.ctValuePartition(rows,now,config,options);
 assert.equal(result.positive.length,1);assert.equal(result.neutral.length,1);assert.equal(result.negative.length,1);
 const stricter=ctx.ctValuePartition(rows,now,config,{...options,minPositive:.4});
 assert.equal(stricter.positive.length,0);assert.equal(stricter.neutral.length,1);assert.equal(stricter.negative.length,1);
 assert.equal(ctx.ctValuePartition(rows,now,{...config,hit:.7},options).positive.length,0);
 assert.ok(ctx.ctValueMetrics(make(2,10),1).p<1);
});
