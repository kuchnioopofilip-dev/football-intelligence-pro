const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({$:()=>null,document:{addEventListener(){}},esc:s=>String(s)});
for(const name of ['coupon_tools.js','nba_coupons.js','football_coupons.js'])vm.runInContext(fs.readFileSync(name,'utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
test('reject changed date, teams, league or kickoff even if the fixture ID matches',()=>{
 assert.equal(run("(()=>{const a={id:1,date:'2026-12-30',homeId:'h',awayId:'a',leagueId:'eurocup',kickoff:100};return [{...a},{...a,homeId:'a'},{...a,date:'2026-12-31'},{...a,leagueId:'euroleague'},{...a,kickoff:200}].every((b,i)=>ctFixtureSame(a,b)===(i===0))})()"),true)
});
test('unknown recent appearance must not be replaced by an older successful match',()=>{
 const x=run("(()=>{const games=Array.from({length:12},(_,i)=>({id:i,venue:i===3?'A':'H',playerBoxComplete:i!==3})),players=games.filter(r=>r.id!==3).map(r=>({...r,stats:{PTS:20,MIN:30}}));const safe=ctSafePlayerHistory(players,games,ctDefault,'home');return [safe.length,ctSample(safe,10,r=>({value:r.stats.PTS,hit:true}),ctDefault,true,'home'),ctSafePlayerHistory(players,games,{...ctDefault,venue:'H'},'home').length]})()");
 assert.equal(x[0],3);assert.equal(x[1],null);assert.equal(x[2],11);
});
test('football 11.5 corners sums BOTH teams per historical game and both histories must qualify',()=>{
 assert.equal(run("fcTeamHit({own:{'Corner Kicks':7},opp:{'Corner Kicks':5}},{market:'corners',line:11.5,side:'over'},'home')"),true);
 assert.equal(run("fcTeamHit({own:{'Corner Kicks':7},opp:{'Corner Kicks':4}},{market:'corners',line:11.5,side:'over'},'away')"),false);
 assert.equal(run("fcTeamHit({own:{'Corner Kicks':12},opp:{}},{market:'corners',line:11.5,side:'over'},'home')"),null);
});
