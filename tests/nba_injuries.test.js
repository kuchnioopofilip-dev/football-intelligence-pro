const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('nba.js','utf8');
function context(report){
 const fields={nbaPeriod:{value:'FT'},nbaTotal:{value:''},nbaSpread:{value:''},nbaHomeLine:{value:''},nbaAwayLine:{value:''},nbaPrediction:{innerHTML:''}};
 const H=Array.from({length:10},(_,i)=>({pf:115+i,pa:110-i}));
 const A=Array.from({length:10},(_,i)=>({pf:110+i,pa:115-i}));
 const ctx=vm.createContext({fields,nbaData:{teams:[{history:H},{history:A}],injuryReport:report},
  $:id=>fields[id],pct:p=>(p*100).toFixed(2)+'%',metric:(label,value)=>label+': '+value+'\n',pair:(label,value)=>label+': '+value+'\n',esc:String});
 vm.runInContext(source.slice(source.indexOf('const nbaNum='),source.indexOf('function nbaClear'))+source.slice(source.indexOf('const nbaInjuryStamp='),source.indexOf('Object.assign(nbaLabels')),ctx);
 return ctx;
}
test('NBA injury correction moves win chance in right direction and shows baseline',()=>{
 const ctx=context({available:true,marginDelta:-4,partial:true});
 const r=vm.runInContext('const model=nbaScope(nbaData.teams[0].history,nbaData.teams[1].history,"FT").margin; ({base:nbaWinChances(model),corr:nbaWinChances({...model,mean:model.mean-4})})',ctx);
 assert(r.corr.home<r.base.home);
 assert(Math.abs(r.corr.home+r.corr.away-1)<1e-10);
 vm.runInContext('nbaPrediction(true)',ctx);
 assert.match(ctx.fields.nbaPrediction.innerHTML,/Wygrana gospodarzy · po korekcie/);
 assert.doesNotMatch(ctx.fields.nbaPrediction.innerHTML,/przed korektą|Zmiana szansy gospodarzy|Oczekiwana przewaga gospodarzy \(model bazowy\)/);
 assert.match(ctx.fields.nbaPrediction.innerHTML,/Oczekiwana przewaga po korekcie/);
 assert.match(ctx.fields.nbaPrediction.innerHTML,/częściowa korekta/);
});
test('unavailable report leaves base probabilities and period models unchanged',()=>{
 const ctx=context({available:false,reason:'Raport niedostępny.'});
 vm.runInContext('nbaPrediction(true)',ctx);
 assert.match(ctx.fields.nbaPrediction.innerHTML,/model bazowy/);
 assert.doesNotMatch(ctx.fields.nbaPrediction.innerHTML,/po korekcie/);
 assert.match(ctx.fields.nbaPrediction.innerHTML,/Raport niedostępny/);
});
