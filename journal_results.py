"""Conservative, read-only match outcome data for the local Bet Journal."""
import re
from datetime import date, timedelta
from concurrent.futures import ThreadPoolExecutor

def journal_range(day):
    d=date.fromisoformat(day)
    return (d-timedelta(days=1)).strftime('%Y%m%d')+'-'+(d+timedelta(days=1)).strftime('%Y%m%d')

def journal_fixtures(day, leagues, espn_events, fixture_info, team_key):
    dates=journal_range(day)
    def fetch(league):
        try:
            rows=[]
            for event in espn_events(league,dates):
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

def corner10(data, stats, fixture):
    """Count only a complete reconciled corner feed with explicit mm:ss clocks.
    A minute-only scoreboard clock is not precise enough for a 0:00–9:59 market.
    """
    sides={str(fixture[s+'Id']):s for s in ('home','away')}
    full={k:stats[s].get('Corner Kicks') for k,s in sides.items()}
    if not all(type(v) in (int,float) and 0<=v<=500 and float(v).is_integer() for v in full.values()):
        return None
    if sum(full.values())==0:
        return [0,0]
    for feed in (data.get('commentary'),data.get('plays')):
        if not isinstance(feed,list) or not feed:
            continue
        totals={k:0 for k in sides}; early={k:0 for k in sides}; seen={}; valid=True
        for item in feed:
            if not isinstance(item,dict): continue
            play=item.get('play') if isinstance(item.get('play'),dict) else item
            typ=play.get('type') or {}
            kinds=[typ.get('text'),typ.get('slug'),typ.get('name')] if isinstance(typ,dict) else [typ]
            typed=any(re.sub(r'[^a-z]','',str(k or '').lower()) in ('corner','cornerkick','woncorners') for k in kinds)
            txt=str(item.get('text') or play.get('text') or '').strip()
            if not typed and not re.match(r'^Corner(?: kick)?,',txt,re.I): continue
            tid=str((play.get('team') or {}).get('id') or '')
            eid=play.get('id') or item.get('id') or item.get('sequence')
            period=play.get('period',item.get('period'))
            if isinstance(period,dict): period=period.get('number')
            clock=play.get('clock') or item.get('time') or {}
            if isinstance(clock,dict): clock=clock.get('displayValue')
            m=re.fullmatch(r'(\d{1,3}):([0-5]\d)',str(clock or '').strip())
            if tid not in sides or not eid or str(period) not in ('1','2') or not m:
                valid=False;break
            seconds=int(m[1])*60+int(m[2])
            identity=(tid,str(period),seconds)
            if str(eid) in seen:
                if seen[str(eid)]!=identity:valid=False;break
                continue
            seen[str(eid)]=identity
            totals[tid]+=1
            if str(period)=='1' and seconds<600: early[tid]+=1
        if valid and totals==full:
            return [early[str(fixture[s+'Id'])] for s in ('home','away')]
    return None

def result_payload(f, data, fixture_info, confirmed_summary_halves, espn_stats, add_half_counts):
    info=fixture_info(f)
    result={'fixture':info,'stats':{},'corner10':None,'source':'ESPN','summaryAvailable':False}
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
    result.update(stats=stats,corner10=corner10(data,stats,info),summaryAvailable=True)
    return result
