
/* Prospective evaluation only: one archived pre-kickoff snapshot per match/model. */
const bt=$('backtest');
bt.innerHTML='<div class="card"><h2>Skuteczność prognoz</h2><p class="muted">Ocena wyłącznie zapisanych przed meczem prognoz oraz potwierdzonych wyników ESPN. Nie przeliczamy historii po poznaniu wyniku. Na razie archiwum tego urządzenia.</p><div class="grid"><div><label>Liga</label><select id="btLeague"><option value="all">Wszystkie ligi</option></select></div><div><label>Model</label><select id="btModel"><option value="basic">Automatyczny – bramkowy</option><option value="detailed">Szczegółowy – analiza meczu</option></select></div><div><label>Rynek</label><select id="btMarket"><option value="1x2">1X2</option><option value="htft">HT/FT</option><option value="ht">1X2 do przerwy</option><option value="btts">BTTS</option><option value="over05">Over 0,5</option><option value="over15">Over 1,5</option><option value="over25">Over 2,5</option><option value="over35">Over 3,5</option></select></div><div><label>Od daty (opcjonalnie)</label><input id="btFrom" type="date"></div><div><label>Do daty (opcjonalnie)</label><input id="btTo" type="date"></div></div><div class="actions"><button id="btRefresh" class="primary">Przelicz archiwum</button></div><p id="btStatus" role="status" class="muted"></p></div><div id="btOutput"></div>';
for(const [id,n] of Object.entries(espnLeagues))$('btLeague').add(new Option(n,id));
function btOutcome(s,f,market){
    if(!Array.isArray(f.score)||f.score.length!==2||!f.score.every(x=>Number.isInteger(x)&&x>=0))return null;
    const final=archiveResult(f.score),g=f.score[0]+f.score[1];
    let probs,actual,keys;
    if(market==='1x2'){probs=s.oneXTwo;actual=final;keys=['1','X','2'];}
    else if(market==='htft'||market==='ht'){
        if(!Array.isArray(f.ht)||f.ht.length!==2||!f.ht.every((x,i)=>Number.isInteger(x)&&x>=0&&x<=f.score[i]))return null;
        const ht=archiveResult(f.ht);
        probs=s.halves?.[market];actual=market==='ht'?ht:ht+'/'+final;
        keys=market==='ht'?['1','X','2']:['1','X','2'].flatMap(a=>['1','X','2'].map(b=>a+'/'+b));
    }else{
        const line=({over05:.5,over15:1.5,over25:2.5,over35:3.5})[market];
        const p=market==='btts'?s.btts:s.totals?.[line];
        if(!Number.isFinite(p))return null;
        probs={'Tak':p,'Nie':1-p};keys=['Tak','Nie'];
        actual=(market==='btts'?f.score.every(x=>x>0):g>line)?'Tak':'Nie';
    }
    if(!probs||!keys.every(k=>Number.isFinite(probs[k])&&probs[k]>=-1e-8&&probs[k]<=1+1e-8))return null;
    const sum=keys.reduce((a,k)=>a+probs[k],0);if(Math.abs(sum-1)>1e-5)return null;
    const pr=Object.fromEntries(keys.map(k=>[k,Math.max(0,Math.min(1,probs[k]))]));
    const best=keys.reduce((a,k)=>pr[k]>pr[a]?k:a,keys[0]);
    const brier=keys.reduce((a,k)=>a+(pr[k]-(k===actual?1:0))**2,0);
    return {keys,pr,actual,best,confidence:pr[best],correct:best===actual,brier,logloss:-Math.log(Math.max(1e-15,pr[actual]))};
}
async function btRender(){
    const out=$('btOutput');out.replaceChildren();$('btStatus').textContent='Odczyt archiwum…';
    try{
        const records=await archiveAll(),league=$('btLeague').value,kind=$('btModel').value,market=$('btMarket').value,from=$('btFrom').value,to=$('btTo').value;
        if(from&&to&&from>to)throw Error('Data początkowa jest późniejsza niż końcowa.');
        const relevant=records.filter(r=>r.fixture&&(league==='all'||r.leagueId===league)&&(!from||r.fixture.date>=from)&&(!to||r.fixture.date<=to));
        let waiting=0,missing=0;
        const rows=[];
        for(const r of relevant){
            const f=r.fixture,s=r[kind];
            if(!f.finished){waiting++;continue;}
            if(!archiveEligible(s,f)){missing++;continue;}
            const score=btOutcome(s,f,market);if(!score){missing++;continue;}
            rows.push({f,s,...score});
        }
        const n=rows.length;
        $('btStatus').textContent=n+' rozliczonych • '+waiting+' bez potwierdzonego końca • '+missing+' zakończonych bez odpowiedniej prognozy lub danych.';
        if(!n){out.innerHTML='<div class="card"><p>Brak rozliczonych prognoz dla wybranych filtrów. Najpierw zapisz predykcje przed meczami, a później pobierz wyniki w archiwum.</p></div>';return;}
        const mean=(fn)=>rows.reduce((s,r)=>s+fn(r),0)/n;
        const hit=mean(r=>Number(r.correct)),avg=mean(r=>r.confidence),br=mean(r=>r.brier),ll=mean(r=>r.logloss);
        const bins=Array.from({length:10},(_,i)=>({lo:i/10,hi:(i+1)/10,rows:[]}));
        for(const r of rows)bins[Math.min(9,Math.floor(r.confidence*10))].rows.push(r);
        const ci=(wins,n)=>{const p=wins/n,z=1.96,d=1+z*z/n,mid=(p+z*z/(2*n))/d,half=z*Math.sqrt((p*(1-p)+z*z/(4*n))/n)/d;return [Math.max(0,mid-half),Math.min(1,mid+half)];};
        const [low,high]=ci(rows.filter(r=>r.correct).length,n);
        let html='<div class="card"><h3>Wyniki zapisanych predykcji</h3><div class="grid">'+metric('Rozliczone',String(n))+metric('Trafność najwyższej szansy',pct(hit))+metric('Średnia prognozowana szansa',pct(avg))+metric('Brier (mniej = lepiej)',fmt(br))+metric('Log loss (mniej = lepiej)',fmt(ll))+'</div><p class="muted">95% przedział Wilsona dla trafności: '+pct(low)+' – '+pct(high)+'. '+(n<50?'Mała próba; nie wyciągaj mocnych wniosków. ':'')+'Brier to suma kwadratów błędów dla wszystkich klas (0–2); porównuj tylko ten sam rynek. Log loss ogranicza logarytm zera do 10⁻¹⁵.</p></div>';
        html+='<div class="card"><h3>Kalibracja najwyższego prawdopodobieństwa</h3><div class="tablewrap"><table><tr><th>Przedział</th><th>n</th><th>Średnia prognoza</th><th>Rzeczywista trafność</th><th>Różnica</th></tr>'+bins.filter(b=>b.rows.length).map(b=>{
            const k=b.rows.length,p=b.rows.reduce((s,r)=>s+r.confidence,0)/k,a=b.rows.filter(r=>r.correct).length/k;
            return '<tr><td>'+Math.round(b.lo*100)+'–'+Math.round(b.hi*100)+'%</td><td>'+k+'</td><td>'+pct(p)+'</td><td>'+pct(a)+'</td><td>'+((a-p)*100).toLocaleString('pl-PL',{maximumFractionDigits:1})+' pp</td></tr>';
        }).join('')+'</table></div><p class="muted">Dobra kalibracja: prognozowane 70% powinno trafiać około 70% w dużej próbie. To nie jest pomiar zysku ani gwarancja.</p></div>';
        html+='<div class="card"><h3>Rozliczone mecze</h3><div class="tablewrap"><table><tr><th>Mecz</th><th>Najwyższa szansa</th><th>Rzeczywiste zdarzenie</th><th>Szansa rzeczywistego</th><th>Trafienie</th></tr>'+rows.sort((a,b)=>b.f.kickoff-a.f.kickoff).slice(0,200).map(r=>'<tr><td>'+esc(r.f.date)+' • '+esc(r.f.home)+' – '+esc(r.f.away)+'</td><td>'+esc(r.best)+' ('+pct(r.confidence)+')</td><td>'+esc(r.actual)+'</td><td>'+pct(r.pr[r.actual])+'</td><td>'+(r.correct?'Tak':'Nie')+'</td></tr>').join('')+'</table></div><p class="muted">Do 200 najnowszych meczów; podsumowanie obejmuje całą wybraną próbę.</p></div>';
        out.innerHTML=html;
    }catch(e){$('btStatus').textContent='Nie udało się przeliczyć: '+e.message;}
}
for(const id of ['btLeague','btModel','btMarket','btFrom','btTo'])$(id).onchange=btRender;
$('btRefresh').onclick=btRender;
document.querySelector('[data-tab="backtest"]').addEventListener('click',btRender);
