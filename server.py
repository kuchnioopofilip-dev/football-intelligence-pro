import os, json, base64, hmac, time, threading, re, math, traceback
from html import escape as html_escape
from collections import OrderedDict
from datetime import datetime, timezone, date, timedelta
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import Request, urlopen
from urllib.parse import urlparse, parse_qs, urlencode
from urllib.error import HTTPError, URLError
from zoneinfo import ZoneInfo
from concurrent.futures import ThreadPoolExecutor

import nba
import background_scans
import football_availability
import superbet_public as superbet_odds
import journal_results
import nba_coupons
import eurobasket
import hockey_data
import hockey_coupons
import tennis
import football_discovery
import app_auth
import football_open_history as open_history
import football_lnfa as lnfa
import football_scanner_backup as scanner_backup
from football_leagues import EXTRA_ESPN, EXTRA_LABELS, EXTRA_CUP_HISTORY

# Public mode is the owner's requested default. Login can be restored
# by setting APP_REQUIRE_LOGIN=1 without changing the existing password.
REQUIRE_LOGIN=os.environ.get('APP_REQUIRE_LOGIN','0').strip().lower() in ('1','true','yes','on')
PASSWORD=os.environ.get('APP_PASSWORD','')
AUTH=app_auth.AuthStore()
WARSAW=ZoneInfo('Europe/Warsaw')
LOCK=threading.Lock()
CACHE=OrderedDict()
CACHE_BYTES=0
CACHE_LIMIT=24*1024*1024
ESPN_GATE=threading.BoundedSemaphore(4)
API_GATE=threading.BoundedSemaphore(2)
ESPN_LEAGUES={
 'eng.1':('Anglia','Premier League'),'eng.2':('Anglia','Championship'),
 'esp.1':('Hiszpania','La Liga'),'ger.1':('Niemcy','Bundesliga'),
 'ita.1':('Włochy','Serie A'),'fra.1':('Francja','Ligue 1'),
 'ned.1':('Holandia','Eredivisie'),'por.1':('Portugalia','Primeira Liga'),'tur.1':('Turcja','Süper Lig'),'ksa.1':('Arabia Saudyjska','Saudi Pro League'),
 'pol.1':('Polska','Ekstraklasa'),'uefa.champions':('Europa','Liga Mistrzów'),
 'uefa.europa':('Europa','Liga Europy'),'uefa.europa.conf':('Europa','Liga Konferencji'),
 'esp.copa_del_rey':('Hiszpania','Copa del Rey'),
 'eng.league_cup':('Anglia','Carabao Cup (EFL Cup)'),
 'ita.coppa_italia':('Włochy','Coppa Italia')
}
ESPN_LEAGUES.update(EXTRA_ESPN)
CUP_HISTORY={'ita.coppa_italia':('ita.1','ita.2'),'esp.copa_del_rey':('esp.1','esp.2'),'eng.league_cup':('eng.1','eng.2','eng.3','eng.4')}
CUP_HISTORY.update(EXTRA_CUP_HISTORY)
ESPN_LABELS={'eng.1': 'Premier League', 'eng.2': 'Championship', 'esp.1': 'La Liga', 'ger.1': 'Bundesliga', 'ita.1': 'Serie A', 'fra.1': 'Ligue 1', 'ned.1': 'Eredivisie', 'por.1': 'Primeira Liga', 'tur.1': 'Süper Lig (Turcja)', 'ksa.1': 'Saudi Pro League (Arabia Saudyjska)', 'pol.1': 'Ekstraklasa', 'uefa.champions': 'Liga Mistrzów', 'uefa.europa': 'Liga Europy', 'uefa.europa.conf': 'Liga Konferencji', 'esp.copa_del_rey': 'Copa del Rey (Hiszpania)', 'eng.league_cup': 'Carabao Cup (Anglia)', 'ita.coppa_italia': 'Coppa Italia (Włochy)'}
ESPN_LABELS.update(EXTRA_LABELS)

class DataError(Exception): pass

def espn(league,endpoint,**params):
    global CACHE_BYTES
    if league not in ESPN_LEAGUES: raise DataError('Nieobsługiwana liga ESPN.')
    if endpoint not in ('scoreboard','summary','injuries') and not re.fullmatch(r'teams/\d+/roster',endpoint): raise ValueError()
    url='https://site.api.espn.com/apis/site/v2/sports/soccer/'+league+'/'+endpoint+'?'+urlencode(params)
    now=time.time()
    with LOCK:
        item=CACHE.get(url)
        if item and now-item[0]<item[2]:
            CACHE.move_to_end(url)
            raw=item[1]
        else:
            raw=None
            if item:
                CACHE_BYTES-=len(item[1])
                del CACHE[url]
    if raw is not None: return json.loads(raw)
    try:
        with ESPN_GATE:
            with urlopen(Request(url,headers={'Accept':'application/json'}),timeout=10) as response:
                raw=response.read(12*1024*1024+1)
        if len(raw)>12*1024*1024: raise DataError('ESPN: odpowiedź przekracza bezpieczny limit rozmiaru.')
        data=json.loads(raw)
    except HTTPError as e:
        raise DataError(f'ESPN: HTTP {e.code}. Źródło odmówiło odpowiedzi lub jest niedostępne.') from None
    except (URLError,TimeoutError,ValueError):
        raise DataError('ESPN: brak prawidłowej odpowiedzi źródła.') from None
    if not isinstance(data,dict): raise DataError('ESPN: nieoczekiwany format danych.')
    ttl=86400 if endpoint=='summary' and (data.get('header',{}).get('competitions') or [{}])[0].get('status',{}).get('type',{}).get('completed') else 120 if endpoint=='injuries' else 300
    # Keep compact JSON bytes, not the much larger decoded Python object trees.
    if len(raw)<=CACHE_LIMIT//4:
        with LOCK:
            old=CACHE.pop(url,None)
            if old: CACHE_BYTES-=len(old[1])
            while CACHE and (CACHE_BYTES+len(raw)>CACHE_LIMIT or len(CACHE)>=180):
                _,old=CACHE.popitem(last=False)
                CACHE_BYTES-=len(old[1])
            CACHE[url]=(time.time(),raw,ttl)
            CACHE_BYTES+=len(raw)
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
        'league': f['league']['name'], 'leagueId':f['league']['id'],
        'country': f['league']['country'],
        'homeId': str(f['teams']['home']['id']), 'awayId': str(f['teams']['away']['id']),
        'home': f['teams']['home']['name'],
        'away': f['teams']['away']['name']
    }


def half_scores(competitor,total):
    # ESPN linescores are goals per period, not cumulative. Require both
    # regulation halves and verify their sum against the final score.
    if type(total) is not int or total<0: return None
    lines=competitor.get('linescores')
    # A confirmed full-time score of zero implies zero in each regulation half.
    if not lines and total==0: return [0,0]
    if not isinstance(lines,list) or len(lines)!=2: return None
    periods={}
    for i,item in enumerate(lines,1):
        if not isinstance(item,dict): return None
        p=item.get('period',i)
        if isinstance(p,dict): p=p.get('number',p.get('value'))
        try: period=int(p)
        except (ValueError,TypeError): return None
        n=numeric(item.get('value') if item.get('value') is not None else item.get('displayValue'))
        if period not in (1,2) or period in periods or n is None or not n.is_integer(): return None
        periods[period]=int(n)
    if set(periods)!={1,2} or sum(periods.values())!=total: return None
    return [periods[1],periods[2]]

def summary_matches(data, match, final=True):
    """Bind the detailed ESPN report to the independently listed fixture."""
    try:
        cs=data['header']['competitions']
        if not isinstance(cs,list) or len(cs)!=1: return False
        c=cs[0]
        if str(c['id'])!=str(match['fixture']['id']): return False
        competitors=c['competitors']
        if not isinstance(competitors,list) or len(competitors)!=2: return False
        sides={t['homeAway']:t for t in competitors}
        if set(sides)!= {'home','away'} or any(str(sides[k]['team']['id'])!=str(match['teams'][k]['id']) for k in sides): return False
        if not final: return True
        status=c['status']['type']
        if not finished(match) or status.get('completed') is not True or status.get('name') not in ('STATUS_FINAL','STATUS_FULL_TIME') or re.search(r'penalt|extra time|aet',str(status.get('detail',''))+' '+str(status.get('description','')),re.I): return False
        for side,t in sides.items():
            value=t.get('score')
            if isinstance(value,dict): value=value.get('value',value.get('displayValue'))
            n=numeric(value)
            if n is None or not n.is_integer() or n!=match['goals'][side]: return False
        return True
    except (KeyError,IndexError,TypeError,AttributeError,ValueError): return False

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

def football_coupon_fixtures(day,leagues):
    res=journal_results.journal_fixtures(day,leagues,espn_events,fixture_info,superbet_odds.team,daily_events=day_matches)
    return {'matches':sorted((f for f in res['fixtures'] if superbet_odds.upcoming(f)),key=lambda f:f['kickoff']),
            'unavailable':res['unavailable'],'provider':'ESPN'}

ALIASES={
 'woncorners':'Corner Kicks','cornerkicks':'Corner Kicks','corners':'Corner Kicks',
 'throwins':'Throw-ins','throwin':'Throw-ins','totalthrowins':'Throw-ins',
 'firsthalfcornerkicks':'Corner Kicks 1H','firsthalfcorners':'Corner Kicks 1H','cornerkicksfirsthalf':'Corner Kicks 1H',
 'firsthalfthrowins':'Throw-ins 1H','throwinsfirsthalf':'Throw-ins 1H',
 'yellowcards':'Yellow Cards','redcards':'Red Cards','totalshots':'Total Shots',
 'shotsontarget':'Shots on Goal','shotsongoal':'Shots on Goal','shotsontarget':'Shots on Goal',
 'expectedgoals':'expected_goals','xg':'expected_goals',
 'foulscommitted':'Fouls','fouls':'Fouls','offsides':'Offsides',
 'saves':'Goalkeeper Saves','possessionpct':'Ball Possession','possession':'Ball Possession',
 'totalpasses':'Total Passes','accuratepasses':'Accurate Passes','passaccuracy':'Pass Accuracy'
}
LABELS={'Corner Kicks':'Rzuty rożne','Corner Kicks 1H':'Rzuty rożne I połowa','Throw-ins':'Auty','Throw-ins 1H':'Auty I połowa','Yellow Cards':'Żółte kartki','Red Cards':'Czerwone kartki','Total Shots':'Strzały','Shots on Goal':'Strzały celne','expected_goals':'xG','Fouls':'Faule','Offsides':'Spalone','Goalkeeper Saves':'Obrony bramkarza','Ball Possession':'Posiadanie piłki (%)','Total Passes':'Podania','Accurate Passes':'Celne podania','Pass Accuracy':'Celność podań (%)','Goals':'Gole','Goals 1H':'Gole w I połowie','Goals 2H':'Gole w II połowie'}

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
                if key in ('Corner Kicks','Yellow Cards','Total Shots','Corner Kicks 1H','Throw-ins','Throw-ins 1H') and (not n.is_integer() or n>500): continue
                stats[key]=n
            except (TypeError,ValueError): continue
        out[tid]=stats
    return out


def add_half_counts(data, stats, match):
    """Use explicit 1H counts or reconcile every event with official FT totals.
    A missing or incomplete event feed must never be treated as a zero count."""
    if not finished(match): return stats
    try: c=data['header']['competitions'][0]
    except (KeyError,IndexError,TypeError): return stats
    if str(c.get('id'))!=str(match['fixture']['id']): return stats
    ids={match['teams'][s]['id'] for s in ('home','away')}
    names={}
    def add_name(tid,name):
        if isinstance(name,str) and name.strip():
            names.setdefault(name.strip().casefold(),set()).add(tid)
    for s in ('home','away'):
        add_name(match['teams'][s]['id'],match['teams'][s]['name'])
    for competitor in c.get('competitors',[]):
        t=competitor.get('team') or {}
        try: tid=int(t.get('id'))
        except (ValueError,TypeError): continue
        if tid in ids:
            for k in ('displayName','shortDisplayName','name','location','abbreviation'):
                add_name(tid,t.get(k))
    def count(v):
        return isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v) and 0<=v<=500 and float(v).is_integer()
    def event_period(item,play):
        p=play.get('period',item.get('period'))
        if isinstance(p,dict): p=p.get('number')
        if p is not None:
            return int(p) if str(p) in ('1','2') else None
        clock=item.get('time') or play.get('clock') or {}
        val=clock.get('displayValue') if isinstance(clock,dict) else clock
        m=re.fullmatch(r"(\d{1,2})(?:\+(\d{1,2}))?['’]?",str(val or '').strip())
        if not m: return None
        minute=int(m.group(1))
        if not 1<=minute<=90 or (m.group(2) and minute not in (45,90)): return None
        return 1 if minute<=45 else 2
    # Commentary and top-level plays are alternative feeds, not additive.
    feeds=[v for v in (data.get('commentary'),data.get('plays')) if isinstance(v,list) and v]
    for full,half,types,prefix in (
        ('Corner Kicks','Corner Kicks 1H',{'corner','cornerkick','woncorners'},r'^Corner(?: kick)?,\s*(.+?)(?:\.\s|[.]$|$)'),
        ('Throw-ins','Throw-ins 1H',{'throwin','throwins'},r'^Throw[- ]?in,\s*(.+?)(?:\.\s|[.]$|$)')
    ):
        for tid in ids:
            row=stats.get(tid,{})
            if half in row and (not count(row[half]) or (count(row.get(full)) and row[half]>row[full])):
                row.pop(half,None)
        if all(count(stats.get(tid,{}).get(half)) for tid in ids): continue
        if not all(count(stats.get(tid,{}).get(full)) for tid in ids): continue
        for feed in feeds:
            totals={tid:[0,0] for tid in ids}
            seen={}
            valid=True
            for item in feed:
                if not isinstance(item,dict): continue
                play=item.get('play') if isinstance(item.get('play'),dict) else item
                typ=play.get('type') or {}
                kinds=[typ.get('text'),typ.get('slug'),typ.get('name')] if isinstance(typ,dict) else [typ]
                typed=any(re.sub(r'[^a-z]','',str(k or '').lower()) in types for k in kinds)
                txt=str(item.get('text') or play.get('text') or '').strip()
                label=re.match(prefix,txt,re.I)
                if not typed and not label: continue
                tid=None
                t=play.get('team') or {}
                if isinstance(t,dict):
                    try: tid=int(t.get('id'))
                    except (ValueError,TypeError): pass
                if label:
                    candidates=names.get(label.group(1).strip().casefold(),set())
                    if len(candidates)==1:
                        named=next(iter(candidates))
                        if tid in ids and named!=tid:
                            valid=False;break
                        tid=named
                    elif tid not in ids:
                        valid=False;break
                p=event_period(item,play)
                if tid not in ids or p not in (1,2):
                    valid=False;break
                eid=play.get('id') or item.get('id') or item.get('sequence')
                if eid is not None:
                    eid=str(eid)
                    if eid in seen:
                        if seen[eid]!=(tid,p): valid=False;break
                        continue
                    seen[eid]=(tid,p)
                totals[tid][p-1]+=1
            if valid and all(sum(totals[tid])==stats[tid][full] for tid in ids):
                # If one explicit 1H value was supplied, it should agree too.
                if not all(half not in stats[tid] or stats[tid][half]==totals[tid][0] for tid in ids): continue
                for tid in ids: stats[tid][half]=totals[tid][0]
                break
    return stats

def row(f,team,stats):
    side='home' if f['teams']['home']['id']==team else 'away'
    opp='away' if side=='home' else 'home'
    own=stats.get(team,{})
    other=stats.get(f['teams'][opp]['id'],{})
    values=['H' if side=='home' else 'A',f['goals'][side],f['goals'][opp]]
    for key in ('expected_goals','Corner Kicks','Yellow Cards','Total Shots'):
        values.extend([numeric(own.get(key)),numeric(other.get(key))])
    return ';'.join('' if v is None else str(int(v)) if isinstance(v,float) and v.is_integer() else str(v) for v in values)


PLAYER_KEYS={
 'totalgoals':'goals','goals':'goals','goalassists':'assists','assists':'assists',
 'totalshots':'shots','shots':'shots','shotsontarget':'shotsOnTarget','shotsongoal':'shotsOnTarget',
 'foulscommitted':'fouls','fouls':'fouls','foulssuffered':'foulsDrawn','foulsdrawn':'foulsDrawn','wasfouled':'foulsDrawn',
 'yellowcards':'yellowCards','redcards':'redCards','offsides':'offsides','saves':'saves','goalsconceded':'goalsConceded',
 'minutes':'minutes','minutesplayed':'minutes','minsplayed':'minutes','totalpasses':'passes','passes':'passes',
 'accuratepasses':'accuratePasses','passaccuracy':'passAccuracy','tackles':'tackles','totaltackles':'tackles',
 'interceptions':'interceptions','clearances':'clearances','blockedshots':'blockedShots',
 'expectedgoals':'xG','xg':'xG','expectedassists':'xA','xa':'xA','shotassists':'keyPasses','keypasses':'keyPasses'
}
PLAYER_LABELS={'goals':'Bramki','assists':'Asysty','shots':'Strzały','shotsOnTarget':'Strzały celne','fouls':'Faule popełnione','foulsDrawn':'Faule na zawodniku','yellowCards':'Żółte kartki','redCards':'Czerwone kartki','offsides':'Spalone','saves':'Obrony','goalsConceded':'Bramki stracone','minutes':'Minuty','passes':'Podania','accuratePasses':'Celne podania','passAccuracy':'Celność podań (%)','tackles':'Odbiory','interceptions':'Przechwyty','clearances':'Wybicia','blockedShots':'Zablokowane strzały','xG':'xG','xA':'xA','keyPasses':'Kluczowe podania'}
def player_identity(p):
    a=p.get('athlete') if isinstance(p.get('athlete'),dict) else p
    if not isinstance(a,dict): return None
    aid=str(a.get('id',''))
    name=a.get('displayName') or a.get('fullName') or a.get('shortName')
    if not aid.isdigit() or not name: return None
    pos=p.get('position') or a.get('position') or {}
    pos=(pos.get('displayName') or pos.get('name') or pos.get('abbreviation') or '') if isinstance(pos,dict) else str(pos)
    return {'id':aid,'name':str(name),'position':pos,'jersey':str(p.get('jersey') or a.get('jersey') or '')}
def player_numeric(raw):
    if isinstance(raw,bool) or raw is None: return None
    if isinstance(raw,str): raw=raw.strip().rstrip('%').replace(',','.')
    try:
        n=float(raw)
        return n if math.isfinite(n) and 0<=n<=10000 else None
    except (ValueError,TypeError): return None
def player_stats(items):
    result={}
    if not isinstance(items,list): return result
    for item in items:
        if not isinstance(item,dict): continue
        name=str(item.get('name') or item.get('label') or item.get('displayName') or '')
        norm=re.sub(r'[^a-z]','',name.lower())
        key=PLAYER_KEYS.get(norm) or name
        raw=item.get('value')
        if raw is None: raw=item.get('displayValue')
        n=player_numeric(raw)
        if key and n is not None: result[key]=n
    return result
def sub_flag(value):
    return value if isinstance(value,bool) else value.get('didSub') if isinstance(value,dict) else None
def summary_players(data):
    out={}
    for team in data.get('rosters') or []:
        if not isinstance(team,dict): continue
        tid=str((team.get('team') or {}).get('id',''))
        if not tid.isdigit(): continue
        players={}
        for p in team.get('roster') or []:
            if not isinstance(p,dict): continue
            identity=player_identity(p)
            if not identity: continue
            stats=player_stats(p.get('stats') or p.get('statistics'))
            starter=p.get('starter') if isinstance(p.get('starter'),bool) else None
            sub=sub_flag(p.get('subbedIn'))
            played=True if starter is True or sub is True or stats.get('minutes',0)>0 else False if starter is False and sub is False else None
            players[identity['id']]={**identity,'starter':starter,'played':played,'stats':stats}
        out[tid]=players
    # Some ESPN summaries expose a separate player box score. Merge named
    # fields only when explicitly aligned with the source's labels.
    for team in (data.get('boxscore') or {}).get('players') or []:
        if not isinstance(team,dict): continue
        tid=str((team.get('team') or {}).get('id',''))
        if not tid.isdigit(): continue
        players=out.setdefault(tid,{})
        for group in team.get('statistics') or []:
            if not isinstance(group,dict): continue
            names=group.get('names') or group.get('keys') or []
            for p in group.get('athletes') or []:
                if not isinstance(p,dict): continue
                identity=player_identity(p)
                if not identity: continue
                stats=p.get('stats') or []
                if isinstance(stats,list) and stats and isinstance(stats[0],dict): values=player_stats(stats)
                elif isinstance(names,list) and isinstance(stats,list) and len(names)==len(stats):
                    values=player_stats([{'name':k,'value':v} for k,v in zip(names,stats)])
                else: values={}
                row=players.setdefault(identity['id'],{**identity,'starter':None,'played':None,'stats':{}})
                row['stats'].update(values)
                if values.get('minutes',0)>0: row['played']=True
    return out
def squad_players(data):
    out={}
    def walk(items):
        if not isinstance(items,list): return
        for p in items:
            if not isinstance(p,dict): continue
            if isinstance(p.get('items'),list): walk(p['items']); continue
            if isinstance(p.get('athletes'),list): walk(p['athletes']); continue
            i=player_identity(p)
            if i: out[i['id']]=i
    walk(data.get('athletes') or data.get('roster') or [])
    return out

def player_position_group(pos):
    p=str(pos or '').strip().lower()
    if p in ('g','gk','goalkeeper','goal keeper','goalie','bramkarz'): return 'GK'
    if p in ('d','df','cb','lb','rb','lwb','rwb') or 'defend' in p or 'back' in p: return 'DF'
    if p in ('m','mf','cm','dm','am','lm','rm','cdm','cam') or 'midfield' in p: return 'MF'
    if p in ('f','fw','st','cf','lw','rw','att') or any(k in p for k in ('forward','striker','winger','attack')): return 'FW'
    return None

def player_opponent_context(f,H,A,player_matches):
    # Position-specific opponent allowance from pre-kickoff match summaries.
    # Reference: other defending teams in the available H+A sample, not the league.
    keys=('goals','assists','shots','shotsOnTarget','keyPasses')
    observations={}
    for m in {x['fixture']['id']:x for x in H+A}.values():
        pm=player_matches.get(m['fixture']['id'],{})
        for attack,defence in [('home','away'),('away','home')]:
            attacker=str(m['teams'][attack]['id'])
            defender=str(m['teams'][defence]['id'])
            groups={}
            for p in pm.get(attacker,{}).values():
                pos=player_position_group(p.get('position'))
                if not pos or p.get('played') is not True: continue
                st=p.get('stats',{})
                mins=st.get('minutes')
                for k in keys:
                    v=st.get(k)
                    if isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v) and v>=0:
                        groups.setdefault((pos,k),[]).append((v,mins))
            for (pos,k),vals in groups.items():
                observations.setdefault((pos,k),[]).append((defender,vals))
    result={}
    for side in ('home','away'):
        other='away' if side=='home' else 'home'
        tid=str(f['teams'][other]['id'])
        out={}
        for (pos,k),rows in observations.items():
            target=[v for d,v in rows if d==tid]
            reference=[v for d,v in rows if d!=tid]
            if len(target)<5 or len(reference)<5: continue
            def measured(groups):
                allrows=[x for group in groups for x in group]
                minutes=[x for x in allrows if isinstance(x[1],(int,float)) and 0<x[1]<=130]
                return allrows,minutes
            ta,tm=measured(target); ra,rm=measured(reference)
            if len(ta)<8 or len(ra)<8: continue
            use90=len(tm)>=.8*len(ta) and len(rm)>=.8*len(ra)
            if use90:
                x=90*sum(v for v,n in tm)/sum(n for v,n in tm)
                y=90*sum(v for v,n in rm)/sum(n for v,n in rm)
            else:
                x=sum(v for v,n in ta)/len(ta); y=sum(v for v,n in ra)/len(ra)
            if y<=0: continue
            weight=len(target)/(len(target)+15)
            factor=max(.8,min(1.2,1+weight*(x/y-1)))
            out.setdefault(pos,{})[k]={'factor':factor,'targetN':len(target),'referenceN':len(reference),'targetMean':x,'referenceMean':y,'unit':'per90' if use90 else 'appearance'}
        result[side]=out
    return result

def build_player_report(league,f,H,A,player_matches,include_availability=False):
    warnings=[]
    teams=[]
    contexts=player_opponent_context(f,H,A,player_matches)
    target={};injuries=[];target_data=None
    future=f['fixture']['timestamp']>int(time.time())
    try:
        target_data=espn(league,'summary',event=f['fixture']['id'])
        if not summary_matches(target_data,f,final=False):
            target_data=None
            raise DataError('ESPN: niezgodna tożsamość składu.')
        target=summary_players(target_data)
        if future:
            for group in target_data.get('injuries',[]) or []:
                if not isinstance(group,dict): continue
                tid=str((group.get('team') or {}).get('id') or '')
                for injury in group.get('injuries',[]) or []:
                    if not isinstance(injury,dict): continue
                    a=injury.get('athlete') or {}
                    status=injury.get('status') or (injury.get('type') or {}).get('description')
                    if a.get('displayName') and isinstance(status,str):
                        injuries.append({'teamId':tid,'name':a['displayName'],'status':status})
    except (DataError,AttributeError,TypeError,KeyError,ValueError) as e: warnings.append('Skład / nieobecności: '+str(e))
    for side,matches in [('home',H),('away',A)]:
        team=f['teams'][side]; tid=str(team['id']); catalog={}
        for m in matches:
            mid=m['fixture']['id']
            for aid,p in player_matches.get(mid,{}).get(tid,{}).items():
                entry=catalog.setdefault(aid,{**{k:p[k] for k in ('id','name','position','jersey')},'history':[],'inSquad':False,'matchRoster':False,'starter':None})
                # Do not silently convert missing stats / bench appearances into zero.
                if p['played'] is not True: continue
                opponent=next((x['name'] for x in m['teams'].values() if str(x['id'])!=tid),'')
                venue='H' if str(m['teams']['home']['id'])==tid else 'A'
                entry['history'].append({'date':fixture_info(m)['date'],'id':mid,'competition':m['league']['name'],'kickoff':m['fixture']['timestamp'],'opponentId':str(next(x['id'] for x in m['teams'].values() if str(x['id'])!=tid)),'opponent':opponent,'venue':venue,'starter':p['starter'],'position':p['position'],'stats':p['stats']})
        # A current club roster is not historical evidence. Only request for upcoming fixtures.
        roster={}
        if future:
            try: roster=squad_players(espn(league,'teams/'+tid+'/roster'))
            except DataError as e: warnings.append(team['name']+': '+str(e))
        for aid,p in roster.items():
            entry=catalog.setdefault(aid,{**p,'history':[],'matchRoster':False,'starter':None})
            entry['inSquad']=True
        for aid,p in target.get(tid,{}).items():
            entry=catalog.setdefault(aid,{**{k:p[k] for k in ('id','name','position','jersey')},'history':[],'inSquad':False})
            entry['matchRoster']=True;entry['starter']=p['starter']
        active=bool(roster or target.get(tid))
        players=sorted(catalog.values(),key=lambda x:(not x.get('matchRoster',False),not x.get('inSquad',False),-len(x['history']),x['name']))
        teams.append({'id':tid,'name':team['name'],'side':side,'opponentContext':contexts.get(side,{}),'rosterAvailable':bool(roster),'matchRosterAvailable':bool(target.get(tid)),'players':players,'historyMatches':len(matches),'sourceMatches':sum(bool(player_matches.get(m['fixture']['id'],{}).get(tid)) for m in matches)})
    result={'teams':teams,'labels':PLAYER_LABELS,'warnings':warnings,'future':future,'injuries':injuries}
    if include_availability:
        try:
            availability=football_availability.build_report(league,f,H,A,player_matches,target_data,target,espn)
            result['availability']=availability
            if availability.get('teams'):
                result['injuries']=[{'teamId':t['id'],'name':e['name'],'status':e['status']} for t in availability['teams'] for e in t['entries']]
        except Exception as e:
            print('Football availability: '+type(e).__name__,flush=True)
            result['availability']={'source':'ESPN','available':False,'reason':'Nie udało się potwierdzić danych dostępności.'}
    return result


def scanner_availability(league,f,H,A):
    """Fetch only availability and the verified starting-XI history needed by
    the goal model. Avoid all player-roster/count/referee queries in fast scans."""
    unavailable=lambda reason: {'teams':[],'availability':{'source':'ESPN','available':False,'reason':reason}}
    now=time.time()
    if not now<f['fixture']['timestamp']<=now+football_availability.HORIZON or f['fixture']['status'].get('name') not in football_availability.PRE:
        return unavailable('Raport dostępności tylko przed meczem w ciągu 36 godzin.')
    target_data=None; target={}
    try:
        data=espn(league,'summary',event=f['fixture']['id'])
        if football_availability.summary_pre(data,f,f['fixture']['timestamp']):
            target_data=data
            target=summary_players(data)
    except (DataError,TypeError,AttributeError,KeyError,ValueError):pass
    try:
        report=football_availability.build_report(league,f,H,A,{},target_data,target,espn)
        # No verified absence or published XI => no need for historical player boxes.
        candidates={}
        histories={'home':H,'away':A}
        for t in report.get('teams',[]):
            if t['lineup'] or any(e['id'] and e['weight'] is not None for e in t['entries']):
                for m in histories[t['side']]:
                    candidates[m['fixture']['id']]=m
        def fetch(m):
            mid=m['fixture']['id']
            try:
                data=espn(m['league']['id'],'summary',event=mid)
                if summary_matches(data,m):return mid,summary_players(data)
            except (DataError,TypeError,AttributeError,KeyError,ValueError):pass
            return mid,{}
        with ThreadPoolExecutor(max_workers=3) as pool:
            boxes=dict(pool.map(fetch,candidates.values()))
        teams=[]
        for t in report.get('teams',[]):
            tid=t['id']; catalog={}
            for m,hs in zip(histories[t['side']],t['history']):
                mid=m['fixture']['id']
                box=boxes.get(mid,{}).get(tid,{}) if mid in candidates else {}
                hs['starters']=football_availability.complete_xi(box)
                if not hs['starters']:continue
                for aid in hs['starters']:
                    player=box[aid]
                    if not t['lineup'] and not any(e['id']==aid for e in t['entries']):continue
                    p=catalog.setdefault(aid,{'id':aid,'name':player['name'],'position':player['position'],'history':[]})
                    p['history'].append({'id':mid,'starter':True,'position':player['position'],'stats':player['stats']})
            teams.append({'id':tid,'side':t['side'],'players':list(catalog.values())})
        return {'teams':teams,'availability':report}
    except Exception as e:
        print('Scanner availability: '+type(e).__name__,flush=True)
        return unavailable('Nie udało się potwierdzić danych dostępności.')



def model_history_rows(past):
    return [{'id':m['fixture']['id'],'t':m['fixture']['timestamp'],'h':str(m['teams']['home']['id']),'a':str(m['teams']['away']['id']),'hg':m['goals']['home'],'ag':m['goals']['away'],'competition':m['league']['id'],'ht':[m['halves']['home'][0],m['halves']['away'][0]] if set(m.get('halves',{}))=={'home','away'} else None} for m in sorted(past,key=lambda x:(x['fixture']['timestamp'],x['fixture']['id'])) if type(m['goals']['home']) is int and type(m['goals']['away']) is int and min(m['goals']['home'],m['goals']['away'])>=0]

def model_history(league,day):
    if league not in ESPN_LEAGUES: raise DataError('Nieobsługiwana liga.')
    end=min(date.fromisoformat(day),datetime.now(WARSAW).date())
    begin=end-timedelta(days=365)
    cutoff=min(int(time.time()),int(datetime.combine(end+timedelta(days=1),datetime.min.time(),tzinfo=WARSAW).timestamp()))
    raw={}
    month=begin.replace(day=1)
    while month<=end:
        for m in espn_events(league,month.strftime('%Y%m')):
            if begin<=datetime.fromtimestamp(m['fixture']['timestamp'],WARSAW).date()<=end and finished(m) and m['fixture']['timestamp']+3*3600<=cutoff:
                raw[m['fixture']['id']]=m
        month=(month.replace(day=28)+timedelta(days=4)).replace(day=1)
    return {'history':model_history_rows(raw.values()),'cutoff':cutoff,'date':end.isoformat(),'provider':'ESPN'}

def strength_history(league,day):
    if league not in CUP_HISTORY: return model_history(league,day)
    end=min(date.fromisoformat(day),datetime.now(WARSAW).date())
    cutoff=min(int(time.time()),int(datetime.combine(end+timedelta(days=1),datetime.min.time(),tzinfo=WARSAW).timestamp()))
    past,base,baseline,warnings=cup_history_pool(league,cutoff)
    return {'history':model_history_rows(past),'cutoff':cutoff,'date':end.isoformat(),'provider':'ESPN','warnings':warnings}

def model_details(league,ids,kind):
    if league not in ESPN_LEAGUES or kind not in ('team','player') or not 1<=len(ids)<=12: raise ValueError()
    def fetch(mid):
        try:
            d=espn(league,'summary',event=mid)
            c=(d.get('header',{}).get('competitions') or [{}])[0]
            if str(c.get('id'))!=str(mid) or not c.get('status',{}).get('type',{}).get('completed'): return None
            if kind=='player':
                players=summary_players(d)
                return {'id':mid,'players':{tid:[{'id':p['id'],'position':p['position'],'stats':p['stats']} for p in rows.values() if p['played'] is True] for tid,rows in players.items()}}
            stats=espn_stats(d)
            return {'id':mid,'stats':{str(t):{k:v for k,v in row.items() if k in ('Corner Kicks','Yellow Cards','Total Shots')} for t,row in stats.items()}}
        except (DataError,TypeError,AttributeError,KeyError,ValueError): return None
    with ThreadPoolExecutor(max_workers=3) as pool:
        result=list(pool.map(fetch,ids))
    return {'details':[x for x in result if x is not None],'requested':len(ids),'received':sum(x is not None for x in result)}

def match_referee(data):
    # Accept only explicitly identified main referees, not assistants/VAR.
    candidates=[]
    for group in ((data.get('gameInfo') or {}).get('officials'),(data.get('header') or {}).get('competitions')):
        if not isinstance(group,list): continue
        if group and isinstance(group[0],dict) and 'officials' in group[0]: group=group[0].get('officials') or []
        for o in group:
            if not isinstance(o,dict): continue
            roles=[o.get('position'),o.get('type'),o.get('role')]
            labels=[]
            for role in roles:
                if isinstance(role,dict): labels.extend(str(role.get(k,'')).strip().lower() for k in ('name','displayName','text','abbreviation'))
                elif isinstance(role,str): labels.append(role.strip().lower())
            if not any(x in ('referee','main referee','head referee','center referee','centre referee','ref') for x in labels): continue
            if any('assistant' in x or 'video' in x or 'fourth' in x or 'var' in x for x in labels): continue
            person=o.get('official') or o
            name=person.get('displayName') or person.get('fullName') or person.get('name')
            if isinstance(name,str) and name.strip(): candidates.append({'name':name.strip(),'id':str(person.get('id') or '')})
    names={re.sub(r'\s+',' ',x['name']).casefold() for x in candidates}
    return candidates[0] if len(names)==1 else None

def same_referee(a,b):
    if not a or not b: return False
    if a['id'] and b['id']: return a['id']==b['id']
    return re.sub(r'\s+',' ',a['name']).casefold()==re.sub(r'\s+',' ',b['name']).casefold()

def referee_totals(stats,home,away):
    result={}
    for label,aliases in [('yellow',['Yellow Cards']),('red',['Red Cards','redCards']),('fouls',['Fouls Committed','Fouls','foulsCommitted']),('penalties',['Penalty Kicks Awarded','Penalties Awarded'])]:
        vals=[]
        for tid in (home,away):
            row=stats.get(tid,{})
            value=next((row[k] for k in aliases if k in row),None)
            if isinstance(value,(int,float)) and not isinstance(value,bool) and math.isfinite(value) and value>=0 and int(value)==value: vals.append(int(value))
        if len(vals)==2: result[label]=sum(vals)
    return result

def match_context(league,f,past,stat,officials,h2h):
    try: official=match_referee(espn(league,'summary',event=f['fixture']['id']))
    except (DataError,TypeError,AttributeError,KeyError,ValueError): official=None
    hrows=[]
    for m in h2h:
        mid=m['fixture']['id'];info=fixture_info(m)
        hrows.append({'fixture':info,'totals':referee_totals(stat.get(mid,{}),m['teams']['home']['id'],m['teams']['away']['id'])|({'corners':sum(stat[mid][t]['Corner Kicks'] for t in (m['teams']['home']['id'],m['teams']['away']['id']))} if mid in stat and all('Corner Kicks' in stat[mid].get(t,{}) for t in (m['teams']['home']['id'],m['teams']['away']['id'])) else {})})
    sample=[]
    for m in sorted(past,key=lambda x:x['fixture']['timestamp'],reverse=True):
        mid=m['fixture']['id']
        if same_referee(official,officials.get(mid)):
            sample.append({'fixture':fixture_info(m),'totals':referee_totals(stat.get(mid,{}),m['teams']['home']['id'],m['teams']['away']['id'])})
    return {'h2h':hrows,'referee':official,'refereeHistory':sample,'officialsKnown':sum(x is not None for x in officials.values()),'summariesChecked':len(officials)}

def cup_history_pool(league,cutoff,history_days=365):
    end=datetime.fromtimestamp(cutoff,WARSAW).date()
    begin=end-timedelta(days=history_days)
    sources=(league,)+CUP_HISTORY[league]
    months=[]
    month=begin.replace(day=1)
    while month<=end:
        months.append(month.strftime('%Y%m'))
        month=(month.replace(day=28)+timedelta(days=4)).replace(day=1)
    def collect(task):
        comp,m=task
        try:
            rows=espn_events(comp,m)
            return comp,[x for x in rows if finished(x) and x['fixture']['timestamp']+3*3600<=cutoff and begin<=datetime.fromtimestamp(x['fixture']['timestamp'],WARSAW).date()<=end],None
        except DataError as e: return comp,[],comp+': '+str(e)
    pools={k:{} for k in sources}; warnings=[]
    with ThreadPoolExecutor(max_workers=4) as pool:
        for comp,rows,error in pool.map(collect,[(c,m) for c in sources for m in months]):
            for x in rows: pools[comp][x['fixture']['id']]=x
            if error: warnings.append(error)
    all_rows={}
    for comp in sources:
        all_rows.update(pools[comp])
    base=list(pools[league].values())
    baseline=league
    if len(base)<10:
        baseline=CUP_HISTORY[league][0]
        base=list(pools[baseline].values())
    return list(all_rows.values()),base,baseline,list(dict.fromkeys(warnings))

def goal_timeline(data,m):
    # ESPN keyEvents can include shootout or duplicate entries. Never infer
    # an unobserved goal: require score reconciliation for both teams and halves.
    events=data.get('keyEvents')
    if not isinstance(events,list): return None
    ids={str(m['teams'][s]['id']):s for s in ('home','away')}
    goals=[];seen=set()
    for e in events:
        if not isinstance(e,dict): continue
        if e.get('scoringPlay') is not True: continue
        typ=e.get('type') or {}
        text=str(typ.get('text','')) if isinstance(typ,dict) else str(typ)
        if re.search(r'shootout|missed|disallowed|overturned',text,re.I): continue
        if text and not re.search(r'goal|penalty',text,re.I): continue
        side=ids.get(str((e.get('team') or {}).get('id')))
        clock=e.get('clock') or {}
        val=clock.get('displayValue') if isinstance(clock,dict) else clock
        match=re.fullmatch(r"(\d{1,3})(?:\+(\d{1,2}))?['’]?",str(val or '').strip())
        if side is None or match is None: return None
        minute=int(match.group(1)); added=int(match.group(2) or 0)
        if not 1<=minute<=90 or (added and minute not in (45,90)): return None
        period=1 if minute<=45 else 2
        eid=str(e.get('id') or '')
        if eid:
            if eid in seen: continue
            seen.add(eid)
        goals.append({'side':side,'minute':minute,'added':added,'period':period})
    if any(sum(g['side']==side for g in goals)!=m['goals'][side] for side in ('home','away')): return None
    halves=summary_halves(data,m)
    for side,hs in halves.items():
        if any(sum(g['side']==side and g['period']==i+1 for g in goals)!=hs[i] for i in range(2)): return None
    return sorted(goals,key=lambda g:(g['period'],g['minute'],g['added']))

def confirmed_summary_halves(data,match,timeline=None):
    """Use official period scores or a complete, reconciled scoring timeline."""
    if not finished(match): return {}
    try: c=data['header']['competitions'][0]
    except (KeyError,IndexError,TypeError): return {}
    if str(c.get('id'))!=str(match['fixture']['id']): return {}
    confirmed=summary_halves(data,match)
    existing=match.get('halves',{})
    if len(confirmed)==2: return confirmed
    if timeline is None:
        try: timeline=goal_timeline(data,match)
        except (TypeError,AttributeError,KeyError,ValueError): timeline=None
    if timeline is None: return confirmed
    derived={side:[sum(g['side']==side and g['period']==p for g in timeline) for p in (1,2)] for side in ('home','away')}
    if any(sum(derived[side])!=match['goals'][side] for side in derived): return confirmed
    if any(hs!=derived[side] for source in (existing,confirmed) for side,hs in source.items() if side in derived): return confirmed
    return derived

def espn_analyze(league,fid,day,nh,na,vh,va,halves_only=False,history_days=365,include_availability=False,compact_only=False):
    f=next((x for x in day_matches(league,day) if x['fixture']['id']==fid),None)
    if f is None: raise DataError('ESPN: nie znaleziono meczu w wybranym dniu.')
    cutoff=min(f['fixture']['timestamp'],int(time.time()))
    history_warnings=[]
    baseline=league
    if league in CUP_HISTORY:
        past,base_past,baseline,history_warnings=cup_history_pool(league,cutoff,history_days)
    else:
        end=datetime.fromtimestamp(cutoff,WARSAW).date()
        begin=end-timedelta(days=history_days)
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
        base_past=past
    if len(base_past)<10: raise DataError('ESPN: za mało potwierdzonych wyników do średniej odniesienia (minimum 10).')
    def history(team,n,venue):
        return sorted([m for m in past if any(m['teams'][s]['id']==team and venue in ('all',v) for s,v in [('home','H'),('away','A')])],key=lambda m:m['fixture']['timestamp'],reverse=True)[:n]
    h=f['teams']['home']['id']; a=f['teams']['away']['id']
    H=history(h,nh,vh); A=history(a,na,va)
    if not H or not A: raise DataError('ESPN: brak historii jednej z drużyn w dostępnych ligach i pucharze. Gospodarze: '+str(len(H))+', goście: '+str(len(A))+'.')
    if league in CUP_HISTORY and min(len(H),len(A))<3: raise DataError('ESPN: za mało potwierdzonych spotkań do prognozy pucharowej (minimum 3 na drużynę).')
    stat={}; warnings=list(history_warnings); player_matches={}
    if league in CUP_HISTORY:
        warnings.append('Historia pucharowa uzupełniona innymi rozgrywkami ESPN. Gospodarze: '+', '.join(sorted({m['league']['name'] for m in H}))+'. Goście: '+', '.join(sorted({m['league']['name'] for m in A}))+'. Średnia odniesienia: '+ESPN_LEAGUES[baseline][1]+'.')
    h2h=sorted([m for m in past if {m['teams']['home']['id'],m['teams']['away']['id']}=={h,a}],key=lambda m:m['fixture']['timestamp'],reverse=True)[:10]
    selected={m['fixture']['id']:m for m in H+A+([] if halves_only or compact_only else h2h)}
    officials={};timelines={}
    ids=list(selected)
    halves={mid:dict(m.get('halves',{})) for mid,m in selected.items()}
    if compact_only: ids=[]
    elif halves_only: ids=[mid for mid in ids if set(halves[mid])!={'home','away'}]
    def fetch(mid):
        try:
            data=espn(selected[mid]['league']['id'],'summary',event=mid)
            if not summary_matches(data,selected[mid]): raise DataError('ESPN: niezgodne szczegóły meczu '+str(mid)+'.')
            if halves_only: return mid,{},confirmed_summary_halves(data,selected[mid]),{},None,None,None
            try: players=summary_players(data)
            except (TypeError,AttributeError,KeyError,ValueError): players={}
            try: official=match_referee(data)
            except (TypeError,AttributeError,KeyError,ValueError): official=None
            try: timeline=goal_timeline(data,selected[mid])
            except (TypeError,AttributeError,KeyError,ValueError): timeline=None
            values=espn_stats(data)
            try: add_half_counts(data,values,selected[mid])
            except (TypeError,AttributeError,KeyError,ValueError): pass
            return mid,values,confirmed_summary_halves(data,selected[mid],timeline),players,official,timeline,None
        except (DataError,TypeError,AttributeError,KeyError,ValueError) as e: return mid,{},{},{},None,None,str(e)
    with ThreadPoolExecutor(max_workers=3) as pool:
        for mid,values,hp,players,official,timeline,error in pool.map(fetch,ids):
            stat[mid]=values; halves[mid].update(hp); player_matches[mid]=players; officials[mid]=official;timelines[mid]=timeline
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
            result.append({'date':fixture_info(m)['date'],'opponent':m['teams'][opp]['name'],'competition':m['league']['name'],'id':m['fixture']['id'],'playerBoxComplete':bool(player_matches.get(m['fixture']['id'],{}).get(str(team))),'kickoff':m['fixture']['timestamp'],'goalTimeline':[{**g,'side':'own' if g['side']==side else 'opp'} for g in timelines[m['fixture']['id']]] if timelines.get(m['fixture']['id']) is not None else None,'opponentId':str(m['teams'][opp]['id']),'venue':'H' if side=='home' else 'A','own':own,'opp':other})
        return result
    eh=expanded(H,h); ea=expanded(A,a)
    if halves_only or compact_only:
        league_halves=[m['halves'] for m in base_past if set(m.get('halves',{}))=={'home','away'}]
        league_split={side:{'first':sum(x[side][0] for x in league_halves),'total':sum(sum(x[side]) for x in league_halves)} for side in ('home','away')}
        result={'fixture':fixture_info(f),'strengthHistory':model_history_rows(past),'historyH':eh,'historyA':ea,
            'halfLeague':{'n':len(league_halves),'sides':league_split},'h':[row(m,h,{}) for m in H],'a':[row(m,a,{}) for m in A],
            'baseH':sum(m['goals']['home'] for m in base_past)/len(base_past),'baseA':sum(m['goals']['away'] for m in base_past)/len(base_past),
            'leagueN':len(base_past),'baselineName':ESPN_LEAGUES[baseline][1],'warnings':list(dict.fromkeys(warnings))}
        if include_availability:result['players']=scanner_availability(league,f,H,A)
        result['generatedAt']=int(time.time())
        return result
    keys=sorted({k for x in eh+ea for side in ('own','opp') for k in x[side]})
    extra=[]
    for k in keys:
        item={'label':LABELS.get(k,k)}
        for name,rows in [('h',eh),('a',ea)]:
            for side in ('own','opp'):
                vals=[x[side][k] for x in rows if k in x[side]]
                item[name+side]={'n':len(vals),'mean':sum(vals)/len(vals) if vals else None}
        extra.append(item)
    league_halves=[m['halves'] for m in base_past if set(m.get('halves',{}))=={'home','away'}]
    league_split={side:{'first':sum(x[side][0] for x in league_halves),'total':sum(sum(x[side]) for x in league_halves)} for side in ('home','away')}
    try:
        player_report=build_player_report(league,f,H,A,player_matches,include_availability=include_availability)
    except Exception as e:
        print('ESPN player report: '+type(e).__name__,flush=True)
        player_report={'teams':[],'labels':PLAYER_LABELS,'warnings':['Nie udało się przetworzyć danych zawodników ESPN. Analiza drużyn pozostaje dostępna.']}
    return {'context':match_context(league,f,past,stat,officials,h2h),'modelHistory':model_history_rows([m for m in past if m['league']['id']==league]),'strengthHistory':model_history_rows(past),'rest':{side: [m['fixture']['timestamp'] for m in sorted([x for x in past if any(x['teams'][k]['id']==f['teams'][side]['id'] for k in ('home','away'))],key=lambda x:x['fixture']['timestamp'],reverse=True)[:30]] for side in ('home','away')},'players':player_report,'generatedAt':int(time.time()),'halfLeague':{'n':len(league_halves),'sides':league_split},'fixture':fixture_info(f),'h':[row(m,h,stat.get(m['fixture']['id'],{})) for m in H],
      'a':[row(m,a,stat.get(m['fixture']['id'],{})) for m in A],
      'baseH':sum(m['goals']['home'] for m in base_past)/len(base_past),'baseA':sum(m['goals']['away'] for m in base_past)/len(base_past),
      'leagueN':len(base_past),'baselineName':ESPN_LEAGUES[baseline][1],'warnings':list(dict.fromkeys(warnings)),'provider':'ESPN','extra':extra,
      'historyH':eh,'historyA':ea,'covered':sum(bool(stat.get(mid)) for mid in ids),'requested':len(ids)}


def archive_day(league,day,with_predictions=True):
    matches=day_matches(league,day)
    now=int(time.time())
    upcoming=[f for f in matches if f['fixture']['timestamp']>now and f['fixture']['status'].get('name') in ('STATUS_SCHEDULED','STATUS_PRE_GAME','STATUS_DELAYED','')]
    result=[{'fixture':fixture_info(f),'leagueId':league} for f in matches]
    if not with_predictions or not upcoming:
        return {'matches':result,'generatedAt':now,'warning':''}
    baseline=league
    if league in CUP_HISTORY:
        past,base_past,baseline,history_warnings=cup_history_pool(league,now)
    else:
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
        base_past=past
    if len(base_past)<10:
        return {'matches':result,'generatedAt':int(time.time()),'warning':'Za mało zakończonych spotkań do średniej odniesienia.'}
    league_halves=[m['halves'] for m in base_past if set(m.get('halves',{}))=={'home','away'}]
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
            result.append({'id':m['fixture']['id'],'opponentId':str(m['teams'][opp]['id']),'venue':'H' if side=='home' else 'A','own':own,'opp':other})
        return result
    strength_rows=model_history_rows(past)
    by_id={m['fixture']['id']:m for m in upcoming}
    for item in result:
        f=by_id.get(item['fixture']['id'])
        if not f or f['fixture']['timestamp']<=int(time.time()): continue
        h=f['teams']['home']['id']; a=f['teams']['away']['id']; H=history(h); A=history(a)
        if len(H)<3 or len(A)<3: continue
        item['data']={'fixture':item['fixture'],'strengthHistory':strength_rows,'historyH':expanded(H,h),'historyA':expanded(A,a),'halfLeague':{'n':len(league_halves),'sides':league_split},
            'h':[row(m,h,{}) for m in H],'a':[row(m,a,{}) for m in A],
            'baseH':sum(m['goals']['home'] for m in base_past)/len(base_past),'baseA':sum(m['goals']['away'] for m in base_past)/len(base_past),'leagueN':len(base_past),'baselineName':ESPN_LEAGUES[baseline][1]}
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
const espnLeagues=__ESPN_LEAGUES_JSON__;
for(const [id,name] of Object.entries(espnLeagues)) $('espnLeague').add(new Option(name,id));
async function callApi(path,params){
    let r;
    try{r=await fetch('/api/'+path+'?'+new URLSearchParams(params),{cache:'no-store'});}
    catch(e){throw Error('Brak połączenia z serwerem. Ponów analizę po przywróceniu połączenia.');}
    if(r.status===401)throw Error('Sesja logowania wygasła. Odśwież stronę i zaloguj się ponownie.');
    const type=r.headers.get('content-type')||'';
    if(!type.includes('application/json'))throw Error('Serwer chwilowo niedostępny (HTTP '+r.status+'). Ponów analizę. Dane nie zostały zastąpione przykładowymi.');
    let d;try{d=await r.json();}catch(e){throw Error('Niekompletna odpowiedź serwera. Ponów analizę.');}
    if(!r.ok)throw Error(d.error||'Błąd serwera HTTP '+r.status);return d;
}
function clearAnalysis(){
    M=null;espnReport=null;source='manual';
    if(typeof advancedClear==='function')advancedClear();
    $('baseH').value=$('baseA').value=$('xw').value='';
    $('modelDataStatus').textContent='Wybierz mecz i uruchom analizę. Średnie i udział xG uzupełnią się automatycznie.';
    $('update').disabled=true;
    if(typeof renderPlayers==='function')renderPlayers(null);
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
        for(const f of apiFixtures){
            $('apiFixture').add(new Option(f.time+' | '+f.home+' – '+f.away,String(f.id)));
            if(typeof archiveMerge==='function')try{await archiveMerge({fixture:f,leagueId:f.leagueId||$('espnLeague').value});}catch(e){console.warn('Archiwum:',e.message);}
        }
        if(typeof archiveAutoKick==='function')archiveAutoKick();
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
        const histories=[parse(d.h.join('\n')),parse(d.a.join('\n'))];
        const coverage=histories.flatMap(rows=>['xg','xa'].map(k=>({n:rows.filter(r=>Number.isFinite(r[k])).length,total:rows.length})));
        const useXg=coverage.every(v=>v.n>=3&&v.n>=Math.ceil(v.total*.5));
        $('xw').value=useXg?'0.5':'0';
        $('modelDataStatus').textContent='Średnie z ESPN: '+d.leagueN+' zakończonych spotkań ('+(d.baselineName||d.fixture.league)+') przed analizowanym meczem. '+(useXg?'xG używane (waga 50%).':'xG wyłączone: brak wystarczającej próby. Model wykorzystuje rzeczywiste bramki.')+' Pokrycie xG / xGA (gospodarze, goście): '+coverage.map(v=>v.n+'/'+v.total).join(', ')+'.';
        source='espn';espnReport=d;
        if(!recalc())throw Error($('err').textContent);
        $('update').disabled=false;
        renderExtra(d);
        if(typeof renderPlayers==='function')renderPlayers(d.players);
        const halfSnapshot=renderHalves(d);
        if(typeof advancedMatch==='function'){try{advancedMatch(d,M);}catch(e){console.warn('PRO+',e.message);}}
        if(typeof archiveSaveDetailed==='function') archiveSaveDetailed(d,M,halfSnapshot).catch(e=>console.warn('Archiwum:',e.message));
        $('apiStatus').textContent='ESPN: '+d.h.length+' / '+d.a.length+' meczów; statystyki szczegółowe: '+d.covered+'/'+d.requested+'. Średnia odniesienia: '+d.leagueN+' wyników ('+(d.baselineName||d.fixture.league)+'). '+d.warnings.join(' ');
    }catch(e){$('apiStatus').textContent=e.message;}
    finally{busy(false);}
};
function renderHalves(d,model=M,halfLife=get('half',0,100),render=true){
    const target=$('halfOutput');
    if(!model||!d){if(render)target.textContent='Najpierw przeanalizuj mecz.';return null;}
    const valid=rows=>(rows||[]).filter(r=>['Goals 1H','Goals 2H'].every(k=>Number.isFinite(r.own?.[k])&&Number.isFinite(r.opp?.[k])));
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
$('update').onclick=()=>{
    if(!espnReport)return;
    if(recalc())renderHalves(espnReport);
};
loadFixtures();
'''

ARCHIVE_UI='''<div class="card"><h2>Archiwum meczów i prognoz</h2><p class="muted">Mecze wszystkich obsługiwanych lig. Prognozy zamrożone przed rozpoczęciem spotkania; rzeczywisty wynik aktualizowany osobno. Zapis na tym urządzeniu.</p><div class="grid"><div><label>Data</label><input id="archiveDate" type="date"></div><div><label>Liga</label><select id="archiveLeague"><option value="all">Wszystkie ligi</option></select></div><div><label>Widok</label><select id="archiveFilter"><option value="all">Wszystkie mecze</option><option value="predicted">Z prognozą</option><option value="finished">Zakończone</option></select></div></div><div class="actions"><button class="primary" id="archiveSync">Pobierz mecze z tej daty</button><button id="archiveExport">Eksportuj kopię archiwum</button><button id="archiveImport">Wczytaj kopię</button><input id="archiveFile" type="file" accept="application/json" hidden></div><p id="archiveStatus" role="status" class="muted"></p><div id="archiveList"></div></div><div id="archiveDetail"></div>'''


PLAYER_UI='''<div class="card"><h2>Zawodnicy obu drużyn</h2><p class="muted">Składy i występy z ESPN. Statystyki tylko z meczów sprzed analizowanego spotkania. Prognozy warunkowe — nie gwarantują występu.</p><div id="playerStatus" role="status" class="muted">Najpierw wybierz i przeanalizuj mecz.</div><div class="grid"><div><label>Drużyna</label><select id="playerTeam"></select></div><div><label>Zawodnik</label><select id="playerPick"></select></div><div><label>Ostatnie występy</label><select id="playerN"><option value="5">5</option><option value="10" selected>10</option><option value="15">15</option><option value="20">20</option><option value="30">30</option></select></div><div><label>Miejsce</label><select id="playerVenue"><option value="all">Wszystkie</option><option value="H">U siebie</option><option value="A">Na wyjeździe</option></select></div></div></div><div id="playerOutput"></div>'''


def html():
    s=Path(__file__).with_name('index.html').read_text(encoding='utf-8')
    s=s.replace('</head>','<meta name="theme-color" content="#161421"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/app-icon-192.png"><link rel="stylesheet" href="/app-mobile.css"></head>',1)
    s=s.replace('<section id="analysis" class="active">','<section id="analysis" class="active">'+UI,1)
    s=s.replace('<button data-tab="markets">Prawdopodobieństwa</button>','<button data-tab="markets">Prawdopodobieństwa</button><button data-tab="halves">Połowy / HT-FT</button>',1)
    s=s.replace('<button data-tab="settings">Ustawienia / eksport</button>','<button data-tab="archive">Archiwum meczów</button><button data-tab="settings">Ustawienia / eksport</button>',1)
    s=s.replace('<button data-tab="archive">Archiwum meczów</button>','<button data-tab="players">Zawodnicy</button><button data-tab="scanner">Skaner dnia</button><button data-tab="archive">Archiwum meczów</button>',1)
    s=s.replace('<button data-tab="archive">Archiwum meczów</button>','<button data-tab="archive">Archiwum meczów</button><button data-tab="backtest">Skuteczność</button>',1)
    s=s.replace('<button data-tab="backtest">Skuteczność</button>','<button data-tab="backtest">Skuteczność</button><button data-tab="models">Modele PRO</button>',1)
    s=s.replace('<button data-tab="models">Modele PRO</button>','<button data-tab="models">Modele PRO</button><button data-tab="context">H2H / Sędzia</button>',1)
    s=s.replace('<button data-tab="analysis">','<button data-tab="nba">Koszykówka / NBA</button><button data-tab="analysis">',1) if '<button data-tab="analysis">' in s else s.replace('<button data-tab="markets">','<button data-tab="nba">Koszykówka / NBA</button><button data-tab="markets">',1)
    s=s.replace('<button data-tab="models">Modele PRO</button>','<button data-tab="models">Modele PRO</button><button data-tab="advanced">Silnik PRO+</button>',1)
    s=s.replace('<button data-tab="archive">Archiwum meczów</button>','<button data-tab="journal">Bet Journal</button><button data-tab="archive">Archiwum meczów</button>',1)
    s=s.replace('<section id="data">','<section id="halves"><div id="halfOutput">Najpierw przeanalizuj mecz.</div></section><section id="data">',1)
    s=s.replace('<div id="summary"></div>','<div id="summary"></div><div id="espnExtra"></div>',1)
    s=s.replace("let M=null,source='demo';","let M=null,source='manual';",1)
    s=s.replace(":'DANE WŁASNE — wprowadzone ręcznie, bez zewnętrznej weryfikacji.'",":source==='espn'?'DANE ESPN — rzeczywista historia ligowa. Braki pozostają puste.':'DANE WŁASNE — wprowadzone ręcznie, bez zewnętrznej weryfikacji.'")
    s=s.replace('value="Drużyna A"','value=""',1).replace('value="Drużyna B"','value=""',1)
    s=s.replace(";demo();",";$('status').textContent='Wybierz mecz i uruchom analizę.';",1)
    s=s.replace('<button id="demo">Załaduj fikcyjne dane demo</button>','<button id="demo" hidden></button>',1)
    s=s.replace('Dane nie są pobierane z internetu.','Historia jest pobierana z ESPN.')
    s=s.replace('id="baseH" value="1.5"','id="baseH" readonly placeholder="Automatycznie z ESPN"')
    s=s.replace('id="baseA" value="1.2"','id="baseA" readonly placeholder="Automatycznie z ESPN"')
    s=s.replace('id="xw" value="0.5"','id="xw" readonly placeholder="Automatycznie"')
    s=s.replace('Udział xG (0–1)','Automatyczny udział xG (0–1)')
    s=s.replace('Wartości domyślne są przykładowe, nie stanowią aktualnej średniej żadnej ligi. Parametry nie były wytrenowane na danych historycznych. Brak automatycznej integracji API i backtestingu w wersji Lite.','<span id="modelDataStatus">Wybierz mecz i uruchom analizę. Średnie oraz udział xG są automatyczne.</span><br>Okres półtrwania 8 i regresja 3 to domyślne parametry modelu; ich zmiana jest opcjonalna. Nie są statystykami ESPN. Nie trzeba uzupełniać żadnych pól ręcznie.')
    s=s.replace('<section id="halves">','<section id="archive">'+ARCHIVE_UI+'</section><section id="halves">',1)
    s=s.replace('<section id="archive">','<section id="players">'+PLAYER_UI+'</section><section id="scanner"></section><section id="archive">',1)
    s=s.replace('<section id="archive">','<section id="backtest"></section><section id="nba"></section><section id="nbaCoupons"></section><section id="footballCoupons"></section><section id="hockeyCoupons"></section><section id="tennisCoupons"></section><section id="couponTracker"></section><section id="favorites"></section><section id="models"></section><section id="advanced"></section><section id="journal"></section><section id="context"><div id="contextOutput"></div></section><section id="archive">',1)
    s=s.replace('<button data-tab="nba">Koszykówka / NBA</button>','<button data-tab="nba">Koszykówka / NBA</button><button data-tab="nbaCoupons">Kupony koszykówki</button><button data-tab="footballCoupons">Kupony piłkarskie</button><button data-tab="hockeyCoupons">Kupony hokejowe</button><button data-tab="tennisCoupons">Tenis ATP / WTA</button><button data-tab="couponTracker">Skuteczność typów</button><button data-tab="favorites">Ulubione</button>',1)
    s=s.replace('<div class="dash-tool-grid">','<div id="ctHomeQuick" class="ct-quick"><button type="button" data-fi-go="nbaCoupons"><span>KOSZYKÓWKA</span><strong>Kupony koszykówki</strong></button><button type="button" data-fi-go="footballCoupons"><span>PIŁKA NOŻNA</span><strong>Kupony piłkarskie</strong></button><button type="button" data-fi-go="hockeyCoupons"><span>HOKEJ</span><strong>Kupony hokejowe</strong></button><button type="button" data-fi-go="tennisCoupons"><span>TENIS</span><strong>ATP / WTA</strong></button><button type="button" data-fi-go="couponTracker"><span>HISTORIA</span><strong>Skuteczność</strong></button></div><div id="ctInstall" class="card ct-install" hidden><div><strong>Football Intelligence na telefonie</strong><small id="ctInstallHint">Dodaj aplikację do ekranu głównego.</small></div><button id="ctInstallBtn" type="button" class="primary">Zainstaluj</button></div><div class="dash-tool-grid">',1)
    return s.replace('</script>',JS.replace('__ESPN_LEAGUES_JSON__',json.dumps(ESPN_LABELS,ensure_ascii=False))+'\n'+Path(__file__).with_name('archive.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('players.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('scanner.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('backtest.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('models.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('market_tests.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('context.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('nba.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('advanced.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('nba_pro.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('journal.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('football_availability.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('model_router.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('superbet_value.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('mobile_ui.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('journal_auto.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('coupon_tools.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('nba_coupons.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('football_coupons.js').read_text(encoding='utf-8').replace('__FOOTBALL_BACKUP_JSON__',json.dumps({k:v[1]+' ('+v[0]+')' for k,v in superbet_odds.SCHEDULE_ONLY.items()},ensure_ascii=False))+'\n'+Path(__file__).with_name('hockey_coupons.js').read_text(encoding='utf-8').replace('__HOCKEY_LEAGUES_JSON__',json.dumps({k:v[0] for k,v in hockey_data.LEAGUES.items()},ensure_ascii=False))+'\n'+Path(__file__).with_name('tennis_coupons.js').read_text(encoding='utf-8').replace('__TENNIS_LEAGUES_JSON__',json.dumps(tennis.LEAGUES,ensure_ascii=False))+'\n'+Path(__file__).with_name('app_mobile.js').read_text(encoding='utf-8')+'\n'+Path(__file__).with_name('workspace_ui.js').read_text(encoding='utf-8')+'\n</script>',1)
# Shared dispatch: normal HTTP API and finite background jobs use the same
# providers, identities, validation and timestamps.
SCAN_PATHS={'superbet/quotes','football/coupon-fixtures','football/coupon-history',
            'hockey/coupon-fixtures','hockey/coupon-quotes','hockey/coupon-history',
            'tennis/coupon-fixtures','tennis/coupon-quotes','tennis/coupon-history',
            'nba/fixtures','nba/coupon-quotes','nba/coupon-history',
            'eurobasket/fixtures','eurobasket/coupon-quotes','eurobasket/coupon-history'}
SCAN_JOBS=background_scans.ScanManager()

def scan_api(path,params):
    val=lambda k,default='':str(params.get(k,default))
    league=val('league');d=date.fromisoformat(val('date'));today=datetime.now(WARSAW).date()
    if path=='nba/fixtures':
        return {'matches':nba.fixtures(d.isoformat()),'provider':'ESPN'}
    if not today<=d<=today+timedelta(days=7):raise ValueError()
    if path=='football/coupon-fixtures':
        days=int(val('days','1'))
        if days not in (1,3,7) or not (league=='all' or football_discovery.league_valid(league)):raise ValueError()
        return football_discovery.schedule(d,league,min(days,(today+timedelta(days=8)-d).days),val('preview','0')=='1',ESPN_LABELS,espn_events,fixture_info)
    if path in ('superbet/quotes','football/coupon-history'):
        if league in open_history.FOLDERS or league==lnfa.LEAGUE:
            fid=val('id')
            if not re.fullmatch(r'sb-[1-9]\d*',fid):raise ValueError()
            f=next((x for x in superbet_odds.extra_fixtures(d) if x['id']==fid and x['leagueId']==league),None)
        else:
            fid=int(val('id'))
            if fid<1 or league not in superbet_odds.LEAGUES:raise ValueError()
            if path=='superbet/quotes':
                fixtures=[fixture_info(x) for x in day_matches(league,d.isoformat())]
                f=next((x for x in fixtures if int(x['id'])==fid),None)
            else:
                f=next((fixture_info(x) for x in day_matches(league,d.isoformat()) if x['fixture']['id']==fid),None)
        if f is None:raise DataError('Nie znaleziono potwierdzonego meczu.')
        if path=='superbet/quotes':return superbet_odds.quotes(f,d,league)
        n=int(val('n','10'))
        if not 5<=n<=60:raise ValueError()
        if not superbet_odds.upcoming(f):raise DataError('Mecz nie jest dostępny przed rozpoczęciem.')
        if league in open_history.FOLDERS or league==lnfa.LEAGUE:
            data=(lnfa.history if league==lnfa.LEAGUE else open_history.history)(f,n,today=today)
            if not superbet_odds.upcoming(f):raise DataError('Mecz nie jest już dostępny przed rozpoczęciem.')
            return data
        report=espn_analyze(league,fid,d.isoformat(),n,n,'all','all',history_days=730 if n>35 else 365)
        if not superbet_odds.upcoming(report['fixture']):raise DataError('Mecz nie jest już dostępny przed rozpoczęciem.')
        return {k:report[k] for k in ('fixture','historyH','historyA','players','warnings','provider')}
    if path.startswith(('hockey/','tennis/')):
        is_tennis=path.startswith('tennis/')
        mod=tennis if is_tennis else hockey_coupons
        valid=tennis.league_valid if is_tennis else hockey_data.league_id_valid
        if path.endswith('/coupon-fixtures'):
            days=int(val('days','1'))
            if days not in (1,3,7) or not (league=='all' or valid(league)):raise ValueError()
            return mod.fixtures(d,league,days)
        fid=val('id')
        if not valid(league) or not re.fullmatch(r'sb-[1-9]\d{0,14}',fid):raise ValueError()
        if path.endswith('/coupon-quotes'):return mod.quotes(d,league,fid)
        n=int(val('n','10'))
        if not 5<=n<=(30 if is_tennis else 60):raise ValueError()
        return mod.history(d,league,fid,n)
    if path.startswith('eurobasket/'):
        if league not in eurobasket.LEAGUES:raise ValueError()
        if path=='eurobasket/fixtures':return eurobasket.fixtures(d,league)
        fid=val('id')
        if not re.fullmatch(r'eb-[EU]\d{4}-[1-9]\d{0,3}',fid):raise ValueError()
        if path=='eurobasket/coupon-quotes':return eurobasket.quotes(d,league,fid)
        n=int(val('n','10'))
        if not 5<=n<=60:raise ValueError()
        return eurobasket.analyze(d,league,fid,n)
    if path in ('nba/coupon-quotes','nba/coupon-history'):
        mid=val('id')
        if not mid.isdigit():raise ValueError()
        if path=='nba/coupon-quotes':
            f=next((x for x in nba.fixtures(d.isoformat()) if x['id']==mid),None)
            if not f:raise DataError('Nie znaleziono meczu NBA.')
            return nba_coupons.quotes(f,d)
        n=int(val('n','10'))
        if not 5<=n<=60:raise ValueError()
        return nba.analyze(d.isoformat(),mid,n)
    raise ValueError()

def background_dispatch(path,params):
    # A single background worker shares the existing API concurrency limit.
    # It never sends HTTP requests to this service or forwards credentials.
    with API_GATE:
        try:return scan_api(path,params)
        except (DataError,nba.NBAError,superbet_odds.OddsError,open_history.HistoryError,hockey_data.HockeyError,tennis.TennisError,eurobasket.EuroBasketError) as e:
            raise RuntimeError(str(e)) from None
        except (ValueError,TypeError):
            raise RuntimeError('Niepoprawne parametry lub mecz już niedostępny.') from None
        except Exception as e:
            print('Background scan provider failure: '+type(e).__name__,flush=True)
            raise RuntimeError('Źródło danych chwilowo niedostępne.') from None

def background_plan(raw):
    if not isinstance(raw,dict):raise ValueError()
    sport=raw.get('sport');league=raw.get('league');day=raw.get('date');days=raw.get('days');n=raw.get('n')
    if not isinstance(league,str) or not isinstance(day,str) or type(days)!=int or type(n)!=int or days not in (1,3,7):
        raise ValueError()
    validators={'football':football_discovery.league_valid,'hockey':hockey_data.league_id_valid,'tennis':tennis.league_valid,
                'nba':lambda l:l in ('nba','euroleague','eurocup')}
    if sport not in validators or not (league=='all' or validators[sport](league)) or not 5<=n<=(30 if sport=='tennis' else 60):
        raise ValueError()
    d=date.fromisoformat(day);today=datetime.now(WARSAW).date()
    if not today<=d<=today+timedelta(days=7):raise ValueError()
    # NBA uses individual dates; other adapters retain the original requested
    # range in the key and apply their existing seven-day limit internally.
    if sport=='nba':days=min(days,(today+timedelta(days=8)-d).days)
    return {'sport':sport,'league':league,'date':d.isoformat(),'days':days,'n':n}


class Handler(BaseHTTPRequestHandler):

    def log_message(self, fmt, *args):
        pass

    def send(self, status, data,
             mime='application/json', auth=False, headers=None):

        b = data if isinstance(data,bytes) else data.encode('utf-8')

        self.send_response(status)

        self.send_header(
            'Content-Type',
            mime if mime.startswith('image/') else mime + '; charset=utf-8'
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

        for k,v in (headers or {}).items():
            self.send_header(k,v)

        self.end_headers()
        self.wfile.write(b)

    def login_page(self, error='', status=200):
        page=Path(__file__).with_name('login.html').read_text(encoding='utf-8')
        return self.send(status,page.replace('__ERROR__',html_escape(error)),'text/html',headers={
            'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
            'X-Frame-Options':'DENY',
            'Referrer-Policy':'no-referrer'
        })

    def authorized(self):
        if AUTH.valid(self.headers.get('Cookie',''),PASSWORD):
            return True
        provided=self.headers.get('Authorization','')
        if not provided or not PASSWORD:
            return False
        if not AUTH.allowed(self.client_address[0]):
            return False
        expected='Basic '+base64.b64encode(('filip:'+PASSWORD).encode()).decode()
        # Correct legacy Basic credentials still work for existing clients.
        # Reject malformed/non-ASCII headers rather than throwing an error.
        try:
            valid=hmac.compare_digest(provided.encode('ascii'),expected.encode('ascii'))
        except UnicodeEncodeError:
            valid=False
        if valid:
            AUTH.clear_attempts(self.client_address[0])
        return valid

    def background_post(self,path):
        if REQUIRE_LOGIN and (not PASSWORD or not self.authorized()):
            return self.send(401,'{"error":"Zaloguj się ponownie."}')
        origin=self.headers.get('Origin');host=self.headers.get('Host','')
        allowed={'https://'+host}
        if host.startswith(('127.0.0.1:','localhost:')):allowed.add('http://'+host)
        if self.headers.get('Sec-Fetch-Site')=='cross-site' or (origin and origin not in allowed):
            return self.send(403,'{"error":"Niedozwolone żądanie."}')
        try:
            if self.headers.get('Content-Type','').split(';',1)[0].strip().lower()!='application/json' or self.headers.get('Transfer-Encoding'):raise ValueError()
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=4096:raise ValueError()
            self.connection.settimeout(8)
            body=json.loads(self.rfile.read(length))
            if not isinstance(body,dict) or not isinstance(body.get('token'),str) or not background_scans.TOKEN.fullmatch(body['token']):raise ValueError()
            token=body['token']
            if path.endswith('/start'):
                data=SCAN_JOBS.start(token,background_plan(body.get('plan')),background_dispatch)
            else:
                data={'cancelled':SCAN_JOBS.cancel(token)}
            return self.send(200,json.dumps(data,ensure_ascii=False))
        except RuntimeError as e:return self.send(429,json.dumps({'error':str(e)},ensure_ascii=False))
        except (ValueError,TypeError,UnicodeError,OSError):return self.send(400,'{"error":"Nieprawidłowe ustawienia skanu w tle."}')

    def do_POST(self):
        path=urlparse(self.path).path
        if path in ('/api/background-scan/start','/api/background-scan/cancel'):
            return self.background_post(path)
        if path!='/login':
            return self.send(404,'{"error":"Nie znaleziono"}')
        if not REQUIRE_LOGIN:
            self.close_connection=True
            return self.send(303,'','text/plain',headers={'Location':'/'})
        if not PASSWORD:
            return self.send(503,'Ustaw APP_PASSWORD w Render.','text/plain')
        # Reject cross-site form submission. Older WebViews may omit
        # Origin / Fetch Metadata, so accept their ordinary same-site form.
        origin=self.headers.get('Origin')
        host=self.headers.get('Host','')
        allowed_origins={'https://'+host}
        if host.startswith(('127.0.0.1:', 'localhost:')):
            allowed_origins.add('http://'+host)
        if self.headers.get('Sec-Fetch-Site')=='cross-site' or (origin and origin not in allowed_origins):
            return self.login_page('Otwórz stronę bezpośrednio i spróbuj ponownie.',403)
        if self.headers.get('Content-Type','').split(';',1)[0].strip().lower()!='application/x-www-form-urlencoded':
            return self.login_page('Nieprawidłowy formularz. Spróbuj ponownie.',400)
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=4096 or self.headers.get('Transfer-Encoding'):
                raise ValueError()
            self.connection.settimeout(8)
            data=parse_qs(self.rfile.read(length).decode('utf-8'),max_num_fields=4,keep_blank_values=True,errors='strict')
            user=data.get('username',[])
            password=data.get('password',[])
            if len(user)!=1 or len(password)!=1 or len(user[0])>80 or len(password[0])>512:
                raise ValueError()
        except (ValueError,UnicodeError,TimeoutError,OSError):
            return self.login_page('Nieprawidłowy formularz. Spróbuj ponownie.',400)
        if not AUTH.allowed(self.client_address[0]):
            return self.login_page('Zbyt wiele prób logowania. Odczekaj minutę i spróbuj ponownie.',429)
        if not app_auth.matches(user[0],password[0],PASSWORD):
            return self.login_page('Nieprawidłowy login lub hasło. Spróbuj ponownie.')
        AUTH.clear_attempts(self.client_address[0])
        token=AUTH.issue(PASSWORD)
        return self.send(303,'','text/plain',headers={'Location':'/','Set-Cookie':AUTH.cookie(token)})

    def do_GET(self):
        path=urlparse(self.path).path
        if path.startswith('/api/') and path!='/api/background-scan/status':
            if not API_GATE.acquire(timeout=8):
                return self.send(503,json.dumps({'error':'Serwer zajęty inną analizą. Spróbuj ponownie.'},ensure_ascii=False))
            try: return self.handle_get()
            finally: API_GATE.release()
        return self.handle_get()

    def handle_get(self):

        p = urlparse(self.path)
        q = parse_qs(p.query)

        if p.path == '/health':
            return self.send(
                200,
                '{"ok":true}'
            )

        assets={'/manifest.webmanifest':'application/manifest+json','/service-worker.js':'application/javascript','/app-icon-192.png':'image/png','/app-icon-512.png':'image/png','/app-mobile.css':'text/css'}
        if p.path in assets:
            return self.send(200,Path(__file__).with_name(p.path[1:]).read_bytes(),assets[p.path])

        if REQUIRE_LOGIN:
            if not PASSWORD:
                return self.send(503,'Ustaw APP_PASSWORD w Render.','text/plain')
            if not self.authorized():
                if p.path.startswith('/api/'):
                    return self.send(401,json.dumps({'error':'Zaloguj się ponownie.'},ensure_ascii=False))
                if p.path in ('/','/login'):
                    return self.login_page()
                return self.send(404,'{"error":"Nie znaleziono"}')

        if p.path=='/login':
            return self.send(303,'','text/plain',headers={'Location':'/'})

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
            if p.path=='/api/background-scan/status':
                token=val('token')
                if not background_scans.TOKEN.fullmatch(token):raise ValueError()
                data=SCAN_JOBS.status(token,int(val('cursor','0')))
                if data is None:return self.send(404,'{"error":"Skan wygasł lub serwer został uruchomiony ponownie."}')
            elif p.path=='/api/fixtures':
                d=date.fromisoformat(val('date')).isoformat()
                data=[fixture_info(f) for f in day_matches(league,d)]
            elif p.path=='/api/football/schedule':
                d=date.fromisoformat(val('date'))
                today=datetime.now(WARSAW).date()
                if d<today-timedelta(days=365) or d>today+timedelta(days=30): raise ValueError()
                data=journal_results.journal_fixtures(d.isoformat(),ESPN_LEAGUES,espn_events,fixture_info,superbet_odds.team,daily_events=day_matches)
            elif p.path=='/api/football/extra-fixtures':
                d=date.fromisoformat(val('date'))
                today=datetime.now(WARSAW).date()
                if not today<=d<=today+timedelta(days=7): raise ValueError()
                data={'fixtures':superbet_odds.extra_fixtures(d),'provider':superbet_odds.PROVIDER}
            elif p.path=='/api/journal/fixtures':
                d=date.fromisoformat(val('date'))
                today=datetime.now(WARSAW).date()
                if d<today-timedelta(days=365) or d>today+timedelta(days=30): raise ValueError()
                data=journal_results.journal_fixtures(d.isoformat(),ESPN_LEAGUES,espn_events,fixture_info,superbet_odds.team)
            elif p.path in ('/api/journal/result','/api/football/coupon-result'):
                d=date.fromisoformat(val('date'))
                fid=int(val('id'))
                today=datetime.now(WARSAW).date()
                if fid<1 or league not in ESPN_LEAGUES or d<today-timedelta(days=365) or d>today: raise ValueError()
                events=espn_events(league,journal_results.journal_range(d.isoformat()))
                f=next((x for x in events if x['fixture']['id']==fid and fixture_info(x)['date']==d.isoformat()),None)
                if f is None:
                    f=next((x for x in day_matches(league,d.isoformat()) if x['fixture']['id']==fid),None)
                if f is None: raise DataError('Nie znaleziono potwierdzonego meczu.')
                summary=None
                if finished(f):
                    try: summary=espn(league,'summary',event=fid)
                    except DataError: pass
                data=journal_results.result_payload(f,summary,fixture_info,confirmed_summary_halves,espn_stats,add_half_counts)
                if p.path=='/api/football/coupon-result':
                    data['players']={}
                    if data['summaryAvailable']:
                        try:
                            data['players']={tid:{aid:{'stats':v['stats']} for aid,v in players.items() if v['played'] is True} for tid,players in summary_players(summary).items()}
                        except (TypeError,KeyError,AttributeError,ValueError): pass
            elif p.path=='/api/superbet/status':
                data={'configured':superbet_odds.configured(),'provider':superbet_odds.PROVIDER,'bookmaker':'Superbet PL','requiresKey':False}
            elif p.path[5:] in SCAN_PATHS:
                data=scan_api(p.path[5:],{k:v[0] for k,v in q.items()})
            elif p.path=='/api/football/scanner-day':
                d=date.fromisoformat(val('date'))
                today=datetime.now(WARSAW).date()
                if not today<=d<=today+timedelta(days=7) or league not in scanner_backup.LEAGUES:raise ValueError()
                data=scanner_backup.scan_day(d,league,today)
            elif p.path=='/api/hockey/coupon-result':
                d=date.fromisoformat(val('date'));today=datetime.now(WARSAW).date();fid=val('id')
                if not hockey_data.league_id_valid(league) or not re.fullmatch(r'sb-[1-9]\d{0,14}',fid) or not today-timedelta(days=365)<=d<=today:raise ValueError()
                home,away,hi,ai=val('home'),val('away'),val('homeId'),val('awayId')
                try:
                    data=hockey_coupons.result(d,league,fid)
                except (hockey_data.HockeyError,superbet_odds.OddsError):
                    kickoff=float(val('kickoff','0'))
                    if not (math.isfinite(kickoff) and 0<kickoff<time.time() and datetime.fromtimestamp(kickoff,WARSAW).date()==d and 0<len(home)<=120 and 0<len(away)<=120 and hi.isdigit() and ai.isdigit() and hi!=ai):raise ValueError()
                    data=hockey_data.result({'id':fid,'leagueId':league,'date':d.isoformat(),'kickoff':kickoff,'home':home,'away':away,'homeId':hi,'awayId':ai})
            elif p.path=='/api/tennis/coupon-result':
                d=date.fromisoformat(val('date'));today=datetime.now(WARSAW).date();fid=val('id')
                if not tennis.league_valid(league) or not re.fullmatch(r'sb-[1-9]\d{0,14}',fid):raise ValueError()
                home,away,hi,ai=val('home'),val('away'),val('homeId'),val('awayId')
                kickoff=float(val('kickoff','0'))
                if not (today-timedelta(days=365)<=d<=today and math.isfinite(kickoff) and 0<kickoff<time.time() and datetime.fromtimestamp(kickoff,WARSAW).date()==d and 0<len(home)<=120 and 0<len(away)<=120 and hi.isdigit() and ai.isdigit() and hi!=ai):raise ValueError()
                data=tennis.result(d,league,fid,home,away,hi,ai,kickoff)
            elif p.path=='/api/eurobasket/coupon-result':
                d=date.fromisoformat(val('date'));today=datetime.now(WARSAW).date();mid=val('id')
                if league not in eurobasket.LEAGUES or not re.fullmatch(r'eb-[EU]\d{4}-[1-9]\d{0,3}',mid) or not today-timedelta(days=365)<=d<=today:raise ValueError()
                data=eurobasket.result(d,league,mid)
            elif p.path=='/api/nba/history':
                data=nba.history(date.fromisoformat(val('date')).isoformat(),int(val('days','90')))
            elif p.path=='/api/nba/coupon-result':
                d=date.fromisoformat(val('date')); mid=val('id'); today=datetime.now(WARSAW).date()
                if not mid.isdigit() or not today-timedelta(days=365)<=d<=today: raise ValueError()
                data=nba.coupon_result(d.isoformat(),mid)
            elif p.path=='/api/nba/analysis':
                n=int(val('n','10')); mid=val('id')
                if not 5<=n<=30 or not mid.isdigit(): raise ValueError()
                data=nba.analyze(date.fromisoformat(val('date')).isoformat(),mid,n,include_injuries=True)
            elif p.path=='/api/strength/history':
                data=strength_history(league,date.fromisoformat(val('date')).isoformat())
            elif p.path=='/api/model/history':
                data=model_history(league,date.fromisoformat(val('date')).isoformat())
            elif p.path=='/api/model/details':
                ids=list(dict.fromkeys(int(x) for x in val('ids').split(',')))
                if any(i<1 for i in ids): raise ValueError()
                data=model_details(league,ids,val('kind','team'))
            elif p.path=='/api/archive/day':
                d=date.fromisoformat(val('date')).isoformat()
                data=archive_day(league,d,val('predict','1')=='1')
            elif p.path=='/api/analysis':
                fid=int(val('id')); nh=int(val('nh','10').replace('all','30')); na=int(val('na','10').replace('all','30'))
                vh=val('vh','all'); va=val('va','all')
                if fid<1 or not 1<=nh<=30 or not 1<=na<=30 or vh not in ('all','H','A') or va not in ('all','H','A'): raise ValueError()
                data=espn_analyze(league,fid,date.fromisoformat(val('date')).isoformat(),nh,na,vh,va,halves_only=val('halves','0')=='1',include_availability=val('availability','0')=='1' or (val('halves','0')!='1' and val('compact','0')!='1'),compact_only=val('compact','0')=='1')
            else:
                return self.send(404,'{"error":"Nie znaleziono"}')
            self.send(
                200,
                json.dumps(
                    data,
                    ensure_ascii=False
                )
            )

        except (DataError,nba.NBAError,superbet_odds.OddsError,open_history.HistoryError,hockey_data.HockeyError,tennis.TennisError,eurobasket.EuroBasketError) as e:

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

        except (BrokenPipeError,ConnectionResetError):
            return
        except Exception as e:
            print('API failure '+p.path+': '+type(e).__name__,flush=True)
            traceback.print_exc()
            self.send(
                502,
                '{"error":"Błąd przetwarzania danych dostawcy."}'
            )



def cup_probe():
    day=datetime.now(WARSAW).date().isoformat()
    for league in ('esp.copa_del_rey','eng.league_cup','ita.coppa_italia'):
        try:
            rows=day_matches(league,day)
            print(f'Cup ESPN test: {league} {day} fixtures={len(rows)}',flush=True)
            if league=='ita.coppa_italia':
                target=next((x for x in rows if 'bologna' in x['teams']['home']['name'].lower() and 'palermo' in x['teams']['away']['name'].lower()),None)
                if target:
                    d=espn_analyze(league,target['fixture']['id'],day,10,10,'all','all')
                    print(f"Cup analysis test: Bologna-Palermo H={len(d['h'])} A={len(d['a'])} detailed={d['covered']}/{d['requested']} baseline={d['baselineName']} players={sum(len(t['players']) for t in d['players']['teams'])}",flush=True)
        except Exception as e:
            print(f'Cup ESPN test: {league} {e}',flush=True)

def startup_probe():
    try:
        d=datetime.now(WARSAW).date().isoformat()
        found=day_matches('eng.1',d)
        print(f'ESPN smoke test: {d} Premier League fixtures={len(found)}',flush=True)
        try:
            upcoming=next((fixture_info(x) for x in found if x['fixture']['timestamp']>time.time()),None)
            if upcoming:
                q=superbet_odds.quotes(upcoming,date.fromisoformat(d),'eng.1')
                print(f"Superbet public smoke test: matched={q['matched']}; quotes={len(q['quotes'])}; reason={q.get('reason','')}",flush=True)
            else:
                print(f"Superbet public smoke test: catalog={len(superbet_odds.catalogue(date.fromisoformat(d)))}",flush=True)
        except Exception as e:
            print('Superbet public smoke test: '+str(e),flush=True)
        monthly=espn_events('eng.1',datetime.now(WARSAW).strftime('%Y%m'))
        print(f'ESPN monthly test: events={len(monthly)}',flush=True)
        completed=sorted([m for m in monthly if finished(m)],key=lambda m:m['fixture']['timestamp'],reverse=True)
        if completed:
            sample_data=espn('eng.1','summary',event=completed[0]['fixture']['id'])
            print(f'ESPN half coverage: scoreboard={sum(set(m.get("halves",{}))=={"home","away"} for m in completed)}/{len(completed)}; summary={len(confirmed_summary_halves(sample_data,completed[0]))}/2',flush=True)
            sample=summary_players(sample_data)
            market_sample=add_half_counts(sample_data,espn_stats(sample_data),completed[0])
            print('ESPN market coverage: '+', '.join(k+'='+str(sum(k in v for v in market_sample.values()))+'/2' for k in ('Corner Kicks','Corner Kicks 1H','Throw-ins','Throw-ins 1H')),flush=True)
            count=sum(len(p) for p in sample.values())
            stats=sum(bool(x['stats']) for p in sample.values() for x in p.values())
            minutes=sum('minutes' in x['stats'] for p in sample.values() for x in p.values())
            print(f'ESPN player test: roster={count}, stats={stats}, minutes={minutes}',flush=True)
    except Exception as e:
        print('ESPN smoke test: '+str(e),flush=True)

if __name__=='__main__':
    threading.Thread(target=startup_probe,daemon=True).start()
    threading.Thread(target=nba.probe,daemon=True).start()
    threading.Thread(target=nba_coupons.probe,daemon=True).start()
    # Heavy match probes are opt-in, not run on every cold start.
    if os.environ.get('CUP_PROBE')=='1': threading.Thread(target=cup_probe,daemon=True).start()
    ThreadingHTTPServer(('0.0.0.0',int(os.environ.get('PORT','8000'))),Handler).serve_forever()


