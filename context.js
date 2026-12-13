
/* Context is descriptive, not an unvalidated multiplier of match probabilities. */
function contextRender(){
    const out=$('contextOutput'),d=espnReport,c=d?.context;
    if(!c){out.textContent='Wybierz mecz i uruchom analizę.';return;}
    const rows=c.h2h||[],ref=c.referee,refs=c.refereeHistory||[];
    const f=d.fixture;
    const valid=(r,k)=>Number.isFinite(r.totals?.[k]);
    const avg=(r,k)=>{const a=r.filter(x=>valid(x,k));return {n:a.length,mean:a.length?a.reduce((s,x)=>s+x.totals[k],0)/a.length:null};};
    const show=x=>x.n?fmt(x.mean)+' (n='+x.n+')':'—';
    let html='<div class="card"><h2>Historia bezpośrednia H2H</h2><p class="muted">'+esc(f.home)+' – '+esc(f.away)+' • tylko wybrana liga/rozgrywki, ostatnie 365 dni przed analizowanym spotkaniem. Maksymalnie 10 meczów. Nie zastępuje prognozy.</p>';
    if(!rows.length)html+='<p>Brak wcześniejszych bezpośrednich spotkań w tym zakresie.</p>';
    else{
        let hw=0,aw=0,draw=0,g=0,btts=0;
        for(const r of rows){
            const x=r.fixture,s=x.score;if(!s)continue;
            const a=x.homeId===f.homeId?s[0]:s[1],b=x.homeId===f.homeId?s[1]:s[0];
            hw+=a>b?1:0;aw+=a<b?1:0;draw+=a===b?1:0;g+=a+b;btts+=a>0&&b>0?1:0;
        }
        html+='<div class="grid">'+metric('Wygrane '+esc(f.home),String(hw))+metric('Remisy',String(draw))+metric('Wygrane '+esc(f.away),String(aw))+metric('Średnia goli',fmt(g/rows.length))+metric('BTTS',pct(btts/rows.length))+'</div>';
        html+=pair('Średnia rożnych',show(avg(rows,'corners')))+pair('Średnia żółtych kartek',show(avg(rows,'yellow')))+pair('Średnia fauli',show(avg(rows,'fouls')));
        html+='<div class="tablewrap"><table><tr><th>Mecz</th><th>Wynik</th><th>Rożne</th><th>Żółte</th><th>Faule</th></tr>'+rows.map(r=>'<tr><td>'+esc(r.fixture.date)+'<br>'+esc(r.fixture.home)+' – '+esc(r.fixture.away)+'</td><td>'+esc(r.fixture.score?.join(':')||'—')+'</td>'+['corners','yellow','fouls'].map(k=>'<td>'+(valid(r,k)?r.totals[k]:'—')+'</td>').join('')+'</tr>').join('')+'</table></div>';
    }
    html+='</div><div class="card"><h2>Sędzia główny</h2><p class="muted">Tylko jednoznacznie oznaczony sędzia główny ESPN. Próba ograniczona do pobranych meczów historii obu drużyn i H2H, nie pełna kariera sędziego.</p>';
    if(!ref)html+='<p>ESPN nie podał jednoznacznie sędziego głównego dla wybranego meczu.</p>';
    else{
        html+='<h3>'+esc(ref.name)+'</h3><p class="muted">'+refs.length+' wcześniejszych meczów tego sędziego w próbie; rozpoznano sędziego w '+c.officialsKnown+' / '+c.summariesChecked+' pobranych podsumowań.</p>';
        html+='<div class="grid">'+[['yellow','Żółte kartki'],['red','Czerwone kartki'],['fouls','Faule'],['penalties','Przyznane rzuty karne']].map(([k,n])=>metric(n,show(avg(refs,k)))).join('')+'</div>';
        if(refs.length)html+='<div class="tablewrap"><table><tr><th>Mecz</th><th>Żółte</th><th>Czerwone</th><th>Faule</th><th>Karne</th></tr>'+refs.map(r=>'<tr><td>'+esc(r.fixture.date)+'<br>'+esc(r.fixture.home)+' – '+esc(r.fixture.away)+'</td>'+['yellow','red','fouls','penalties'].map(k=>'<td>'+(valid(r,k)?r.totals[k]:'—')+'</td>').join('')+'</tr>').join('')+'</table></div>';
        if(refs.length<5)html+='<p class="muted">Zbyt mała próba do wiarygodnej korekty prognoz. Brak danych nie oznacza zera.</p>';
    }
    html+='<p class="muted">Dane opisowe. Nie wpływają automatycznie na prawdopodobieństwa. Brakujące statystyki nie są uzupełniane.</p></div>';out.innerHTML=html;
}
document.querySelector('[data-tab="context"]').addEventListener('click',contextRender);
contextRender();
