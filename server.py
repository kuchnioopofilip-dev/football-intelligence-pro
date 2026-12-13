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
        'league': f['league']['name'],
        'country': f['league']['country'],
        'home': f['teams']['home']['name'],
        'away': f['teams']['away']['name']
    }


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
                    'short': 'FT' if ft else 'NS'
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
            }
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
LABELS={'Corner Kicks':'Rzuty rożne','Yellow Cards':'Żółte kartki','Red Cards':'Czerwone kartki','Total Shots':'Strzały','Shots on Goal':'Strzały celne','expected_goals':'xG','Fouls':'Faule','Offsides':'Spalone','Goalkeeper Saves':'Obrony bramkarza','Ball Possession':'Posiadanie piłki (%)','Total Passes':'Podania','Accurate Passes':'Celne podania','Pass Accuracy':'Celność podań (%)','Goals':'Gole'}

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
    ids=list({m['fixture']['id'] for m in H+A})
    def fetch(mid):
        try: return mid,espn_stats(espn(league,'summary',event=mid)),None
        except DataError as e: return mid,{},str(e)
    with ThreadPoolExecutor(max_workers=3) as pool:
        for mid,values,error in pool.map(fetch,ids):
            stat[mid]=values
            if error: warnings.append(error)
    def expanded(matches,team):
        result=[]
        for m in matches:
            side='home' if m['teams']['home']['id']==team else 'away'
            opp='away' if side=='home' else 'home'
            vals=stat.get(m['fixture']['id'],{})
            own=dict(vals.get(team,{})); other=dict(vals.get(m['teams'][opp]['id'],{}))
            own['Goals']=m['goals'][side]; other['Goals']=m['goals'][opp]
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
    return {'fixture':fixture_info(f),'h':[row(m,h,stat.get(m['fixture']['id'],{})) for m in H],
      'a':[row(m,a,stat.get(m['fixture']['id'],{})) for m in A],
      'baseH':sum(m['goals']['home'] for m in past)/len(past),'baseA':sum(m['goals']['away'] for m in past)/len(past),
      'leagueN':len(past),'warnings':list(dict.fromkeys(warnings)),'provider':'ESPN','extra':extra,
      'historyH':eh,'historyA':ea,'covered':sum(bool(stat.get(mid)) for mid in ids),'requested':len(ids)}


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
    for(const id of ['summary','heat','scores','stats','marketTable','custom','mc','err','dataErr','espnExtra']) $(id).innerHTML='';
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
        $('apiStatus').textContent='ESPN: '+d.h.length+' / '+d.a.length+' meczów; statystyki szczegółowe: '+d.covered+'/'+d.requested+'. Średnie ligowe: '+d.leagueN+' wyników. '+d.warnings.join(' ');
    }catch(e){$('apiStatus').textContent=e.message;}
    finally{busy(false);}
};
const settingsGrid=$('nh').parentElement.parentElement;
$('historySettings').append(settingsGrid);
for(const id of ['home','away']){$(id).type='hidden';$(id).onchange=null;}
for(const id of ['nh','na','vh','va'])$(id).onchange=selectedFixture;
$('calculate').style.display='none';
$('espnLeague').onchange=loadFixtures;$('apiDate').onchange=loadFixtures;
$('apiFixture').onchange=selectedFixture;$('apiLoad').onclick=loadFixtures;
loadFixtures();
'''

def html():
    s=Path(__file__).with_name('index.html').read_text(encoding='utf-8')
    s=s.replace('<section id="analysis" class="active">','<section id="analysis" class="active">'+UI,1)
    s=s.replace('<div id="summary"></div>','<div id="summary"></div><div id="espnExtra"></div>',1)
    s=s.replace("let M=null,source='demo';","let M=null,source='manual';",1)
    s=s.replace(":'DANE WŁASNE — wprowadzone ręcznie, bez zewnętrznej weryfikacji.'",":source==='espn'?'DANE ESPN — rzeczywista historia ligowa. Braki pozostają puste.':'DANE WŁASNE — wprowadzone ręcznie, bez zewnętrznej weryfikacji.'")
    s=s.replace('value="Drużyna A"','value=""',1).replace('value="Drużyna B"','value=""',1)
    s=s.replace(";demo();",";$('status').textContent='Wybierz mecz i uruchom analizę.';",1)
    s=s.replace('<button id="demo">Załaduj fikcyjne dane demo</button>','<button id="demo" hidden></button>',1)
    s=s.replace('Dane nie są pobierane z internetu.','Historia jest pobierana z ESPN.')
    s=s.replace('Brak automatycznej integracji API i backtestingu w wersji Lite.','Integracja ESPN; brak backtestingu.')
    return s.replace('</script>',JS+'\n</script>',1)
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
