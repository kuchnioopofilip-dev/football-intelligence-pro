import os, json, base64, hmac, time, threading, re, math
from datetime import datetime, timezone, date, timedelta
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import Request, urlopen
from urllib.parse import urlparse, parse_qs, urlencode
from urllib.error import HTTPError, URLError
from zoneinfo import ZoneInfo
from concurrent.futures import ThreadPoolExecutor

PASSWORD=os.environ.get('APP_PASSWORD','')
WARSAW=ZoneInfo('Europe/Warsaw')
LOCK=threading.Lock()
CACHE={}
ESPN_LEAGUES={
 'eng.1':('Anglia','Premier League'),'eng.2':('Anglia','Championship'),
 'esp.1':('Hiszpania','La Liga'),'ger.1':('Niemcy','Bundesliga'),
 'ita.1':('Włochy','Serie A'),'fra.1':('Francja','Ligue 1'),
 'ned.1':('Holandia','Eredivisie'),'por.1':('Portugalia','Primeira Liga'),
 'pol.1':('Polska','Ekstraklasa'),'uefa.champions':('Europa','Liga Mistrzów'),
 'uefa.europa':('Europa','Liga Europy'),'uefa.europa.conf':('Europa','Liga Konferencji')
}
class DataError(Exception): pass

def espn(league,endpoint,**params):
    if league not in ESPN_LEAGUES: raise DataError('Nieobsługiwana liga ESPN.')
    if endpoint not in ('scoreboard','summary'): raise ValueError()
    url='https://site.api.espn.com/apis/site/v2/sports/soccer/'+league+'/'+endpoint+'?'+urlencode(params)
    now=time.time()
    with LOCK:
        item=CACHE.get(url)
        if item and now-item[0]<(86400 if endpoint=='summary' else 300): return item[1]
    try:
        with urlopen(Request(url,headers={'Accept':'application/json'}),timeout=10) as response:
            data=json.load(response)
    except HTTPError as e:
        raise DataError(f'ESPN: HTTP {e.code}. Źródło odmówiło odpowiedzi lub jest niedostępne.') from None
    except (URLError,TimeoutError,ValueError):
        raise DataError('ESPN: brak prawidłowej odpowiedzi źródła.') from None
    if not isinstance(data,dict): raise DataError('ESPN: nieoczekiwany format danych.')
    with LOCK:
        if len(CACHE)>1500: CACHE.clear()
        CACHE[url]=(now,data)
    return data

def numeric(value):
    if value is None or isinstance(value, bool):
        return None

    try:
        n = float(value)
        return n if 0 <= n <= 500 else None
    except (ValueError, TypeError):
        return None


def finished(f):
    return (
        f['fixture']['status']['short'] == 'FT'
        and all(
            isinstance(f['goals'].get(k), int)
            and f['goals'][k] >= 0
            for k in ('home', 'away')
        )
    )


def fixture_info(f):
    return {
        'id': f['fixture']['id'],
        'date': datetime.fromtimestamp(f['fixture']['timestamp'],WARSAW).date().isoformat(),
        'time': datetime.fromtimestamp(f['fixture']['timestamp'],WARSAW).strftime('%H:%M'),
        'kickoff': f['fixture']['timestamp'],
        'finished': finished(f),
        'score': [f['goals']['home'],f['goals']['away']] if finished(f) else None,
        'ht': [f['halves']['home'][0],f['halves']['away'][0]] if finished(f) and set(f.get('halves',{}))=={'home','away'} else None,
        'status': f['fixture']['status'].get('name',''),
        'league': f['league']['name'],
        'country': f['league']['country'],
        'home': f['teams']['home']['name'],
        'away': f['teams']['away']['name']
    }


def half_scores(competitor,total):
    # ESPN linescores are goals per period, not cumulative. Require both
    # regulation halves and verify their sum against the final score.
    if type(total) is not int or total<0: return None
    lines=competitor.get('linescores')
    if not isinstance(lines,list) or len(lines)!=2: return None
    periods={}
    for i,item in enumerate(lines,1):
        if not isinstance(item,dict): return None
        try: period=int(item.get('period',i))
        except (ValueError,TypeError): return None
        n=numeric(item.get('value',item.get('displayValue')))
        if period not in (1,2) or period in periods or n is None or not n.is_integer(): return None
        periods[period]=int(n)
    if set(periods)!={1,2} or sum(periods.values())!=total: return None
    return [periods[1],periods[2]]

def summary_halves(data,match):
    try: c=data['header']['competitions'][0]
    except (KeyError,IndexError,TypeError): return {}
    if str(c.get('id'))!=str(match['fixture']['id']): return {}
    out={}
    for t in c.get('competitors',[]):
        side=t.get('homeAway')
        if side not in ('home','away'): continue
        if str((t.get('team') or {}).get('id'))!=str(match['teams'][side]['id']): continue
        h=half_scores(t,match['goals'][side])
        if h is not None: out[side]=h
    return out

def espn_fixture(event, league):

    try:
        competition = event['competitions'][0]

        teams = {
            t['homeAway']: t
            for t in competition['competitors']
        }

        home = teams['home']
        away = teams['away']

        d = event['date']

        timestamp = int(
            datetime.fromisoformat(
                d.replace('Z', '+00:00')
            ).timestamp()
        )

        status = competition.get(
            'status', event.get('status', {})
        ).get('type', {})

        country, name = ESPN_LEAGUES[league]

        def goal(t):
            value = t.get('score')

            if isinstance(value, dict):
                value = value.get('value')

            n = numeric(value)

            if n is not None and n.is_integer():
                return int(n)

            return None

        ft = (
            status.get('completed') is True
            and status.get('name') in (
                'STATUS_FULL_TIME',
                'STATUS_FINAL'
            )
            and not re.search(
                r'penalt|extra time|aet',
                str(status.get('detail', ''))+' '+str(status.get('description','')),
                re.I
            )
        )

        return {
            'fixture': {
                'id': int(event['id']),
                'date': d,
                'timestamp': timestamp,
                'status': {
                    'short': 'FT' if ft else 'NS',
                    'name': status.get('name','')
                }
            },
            'league': {
                'id': league,
                'name': name,
                'country': country
            },
            'teams': {
                'home': {
                    'id': int(home['team']['id']),
                    'name': home['team']['displayName']
                },
                'away': {
                    'id': int(away['team']['id']),
                    'name': away['team']['displayName']
                }
            },
            'goals': {
                'home': goal(home),
                'away': goal(away)
            },
            'halves': {side: halves for side,t in [('home',home),('away',away)] if ft and (halves:=half_scores(t,goal(t))) is not None}
        }

    except (KeyError, IndexError, ValueError, TypeError):
        return None


def espn_events(league, dates):

    data = espn(
        league,
        'scoreboard',
        dates=dates,
        limit=1000
    )

    if not isinstance(data.get('events'), list):
        raise DataError('ESPN: brak listy spotkań.')

    out = {}

    for event in data['events']:
        f = espn_fixture(event, league)

        if f:
            out[f['fixture']['id']] = f

    return list(out.values())



def day_matches(league,day):
    d=date.fromisoformat(day)
    # ESPN dates may be in a different timezone; filter by actual Warsaw kickoff.
    events=[]
    for offset in (-1,0,1):
        events.extend(espn_events(league,(d+timedelta(days=offset)).strftime('%Y%m%d')))
    events=list({m['fixture']['id']:m for m in events}.values())
    return sorted([f for f in events if fixture_info(f)['date']==day],key=lambda f:f['fixture']['timestamp'])

ALIASES={
 'woncorners':'Corner Kicks','cornerkicks':'Corner Kicks','corners':'Corner Kicks',
 'yellowcards':'Yellow Cards','redcards':'Red Cards','totalshots':'Total Shots',
 'shotsontarget':'Shots on Goal','shotsongoal':'Shots on Goal','shotsontarget':'Shots on Goal',
 'expectedgoals':'expected_goals','xg':'expected_goals',
 'foulscommitted':'Fouls','fouls':'Fouls','offsides':'Offsides',
 'saves':'Goalkeeper Saves','possessionpct':'Ball Possession','possession':'Ball Possession',
 'totalpasses':'Total Passes','accuratepasses':'Accurate Passes','passaccuracy':'Pass Accuracy'
}
LABELS={'Corner Kicks':'Rzuty rożne','Yellow Cards':'Żółte kartki','Red Cards':'Czerwone kartki','Total Shots':'Strzały','Shots on Goal':'Strzały celne','expected_goals':'xG','Fouls':'Faule','Offsides':'Spalone','Goalkeeper Saves':'Obrony bramkarza','Ball Possession':'Posiadanie piłki (%)','Total Passes':'Podania','Accurate Passes':'Celne podania','Pass Accuracy':'Celność podań (%)','Goals':'Gole','Goals 1H':'Gole w I połowie','Goals 2H':'Gole w II połowie'}

def espn_stats(data):
    out={}
    for t in (data.get('boxscore') or {}).get('teams',[]):
        try: tid=int(t['team']['id'])
        except (KeyError,ValueError,TypeError): continue
        stats={}
        for item in t.get('statistics',[]):
            name=str(item.get('name') or item.get('label') or '')
            normalized=re.sub(r'[^a-z]','',name.lower())
            key=ALIASES.get(normalized) or str(item.get('label') or item.get('displayName') or name)
            if not key: continue
            raw=item.get('value')
            if raw is None: raw=item.get('displayValue')
            if isinstance(raw,str): raw=raw.strip().rstrip('%').replace(',','.')
            try:
                if isinstance(raw,bool): continue
                n=float(raw)
                if not math.isfinite(n) or n<0: continue
                if key in ('Corner Kicks','Yellow Cards','Total Shots') and not n.is_integer(): continue
                stats[key]=n
            except (TypeError,ValueError): continue
        out[tid]=stats
    return out

def row(f,team,stats):
    side='home' if f['teams']['home']['id']==team else 'away'
    opp='away' if side=='home' else 'home'
    own=stats.get(team,{})
    other=stats.get(f['teams'][opp]['id'],{})
    values=['H' if side=='home' else 'A',f['goals'][side],f['goals'][opp]]
    for key in ('expected_goals','Corner Kicks','Yellow Cards','Total Shots'):
        values.extend([numeric(own.get(key)),numeric(other.get(key))])
    return ';'.join('' if v is None else str(int(v)) if isinstance(v,float) and v.is_integer() else str(v) for v in values)

def espn_analyze(league,fid,day,nh,na,vh,va):
    f=next((x for x in day_matches(league,day) if x['fixture']['id']==fid),None)
    if f is None: raise DataError('ESPN: nie znaleziono meczu w wybranym dniu.')
    cutoff=min(f['fixture']['timestamp'],int(time.time()))
    end=datetime.fromtimestamp(cutoff,WARSAW).date()
    begin=end-timedelta(days=365)
    raw={}
    month=begin.replace(day=1)
    while month<=end:
        for m in espn_events(league,month.strftime('%Y%m')):
            if begin<=datetime.fromtimestamp(m['fixture']['timestamp'],WARSAW).date()<=end:
                raw[m['fixture']['id']]=m
        month=(month.replace(day=28)+timedelta(days=4)).replace(day=1)
    # Conservative cutoff for previous results: never include games with a later kickoff.
    past=[m for m in raw.values() if finished(m) and m['fixture']['timestamp']+3*3600<=cutoff]
    if len(past)<10: raise DataError('ESPN: za mało zakończonych spotkań w historii tej ligi (minimum 10).')
    def history(team,n,venue):
        return sorted([m for m in past if any(m['teams'][s]['id']==team and venue in ('all',v) for s,v in [('home','H'),('away','A')])],key=lambda m:m['fixture']['timestamp'],reverse=True)[:n]
    h=f['teams']['home']['id']; a=f['teams']['away']['id']
    H=history(h,nh,vh); A=history(a,na,va)
    if not H or not A: raise DataError('ESPN: brak zakończonych meczów obu drużyn w wybranym zakresie.')
    stat={}; warnings=[]
    selected={m['fixture']['id']:m for m in H+A}
    ids=list(selected)
    halves={mid:dict(m.get('halves',{})) for mid,m in selected.items()}
    def fetch(mid):
        try:
            data=espn(league,'summary',event=mid)
            return mid,espn_stats(data),summary_halves(data,selected[mid]),None
        except DataError as e: return mid,{},{},str(e)
    with ThreadPoolExecutor(max_workers=3) as pool:
        for mid,values,hp,error in pool.map(fetch,ids):
            stat[mid]=values; halves[mid].update(hp)
            if error: warnings.append(error)
    def expanded(matches,team):
        result=[]
        for m in matches:
            side='home' if m['teams']['home']['id']==team else 'away'
            opp='away' if side=='home' else 'home'
            vals=stat.get(m['fixture']['id'],{})
            own=dict(vals.get(team,{})); other=dict(vals.get(m['teams'][opp]['id'],{}))
            own['Goals']=m['goals'][side]; other['Goals']=m['goals'][opp]
            hp=halves.get(m['fixture']['id'],{})
            for k,side0 in [(own,side),(other,opp)]:
                if side0 in hp:
                    k['Goals 1H'],k['Goals 2H']=hp[side0]
            result.append({'date':fixture_info(m)['date'],'opponent':m['teams'][opp]['name'],'venue':'H' if side=='home' else 'A','own':own,'opp':other})
        return result
    eh=expanded(H,h); ea=expanded(A,a)
    keys=sorted({k for x in eh+ea for side in ('own','opp') for k in x[side]})
    extra=[]
    for k in keys:
        item={'label':LABELS.get(k,k)}
        for name,rows in [('h',eh),('a',ea)]:
            for side in ('own','opp'):
                vals=[x[side][k] for x in rows if k in x[side]]
                item[name+side]={'n':len(vals),'mean':sum(vals)/len(vals) if vals else None}
        extra.append(item)
    league_halves=[m['halves'] for m in past if set(m.get('halves',{}))=={'home','away'}]
    league_split={side:{'first':sum(x[side][0] for x in league_halves),'total':sum(sum(x[side]) for x in league_halves)} for side in ('home','away')}
    return {'generatedAt':int(time.time()),'halfLeague':{'n':len(league_halves),'sides':league_split},'fixture':fixture_info(f),'h':[row(m,h,stat.get(m['fixture']['id'],{})) for m in H],
      'a':[row(m,a,stat.get(m['fixture']['id'],{})) for m in A],
      'baseH':sum(m['goals']['home'] for m in past)/len(past),'baseA':sum(m['goals']['away'] for m in past)/len(past),
      'leagueN':len(past),'warnings':list(dict.fromkeys(warnings)),'provider':'ESPN','extra':extra,
      'historyH':eh,'historyA':ea,'covered':sum(bool(stat.get(mid)) for mid in ids),'requested':len(ids)}


def archive_day(league,day,with_predictions=True):
    matches=day_matches(league,day)
    now=int(time.time())
    upcoming=[f for f in matches if f['fixture']['timestamp']>now and f['fixture']['status'].get('name') in ('STATUS_SCHEDULED','STATUS_PRE_GAME','STATUS_DELAYED','')]
    result=[{'fixture':fixture_info(f),'leagueId':league} for f in matches]
    if not with_predictions or not upcoming:
        return {'matches':result,'generatedAt':now,'warning':''}
    raw={}
    end=datetime.fromtimestamp(now,WARSAW).date()
    begin=end-timedelta(days=365)
    month=begin.replace(day=1)
    try:
        while month<=end:
            for m in espn_events(league,month.strftime('%Y%m')):
                if begin<=datetime.fromtimestamp(m['fixture']['timestamp'],WARSAW).date()<=end:
                    raw[m['fixture']['id']]=m
            month=(month.replace(day=28)+timedelta(days=4)).replace(day=1)
    except DataError as e:
        return {'matches':result,'generatedAt':int(time.time()),'warning':'Historia: '+str(e)}
    past=[m for m in raw.values() if finished(m) and m['fixture']['timestamp']+3*3600<=now]
    if len(past)<10:
        return {'matches':result,'generatedAt':int(time.time()),'warning':'Za mało zakończonych spotkań ligi.'}
    league_halves=[m['halves'] for m in past if set(m.get('halves',{}))=={'home','away'}]
    league_split={side:{'first':sum(x[side][0] for x in league_halves),'total':sum(sum(x[side]) for x in league_halves)} for side in ('home','away')}
    def history(team):
        return sorted([m for m in past if any(m['teams'][s]['id']==team for s in ('home','away'))],key=lambda m:m['fixture']['timestamp'],reverse=True)[:10]
    def expanded(rows,team):
        result=[]
        for m in rows:
            side='home' if m['teams']['home']['id']==team else 'away'; opp='away' if side=='home' else 'home'
            own={'Goals':m['goals'][side]}; other={'Goals':m['goals'][opp]}
            for bucket,s in [(own,side),(other,opp)]:
                if s in m.get('halves',{}):
                    bucket['Goals 1H'],bucket['Goals 2H']=m['halves'][s]
            result.append({'own':own,'opp':other})
        return result
    by_id={m['fixture']['id']:m for m in upcoming}
    for item in result:
        f=by_id.get(item['fixture']['id'])
        if not f or f['fixture']['timestamp']<=int(time.time()): continue
        h=f['teams']['home']['id']; a=f['teams']['away']['id']; H=history(h); A=history(a)
        if len(H)<3 or len(A)<3: continue
        item['data']={'fixture':item['fixture'],'historyH':expanded(H,h),'historyA':expanded(A,a),'halfLeague':{'n':len(league_halves),'sides':league_split},
            'h':[row(m,h,{}) for m in H],'a':[row(m,a,{}) for m in A],
            'baseH':sum(m['goals']['home'] for m in past)/len(past),'baseA':sum(m['goals']['away'] for m in past)/len(past),'leagueN':len(past)}
    return {'matches':result,'generatedAt':int(time.time()),'warning':''}

UI='''
<div class="card">
<h2>Analiza meczu</h2>
<p class="muted">Dane: ESPN • wybierz ligę i datę, a następnie mecz. Brakujące statystyki pozostają puste.</p>
<div class="grid"><div><label>Liga</label><select id="espnLeague"></select></div>
<div><label>Data spotkania (czas polski)</label><input id="apiDate" type="date"></div></div>
<label>Mecz</label><select id="apiFixture" style="width:100%"></select>
<details id="historySettings" style="margin:12px 0"><summary>Ustawienia analizy: liczba meczów i miejsce</summary></details>
<div class="actions"><button id="apiLoad">Odśwież mecze</button><button id="apiAnalyze" class="primary" disabled>Analizuj wybrany mecz</button></div>
<p id="apiStatus" role="status" class="muted"></p>
</div>
'''
JS=r'''
let apiFixtures=[],apiBusy=false,espnReport=null;
$('apiDate').value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const espnLeagues={'eng.1':'Premier League','eng.2':'Championship','esp.1':'La Liga','ger.1':'Bundesliga','ita.1':'Serie A','fra.1':'Ligue 1','ned.1':'Eredivisie','por.1':'Primeira Liga','pol.1':'Ekstraklasa','uefa.champions':'Liga Mistrzów','uefa.europa':'Liga Europy','uefa.europa.conf':'Liga Konferencji'};
for(const [id,name] of Object.entries(espnLeagues)) $('espnLeague').add(new Option(name,id));
async function callApi(path,params){
    const r=await fetch('/api/'+path+'?'+new URLSearchParams(params),{cache:'no-store'});
    const d=await r.json();if(!r.ok)throw Error(d.error||'Błąd serwera');return d;
}
function clearAnalysis(){
    M=null;espnReport=null;
    $('home').value=$('away').value=$('histH').value=$('histA').value='';
    for(const id of ['summary','heat','scores','stats','marketTable','custom','mc','err','dataErr','espnExtra','halfOutput']) $(id).innerHTML='';
    $('status').textContent='Wybierz mecz i uruchom analizę.';
}
function selectedFixture(){
    clearAnalysis();
    const f=apiFixtures.find(f=>String(f.id)===$('apiFixture').value);
    if(f){$('home').value=f.home;$('away').value=f.away;}
    $('apiAnalyze').disabled=!f||apiBusy;
}
function busy(on){
    apiBusy=on;
    for(const id of ['apiLoad','apiDate','apiFixture','espnLeague','nh','na','vh','va'])$(id).disabled=on;
    $('apiAnalyze').disabled=on||!$('apiFixture').value;
}
async function loadFixtures(){
    if(apiBusy)return;
    clearAnalysis();busy(true);apiFixtures=[];
    $('apiFixture').replaceChildren(new Option('Pobieranie…',''));
    $('apiStatus').textContent='Pobieranie terminarza ESPN…';
    try{
        apiFixtures=await callApi('fixtures',{date:$('apiDate').value,league:$('espnLeague').value});
        $('apiFixture').replaceChildren(new Option(apiFixtures.length?'Wybierz mecz…':'Brak meczów tego dnia',''));
        for(const f of apiFixtures)$('apiFixture').add(new Option(f.time+' | '+f.home+' – '+f.away,String(f.id)));
        $('apiStatus').textContent=apiFixtures.length?'Pobrano '+apiFixtures.length+' meczów.':'ESPN nie zwrócił meczów dla tej ligi i daty. Wybierz inny dzień lub ligę.';
    }catch(e){$('apiFixture').replaceChildren(new Option('Nie udało się pobrać meczów',''));$('apiStatus').textContent=e.message;}
    finally{busy(false);}
}
function renderExtra(d){
    const fmtStat=x=>x&&x.n?Number(x.mean).toLocaleString('pl-PL',{maximumFractionDigits:2})+' (n='+x.n+')':'';
    $('espnExtra').innerHTML='<div class="card"><h3>Wszystkie dostępne liczbowe statystyki ESPN</h3><p class="muted">Średnie z historii; n oznacza liczbę dostępnych obserwacji. Puste pole = brak danych.</p><div class="tablewrap"><table><tr><th>Statystyka</th><th>'+esc(d.fixture.home)+' – własne</th><th>Rywali</th><th>'+esc(d.fixture.away)+' – własne</th><th>Rywali</th></tr>'+d.extra.map(x=>'<tr><td>'+esc(x.label)+'</td>'+['hown','hopp','aown','aopp'].map(k=>'<td>'+fmtStat(x[k])+'</td>').join('')+'</tr>').join('')+'</table></div></div>';
}
$('apiAnalyze').onclick=async()=>{
    if(apiBusy||!$('apiFixture').value)return;
    busy(true);$('apiStatus').textContent='Pobieranie historii i statystyk ESPN…';
    try{
        const d=await callApi('analysis',{date:$('apiDate').value,league:$('espnLeague').value,id:$('apiFixture').value,nh:$('nh').value,na:$('na').value,vh:$('vh').value,va:$('va').value});
        $('home').value=d.fixture.home;$('away').value=d.fixture.away;
        $('histH').value=d.h.join('\n');$('histA').value=d.a.join('\n');
        $('baseH').value=d.baseH.toFixed(5);$('baseA').value=d.baseA.toFixed(5);
        source='espn';espnReport=d;
        if(!recalc())throw Error($('err').textContent);
        renderExtra(d);
        const halfSnapshot=renderHalves(d);
        if(typeof archiveSaveDetailed==='function') archiveSaveDetailed(d,M,halfSnapshot).catch(e=>console.warn('Archiwum:',e.message));
        $('apiStatus').textContent='ESPN: '+d.h.length+' / '+d.a.length+' meczów; statystyki szczegółowe: '+d.covered+'/'+d.requested+'. Średnie ligowe: '+d.leagueN+' wyników. '+d.warnings.join(' ');
    }catch(e){$('apiStatus').textContent=e.message;}
    finally{busy(false);}
};
function renderHalves(d,model=M,halfLife=get('half',0,100),render=true){
    const target=$('halfOutput');
    if(!model||!d){if(render)target.textContent='Najpierw przeanalizuj mecz.';return null;}
    const valid=rows=>rows.filter(r=>['Goals 1H','Goals 2H'].every(k=>Number.isFinite(r.own[k])&&Number.isFinite(r.opp[k])));
    const h=valid(d.historyH),a=valid(d.historyA);
    if(h.length<3||a.length<3){
        if(render)target.innerHTML='<div class="notice">Brak wystarczających potwierdzonych wyników połów ESPN: '+h.length+' / '+a.length+' (minimum 3 na drużynę). Prognoza HT/FT nie została wyliczona.</div>';return;
    }
    const weightedRows=(rows,fn)=>{let sum=0,w=0;rows.forEach((r,i)=>{const q=halfLife?2**(-i/halfLife):1;const v=fn(r);if(Number.isFinite(v)){sum+=q*v;w+=q;}});return {sum,w};};
    const share=(r1,side1,r2,side2,leagueSide)=>{
        let g1=0,g=0;
        for(const [rs,side] of [[r1,side1],[r2,side2]]){
            g1+=weightedRows(rs,r=>r[side]['Goals 1H']).sum;
            g+=weightedRows(rs,r=>r[side]['Goals']).sum;
        }
        const l=d.halfLeague?.sides?.[leagueSide];
        // Shrink only toward observed league split, if available.
        if(d.halfLeague?.n>=20&&l?.total>0){g1+=5*l.first/l.total;g+=5;}
        return g>0?g1/g:null;
    };
    const sh=share(h,'own',a,'opp','home'),sa=share(a,'own',h,'opp','away');
    if(sh===null||sa===null){if(render)target.textContent='Za mało danych o rozkładzie bramek na połowy.';return null;}
    const l1h=model.lh*sh,l1a=model.la*sa,l2h=model.lh*(1-sh),l2a=model.la*(1-sa);
    // State-conditioned second-half scoring ratios with conservative shrinkage.
    function ratio(rows,side,state){
        let sum=0,w=0,all=0,aw=0,n=0;
        rows.forEach((r,i)=>{
            const q=halfLife?2**(-i/halfLife):1;
            const y=r[side]['Goals 2H'],delta=Math.sign(r[side]['Goals 1H']-r[side==='own'?'opp':'own']['Goals 1H']);
            all+=q*y;aw+=q;
            if(delta===state){sum+=q*y;w+=q;n++;}
        });
        if(n<3||aw===0||all===0)return 1;
        const base=all/aw;
        return Math.max(.5,Math.min(1.5,(sum+8*base)/(w+8)/base));
    }
    const ph=poisson(l1h),pa=poisson(l1a),p2={};
    for(const state of [-1,0,1]){
        const mh=l2h*Math.sqrt(ratio(h,'own',state)*ratio(a,'opp',state));
        const ma=l2a*Math.sqrt(ratio(a,'own',-state)*ratio(h,'opp',-state));
        p2[state]=[poisson(mh),poisson(ma)];
    }
    const label=(x,y)=>x>y?'1':x<y?'2':'X';
    const htft={},ht={},ft={},htScores={},ftScores={},second={};
    for(const x of ['1','X','2'])for(const y of ['1','X','2'])htft[x+'/'+y]=0;
    const keys=['h1over0','h1over1','h1over2','h2over0','h2over1','h2over2','btts1','btts2','bothHome','bothAway','scoreBothHome','scoreBothAway','more2','more1','equal','comebackHome','comebackAway'];
    const probs=Object.fromEntries(keys.map(k=>[k,0]));
    function add(o,k,p){o[k]=(o[k]||0)+p;}
    // Bounded support for numerical stability; omitted tail must be negligible.
    if(Math.max(ph.length,pa.length,...Object.values(p2).flatMap(v=>v.map(p=>p.length)))>80){if(render)target.textContent='Parametry poza zakresem obliczeń HT/FT.';return null;}
    let mass=0;
    for(let i=0;i<ph.length;i++)for(let j=0;j<pa.length;j++){
        const w=ph[i]*pa[j],first=label(i,j),state=Math.sign(i-j),[bh,ba]=p2[state];
        add(ht,first,w);add(htScores,i+':'+j,w);
        for(let x=0;x<bh.length;x++)for(let y=0;y<ba.length;y++){
            const p=w*bh[x]*ba[y];if(p<1e-18)continue;
            mass+=p;const final=label(i+x,j+y),sec=label(x,y);
            htft[first+'/'+final]+=p;add(ft,final,p);add(second,sec,p);add(ftScores,(i+x)+':'+(j+y),p);
            for(let k=0;k<3;k++){if(i+j>k)probs['h1over'+k]+=p;if(x+y>k)probs['h2over'+k]+=p;}
            if(i&&j)probs.btts1+=p;if(x&&y)probs.btts2+=p;
            if(i>j&&x>y)probs.bothHome+=p;if(i<j&&x<y)probs.bothAway+=p;
            if(i&&x)probs.scoreBothHome+=p;if(j&&y)probs.scoreBothAway+=p;
            if(x+y>i+j)probs.more2+=p;else if(x+y<i+j)probs.more1+=p;else probs.equal+=p;
            if(first==='2'&&final==='1')probs.comebackHome+=p;if(first==='1'&&final==='2')probs.comebackAway+=p;
        }
    }
    if(!Number.isFinite(mass)||Math.abs(mass-1)>1e-6){if(render)target.textContent='Nie udało się znormalizować rozkładu HT/FT.';return null;}
    const top=o=>Object.entries(o).sort((a,b)=>b[1]-a[1]);
    const snapshot={htft,ht,ft,second,probs,l1h,l1a,l2h,l2a,htScores:top(htScores).slice(0,12),ftScores:top(ftScores).slice(0,12),nH:h.length,nA:a.length};
    if(!render)return snapshot;
    const pairs=o=>top(o).map(([k,p])=>pair(esc(k),pct(p))).join('');
    const home=esc(d.fixture.home),away=esc(d.fixture.away);
    const firstSecond=[['1',ht['1'],second['1']],['X',ht.X,second.X],['2',ht['2'],second['2']]];
    const cell=v=>pct(v||0);
    const totals=[0,1,2].map(k=>'<tr><td>'+ (k+.5)+'</td><td>'+cell(probs['h1over'+k])+'</td><td>'+cell(1-probs['h1over'+k])+'</td><td>'+cell(probs['h2over'+k])+'</td><td>'+cell(1-probs['h2over'+k])+'</td></tr>').join('');
    target.innerHTML='<div class="card"><h2>'+home+' – '+away+'</h2><p class="muted">Potwierdzone wyniki połów: '+h.length+' / '+a.length+' meczów. Model Poissona z korektą drugiej połowy zależną od wyniku HT. '+(Math.min(h.length,a.length)<10?'Mała próba — duża niepewność. ':'')+'Model nie jest jeszcze skalibrowany na backtestach.</p><div class="grid">'+metric('Oczekiwane gole I połowa',fmt(l1h)+' : '+fmt(l1a))+metric('Gole II połowa przed korektą',fmt(l2h)+' : '+fmt(l2a))+metric('Najczęstsze HT/FT',top(htft)[0][0]+' · '+pct(top(htft)[0][1]))+'</div></div>'+
    '<div class="grid"><div class="card"><h3>HT/FT — 9 kombinacji</h3>'+pairs(htft)+'</div><div class="card"><h3>1X2 — połowy</h3><table><tr><th>Typ</th><th>I połowa</th><th>II połowa</th></tr>'+firstSecond.map(([k,p,q])=>'<tr><td>'+k+'</td><td>'+cell(p)+'</td><td>'+cell(q)+'</td></tr>').join('')+'</table><h3>1X2 — koniec według modelu połów</h3>'+pairs(ft)+'</div></div>'+
    '<div class="card"><h3>Over/Under — gole w połowach</h3><div class="tablewrap"><table><tr><th>Linia</th><th>I over</th><th>I under</th><th>II over</th><th>II under</th></tr>'+totals+'</table></div></div>'+
    '<div class="grid"><div class="card"><h3>Dokładny wynik do przerwy</h3>'+pairs(Object.fromEntries(top(htScores).slice(0,5)))+'</div><div class="card"><h3>Dokładny wynik końcowy (model połów)</h3>'+pairs(Object.fromEntries(top(ftScores).slice(0,5)))+'</div></div>'+
    '<div class="card"><h3>Dodatkowe zdarzenia</h3>'+[['BTTS I połowa','btts1'],['BTTS II połowa','btts2'],[home+' wygra obie połowy','bothHome'],[away+' wygra obie połowy','bothAway'],[home+' strzeli w obu połowach','scoreBothHome'],[away+' strzeli w obu połowach','scoreBothAway'],['Więcej goli w II połowie','more2'],['Więcej goli w I połowie','more1'],['Tyle samo goli w obu połowach','equal'],['2/1 — odwrócenie wyniku','comebackHome'],['1/2 — odwrócenie wyniku','comebackAway']] .map(([k,v])=>pair(k,cell(probs[v]))).join('')+'</div>';
    return snapshot;
}
const settingsGrid=$('nh').parentElement.parentElement;
$('historySettings').append(settingsGrid);
for(const id of ['home','away']){$(id).type='hidden';$(id).onchange=null;}
for(const id of ['nh','na','vh','va'])$(id).onchange=selectedFixture;
$('calculate').style.display='none';
$('espnLeague').onchange=loadFixtures;$('apiDate').onchange=loadFixtures;
$('apiFixture').onchange=selectedFixture;$('apiLoad').onclick=loadFixtures;
loadFixtures();
'''

ARCHIVE_UI='''<div class="card"><h2>Archiwum meczów i prognoz</h2><p class="muted">Mecze wszystkich obsługiwanych lig. Prognozy zamrożone przed rozpoczęciem spotkania; rzeczywisty wynik aktualizowany osobno. Zapis na tym urządzeniu.</p><div class="grid"><div><label>Data</label><input id="archiveDate" type="date"></div><div><label>Liga</label><select id="archiveLeague"><option value="all">Wszystkie ligi</option></select></div><div><label>Widok</label><select id="archiveFilter"><option value="all">Wszystkie mecze</option><option value="predicted">Z prognozą</option><option value="finished">Zakończone</option></select></div></div><div class="actions"><button class="primary" id="archiveSync">Pobierz mecze z tej daty</button><button id="archiveExport">Eksportuj kopię archiwum</button><button id="archiveImport">Wczytaj kopię</button><input id="archiveFile" type="file" accept="application/json" hidden></div><p id="archiveStatus" role="status" class="muted"></p><div id="archiveList"></div></div><div id="archiveDetail"></div>'''


def html():
    s=Path(__file__).with_name('index.html').read_text(encoding='utf-8')
    s=s.replace('<section id="analysis" class="active">','<section id="analysis" class="active">'+UI,1)
    s=s.replace('<button data-tab="markets">Prawdopodobieństwa</button>','<button data-tab="markets">Prawdopodobieństwa</button><button data-tab="halves">Połowy / HT-FT</button>',1)
    s=s.replace('<button data-tab="settings">Ustawienia / eksport</button>','<button data-tab="archive">Archiwum meczów</button><button data-tab="settings">Ustawienia / eksport</button>',1)
    s=s.replace('<section id="data">','<section id="halves"><div id="halfOutput">Najpierw przeanalizuj mecz.</div></section><section id="data">',1)
    s=s.replace('<div id="summary"></div>','<div id="summary"></div><div id="espnExtra"></div>',1)
    s=s.replace("let M=null,source='demo';","let M=null,source='manual';",1)
    s=s.replace(":'DANE WŁASNE — wprowadzone ręcznie, bez zewnętrznej weryfikacji.'",":source==='espn'?'DANE ESPN — rzeczywista historia ligowa. Braki pozostają puste.':'DANE WŁASNE — wprowadzone ręcznie, bez zewnętrznej weryfikacji.'")
    s=s.replace('value="Drużyna A"','value=""',1).replace('value="Drużyna B"','value=""',1)
    s=s.replace(";demo();",";$('status').textContent='Wybierz mecz i uruchom analizę.';",1)
    s=s.replace('<button id="demo">Załaduj fikcyjne dane demo</button>','<button id="demo" hidden></button>',1)
    s=s.replace('Dane nie są pobierane z internetu.','Historia jest pobierana z ESPN.')
    s=s.replace('Brak automatycznej integracji API i backtestingu w wersji Lite.','Integracja ESPN; brak backtestingu.')
    s=s.replace('<section id="halves">','<section id="archive">'+ARCHIVE_UI+'</section><section id="halves">',1)
    return s.replace('</script>',JS+'\n'+Path(__file__).with_name('archive.js').read_text(encoding='utf-8')+'\n</script>',1)
class Handler(BaseHTTPRequestHandler):

    def log_message(self, fmt, *args):
        pass

    def send(self, status, data,
             mime='application/json', auth=False):

        b = data.encode('utf-8')

        self.send_response(status)

        self.send_header(
            'Content-Type',
            mime + '; charset=utf-8'
        )

        self.send_header(
            'Cache-Control',
            'no-store'
        )

        self.send_header(
            'X-Content-Type-Options',
            'nosniff'
        )

        self.send_header(
            'Content-Length',
            str(len(b))
        )

        if auth:
            self.send_header(
                'WWW-Authenticate',
                'Basic realm="Football Intelligence PRO"'
            )

        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):

        p = urlparse(self.path)
        q = parse_qs(p.query)

        if p.path == '/health':
            return self.send(
                200,
                '{"ok":true}'
            )

        if not PASSWORD:
            return self.send(
                503,
                'Ustaw APP_PASSWORD w Render.',
                'text/plain'
            )

        expected = 'Basic ' + base64.b64encode(
            ('filip:' + PASSWORD).encode()
        ).decode()

        if not hmac.compare_digest(
            self.headers.get('Authorization', ''),
            expected
        ):
            return self.send(
                401,
                'Zaloguj się.',
                'text/plain',
                True
            )

        def val(k, default=''):
            return q.get(k, [default])[0]

        try:

            if p.path == '/':
                return self.send(
                    200,
                    html(),
                    'text/html'
                )

            league=val('league')
            if p.path=='/api/fixtures':
                d=date.fromisoformat(val('date')).isoformat()
                data=[fixture_info(f) for f in day_matches(league,d)]
            elif p.path=='/api/archive/day':
                d=date.fromisoformat(val('date')).isoformat()
                data=archive_day(league,d,val('predict','1')=='1')
            elif p.path=='/api/analysis':
                fid=int(val('id')); nh=int(val('nh','10').replace('all','30')); na=int(val('na','10').replace('all','30'))
                vh=val('vh','all'); va=val('va','all')
                if fid<1 or not 1<=nh<=30 or not 1<=na<=30 or vh not in ('all','H','A') or va not in ('all','H','A'): raise ValueError()
                data=espn_analyze(league,fid,date.fromisoformat(val('date')).isoformat(),nh,na,vh,va)
            else:
                return self.send(404,'{"error":"Nie znaleziono"}')
            self.send(
                200,
                json.dumps(
                    data,
                    ensure_ascii=False
                )
            )

        except DataError as e:

            self.send(
                400,
                json.dumps(
                    {'error': str(e)},
                    ensure_ascii=False
                )
            )

        except (ValueError, TypeError):

            self.send(
                400,
                '{"error":"Niepoprawne parametry"}'
            )

        except Exception:

            self.send(
                502,
                '{"error":"Błąd przetwarzania danych dostawcy."}'
            )



def startup_probe():
    try:
        d=datetime.now(WARSAW).date().isoformat()
        found=day_matches('eng.1',d)
        print(f'ESPN smoke test: {d} Premier League fixtures={len(found)}',flush=True)
        monthly=espn_events('eng.1',datetime.now(WARSAW).strftime('%Y%m'))
        print(f'ESPN monthly test: events={len(monthly)}',flush=True)
    except Exception as e:
        print('ESPN smoke test: '+str(e),flush=True)

if __name__=='__main__':
    threading.Thread(target=startup_probe,daemon=True).start()
    ThreadingHTTPServer(('0.0.0.0',int(os.environ.get('PORT','8000'))),Handler).serve_forever()
