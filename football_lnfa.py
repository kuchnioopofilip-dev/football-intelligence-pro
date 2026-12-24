"""Algerian Ligue 2: read-only official LNFA senior league results.

The public calendar exposes the current season and both groups. Only real
completed scorelines before the analysis date are used; no other stats are
inferred. Superbet remains the source of fixtures, prices and kickoffs.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from io import BytesIO
import gzip
import json
import re
import threading
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from football_open_history import HistoryError
from superbet_odds import team, WARSAW

LEAGUE = 'sb.alg.2'
PROVIDER = 'LNFA'
SOURCE_URL = 'https://lnfa.dz/en/calendar'
BASE = 'https://lnfa.dz/en/'
# The LNFA spelling and bookmaker spelling were compared on the same fixtures.
ALIASES = {team(a): team(b) for a,b in {
    'NRB Nezla': 'IRB Nezla', 'JS Djijel': 'JS Djidjel',
    'USM El Harrach': 'USM Harrach', 'RC Arbaa': 'RCAlarbaa',
}.items()}
_LOCK = threading.RLock()
_CACHE = {}
_TTL = 3 * 3600
_RETRY = 120
_LIMIT = 2 * 1024 * 1024

def identity(name):
    key=team(name)
    return ALIASES.get(key,key)

def fixture_meta(f):
    return {**f, 'homeId':'lnfa:'+identity(f['home']), 'awayId':'lnfa:'+identity(f['away']),
            'historySource':PROVIDER,'historyScope':'ostatnie mecze ligowe Ligue 2, obie grupy',
            'scheduleOnly':False,'analysisAvailable':True,'auditAvailable':False}

def request(path, params=None, html=False):
    if path not in ('calendar','calendar-competitions-data','calendar-rounds-data','calendar-data'):
        raise HistoryError('LNFA: nieobsługiwane źródło.')
    try:
        url=BASE+path+('?' + urlencode(params) if params else '')
        with urlopen(Request(url,headers={'Accept':'text/html' if html else 'application/json',
                     'Accept-Encoding':'identity','User-Agent':'Football-Intelligence-PRO/1.0'}),timeout=10) as r:
            raw=r.read(_LIMIT+1)
        if len(raw)>_LIMIT:raise ValueError('oversize')
        if raw[:2]==b'\x1f\x8b':
            with gzip.GzipFile(fileobj=BytesIO(raw)) as gz:raw=gz.read(_LIMIT+1)
        if len(raw)>_LIMIT:raise ValueError('oversize')
        return raw.decode('utf-8') if html else json.loads(raw)
    except (OSError,ValueError,TypeError,UnicodeError,EOFError) as e:
        raise HistoryError('LNFA: nie udało się pobrać wyników.') from None

def season_id(html, cutoff):
    year=cutoff.year if cutoff.month>=7 else cutoff.year-1
    block=re.search(r'<ul\b[^>]*\bid="calendar-season-selector"[^>]*>(.*?)</ul>',html,re.S)
    if not block:raise HistoryError('LNFA: nie znaleziono listy sezonów.')
    ids=re.findall(r'<button\b[^>]*\bdata-value="([1-9]\d{0,7})"[^>]*>\s*'+str(year)+'/'+str(year+1)+r'\s*</button>',block.group(1),re.S)
    if len(ids)!=1:raise HistoryError('LNFA: brak potwierdzonego sezonu.')
    return int(ids[0])

def valid_id(v):
    return type(v)==int and 0<v<10**9

def parse_match(m, group, rnd, cutoff):
    if not isinstance(m,dict) or not valid_id(m.get('id')) or m.get('live') is not False:return None
    if m.get('category')!='Séniors' or not isinstance(m.get('group'),dict) or m['group'].get('id')!=group or m.get('round')!='Matchday '+str(rnd):return None
    try:played=datetime.strptime(m['date'],'%A %d %B %Y').date()
    except (TypeError,ValueError,KeyError):return None
    if not cutoff-timedelta(days=365)<=played<cutoff:return None
    clubs=[]
    for key in ('homeClub','awayClub'):
        c=m.get(key)
        if not isinstance(c,dict) or not valid_id(c.get('id')) or not isinstance(c.get('name'),str) or not identity(c['name']):return None
        clubs.append((c['id'],c['name'].strip()))
    if clubs[0][0]==clubs[1][0] or identity(clubs[0][1])==identity(clubs[1][1]):return None
    goals=[]
    for key in ('homeScore','awayScore'):
        v=m.get(key)
        if not (type(v)==int or isinstance(v,str) and re.fullmatch(r'\d{1,2}',v)):return None
        if not 0<=int(v)<=50:return None
        goals.append(int(v))
    return {'id':m['id'],'group':group,'date':played.isoformat(),'clubs':clubs,'goals':goals}

def load(cutoff, fetch=request):
    # Cache one complete league read across all fixtures; no per-team scraping.
    with _LOCK:
        now=time.time();old=_CACHE.get(cutoff)
        if old and now-old[0]<(_TTL if old[1] is not None else _RETRY):
            if old[1] is None:raise HistoryError('LNFA: wyniki chwilowo niedostępne.')
            return old[1]
        try:
            season=season_id(fetch('calendar',html=True),cutoff)
            info=fetch('calendar-competitions-data',{'season':season})
            groups=info.get('groups') if isinstance(info,dict) else None
            if not isinstance(groups,list):raise HistoryError('LNFA: brak grup Ligue 2.')
            selected={g['name']:g['id'] for g in groups if isinstance(g,dict) and g.get('name') in ('Centre EST','Centre OUEST') and valid_id(g.get('id'))}
            if set(selected)!= {'Centre EST','Centre OUEST'} or len(set(selected.values()))!=2:raise HistoryError('LNFA: nie potwierdzono obu grup Ligue 2.')
            jobs=[]
            for group in selected.values():
                d=fetch('calendar-rounds-data',{'season':season,'competition':group})
                current=d.get('selectedRoundNumber') if isinstance(d,dict) else None
                rounds=d.get('rounds') if isinstance(d,dict) else None
                if type(current)!=int or not 1<=current<=30 or not isinstance(rounds,list):raise HistoryError('LNFA: niepoprawne kolejki.')
                known={r.get('roundNumber') for r in rounds if isinstance(r,dict)}
                if not set(range(1,current+1)).issubset(known):raise HistoryError('LNFA: niepełna lista kolejek.')
                jobs.extend((group,rnd) for rnd in range(1,current+1))
            def read(job):
                group,rnd=job
                raw=fetch('calendar-data',{'division':group,'season':season,'matchday':rnd})
                if not isinstance(raw,list) or not raw or len(raw)>16:raise HistoryError('LNFA: niepełna kolejka.')
                return [m for r in raw if (m:=parse_match(r,group,rnd,cutoff)) is not None]
            with ThreadPoolExecutor(max_workers=4) as executor:
                batches=list(executor.map(read,jobs))
            seen={}
            for m in (m for batch in batches for m in batch):
                mid=m['id']
                if mid in seen and seen[mid]!=m:raise HistoryError('LNFA: sprzeczne wyniki meczu.')
                seen[mid]=m
            rows=tuple(seen.values())
            if not rows:raise HistoryError('LNFA: brak zakończonych meczów.')
            _CACHE[cutoff]=(time.time(),rows)
        except (HistoryError,ValueError,TypeError,KeyError,AttributeError):
            _CACHE[cutoff]=(time.time(),None)
            raise HistoryError('LNFA: historia sprawdzonych kolejek niedostępna.') from None
        finally:
            while len(_CACHE)>3:_CACHE.pop(next(iter(_CACHE)))
        return rows

def histories(rows, home, away, n):
    names={};group_by_id={}
    for m in rows:
        for club_id,name in m['clubs']:
            names.setdefault(identity(name),set()).add(club_id)
            group_by_id.setdefault(club_id,set()).add(m['group'])
    ids=[names.get(identity(name),set()) for name in (home,away)]
    if any(len(x)!=1 for x in ids):raise HistoryError('LNFA: nie udało się jednoznacznie dopasować drużyn.')
    h,a=(next(iter(x)) for x in ids)
    if h==a or len(group_by_id[h])!=1 or group_by_id[h]!=group_by_id[a]:raise HistoryError('LNFA: niezgodne grupy drużyn.')
    results=[]
    for club_id in (h,a):
        history=[]
        for m in rows:
            clubs=m['clubs'];pair=[c[0] for c in clubs]
            if club_id not in pair:continue
            i=pair.index(club_id);history.append({'date':m['date'],'opponent':clubs[1-i][1],
                'venue':'H' if i==0 else 'A','own':{'Goals':m['goals'][i]},'opp':{'Goals':m['goals'][1-i]},
                'source':PROVIDER,'upstream':SOURCE_URL,'matchId':m['id']})
        counts={}
        for r in history:counts[r['date']]=counts.get(r['date'],0)+1
        safe=sorted((r for r in history if counts[r['date']]==1),key=lambda r:r['date'],reverse=True)
        results.append(safe[:n])
    return results

def history(f,n,today=None,loader=load):
    if f.get('leagueId')!=LEAGUE or not 5<=n<=60:raise HistoryError('LNFA: nieobsługiwana historia.')
    cutoff=min(date.fromisoformat(f['date']),today or datetime.now(WARSAW).date())
    h,a=histories(loader(cutoff),f['home'],f['away'],n)
    if min(len(h),len(a))<5 or any(date.fromisoformat(x[0]['date'])<cutoff-timedelta(days=45) for x in (h,a)):
        raise HistoryError('LNFA: niewystarczająca aktualna historia ligowa.')
    return {'fixture':fixture_meta(f),'historyH':h,'historyA':a,'players':{'teams':[]},'provider':PROVIDER,'sourceUrl':SOURCE_URL,
            'warnings':['Oficjalne wyniki LNFA, tylko gole w pełnym meczu. Brak zweryfikowanych statystyk rożnych, strzałów i zawodników.']}
