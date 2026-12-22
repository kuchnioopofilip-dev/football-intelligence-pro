"""Public NBA offer adapter; strict identity and active player milestone quotes."""
import math,re,time
from collections import Counter
from datetime import datetime,timedelta,timezone
import superbet_public as sb

ALIASES={'la clippers':'los angeles clippers','los angeles clippers':'los angeles clippers','la lakers':'los angeles lakers','ny knicks':'new york knicks','okc thunder':'oklahoma city thunder','philadelphia sixers':'philadelphia 76ers','portland trailblazers':'portland trail blazers'}
def team(s):
    k=sb.norm(s)
    return ALIASES.get(k,k)

def catalogue(day):
    start=datetime.combine(day,datetime.min.time(),sb.WARSAW)
    fmt=lambda dt:dt.astimezone(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
    data,_=sb.request('v3/pl-PL/events',{'startDate':fmt(start),'endDate':fmt(start+timedelta(days=1)),'index':'active-prematch','sports':'4','includeOnly':'fixture'},90)
    rows=data.get('events')
    if not isinstance(rows,list):raise sb.OddsError('Superbet NBA: brak terminarza.')
    return rows

def match_fixture(f,rows,struct,now=None):
    now=time.time() if now is None else now
    cats,tours=struct
    h,a=team(f.get('home')),team(f.get('away'))
    kick=f.get('kickoff')
    if not h or not a or h==a or not isinstance(kick,(int,float)) or kick<=now:return None
    matches=[]
    for r in rows:
        if not isinstance(r,dict) or not isinstance(r.get('fixture'),dict):continue
        v=r['fixture'];start=sb.timestamp(v.get('utc_date'))
        if str(v.get('sport_id'))!='4' or start is None or start<=now or abs(start-kick)>600:continue
        ms=v.get('unix_date_millis')
        if not isinstance(ms,(int,float)) or abs(ms/1000-start)>1:continue
        if tours.get(str(v.get('tournament_id'))) not in ('usa nba','usa nba cup'):continue
        if tuple(map(team,sb.sides(r)))!=(h,a):continue
        if type(r.get('event_id')) is not int or r['event_id']<=0:continue
        if (v.get('offer_state_status') or {}).get('1')!=1:continue
        matches.append(r)
    return matches[0] if len(matches)==1 else None

# Only titles describing the entire player's game, not team, half, quarter,
# combo builder or comparison. Exact total/selection consistency is required.
STATS={
 'punkty':'PTS','punktow':'PTS','punkt':'PTS','zbiorki':'REB','zbiorek':'REB','zbiorke':'REB',
 'asysty':'AST','asyst':'AST','asyste':'AST','trojki':'3PTMade','trojek':'3PTMade',
 'trafione trojki':'3PTMade','trafionych trojek':'3PTMade','celne rzuty za 3':'3PTMade','celnych rzutow za 3':'3PTMade',
 'przechwyty':'STL','przechwytow':'STL','bloki':'BLK','blokow':'BLK',
 'punkty zbiorki asysty':'PRA','punktow zbiorek asyst':'PRA',
 'punkty zbiorki':'PR','punktow zbiorek':'PR','punkty asysty':'PA','punktow asyst':'PA',
 'zbiorki asysty':'RA','zbiorek asyst':'RA'
}
def title_market(raw):
    t=sb.norm(raw)
    t=re.sub(r' (?:w meczu|caly mecz|z dogrywka)$','',t)
    # e.g. Zawodnik - liczba punktów, Punkty zawodnika, Zawodnik - 7+ zbiórek.
    stem=r'(?:zawodnik(?:a)?|gracz(?:a)?)'
    m=re.fullmatch(stem+r' (?:liczba |suma )?(.+)',t) or re.fullmatch(r'(?:liczba |suma )?(.+) '+stem,t)
    if not m:return None
    k=m[1]
    if k in STATS:return STATS[k],None
    # Milestone must explicitly mean at least, not exact count. Preserve plus.
    rawclean=str(raw).lower().replace('ł','l')
    n=re.search(r'(\d+)\s*\+',rawclean)
    if n:
        n=int(n[1])
        k=re.sub(r'^(?:zdobedzie |zaliczy |zanotuje )?'+str(n)+r' ','',k)
        k=re.sub(r' '+str(n)+r'$','',k)
        if k in STATS and 1<=n<=100:return STATS[k],n
    m=re.fullmatch(r'(?:zdobedzie |zaliczy |zanotuje )?(?:co najmniej )?(\d+) (.+?)(?: lub wiecej)?',k)
    if m and ('co najmniej' in k or 'lub wiecej' in k):
        key=STATS.get(m[2]);n=int(m[1])
        if key and 1<=n<=100:return key,n
    return None

def parse_prices(row):
    out=[]
    for market in row.get('markets') or []:
        if not isinstance(market,dict):continue
        spec=title_market(market.get('name'))
        if not spec:continue
        key,threshold=spec
        for quote in market.get('odds') or []:
            if not isinstance(quote,dict):continue
            meta=quote.get('metadata') or {};sp=meta.get('specifiers') or {}
            price=quote.get('price')
            if quote.get('status')!=1 or quote.get('display') is not True or meta.get('offer_state_id')!=1:continue
            if type(price) not in (int,float) or not math.isfinite(price) or not 1<price<=10000:continue
            if meta.get('boost') or meta.get('is_boosted') or meta.get('price_boost') or not isinstance(sp,dict):continue
            # Explicit player name from specifier; selection must agree.
            player=sp.get('player_name') or sp.get('player') or (sp.get('player_id') if not str(sp.get('player_id') or '').isdigit() else None)
            if not isinstance(player,str) or not sb.norm(player) or len(player)>100:continue
            if not set(sp).issubset({'player_name','player_id','player','total'}):continue
            name=str(meta.get('name') or '').strip()
            pnorm=sb.norm(player)
            side=str((meta.get('extra') or {}).get('team') or '')
            if side not in ('1','2'):side=None
            if threshold is None:
                try:line=float(str(sp.get('total')).replace(',','.'))
                except (TypeError,ValueError):continue
                if not math.isfinite(line) or line<.5 or line>100:continue
                # Both conventional over half-lines and explicit N+ ladders.
                m=re.fullmatch(r'(.+?)\s*[-–—]\s*(?:powyżej|powyzej|over)\s+(\d+(?:[.,]\d+)?)',name,re.I)
                plus=re.fullmatch(r'(.+?)\s*[-–—]\s*(\d+)\s*\+',name)
                if m and sb.norm(m[1])==pnorm and float(m[2].replace(',','.'))==line and line%1==.5:
                    n=int(line+.5)
                elif plus and sb.norm(plus[1])==pnorm and line in (int(plus[2]),int(plus[2])-.5) and 1<=int(plus[2])<=100:
                    n=int(plus[2])
                else:continue
            else:
                n=threshold
                # Yes-only milestone markets: bare name or explicit name + milestone.
                if 'total' in sp:
                    try:v=float(str(sp['total']).replace(',','.'))
                    except (TypeError,ValueError):continue
                    if v not in (n,n-.5):continue
                if sb.norm(name)!=pnorm:
                    m=re.fullmatch(r'(.+?)\s*[-–—]\s*(?:tak|yes|'+str(n)+r'\s*\+)',name,re.I)
                    if not m or sb.norm(m[1])!=pnorm:continue
            out.append({'stat':key,'threshold':n,'player':player,'teamSide':side,'price':price,'market':str(market.get('name')),'selection':name})
    counts=Counter((q['stat'],q['threshold'],sb.norm(q['player']),q['teamSide']) for q in out)
    return [q for q in out if counts[q['stat'],q['threshold'],sb.norm(q['player']),q['teamSide']]==1]

def quotes(f,day,diagnostic=False):
    def missing(reason):return {'matched':False,'reason':reason,'quotes':[],'provider':sb.PROVIDER}
    if f.get('finished') or f.get('kickoff',0)<=time.time():return missing('Mecz już rozpoczęty.')
    struct=sb.structure(); ext=match_fixture(f,catalogue(day),struct)
    if not ext:return missing('Brak jednoznacznego meczu w ofercie Superbet NBA.')
    data,at=sb.request('v3/pl-PL/events',{'events':str(ext['event_id']),'includeOnly':'fixture,markets'},90)
    rows=data.get('events')
    if not isinstance(rows,list):raise sb.OddsError('Superbet NBA: brak prawidłowych kursów.')
    match=match_fixture(f,rows,struct)
    if not match or match['event_id']!=ext['event_id']:return missing('Odświeżona oferta nie potwierdziła meczu.')
    prices=parse_prices(match)
    if diagnostic:
        names=[(m.get('id'),str(m.get('name',''))[:100]) for m in match.get('markets') or [] if isinstance(m,dict) and re.search(r'zawodnik|gracz|punkt|zbi[oó]r|asyst',str(m.get('name','')),re.I)]
        print('NBA Superbet market titles: '+str(names[:35]),flush=True)
        if not prices:
            samples=[]
            for m in match.get('markets') or []:
                if isinstance(m,dict) and re.search(r'zawodnik|gracz',str(m.get('name','')),re.I):
                    q=next(iter(m.get('odds') or []),{})
                    md=q.get('metadata') or {}
                    samples.append((str(m.get('name',''))[:80],str(md.get('name',''))[:100],md.get('specifiers'),md.get('extra'),q.get('status'),q.get('display'),md.get('offer_state_id')))
                    if len(samples)>=8:break
            print('NBA Superbet format sample: '+str(samples),flush=True)
    return {'matched':True,'reason':'' if prices else 'Brak rozpoznanych aktywnych rynków zawodników.','quotes':prices,
            'provider':sb.PROVIDER,'fetchedAt':datetime.fromtimestamp(at,timezone.utc).isoformat(),
            'marketCount':len(match.get('markets') or [])}


def probe():
    import nba
    try:
        now=datetime.now(sb.WARSAW).date()
        for d in (now,now+timedelta(days=1)):
            f=next((x for x in nba.fixtures(d.isoformat()) if not x['finished'] and x['kickoff']>time.time()),None)
            if f:
                q=quotes(f,d,diagnostic=True)
                print('NBA Superbet smoke test: matched='+str(q['matched'])+' quotes='+str(len(q['quotes']))+' reason='+q.get('reason',''),flush=True)
                return
        print('NBA Superbet smoke test: no upcoming game in two dates',flush=True)
    except Exception as e:print('NBA Superbet smoke test: '+str(e),flush=True)
