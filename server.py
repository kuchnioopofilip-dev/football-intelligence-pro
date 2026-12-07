"""Football Intelligence PRO — authenticated API-Football integration (stdlib only)."""
import os, json, base64, hmac, time, threading, re
from datetime import datetime, timezone, date
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import Request, urlopen
from urllib.parse import urlparse, parse_qs, urlencode
from urllib.error import HTTPError, URLError

BASE='https://v3.football.api-sports.io/'
KEY=os.environ.get('API_FOOTBALL_KEY','')
PASSWORD=os.environ.get('APP_PASSWORD','')
LOCK=threading.Lock(); CACHE={}; COUNT=0; DAY=''
LIMIT=max(1,int(os.environ.get('API_DAILY_LIMIT','100')))
class DataError(Exception): pass

def api(endpoint, **params):
    global COUNT,DAY
    url=BASE+endpoint+'?'+urlencode(params)
    with LOCK:
        now=time.time(); day=datetime.now(timezone.utc).date().isoformat()
        if day!=DAY: DAY=day; COUNT=0
        item=CACHE.get(url)
        ttl=86400 if endpoint=='fixtures/statistics' else 900
        if item and now-item[0]<ttl: return item[1]
        if not KEY: raise DataError('Brak API_FOOTBALL_KEY w ustawieniach Render.')
        if COUNT>=LIMIT: raise DataError('Osiągnięto lokalny limit zapytań API na dziś.')
        COUNT+=1
        try:
            with urlopen(Request(url,headers={'x-apisports-key':KEY,'Accept':'application/json'}),timeout=15) as f: data=json.load(f)
        except HTTPError as e: raise DataError(f'API-Football: HTTP {e.code}. Sprawdź abonament, klucz lub limit.') from None
        except (URLError,TimeoutError,ValueError): raise DataError('Nie udało się odczytać danych API-Football.') from None
        if data.get('errors'): raise DataError('API-Football odmówiło zapytania. Sprawdź limit, dostępne sezony i plan w panelu dostawcy.')
        if not isinstance(data.get('response'),list): raise DataError('Nieoczekiwany format odpowiedzi API.')
        if len(CACHE)>1500: CACHE.clear()
        CACHE[url]=(now,data['response']); return data['response']

def finished(f):
    return f['fixture']['status']['short']=='FT' and all(isinstance(f['goals'].get(k),int) and f['goals'][k]>=0 for k in ('home','away'))
def fixture_info(f):
    return {'id':f['fixture']['id'],'date':f['fixture']['date'],'league':f['league']['name'],'country':f['league']['country'],'home':f['teams']['home']['name'],'away':f['teams']['away']['name']}
def numeric(v):
    if v is None or isinstance(v,bool): return None
    try: n=float(v); return n if 0<=n<=500 else None
    except (ValueError,TypeError): return None

def row(f,team,stats):
    h=f['teams']['home']['id']==team; side='home' if h else 'away'; opp='away' if h else 'home'
    own=stats.get(team,{}); other=stats.get(f['teams'][opp]['id'],{})
    values=['H' if h else 'A',f['goals'][side],f['goals'][opp]]
    for key in ('expected_goals','Corner Kicks','Yellow Cards','Total Shots'):
        values.extend([numeric(own.get(key)),numeric(other.get(key))])
    return ';'.join('' if v is None else str(int(v)) if isinstance(v,float) and v.is_integer() else str(v) for v in values)

def analyze(fid,nh,na,vh,va,details):
    found=api('fixtures',id=fid)
    if not found: raise DataError('Nie znaleziono meczu.')
    f=found[0]; cutoff=min(f['fixture']['timestamp'],int(time.time()))
    league=f['league']['id']; season=f['league']['season']
    all_matches=api('fixtures',league=league,season=season)
    past=[m for m in all_matches if finished(m) and m['fixture']['timestamp']<cutoff]
    if len(past)<10: raise DataError('Za mało zakończonych meczów ligowych w tym sezonie (minimum 10).')
    def history(team,n,venue):
        def match(m):
            h=m['teams']['home']['id']==team; a=m['teams']['away']['id']==team
            return (h and venue in ('all','H')) or (a and venue in ('all','A'))
        return sorted([m for m in past if match(m)],key=lambda m:m['fixture']['timestamp'],reverse=True)[:n]
    h=f['teams']['home']['id']; a=f['teams']['away']['id']; H=history(h,nh,vh); A=history(a,na,va)
    if not H or not A: raise DataError('Brak historii obu drużyn w wybranym zakresie sezonu.')
    stat={}; warnings=[]
    if details:
        for m in {m['fixture']['id']:m for m in H+A}.values():
            mid=m['fixture']['id']
            try:
                resp=api('fixtures/statistics',fixture=mid)
                stat[mid]={s['team']['id']:{x['type']:x['value'] for x in s['statistics']} for s in resp}
            except DataError as e: warnings.append(str(e)); break
    return {'fixture':fixture_info(f),'h':[row(m,h,stat.get(m['fixture']['id'],{})) for m in H], 'a':[row(m,a,stat.get(m['fixture']['id'],{})) for m in A], 'baseH':sum(m['goals']['home'] for m in past)/len(past),'baseA':sum(m['goals']['away'] for m in past)/len(past),'leagueN':len(past),'warnings':warnings,'details':details,'loaded':datetime.now(timezone.utc).isoformat()}

UI='''<div class="card"><h2>Automatyczna analiza • API-Football</h2><p class="muted">Wybierz dzień, ligę i mecz. Analiza korzysta z zakończonych meczów tego samego sezonu ligowego sprzed momentu prognozy. Dane niedostępne pozostają puste.</p><div class="grid"><div><label>Data</label><input id="apiDate" type="date"></div><div><label>Rozgrywki</label><select id="apiLeague"></select></div><div><label>Mecz</label><select id="apiFixture"></select></div></div><label><input type="checkbox" id="apiDetails" style="width:auto" checked> Pobierz również statystyki meczowe (do jednego zapytania na mecz)</label><div class="actions"><button id="apiLoad">Pobierz mecze</button><button id="apiAnalyze" class="primary">Analizuj wybrany mecz</button></div><p id="apiStatus" role="status" class="muted"></p></div>'''
JS='''
let apiFixtures=[];let apiBusy=false;
const apiDate=new Date();$('apiDate').value=apiDate.getFullYear()+'-'+String(apiDate.getMonth()+1).padStart(2,'0')+'-'+String(apiDate.getDate()).padStart(2,'0');
async function callApi(path,params){let r=await fetch('/api/'+path+'?'+new URLSearchParams(params),{cache:'no-store'});let d=await r.json();if(!r.ok)throw Error(d.error||'Błąd serwera');return d;}
function options(id,items){$(id).replaceChildren();for(const [v,t] of items)$(id).add(new Option(t,v));}
function apiSelect(){let league=$('apiLeague').value;options('apiFixture',apiFixtures.filter(f=>f.country+' / '+f.league===league).map(f=>[String(f.id),f.home+' – '+f.away]));}
function busy(on){apiBusy=on;for(let id of ['apiLoad','apiAnalyze','apiDate','apiLeague','apiFixture','apiDetails'])$(id).disabled=on;}
$('apiLeague').onchange=apiSelect;
$('apiLoad').onclick=async()=>{if(apiBusy)return;busy(true);$('apiStatus').textContent='Pobieranie meczów…';apiFixtures=[];options('apiLeague',[]);options('apiFixture',[]);try{apiFixtures=await callApi('fixtures',{date:$('apiDate').value});let leagues=[...new Set(apiFixtures.map(f=>f.country+' / '+f.league))].sort((a,b)=>a.localeCompare(b));options('apiLeague',leagues.map(l=>[l,l]));apiSelect();$('apiStatus').textContent='Pobrano '+apiFixtures.length+' meczów. '+(apiFixtures.length?'Wybierz mecz i kliknij Analizuj.':'Wybierz inną datę dostępną w Twoim planie.');}catch(e){$('apiStatus').textContent=e.message;}finally{busy(false)}};
$('apiAnalyze').onclick=async()=>{if(apiBusy||!$('apiFixture').value)return;busy(true);$('apiStatus').textContent='Pobieranie historii i statystyk…';try{let d=await callApi('analysis',{id:$('apiFixture').value,nh:$('nh').value,na:$('na').value,vh:$('vh').value,va:$('va').value,details:$('apiDetails').checked?'1':'0'});$('home').value=d.fixture.home;$('away').value=d.fixture.away;$('histH').value=d.h.join('\\n');$('histA').value=d.a.join('\\n');$('baseH').value=d.baseH.toFixed(5);$('baseA').value=d.baseA.toFixed(5);source='api';if(!recalc())throw Error($('err').textContent);$('apiStatus').textContent='API-Football: '+d.h.length+' / '+d.a.length+' meczów; średnie z '+d.leagueN+' wyników. '+(d.warnings.length?'Niepełne statystyki: '+d.warnings.join(' '):'Pobrano '+new Date(d.loaded).toLocaleString('pl-PL')+'.');}catch(e){$('apiStatus').textContent=e.message;}finally{busy(false)}};
'''

def html():
    s=Path(__file__).with_name('index.html').read_text(encoding='utf-8')
    return s.replace('<section id="analysis" class="active">','<section id="analysis" class="active">'+UI,1).replace(":'DANE WŁASNE — wprowadzone ręcznie, bez zewnętrznej weryfikacji.'",":source==='api'?'DANE API-FOOTBALL — historia ligowa. Braki pozostają puste.':'DANE WŁASNE — wprowadzone ręcznie, bez zewnętrznej weryfikacji.'").replace('Dane nie są pobierane z internetu.','Dane można pobrać z API w zakładce Analiza meczu.').replace('Brak automatycznej integracji API i backtestingu w wersji Lite.','Średnie ligowe są aktualizowane po pobraniu danych API. Brak backtestingu.').replace('</script>',JS+'\n</script>',1)

class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt,*args): pass # no headers or query data in logs
    def send(self,status,data,mime='application/json',auth=False):
        b=data.encode('utf-8'); self.send_response(status);self.send_header('Content-Type',mime+'; charset=utf-8');self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Content-Length',str(len(b)))
        if auth:self.send_header('WWW-Authenticate','Basic realm="Football Intelligence PRO"')
        self.end_headers();self.wfile.write(b)
    def do_GET(self):
        p=urlparse(self.path); q=parse_qs(p.query)
        if p.path=='/health':return self.send(200,'{"ok":true}')
        if not PASSWORD:return self.send(503,'Ustaw APP_PASSWORD w Render.', 'text/plain')
        expected='Basic '+base64.b64encode(('filip:'+PASSWORD).encode()).decode()
        if not hmac.compare_digest(self.headers.get('Authorization',''),expected):return self.send(401,'Zaloguj się.', 'text/plain',True)
        def val(k,default=''):return q.get(k,[default])[0]
        try:
            if p.path=='/':return self.send(200,html(),'text/html')
            if p.path=='/api/fixtures':
                d=date.fromisoformat(val('date')).isoformat(); data=[fixture_info(f) for f in api('fixtures',date=d,timezone='Europe/Warsaw')]
            elif p.path=='/api/analysis':
                fid=int(val('id')); nh=int(val('nh','10').replace('all','30'));na=int(val('na','10').replace('all','30'));vh=val('vh','all');va=val('va','all')
                if fid<1 or not 1<=nh<=30 or not 1<=na<=30 or vh not in ('all','H','A') or va not in ('all','H','A'):raise ValueError()
                data=analyze(fid,nh,na,vh,va,val('details')=='1')
            else:return self.send(404,'{"error":"Nie znaleziono"}')
            self.send(200,json.dumps(data,ensure_ascii=False))
        except DataError as e:self.send(400,json.dumps({'error':str(e)},ensure_ascii=False))
        except (ValueError,TypeError):self.send(400,'{"error":"Niepoprawne parametry"}')
        except Exception:self.send(502,'{"error":"Nie udało się przetworzyć danych dostawcy."}')
if __name__=='__main__':ThreadingHTTPServer(('0.0.0.0',int(os.environ.get('PORT','8000'))),Handler).serve_forever()
