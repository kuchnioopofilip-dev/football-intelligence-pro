"""Read-only public hockey results. Missing values are never treated as zero."""
import json,re,time,threading
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,date,timedelta,timezone
from html.parser import HTMLParser
from urllib.request import Request,urlopen
from urllib.parse import urlencode,urlsplit
from urllib.error import HTTPError
from zoneinfo import ZoneInfo
import superbet_public as sb
from hockey_league_catalog import ENTRIES

class HockeyError(Exception): pass
LEAGUES={
 'hockey.nhl':('NHL (USA/Kanada)','USA','USA - NHL','ESPN'),
 'hockey.ahl':('AHL (USA/Kanada)','USA','USA - AHL','HockeyTech / AHL'),
 'hockey.shl':('SHL (Szwecja)','Szwecja','Szwecja - SHL','Swedish Ice Hockey Association'),
 'hockey.ha':('HockeyAllsvenskan (Szwecja)','Szwecja','Szwecja - Allsvenskan','Swedish Ice Hockey Association'),
 'hockey.liiga':('Liiga (Finlandia)','Finlandia','Finlandia - Liiga','Liiga.fi'),
 'hockey.del':('DEL (Niemcy)','Niemcy','Niemcy - DEL','DEL / Hokejový zápis'),
 'hockey.nla':('National League (Szwajcaria)','Szwajcaria','Szwajcaria - NLA','National League'),
 'hockey.cz':('Extraliga (Czechy)','Czechy','Czechy - Extraliga','Hokej.cz'),
 'hockey.ice':('ICE Hockey League (Austria i inne)','Austria','Austria - ICE League','ICEHL / Hokejový zápis'),
 'hockey.eihl':('Elite Ice Hockey League (Wielka Brytania)','Anglia','Anglia - Elite League','EIHL / Hokejový zápis')
}
HL_PATHS={'hockey.'+code:path for code,_,_,_,path in ENTRIES if path}
LEAGUES.update({'hockey.'+code:(label,cat,tour,'HockeyLive.net' if path else None) for code,label,cat,tour,path in ENTRIES})
def league_id_valid(code):
    return code in LEAGUES or bool(re.fullmatch(r'hockey[.]sb[.][1-9]\d{0,8}[.][1-9]\d{0,8}',str(code)))
_cache=OrderedDict(); _lock=threading.RLock(); _bytes=0
def fetch(url,ttl=1800,html=False,missing=False):
    global _bytes
    key=(url,html)
    with _lock:
        item=_cache.get(key)
        if item and time.time()-item[0]<ttl:
            _cache.move_to_end(key);return item[1].decode('utf-8') if html else json.loads(item[1])
    try:
        with urlopen(Request(url,headers={'Accept':'text/html' if html else 'application/json','User-Agent':'FootballIntelligence/1.0'}),timeout=10) as r:
            raw=r.read(15*1024*1024+1)
        if len(raw)>15*1024*1024:raise ValueError()
        data=raw.decode('utf-8') if html else json.loads(raw)
    except HTTPError as e:
        if e.code==404 and missing:data={};raw=b'{}'
        else:raise HockeyError('Źródło historii niedostępne (HTTP '+str(e.code)+').') from None
    except (OSError,ValueError,TypeError):raise HockeyError('Źródło historii niedostępne lub niepoprawne.') from None
    with _lock:
        old=_cache.pop(key,None)
        if old:_bytes-=len(old[1])
        _cache[key]=(time.time(),raw);_bytes+=len(raw)
        while len(_cache)>140 or _bytes>25*1024*1024:
            _,old=_cache.popitem(last=False);_bytes-=len(old[1])
    return data

def ts(v,zone='Europe/Warsaw'):
    try:
        d=datetime.fromisoformat(str(v).replace('Z','+00:00'))
        return (d if d.tzinfo else d.replace(tzinfo=ZoneInfo(zone))).timestamp()
    except (ValueError,TypeError,OverflowError):return None

def integer(x):
    if type(x)==int and x>=0:return x
    if type(x)==float and 0<=x<10000 and x.is_integer():return int(x)
    if isinstance(x,str) and re.fullmatch(r'\d+',x):return int(x)
    return None

def pair(a,b):
    a,b=integer(a),integer(b)
    return (a,b) if a is not None and b is not None else None

ALIASES={
 'augsburger':'augsburger panther','mannheim':'adler mannheim','ehc monachium':'ehc red bull munchen',
 'krefeld':'krefeld pinguine','ingolstadt':'erc ingolstadt','schwenninger':'schwenninger wild wings',
 'lange nau tigers':'scl tigers','langenau tigers':'scl tigers','langnau tigers':'scl tigers',
 'davos':'hc davos','ambri piotta':'hc ambri piotta','fribourg gotteron':'hc fribourg gotteron',
 'lugano':'hc lugano','geneve servette':'geneve servette hc','kloten':'ehc kloten',
 'lausanne':'lausanne hc','ajoie':'hc ajoie','biel bienne':'ehc biel bienne',
 'rapperswil jona lakers':'sc rapperswil jona lakers',
 'washington':'washington capitals','kiekko espoo':'k espoo','pelicans lahti':'pelicans','jukurit mikkeli':'jukurit','saipa lappeenranta':'saipa','hpk hameenlinna':'hpk','kalpa kuopio':'kalpa','hifk helsinki':'hifk','karpat oulu':'karpat','jyp jyvaskyla':'jyp','vaasan sport':'sport','lukko rauma':'lukko','tappara tampere':'tappara','kookoo kouvola':'kookoo','tps turku':'tps','assat pori':'assat','ilves tampere':'ilves','hv71':'hv 71','skelleftea':'skelleftea aik','nybro':'nybro vikings if','karlskoga':'bik karlskoga','almtuna':'almtuna is','aik stockholm':'aik','sparta praga':'sparta praha','karlovy vary':'k vary','salzburg':'ec red bull salzburg','red bull salzburg':'ec red bull salzburg','villach':'ec idm warmepumpen vsv','vsv villach':'ec idm warmepumpen vsv','klagenfurt':'ec kac','kac klagenfurt':'ec kac','pustertal':'hc falkensteiner pustertal','innsbruck':'hc tiwag innsbruck die haie','bolzano':'hcb sudtirol alperia','bozen':'hcb sudtirol alperia','fehervar':'hydro fehervar av 19','graz':'moser medical graz99ers','graz 99ers':'moser medical graz99ers','linz':'steinbach black wings linz','black wings linz':'steinbach black wings linz','vorarlberg':'pioneers vorarlberg','vienna':'vienna capitals','wieden capitals':'vienna capitals','ceske budejovice':'c budejovice','plzen':'plzen','st louis blues':'st louis blues','utah mammoth':'utah mammoth','utah hockey club':'utah mammoth'
}
ALIASES.update({
 'ritten':'ritten collalbo','bellinzona rockets':'bellinzona','deac':'deac jegkorong','mac budapeszt':'budapest mac','vhk vsetin':'vsetin','dynamo pardubice b':'pardubice b','horacka slavia trebic':'trebic',
 'vlci zilina':'zilina','dukla michalovce':'michalovce','dukla trencin':'trencin','slovan bratyslawa':'slovan bratislava',
 'stars kobe':'kobe stars','nikko kobe':'nikko ice bucks','zeller eisbaren':'zell am see','khl sisak':'sisak khl',
 'ehc chur capricorns':'chur','la chaux de fonds':'chaux de fonds','basel ehc':'basel',
 'corona brasov':'brasov','csikszereda':'csikszereda hsc','gyergyoi':'gyergyoi hk','cshc fenestela 68':'fenestela','dab docler':'dunaujvaros','ujpest':'ujpest budapest','feha19':'fehervar av19 ii','dvtk':'dvtk miskolci',
 'kokkolan hermes':'hermes kokkola','roki':'roki rovaniemi','kiekko pojat':'joensuun kiekko pojat','imatran kettera':'kettera imarta','tuto':'tuto turku',
 'banik sokolov':'sokolov','pirati chomutov':'chomutov','heimstaden havirov':'havirov','berani zlin':'zlin','slavia praga':'slavia praha','stadion litomerice':'litomerice','dukla jihlava':'jihlava',
})
def canonical(s):
    k=sb.norm(s)
    k=ALIASES.get(k,k)
    return k
def variants(s):
    k=canonical(s)
    if not k:return set()
    tokens=k.split()
    while tokens and tokens[0] in ('hc','ehc','sc','ev','hk','ec','if','ik','hf','bk','sk'):tokens.pop(0)
    while tokens and tokens[-1] in ('hc','ehc','sc','hk','ec','if','ik','hf','bk','sk','hockey'):tokens.pop()
    return {k,' '.join(tokens)}-{''}

def record(id,kick,h,a,score,periods=None,extra=None,aliases=None,teamids=None):
    if not id or not kick or not isinstance(h,str) or not isinstance(a,str) or not h or not a or canonical(h)==canonical(a) or score is None:return None
    full=score;reg=None;p=periods or []
    if len(p)>=3 and all(x is not None for x in p[:3]):
        r=tuple(sum(x[i] for x in p[:3]) for i in (0,1))
        if r==full or (r[0]==r[1] and full in ((r[0]+1,r[1]),(r[0],r[1]+1))):reg=r
        else:p=[]
    if reg is None:
        if extra is False:reg=full
        elif extra is True and abs(full[0]-full[1])==1:
            reg=(min(full),min(full))
    st=[{'full':full[i],**({'reg':reg[i]} if reg is not None else {}),**({'p'+str(j+1):p[j][i] for j in range(3)} if len(p)>=3 else {})} for i in (0,1)]
    return {'id':str(id),'kickoff':kick,'names':[h,a],'aliases':aliases or [[h],[a]],'teamids':teamids or [canonical(h),canonical(a)],'stats':st}

def season_year(day):return day.year if day.month>=7 else day.year-1

def parse_zapis(data,zone):
    out=[]
    for x in data.get('matches',[]):
        res=x.get('results') or {};s=res.get('score') or {};h=x.get('home') or {};a=x.get('guest') or {}
        if x.get('status')!='AFTER_MATCH' or res.get('contumacy') is not False:continue
        def scores(name):
            p=s.get(name) or {};return pair(p.get('score_home'),p.get('score_guest'))
        r=record(x.get('id'),ts(x.get('start_date'),zone),h.get('name'),a.get('name'),scores('final'),[scores(y+'_period') for y in ('first','second','third')],(res['extra_time'] or res['shooting']) if type(res.get('extra_time'))==bool and type(res.get('shooting'))==bool else None)
        if r:out.append(r)
    return out

def parse_liiga(data):
    out=[]
    for x in data if isinstance(data,list) else []:
        if x.get('ended') is not True or x.get('started') is not True or x.get('serie')!='RUNKOSARJA':continue
        h=x.get('homeTeam') or {};a=x.get('awayTeam') or {}
        p=[pair(y.get('homeTeamGoals'),y.get('awayTeamGoals')) for y in x.get('periods',[]) if y.get('category')=='NORMAL']
        r=record(x.get('id'),ts(x.get('start')),h.get('teamName'),a.get('teamName'),pair(h.get('goals'),a.get('goals')),p,x.get('finishedType')!='ENDED_DURING_REGULAR_GAME_TIME')
        if r:out.append(r)
    return out

def parse_nla(data):
    out=[]
    for x in data if isinstance(data,list) else []:
        if x.get('baseStatus')!='finished' or x.get('isExhibition') is not False:continue
        if type(x.get('isOvertime'))!=bool or type(x.get('isShootout'))!=bool:continue
        r=record(x.get('gameId'),ts(x.get('date')),x.get('homeTeamName'),x.get('awayTeamName'),pair(x.get('homeTeamResult'),x.get('awayTeamResult')),extra=x['isOvertime'] or x['isShootout'])
        if r:out.append(r)
    return out

def parse_ahl(data):
    out=[]
    for x in data.get('SiteKit',{}).get('Schedule',[]):
        if x.get('final')!='1' or x.get('overtime') not in ('0','1') or x.get('shootout') not in ('0','1'):continue
        r=record(x.get('game_id'),ts(x.get('GameDateISO8601')),x.get('home_team_name'),x.get('visiting_team_name'),pair(x.get('home_goal_count'),x.get('visiting_goal_count')),extra=x['overtime']=='1' or x['shootout']=='1')
        if r:out.append(r)
    return out
def ahl(year):
    params={'feed':'modulekit','key':'ccb91f29d6744675','client_code':'ahl','league_id':'4','site_id':'3','lang':'en','fmt':'json'}
    base='https://lscluster.hockeytech.com/feed/index.php?'
    seasons=fetch(base+urlencode({**params,'view':'seasons'}),86400)
    matches=[s for s in seasons.get('SiteKit',{}).get('Seasons',[]) if str(year)+'-'+str(year+1)[-2:]+' Regular Season' in str(s)]
    if len(matches)!=1:raise HockeyError('AHL: brak potwierdzonego sezonu.')
    sid=matches[0].get('season_id') or matches[0].get('id')
    if not str(sid).isdigit():raise HockeyError('AHL: brak ID sezonu.')
    return parse_ahl(fetch(base+urlencode({**params,'view':'schedule','season_id':sid})))

class SweRows(HTMLParser):
    def __init__(self):super().__init__(convert_charrefs=True);self.stack=[];self.rows=[]
    def handle_starttag(self,t,attrs):
        if t=='tr':self.stack.append({'cells':[],'id':None,'cell':False})
        elif self.stack and t=='td':self.stack[-1]['cells'].append('');self.stack[-1]['cell']=True
        elif self.stack and t=='a':
            m=re.search(r'/Game/Events/(\d+)',dict(attrs).get('href',''))
            if m:self.stack[-1]['id']=m[1]
    def handle_endtag(self,t):
        if t=='td' and self.stack:self.stack[-1]['cell']=False
        if t=='tr' and self.stack:self.rows.append(self.stack.pop())
    def handle_data(self,d):
        if self.stack and self.stack[-1]['cell'] and self.stack[-1]['cells']:self.stack[-1]['cells'][-1]+=d
def parse_swe(html):
    parser=SweRows();parser.feed(html);out=[];day=None
    for row in parser.rows:
        c=[' '.join(x.split()) for x in row['cells']]
        if len(c)<6:continue
        d=re.search(r'\d{4}-\d{2}-\d{2}',c[0] or c[1])
        if d:day=d[0]
        if not day or not row['id']:continue
        tm=re.fullmatch(r'\d{2}:\d{2}',c[2]);names=c[3].split(' - ');sc=re.fullmatch(r'(\d+)\s*-\s*(\d+)(?:\s*\([^)]*\))?',c[4])
        if not tm or len(names)!=2 or not sc:continue
        p=[pair(a,b) for a,b in re.findall(r'(\d+)\s*-\s*(\d+)',c[5])]
        if len(p)<3:continue
        r=record(row['id'],ts(day+'T'+tm[0],'Europe/Stockholm'),*names,pair(*sc.groups()),p)
        if r and 'reg' in r['stats'][0]:out.append(r)
    return out
def parse_cz(data):
    out=[]
    for x in data.get('101',{}).get('matches',[]):
        if x.get('match_status')!='po zápase':continue
        h=x.get('home') or {};a=x.get('visitor') or {}
        try:d=datetime.strptime(x['date']+' '+x['time'],'%d-%m-%Y %H:%M').replace(tzinfo=ZoneInfo('Europe/Prague')).timestamp()
        except (ValueError,KeyError,TypeError):continue
        p=[pair(*s.split(':')) if isinstance(s,str) and re.fullmatch(r'\d+:\d+',s) else None for s in x.get('score_periods',[])]
        r=record(x.get('hokejcz_id'),d,h.get('name'),a.get('name'),pair(x.get('score_home'),x.get('score_visitor')),p,aliases=[[h.get('name'),h.get('short_name')],[a.get('name'),a.get('short_name')]])
        if r:out.append(r)
    return out

ESPN='https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/'
def espn(path,**params):return fetch(ESPN+path+('?' + urlencode(params) if params else ''),900)
def espn_teams(x):
    comp=(x.get('competitions') or [{}])[0]
    by={t.get('homeAway'):t for t in comp.get('competitors',[])}
    return comp,by.get('home',{}),by.get('away',{})
def espn_record(x):
    c,h,a=espn_teams(x);status=c.get('status',{}).get('type',{})
    if status.get('completed') is not True or status.get('name')!='STATUS_FINAL':return None
    def score(y):
        s=y.get('score');return s.get('displayValue',s.get('value')) if isinstance(s,dict) else s
    def val(v):return v.get('displayValue',v.get('value'))
    p=[pair(val(i),val(j)) for i,j in zip(h.get('linescores',[])[:3],a.get('linescores',[])[:3])]
    detail=status.get('detail','');extra=True if detail in ('Final/OT','Final/SO') else False if detail=='Final' else None
    return record(x.get('id') or c.get('id'),ts(c.get('date') or x.get('date')),h.get('team',{}).get('displayName'),a.get('team',{}).get('displayName'),pair(score(h),score(a)),p,extra,teamids=[str(h.get('id')),str(a.get('id'))])
def source_ids(f,rows):
    ids=[]
    for name in (f['home'],f['away']):
        found={r['teamids'][i] for r in rows for i in (0,1) if any(variants(name)&variants(a) for a in r['aliases'][i])}
        if len(found)!=1:raise HockeyError('Nie udało się jednoznacznie dopasować drużyny: '+name+'.')
        ids.append(next(iter(found)))
    if ids[0]==ids[1]:raise HockeyError('Niejednoznaczne drużyny.')
    return ids
def enough(f,rows,n):
    try:ids=source_ids(f,rows)
    except HockeyError:return False
    return all(sum(i in r['teamids'] for r in rows)>=n for i in ids)
HL_BASE='https://www.hockeylive.net'
class HLParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True);self.stack=[];self.rows=[];self.links=[];self.anchor=None
    def handle_starttag(self,t,attrs):
        if t=='tr':self.stack.append({'cells':[],'links':[],'cell':False})
        elif t=='td' and self.stack:self.stack[-1]['cells'].append('');self.stack[-1]['cell']=True
        elif t=='a':
            self.anchor=[dict(attrs).get('href',''),'']
            if self.stack:self.stack[-1]['links'].append(self.anchor[0])
    def handle_endtag(self,t):
        if t=='td' and self.stack:self.stack[-1]['cell']=False
        elif t=='tr' and self.stack:self.rows.append(self.stack.pop())
        elif t=='a' and self.anchor:
            self.links.append(self.anchor);self.anchor=None
    def handle_data(self,d):
        if self.stack and self.stack[-1]['cell'] and self.stack[-1]['cells']:self.stack[-1]['cells'][-1]+=d
        if self.anchor:self.anchor[1]+=d
def hl_parse(html):
    p=HLParser();p.feed(html);return p
def hl_team_urls(html,path,year):
    out={}
    for href,name in hl_parse(html).links:
        u=urlsplit(href)
        if u.scheme!='https' or u.netloc!='www.hockeylive.net' or not name.strip():continue
        if not (re.fullmatch(r'/team/[a-z0-9-]+/[A-Za-z0-9_]+/?',u.path) or re.fullmatch('/'+re.escape(path)+r'/'+str(year)+'-'+str(year+1)+r'/team/[a-z0-9-]+/',u.path)):continue
        out.setdefault(u.path,set()).add(' '.join(name.split()))
    return out
def hl_records(html,path):
    out=[]
    for row in hl_parse(html).rows:
        c=[' '.join(x.split()) for x in row['cells']]
        if len(c)!=7:continue
        sc=re.fullmatch(r'(\d+):(\d+)(ot|ps)?',c[5],re.I)
        if not sc or not re.fullmatch(r'\d{2}:\d{2}',c[1]):continue
        links=[]
        for href in row['links']:
            u=urlsplit(href)
            if u.scheme!='https' or u.netloc!='www.hockeylive.net':continue
            m=re.fullmatch('/'+re.escape(path)+r'/(20\d{2})-(20\d{2})/[a-z0-9-]+-VS-[a-z0-9-]+/([A-Za-z0-9_]+)/?',u.path,re.I)
            if m and int(m[2])==int(m[1])+1:links.append(m)
        if len(links)!=1:continue
        try:d=datetime.strptime(c[0]+' '+c[1],('%d.%m.%Y' if len(c[0])==10 else '%d.%m.%y')+' %H:%M').replace(tzinfo=sb.WARSAW)
        except ValueError:continue
        if not int(links[0][1])<=d.year<=int(links[0][2]):continue
        # The public table uses European local times; missing/invalid periods are not inferred.
        parts=c[6].split(',');periods=[pair(*x.split(':')) if re.fullmatch(r'\d+:\d+',x) else None for x in parts[:3]]
        if len(periods)!=3 or any(x is None for x in periods):continue
        r=record(links[0][3],d.timestamp(),c[2],c[3],pair(sc[1],sc[2]),periods,bool(sc[3]))
        if r and all(k in r['stats'][0] for k in ('reg','p1','p2','p3')):out.append(r)
    return out
def hockeylive(f,n):
    path=HL_PATHS[f['leagueId']];year=season_year(date.fromisoformat(f['date']))
    # League team list is authoritative for the competition; preserve exact identities, never fuzzy-pick.
    urls=hl_team_urls(fetch(HL_BASE+'/'+path+'/teams/',ttl=3600,html=True),path,year)
    chosen=[]
    for name in (f['home'],f['away']):
        found=[u for u,names in urls.items() if any(variants(name)&variants(a) for a in names)]
        if len(found)!=1:raise HockeyError('HockeyLive: brak jednoznacznego klubu '+name+'.')
        chosen.append((found[0],name))
    if chosen[0]==chosen[1]:raise HockeyError('HockeyLive: niejednoznaczne drużyny.')
    def read(item):
        u,name=item
        html=fetch(HL_BASE+u,ttl=900,html=True)
        rows=hl_records(html,path)
        if not rows and '/team/' in u and not u.startswith('/team/'):
            # Some season-scoped pages only link to the global team history.
            links=hl_team_urls(html,path,year)
            found=[p for p,labels in links.items() if p.startswith('/team/') and any(variants(name)&variants(a) for a in labels)]
            if len(found)==1:rows=hl_records(fetch(HL_BASE+found[0],ttl=900,html=True),path)
        return rows
    with ThreadPoolExecutor(max_workers=2) as pool:
        a,b=list(pool.map(read,chosen))
    rows={}
    for r in a+b:
        prior=rows.get(r['id'])
        if prior and (prior['names']!=r['names'] or prior['kickoff']!=r['kickoff'] or prior['stats']!=r['stats']):
            raise HockeyError('HockeyLive: niezgodne wyniki źródłowe.')
        rows[r['id']]=r
    if not rows:raise HockeyError('HockeyLive: brak potwierdzonych wyników ligowych.')
    return list(rows.values())
def load_league(f,n):
    code=f['leagueId'];day=date.fromisoformat(f['date']); year=season_year(day);now=time.time()
    if code in HL_PATHS:return hockeylive(f,n)
    if code in LEAGUES and not LEAGUES[code][3] or code not in LEAGUES:raise HockeyError('Brak potwierdzonego darmowego źródła historii dla tej ligi.')
    if code=='hockey.cz':
        end=min(day,datetime.now(sb.WARSAW).date())
        rows=[]
        for offset in range(0,min(165,max(40,n*4)),10):
            days=[end-timedelta(days=i) for i in range(offset,offset+10)]
            def one(d):return parse_cz(fetch('https://json.esports.cz/hokejcz/scoreboard/'+d.isoformat()+'.json',86400 if d<date.today()-timedelta(days=1) else 300,missing=True))
            with ThreadPoolExecutor(max_workers=4) as pool:
                for batch in pool.map(one,days):rows.extend(batch)
            if enough(f,[r for r in rows if r['kickoff']<min(f['kickoff'],now)],n):break
        return rows
    def one(y):
        if code=='hockey.ahl':return ahl(y)
        if code in ('hockey.shl','hockey.ha'):
            ids={'hockey.shl':{2026:20961,2025:18263},'hockey.ha':{2026:20962,2025:19979}}
            sid=ids[code].get(y)
            return parse_swe(fetch('https://stats.swehockey.se/ScheduleAndResults/Schedule/'+str(sid),html=True)) if sid else []
        if code=='hockey.liiga':return parse_liiga(fetch('https://liiga.fi/api/v2/games?tournament=runkosarja&season='+str(y+1)))
        if code=='hockey.nla':return parse_nla(fetch('https://www.nationalleague.ch/api/games?season='+str(y+1)))
        domain,league,zone={'hockey.del':('de',1,'Europe/Berlin'),'hockey.ice':('icehl',1,'Europe/Vienna'),'hockey.eihl':('eihl',3,'Europe/London')}[code]
        return parse_zapis(fetch(f'https://s3.eu-west-1.amazonaws.com/{domain}.hokejovyzapis.cz/league-matches/{y}/{league}.json'),zone)
    rows=one(year)
    if not enough(f,[r for r in rows if r['kickoff']<min(f['kickoff'],now)],n):
        try:rows+=one(year-1)
        except HockeyError:pass
    return rows

def nhl_fixture(f):
    day=date.fromisoformat(f['date'])
    matched=[]
    for delta in (-1,0,1):
        for x in espn('scoreboard',dates=(day+timedelta(days=delta)).strftime('%Y%m%d')).get('events',[]):
            c,h,a=espn_teams(x);kick=ts(c.get('date') or x.get('date'))
            if kick and abs(kick-f['kickoff'])<=900 and variants(h.get('team',{}).get('displayName'))&variants(f['home']) and variants(a.get('team',{}).get('displayName'))&variants(f['away']):
                matched.append((x,str(h['id']),str(a['id'])))
    unique={x[0]['id']:x for x in matched}
    if len(unique)!=1:raise HockeyError('ESPN NHL: brak jednoznacznego meczu.')
    return next(iter(unique.values()))
def nhl_summary(id):
    data=espn('summary',event=id);r=espn_record(data.get('header',{}))
    if not r or r['id']!=str(id):return None,{}
    players={}
    for team in data.get('boxscore',{}).get('players',[]):
        tid=str(team.get('team',{}).get('id'))
        if tid not in r['teamids']:continue
        roster=players.setdefault(tid,{})
        for group in team.get('statistics',[]):
            keys=group.get('keys',[])
            for p in group.get('athletes',[]):
                athlete=p.get('athlete') or {};v=p.get('stats',[])
                if len(keys)!=len(v) or not athlete.get('id') or not athlete.get('displayName') or athlete.get('scratched') is True:continue
                vals=dict(zip(keys,v));toi=re.fullmatch(r'(\d+):([0-5]\d)',str(vals.get('timeOnIce')))
                if not toi or int(toi[1])*60+int(toi[2])<=0:continue
                stats={'MIN':int(toi[1])+int(toi[2])/60}
                for key,source in {'goals':'goals','assists':'assists','shots':'shotsTotal','blocks':'blockedShots','hits':'hits','saves':'saves','penaltyMinutes':'penaltyMinutes'}.items():
                    val=integer(vals.get(source))
                    if val is not None:stats[key]=val
                if 'goals' in stats and 'assists' in stats:stats['points']=stats['goals']+stats['assists']
                roster[str(athlete['id'])]={'id':str(athlete['id']),'name':athlete['displayName'],'stats':stats}
    return r,players
def nhl_roster(tid):
    data=espn('teams/'+tid+'/roster')
    found={}
    def walk(v):
        if isinstance(v,dict):
            if v.get('id') and (v.get('fullName') or v.get('displayName')):found[str(v['id'])]=v.get('fullName') or v['displayName']
            for k in ('athletes','items'):walk(v.get(k))
        elif isinstance(v,list):
            for x in v:walk(x)
    walk(data.get('athletes'));return found
def team_row(r,tid,stats=None):
    i=r['teamids'].index(tid);return {'id':r['id'],'kickoff':r['kickoff'],'date':datetime.fromtimestamp(r['kickoff'],sb.WARSAW).date().isoformat(),'opponent':r['names'][1-i],'venue':'H' if i==0 else 'A','own':r['stats'][i],'opp':r['stats'][1-i],**({'stats':stats} if stats is not None else {})}
def history(f,n,need_players=False):
    cutoff=min(f['kickoff'],time.time());players=[]
    if f['leagueId']=='hockey.nhl':
        _,h,a=nhl_fixture(f);ids=[h,a];year=season_year(date.fromisoformat(f['date']))+1
        rows=[]
        for tid in ids:
            for y in (year,year-1):
                if y==year-1 and len({r['id'] for r in rows if tid in r['teamids'] and r['kickoff']<cutoff})>=n:break
                data=espn('teams/'+tid+'/schedule',season=y,seasontype=2)
                rows.extend(r for x in data.get('events',[]) if (r:=espn_record(x)))
        rows=list({r['id']:r for r in rows if r['kickoff']<cutoff}.values())
        rows.sort(key=lambda r:r['kickoff'],reverse=True)
        chosen={r['id']:r for tid in ids for r in [x for x in rows if tid in x['teamids']][:n]}
        # Fetch verified period scores and player appearances, bounded parallelism.
        def one(r):
            try:return nhl_summary(r['id'])
            except HockeyError:return None,{}
        with ThreadPoolExecutor(max_workers=4) as pool:
            enriched=list(pool.map(one,chosen.values()))
        boxes={}
        for r,p in enriched:
            if r and r['id'] in chosen and r['teamids']==chosen[r['id']]['teamids'] and [x.get('full') for x in r['stats']]==[x.get('full') for x in chosen[r['id']]['stats']]:
                chosen[r['id']]=r;boxes[r['id']]=p
        rows=[chosen.get(r['id'],r) for r in rows]
        if need_players:
            for i,tid in enumerate(ids):
                try:roster=nhl_roster(tid)
                except HockeyError:roster={}
                pp={aid:{'id':aid,'name':name,'inSquad':True,'history':[]} for aid,name in roster.items()}
                for r in rows:
                    if tid not in r['teamids']:continue
                    for aid,p in boxes.get(r['id'],{}).get(tid,{}).items():
                        if aid in pp:pp[aid]['history'].append(team_row(r,tid,p['stats']))
                players.append({'id':f['homeId' if i==0 else 'awayId'],'name':f['home' if i==0 else 'away'],'rosterAvailable':bool(roster),'players':list(pp.values())})
    else:
        rows=load_league(f,n);rows=list({r['id']:r for r in rows if r['kickoff']<cutoff}.values());ids=source_ids(f,rows)
    rows.sort(key=lambda r:r['kickoff'],reverse=True)
    hh,aa=[[{**team_row(r,tid),**({'playerBoxComplete':bool(boxes.get(r['id'],{}).get(tid))} if f['leagueId']=='hockey.nhl' else {})} for r in rows if tid in r['teamids']][:n] for tid in ids]
    return {'fixture':f,'historyH':hh,'historyA':aa,'players':{'teams':players},'provider':f['historySource']}
def result(f):
    if f['leagueId']=='hockey.nhl':
        x,h,a=nhl_fixture(f);r,p=nhl_summary(x['id'])
        if not r:return {}
        players={f['homeId']:p.get(h,{}),f['awayId']:p.get(a,{})}
    else:
        rows=parse_cz(fetch('https://json.esports.cz/hokejcz/scoreboard/'+f['date']+'.json',300,missing=True)) if f['leagueId']=='hockey.cz' else load_league(f,5);matched=[r for r in rows if abs(r['kickoff']-f['kickoff'])<=1800 and all(any(variants(f[k])&variants(a) for a in r['aliases'][i]) for i,k in enumerate(('home','away')))]
        if len(matched)!=1:return {}
        r=matched[0];players={}
    return {'fixture':{**f,'finished':True},'summaryAvailable':True,'stats':{'home':r['stats'][0],'away':r['stats'][1]},'players':players}
