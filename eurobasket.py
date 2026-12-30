"""EuroLeague Basketball public feeds, exact fixtures and player appearances.

The two competitions share an official feed but never share form histories.
Schedules use UTC tip-offs, completed game flags and verified final scores.
"""
from collections import Counter, OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
import json, re, threading, time
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from urllib.error import HTTPError, URLError
import superbet_public as sb
import nba_coupons as nb

LEAGUES={'euroleague':('E','Euroliga'), 'eurocup':('U','EuroCup')}
PROVIDER='EuroLeague Basketball'
API='https://api-live.euroleague.net/v2/competitions/'
BOX='https://live.euroleague.net/api/Boxscore'
CACHE=OrderedDict()
LOCK=threading.RLock()
BYTES=0
MAX_BYTES=16*1024*1024
class EuroBasketError(Exception): pass

def fetch(url,ttl):
    global BYTES
    with LOCK:
        v=CACHE.get(url)
        if v and time.time()-v[0]<ttl:
            CACHE.move_to_end(url);return json.loads(v[1])
    try:
        with urlopen(Request(url,headers={'Accept':'application/json','User-Agent':'Football-Intelligence-PRO/1.0'}),timeout=14) as r:
            raw=r.read(3*1024*1024+1)
        if len(raw)>3*1024*1024:raise ValueError('size')
        d=json.loads(raw)
        if not isinstance(d,dict):raise ValueError('type')
    except (HTTPError,URLError,TimeoutError,OSError,ValueError) as e:
        raise EuroBasketError('EuroLeague Basketball: źródło chwilowo niedostępne lub niepełne.') from None
    with LOCK:
        old=CACHE.pop(url,None)
        if old:BYTES-=len(old[1])
        while CACHE and (BYTES+len(raw)>MAX_BYTES or len(CACHE)>=260):
            _,old=CACHE.popitem(last=False);BYTES-=len(old[1])
        CACHE[url]=(time.time(),raw);BYTES+=len(raw)
    return d

def season_for(day): return day.year if day.month>=7 else day.year-1

def season_items(code,year,kind):
    if code not in ('E','U') or not 2000<=year<=2100 or kind not in ('games','people'):raise EuroBasketError('Nieobsługiwane rozgrywki.')
    items=[];total=None
    for offset in range(0,2500,500):
        d=fetch(f'{API}{code}/seasons/{code}{year}/{kind}?'+urlencode({'limit':500,'offset':offset}),300 if kind=='games' else 1800)
        rows=d.get('data');count=d.get('total')
        if not isinstance(rows,list) or type(count) is not int or not 0<=count<=2500 or total is not None and count!=total:raise EuroBasketError('Niekompletny sezon.')
        total=count;items.extend(rows)
        if len(items)==total:return items
        if not rows or len(items)>total or len(rows)!=500:break
    raise EuroBasketError('Niekompletny sezon (stronicowanie).')

def integer(v):
    return v if type(v) is int and v>=0 else None

def parse_game(raw,league,year):
    try:
        code,label=LEAGUES[league];yearcode=code+str(year)
        if raw['season']['code']!=yearcode or raw['season']['competitionCode']!=code:return None
        number=raw['gameCode']
        if type(number) is not int or number<=0 or raw['identifier']!=f'{yearcode}_{number}':return None
        if raw['confirmedDate'] is not True or raw['confirmedHour'] is not True or raw.get('gameStatus')!='Confirmed':return None
        dt=datetime.fromisoformat(raw['utcDate'].replace('Z','+00:00'))
        if dt.tzinfo is None:return None
        sides=[raw['local'],raw['road']];clubs=[s['club'] for s in sides]
        ids=[c['code'] for c in clubs];names=[c['name'] for c in clubs]
        if len(set(ids))!=2 or any(not re.fullmatch(r'[A-Z0-9]{2,8}',x) for x in ids) or any(c.get('isVirtual') is not False for c in clubs) or any(not isinstance(n,str) or not n.strip() for n in names):return None
        if type(raw['played']) is not bool:return None
        done=raw['played'];score=[integer(s['score']) for s in sides] if done else None
        if done and (None in score or score[0]==score[1] or min(score)<=0):return None
        q={}
        if done:
            for index,side in enumerate(sides):
                p=side.get('partials') or {};extra=p.get('extraPeriods')
                if not isinstance(extra,dict):continue
                vals=[integer(p.get('partials'+str(i))) for i in range(1,5)]
                # Overtime keys are ordered only when the provider supplies them.
                if extra:
                    if not all(str(k).isdigit() for k in extra):continue
                    vals.extend(integer(extra[k]) for k in sorted(extra,key=lambda k:int(k)))
                if None not in vals and sum(vals)==score[index]:q[['home','away'][index]]=vals
        loc=dt.astimezone(sb.WARSAW)
        return {'id':f'eb-{yearcode}-{number}','leagueId':league,'league':label,'season':yearcode,'gameCode':number,
                'homeId':ids[0],'awayId':ids[1],'home':names[0],'away':names[1],
                'homeAliases':[clubs[0].get(k) for k in ('name','abbreviatedName','editorialName')],
                'awayAliases':[clubs[1].get(k) for k in ('name','abbreviatedName','editorialName')],
                'date':loc.date().isoformat(),'time':loc.strftime('%H:%M'),'kickoff':int(dt.timestamp()),
                'state':'post' if done else 'pre','status':'STATUS_FINAL' if done else 'STATUS_SCHEDULED',
                'finished':done,'score':score,'quarters':q if len(q)==2 else None,'historySource':PROVIDER,
                'historyScope':label+' · tylko mecze tych rozgrywek'}
    except (KeyError,TypeError,ValueError,AttributeError):return None

def schedule(league,year):
    if league not in LEAGUES:raise EuroBasketError('Nieobsługiwana liga.')
    rows=[f for r in season_items(LEAGUES[league][0],year,'games') if (f:=parse_game(r,league,year))]
    counts=Counter(f['id'] for f in rows)
    return sorted([f for f in rows if counts[f['id']]==1],key=lambda f:f['kickoff'])

def fixtures(day,league):
    return {'matches':[f for f in schedule(league,season_for(day)) if f['date']==day.isoformat() and nb.upcoming(f)],'provider':PROVIDER}

def fixture(day,league,mid):
    f=next((x for x in schedule(league,season_for(day)) if x['id']==mid and x['date']==day.isoformat()),None)
    if not f:raise EuroBasketError('Nie znaleziono potwierdzonego meczu w tych rozgrywkach.')
    return f

# Explicit observed Superbet spellings, scoped to the official club code.
# Distinguish Roma Basketball (BCR) from Maxima Roma (MRO).
ALIASES={
'MAD':['Real Madryt'],'DUB':['Dubai'],'ULK':['Fenerbahce'],'PAN':['Panathinaikos'],'BAS':['Baskonia'],'PAM':['Valencia'],'PAR':['Partizan'],'ZAL':['Zalgiris'],'IST':['Anadolu Efes'],'BES':['Besiktas'],'OLY':['Olympiacos'],'PRS':['Paris'],'RED':['Crvena Zvezda'],'MUN':['Bayern Monachium'],'MIL':['Milano','Olimpia Milano'],
'ASV':['ASVEL'],'HTA':['Hapoel Tel Aviv'],'TEL':['Maccabi Tel Aviv'],
'BAR':['Barcelona'],'PAO':['PAOK Saloniki'],'ARI':['Aris Saloniki'],
'VNC':['Venezia'],'BAH':['Bahcesehir Koleji'],'TTK':['Turk Telekom'],
'SIA':['BC Siauliai'],'TNF':['Tenerife'],'MAN':['Manresa'],'TRT':['Derthona Tortona'],
'TRN':['Aquila Trento'],'BUD':['Buducnost Podgorica'],'BOU':['JL Bourg'],
'JER':['Hapoel Jerusalem'],'NAP':['Napoli'],'KLA':['Neptunas'],'CLU':['U BT Cluj'],'ULM':['Ulm'],'LKB':['Lietkabelis'],'LEM':['Le Mans'],'BGS':['San Pablo Burgos'],
'RIG':['Rigas Zelli'],'BOS':['Bosna Sarajevo'],'BCR':['BC Roma SPQR'],
'WRO':['Śląsk Wrocław'],'BUR':['Tofas'],'LJU':['Cedevita Olimpija'],
}
def matches_name(name,f,side):
    wanted=sb.norm(name)
    return bool(wanted) and wanted in {sb.norm(v) for v in f.get(side+'Aliases',[])+ALIASES.get(f[side+'Id'],[]) if isinstance(v,str) and v}

def match_offer(f,rows,struct,now=None):
    now=time.time() if now is None else now
    if not nb.upcoming(f,now):return None
    cats,tours=struct;found=[]
    for r in rows:
        try:
            v=r['fixture'];start=sb.timestamp(v.get('utc_date'));ms=v.get('unix_date_millis')
            t=tours.get(str(v['tournament_id']),'')
            tour_ok=t=='euroliga' if f['leagueId']=='euroleague' else bool(re.fullmatch(r'euro ?cup (?:gr [a-d]|playoff)',t))
            if not tour_ok or str(v['sport_id'])!='4' or start is None or start<=now or abs(start-f['kickoff'])>600 or type(ms) not in (int,float) or abs(ms/1000-start)>1:continue
            state=v.get('offer_state_status') or {}
            if state.get('1')!=1 or state.get('2')==1 or type(r['event_id']) is not int or r['event_id']<=0:continue
            h,a=sb.sides(r)
            if matches_name(h,f,'home') and matches_name(a,f,'away') and not matches_name(h,f,'away') and not matches_name(a,f,'home'):found.append(r)
        except (KeyError,TypeError,ValueError,AttributeError):continue
    return found[0] if len(found)==1 else None

def quotes(day,league,mid):
    f=fixture(day,league,mid)
    def missing(reason):return {'matched':False,'reason':reason,'quotes':[],'markets':[],'offerCount':0,'provider':sb.PROVIDER}
    struct=sb.structure();x=match_offer(f,nb.catalogue(day),struct)
    if not x:return missing('Brak jednoznacznego meczu w aktywnej ofercie Superbet PL.')
    d,at=sb.request('v3/pl-PL/events',{'events':str(x['event_id']),'includeOnly':'fixture,markets'},90)
    q=match_offer(f,d.get('events',[]),struct)
    if not q or q['event_id']!=x['event_id']:return missing('Oferta nie potwierdziła zgodności meczu.')
    prices=nb.parse_prices(q,1);groups=nb.all_prices(q,1)
    return {'matched':True,'reason':'' if prices else 'Brak rozpoznanych aktywnych rynków zawodników.','quotes':prices,'markets':groups,
            'provider':sb.PROVIDER,'offerCount':sum(len(m['odds']) for m in groups),'offerKickoff':sb.timestamp(q['fixture']['utc_date']),
            'fetchedAt':datetime.fromtimestamp(at,timezone.utc).isoformat(),'live':False}

STAT_KEYS={'Points':'PTS','TotalRebounds':'REB','Assistances':'AST','Steals':'STL','Turnovers':'TO','BlocksFavour':'BLK','FoulsCommited':'PF',
           'FieldGoalsMade2':'2PTMade','FieldGoalsAttempted2':'2PTAttempted','FieldGoalsMade3':'3PTMade','FieldGoalsAttempted3':'3PTAttempted',
           'FreeThrowsMade':'FTMade','FreeThrowsAttempted':'FTAttempted','OffensiveRebounds':'OREB','DefensiveRebounds':'DREB'}

def player_stats(raw):
    m=re.fullmatch(r'(\d+):([0-5]\d)',str(raw.get('Minutes','')).strip())
    if not m or int(m[1])*60+int(m[2])<=0:return None
    out={'MIN':int(m[1])+int(m[2])/60}
    for k,v in STAT_KEYS.items():
        val=integer(raw.get(k))
        if val is not None:out[v]=val
    for s in ('2PT','3PT','FT'):
        a,b=s+'Made',s+'Attempted'
        if a in out and b in out and out[a]>out[b]:out.pop(a);out.pop(b)
    for k,parts in [('FGMade',('2PTMade','3PTMade')),('FGAttempted',('2PTAttempted','3PTAttempted')),('PRA',('PTS','REB','AST')),('PR',('PTS','REB')),('PA',('PTS','AST')),('RA',('REB','AST'))]:
        if all(x in out for x in parts):out[k]=sum(out[x] for x in parts)
    if all(k in out for k in ('PTS','REB','AST','STL','BLK')):
        n=sum(out[k]>=10 for k in ('PTS','REB','AST','STL','BLK'));out.update(DD=int(n>=2),TD=int(n>=3))
    return out

def parse_box(data,f):
    if not f['finished'] or data.get('Live') is not False or len(data.get('Stats',[]))!=2: return {}
    out={}
    for i,side in enumerate(('home','away')):
        team=data['Stats'][i];tid=f[side+'Id'];rows=team.get('PlayersStats')
        if not isinstance(rows,list) or not rows or team.get('totr',{}).get('Points')!=f['score'][i]:return {}
        if any(str(p.get('Team','')).strip()!=tid for p in rows):return {}
        players={};seen=set()
        for p in rows:
            pid=str(p.get('Player_ID','')).strip();name=p.get('Player')
            if not re.fullmatch(r'P[A-Z0-9]{2,12}',pid) or not isinstance(name,str) or not name.strip() or pid in seen:return {}
            seen.add(pid);stats=player_stats(p)
            if stats is not None:players[pid]={'id':pid,'name':name,'starter':p.get('IsStarter')==1,'stats':stats}
        if not players or any('PTS' not in p['stats'] for p in players.values()) or sum(p['stats']['PTS'] for p in players.values())!=f['score'][i]:return {}
        out[tid]=players
    return out

def box(f):
    d=fetch(BOX+'?'+urlencode({'gamecode':f['gameCode'],'seasoncode':f['season']}),86400)
    return parse_box(d,f)

def current_rosters(league,year):
    code=LEAGUES[league][0];res={};active=Counter()
    for r in season_items(code,year,'people'):
        if r.get('type')!='J' or r.get('active') is not True or (r.get('season') or {}).get('code')!=code+str(year):continue
        p=r.get('person') or {};club=r.get('club') or {}
        person=str(p.get('code',''));tid=club.get('code');name=p.get('name')
        if not re.fullmatch(r'[A-Z0-9]{2,12}',person) or not isinstance(tid,str) or not isinstance(name,str) or not name.strip():continue
        pid='P'+person;active[pid]+=1;res.setdefault(tid,{})[pid]={'id':pid,'name':name,'position':r.get('positionName') or ''}
    return {tid:{pid:p for pid,p in v.items() if active[pid]==1} for tid,v in res.items()}

def analyze(day,league,mid,n):
    f=fixture(day,league,mid)
    if not nb.upcoming(f):raise EuroBasketError('Mecz nie jest już przed rozpoczęciem.')
    cutoff=min(time.time(),f['kickoff']);year=season_for(day);tids=[f['homeId'],f['awayId']]
    def select(rows,tid):return sorted([x for x in rows if x['finished'] and x['kickoff']+3*3600<=cutoff and tid in (x['homeId'],x['awayId'])],key=lambda x:x['kickoff'],reverse=True)[:n]
    rows=schedule(league,year)
    warnings=[]
    # Previous season of the same competition only; no domestic fixtures or
    # NBA stats are mixed in. Older players still require current roster proof.
    if min(len(select(rows,tid)) for tid in tids)<n:
        try:rows+=schedule(league,year-1)
        except EuroBasketError:warnings.append('Poprzedni sezon niedostępny.')
    histories=[select(rows,tid) for tid in tids]
    chosen={x['id']:x for h in histories for x in h}
    def detail(x):
        try:return x['id'],box(x)
        except (EuroBasketError,TypeError,ValueError,AttributeError,KeyError):return x['id'],{}
    with ThreadPoolExecutor(max_workers=4) as pool:details=dict(pool.map(detail,chosen.values()))
    try:rosters=current_rosters(league,year)
    except EuroBasketError:rosters={};warnings.append('Nie udało się potwierdzić aktualnych kadr.')
    teams=[]
    for ti,(tid,hist) in enumerate(zip(tids,histories)):
        cur=rosters.get(tid,{});players={pid:{**p,'inRoster':True,'history':[]} for pid,p in cur.items()};history=[]
        for x in hist:
            i=0 if x['homeId']==tid else 1;j=1-i;side=('home','away')[i];opp=('home','away')[j]
            r={'id':x['id'],'playerBoxComplete':bool(details.get(x['id'],{}).get(tid,{})),'date':x['date'],'kickoff':x['kickoff'],'opponent':x[opp],'venue':'H' if i==0 else 'A','pf':x['score'][i],'pa':x['score'][j],
               'qFor':(x['quarters'] or {}).get(side),'qAgainst':(x['quarters'] or {}).get(opp)}
            history.append(r)
            for pid,p in details.get(x['id'],{}).get(tid,{}).items():
                if pid not in players:continue
                players[pid]['history'].append({k:r[k] for k in ('id','date','kickoff','opponent','venue')}|{'starter':p['starter'],'stats':p['stats']})
        teams.append({'id':tid,'name':f[('home','away')[ti]],'history':history,'rosterAvailable':bool(cur),'players':list(players.values())})
    covered=sum(bool(x) for x in details.values())
    if covered<len(chosen):warnings.append(f'Boxscore: {covered}/{len(chosen)} potwierdzonych spotkań. Brak danych nie jest zerem.')
    if any(len(h)<n for h in histories):warnings.append('Mniej meczów niż wybrany zakres. Stosujemy wskazany filtr pokrycia.')
    if not nb.upcoming(f):raise EuroBasketError('Mecz się rozpoczął.')
    return {'fixture':f,'teams':teams,'requested':len(chosen),'summaryCovered':covered,'warnings':warnings,'provider':PROVIDER,'cutoff':cutoff}

def result(day,league,mid):
    f=fixture(day,league,mid);out={'fixture':f,'summaryAvailable':False,'players':{},'source':PROVIDER}
    if not f['finished']:return out
    try:
        players=box(f)
        if players:out.update(summaryAvailable=True,players=players)
    except (EuroBasketError,TypeError,ValueError,AttributeError,KeyError):pass
    return out
