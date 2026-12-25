"""Model inputs for Algerian fixtures from verified non-ESPN histories.

Use Superbet's actual prematch fixture IDs; only confirmed observations before
the scan day enter the model. Missing half/count/player data stay missing.
"""
from datetime import timedelta
import time

import football_lnfa as lnfa
import football_open_history as open_history
import superbet_public as sb

LEAGUES = ('sb.alg.1', lnfa.LEAGUE)


def model_row(r):
    values = [r['venue'], r['own']['Goals'], r['opp']['Goals']]
    for key in ('expected_goals', 'Corner Kicks', 'Yellow Cards', 'Total Shots'):
        values.extend((r['own'].get(key), r['opp'].get(key)))
    return ';'.join('' if x is None else str(x) for x in values)


def open_matches(datasets, cutoff):
    unique = {}
    for rows in datasets.values():
        for raw in rows:
            r = open_history.match_row(raw, cutoff)
            if r is None:
                continue
            key = (r['date'], open_history.identity(r['home']), open_history.identity(r['away']))
            if key in unique and unique[key] != r:
                unique[key] = None
            else:
                unique.setdefault(key, r)
    return [r['stats'] for r in unique.values() if r is not None]


def baseline(matches):
    if len(matches) < 10:
        raise open_history.HistoryError('Za mało zweryfikowanych meczów ligi do modelu.')
    n = len(matches)
    means = [sum(m[i]['Goals'] for m in matches)/n for i in (0, 1)]
    if not all(x > 0 for x in means):
        raise open_history.HistoryError('Brak wiarygodnej średniej bramek ligi.')
    halves = [m for m in matches if all('Goals 1H' in side and 'Goals 2H' in side for side in m)]
    split = {side: {'first': sum(m[i]['Goals 1H'] for m in halves),
                    'total': sum(m[i]['Goals'] for m in halves)}
             for i, side in enumerate(('home', 'away'))}
    return {'baseH': means[0], 'baseA': means[1], 'leagueN': n,
            'halfLeague': {'n': len(halves), 'sides': split}}


def scan_day(day, league, today, now=None, fixture_loader=sb.extra_fixtures,
             lnfa_loader=lnfa.load, open_loader=open_history.load):
    if league not in LEAGUES:
        raise ValueError('Nieobsługiwana liga.')
    fixtures = [f for f in fixture_loader(day) if f['leagueId'] == league
                and f['date'] == day.isoformat() and sb.upcoming(f, now)]
    if not fixtures:
        return {'matches': []}
    cutoff = min(day, today)
    warnings = []
    matches = []
    try:
        if league == lnfa.LEAGUE:
            rows = lnfa_loader(cutoff)
            stats = [[{'Goals': v} for v in m['goals']] for m in rows]
            def report(f):
                return lnfa.history(f, 10, today=today, loader=lambda _: rows)
            warnings.append('LNFA: potwierdzone wyniki pełnych meczów; brak statystyk połów, rożnych i zawodników.')
        else:
            datasets = {folder: open_loader(folder, cutoff-timedelta(days=1))
                        for folder in open_history.FOLDERS[league]}
            stats = open_matches(datasets, cutoff)
            def report(f):
                return open_history.history(f, 10, today=today, loader=lambda folder, _: datasets[folder])
            warnings.append('open-matchday: tylko potwierdzone wyniki i dostępne statystyki ligowe; brak danych zawodników.')
        base = baseline(stats)
    except open_history.HistoryError as exc:
        return {'matches': [{'fixture': f, 'leagueId': league} for f in fixtures if sb.upcoming(f, now)],
                'warning': str(exc)}

    missing = 0
    for f in fixtures:
        if not sb.upcoming(f, now):
            continue
        item = {'fixture': f, 'leagueId': league}
        try:
            d = report(f)
            d['fixture']['analysisAvailable'] = True
            d.update(base, h=[model_row(r) for r in d['historyH']],
                     a=[model_row(r) for r in d['historyA']],
                     leagueId=league, generatedAt=int(time.time()))
            item.update(fixture=d['fixture'], data=d)
        except open_history.HistoryError:
            missing += 1
        if sb.upcoming(f, now):
            matches.append(item)
    if missing:
        warnings.append(f'{missing} meczów bez jednoznacznej aktualnej historii.')
    return {'matches': matches, 'warning': ' '.join(warnings)}
