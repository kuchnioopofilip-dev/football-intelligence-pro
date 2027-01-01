"""Optional match-level service-stat enrichment for personal, non-commercial analysis.
Source: TennisMyLife (https://stats.tennismylife.org/tennis-match-database).
We do not publish their CSVs or replace ESPN's match history. Only attach figures
to individually verified completed singles; failures leave existing stats alone.
"""
import csv
import io
import re
import threading
import time
from collections import defaultdict, OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from urllib.request import Request, urlopen

SOURCE = 'TennisMyLife'
BASE = 'https://stats.tennismylife.org/data/'
MAX_BYTES = 5 * 1024 * 1024
_CACHE = OrderedDict()
_LOCK = threading.RLock()
_FILE_LOCKS = {}
_POOL = ThreadPoolExecutor(max_workers=4)
GENERIC = set('atp wta open tennis championships championship masters master cup tour tournament finals final challenger international classic presented by the men women singles'.split())


def count(value):
    """Missing, negative and malformed inputs are not zero."""
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{1,3}', value.strip()):
        return None
    n = int(value)
    return n if n <= 200 else None


def parse_csv(raw, normalize):
    # Exact winner/loser orientation and complete sets; no retired matches.
    index = defaultdict(set)
    reader = csv.DictReader(io.StringIO(raw.decode('utf-8-sig')))
    required = {'tourney_id','tourney_name','tourney_date','match_num','winner_id','loser_id',
                'winner_name','loser_name','score','best_of','w_ace','l_ace','w_df','l_df'}
    if not required.issubset(reader.fieldnames or []):
        raise ValueError('Unrecognized service statistics CSV')
    for r in reader:
        if not all(r.get(k) for k in ('tourney_id','tourney_name','match_num','winner_id','loser_id')) or r['winner_id']==r['loser_id']:
            continue
        winner, loser = normalize(r.get('winner_name')), normalize(r.get('loser_name'))
        if not winner or not loser or winner == loser:
            continue
        score = (r.get('score') or '').strip()
        if not re.fullmatch(r'\d-\d(?:\(\d+\))?(?:\s+\d-\d(?:\(\d+\))?)*',score):
            continue
        try:
            day = datetime.strptime(r['tourney_date'], '%Y%m%d').date()
            best = int(r['best_of'])
            sets = tuple(tuple(map(int,s.split('-'))) for s in re.sub(r'\(\d+\)','',score).split())
        except (ValueError,TypeError):
            continue
        if best not in (3,5) or sum(a>b for a,b in sets)!=(best+1)//2 or any(a==b for a,b in sets) or sum(a<b for a,b in sets)>=(best+1)//2:
            continue
        vals = tuple(count(r.get(k)) for k in ('w_ace','w_df','l_ace','l_df'))
        # Reject impossible serve totals, when service points are supplied.
        for j,k in ((0,'w_svpt'),(2,'l_svpt')):
            sv = count(r.get(k))
            if sv is not None and any(x is not None and x>sv for x in vals[j:j+2]):
                break
        else:
            index[(winner,loser,best,sets)].add((day, r['tourney_id'], r['tourney_name'], r['match_num'], vals))
    return index


def _get(path, normalize, today):
    with _LOCK:
        lock = _FILE_LOCKS.setdefault(path, threading.Lock())
    with lock:
        now = time.time()
        with _LOCK:
            old = _CACHE.get(path)
            if old and now < old[0]:
                _CACHE.move_to_end(path)
                return old[1]
        ttl = 900 if 'ongoing' in path else 3600 if str(today.year) in path else 43200
        try:
            with urlopen(Request(BASE+path, headers={'Accept':'text/csv'}),timeout=10) as response:
                raw = response.read(MAX_BYTES+1)
            if len(raw)>MAX_BYTES:
                raise ValueError('CSV too large')
            rows = parse_csv(raw,normalize)
        except (OSError,ValueError,TypeError,csv.Error):
            rows = {}
            ttl = 300
        with _LOCK:
            _CACHE[path]=(time.time()+ttl,rows)
            _CACHE.move_to_end(path)
            while len(_CACHE)>16:
                _CACHE.popitem(last=False)
        return rows


def paths_for(tour, days, today):
    years = sorted({q.year for d in days for q in (d-timedelta(days=1),d,d+timedelta(days=1))})
    paths=[]
    for year in years:
        if tour=='atp':
            paths.extend([f'{year}.csv',f'atp_quali/{year}_atp_quali.csv',f'{year}_challenger.csv'])
        else:
            paths.append(f'{year}_wta.csv')
    if any(d>=today-timedelta(days=30) for d in days):
        paths.extend(['ongoing_tourneys.csv','ch_ongoing_tourney.csv'] if tour=='atp' else ['wta_ongoing_tourneys.csv'])
    return paths


def key(row, normalize):
    w = 0 if row['people'][0]['winner'] else 1
    return (normalize(row['people'][w]['name']),normalize(row['people'][1-w]['name']),
            row['bestOf'],tuple((s[w],s[1-w]) for s in row['sets']))


def _candidate(row, index, normalize):
    k = key(row,normalize)
    day = date.fromisoformat(row['date'])
    choices = {v for v in index.get(k,()) if abs((v[0]-day).days)<=1}
    # Multiple or conflicting records -> refuse even if a name looks similar.
    # The same exact row in the ongoing and yearly files is one observation.
    return next(iter(choices)) if len(choices)==1 else None


def _tournament_same(a,b):
    # A specific venue or competition name, not generic words like 'Open'.
    # Sponsor-name variants are separately corroborated by match results.
    a,b=({t for t in re.findall(r'[a-z0-9]+',s.lower()) if not t.isdigit()} for s in (a,b))
    return bool((a-GENERIC)&(b-GENERIC)) or a==b


def match_stats(rows, targets, indexes, normalize):
    """Require full names, same tour, winner, all sets, format, date ±1 day,
    a unique CSV row and a corroborated tournament. Never mutate ESPN cache."""
    candidates={}
    evidence=defaultdict(set)
    assignments=defaultdict(set)
    for r in rows:
        tour=r['tour']
        c=_candidate(r,indexes.get(tour,{}),normalize)
        if c is None:
            continue
        # Independently corroborate sponsor/city variants from three distinct
        # players-pairs in the same edition. No relying on one fuzzy name.
        eid=(tour,r.get('eventId') or r['tournament'],r['date'][:4])
        evidence[(eid,c[1])].add(key(r,normalize)[:2])
        candidates[(tour,r['id'])]=(c,eid)
        assignments[(tour,key(r,normalize),c)].add(r['id'])
    out={}
    for r in targets:
        rid=(r['tour'],r['id'])
        match=candidates.get(rid)
        if not match:
            continue
        c,eid=match
        if len(assignments[(r['tour'],key(r,normalize),c)])!=1:
            continue
        if not (_tournament_same(r['tournament'],c[2]) or len(evidence[(eid,c[1])])>=3):
            continue
        w=0 if r['people'][0]['winner'] else 1
        proposed=[{},{}]
        for j,i in ((0,w),(2,1-w)):
            proposed[i]={k:v for k,v in zip(('aces','df'),c[4][j:j+2]) if v is not None}
        # A conflicting existing report is a reason not to supplement at all.
        if any(k in p['stats'] and p['stats'][k]!=v for i,p in enumerate(r['people']) for k,v in proposed[i].items()):
            continue
        people=[]
        for i,p in enumerate(r['people']):
            extra={k:v for k,v in proposed[i].items() if k not in p['stats']}
            people.append({**p,'stats':{**p['stats'],**extra},**({'serviceSource':SOURCE} if extra else {})})
        if any(p.get('serviceSource') for p in people):
            out[rid]={**r,'people':people}
    return out


def enrich(rows, targets, normalize):
    today=date.today()
    by_tour=defaultdict(list)
    for r in targets:
        if any('aces' not in p['stats'] or 'df' not in p['stats'] for p in r['people']):
            by_tour[r['tour']].append(date.fromisoformat(r['date']))
    if not by_tour:
        return {}
    indexes={}
    futures=[]
    for tour,days in by_tour.items():
        indexes[tour]=defaultdict(set)
        for path in paths_for(tour,days,today):
            futures.append((tour,_POOL.submit(_get,path,normalize,today)))
    for tour,f in futures:
        for k,values in f.result().items():
            indexes[tour][k].update(values)
    return match_stats(rows,targets,indexes,normalize)
