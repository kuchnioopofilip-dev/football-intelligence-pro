import os
import json
import base64
import hmac
import time
import threading
import re
import hashlib

from datetime import datetime, timezone, date, timedelta
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import Request, urlopen
from urllib.parse import urlparse, parse_qs, urlencode
from urllib.error import HTTPError, URLError

BASE = 'https://v3.football.api-sports.io/'
KEY = os.environ.get('API_FOOTBALL_KEY', '').strip()
PASSWORD = os.environ.get('APP_PASSWORD', '')
LIMIT = max(1, int(os.environ.get('API_DAILY_LIMIT', '100')))

LOCK = threading.Lock()
CACHE = {}
COUNT = 0
DAY = ''

ESPN_ALLOWED = os.environ.get('ESPN_AUTHORIZED', '') == '1'

ESPN_LEAGUES = {
    'eng.1': ('Anglia', 'Premier League'),
    'eng.2': ('Anglia', 'Championship'),
    'esp.1': ('Hiszpania', 'La Liga'),
    'ger.1': ('Niemcy', 'Bundesliga'),
    'ita.1': ('Włochy', 'Serie A'),
    'fra.1': ('Francja', 'Ligue 1'),
    'ned.1': ('Holandia', 'Eredivisie'),
    'por.1': ('Portugalia', 'Primeira Liga'),
    'pol.1': ('Polska', 'Ekstraklasa'),
    'uefa.champions': ('Europa', 'Liga Mistrzów')
}


class DataError(Exception):
    pass


def api(endpoint, **params):
    global COUNT, DAY

    url = BASE + endpoint + '?' + urlencode(params)

    with LOCK:
        now = time.time()
        day = datetime.now(timezone.utc).date().isoformat()

        if day != DAY:
            DAY = day
            COUNT = 0

        item = CACHE.get(url)
        ttl = 86400 if endpoint == 'fixtures/statistics' else 900

        if item and now - item[0] < ttl:
            return item[1]

        if not KEY:
            raise DataError('Brak klucza API_FOOTBALL_KEY w Render.')

        if COUNT >= LIMIT:
            raise DataError('Osiągnięto dzienny limit API.')

        COUNT += 1

        try:
            req = Request(
                url,
                headers={
                    'x-apisports-key': KEY,
                    'Accept': 'application/json'
                }
            )

            with urlopen(req, timeout=15) as response:
                data = json.load(response)

        except HTTPError as e:
            raise DataError(f'API-Football: HTTP {e.code}') from None

        except (URLError, TimeoutError, ValueError):
            raise DataError('Błąd połączenia z API-Football.') from None

        if data.get('errors'):
            detail = json.dumps(data['errors'], ensure_ascii=False)
            detail = detail.replace(KEY, '[UKRYTO]')
            detail = re.sub(
                r'(?i)\b[a-f0-9]{24,}\b',
                '[UKRYTO]',
                detail
            )
            raise DataError('API-Football: ' + detail[:500])

        if not isinstance(data.get('response'), list):
            raise DataError('Nieprawidłowa odpowiedź dostawcy.')

        if len(CACHE) > 1500:
            CACHE.clear()

        CACHE[url] = (now, data['response'])

        return data['response']


def espn(league, endpoint, **params):

    if not ESPN_ALLOWED:
        raise DataError(
            'ESPN jest wyłączony. Automatyczny dostęp wymaga '
            'potwierdzenia odpowiednich uprawnień.'
        )

    if league not in ESPN_LEAGUES:
        raise DataError('Nieobsługiwana liga ESPN.')

    if endpoint not in ('scoreboard', 'summary'):
        raise ValueError()

    url = (
        'https://site.api.espn.com/apis/site/v2/sports/soccer/'
        + league + '/' + endpoint + '?' + urlencode(params)
    )

    with LOCK:
        now = time.time()
        item = CACHE.get(url)
        ttl = 86400 if endpoint == 'summary' else 900

        if item and now - item[0] < ttl:
            return item[1]

        try:
            req = Request(
                url,
                headers={'Accept': 'application/json'}
            )

            with urlopen(req, timeout=15) as response:
                data = json.load(response)

        except (HTTPError, URLError, TimeoutError, ValueError):
            raise DataError(
                'ESPN: nie udało się pobrać danych.'
            ) from None

        if not isinstance(data, dict):
            raise DataError('Nieobsługiwany format ESPN.')

        if len(CACHE) > 1500:
            CACHE.clear()

        CACHE[url] = (now, data)

        return data


def numeric(value):
    if value is None or isinstance(value, bool):
        return None

    try:
        n = float(value)
        return n if 0 <= n <= 500 else None
    except (ValueError, TypeError):
        return None


def finished(f):
    return (
        f['fixture']['status']['short'] == 'FT'
        and all(
            isinstance(f['goals'].get(k), int)
            and f['goals'][k] >= 0
            for k in ('home', 'away')
        )
    )


def fixture_info(f):
    return {
        'id': f['fixture']['id'],
        'date': f['fixture']['date'],
        'league': f['league']['name'],
        'country': f['league']['country'],
        'home': f['teams']['home']['name'],
        'away': f['teams']['away']['name']
    }


def espn_fixture(event, league):

    try:
        competition = event['competitions'][0]

        teams = {
            t['homeAway']: t
            for t in competition['competitors']
        }

        home = teams['home']
        away = teams['away']

        d = event['date']

        timestamp = int(
            datetime.fromisoformat(
                d.replace('Z', '+00:00')
            ).timestamp()
        )

        status = competition.get(
            'status', event.get('status', {})
        ).get('type', {})

        country, name = ESPN_LEAGUES[league]

        def goal(t):
            value = t.get('score')

            if isinstance(value, dict):
                value = value.get('value')

            n = numeric(value)

            if n is not None and n.is_integer():
                return int(n)

            return None

        ft = (
            status.get('completed') is True
            and status.get('name') in (
                'STATUS_FULL_TIME',
                'STATUS_FINAL'
            )
            and not re.search(
                r'penalt|extra time|aet',
                str(status.get('detail', '')),
                re.I
            )
        )

        return {
            'fixture': {
                'id': int(event['id']),
                'date': d,
                'timestamp': timestamp,
                'status': {
                    'short': 'FT' if ft else 'NS'
                }
            },
            'league': {
                'id': league,
                'name': name,
                'country': country
            },
            'teams': {
                'home': {
                    'id': int(home['team']['id']),
                    'name': home['team']['displayName']
                },
                'away': {
                    'id': int(away['team']['id']),
                    'name': away['team']['displayName']
                }
            },
            'goals': {
                'home': goal(home),
                'away': goal(away)
            }
        }

    except (KeyError, IndexError, ValueError, TypeError):
        return None


def espn_events(league, dates):

    data = espn(
        league,
        'scoreboard',
        dates=dates,
        limit=1000
    )

    if not isinstance(data.get('events'), list):
        raise DataError('ESPN: brak listy spotkań.')

    out = {}

    for event in data['events']:
        f = espn_fixture(event, league)

        if f:
            out[f['fixture']['id']] = f

    return list(out.values())


def espn_stats(data):

    mapping = {
        'woncorners': 'Corner Kicks',
        'cornerkicks': 'Corner Kicks',
        'yellowcards': 'Yellow Cards',
        'totalshots': 'Total Shots',
        'expectedgoals': 'expected_goals',
        'shotsontarget': 'Shots on Goal',
        'redcards': 'Red Cards',
        'foulscommitted': 'Fouls',
        'offsides': 'Offsides',
        'saves': 'Goalkeeper Saves',
        'possessionpct': 'Ball Possession'
    }

    out = {}

    for team in data.get('boxscore', {}).get('teams', []):

        try:
            team_id = int(team['team']['id'])
        except (KeyError, ValueError, TypeError):
            continue

        stats = {}

        for item in team.get('statistics', []):

            name = re.sub(
                r'[^a-z]',
                '',
                str(item.get('name', '')).lower()
            )

            key = mapping.get(name)

            if not key:
                continue

            value = item.get(
                'value',
                item.get('displayValue')
            )

            if isinstance(value, str):
                value = value.rstrip('%')

            n = numeric(value)

            if n is not None:
                if key in (
                    'expected_goals',
                    'Ball Possession'
                ) or n.is_integer():
                    stats[key] = n

        out[team_id] = stats

    return out


def row(f, team, stats):

    h = f['teams']['home']['id'] == team

    side = 'home' if h else 'away'
    opp = 'away' if h else 'home'

    own = stats.get(team, {})
    other = stats.get(f['teams'][opp]['id'], {})

    values = [
        'H' if h else 'A',
        f['goals'][side],
        f['goals'][opp]
    ]

    for key in (
        'expected_goals',
        'Corner Kicks',
        'Yellow Cards',
        'Total Shots'
    ):
        values.extend([
            numeric(own.get(key)),
            numeric(other.get(key))
        ])

    return ';'.join(
        '' if v is None
        else str(int(v))
        if isinstance(v, float) and v.is_integer()
        else str(v)
        for v in values
    )


def analyze_match(f, matches, nh, na, vh, va,
                  details, provider, league=None):

    cutoff = min(
        f['fixture']['timestamp'],
        int(time.time())
    )

    past = [
        m for m in matches
        if finished(m)
        and m['fixture']['timestamp'] < cutoff
    ]

    if len(past) < 10:
        raise DataError(
            'Za mało zakończonych meczów ligowych.'
        )

    def history(team, n, venue):

        selected = [
            m for m in past
            if (
                m['teams']['home']['id'] == team
                and venue in ('all', 'H')
            ) or (
                m['teams']['away']['id'] == team
                and venue in ('all', 'A')
            )
        ]

        return sorted(
            selected,
            key=lambda m: m['fixture']['timestamp'],
            reverse=True
        )[:n]

    h = f['teams']['home']['id']
    a = f['teams']['away']['id']

    H = history(h, nh, vh)
    A = history(a, na, va)

    if not H or not A:
        raise DataError(
            'Brak historii obu drużyn w wybranym zakresie.'
        )

    stat = {}
    warnings = []

    if details:

        unique = {
            m['fixture']['id']: m
            for m in H + A
        }

        for mid in unique:

            try:

                if provider == 'ESPN':

                    stat[mid] = espn_stats(
                        espn(
                            league,
                            'summary',
                            event=mid
                        )
                    )

                else:

                    response = api(
                        'fixtures/statistics',
                        fixture=mid
                    )

                    stat[mid] = {
                        s['team']['id']: {
                            x['type']: x['value']
                            for x in s['statistics']
                        }
                        for s in response
                    }

            except DataError as e:
                warnings.append(str(e))
                break

    return {
        'fixture': fixture_info(f),
        'h': [
            row(
                m, h,
                stat.get(m['fixture']['id'], {})
            )
            for m in H
        ],
        'a': [
            row(
                m, a,
                stat.get(m['fixture']['id'], {})
            )
            for m in A
        ],
        'baseH': sum(
            m['goals']['home'] for m in past
        ) / len(past),
        'baseA': sum(
            m['goals']['away'] for m in past
        ) / len(past),
        'leagueN': len(past),
        'warnings': warnings,
        'details': details,
        'provider': provider,
        'loaded': datetime.now(timezone.utc).isoformat()
    }


def analyze(fid, nh, na, vh, va, details):

    found = api('fixtures', id=fid)

    if not found:
        raise DataError('Nie znaleziono meczu.')

    f = found[0]

    matches = api(
        'fixtures',
        league=f['league']['id'],
        season=f['league']['season']
    )

    return analyze_match(
        f, matches,
        nh, na, vh, va,
        details, 'API-Football'
    )


def espn_analyze(league, fid, day, nh, na,
                 vh, va, details):

    d = date.fromisoformat(day)

    target = espn_events(
        league,
        d.strftime('%Y%m%d')
    )

    f = next(
        (
            m for m in target
            if m['fixture']['id'] == fid
        ),
        None
    )

    if f is None:
        raise DataError('ESPN: nie znaleziono spotkania.')

    cutoff = min(
        f['fixture']['timestamp'],
        int(time.time())
    )

    end = datetime.fromtimestamp(
        cutoff, timezone.utc
    ).date()

    begin = end - timedelta(days=365)

    raw = {}

    for i in range(0, 366, 90):

        lo = begin + timedelta(days=i)
        hi = min(end, lo + timedelta(days=89))

        if lo > hi:
            break

        dates = (
            lo.strftime('%Y%m%d')
            + '-'
            + hi.strftime('%Y%m%d')
        )

        for m in espn_events(league, dates):
            raw[m['fixture']['id']] = m

    return analyze_match(
        f,
        list(raw.values()),
        nh, na, vh, va,
        details,
        'ESPN',
        league
    )


OPEN_LEAGUES = {
    'eng.1':'en.1','eng.2':'en.2','esp.1':'es.1','ger.1':'de.1',
    'ita.1':'it.1','fra.1':'fr.1','ned.1':'nl.1','por.1':'pt.1'
}

def open_id(value):
    return int(hashlib.sha256(value.encode()).hexdigest()[:12],16)

def open_matches(league, day):
    if league not in OPEN_LEAGUES:
        raise DataError('OpenFootball: wybierz jedną z ośmiu obsługiwanych lig.')
    d = date.fromisoformat(day)
    y = d.year if d.month >= 7 else d.year - 1
    season = f'{y}-{(y+1)%100:02d}'
    url = 'https://raw.githubusercontent.com/openfootball/football.json/master/' + season + '/' + OPEN_LEAGUES[league] + '.json'
    with LOCK:
        now = time.time()
        item = CACHE.get(url)
        if item and now-item[0] < 3600:
            return item[1]
        try:
            with urlopen(Request(url,headers={'Accept':'application/json','User-Agent':'FootballIntelligencePRO/1.0'}),timeout=15) as response:
                raw = json.load(response)
        except (HTTPError,URLError,TimeoutError,ValueError):
            raise DataError('OpenFootball: brak danych dla tego sezonu lub ligi.') from None
        country,name = ESPN_LEAGUES[league]
        out = []
        for m in raw.get('matches',[]):
            try:
                day0 = date.fromisoformat(m['date'])
                h,a = m['team1'],m['team2']
                if not isinstance(h,str) or not isinstance(a,str):
                    continue
                ft = m.get('score',{}).get('ft')
                complete = isinstance(ft,list) and len(ft)==2 and all(type(g) is int and g>=0 for g in ft)
                ts = int(datetime.combine(day0,datetime.min.time(),tzinfo=timezone.utc).timestamp())
                out.append({'fixture':{'id':open_id(league+'|'+day0.isoformat()+'|'+h+'|'+a),'date':day0.isoformat(),'timestamp':ts,'status':{'short':'FT' if complete else 'NS'}},'league':{'id':league,'name':name,'country':country},'teams':{'home':{'id':open_id(h),'name':h},'away':{'id':open_id(a),'name':a}},'goals':{'home':ft[0] if complete else None,'away':ft[1] if complete else None}})
            except (KeyError,TypeError,ValueError,AttributeError):
                continue
        if not out:
            raise DataError('OpenFootball: plik nie zawiera obsługiwanych spotkań.')
        CACHE[url]=(now,out)
        return out

def open_analyze(league,fid,day,nh,na,vh,va):
    matches=open_matches(league,day)
    f=next((m for m in matches if m['fixture']['id']==fid and m['fixture']['date']==day),None)
    if f is None:
        raise DataError('OpenFootball: nie znaleziono meczu.')
    d=analyze_match(f,matches,nh,na,vh,va,False,'OpenFootball')
    d['warnings'].append('Źródło dostarcza wyniki i terminarze, nie strzały, kartki, rożne ani xG. Dane mogą być opóźnione.')
    return d

UI = '''
<div class="card">
<h2>Automatyczna analiza meczu</h2>

<p class="muted">
Wybierz źródło danych, datę, rozgrywki i spotkanie.
Brakujące statystyki nie są zastępowane zerami.
</p>

<div class="grid">

<div>
<label>Źródło danych</label>
<select id="provider">
<option value="open">OpenFootball — bez klucza</option>
<option value="api">API-Football</option>
<option value="espn">ESPN</option>
</select>
</div>

<div id="leagueSourceWrap">
<label>Liga</label>
<select id="espnLeague" disabled></select>
</div>

<div>
<label>Data spotkania</label>
<input id="apiDate" type="date">
</div>

<div id="leagueApiWrap" hidden>
<label>Liga</label>
<select id="apiLeague"></select>
</div>

</div>
<div style="margin-top:12px"><label>Mecz</label><select id="apiFixture" style="width:100%"></select></div>
<div class="actions" id="nearbyDates" style="display:none"><button id="previousDate">Poprzedni dzień z meczami</button><button id="nextDate">Następny dzień z meczami</button></div>
<details id="historySettings" style="margin:12px 0"><summary>Ustawienia analizy (liczba meczów i miejsce)</summary></details>

<label id="detailsWrap">
<input type="checkbox" id="apiDetails"
style="width:auto" checked>
Pobierz szczegółowe statystyki
</label>

<div class="actions">
<button id="apiLoad">Pobierz mecze</button>
<button id="apiAnalyze" class="primary">
Analizuj wybrany mecz
</button>
</div>

<p id="apiStatus" role="status" class="muted"></p>

</div>
'''


JS = r'''
let apiFixtures = [];
let apiBusy = false;

const apiDate = new Date();

$('apiDate').value =
    apiDate.getFullYear() + '-' +
    String(apiDate.getMonth()+1).padStart(2,'0') + '-' +
    String(apiDate.getDate()).padStart(2,'0');

const espnLeagues = {
    'eng.1':'Premier League',
    'eng.2':'Championship',
    'esp.1':'La Liga',
    'ger.1':'Bundesliga',
    'ita.1':'Serie A',
    'fra.1':'Ligue 1',
    'ned.1':'Eredivisie',
    'por.1':'Primeira Liga',
    'pol.1':'Ekstraklasa',
    'uefa.champions':'Liga Mistrzów'
};

async function callApi(path, params) {

    let r = await fetch(
        '/api/' + path + '?' +
        new URLSearchParams(params),
        {cache:'no-store'}
    );

    let d = await r.json();

    if (!r.ok) {
        throw Error(d.error || 'Błąd serwera');
    }

    return d;
}

function options(id, items) {

    $(id).replaceChildren();

    for (const [v,t] of items) {
        $(id).add(new Option(t,v));
    }
}

options(
    'espnLeague',
    Object.entries(espnLeagues)
);

function clearAnalysis() {
    M=null;
    $('home').value=$('away').value=$('histH').value=$('histA').value='';
    for(const id of ['summary','heat','scores','stats','marketTable','custom','mc','err','dataErr']) $(id).innerHTML='';
    $('status').textContent='Wybierz mecz i uruchom analizę.';
}
function selectedFixture() {
    clearAnalysis();
    const f=apiFixtures.find(f=>String(f.id)===$('apiFixture').value);
    if(f){$('home').value=f.home;$('away').value=f.away;}
    $('apiAnalyze').disabled=!f||apiBusy;
}
function apiSelect() {

    let league = $('apiLeague').value;

    options(
        'apiFixture',
        apiFixtures.filter(
            f => f.country+' / '+f.league === league
        ).map(
            f => [
                String(f.id),
                f.home+' – '+f.away
            ]
        )
    );

    $('apiFixture').insertBefore(new Option('Wybierz mecz…',''),$('apiFixture').firstChild);
    $('apiFixture').value='';
    selectedFixture();
}

function busy(on) {

    apiBusy = on;

    for (let id of [
        'apiLoad',
        'apiAnalyze',
        'apiDate',
        'apiLeague',
        'apiFixture',
        'apiDetails',
        'provider',
        'espnLeague','previousDate','nextDate'
    ]) {
        $(id).disabled = on;
    }

    $('espnLeague').disabled =
        on || $('provider').value === 'api';

    if (!on) {
        $('apiDetails').disabled = $('provider').value === 'open';
        $('apiAnalyze').disabled =
            !$('apiFixture').value;
    }
}

function resetProvider() {

    apiFixtures = [];
    clearAnalysis();
    $('nearbyDates').style.display='none';
    $('leagueSourceWrap').hidden=$('provider').value==='api';
    $('leagueApiWrap').hidden=$('provider').value!=='api';
    $('leagueSourceWrap').style.display=$('provider').value==='api'?'none':'';
    $('leagueApiWrap').style.display=$('provider').value!=='api'?'none':'';
    $('detailsWrap').style.display=$('provider').value==='open'?'none':'';

    options('apiLeague',[]);
    options('apiFixture',[]);

    $('espnLeague').disabled =
        $('provider').value === 'api';

    $('apiAnalyze').disabled = true;
    const isOpen = $('provider').value === 'open';
    for (const opt of $('espnLeague').options) opt.disabled = isOpen && ['pol.1','uefa.champions'].includes(opt.value);
    if ($('espnLeague').selectedOptions[0]?.disabled) $('espnLeague').value='eng.1';
    $('apiDetails').disabled = isOpen;
    $('apiDetails').checked = !isOpen;

    $('apiStatus').textContent =
        'Kliknij Pobierz mecze.';
}

function reloadFixtures(){resetProvider();loadFixtures();}
$('provider').onchange = reloadFixtures;
$('espnLeague').onchange = reloadFixtures;
$('apiDate').onchange = reloadFixtures;
$('apiLeague').onchange = apiSelect;
$('apiFixture').onchange = selectedFixture;
$('apiLoad').onclick = ()=>loadFixtures();
$('previousDate').onclick = ()=>loadFixtures('previous');
$('nextDate').onclick = ()=>loadFixtures('next');

async function loadFixtures(direction='') {

    if (apiBusy) return;

    clearAnalysis();
    busy(true);
    $('nearbyDates').style.display='none';

    $('apiStatus').textContent =
        'Pobieranie meczów…';

    apiFixtures = [];

    options('apiLeague',[]);
    options('apiFixture',[]);

    try {

        apiFixtures = await callApi(
            'fixtures',
            {
                date:$('apiDate').value,
                provider:$('provider').value,
                league:$('espnLeague').value,
                direction
            }
        );
        if(direction && apiFixtures.length) $('apiDate').value=apiFixtures[0].date.slice(0,10);

        let leagues = [
            ...new Set(
                apiFixtures.map(
                    f => f.country+' / '+f.league
                )
            )
        ].sort(
            (a,b) => a.localeCompare(b)
        );

        options(
            'apiLeague',
            leagues.map(l => [l,l])
        );

        apiSelect();

        $('apiStatus').textContent =
            'Pobrano '+apiFixtures.length+' meczów. '+
            (
                apiFixtures.length
                ? 'Wybierz spotkanie z wybranej daty.'
                : 'Brak spotkań w bazie dla tej daty. Nie podstawiamy innych terminów.'
            );
        $('nearbyDates').style.display=$('provider').value==='open'?'flex':'none';

    } catch(e) {

        $('apiStatus').textContent = e.message;

    } finally {

        busy(false);
    }
}

$('apiAnalyze').onclick = async () => {

    if (apiBusy || !$('apiFixture').value) return;

    busy(true);

    $('apiStatus').textContent =
        'Pobieranie historii i statystyk…';

    try {

        let d = await callApi(
            'analysis',
            {
                provider:$('provider').value,
                league:$('espnLeague').value,
                date:$('apiDate').value,
                id:$('apiFixture').value,
                nh:$('nh').value,
                na:$('na').value,
                vh:$('vh').value,
                va:$('va').value,
                details:$('apiDetails').checked
                    ? '1' : '0'
            }
        );

        $('home').value = d.fixture.home;
        $('away').value = d.fixture.away;

        $('histH').value = d.h.join('\n');
        $('histA').value = d.a.join('\n');

        $('baseH').value = d.baseH.toFixed(5);
        $('baseA').value = d.baseA.toFixed(5);

        source = d.provider === 'OpenFootball' ? 'open' : d.provider === 'ESPN'
            ? 'espn'
            : 'api';

        if (!recalc()) {
            throw Error($('err').textContent);
        }

        $('apiStatus').textContent =
            d.provider+': '+
            d.h.length+' / '+d.a.length+' meczów. '+
            'Średnie ligowe z '+d.leagueN+' wyników. '+
            (
                d.warnings.length
                ? 'Ostrzeżenia: '+d.warnings.join(' ')
                : 'Analiza zakończona.'
            );

    } catch(e) {

        $('apiStatus').textContent = e.message;

    } finally {

        busy(false);
    }
};

const settingsGrid=$('nh').parentElement.parentElement;
$('historySettings').append(settingsGrid);
for(const id of ['home','away']) {$(id).type='hidden';$(id).onchange=null;}
for(const id of ['nh','na','vh','va']) $(id).onchange=()=>{selectedFixture();};
$('calculate').style.display='none';
resetProvider();
loadFixtures();
'''


def html():

    s = Path(__file__).with_name(
        'index.html'
    ).read_text(encoding='utf-8')

    s = s.replace(
        '<section id="analysis" class="active">',
        '<section id="analysis" class="active">' + UI,
        1
    )

    s = s.replace(
        ":'DANE WŁASNE — wprowadzone ręcznie, bez zewnętrznej weryfikacji.'",
        ":source==='open'?'DANE OPENFOOTBALL — wyniki ligowe, brak szczegółowych statystyk.':source==='espn'?'DANE ESPN — historia ligowa. Braki pozostają puste.':source==='api'?'DANE API-FOOTBALL — historia ligowa. Braki pozostają puste.':'DANE WŁASNE — wprowadzone ręcznie, bez zewnętrznej weryfikacji.'"
    )

    s = s.replace(
        'Dane nie są pobierane z internetu.',
        'Dane można pobrać z API w zakładce Analiza meczu.'
    )

    s = s.replace(
        'Brak automatycznej integracji API i backtestingu w wersji Lite.',
        'Obsługa źródeł API. Brak backtestingu.'
    )

    s = s.replace("let M=null,source='demo';", "let M=null,source='manual';",1)
    s = s.replace('value="Drużyna A"','placeholder="Wybierz gospodarzy"',1).replace('value="Drużyna B"','placeholder="Wybierz gości"',1)
    s = s.replace(";demo();", ";$('status').textContent='Brak danych — wybierz ligę i pobierz mecze.';",1)
    s = s.replace('<button id="demo">Załaduj fikcyjne dane demo</button>','<button id="demo" hidden></button>',1)
    return s.replace(
        '</script>',
        JS + '\n</script>',
        1
    )


class Handler(BaseHTTPRequestHandler):

    def log_message(self, fmt, *args):
        pass

    def send(self, status, data,
             mime='application/json', auth=False):

        b = data.encode('utf-8')

        self.send_response(status)

        self.send_header(
            'Content-Type',
            mime + '; charset=utf-8'
        )

        self.send_header(
            'Cache-Control',
            'no-store'
        )

        self.send_header(
            'X-Content-Type-Options',
            'nosniff'
        )

        self.send_header(
            'Content-Length',
            str(len(b))
        )

        if auth:
            self.send_header(
                'WWW-Authenticate',
                'Basic realm="Football Intelligence PRO"'
            )

        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):

        p = urlparse(self.path)
        q = parse_qs(p.query)

        if p.path == '/health':
            return self.send(
                200,
                '{"ok":true}'
            )

        if not PASSWORD:
            return self.send(
                503,
                'Ustaw APP_PASSWORD w Render.',
                'text/plain'
            )

        expected = 'Basic ' + base64.b64encode(
            ('filip:' + PASSWORD).encode()
        ).decode()

        if not hmac.compare_digest(
            self.headers.get('Authorization', ''),
            expected
        ):
            return self.send(
                401,
                'Zaloguj się.',
                'text/plain',
                True
            )

        def val(k, default=''):
            return q.get(k, [default])[0]

        try:

            if p.path == '/':
                return self.send(
                    200,
                    html(),
                    'text/html'
                )

            provider = val('provider', 'api')

            if provider not in ('api', 'espn', 'open'):
                raise ValueError()

            if p.path == '/api/fixtures':

                d = date.fromisoformat(
                    val('date')
                ).isoformat()

                if provider == 'open':
                    all_matches = open_matches(val('league'),d)
                    matches = [m for m in all_matches if m['fixture']['date']==d]
                    direction=val('direction')
                    if direction in ('previous','next'):
                        dates=sorted({m['fixture']['date'] for m in all_matches if (m['fixture']['date']<d if direction=='previous' else m['fixture']['date']>d)})
                        target=(dates[-1] if direction=='previous' else dates[0]) if dates else None
                        matches=[m for m in all_matches if m['fixture']['date']==target]
                elif provider == 'espn':

                    matches = espn_events(
                        val('league'),
                        d.replace('-', '')
                    )

                else:

                    matches = api(
                        'fixtures',
                        date=d,
                        timezone='Europe/Warsaw'
                    )

                data = [
                    fixture_info(f)
                    for f in matches
                ]

            elif p.path == '/api/analysis':

                fid = int(val('id'))

                nh = int(
                    val('nh', '10').replace('all', '30')
                )

                na = int(
                    val('na', '10').replace('all', '30')
                )

                vh = val('vh', 'all')
                va = val('va', 'all')

                if (
                    fid < 1
                    or not 1 <= nh <= 30
                    or not 1 <= na <= 30
                    or vh not in ('all', 'H', 'A')
                    or va not in ('all', 'H', 'A')
                ):
                    raise ValueError()

                details = val('details') == '1'

                if provider == 'open':
                    data = open_analyze(val('league'),fid,val('date'),nh,na,vh,va)
                elif provider == 'espn':

                    data = espn_analyze(
                        val('league'),
                        fid,
                        val('date'),
                        nh, na, vh, va,
                        details
                    )

                else:

                    data = analyze(
                        fid,
                        nh, na, vh, va,
                        details
                    )

            else:

                return self.send(
                    404,
                    '{"error":"Nie znaleziono"}'
                )

            self.send(
                200,
                json.dumps(
                    data,
                    ensure_ascii=False
                )
            )

        except DataError as e:

            self.send(
                400,
                json.dumps(
                    {'error': str(e)},
                    ensure_ascii=False
                )
            )

        except (ValueError, TypeError):

            self.send(
                400,
                '{"error":"Niepoprawne parametry"}'
            )

        except Exception:

            self.send(
                502,
                '{"error":"Błąd przetwarzania danych dostawcy."}'
            )


if __name__ == '__main__':

    port = int(
        os.environ.get('PORT', '8000')
    )

    ThreadingHTTPServer(
        ('0.0.0.0', port),
        Handler
    ).serve_forever()
