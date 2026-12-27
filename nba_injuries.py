"""Current ESPN availability, and a conservative, explicitly uncalibrated
scenario adjustment to the existing full-game margin model. No paid token.
Never apply a current report retrospectively or infer health from missing data.
"""
import math
import re
import time
import unicodedata
from datetime import datetime, date
from urllib.parse import urlparse
from zoneinfo import ZoneInfo
from concurrent.futures import ThreadPoolExecutor

SOURCE = 'ESPN'
WEIGHTS = {'Out': 1.0, 'Doubtful': .75, 'Questionable': .5,
           'Probable': .25, 'Day-To-Day': .5}
HORIZON = 36 * 3600
REPORT_MAX_AGE = 20 * 60
ET = ZoneInfo('America/New_York')


def timestamp(value):
    try:
        d = datetime.fromisoformat(value.replace('Z', '+00:00'))
        return d.timestamp() if d.tzinfo else None
    except (AttributeError, TypeError, ValueError, OverflowError):
        return None


def norm(value):
    return ' '.join(re.findall(r'[a-z0-9]+', unicodedata.normalize(
        'NFKD', str(value or '')).encode('ascii', 'ignore').decode().lower()))


def athlete_id(athlete):
    """The actual injuries endpoint often has no athlete.id. Resolve only
    a unique exact ESPN player ID from the source's own playercard link."""
    direct = str(athlete.get('id') or '')
    ids = {direct} if direct.isdigit() else set()
    for link in athlete.get('links') or []:
        if not isinstance(link, dict) or 'playercard' not in (link.get('rel') or []):
            continue
        u = urlparse(str(link.get('href') or ''))
        m = re.fullmatch(r'/nba/player/_/id/([1-9]\d*)(?:/[^/]+)?/?', u.path)
        if u.scheme == 'https' and u.hostname in ('www.espn.com', 'espn.com') and m:
            ids.add(m.group(1))
    return next(iter(ids)) if len(ids) == 1 else None


def note_status(note, opponent, fresh):
    if not fresh or not opponent:
        return None
    # Match the actual opponent and require an explicit same-match comment.
    # Do not reinterpret a stale note about a different game.
    s = norm(note)
    opponents = opponent if isinstance(opponent, (list, tuple)) else [opponent]
    aliases = [norm(x) for x in opponents if x and norm(x) not in ('la','los angeles','new york')]
    if not any(re.search(r'\b(?:against|versus|vs|at) (?:the )?'+re.escape(a)+r'\b', s)
               for a in aliases if a):
        return None
    for status in ('Doubtful', 'Questionable', 'Probable'):
        if re.search(r'\b(?:listed as|is|remains|was listed as) '+status.lower()+r'\b', s):
            return status
    if re.search(r'\b(?:ruled out|is out|will not play|will miss)\b', s):
        return 'Out'
    return None


def decode_report(payload, team, opponent, kickoff, now):
    if not isinstance(payload, dict) or payload.get('status') != 'success':
        raise ValueError('Nieprawidłowy raport ESPN')
    if str((payload.get('team') or {}).get('id')) != str(team):
        raise ValueError('Niepotwierdzona tożsamość drużyny')
    fetched = timestamp(payload.get('timestamp'))
    if fetched is None or not now-REPORT_MAX_AGE <= fetched <= now+300:
        raise ValueError('Raport ESPN nieaktualny')
    rows = payload.get('injuries')
    if not isinstance(rows, list) or len(rows) > 40:
        raise ValueError('Nieprawidłowa lista kontuzji')
    entries = []
    seen = set()
    for item in rows:
        if not isinstance(item, dict):
            raise ValueError('Nieprawidłowy wpis raportu')
        a = item.get('athlete') or {}
        if str((a.get('team') or {}).get('id')) != str(team):
            raise ValueError('Niezgodna drużyna zawodnika')
        name = a.get('displayName') or a.get('fullName')
        if not isinstance(name, str) or not name.strip():
            raise ValueError('Brak nazwiska zawodnika')
        aid = athlete_id(a)
        key = aid or norm(name)
        if key in seen:
            raise ValueError('Powielony wpis zawodnika')
        seen.add(key)
        raw = str(item.get('status') or '').strip()
        status = next((k for k in WEIGHTS if norm(k) == norm(raw)), None)
        updated = timestamp(item.get('date'))
        note = str(item.get('shortComment') or '')[:500]
        recent = updated is not None and now-36*3600 <= updated <= now+300
        detail_status = note_status(note, opponent, recent)
        if detail_status and (status == 'Day-To-Day' or status is None):
            status = detail_status
        details = item.get('details') or {}
        ret = details.get('returnDate')
        try:
            ret_day = date.fromisoformat(ret)
        except (ValueError, TypeError):
            ret_day = None
        expected_day = datetime.fromtimestamp(kickoff, ET).date()
        weight = WEIGHTS.get(status)
        reason = None
        if status is None:
            reason = 'Nieznany status — bez korekty.'
        elif status != 'Out' and not recent:
            weight = None
            reason = 'Stary wpis o niepewnym udziale — bez korekty.'
        elif ret_day is not None and ret_day < expected_day and not detail_status:
            weight = None
            reason = 'Szacowana data powrotu przed meczem — status wymaga potwierdzenia.'
        entries.append({'id': aid, 'name': name[:120], 'status': status or raw or 'Nieznany',
                        'sourceStatus': raw, 'updatedAt': updated,
                        'reason': str(details.get('type') or details.get('location') or '')[:100],
                        'note': note, 'returnDate': ret_day.isoformat() if ret_day else None,
                        'absenceWeight': weight, 'limitation': reason, 'matchSpecific': bool(detail_status)})
    return {'available': True, 'asOf': fetched, 'entries': entries}


def complete_box(players, quarters):
    """Only infer absence from a complete team minutes total, not a missing box."""
    mins = [x.get('stats', {}).get('MIN') for x in players.values()]
    if len(mins) < 5 or any(type(v) not in (int, float) or not math.isfinite(v) or not 0 < v <= 80 for v in mins):
        return False
    total = sum(mins)
    expected = (48 + 5*(len(quarters)-4))*5 if isinstance(quarters, list) and len(quarters) >= 4 else None
    return abs(total-expected) <= 8 if expected is not None else any(abs(total-(240+25*i)) <= 8 for i in range(5))


def estimate_entry(entry, team):
    row = {**entry, 'impact': None, 'played': None, 'sample': None,
           'avgMinutes': None, 'avgPoints': None, 'roleImpact': None}
    if row['absenceWeight'] is None:
        return row
    if not row['id']:
        row['limitation'] = 'Brak jednoznacznego ID ESPN.'
        return row
    hist = team.get('history') or []
    covered = {str(r['id']) for r in hist if r.get('id') and r.get('playerBoxComplete') is True}
    row['sample'] = len(covered)
    if len(covered) < 5 or len(covered) < .8*len(hist):
        row['limitation'] = 'Za mało kompletnych składów historycznych.'
        return row
    player = next((p for p in team.get('players', []) if str(p.get('id')) == row['id']), None)
    matches = {str(p['id']): p.get('stats') or {} for p in (player or {}).get('history', [])
               if str(p.get('id')) in covered}
    played = len(matches)
    row['played'] = played
    past_absence = 1-played/len(covered)
    extra = max(0.0, row['absenceWeight']-past_absence)
    row['historyAbsence'] = past_absence
    # Existing team form already reflects absences in the chosen observations.
    if extra < 1e-9:
        row['impact'] = 0.0
        row['limitation'] = 'Dotychczasowe nieobecności są już w bazie modelu.'
        return row
    pts, mins = [], []
    for stats in matches.values():
        p,m = stats.get('PTS'),stats.get('MIN')
        if (type(p) in (int,float) and math.isfinite(p) and 0<=p<=150 and
            type(m) in (int,float) and math.isfinite(m) and 0<m<=80):
            pts.append(p);mins.append(m)
    if len(pts) < 3 or len(pts) < .8*played:
        row['limitation'] = 'Za mało występów z minutami i punktami do oszacowania wpływu.'
        return row
    pp,mp = sum(pts)/len(pts),sum(mins)/len(mins)
    # A cautious role proxy, NOT a measured causal effect or calibrated rating.
    # Only a fraction of production is lost; substitutes take up minutes.
    role = min(8.0, .18*pp+.06*mp)
    row.update(avgPoints=pp, avgMinutes=mp, roleImpact=role, impact=role*extra)
    return row


def build_report(match, teams, fetch, now=None):
    now = time.time() if now is None else now
    kickoff = match.get('kickoff')
    if not isinstance(kickoff, (int,float)) or not now < kickoff <= now+HORIZON or match.get('state') != 'pre':
        return {'source': SOURCE, 'available': False, 'reason':
                'Korekta jest dostępna tylko przed meczem rozpoczynającym się w ciągu 36 godzin.'}
    def read(pair):
        i, t = pair
        side,other = ('home','away') if i == 0 else ('away','home')
        abbr = match.get(side+'Abbr')
        if not isinstance(abbr, str) or not re.fullmatch(r'[A-Z]{2,4}', abbr):
            return {'id': t['id'], 'name': t['name'], 'available':False,'reason':'Brak kodu drużyny ESPN.'}
        try:
            data = decode_report(fetch('injuries',team=abbr), t['id'],
                                 [match.get(other+'Nickname'),match.get(other+'Location'),match.get(other)], kickoff, now)
            entries = [estimate_entry(x,t) for x in data['entries']]
            impacts = [x['impact'] for x in entries if x['impact'] is not None]
            missing = len(entries)-len(impacts)
            total = sum(impacts)
            return {'id':t['id'],'name':t['name'],**data,'entries':entries,
                    'loss':min(15.0,total),'uncappedLoss':total,'unestimated':missing}
        except Exception:
            return {'id':t['id'],'name':t['name'],'available':False,
                    'reason':'ESPN: brak potwierdzonego aktualnego raportu tej drużyny.'}
    with ThreadPoolExecutor(max_workers=2) as pool:
        reports=list(pool.map(read,enumerate(teams)))
    if not all(t['available'] for t in reports):
        return {'source':SOURCE,'available':False,'teams':reports,
                'reason':'Nie udało się potwierdzić raportów obu drużyn — pozostawiono model bazowy.'}
    partial = any(t['unestimated'] for t in reports)
    # If none of the listed injuries can be assessed, don't advertise 0 as a correction.
    entries=[x for t in reports for x in t['entries']]
    if entries and all(x['impact'] is None for x in entries):
        return {'source':SOURCE,'available':False,'teams':reports,'partial':True,
                'reason':'Brak wystarczających danych do oszacowania wpływu zgłoszonych nieobecności.'}
    return {'source':SOURCE,'available':True,'teams':reports,'partial':partial,
            'asOf':min(t['asOf'] for t in reports),'marginDelta':reports[1]['loss']-reports[0]['loss']}
