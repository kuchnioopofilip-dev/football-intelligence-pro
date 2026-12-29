const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({$:()=>null,document:{addEventListener(){}},esc:s=>String(s)});
for(const name of ['coupon_tools.js','nba_coupons.js'])vm.runInContext(fs.readFileSync(name,'utf8'),ctx);
const now=Date.parse('2026-12-29T12:00:00Z');
const fixture={id:'eb-E2026-195',leagueId:'euroleague',date:'2026-12-29',time:'21:00',home:'Real Madrid',away:'Dubai',homeId:'MAD',awayId:'DUB',kickoff:now/1000+3600,state:'pre',finished:false};
const analysis={fixture,teams:[{id:'MAD',name:'Real Madrid',rosterAvailable:true,history:[{date:'2026-12-20',opponent:'Team A',venue:'H',pf:80,pa:70}],players:[{id:'P1',name:'DOE, JOHN',inRoster:true,history:Array.from({length:10},(_,i)=>({stats:{PTS:i<7?12:5}}))}]}]};
const offer={matched:true,live:false,offerKickoff:fixture.kickoff,fetchedAt:new Date(now).toISOString(),quotes:[{player:'John Doe',teamSide:'1',stat:'PTS',threshold:10,price:1.75,market:'points',selection:'10+'}]};
Object.assign(ctx,{fixture,analysis,offer,now});
const run=code=>vm.runInContext(code,ctx);
test('basketball endpoints route NBA and each European competition separately',()=>{
 assert.equal(run("nbcEndpoint(nbcLeague(fixture),'coupon-history')"),'eurobasket/coupon-history');
 assert.equal(run("nbcEndpoint('nba','fixtures')"),'nba/fixtures');
 assert.equal(run("nbcParams(fixture).league"),'euroleague');
 assert.equal(run("nbcParams({...fixture,leagueId:'eurocup'}).league"),'eurocup');
});
test('European official appearances use the same inclusive filters and exact player identity',()=>{
 assert.equal(run('nbcCollect(analysis,offer,10,.7,now).verified.length'),1);
 assert.equal(run('nbcCollect(analysis,offer,10,.8,now).verified.length'),0);
 assert.equal(run('ctPassOdds(nbcCollect(analysis,offer,10,.7,now).verified[0],1.8)'),false);
 assert.equal(run('nbcCollect(analysis,offer,10,.7,fixture.kickoff*1000).verified.length'),0);
});
test('European match form is visible without player odds; missing samples are identified',()=>{
 const html=run('nbcEuroForm([fixture],()=>({analysis}),10,ctDefault)');
 assert.match(html,/Euroliga/);assert.match(html,/Wygrane: 1\/1/);assert.match(html,/Niepełna próba/);
});
test('European tracker uses official player stats and exact match identity',()=>{
 assert.equal(run("ctSettle({sport:'nba',fixture,playerId:'P1',teamId:'MAD',stat:'PTS',side:'over',threshold:10},{fixture:{...fixture,finished:true},summaryAvailable:true,players:{MAD:{P1:{stats:{PTS:12}}}}}).status"),'won');
});
