"""Public Superbet tennis fixtures and prices, independently scored against ESPN singles results."""
import math, re, threading, time, json
from collections import Counter, OrderedDict, defaultdict
from datetime import datetime, date, timedelta, timezone
from urllib.request import Request, urlopen
import superbet_public as sb
import tennis_service_stats as service_stats
from nba_coupons import active_price

class TennisError(Exception): pass
LEAGUES = {'atp':'ATP','wta':'WTA','united':'United Cup','challenger':'ATP Challenger','wta125':'WTA 125','itfm':'ITF mężczyzn','itfw':'ITF kobiet','utr':'UTR','other':'Pozostałe turnieje'}
GROUPS = {'atp':'atp','wta':'wta','united cup':'united','challenger':'challenger','wta 125':'wta125','itf world tennis m':'itfm','itf world tennis k':'itfw','utr m':'utr','utr k':'utr'}
TOURS = {'atp':('atp',),'wta':('wta',),'united':('atp','wta'),'challenger':('atp',),'wta125':('wta',),'itfm':(),'itfw':(),'utr':(),'other':()}
def league_valid(key):
    return key in LEAGUES
def name(s):
    # Exact complete name, accents/punctuation normalized. No surname-only fuzzy matches.
    if not isinstance(s,str):return ''
    v=sb.norm(s)
    aliases={'alexander shevchenko':'aleksandr shevchenko'}
    return aliases.get(v,v) if len(v.split())>=2 else ''
def fixture(row, day, struct, prematch=True, now=None):
    now=time.time() if now is None else now
    v=row.get('fixture') or {};eid=row.get('event_id');kick=sb.timestamp(v.get('utc_date'))
    ms=v.get('unix_date_millis');state=v.get('offer_state_status') or {}
    if type(eid)!=int or eid<=0 or v.get('sport_id')!=2 or kick is None or type(ms) not in (int,float) or not math.isfinite(ms) or abs(ms/1000-kick)>1:return None
    local=datetime.fromtimestamp(kick,sb.WARSAW)
    if local.date()!=day or prematch and (kick<=now or state.get('1')!=1 or state.get('2')==1):return None
    cats,tours=struct
    cat=cats.get(str(v.get('category_id')),'');t=tours.get(str(v.get('tournament_id')),'')
    if not cat or not t:return None
    group=GROUPS.get(cat,'other')
    if 'next gen' in t:group='other'
    h,a=map(str.strip,sb.sides(row));hi,ai=str(v.get('home_team_id') or ''),str(v.get('away_team_id') or '')
    # Doubles and mixed doubles require a separate scoring model.
    if not name(h) or not name(a) or name(h)==name(a) or any(x in (h+' '+a) for x in ('/',' & ',' + ')) or re.search(r'\b(debel|doubles|mikst|mixed)\b',t) or not hi.isdigit() or not ai.isdigit() or hi==ai:return None
    best=5 if group=='atp' and re.search(r'australian open|roland garros|french open|wimbledon|us open',t) and not re.search(r'kwalifik|qualif',t) else 3
    return {'id':'sb-'+str(eid),'leagueId':group,'league':t.title(),'home':h,'away':a,'homeId':hi,'awayId':ai,'date':day.isoformat(),'time':local.strftime('%H:%M'),'kickoff':kick,'state':'pre','status':'STATUS_SCHEDULED','finished':False,'bestOf':best,'historySource':'ESPN' if TOURS[group] else None,'analysisAvailable':bool(TOURS[group]),'historyScope':'singiel · zakończone mecze'}
def fixtures(day,league,days=1):
    today=datetime.now(sb.WARSAW).date()
    days=max(1,min(int(days),7,(today+timedelta(days=8)-day).days))
    start=datetime.combine(day,datetime.min.time(),sb.WARSAW)
    fmt=lambda dt:dt.astimezone(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
    data,_=sb.request('v3/pl-PL/events',{'startDate':fmt(start),'endDate':fmt(start+timedelta(days=days)),'index':'active-prematch','sports':'2','includeOnly':'fixture'},90)
    rows=data.get('events')
    if not isinstance(rows,list):raise TennisError('Superbet: brak prawidłowego terminarza tenisa.')
    struct=sb.structure();matches=[]
    for r in rows:
        k=sb.timestamp((r.get('fixture') or {}).get('utc_date'))
        if not k:continue
        d=datetime.fromtimestamp(k,sb.WARSAW).date()
        if day<=d<day+timedelta(days=days) and (f:=fixture(r,d,struct)):matches.append(f)
    count=Counter(f['id'] for f in matches)
    matches=sorted((f for f in matches if count[f['id']]==1),key=lambda f:f['kickoff'])
    options={}
    for f in matches:
        op=options.setdefault(f['leagueId'],{'id':f['leagueId'],'label':LEAGUES[f['leagueId']],'count':0,'firstDate':f['date'],'analysisAvailable':f['analysisAvailable']})
        op['count']+=1
    return {'matches':[f for f in matches if league=='all' or f['leagueId']==league],'provider':sb.PROVIDER,'leaguesChecked':len(options),'leagueOptions':list(options.values()),'unavailable':[]}

def detail(day,league,id):
    data,at=sb.request('v3/pl-PL/events',{'events':id[3:],'includeOnly':'fixture,markets'},90)
    rows=data.get('events')
    if not isinstance(rows,list):raise TennisError('Superbet: niekompletna odpowiedź.')
    struct=sb.structure()
    matches=[(r,f) for r in rows if (f:=fixture(r,day,struct)) and f['id']==id and f['leagueId']==league]
    if len(matches)!=1:raise TennisError('Brak potwierdzonego meczu przed rozpoczęciem.')
    r,f=matches[0]
    return f,r,at

def half(v,positive=True):
    try:x=float(v)
    except (TypeError,ValueError):return None
    return x if math.isfinite(x) and abs(x)<=200 and abs(x)%1==.5 and (not positive or x>=.5) else None

def parse_quotes(row,f):
    """Match numeric market IDs, names, selection and line; exclude ambiguous/push markets."""
    h,a=f['home'],f['away']
    totals={1002:('games','Liczba gemów'),2392:('sets','Liczba setów'),999:('games1',h+' liczba gemów'),996:('games2',a+' liczba gemów'),230641:('tiebreaks','Liczba tiebreaków'),235336:('aces','Liczba asów'),232681:('aces1',h+' liczba asów'),232682:('aces2',a+' liczba asów'),235338:('df','Liczba podwójnych błędów'),233658:('df1',h+' liczba podwójnych błędów'),233659:('df2',a+' liczba podwójnych błędów')}
    handicaps={520:('gameshcp','Handicap gemy'),200776:('setshcp','Handicap setowy'),235337:('aceshcp','Liczba asów - handicap'),235344:('dfhcp','Podwójne błędy - handicap')}
    out=[]
    for m in row.get('markets') or []:
        mid=m.get('id');title=m.get('name') or '';nt=sb.norm(title)
        for q in m.get('odds') or []:
            if not active_price(q):continue
            md=q['metadata'];sel=str(md.get('name') or '').strip();code=str(md.get('code') or '');sp=md.get('specifiers') or {}
            if not isinstance(sp,dict):continue
            scope='match';kind=side=None;line=None;sn=str(sp.get('setnr',''));validset=sn in ('1','2') # later sets can be void; exclude them
            if mid==521 and nt==sb.norm('Zwycięzca') and not sp and sel in ('1','2') and code==sel:
                kind,side='winner',sel
            elif mid==523 and nt==sb.norm('X. set - zwycięzca') and validset and set(sp)=={'setnr'} and code in ('1','2') and sb.norm(sel)==sb.norm(sn+'. set - '+(h if code=='1' else a)):
                scope,kind,side='s'+sn,'winner',code
            elif mid in (518,522) and nt==sb.norm((h if mid==518 else a)+' wygra seta') and not sp and sel in ('Tak','Nie') and code==(('0' if sel=='Nie' else '')+('1' if mid==518 else '2')):
                kind,side=('setwin1' if mid==518 else 'setwin2'),('yes' if sel=='Tak' else 'no')
            elif mid==237052 and nt==sb.norm('Dokładny wynik') and not sp and re.fullmatch(r'[0-3]:[0-3]',sel):
                x,y=map(int,sel.split(':'));required=(f.get('bestOf',3)+1)//2
                if max(x,y)!=required or min(x,y)>=required:continue
                kind,side='score',sel
            elif mid==602 and nt==sb.norm('Tiebreak w X. secie') and validset and set(sp)=={'setnr'} and sel in (sn+'.set - Tak',sn+'.set - Nie'):
                scope,kind,side='s'+sn,'tiebreak','yes' if sel.endswith('Tak') else 'no'
            else:
                spec=totals.get(mid);hcp=handicaps.get(mid)
                if validset:
                    scope='s'+sn
                    spec={524:('games',sn+'. set - liczba gemów'),230656:('games1',sn+'. set - '+h+' liczba gemów'),230663:('games2',sn+'. set - '+a+' liczba gemów')}.get(mid)
                    hcp={1003:('gameshcp',sn+'. set - handicap gemy')}.get(mid)
                if spec and nt==sb.norm(spec[1]) and set(sp)==({'setnr','total'} if validset else {'total'}):
                    line=half(sp.get('total'));mm=re.fullmatch(r'(poniżej|powyżej)\s+(\d+(?:[.,]\d+)?)',sel,re.I)
                    if line is None or not mm or float(mm[2].replace(',','.'))!=line:continue
                    kind,side=spec[0],'over' if mm[1].lower()=='powyżej' else 'under'
                elif hcp and nt==sb.norm(hcp[1]) and set(sp)==({'setnr','hcp'} if validset else {'hcp'}):
                    mm=re.fullmatch(r'(.+?)\s*\(([+-]?\d+(?:\.\d+)?)\)',sel)
                    if not mm:continue
                    side='1' if name(mm[1])==name(h) else '2' if name(mm[1])==name(a) else None
                    line=half(mm[2],False);base=half(sp.get('hcp'),False)
                    if not side or line is None or base is None or line!=(base if side=='1' else -base) or code not in ('',side):continue
                    kind=hcp[0]
                else:continue
            if kind and side:out.append({'market':scope+':'+kind,'marketName':title,'selection':sel,'side':side,'line':line,'price':q['price']})
    counts=Counter((q['market'],q['side'],q['line']) for q in out)
    return [q for q in out if counts[(q['market'],q['side'],q['line'])]==1]
def quotes(day,league,id):
    f,r,at=detail(day,league,id);prices=parse_quotes(r,f)
    return {'matched':True,'quotes':prices,'provider':sb.PROVIDER,'offerCount':len(prices),'offerKickoff':f['kickoff'],'fetchedAt':datetime.fromtimestamp(at,timezone.utc).isoformat(),'reason':'' if prices else 'Brak rozpoznanych rynków.'}

# ESPN returns complete tournaments for date ranges. Cache compact verified
# matches, not raw multi-megabyte responses. Bound both cache and requests.
_LOCK=threading.RLock()
_CACHE=OrderedDict()
def parse_espn(data,tour):
    if not isinstance(data.get('events'),list) or not isinstance(data.get('leagues'),list):raise TennisError('ESPN: niekompletne dane tenisowe.')
    slug='mens-singles' if tour=='atp' else 'womens-singles'
    matches={}
    for e in data['events']:
        tournament=str(e.get('name',''))
        if not tournament or 'next gen' in tournament.lower():continue
        for g in e.get('groupings') or []:
            if (g.get('grouping') or {}).get('slug')!=slug:continue
            for c in g.get('competitions') or []:
                if ((c.get('status') or {}).get('type') or {}).get('name')!='STATUS_FINAL':continue
                if (c.get('type') or {}).get('slug')!=slug:continue
                if re.search(r'\b(ret|retired|walkover|w/o|withdrawn)\b',' '.join(str(x.get('text','')) for x in c.get('notes',[])),re.I):continue
                sides=c.get('competitors') or [];ts=sb.timestamp(c.get('date'));mid=str(c.get('id',''))
                if len(sides)!=2 or ts is None or not mid.isdigit():continue
                people=[];scores=[]
                for s in sides:
                    n=(s.get('athlete') or {}).get('fullName') or (s.get('athlete') or {}).get('displayName');pid=str(s.get('id',''))
                    ls=s.get('linescores') or []
                    if not name(n) or not pid.isdigit() or int(pid)<=0 or not ls or any(type(x.get('value')) not in (int,float) or not math.isfinite(x['value']) or x['value']%1 or not 0<=x['value']<=7 or type(x.get('winner')) is not bool for x in ls):break
                    stats={}
                    for st in s.get('statistics') or []:
                        key={'aces':'aces','doubleFaults':'df'}.get(st.get('name'))
                        val=st.get('value')
                        if key and type(val) in (int,float) and math.isfinite(val) and val>=0 and val%1==0:stats[key]=int(val)
                    people.append({'id':pid,'name':n,'winner':s.get('winner'),'stats':stats})
                    scores.append([(int(x['value']),x['winner']) for x in ls])
                if len(people)!=2 or len(scores[0])!=len(scores[1]) or people[0]['id']==people[1]['id'] or name(people[0]['name'])==name(people[1]['name']):continue
                sets=[];wins=[0,0];valid=True
                expected=3 if tour=='atp' and e.get('major') is True and not re.search(r'qualif',str((c.get('round') or {}).get('displayName','')),re.I) else 2
                for (x,xw),(y,yw) in zip(*scores):
                    if x==y or xw==yw or xw!=(x>y) or (max(x,y)==6 and min(x,y)>4) or (max(x,y)==7 and min(x,y) not in (5,6)) or max(x,y)<6 or max(wins)>=expected:
                        valid=False;break
                    wins[0 if xw else 1]+=1;sets.append([x,y])
                if not valid or max(wins)!=expected or min(wins)>=expected or people[0]['winner'] is not (wins[0]>wins[1]) or people[1]['winner'] is not (wins[1]>wins[0]):continue
                matches[mid]={'id':mid,'start':ts,'date':datetime.fromtimestamp(ts,sb.WARSAW).date().isoformat(),'tour':tour,'eventId':str(e.get('id') or tournament),'tournament':tournament,'bestOf':expected*2-1,'people':people,'sets':sets}
    return list(matches.values())
def period(tour,start,end):
    key=(tour,start,end)
    with _LOCK:
        old=_CACHE.get(key);now=time.time()
        if old and now-old[0]<(900 if end>=datetime.now(sb.WARSAW).date()-timedelta(days=2) else 43200):
            _CACHE.move_to_end(key);return old[1]
        url='https://site.api.espn.com/apis/site/v2/sports/tennis/'+tour+'/scoreboard?dates='+start.strftime('%Y%m%d')+'-'+end.strftime('%Y%m%d')
        try:
            with urlopen(Request(url,headers={'Accept':'application/json'}),timeout=15) as response:raw=response.read(12*1024*1024+1)
            if len(raw)>12*1024*1024:raise TennisError('ESPN: odpowiedź zbyt duża.')
            rows=parse_espn(json.loads(raw),tour)
        except (OSError,ValueError,TypeError) as e:
            raise TennisError('ESPN: nie udało się potwierdzić historii tenisa.') from e
        _CACHE[key]=(now,rows)
        while len(_CACHE)>16:_CACHE.popitem(last=False)
        return rows
def months(day):
    """Two-month windows, newest first; requests shared across fixtures."""
    end=day
    for _ in range(7):
        start=(end.replace(day=1)-timedelta(days=1)).replace(day=1)
        yield start,end
        end=start-timedelta(days=1)
def identities(rows,wanted):
    return [{(r['tour'],p['id']) for r in rows for p in r['people'] if name(p['name'])==key} for key in wanted]
def observation(r,i):
    a,b=r['people'][i],r['people'][1-i]
    sets=[[x[i],x[1-i]] for x in r['sets']]
    return {'id':r['id'],'date':r['date'],'kickoff':r['start'],'opponent':b['name'],'opponentId':b['id'],'tournament':r['tournament'],'bestOf':r['bestOf'],'sets':sets,'won':a['winner'],'stats':{'own':a['stats'],'opp':b['stats']},'serviceSource':service_stats.SOURCE if a.get('serviceSource') or b.get('serviceSource') else ('ESPN' if a['stats'] or b['stats'] else None)}
def history(day,league,id,n):
    f,_,_=detail(day,league,id);tours=TOURS[league]
    if not tours:raise TennisError('Brak potwierdzonego źródła historii tego turnieju.')
    cutoff=min(time.time(),f['kickoff']);today=datetime.fromtimestamp(cutoff,sb.WARSAW).date()
    wanted=[name(f['home']),name(f['away'])];seen={}
    for i,(start,end) in enumerate(months(today)):
        for t in tours:
            for r in period(t,start,end):
                if r['start']<cutoff:seen[(t,r['id'])]=r
        ids=identities(seen.values(),wanted)
        # United Cup singles must belong to the same tour.
        if all(len(x)==1 for x in ids) and next(iter(ids[0]))[0]==next(iter(ids[1]))[0]:
            counts=[sum(r['bestOf']==f['bestOf'] and any((r['tour'],p['id']) in x for p in r['people']) for r in seen.values()) for x in ids]
            if min(counts)>=n:break
        if i>=2 and not all(ids):break # unsupported player: avoid a full year of requests
    ids=identities(seen.values(),wanted)
    if not all(len(x)==1 for x in ids) or next(iter(ids[0]))[0]!=next(iter(ids[1]))[0] or ids[0]==ids[1]:
        raise TennisError('ESPN: nie znaleziono jednoznacznej historii obojga zawodników.')
    ordered=sorted(seen.values(),key=lambda r:r['start'],reverse=True)
    selected=[[(r,i) for r in ordered if r['bestOf']==f['bestOf'] for i,p in enumerate(r['people']) if (r['tour'],p['id']) in x][:n] for x in ids]
    direct=[(r,i) for r in ordered for i,p in enumerate(r['people']) if (r['tour'],p['id']) in ids[0] and (r['tour'],r['people'][1-i]['id']) in ids[1]][:10]
    # Only enrich selected existing observations; never substitute older
    # matches for recent matches with missing service stats.
    targets={(r['tour'],r['id']):r for group in selected+[direct] for r,_ in group}
    extra=service_stats.enrich(ordered,list(targets.values()),name)
    def obs(group):
        return [observation(extra.get((r['tour'],r['id']),r),i) for r,i in group]
    groups=[obs(group) for group in selected]
    h2h=obs(direct)
    if f['kickoff']<=time.time():raise TennisError('Mecz już się rozpoczął.')
    return {'fixture':f,'historyH':groups[0],'historyA':groups[1],'h2h':h2h,'provider':'ESPN + TennisMyLife' if extra else 'ESPN','serviceStatsProvider':service_stats.SOURCE if extra else None,'warnings':['Historia wyłącznie zakończonych singli w tym samym formacie setów. Brak statystyk nie jest zerem.','Statystyki serwisu z TennisMyLife tylko po jednoznacznym dopasowaniu obu zawodników, daty, turnieju i wyniku setów.']}

def result(day,league,id,home,away,hi,ai,kickoff):
    wanted=[name(home),name(away)]
    if not all(wanted) or wanted[0]==wanted[1] or league not in TOURS:raise TennisError('Nieprawidłowa tożsamość meczu.')
    matches={};history_rows=[]
    for tour in TOURS[league]:
        rows=period(tour,day-timedelta(days=1),day+timedelta(days=1));history_rows.extend(rows)
        for r in rows:
            if abs(r['start']-kickoff)>12*3600 or {name(p['name']) for p in r['people']}!=set(wanted):continue
            matches[(tour,r['id'])]=r
    if len(matches)!=1:raise TennisError('ESPN: brak jednoznacznego ukończonego meczu.')
    r=next(iter(matches.values()));i=0 if name(r['people'][0]['name'])==wanted[0] else 1
    r=service_stats.enrich(history_rows,[r],name).get((r['tour'],r['id']),r)
    return {'fixture':{'id':id,'homeId':hi,'awayId':ai,'finished':True},'summaryAvailable':True,'tennis':observation(r,i)}
