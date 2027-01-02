const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const context=vm.createContext({Date,Math,JSON,console,espnLeagues:{'eng.1':'Premier League'}});
const read=(name,start,end)=>{let s=fs.readFileSync(name,'utf8');return s.slice(s.indexOf(start),s.indexOf(end));};
vm.runInContext(read('archive.js','function archiveKey','function archiveSnapshot')+'\n'+read('archive.js','function archiveResult','function archiveDetails')+'\n'+read('backtest.js','function btPrediction','function btSelection')+'\n'+read('backtest.js','function btGroups','async function btRefresh')+'\n'+read('backtest.js','function btRelevant','function btSummary')+'\n'+read('coupon_tools.js','function ctResultMatches','function ctSettle'),context);
const result=s=>JSON.parse(JSON.stringify(vm.runInContext(s,context)));
test('seven calendar matches but only three real forecasts are counted independently',()=>{
 const r=result(`(()=>{
  const f=i=>({id:i,leagueId:'eng.1',homeId:'h'+i,awayId:'a'+i,kickoff:1000,date:'2026-12-30',finished:true,score:i===1?[2,1]:[0,1]});
  const p={at:900,oneXTwo:{'1':.6,'X':.2,'2':.2}};
  const records=Array.from({length:7},(_,i)=>archiveMergeRecord(null,{fixture:f(i+1),leagueId:'eng.1'},i<3?p:null,'basic'));
  records[1].fixture.finished=false;
  records[0].detailed={...p,at:990,oneXTwo:{'1':.1,'X':.2,'2':.7}};
  const rows=records.map(r=>btClassify(r,'auto','1x2',2000));
  return {counts:btCounts(rows),states:rows.map(r=>r.state)};
 })()`);
 assert.deepEqual(r.counts,{n:7,won:1,lost:1,missing:4,predicted:3,pending:1,rate:.5});
 assert.deepEqual(r.states,['won','pending','lost','missing','missing','missing','missing']);
});
test('do not overwrite first snapshot or reinterpret a prediction when kickoff or teams change',()=>{
 const r=result(`(()=>{
  const f={id:1,leagueId:'eng.1',homeId:'h',awayId:'a',kickoff:1000,finished:false};
  const p={at:900,oneXTwo:{'1':.6,'X':.2,'2':.2}};
  const old=archiveMergeRecord(null,{fixture:f,leagueId:'eng.1'},p,'basic');
  const same=archiveMergeRecord(old,{fixture:f,leagueId:'eng.1'},{...p,at:950},'basic');
  const final=archiveMergeRecord(same,{fixture:{...f,finished:true,score:[1,0]},leagueId:'eng.1'},null,'basic');
  const moved=archiveMergeRecord(final,{fixture:{...f,kickoff:1200},leagueId:'eng.1'},null,'basic');
  const replaced=archiveMergeRecord(moved,{fixture:moved.fixture,leagueId:'eng.1'},{...p,at:1100},'basic');
  return [same.basic.at,btClassify(final,'auto','1x2').state,btClassify(moved,'auto','1x2').state,moved.fixture.finished,replaced.basic.at,archiveEligible({...p,at:1200},moved.fixture)];
 })()`);
 assert.deepEqual(r,[900,'won','missing',false,1100,false]);
});
test('result refresh includes a selected empty calendar group and batches due groups, not future matches',()=>{
 const r=result(`(()=>{
  const c={league:'eng.1',from:'2026-12-30',to:'2026-12-30'};
  const a={leagueId:'eng.1',fixture:{date:'2026-12-29',kickoff:1000,finished:false}},b={...a,fixture:{...a.fixture,kickoff:10000000}},d={...a,resultAttempt:19999999};
  return [btGroups([],c,true).map(g=>g.day),btGroups([a,b,d],c,false,20000000).map(g=>[g.day,g.records.length])];
 })()`);
 assert.deepEqual(r,[['2026-12-30'],[['2026-12-29',1]]]);
});
test('explain unresolved types and count unique fixtures separately',()=>{
 const r=result(`(()=>{
  const f={id:'1',homeId:'h',awayId:'a',date:'2026-12-30',kickoff:1000},r={sport:'football',fixture:f,playerId:'9',teamId:'h'};
  return [ctMatchCount([r,{...r,playerId:'10'},{...r,fixture:{...f,id:'2'}}]),ctPendingReason(r,null,0),ctPendingReason(r,{fixture:{...f,finished:true},summaryAvailable:true},20000000),ctResultMatches(r,{...f,kickoff:2000})];
 })()`);
 assert.deepEqual(r,[2,'Mecz jeszcze się nie rozpoczął.','Niepotwierdzony występ lub brak statystyki zawodnika.',false]);
});
