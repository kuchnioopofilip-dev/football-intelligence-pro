const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const store=new Map(),ctx=vm.createContext({$:()=>null,document:{readyState:'loading',addEventListener(){}},esc:s=>String(s),localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)}});
for(const name of ['coupon_tools.js','nba_coupons.js','workspace_ui.js'])vm.runInContext(fs.readFileSync(name,'utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
test('daily report filters by match date, not settlement date, and counts only resolved outcomes',()=>{
 const r=run(`(()=>{const rows=[{fixture:{date:'2026-12-30',leagueId:'eurocup'},sport:'nba',stat:'PTS',status:'won',checkedAt:'2026-12-31'},{fixture:{date:'2026-12-30',leagueId:'eurocup'},sport:'nba',stat:'PTS',status:'pending'},{fixture:{date:'2026-12-30',leagueId:'nba'},sport:'nba',stat:'REB',status:'lost'},{fixture:{date:'2026-12-29',leagueId:'eng.1'},sport:'football',stat:'goals',status:'won'}];return [ctReportCounts(ctReportRows(rows,'2026-12-30','nba','eurocup','PTS')),ctReportCounts(ctReportRows(rows,'2026-12-30')),ctReportCounts(ctReportRows(rows,''))]})()`);
 assert.deepEqual(JSON.parse(JSON.stringify(r)),[{won:1,lost:0,pending:1,rate:100},{won:1,lost:1,pending:1,rate:50},{won:2,lost:1,pending:1,rate:67}]);
});
test('favorites persist, toggle independently and reject malformed entries',()=>{
 const r=run(`(()=>{const a={prefix:'fc',kind:'team',id:'1',name:'Alpha'},b={prefix:'fc',kind:'team',id:'1',name:'Beta'},c={prefix:'nbc',kind:'league',id:'nba',name:'NBA'};return [fiFavoriteToggle(a).saved,fiFavoriteToggle(b).saved,fiFavoriteToggle(c).saved,fiFavoriteRead().length,fiFavoriteToggle(a).saved,fiFavoriteRead().map(x=>x.name).join('|'),fiFavoriteToggle({...a,prefix:'invalid'}).ok]})()`);
 assert.deepEqual(Array.from(r),[true,true,true,3,false,'Beta|NBA',false]);
});
test('scan status distinguishes stale odds, short history and incomplete player boxes',()=>{
 const r=run(`(()=>{const now=Date.now(),f={id:'1',date:'2026-12-30',kickoff:now/1000+3600,finished:false,state:'pre'},g={...f,id:'2'},h={...f,id:'3'},data=new Map([[f.id,{offer:{matched:true,offerKickoff:f.kickoff,fetchedAt:new Date(now-3000).toISOString()},analysis:{historyH:Array(10).fill({playerBoxComplete:true}),historyA:Array(10).fill({playerBoxComplete:false}),fiHistoryFetchedAt:new Date(now-1000).toISOString()}}],[g.id,{offer:{matched:true,offerKickoff:g.kickoff,fetchedAt:new Date(now-181000).toISOString()},analysis:{historyH:[{}],historyA:[{}]}}]]);return ctDataSummary([f,g,h],x=>data.get(x.id),10,now)})()`);
 assert.equal(r.total,3);assert.equal(r.fresh,1);assert.equal(r.histories,2);assert.equal(r.full,1);assert.equal(r.partialBoxes,1);assert.ok(r.lastHistory);
});
test('the prospective audit accepts a unique fresh line only, never expired or started',()=>{
 const r=run(`(()=>{const now=Date.now(),f={id:'f',home:'A',away:'B',homeId:'h',awayId:'a',date:'2026-12-30',leagueId:'eng.1',kickoff:now/1000+1800,finished:false,state:'pre'},c={fixture:f,stat:'goals',label:'Goals',side:'over',threshold:2.5,odds:2,hits:8,n:10,fetchedAt:new Date(now).toISOString(),offerKickoff:f.kickoff};return [ctRecord('football',[c],{}),ctRecord('football',[c],{}),ctRecord('football',[{...c,threshold:3.5,fetchedAt:new Date(now-181000).toISOString()}],{}),ctLoad().length]})()`);
 assert.deepEqual(Array.from(r),[1,0,0,1]);
});
