"""Conservative, read-only match outcome data for the local Bet Journal."""
import re
from datetime import date, timedelta
from concurrent.futures import ThreadPoolExecutor

def journal_range(day):
    d=date.fromisoformat(day)
    return (d-timedelta(days=1)).strftime('%Y%m%d')+'-'+(d+timedelta(days=1)).strftime('%Y%m%d')

def journal_fixtures(day, leagues, espn_events, fixture_info, team_key, *, daily_events=None):
    dates=journal_range(day)
    def fetch(league):
        try:
            rows=[]
            # Coupons use the same Warsaw-date calendar as the quote/history
            # endpoints instead of requiring a working multi-date query.
            events=daily_events(league,day) if daily_events is not None else espn_events(league,dates)
            for event in events:
                f=fixture_info(event)
                if f['date']==day:
                    rows.append({**f,'homeKey':team_key(f['home']),'awayKey':team_key(f['away'])})
            return league,rows,None
        except Exception as exc:
            return league,[],type(exc).__name__
    with ThreadPoolExecutor(max_workers=4) as pool:
        results=list(pool.map(fetch,leagues))
    return {'date':day,'fixtures':[f for _,rows,_ in results for f in rows],
            'unavailable':[league for league,_,error in results if error], 'source':'ESPN'}

def corner10_bounds(data, stats, fixture):
    """Conservative interval bounds at 0:00–9:59.
    A minute-only 1'–9' is definitely early under both elapsed and ordinal
    conventions; 10' is ambiguous. Reconcile all corners against team totals.
    """
    sides={str(fixture[s+'Id']):s for s in ('home','away')}
    full={k:stats[s].get('Corner Kicks') for k,s in sides.items()}
    if not all(type(v) in (int,float) and 0<=v<=500 and float(v).is_integer() for v in full.values()):
        return None
    if sum(full.values())==0:
        return {'min':[0,0],'max':[0,0]}
    def team_name(s):
        import unicodedata
        n=unicodedata.normalize('NFKD',str(s or '').casefold().replace('ł','l'))
        return ' '.join(re.sub(r'[^a-z0-9]+',' ',''.join(c for c in n if not unicodedata.combining(c))).split())
    names={}
    def add(tid,name):
        if tid in sides and name:
            names.setdefault(team_name(name),set()).add(tid)
    for s in ('home','away'):add(str(fixture[s+'Id']),fixture[s])
    try:
        for t in data['header']['competitions'][0]['competitors']:
            team=t.get('team') or {};tid=str(team.get('id') or '')
            for k in ('displayName','shortDisplayName','name','location'):
                add(tid,team.get(k))
    except (KeyError,IndexError,TypeError):pass
    for feed in (data.get('commentary'),data.get('plays')):
        if not isinstance(feed,list) or not feed:continue
        totals={k:0 for k in sides};low={k:0 for k in sides};high={k:0 for k in sides};seen={};valid=True
        for item in feed:
            if not isinstance(item,dict):continue
            play=item.get('play') if isinstance(item.get('play'),dict) else item
            typ=play.get('type') or {}
            kinds=[typ.get('text'),typ.get('slug'),typ.get('name')] if isinstance(typ,dict) else [typ]
            typed=any(re.sub(r'[^a-z]','',str(k or '').lower()) in ('corner','cornerkick','woncorners') for k in kinds)
            txt=str(item.get('text') or play.get('text') or '').strip()
            label=re.match(r'^Corner(?: kick)?,\s*(.+?)(?:\.\s|[.]$|$)',txt,re.I)
            if not typed and not label:continue
            tid=str((play.get('team') or {}).get('id') or '')
            if label:
                matches=names.get(team_name(label.group(1)),set())
                if len(matches)==1:
                    named=next(iter(matches))
                    if tid in sides and tid!=named:valid=False;break
                    tid=named
            if tid not in sides:valid=False;break
            period=play.get('period',item.get('period'))
            if isinstance(period,dict):period=period.get('number')
            clock=play.get('clock') or item.get('time') or {}
            if isinstance(clock,dict):clock=clock.get('displayValue')
            clock=str(clock or '').strip()
            sec=re.fullmatch(r'(\d{1,3}):([0-5]\d)',clock)
            minute=re.fullmatch(r"(\d{1,2})(?:\+(\d{1,2}))?['’]?",clock)
            if not (sec or minute) or period is not None and str(period) not in ('1','2'):valid=False;break
            # Explicit period 2 is never early. Without a period, soccer
            # commentary uses an absolute match-minute label (not half clocks).
            n=int((sec or minute)[1])
            if n>90 or minute and minute[2] and n not in (45,90):valid=False;break
            lo=hi=0
            if str(period)!='2':
                if sec:
                    lo=hi=int(n*60+int(sec[2])<600)
                elif not minute[2]:
                    lo=int(n<10);hi=int(n<=10)
            # If no stable id, require a unique event signature; identical
            # unidentifiable records are unsafe to count or collapse.
            eid=play.get('id') or item.get('id') or item.get('sequence')
            sig=(tid,str(period),clock,txt)
            key=('id',str(eid)) if eid is not None else ('text',sig)
            if key in seen:
                if eid is None or seen[key]!=sig:valid=False;break
                continue
            seen[key]=sig;totals[tid]+=1;low[tid]+=lo;high[tid]+=hi
        if valid and totals==full:
            return {'min':[low[str(fixture[s+'Id'])] for s in ('home','away')],
                    'max':[high[str(fixture[s+'Id'])] for s in ('home','away')]}
    return None

def corner10(data, stats, fixture):
    bounds=corner10_bounds(data,stats,fixture)
    return bounds['min'] if bounds and bounds['min']==bounds['max'] else None

def result_payload(f, data, fixture_info, confirmed_summary_halves, espn_stats, add_half_counts):
    info=fixture_info(f)
    result={'fixture':info,'stats':{},'corner10':None,'corner10Bounds':None,'source':'ESPN','summaryAvailable':False}
    if not info['finished'] or not isinstance(data,dict):
        return result
    try:
        c=data['header']['competitions'][0]
        if str(c['id'])!=str(info['id']): return result
        ids={t['homeAway']:str(t['team']['id']) for t in c['competitors']}
        if ids!={'home':info['homeId'],'away':info['awayId']}:return result
        status=c.get('status',{}).get('type',{})
        # Never settle extra time, shootouts, postponed or abandoned games.
        if status and (status.get('completed') is not True or status.get('name') not in ('STATUS_FINAL','STATUS_FULL_TIME') or re.search(r'penalt|extra time|aet',str(status.get('detail',''))+' '+str(status.get('description','')),re.I)):
            result['fixture']={**info,'finished':False,'score':None,'ht':None,'status':'STATUS_CONFLICT'}
            return result
        if not status:return result
        scores={}
        for t in c['competitors']:
            v=t.get('score')
            if isinstance(v,dict):v=v.get('value')
            if v is not None:
                if not str(v).isdigit(): return result
                scores[t['homeAway']]=int(v)
        if any(scores.get(s,info['score'][i])!=info['score'][i] for i,s in enumerate(('home','away'))):
            # Do not settle contradictory scoreboard and summary.
            result['fixture']={**info,'finished':False,'score':None,'ht':None,'status':'STATUS_CONFLICT'}
            return result
    except (KeyError,IndexError,TypeError,AttributeError,ValueError):
        return result
    h=confirmed_summary_halves(data,f)
    if set(h)=={'home','away'}:
        ht=[h[s][0] for s in ('home','away')]
        if info['ht'] is None or info['ht']==ht: info['ht']=ht
        else: info['ht']=None
    raw=add_half_counts(data,espn_stats(data),f)
    allowed=('Corner Kicks','Corner Kicks 1H','Yellow Cards','Red Cards','Total Shots','Shots on Goal','Fouls','Offsides')
    stats={}
    for s in ('home','away'):
        row=raw.get(int(info[s+'Id']),{})
        stats[s]={k:v for k,v in row.items() if k in allowed and type(v) in (int,float) and 0<=v<=500 and float(v).is_integer()}
    bounds=corner10_bounds(data,stats,info)
    result.update(stats=stats,corner10=bounds['min'] if bounds and bounds['min']==bounds['max'] else None,corner10Bounds=bounds,summaryAvailable=True)
    return result

