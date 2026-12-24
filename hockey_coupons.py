"""Superbet prematch hockey markets, linked to independently confirmed results."""
import math,re,time
from datetime import datetime,timedelta,timezone
from collections import Counter
import superbet_public as sb
from nba_coupons import active_price
import hockey_data as hd

def fixture(row,day,struct,prematch=True,now=None):
    now=time.time() if now is None else now
    v=row.get('fixture') or {};eid=row.get('event_id');kick=sb.timestamp(v.get('utc_date'))
    ms=v.get('unix_date_millis');state=v.get('offer_state_status') or {}
    if type(eid)!=int or eid<=0 or v.get('sport_id')!=3 or kick is None or type(ms) not in (int,float) or abs(ms/1000-kick)>1:return None
    local=datetime.fromtimestamp(kick,sb.WARSAW)
    if local.date()!=day or prematch and (kick<=now or state.get('1')!=1 or state.get('2')==1):return None
    cats,tours=struct
    league=next((k for k,(_,cat,tour,_) in hd.LEAGUES.items() if cats.get(str(v.get('category_id')))==sb.norm(cat) and tours.get(str(v.get('tournament_id')))==sb.norm(tour)),None)
    ci,ti=str(v.get('category_id')),str(v.get('tournament_id'))
    if not league:
        if not (ci.isdigit() and ti.isdigit() and cats.get(ci) and tours.get(ti)):return None
        league='hockey.sb.'+ci+'.'+ti
        if not hd.league_id_valid(league):return None
    label,_,_,source=hd.LEAGUES.get(league,(tours.get(ti,'').title(),None,None,None))
    h,a=map(str.strip,sb.sides(row));hi,ai=str(v.get('home_team_id') or ''),str(v.get('away_team_id') or '')
    if not h or not a or not hi.isdigit() or not ai.isdigit() or hi==ai:return None
    return {'id':'sb-'+str(eid),'leagueId':league,'league':label,'home':h,'away':a,'homeId':hi,'awayId':ai,'date':day.isoformat(),'time':local.strftime('%H:%M'),'kickoff':kick,'state':'pre','status':'STATUS_SCHEDULED','finished':False,'historySource':source,'analysisAvailable':bool(source),'historyScope':'historia ligowa'}
def fixtures(day,league,days=1):
    today=datetime.now(sb.WARSAW).date()
    days=max(1,min(int(days),7,(today+timedelta(days=8)-day).days))
    start=datetime.combine(day,datetime.min.time(),sb.WARSAW)
    fmt=lambda dt:dt.astimezone(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
    data,_=sb.request('v3/pl-PL/events',{'startDate':fmt(start),'endDate':fmt(start+timedelta(days=days)),'index':'active-prematch','sports':'3','includeOnly':'fixture'},90)
    rows=data.get('events')
    if not isinstance(rows,list):raise sb.OddsError('Superbet: brak terminarza hokeja.')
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
        op=options.setdefault(f['leagueId'],{'id':f['leagueId'],'label':f['league'],'count':0,'firstDate':f['date'],'analysisAvailable':f['analysisAvailable']})
        op['count']+=1
    return {'matches':[f for f in matches if league=='all' or f['leagueId']==league],'provider':sb.PROVIDER,'leaguesChecked':len(options),'leagueOptions':list(options.values()),'unavailable':[]}
def detail(day,league,id,prematch=True):
    data,at=sb.request('v3/pl-PL/events',{'events':id[3:],'includeOnly':'fixture,markets'},90)
    rows=data.get('events')
    if not isinstance(rows,list):raise sb.OddsError('Superbet: brak prawidłowej odpowiedzi.')
    struct=sb.structure()
    matches=[(r,f) for r in rows if (f:=fixture(r,day,struct,prematch)) and f['id']==id and f['leagueId']==league]
    if len(matches)!=1:raise hd.HockeyError('Nie znaleziono potwierdzonego meczu w ofercie Superbet.')
    r,f=matches[0];return f,r,at

def half(v,positive=True):
    try:x=float(v)
    except (TypeError,ValueError):return None
    return x if math.isfinite(x) and abs(x)<=100 and abs(x)%1==.5 and (not positive or x>=.5) else None

PLAYER_TOTALS={}
for key,pl,en in [('goals','goli','goals'),('assists','asyst','assists'),('points','punktów','points'),('shots','strzałów na bramkę','shots on goal'),('blocks','zablokowanych strzałów','blocked shots'),('hits','uderzeń ciałem','hits'),('saves','obron','saves'),('penaltyMinutes','minut kar','penalty minutes')]:
    for title in ('Zawodnik - liczba '+pl+' (z dogrywką)','Zawodnik - liczba '+pl+' (z dogrywką i rzutami karnymi)','Player total '+en+' (incl. OT)','Player - '+en+' (incl. OT)'):
        PLAYER_TOTALS[sb.norm(title)]=key
def parse_quotes(row,f):
    out=[]
    for m in row.get('markets') or []:
        mid=m.get('id');title=m.get('name') or '';nt=sb.norm(title)
        for q in m.get('odds') or []:
            if not active_price(q):continue
            md=q['metadata'];name=str(md.get('name') or '').strip();code=str(md.get('code') or '');sp=md.get('specifiers') or {}
            if not isinstance(sp,dict):continue
            p=str(sp.get('periodnr',''));scope='p'+p if p in ('1','2','3') else None
            home,away=f['home'],f['away']
            regfull={640:('reg','result','Mecz'),630:('full','result','Zwycięzca (z dogrywką i rzutami karnymi)'),623:('reg','total','Liczba goli'),617:('full','total','Liczba goli (z dogrywką i rzutami karnymi)'),658:('reg','team1',home+' - liczba goli'),652:('reg','team2',away+' - liczba goli'),621:('full','team1',home+' - liczba goli (z dogrywką i rzutami karnymi)'),653:('full','team2',away+' - liczba goli (z dogrywką i rzutami karnymi)'),606:('reg','dc','Podwójna szansa'),604:('reg','handicap','Handicap'),613:('full','handicap','Handicap (z dogrywką i rzutami karnymi)'),200994:('reg','score','Dokładny wynik')}
            period={660:('result','X.tercja - zwycięzca'),649:('total',p+'. tercja - liczba goli'),674:('team1',p+'. tercja - '+home+' liczba goli'),638:('team2',p+'. tercja - '+away+' - liczba goli'),616:('dc',p+'. tercja - podwójna szansa'),678:('handicap',p+'. tercja - handicap')}
            side=None;line=None;player=None
            if mid in regfull and nt==sb.norm(regfull[mid][2]) and 'periodnr' not in sp:
                scope,kind,_=regfull[mid]
            elif mid in period and scope and nt==sb.norm(period[mid][1]):kind=period[mid][0]
            elif mid in (233935,233938) and nt==sb.norm({233935:'Anytime goalscorer (incl. OT)',233938:'Player to score 2+ goals (incl. OT)'}[mid]):
                player=sp.get('player')
                if not isinstance(player,str) or not player or sb.norm(player)!=sb.norm(name) or set(sp)!={'player'}:continue
                scope,kind='player','goals';side='over';line=.5 if mid==233935 else 1.5
            elif nt in PLAYER_TOTALS:
                player=sp.get('player');line=half(sp.get('total'))
                if not isinstance(player,str) or not player or line is None or set(sp)!={'player','total'}:continue
                mm=re.fullmatch(r'(.+?)\s*[-–]\s*(poniżej|powyżej|under|over)\s+(\d+(?:[.,]\d+)?)',name,re.I)
                if not mm or sb.norm(mm[1])!=sb.norm(player) or float(mm[3].replace(',','.'))!=line:continue
                scope,kind='player',PLAYER_TOTALS[nt];side='over' if mm[2].lower() in ('powyżej','over') else 'under'
            else:continue
            if kind=='result':
                selection=name if scope in ('reg','full') else name.removeprefix(p+'.tercja - ')
                if selection not in ('1','X','2') or scope=='full' and selection=='X' or code!=('0' if selection=='X' else selection):continue
                side=selection
            elif kind=='dc':
                if name not in ('1X','X2','12') or code!={'1X':'10','X2':'02','12':'12'}[name]:continue
                side=name
            elif kind in ('total','team1','team2'):
                line=half(sp.get('total'))
                mm=re.fullmatch(r'(poniżej|powyżej)\s+(\d+(?:[.,]\d+)?)',name,re.I)
                if line is None or not mm or float(mm[2].replace(',','.'))!=line:continue
                side='over' if mm[1].lower()=='powyżej' else 'under'
            elif kind=='handicap':
                mm=re.fullmatch(r'(.+?)\s*\(([+-]?\d+(?:\.\d+)?)\)',name)
                if not mm:continue
                side='1' if sb.norm(mm[1])==sb.norm(home) else '2' if sb.norm(mm[1])==sb.norm(away) else None
                line=half(mm[2],False);base=half(sp.get('hcp'),False)
                if not side or line is None or base is None or line!=(base if side=='1' else -base) or code not in ('',side):continue
            elif kind=='score':
                if not re.fullmatch(r'\d{1,2}:\d{1,2}',name):continue
                side=name
            if not side:continue
            out.append({'market':scope+':'+kind,'marketName':title,'selection':name,'side':side,'line':line,'price':q['price'],**({'player':player} if player else {})})
    counts=Counter((q['market'],q['side'],q['line'],q.get('player')) for q in out)
    return [q for q in out if counts[(q['market'],q['side'],q['line'],q.get('player'))]==1]
def quotes(day,league,id):
    f,r,at=detail(day,league,id)
    prices=parse_quotes(r,f)
    # Skater data are currently independently confirmed for NHL only.
    prices=[q for q in prices if not q.get('player') or league=='hockey.nhl']
    return {'matched':True,'quotes':prices,'provider':sb.PROVIDER,'offerCount':len(prices),'offerKickoff':f['kickoff'],'fetchedAt':datetime.fromtimestamp(at,timezone.utc).isoformat(),'reason':'' if prices else 'Brak rozpoznanych rynków z potwierdzoną historią.'}
def history(day,league,id,n):
    f,r,_=detail(day,league,id)
    if not f.get('analysisAvailable'):raise hd.HockeyError('Brak potwierdzonego darmowego źródła historii dla tej ligi.')
    out=hd.history(f,n,any(q.get('player') for q in parse_quotes(r,f)))
    if f['kickoff']<=time.time():raise hd.HockeyError('Mecz już się rozpoczął.')
    return out
def result(day,league,id):
    f,_,_=detail(day,league,id,prematch=False)
    return hd.result(f)
