"""Read-only, optional OddsPapi Superbet PL integration. No sportsbook login or orders."""
import json, math, os, re, threading, time, unicodedata
from collections import OrderedDict, Counter
from datetime import datetime, timedelta, timezone
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from urllib.error import HTTPError, URLError
from zoneinfo import ZoneInfo

BOOK = "superbet.pl"
BASE = "https://api.oddspapi.io/v4/"
WARSAW = ZoneInfo("Europe/Warsaw")
# Strict aliases, no fuzzy matching or reversed home/away pairing.
LEAGUES = {
    "eng.1": ("england", ("premier league",)),
    "eng.2": ("england", ("championship", "efl championship")),
    "esp.1": ("spain", ("la liga", "primera division", "laliga", "laliga ea sports")),
    "ger.1": ("germany", ("bundesliga", "1 bundesliga")),
    "ita.1": ("italy", ("serie a",)),
    "fra.1": ("france", ("ligue 1", "ligue 1 mcdonalds")),
    "ned.1": ("netherlands", ("eredivisie",)),
    "por.1": ("portugal", ("primeira liga", "liga portugal", "liga portugal betclic")),
    "tur.1": ("turkey", ("super lig", "superlig", "trendyol super lig")),
    "ksa.1": ("saudi arabia", ("saudi pro league", "pro league", "ros h n saudi league", "roshn saudi league")),
    "pol.1": ("poland", ("ekstraklasa", "pko bp ekstraklasa")),
    "uefa.champions": ("", ("uefa champions league", "champions league")),
    "uefa.europa": ("", ("uefa europa league", "europa league")),
    "uefa.europa.conf": ("", ("uefa conference league", "uefa europa conference league", "conference league", "europa conference league")),
    "esp.copa_del_rey": ("spain", ("copa del rey",)),
    "eng.league_cup": ("england", ("efl cup", "carabao cup", "league cup")),
    "ita.coppa_italia": ("italy", ("coppa italia",)),
}
ALIASES = {
    "man utd":"manchester united", "man united":"manchester united", "man city":"manchester city",
    "brighton and hove albion":"brighton", "brighton hove albion":"brighton",
    "atletico madrid":"atletico madrid", "athletic bilbao":"athletic club",
    "athletic bilbao club":"athletic club", "internazionale":"inter milan", "inter":"inter milan",
    "ac milan":"milan", "bayern munchen":"bayern munich",
    "borussia monchengladbach":"borussia mgladbach", "borussia m gladbach":"borussia mgladbach",
    "paris saint germain":"psg", "paris sg":"psg", "paris st germain":"psg",
    "wolverhampton wanderers":"wolves", "wolverhampton":"wolves",
    "tottenham hotspur":"tottenham", "newcastle united":"newcastle",
    "real betis balompie":"real betis", "deportivo alaves":"alaves",
    "rc celta de vigo":"celta vigo", "celta de vigo":"celta vigo", "celta":"celta vigo",
    "red bull leipzig":"rb leipzig", "bayer 04 leverkusen":"bayer leverkusen",
    "sporting cp":"sporting lisbon", "sporting clube de portugal":"sporting lisbon",
}
class OddsError(Exception): pass
_lock = threading.RLock()
_cache = OrderedDict()
_last_call = 0.0
_bytes = 0
_blocked_until = 0.0
_block_message = ""

def configured():
    return bool(os.environ.get("ODDSPAPI_API_KEY", "").strip())

def norm(s):
    s = unicodedata.normalize("NFKD", str(s or "").lower().replace("ł","l").replace("ø","o").replace("ß","ss").replace("&"," and "))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^a-z0-9]+", " ", s).split())

def team(s):
    parts = norm(s).split()
    if parts and parts[0] in ("fc","cf","sc","sk","afc"): parts.pop(0)
    if parts and parts[-1] in ("fc","cf","sc","sk","afc"): parts.pop()
    val = " ".join(parts)
    return ALIASES.get(val,val)

def timestamp(value):
    try:
        dt=datetime.fromisoformat(str(value).replace("Z","+00:00"))
        return dt.timestamp() if dt.tzinfo else None
    except (ValueError,TypeError,OverflowError): return None

def request(endpoint, params, ttl):
    """Serialize calls, bound cache/read size, and never leak API keys in errors."""
    global _last_call, _bytes, _blocked_until, _block_message
    key=os.environ.get("ODDSPAPI_API_KEY", "").strip()
    if not key: raise OddsError("Brak klucza ODDSPAPI_API_KEY na serwerze.")
    ck=(endpoint,tuple(sorted(params.items())))
    with _lock:
        now=time.time()
        item=_cache.get(ck)
        if item and now-item[0]<ttl:
            _cache.move_to_end(ck)
            return json.loads(item[1]), item[0]
        if now<_blocked_until: raise OddsError(_block_message)
        pause=.65-(time.monotonic()-_last_call)
        if pause>0:time.sleep(pause)
        url=BASE+endpoint+"?"+urlencode({**params,"apiKey":key})
        _last_call=time.monotonic()
        try:
            with urlopen(Request(url,headers={"Accept":"application/json","User-Agent":"Football-Intelligence-PRO/1.0"}),timeout=12) as res:
                raw=res.read(8*1024*1024+1)
            if len(raw)>8*1024*1024: raise OddsError("Odpowiedź dostawcy przekracza limit rozmiaru.")
            data=json.loads(raw)
        except HTTPError as exc:
            code=exc.code
            if code in (401,403):msg="OddsPapi: klucz nieprawidłowy lub plan nie obejmuje danych Superbet PL."
            elif code==429:msg="OddsPapi: limit zapytań lub zbyt szybkie odpytywanie. Spróbuj później."
            else:msg=f"OddsPapi: HTTP {code}. Dane niedostępne."
            if code in (401,403,429):
                _blocked_until=time.time()+180;_block_message=msg
            raise OddsError(msg) from None
        except (URLError,TimeoutError,ValueError):
            raise OddsError("OddsPapi: nie udało się pobrać prawidłowej odpowiedzi.") from None
        now=time.time()
        old=_cache.pop(ck,None)
        if old:_bytes-=len(old[1])
        while _cache and (_bytes+len(raw)>16*1024*1024 or len(_cache)>=80):
            _,old=_cache.popitem(last=False);_bytes-=len(old[1])
        _cache[ck]=(now,raw);_bytes+=len(raw)
        return data,now

def catalogue(day):
    start=datetime.combine(day,datetime.min.time(),WARSAW)
    end=start+timedelta(days=1)
    fmt=lambda x:x.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00","Z")
    rows,_=request("fixtures",{"sportId":10,"from":fmt(start),"to":fmt(end),"statusId":0,"hasOdds":"true","bookmakers":BOOK,"language":"en"},300)
    if not isinstance(rows,list):raise OddsError("OddsPapi: nieoczekiwany format terminarza.")
    return rows

def match_fixture(f,rows,league,now=None):
    now=time.time() if now is None else now
    if league not in LEAGUES:return None
    category,leagues=LEAGUES[league]
    home,away=team(f.get("home")),team(f.get("away"))
    if not home or not away or home==away or not isinstance(f.get("kickoff"),(float,int)) or f["kickoff"]<=now:return None
    result=[]
    for r in rows:
        if not isinstance(r,dict) or r.get("sportId")!=10 or r.get("statusId")!=0 or r.get("hasOdds") is not True:continue
        start=timestamp(r.get("startTime"))
        if start is None or start<=now or abs(start-f["kickoff"])>600:continue
        cats={norm(r.get("categorySlug")),norm(r.get("categoryName"))}
        if category and category not in cats:continue
        if not ({norm(r.get("tournamentSlug")),norm(r.get("tournamentName"))}&set(leagues)):continue
        # Both full names or documented short names have to match, never IDs from another source.
        h={team(r.get("participant1Name")),team(r.get("participant1ShortName"))}-{""}
        a={team(r.get("participant2Name")),team(r.get("participant2ShortName"))}-{""}
        if home not in h or away not in a:continue
        fid=r.get("fixtureId")
        if isinstance(fid,str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,80}",fid):result.append(r)
    return result[0] if len(result)==1 else None

def market_keys(meta,outcome):
    """Translate only precisely equivalent markets, no whole/asian quarter lines."""
    if meta.get("sportId")!=10:return None
    t=meta.get("marketType");period=meta.get("period");player=meta.get("playerProp")
    if player is not True and player is not False:return None
    s=norm(outcome); raw=str(outcome or "").strip().upper()
    h=meta.get("handicap")
    half=isinstance(h,(int,float)) and not isinstance(h,bool) and math.isfinite(h) and 0<h<=100 and h%1==.5
    direction={"over":"over","under":"under"}.get(s)
    if player:
        pk={"players-shots":"player:shots","players-shotsongoal":"player:shotsOnTarget","players-goals":"player:goals","players-assists":"player:assists","players-tackles":"player:tackles"}.get(t)
        if period not in ("fulltime","result"):return None
        # Known half-line O/U only; do not infer thresholds from ambiguous Yes/No propositions.
        if pk and half and direction:return pk,float(h),direction
        if t=="players-anytimegoalscorer" and s in ("yes","no") and h in (0,.5):return "player:goals",.5,"over" if s=="yes" else "under"
        return None
    if period not in ("fulltime","p1","p2"):return None
    choice={"1":"1","X":"X","2":"2"}.get(raw)
    if t=="1x2" and choice and h==0:return {"fulltime":"1x2","p1":"ht","p2":"second"}[period],None,choice
    if t=="1x2-corners" and period=="fulltime" and choice and h==0:return "corner1x2",None,choice
    if t=="halftime-fulltime" and period=="fulltime" and re.fullmatch(r"[12X]\s*[/\-]\s*[12X]",raw):
        return "htft",None,re.sub(r"\s","",raw).replace("-","/")
    if t in ("exactscore","correctscore") and period=="fulltime" and re.fullmatch(r"\d{1,2}\s*[:\-]\s*\d{1,2}",raw):return "score",None,re.sub(r"\s","",raw).replace("-",":")
    if t=="totals" and h==0 and s in ("yes","no") and "both teams" in norm(meta.get("marketName")):
        return {"fulltime":"btts","p1":"btts1","p2":"btts2"}[period],None,"Tak" if s=="yes" else "Nie"
    if not (half and direction):return None
    if t=="totals":
        name=norm(meta.get("marketName"))
        # Explicit goal / over-under labels only: exclude other total categories.
        if "goals" not in name and not re.fullmatch(r"over under(?: full time| first half| second half| 1st half| 2nd half)?",name):return None
        if any(w in name for w in ("team","corner","card","shot","offside","goal kick","penalt","booking","save")):return None
        return {"fulltime":"goals","p1":"goals1","p2":"goals2"}[period],float(h),direction
    k={("totals-corners","fulltime"):"corners",("totals-corners","p1"):"corners1",("totals-yellow-cards","fulltime"):"cards",("totals-shots","fulltime"):"shots"}.get((t,period))
    return (k,float(h),direction) if k else None

def prices(data,metadata,now=None):
    now=time.time() if now is None else now
    if not isinstance(data,dict) or data.get("statusId")!=0:return []
    start=timestamp(data.get("startTime"))
    if start is None or start<=now:return []
    book=(data.get("bookmakerOdds") or {}).get(BOOK)
    if not isinstance(book,dict) or book.get("bookmakerIsActive") is not True or book.get("suspended") is not False:return []
    if not isinstance(metadata,list):raise OddsError("OddsPapi: nieprawidłowy katalog rynków.")
    meta={str(m.get("marketId")):m for m in metadata if isinstance(m,dict)}
    result=[]
    for mid,market in (book.get("markets") or {}).items():
        m=meta.get(str(mid))
        if not m or not isinstance(market,dict) or market.get("marketActive") is not True:continue
        for o in m.get("outcomes") or []:
            if not isinstance(o,dict):continue
            key=market_keys(m,o.get("outcomeName"))
            if not key:continue
            selection=(market.get("outcomes") or {}).get(str(o.get("outcomeId"))) or {}
            for pid,quote in (selection.get("players") or {}).items():
                if not isinstance(quote,dict) or quote.get("active") is not True:continue
                player=quote.get("playerName")
                if m["playerProp"]:
                    if pid=="0" or not isinstance(player,str) or not player.strip():continue
                elif pid!="0" or player:continue
                price=quote.get("price")
                if not isinstance(price,(float,int)) or isinstance(price,bool) or not math.isfinite(price) or not 1<price<=10000:continue
                changed=timestamp(quote.get("changedAt"))
                if changed is None or changed>now+300:continue
                result.append({"market":key[0],"line":key[1],"side":key[2],"player":player if m["playerProp"] else None,
                    "price":price,"changedAt":quote["changedAt"],"providerPlayerId":pid if m["playerProp"] else None})
    # Multiple provider selections with the same semantic identity are ambiguous; never select the largest price blindly.
    def k(q):return (q["market"],q["line"],q["side"],norm(q["player"]))
    counts=Counter(map(k,result))
    return [q for q in result if counts[k(q)]==1]

def quotes(f,day,league):
    if not configured():raise OddsError("Aby pobierać kursy Superbet PL, ustaw ODDSPAPI_API_KEY w Render.")
    if f.get("finished") or f.get("kickoff",0)<=time.time():return {"matched":False,"reason":"Mecz rozpoczęty lub zakończony.","quotes":[]}
    ext=match_fixture(f,catalogue(day),league)
    if not ext:return {"matched":False,"reason":"Brak jednoznacznego dopasowania meczu w Superbet PL.","quotes":[]}
    meta,_=request("markets",{"language":"en"},86400)
    d,at=request("odds",{"fixtureId":ext["fixtureId"],"bookmakers":BOOK,"language":"en","verbosity":3},120)
    # Verify both fixture and actual scope from the odds response as well as catalogue.
    if not isinstance(d,dict) or d.get("fixtureId")!=ext["fixtureId"] or match_fixture(f,[d],league) is None:
        return {"matched":False,"reason":"Odpowiedź dostawcy nie potwierdziła zgodności meczu.","quotes":[]}
    rows=prices(d,meta)
    return {"matched":True,"reason":"" if rows else "Brak aktywnych, jednoznacznych rynków Superbet PL.",
            "quotes":rows,"fetchedAt":datetime.fromtimestamp(at,timezone.utc).isoformat(),"provider":"OddsPapi","bookmaker":"Superbet PL"}
