"""Discover every actual football competition in the public pre-match offer.

ESPN identities are linked only on unique team/time/tournament matches. A
fixture without a confirmed history provider remains a schedule-only fixture.
"""
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import math
import re
import time
import superbet_public as sb
import football_open_history as history
import football_lnfa as lnfa

def league_valid(code):
    return code in sb.LEAGUES or code in sb.SCHEDULE_ONLY or bool(re.fullmatch(r'football[.]sb[.][1-9]\d{0,8}[.][1-9]\d{0,8}',str(code)))

def offered(day,days,labels,now=None):
    now=time.time() if now is None else now
    cats,tours=sb.structure()
    sb_map={(sb.norm(cat),sb.norm(tour)):key for key,(cat,*ts) in sb.LEAGUES.items() for tour in ts}
    extra={(sb.norm(cat),sb.norm(tour)):key for key,(_,_,cat,tour) in sb.SCHEDULE_ONLY.items()}
    start=datetime.combine(day,datetime.min.time(),sb.WARSAW)
    fmt=lambda x:x.astimezone(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
    data,_=sb.request('v3/pl-PL/events',{'startDate':fmt(start),'endDate':fmt(start+timedelta(days=days)),'index':'active-prematch','sports':'5','includeOnly':'fixture'},90)
    rows=data.get('events')
    if not isinstance(rows,list):raise sb.OddsError('Superbet: brak prawidłowego terminarza.')
    out=[]
    for r in rows:
        if not isinstance(r,dict) or not isinstance(r.get('fixture'),dict):continue
        v=r['fixture']; eid=r.get('event_id');kick=sb.timestamp(v.get('utc_date'));ms=v.get('unix_date_millis');state=v.get('offer_state_status') or {}
        if type(eid)!=int or eid<=0 or v.get('sport_id')!=5 or kick is None or kick<=now or type(ms) not in (int,float) or not math.isfinite(ms) or abs(ms/1000-kick)>1 or state.get('1')!=1 or state.get('2')==1:continue
        local=datetime.fromtimestamp(kick,sb.WARSAW)
        if not day<=local.date()<day+timedelta(days=days):continue
        ci,ti=str(v.get('category_id')),str(v.get('tournament_id'))
        key=(cats.get(ci),tours.get(ti))
        if not all(key):continue
        code=sb_map.get(key) or extra.get(key) or 'football.sb.'+ci+'.'+ti
        if not league_valid(code):continue
        home,away=map(str.strip,sb.sides(r))
        if not home or not away or sb.canonical(home)==sb.canonical(away):continue
        country,name=(sb.SCHEDULE_ONLY[code][:2] if code in sb.SCHEDULE_ONLY else (key[0].title(),labels.get(code,key[1].title())))
        f={'id':'sb-'+str(eid),'sbEventId':str(eid),'leagueId':code,'league':name,'country':country,'home':home,'away':away,'kickoff':kick,'date':local.date().isoformat(),'time':local.strftime('%H:%M'),'finished':False,'status':'STATUS_SCHEDULED','scheduleOnly':True,'analysisAvailable':False,'auditAvailable':False}
        if code in history.FOLDERS:f={**history.fixture_meta(f),'analysisAvailable':True}
        elif code==lnfa.LEAGUE:f=lnfa.fixture_meta(f)
        out.append((r,f))
    counts=Counter(f['id'] for _,f in out)
    # Don't silently keep ambiguous duplicate event IDs.
    return sorted(((r,f) for r,f in out if counts[f['id']]==1),key=lambda p:p[1]['kickoff']), (cats,tours)

def schedule(day,league,days,preview,labels,espn_events,fixture_info):
    pairs,struct=offered(day,days,labels)
    groups=defaultdict(list);opts={}
    for r,f in pairs:
        k=f['leagueId'];groups[k].append((r,f))
        op=opts.setdefault(k,{'id':k,'label':labels.get(k,f['league']+' ('+f['country']+')' if k in sb.SCHEDULE_ONLY else f['league']),'count':0,'firstDate':f['date'],'analysisAvailable':k in sb.LEAGUES or k in history.FOLDERS or k==lnfa.LEAGUE})
        op['count']+=1
    chosen=groups if league=='all' else {league:groups.get(league,[])}
    unavailable=[]
    if preview:
        matches=[f for p in chosen.values() for _,f in p]
    else:
        def resolve(item):
            code,items=item
            if code not in sb.LEAGUES or not items:return [f for _,f in items],None
            # ESPN supports single-month and daily queries; range queries can
            # return HTTP 400. Fetch each month once, including timezone boundaries.
            end=day+timedelta(days=days)
            months=sorted({(day+timedelta(days=i)).strftime('%Y%m') for i in range(-1,days+1)})
            results={}
            error=False
            for month in months:
                try:
                    for m in espn_events(code,month):results[m['fixture']['id']]=m
                except Exception:error=True
            if error:
                # Fallback only for days with actual bookmaker events.
                for dt in {datetime.fromisoformat(f['date']).date() for _,f in items}:
                    for offset in (-1,0,1):
                        try:
                            for m in espn_events(code,(dt+timedelta(days=offset)).strftime('%Y%m%d')):results[m['fixture']['id']]=m
                        except Exception:continue
            if not results and error:return [f for _,f in items],code
            raw=[r for r,_ in items];linked={}
            for result in results.values():
                f=fixture_info(result)
                if f['leagueId']!=code or not sb.upcoming(f) or not day.isoformat()<=f['date']<end.isoformat():continue
                match=sb.match_fixture(f,raw,code,struct)
                if match:linked.setdefault(match['event_id'],[]).append(f)
            out=[]
            for r,f in items:
                found=linked.get(r['event_id'],[])
                if len(found)==1:out.append({**found[0],'sbEventId':str(r['event_id']),'analysisAvailable':True})
                else:out.append(f)
            return out,None
        with ThreadPoolExecutor(max_workers=4) as pool:
            parts=list(pool.map(resolve,chosen.items()))
        matches=[f for fs,_ in parts for f in fs];unavailable=[err for _,err in parts if err]
    return {'matches':sorted(matches,key=lambda f:f['kickoff']),'provider':'Superbet PL + ESPN + open-matchday + LNFA','leaguesChecked':len(opts),'leagueOptions':list(opts.values()),'unavailable':unavailable}
