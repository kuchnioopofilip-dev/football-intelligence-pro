"""Read-only, keyless backup for documented non-commercial open-matchday results.

Upcoming fixture identities and odds are still verified against Superbet.
Only completed domestic league games before the scan day are used. Missing
stats remain missing; cup analyses are explicitly labelled league form.
Data attribution: https://github.com/oladeeayo/open-matchday
"""
from football_expanded_catalog import EXPANDED_FOLDERS, EXPANDED_CUPS
import csv
import io
import re
import threading
import time
from datetime import date, datetime, timedelta
from urllib.request import Request, urlopen
from urllib.error import URLError
from superbet_odds import WARSAW, team

PROVIDER = 'open-matchday'
SOURCE_URL = 'https://github.com/oladeeayo/open-matchday'
BASE = 'https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data/'
# Only verified folders. No arbitrary URL or name matching.
FOLDERS = {
    'sb.egy.1': ('EGY_1_premier-league',),
    'sb.sco.3': ('SCO_3_league-one',),
    'sb.sco.4': ('SCO_4_league-two',),
    'sb.ksa.supercup': ('SAU_1_pro-league',),
    'sb.tur.cup': ('TUR_1_super-lig', 'TUR_2_1-lig'),
    'sb.gre.cup': ('GRE_1_super-league', 'GRE_2_super-league-2'),
}
FOLDERS.update(EXPANDED_FOLDERS)
CUPS = {'sb.ksa.supercup', 'sb.tur.cup', 'sb.gre.cup'} | EXPANDED_CUPS
# Explicit same-club spelling variants confirmed in the two sources. Do not
# remove arbitrary words or fuzzy-match (e.g. reserve squads are different).
ALIASES = {
    'alloa athletic': 'alloa', 'smouha sc': 'smouha',
    'pyramids fc': 'pyramids', 'talaea el gaish': 'el gaish',
    'tala ea el gaish': 'el gaish', 'tala ea el geish': 'el gaish',
    'caykur rizespor': 'rizespor', 'fatih karagumruk': 'karagumruk',
    'olympiakos pireus': 'olympiacos', 'olympiakos': 'olympiacos',
    'aek ateny': 'aek athens', 'olympiacos piraeus': 'olympiacos',
    'al ahly cairo': 'al ahly', 'al masry port said': 'al masry',
    'queen of sth': 'queen of the south', 'airdrie utd': 'airdrieonians',
    'hamilton academical': 'hamilton', 'elgin city': 'elgin',
    'forfar athletic': 'forfar', 'stirling albion': 'stirling',
}
# Exact, observed spelling pairs between Superbet and current public CSV teams.
ALIASES.update({team(k):team(v) for k,v in {
 'al ittifaq maqaba':'al ittifaq','malkiya club':'malkia',
 'ayutthaya united':'ayutthaya utd','bg pathum united':'pathum united','bangkok united':'bangkok utd','buriram united':'buriram','chiangrai united':'chiangrai utd','rasisalai united':'rasisalai utd','ratchaburi mitr phol':'ratchaburi',
 'borneo samarinda':'borneo','garuda yaksa':'garudayaksa','isen mulang fc':'isenmulang kalteng','persebaya surabaya':'persebaya','persita tangerang':'persita',
 'abo qair semads':'abu qir semad','al ittihad al sakandary':'al ittihad','al mokawloon':'arab contractors',
 'dinamo city tirana':'dinamo city','egnatia rrogozhine':'egnatia','teuta durres':'teuta',
 'al nasr dubai':'al nasr','shabab al ahli':'shabab al ahli dubai',
 'billericay town':'billericay','braintree town':'braintree','chelmsford city':'chelmsford','chesham united':'chesham','Dagenham & Redbridge':'Dag & Red','Torquay United':'Torquay','Truro City':'Truro','dorking wanderers':'dorking','dover athletic':'dover','ebbsfleet united':'ebbsfleet','farnham town':'farnham','folkestone invicta':'folkestone','hemel hempstead town':'hemel hempstead','maidenhead united':'maidenhead','maidstone united':'maidstone','slough town':'slough','tonbridge angels':'tonbridge',
 'airbus uk broughton':'airbus','barry town united':'barry','briton ferry llansawel':'briton ferry','caernarfon town':'caernarfon','connah s quay nomads':'connahs q','flint town united':'flint','haverfordwest county':'haverfordwest','holywell town':'holywell','the new saints':'tns','trefelin bgc':'trefelin',
 'the spartans':'spartans','bala town':'bala','brickfield rangers':'brickfield','buckley town':'buckley','cpd bangor city 1876':'bangor 1876','denbigh town':'denbigh','gresford athletic':'gresford','holyhead hotspur':'holyhead','ruthin town':'ruthin',
 'avs':'afs','academica coimbra':'academica','felgueiras 1932':'felgueiras','scu torreense':'torreense','sporting lizbona b':'sporting cp b','uniao de leiria':'leiria',
 'banbury united':'banbury','bromsgrove sporting':'bromsgrove','hitchin town':'hitchin','kettering town':'kettering','rc warwick':'racing club warwick','redditch united':'redditch','rushall olympic':'rushall','stratford town':'stratford',
 'basingstoke town':'basingstoke','bath city':'bath','bracknell town':'bracknell','chippenham town':'chippenham','evesham united':'evesham','frome town':'frome','gloucester city':'gloucester','hanworth villa':'hanworth','Havant & Waterlooville':'Havant & W','poole town':'poole','taunton town':'taunton','wimborne town':'wimborne',
 'bedford town':'bedford','harborough town':'harborough','hednesford town':'hednesford','kings lynn town':'king s lynn','scarborough athletic':'scarborough','spennymoor town':'spennymoor','Telford United':'AFC Telford','worksop town':'worksop',
 'al arabi':'al arabi','al arabi irbid':'al arabi','al baqaa':'al buqaa',
 'Eastern SC':'Eastern AA','Lee Man FC':'Lee Man Warriors','Kuwait SC':'Al Kuwait',
 'bnei sakhnin':'sakhnin','hapoel beer sheva':'h beer sheva','hapoel ironi kiryat shmona':'kiryat shmona','hapoel ramat gan':'hap ramat gan','maccabi netanya':'netanya',
 'chapelton maroons':'chapelton','molynes united':'molynes','montego bay united':'montego bay',
 'aberystwyth town':'aberystwyth','caerphilly athletic':'caerphilly','llanelli town':'llanelli','pontardawe town':'pontardawe','pontypridd town':'pontypridd','treowen stars':'treowen',
 'difaa hassani jadidi':'difaa el jadidi','ittihad riadi tanger':'ir tanger','mat tetouan':'moghreb tetouan','maghreb de fes':'maghreb fez','rs berkane':'berkane','us amal tiznit':'amal tiznit','widad sportive tamara':'widad temara','wydad casablanca':'wydad ac',
 'al jolan':'al golan','al garaf':'al gharraf','gas alshimal':'ghaz al shamal','karbalaa':'karbala',
 'corum fk':'corum',
 # Verified current Superbet / open-matchday spelling pairs, Dec 2026.
 'CR Temouchent':'Temouchent','CS Constantine':'Constantine','JS Saoura':'Saoura',
 'Dubai United FC':'United FC','Al Hussein Irbid':'Al Hussein','Pamba Jiji Mwanza':'Pamba',
 'Alfreton Town':'Alfreton','Leek Town':'Leek',
}.items()})
_LOCK = threading.RLock()
_CACHE = {}
_TTL = 6 * 3600
_RETRY = 600
class HistoryError(Exception):
    pass

def identity(name):
    key = team(name)
    return ALIASES.get(key, key)

def fixture_meta(f):
    code = f['leagueId']
    return {**f, 'homeId': 'open:' + code + ':' + identity(f['home']),
            'awayId': 'open:' + code + ':' + identity(f['away']),
            'historySource': PROVIDER,
            'historyScope': 'ostatnie mecze ligowe (przed pucharem)' if code in CUPS else 'ostatnie mecze ligowe',
            'scheduleOnly': False, 'auditAvailable': False}

def season(day):
    y = day.year if day.month >= 7 else day.year - 1
    return f'{y%100:02d}{(y+1)%100:02d}'

def load(folder, day):
    if folder not in {x for group in FOLDERS.values() for x in group}:
        raise HistoryError('Nieobsługiwany zbiór historii.')
    key = (folder, season(day))
    with _LOCK:
        now = time.time()
        old = _CACHE.get(key)
        if old and now - old[0] < (_RETRY if old[1] is None else _TTL):
            if old[1] is None:
                raise HistoryError('open-matchday: chwilowo brak danych.')
            return old[1]
        try:
            url = BASE + folder + '/results_' + key[1] + '.csv'
            with urlopen(Request(url, headers={'Accept': 'text/csv,text/plain,*/*', 'User-Agent': 'Football-Intelligence-PRO/1.0'}), timeout=12) as res:
                raw = res.read(2*1024*1024+1)
            if len(raw) > 2*1024*1024:
                raise ValueError('oversize')
            reader = csv.DictReader(io.StringIO(raw.decode('utf-8-sig')))
            if not {'date','home','away','ft_home','ft_away','ft_result','source'}.issubset(reader.fieldnames or []):
                raise ValueError('schema')
            rows = tuple(reader)
            if not rows:
                raise ValueError('empty')
            _CACHE[key] = (now, rows)
            # Bound memory (season rollover and all supported folders).
            while len(_CACHE) > 18:
                _CACHE.pop(next(iter(_CACHE)))
            return rows
        except (URLError, OSError, ValueError, UnicodeError, csv.Error):
            _CACHE[key] = (now, None)
            while len(_CACHE) > 18:
                _CACHE.pop(next(iter(_CACHE)))
            raise HistoryError('open-matchday: nie udało się pobrać historii tej ligi.') from None

def number(raw, max_value=500):
    # CSV numbers must be actual nonnegative integer observations.
    if not isinstance(raw, str) or not re.fullmatch(r'\d{1,3}', raw.strip()):
        return None
    n = int(raw)
    return n if n <= max_value else None

def match_row(r, cutoff):
    try:
        played = date.fromisoformat(r['date'])
        home, away = r['home'].strip(), r['away'].strip()
    except (ValueError, KeyError, TypeError, AttributeError):
        return None
    if played >= cutoff or played < cutoff-timedelta(days=365) or not home or not away or identity(home)==identity(away):
        return None
    h,a = number(r.get('ft_home'),50),number(r.get('ft_away'),50)
    if h is None or a is None or r.get('ft_result') != ('H' if h>a else 'A' if a>h else 'D'):
        return None
    sides = [{'Goals':h},{'Goals':a}]
    hh,ha = number(r.get('ht_home'),50),number(r.get('ht_away'),50)
    if hh is not None and ha is not None and hh<=h and ha<=a:
        for i,(ft,ht) in enumerate(((h,hh),(a,ha))):
            sides[i].update({'Goals 1H':ht,'Goals 2H':ft-ht})
    for key,label in (('corners','Corner Kicks'),('shots','Total Shots')):
        values=[number(r.get(side+'_'+key)) for side in ('home','away')]
        if all(v is not None for v in values):
            for i,v in enumerate(values):
                sides[i][label]=v
    halves=[number(r.get(side+'_corners_1h')) for side in ('home','away')]
    if all(v is not None and v<=sides[i].get('Corner Kicks',-1) for i,v in enumerate(halves)):
        for i,v in enumerate(halves):
            sides[i]['Corner Kicks 1H']=v
    return {'date':played.isoformat(),'home':home,'away':away,'stats':sides,'source':r['source']}

def history_for(name, datasets, cutoff, n):
    wanted=identity(name)
    matches=[]
    for folder,rows in datasets.items():
        found={}
        for raw in rows:
            r=match_row(raw,cutoff)
            if not r: continue
            h,a=identity(r['home']),identity(r['away'])
            if wanted not in (h,a): continue
            i=0 if h==wanted else 1
            key=(r['date'],h,a)
            # Never keep contradictory duplicates or fabricate missing rows.
            if key in found and found[key]!=r:
                found[key]=None
            else:
                found.setdefault(key,r)
        if found:
            # One team must be uniquely identified in one league.
            valid=[]
            for key,r in found.items():
                if r is None: continue
                i=0 if key[1]==wanted else 1
                valid.append({'date':r['date'],'opponent':r['away'] if i==0 else r['home'],
                              'venue':'H' if i==0 else 'A','own':r['stats'][i],'opp':r['stats'][1-i],
                              'source':PROVIDER,'upstream':r['source']})
            matches.append(valid)
    if len(matches)!=1:
        return []
    rows=matches[0]
    # Do not silently skip an ambiguous date and count two events instead.
    dates={}
    for r in rows:
        dates[r['date']]=dates.get(r['date'],0)+1
    rows=[r for r in rows if dates[r['date']]==1]
    rows.sort(key=lambda r:r['date'],reverse=True)
    # A stale or historical-only archive cannot stand in for today's form.
    if not rows or date.fromisoformat(rows[0]['date']) < cutoff-timedelta(days=45):
        return []
    return rows[:n]

def history(f, n, today=None, loader=load):
    code=f.get('leagueId')
    if code not in FOLDERS or not 5<=n<=60:
        raise HistoryError('Nieobsługiwana historia.')
    day=date.fromisoformat(f['date'])
    now_day=today or datetime.now(WARSAW).date()
    cutoff=min(day,now_day)
    # For early July, prior year's data would be required. Do not mix
    # seasons invisibly. Use only the season containing the most recent past date.
    datasets={}
    for folder in FOLDERS[code]:
        try:
            datasets[folder]=loader(folder,cutoff-timedelta(days=1))
        except HistoryError:
            continue
    if not datasets:
        raise HistoryError('open-matchday: historia niedostępna.')
    h=history_for(f['home'],datasets,cutoff,n)
    a=history_for(f['away'],datasets,cutoff,n)
    if len(h)<5 or len(a)<5:
        raise HistoryError(f'open-matchday: za mało potwierdzonych meczów ligowych ({len(h)}/{len(a)}).')
    return {'fixture':fixture_meta(f),'historyH':h,'historyA':a,'players':{'teams':[]},
            'warnings':['Zapasowe źródło: wyłącznie wyniki i dostępne statystyki ligowe. Brak danych zawodników.'],
            'provider':PROVIDER,'sourceUrl':SOURCE_URL}
