"""NBA module: ESPN only. Strict Warsaw dates and observed historical results."""
import json, math, re, threading, time
from datetime import datetime, date, timedelta
from zoneinfo import ZoneInfo
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from urllib.error import HTTPError, URLError
from concurrent.futures import ThreadPoolExecutor
from collections import OrderedDict
import nba_injuries

WARSAW=ZoneInfo('Europe/Warsaw')
BASE='https://site.api.espn.com/apis/site/v2/sports/basketball/nba/'
CACHE=OrderedDict()
CACHE_BYTES=0
CACHE_LIMIT=12*1024*1024
LOCK=threading.Lock()
class NBAError(Exception): pass

def fetch(endpoint,**params):
    global CACHE_BYTES
    if endpoint not in ('scoreboard','summary','injuries') and not re.fullmatch(r'teams/\d+/(schedule|roster)',endpoint):
        raise ValueError('Endpoint NBA')
    url=BASE+endpoint+'?'+urlencode(params)
    now=time.time()
    with LOCK:
        old=CACHE.get(url)
        if old and now-old[0]<old[2]:
            CACHE.move_to_end(url)
            raw=old[1]
        else:
            raw=None
            if old:
                CACHE_BYTES-=len(old[1])
                del CACHE[url]
    if raw is not None: return json.loads(raw)
    try:
        with urlopen(Request(url,headers={'Accept':'application/json'}),timeout=10) as response:
            raw=response.read(12*1024*1024+1)
        if len(raw)>12*1024*1024: raise NBAError('ESPN NBA: zbyt duża odpowiedź.')
        d=json.loads(raw)
    except HTTPError as e: raise NBAError('ESPN NBA: HTTP '+str(e.code)) from None
    except (URLError,TimeoutError,ValueError): raise NBAError('ESPN NBA: brak odpowiedzi lub nieprawidłowe dane.') from None
    if not isinstance(d,dict): raise NBAError('ESPN NBA: nieprawidłowy format.')
    ttl=120 if endpoint=='injuries' else 300
    if endpoint=='summary' and (d.get('header',{}).get('competitions') or [{}])[0].get('status',{}).get('type',{}).get('completed') is True: ttl=86400
    if len(raw)<=CACHE_LIMIT//4:
        with LOCK:
            old=CACHE.pop(url,None)
            if old: CACHE_BYTES-=len(old[1])
            while CACHE and (CACHE_BYTES+len(raw)>CACHE_LIMIT or len(CACHE)>=100):
                _,old=CACHE.popitem(last=False)
                CACHE_BYTES-=len(old[1])
            CACHE[url]=(time.time(),raw,ttl)
            CACHE_BYTES+=len(raw)
    return d

def num(v):
    if isinstance(v,dict): v=v.get('value',v.get('displayValue'))
    if isinstance(v,bool) or v is None: return None
    try:
        x=float(str(v).strip().rstrip('%'))
        return x if math.isfinite(x) else None
    except (ValueError,TypeError): return None

def integer(v):
    x=num(v)
    return int(x) if x is not None and x>=0 and x.is_integer() else None

def event(e,season_default=None):
    try:
        c=e['competitions'][0]
        if not isinstance(c,dict): return None
        dt=datetime.fromisoformat((c.get('date') or e['date']).replace('Z','+00:00'))
        if dt.tzinfo is None: return None
        competitors={x.get('homeAway'):x for x in c['competitors']}
        h,a=competitors['home'],competitors['away']
        hid,aid=str(h['team']['id']),str(a['team']['id'])
        if not hid.isdigit() or not aid.isdigit() or hid==aid: return None
        ident=str(e.get('id') or c.get('id'))
        if not ident.isdigit(): return None
        season=e.get('season') or {}
        typ=season.get('type',season_default)
        if isinstance(typ,dict): typ=typ.get('id')
        if typ is not None and str(typ) not in ('2','3'): return None
        st=c.get('status',e.get('status',{})).get('type',{})
        scores=[integer(x.get('score')) for x in (h,a)]
        done=st.get('completed') is True and st.get('name')=='STATUS_FINAL' and all(v is not None for v in scores) and scores[0]!=scores[1]
        local=dt.astimezone(WARSAW)
        q={}
        if done:
            for side,x,score in [('home',h,scores[0]),('away',a,scores[1])]:
                vals=[integer(v.get('value',v.get('displayValue'))) if isinstance(v,dict) else integer(v) for v in x.get('linescores',[])]
                if len(vals)>=4 and all(v is not None for v in vals) and sum(vals)==score: q[side]=vals
        return {'id':ident,'kickoff':int(dt.timestamp()),'date':local.date().isoformat(),'time':local.strftime('%H:%M'),
          'homeId':hid,'awayId':aid,'home':h['team'].get('displayName') or h['team'].get('name') or hid,
          'away':a['team'].get('displayName') or a['team'].get('name') or aid,
          'homeAbbr':h['team'].get('abbreviation'),'awayAbbr':a['team'].get('abbreviation'),
          'homeNickname':h['team'].get('name'),'awayNickname':a['team'].get('name'),
          'homeLocation':h['team'].get('location'),'awayLocation':a['team'].get('location'),
          'finished':done,'score':scores if done else None,'quarters':q if len(q)==2 else None,
          'season':integer(season.get('year')),'seasonType':str(typ) if typ is not None else None,
          'status':str(st.get('description') or st.get('name') or ''),'statusName':str(st.get('name') or ''),'state':str(st.get('state') or ''),'neutral':c.get('neutralSite') is True}
    except (KeyError,IndexError,ValueError,TypeError,AttributeError): return None

def fixtures(day):
    wanted=date.fromisoformat(day)
    found={}
    # ESPN's calendar uses US dates; include neighboring dates, then filter Warsaw time.
    for offset in (-1,0,1):
        d=wanted+timedelta(days=offset)
        for e in fetch('scoreboard',dates=d.strftime('%Y%m%d'),limit=1000).get('events',[]):
            row=event(e)
            if row and row['date']==day: found[row['id']]=row
    return sorted(found.values(),key=lambda x:x['kickoff'])

def schedule(team,year,cutoff,n):
    found={}
    warnings=[]
    # season identifies the calendar year in which the NBA season ends.
    for y in (year,year-1):
        for typ in (2,3):
            try:
                d=fetch('teams/'+team+'/schedule',season=y,seasontype=typ)
                for e in d.get('events',[]):
                    x=event(e,typ)
                    if x and x['finished'] and x['kickoff']+4*3600<=cutoff and team in (x['homeId'],x['awayId']): found[x['id']]=x
            except NBAError as e: warnings.append(str(e))
        if len(found)>=n: break
    return sorted(found.values(),key=lambda x:x['kickoff'],reverse=True)[:n],warnings

def stats_value(key,raw):
    if isinstance(raw,str):
        m=re.fullmatch(r'\s*(\d+)\s*[-/]\s*(\d+)\s*',raw)
        if m: return {key+'Made':int(m[1]),key+'Attempted':int(m[2])} if int(m[1])<=int(m[2]) else {}
        m=re.fullmatch(r'(\d+):(\d{2})',raw.strip())
        if key=='MIN' and m and int(m[2])<60: return {key:int(m[1])+int(m[2])/60}
    v=num(raw)
    return {key:v} if v is not None else {}

def summary_stats(d):
    teams={};players={}
    box=d.get('boxscore') or {}
    for t in box.get('teams') or []:
        tid=str((t.get('team') or {}).get('id') or '')
        if not tid.isdigit(): continue
        vals={}
        for x in t.get('statistics') or []:
            key=x.get('name') or x.get('label')
            if isinstance(key,str) and key:
                vals.update(stats_value(key,x.get('displayValue',x.get('value'))))
        teams[tid]=vals
    for t in box.get('players') or []:
        tid=str((t.get('team') or {}).get('id') or '')
        if not tid.isdigit(): continue
        result=players.setdefault(tid,{})
        for group in t.get('statistics') or []:
            labels=group.get('labels') or []
            if not isinstance(labels,list) or not labels: continue
            for p in group.get('athletes') or []:
                a=p.get('athlete') or {}; aid=str(a.get('id') or '')
                vals=p.get('stats') or []
                if not aid.isdigit() or p.get('didNotPlay') is True or not isinstance(vals,list) or len(vals)!=len(labels): continue
                stats={}
                for k,v in zip(labels,vals):
                    if isinstance(k,str): stats.update(stats_value(k.upper(),v))
                if not isinstance(stats.get('MIN'),(int,float)) or stats['MIN']<=0: continue
                entry=result.setdefault(aid,{'id':aid,'name':a.get('displayName') or a.get('fullName') or aid,'position':(a.get('position') or {}).get('abbreviation',''),'starter':p.get('starter') if isinstance(p.get('starter'),bool) else None,'stats':{}})
                entry['stats'].update(stats)
    for rows in players.values():
        for p in rows.values():
            st=p['stats']
            for key,parts in [('PRA',('PTS','REB','AST')),('PR',('PTS','REB')),('PA',('PTS','AST')),('RA',('REB','AST')),('STOCKS',('STL','BLK'))]:
                if all(isinstance(st.get(k),(int,float)) and st[k]>=0 for k in parts): st[key]=sum(st[k] for k in parts)
            for key,made,attempts in [('FGP','FGMade','FGAttempted'),('3PP','3PTMade','3PTAttempted'),('FTP','FTMade','FTAttempted')]:
                if all(isinstance(st.get(k),(int,float)) for k in (made,attempts)) and 0<=st[made]<=st[attempts] and st[attempts]>0: st[key]=100*st[made]/st[attempts]
            # ESPN FG includes threes; derive 2PT only when all component counts agree.
            fields=('FGMade','FGAttempted','3PTMade','3PTAttempted')
            if all(type(st.get(k)) in (int,float) and st[k]>=0 and float(st[k]).is_integer() for k in fields):
                made=st['FGMade']-st['3PTMade'];attempted=st['FGAttempted']-st['3PTAttempted']
                if 0<=st['3PTMade']<=st['3PTAttempted'] and 0<=made<=attempted:
                    st['2PTMade']=int(made);st['2PTAttempted']=int(attempted)
            keys=('PTS','REB','AST','STL','BLK')
            if all(isinstance(st.get(k),(int,float)) and st[k]>=0 for k in keys):
                n=sum(st[k]>=10 for k in keys)
                st['DD']=int(n>=2);st['TD']=int(n>=3)
    return teams,players

def roster(team):
    d=fetch('teams/'+team+'/roster')
    out={}
    def visit(items):
        if not isinstance(items,list): return
        for a in items:
            if not isinstance(a,dict): continue
            if 'items' in a: visit(a['items'])
            elif 'athletes' in a: visit(a['athletes'])
            else:
                x=a.get('athlete') or a
                aid=str(x.get('id') or '')
                if aid.isdigit():
                    out[aid]={'id':aid,'name':x.get('displayName') or x.get('fullName') or aid,'position':(x.get('position') or {}).get('abbreviation',''),'history':[],'inRoster':True}
    visit(d.get('athletes') or [])
    return out

def summary_matches(data, match):
    """Reject a wrong or contradictory completed NBA boxscore."""
    try:
        cs=data['header']['competitions']
        if not isinstance(cs,list) or len(cs)!=1 or not match['finished']: return False
        c=cs[0]
        if str(c['id'])!=str(match['id']): return False
        status=c['status']['type']
        if status.get('completed') is not True or status.get('name')!='STATUS_FINAL': return False
        sides={t['homeAway']:t for t in c['competitors']}
        if len(c['competitors'])!=2 or set(sides)!= {'home','away'}: return False
        return all(str(sides[k]['team']['id'])==str(match[k+'Id']) and integer(sides[k].get('score'))==match['score'][i] for i,k in enumerate(('home','away')))
    except (KeyError,IndexError,TypeError,AttributeError,ValueError): return False

def coupon_result(day,mid):
    match=next((x for x in fixtures(day) if x['id']==mid),None)
    if not match: raise NBAError('Nie znaleziono meczu NBA.')
    out={'fixture':match,'summaryAvailable':False,'players':{},'source':'ESPN'}
    if not match['finished']: return out
    try:
        d=fetch('summary',event=mid)
        if not summary_matches(d,match): return out
        _,players=summary_stats(d)
        out.update(summaryAvailable=True,players={tid:players.get(tid,{}) for tid in (match['homeId'],match['awayId'])})
    except (NBAError,KeyError,IndexError,TypeError,AttributeError,ValueError): pass
    return out


def analyze(day,mid,n,include_injuries=False):
    match=next((x for x in fixtures(day) if x['id']==mid),None)
    if not match: raise NBAError('Nie znaleziono meczu NBA w wybranym dniu.')
    cutoff=min(int(time.time()),match['kickoff'])
    d=date.fromisoformat(day);year=match['season'] or d.year+(1 if d.month>=7 else 0)
    tids=[match['homeId'],match['awayId']]
    with ThreadPoolExecutor(max_workers=2) as pool:
        histories=list(pool.map(lambda tid:schedule(tid,year,cutoff,n),tids))
    warnings=[x for _,w in histories for x in w]
    matches={x['id']:x for rows,_ in histories for x in rows}
    def detail(mid):
        try:
            d=fetch('summary',event=mid)
            if not summary_matches(d,matches[mid]): return mid,{},{}
            t,p=summary_stats(d);return mid,t,p
        except (NBAError,TypeError,ValueError,AttributeError,KeyError): return mid,{},{}
    with ThreadPoolExecutor(max_workers=3) as pool:
        details={mid:(t,p) for mid,t,p in pool.map(detail,matches)}
    teams=[]
    for tid,(rows,_) in zip(tids,histories):
        history=[];catalog={}
        for x in rows:
            own=0 if x['homeId']==tid else 1;other=1-own
            opp=x['awayId'] if own==0 else x['homeId'];t,p=details.get(x['id'],({},{}))
            q=x['quarters']
            history.append({'id':x['id'],'playerBoxComplete':nba_injuries.complete_box(p.get(tid,{}),q['home' if own==0 else 'away'] if q else None),'date':x['date'],'opponent':x['away'] if own==0 else x['home'],'venue':'H' if own==0 else 'A',
              'pf':x['score'][own],'pa':x['score'][other],'own':t.get(tid,{}),'opp':t.get(opp,{}),
              'qFor':q['home' if own==0 else 'away'] if q else None,'qAgainst':q['away' if own==0 else 'home'] if q else None,
              'kickoff':x['kickoff']})
            for aid,v in p.get(tid,{}).items():
                row=catalog.setdefault(aid,{'id':aid,'name':v['name'],'position':v.get('position',''),'history':[],'inRoster':False})
                row['history'].append({'date':x['date'],'id':x['id'],'kickoff':x['kickoff'],'opponent':history[-1]['opponent'],'venue':history[-1]['venue'],'starter':v.get('starter'),'stats':v['stats']})
        current={}
        if match['kickoff']>int(time.time()):
            try: current=roster(tid)
            except (NBAError,TypeError,AttributeError,ValueError): warnings.append('NBA: kadra '+tid+' niedostępna.')
        for aid,p in current.items():
            row=catalog.setdefault(aid,p)
            row['inRoster']=True
            if p.get('position'): row['position']=p['position']
        teams.append({'id':tid,'name':match['home'] if tid==tids[0] else match['away'],'history':history,'rosterAvailable':bool(current),
           'players':sorted(catalog.values(),key=lambda p:(not p.get('inRoster'),-len(p['history']),p['name']))})
    report={'fixture':match,'teams':teams,'requested':len(matches),'summaryCovered':sum(bool(t or p) for t,p in details.values()),'warnings':list(dict.fromkeys(warnings)),'provider':'ESPN','cutoff':cutoff}
    if include_injuries:
        report['injuryReport']=nba_injuries.build_report(match,teams,fetch)
    return report


def history(day,days):
    if not 30<=days<=120: raise ValueError('Zakres NBA 30–120 dni.')
    end=min(date.fromisoformat(day),datetime.now(WARSAW).date())
    begin=end-timedelta(days=days-1)
    cutoff=min(int(time.time()),int(datetime.combine(end+timedelta(days=1),datetime.min.time(),tzinfo=WARSAW).timestamp()))
    dates=[begin+timedelta(days=i) for i in range(-1,days+1)]
    def collect(d):
        try:
            rows=fetch('scoreboard',dates=d.strftime('%Y%m%d'),limit=1000).get('events')
            if not isinstance(rows,list): return [],d.isoformat()+': brak listy ESPN'
            return [x for e in rows if (x:=event(e)) and x['finished'] and x['kickoff']+14400<=cutoff and begin.isoformat()<=x['date']<=end.isoformat()],None
        except NBAError as e: return [],d.isoformat()+': '+str(e)
    found={};warnings=[]
    with ThreadPoolExecutor(max_workers=5) as pool:
        for rows,warning in pool.map(collect,dates):
            for x in rows: found[x['id']]=x
            if warning: warnings.append(warning)
    return {'matches':sorted(found.values(),key=lambda x:x['kickoff']),'cutoff':cutoff,'days':days,'warnings':warnings,'provider':'ESPN'}

def probe():
    try:
        rows=fixtures(datetime.now(WARSAW).date().isoformat())
        print('NBA smoke test: Warsaw fixtures='+str(len(rows)),flush=True)
        if rows:
            x=rows[0];d=date.fromisoformat(x['date']);year=x['season'] or d.year+(1 if d.month>=7 else 0)
            h,w=schedule(x['homeId'],year,min(x['kickoff'],int(time.time())),3)
            print('NBA schedule test: history='+str(len(h))+' warnings='+str(len(w)),flush=True)
            if h:
                t,p=summary_stats(fetch('summary',event=h[0]['id']))
                print('NBA boxscore test: teams='+str(len(t))+' players='+str(sum(len(v) for v in p.values())),flush=True)
    except Exception as e: print('NBA smoke test: '+str(e),flush=True)

