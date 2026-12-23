"""Read-only public Superbet PL offer feed. No login, API key or betting actions."""
import json, math, re, threading, time
from collections import Counter, OrderedDict
from datetime import datetime, timedelta, timezone
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from urllib.error import HTTPError, URLError
from superbet_odds import norm, team, timestamp, WARSAW, OddsError

from football_leagues import EXTRA_SUPERBET, SCHEDULE_ONLY

BASE = "https://production-superbet-offer-pl.freetls.fastly.net/"
PROVIDER = "Publiczna oferta Superbet PL"
# Require both country and tournament names, in addition to two teams and kickoff.
LEAGUES = {
    "eng.1": ("Anglia", "Anglia - Premier League"),
    "eng.2": ("Anglia", "Anglia - Championship"),
    "esp.1": ("Hiszpania", "Hiszpania - LaLiga", "Hiszpania - La Liga"),
    "ger.1": ("Niemcy", "Niemcy - Bundesliga"),
    "ita.1": ("Włochy", "Włochy - Serie A"),
    "fra.1": ("Francja", "Francja - Ligue 1"),
    "ned.1": ("Holandia", "Holandia - Eredivisie"),
    "por.1": ("Portugalia", "Portugalia - Primeira Liga"),
    "tur.1": ("Turcja", "Turcja - Super Lig"),
    "ksa.1": ("Arabia Saudyjska", "Arabia Saudyjska - Pro League"),
    "pol.1": ("Polska", "Polska - Ekstraklasa"),
    "uefa.champions": ("Międzynarodowe", "Liga Mistrzów", "Liga Mistrzów - playoff"),
    "uefa.europa": ("Międzynarodowe", "Liga Europy", "Liga Europy - playoff"),
    "uefa.europa.conf": ("Międzynarodowe", "Liga Konferencji", "Liga Konferencji - playoff"),
    "esp.copa_del_rey": ("Hiszpania", "Hiszpania - Copa del Rey", "Hiszpania - Puchar"),
    "eng.league_cup": ("Anglia", "Anglia - Puchar Ligi"),
    "ita.coppa_italia": ("Włochy", "Włochy - Puchar"),
}
LEAGUES.update(EXTRA_SUPERBET)
# The numeric ID AND the exact market title must agree. Intentionally omit
# card-count markets (Superbet card scoring differs from yellow-card counts).
MARKETS = {
    547: ("1x2", "Mecz", "result"),
    562: ("ht", "1.połowa - 1X2", "teamresult"),
    560: ("second", "2.połowa - 1X2", "teamresult"),
    2365: ("htft", "1. połowa/mecz", "htft"),
    539: ("btts", "Obie drużyny strzelą", "yesno"),
    565: ("btts1", "1.połowa - obie drużyny strzelą", "yesno"),
    549: ("btts2", "2.połowa - obie drużyny strzelą", "yesno"),
    200734: ("goals", "Liczba goli", "total"),
    200735: ("goals1", "1.połowa - liczba goli", "total"),
    200738: ("goals2", "2.połowa - liczba goli", "total"),
    200741: ("score", "Dokładny wynik", "score"),
    704: ("corners", "Liczba rzutów rożnych", "total"),
    878: ("corners1", "1. połowa - liczba rzutów rożnych", "total"),
    717: ("corner1x2", "Liczba rzutów rożnych - H2H", "teamresult"),
    201590: ("shots", "Liczba strzałów", "total"),
    236218: ("player:shots", "Zawodnik - liczba strzałów", "player"),
    236220: ("player:shotsOnTarget", "Zawodnik - liczba celnych strzałów", "player"),
    239621: ("player:assists", "Zawodnik - liczba asyst", "player"),
    236222: ("player:tackles", "Zawodnik - liczba odbiorów", "player"),
    236226: ("player:goals", "Zawodnik - strzeli gola", "scorer"),
    236244: ("player:goals", "Zawodnik - strzeli 2+ gole", "scorer"),
    236246: ("player:goals", "Zawodnik - strzeli 3+ gole", "scorer"),
}
_LOCK = threading.RLock()
_CACHE = OrderedDict()
_BYTES = 0
_LAST = 0.
_BLOCKED = 0.
_BLOCK_MESSAGE = ""

def configured():
    return True  # public source needs no account/configuration

def request(path, params, ttl):
    global _BYTES, _LAST, _BLOCKED, _BLOCK_MESSAGE
    key=(path, tuple(sorted(params.items())))
    with _LOCK:
        now=time.time()
        item=_CACHE.get(key)
        if item and now-item[0]<ttl:
            _CACHE.move_to_end(key)
            return json.loads(item[1]), item[0]
        if now<_BLOCKED:
            raise OddsError(_BLOCK_MESSAGE)
        pause=.8-(time.monotonic()-_LAST)
        if pause>0: time.sleep(pause)
        _LAST=time.monotonic()
        try:
            url=BASE+path+("?" + urlencode(params) if params else "")
            with urlopen(Request(url,headers={"Accept":"application/json"}),timeout=15) as response:
                raw=response.read(6*1024*1024+1)
            if len(raw)>6*1024*1024: raise OddsError("Superbet: odpowiedź przekracza limit rozmiaru.")
            data=json.loads(raw)
            if not isinstance(data,dict) or data.get("error"):
                raise OddsError("Superbet: nieoczekiwany format odpowiedzi.")
        except HTTPError as exc:
            msg=f"Superbet: HTTP {exc.code}. Publiczne źródło niedostępne."
            if exc.code in (401,403,429):
                _BLOCKED=time.time()+300
                _BLOCK_MESSAGE=msg
            raise OddsError(msg) from None
        except (URLError,TimeoutError,ValueError,OSError):
            raise OddsError("Superbet: nie udało się pobrać prawidłowej odpowiedzi.") from None
        at=time.time()
        old=_CACHE.pop(key,None)
        if old: _BYTES-=len(old[1])
        while _CACHE and (_BYTES+len(raw)>16*1024*1024 or len(_CACHE)>=100):
            _,old=_CACHE.popitem(last=False);_BYTES-=len(old[1])
        _CACHE[key]=(at,raw);_BYTES+=len(raw)
        return data,at

def structure():
    data,_=request("v2/pl-PL/struct",{},43200)
    d=data.get("data") or {}
    if not isinstance(d.get("categories"),list) or not isinstance(d.get("tournaments"),list):
        raise OddsError("Superbet: brak katalogu lig.")
    def names(kind):
        return {str(x["id"]):norm(x.get("localNames",{}).get("pl-PL")) for x in d[kind] if isinstance(x,dict) and "id" in x}
    return names("categories"),names("tournaments")

def catalogue(day):
    start=datetime.combine(day,datetime.min.time(),WARSAW)
    fmt=lambda dt:dt.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00","Z")
    data,_=request("v3/pl-PL/events",{"startDate":fmt(start),"endDate":fmt(start+timedelta(days=1)),
                      "index":"active-prematch","sports":"5","includeOnly":"fixture"},90)
    rows=data.get("events")
    if not isinstance(rows,list):raise OddsError("Superbet: brak prawidłowego terminarza.")
    return rows

TEAM_ALIASES = {
    "olympiakos pireus":"olympiacos", "olympiakos":"olympiacos", "aek ateny":"aek athens",
    "olympiacos piraeus":"olympiacos", "inverness ct":"inverness caledonian thistle", "inverness":"inverness caledonian thistle",
    "morton":"greenock morton", "arbroath fc":"arbroath", "ayr":"ayr united",
    "atletico madryt":"atletico madrid", "real madryt":"real madrid",
    "bayern monachium":"bayern munich", "inter mediolan":"inter milan",
    "athletic bilbao":"athletic club", "manchester utd":"manchester united",
    "nottingham":"nottingham forest", "borussia moenchengladbach":"borussia mgladbach",
    "sporting lizbona":"sporting lisbon", "braga":"sporting braga", "sc braga":"sporting braga",
}
def canonical(s):
    v=team(s)
    return TEAM_ALIASES.get(v,v)

def sides(r):
    f=r.get("fixture") or {}
    names=str(f.get("event_name") or "").split("·")
    return tuple(names) if len(names)==2 else ("","")

def upcoming(f,now=None):
    now=time.time() if now is None else now
    kick=f.get("kickoff")
    return type(kick) in (int,float) and math.isfinite(kick) and kick>now and not f.get("finished") and (f.get("status") or "") in ("STATUS_SCHEDULED","STATUS_PRE_GAME","STATUS_DELAYED","")

def offered_leagues(day, now=None):
    """Select leagues with a real prematch fixture in the public catalogue.
    An unavailable catalogue raises instead of silently reporting no leagues.
    """
    now=time.time() if now is None else now
    cats,tours=structure()
    available=set()
    for row in catalogue(day):
        if not isinstance(row,dict) or not isinstance(row.get('fixture'),dict):continue
        f=row['fixture']
        start=timestamp(f.get('utc_date'))
        if f.get('sport_id')!=5 or start is None or start<=now or datetime.fromtimestamp(start,WARSAW).date()!=day:continue
        state=f.get('offer_state_status') or {}
        if state.get('1')!=1 or state.get('2')==1:continue
        available.add((cats.get(str(f.get('category_id'))),tours.get(str(f.get('tournament_id')))))
    return [code for code,(cat,*tournaments) in LEAGUES.items() if any((norm(cat),norm(tour)) in available for tour in tournaments)]


def extra_fixtures(day, now=None):
    """Prematch-only schedule from the bookmaker, with no fabricated ESPN IDs."""
    now=time.time() if now is None else now
    cats,tours=structure()
    wanted={(norm(cat),norm(tour)):(key,country,name) for key,(country,name,cat,tour) in SCHEDULE_ONLY.items()}
    out={}
    for row in catalogue(day):
        if not isinstance(row,dict) or not isinstance(row.get('fixture'),dict):continue
        f=row['fixture']
        group=wanted.get((cats.get(str(f.get('category_id'))),tours.get(str(f.get('tournament_id')))))
        if not group or f.get('sport_id')!=5:continue
        start=timestamp(f.get('utc_date'))
        if start is None or start<=now or datetime.fromtimestamp(start,WARSAW).date()!=day:continue
        ms=f.get('unix_date_millis')
        if type(ms) not in (int,float) or not math.isfinite(ms) or abs(ms/1000-start)>1:continue
        state=f.get('offer_state_status') or {}
        if state.get('1')!=1 or state.get('2')==1:continue
        home,away=map(str.strip,sides(row))
        eid=row.get('event_id')
        if type(eid) is not int or eid<=0 or not home or not away or canonical(home)==canonical(away):continue
        code,country,name=group
        out[eid]={'id':'sb-'+str(eid),'leagueId':code,'league':name,'country':country,'home':home,'away':away,
                  'kickoff':start,'time':datetime.fromtimestamp(start,WARSAW).strftime('%H:%M'),'date':day.isoformat(),
                  'finished':False,'status':'STATUS_SCHEDULED','scheduleOnly':True}
    return sorted(out.values(),key=lambda f:f['kickoff'])


def match_fixture(f,rows,league,struct,now=None):
    now=time.time() if now is None else now
    if league in LEAGUES:
        cat,*tournaments=map(norm,LEAGUES[league])
    elif league in SCHEDULE_ONLY:
        _,_,category,tournament=SCHEDULE_ONLY[league]
        cat,tournaments=norm(category),[norm(tournament)]
        if not re.fullmatch(r'sb-[1-9]\d*',str(f.get('id',''))):return None
    else:return None
    cats,tours=struct
    h,a=canonical(f.get("home")),canonical(f.get("away"))
    kick=f.get("kickoff")
    if not h or not a or h==a or not upcoming(f,now):return None
    matches=[]
    for r in rows:
        if not isinstance(r,dict) or not isinstance(r.get("fixture"),dict):continue
        v=r["fixture"]
        start=timestamp(v.get("utc_date"))
        if v.get("sport_id")!=5 or start is None or start<=now or abs(start-kick)>600:continue
        millis=v.get("unix_date_millis")
        if not isinstance(millis,(float,int)) or abs(millis/1000-start)>1:continue
        if cats.get(str(v.get("category_id")))!=cat or tours.get(str(v.get("tournament_id"))) not in tournaments:continue
        if tuple(map(canonical,sides(r)))!=(h,a):continue
        if not isinstance(r.get("event_id"),int) or r["event_id"]<=0:continue
        if league in SCHEDULE_ONLY and f.get('id')!='sb-'+str(r['event_id']):continue
        state=v.get("offer_state_status") or {}
        if state.get("1")!=1 or state.get("2")==1:continue
        matches.append(r)
    return matches[0] if len(matches)==1 else None

def parse_prices(r):
    result=[]
    home,away=sides(r)
    status=r["fixture"].get("offer_state_status") or {}
    for market in r.get("markets") or []:
        mid=market.get("id")
        spec=MARKETS.get(mid)
        if not spec:continue
        key,label,kind=spec
        if norm(market.get("name"))!=norm(label):continue
        for quote in market.get("odds") or []:
            m=quote.get("metadata") or {}
            price=quote.get("price")
            if quote.get("status")!=1 or quote.get("display") is not True or m.get("offer_state_id")!=1 or status.get("1")!=1:continue
            if isinstance(price,bool) or not isinstance(price,(int,float)) or not math.isfinite(price) or not 1<price<=10000:continue
            if m.get("boost") or m.get("is_boosted") or m.get("price_boost"):continue
            name=str(m.get("name") or "").strip(); sp=m.get("specifiers") or {}
            if not isinstance(sp,dict):continue
            player=None; line=None; side=None; team_side=None
            if kind in ("total","player"):
                expected={"total"} if kind=="total" else {"total","player_id","player_name"}
                if set(sp)!=expected:continue
                try:line=float(sp["total"])
                except (ValueError,TypeError):continue
                if not math.isfinite(line) or line<.5 or line>300 or line%1!=.5:continue
                bet=name
                if kind=="player":
                    player=sp["player_name"]
                    if not isinstance(player,str) or not norm(player) or norm(sp["player_id"])!=norm(player):continue
                    prefix=player+" - "
                    if not name.startswith(prefix):continue
                    bet=name[len(prefix):]
                    team_side=str((m.get("extra") or {}).get("team"))
                    if team_side not in ("1","2"):continue
                z=re.fullmatch(r"(poniżej|powyżej)\s+(\d+(?:[.,]\d+)?)",bet,re.I)
                if not z or float(z[2].replace(",","."))!=line:continue
                side="over" if norm(z[1])=="powyzej" else "under"
            elif kind=="scorer":
                if set(sp)!={"player"} or not norm(name) or norm(sp["player"])!=norm(name):continue
                player=name;line={236226:.5,236244:1.5,236246:2.5}[mid];side="over"
                team_side=str((m.get("extra") or {}).get("team"))
                if team_side not in ("1","2"):continue
            elif sp:continue
            elif kind=="result":
                if name in ("1","X","2") and str(m.get("code"))=={"1":"1","X":"0","2":"2"}[name]:side=name
            elif kind=="teamresult":
                c=str(m.get("code") or "").lstrip("/")
                if c=="0" and norm(name)=="remis":side="X"
                elif c=="1" and canonical(name)==canonical(home):side="1"
                elif c=="2" and canonical(name)==canonical(away):side="2"
            elif kind=="yesno":side={"tak":"Tak","nie":"Nie"}.get(norm(name))
            elif kind=="htft":
                if re.fullmatch(r"[1X2]/[1X2]",name):side=name
            elif kind=="score":
                if re.fullmatch(r"[0-9]{1,2}:[0-9]{1,2}",name):side=name
            if side is None:continue
            result.append({"market":key,"line":line,"side":side,"player":player,"teamSide":team_side,"price":price,"marketName":str(market.get("name") or ""),"selection":name})
    def semantic(q):return (q["market"],q["line"],q["side"],norm(q["player"]),q["teamSide"])
    counts=Counter(map(semantic,result))
    return [q for q in result if counts[semantic(q)]==1]

def quotes(f,day,league):
    def missing(reason):return {"matched":False,"reason":reason,"quotes":[],"provider":PROVIDER}
    if not upcoming(f):return missing("Mecz rozpoczęty, zakończony lub niedostępny przed meczem.")
    struct=structure()
    ext=match_fixture(f,catalogue(day),league,struct)
    if not ext:return missing("Brak jednoznacznego dopasowania meczu w Superbet PL.")
    data,at=request("v3/pl-PL/events",{"events":str(ext["event_id"]),"includeOnly":"fixture,markets",
                 "markets":",".join(map(str,sorted(MARKETS)))},90)
    rows=data.get("events")
    if not isinstance(rows,list):raise OddsError("Superbet: brak prawidłowej odpowiedzi z kursami.")
    match=match_fixture(f,rows,league,struct)
    if not match or match["event_id"]!=ext["event_id"]:return missing("Odświeżona oferta nie potwierdziła zgodności meczu.")
    prices=parse_prices(match)
    return {"matched":True,"reason":"" if prices else "Brak aktywnych, zgodnych rynków Superbet PL.",
            "quotes":prices,"fetchedAt":datetime.fromtimestamp(at,timezone.utc).isoformat(),
            "offerKickoff":timestamp(match["fixture"]["utc_date"]),"live":False,
            "provider":PROVIDER,"bookmaker":"Superbet PL"}

