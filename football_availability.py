"""Public ESPN pre-match availability. Verified match/team/player identifiers only.
No inference of injuries from absence in a lineup or of suspensions from cards.
No current information is used to revise a historical forecast.
"""
import math
import re
import time
from datetime import datetime, date
from urllib.parse import urlparse
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

SOURCE = 'ESPN'
HORIZON = 36*3600
FRESH = 20*60
LINEUP_HORIZON = 2*3600
WARSAW = ZoneInfo('Europe/Warsaw')
PRE = {'STATUS_SCHEDULED','STATUS_PRE_GAME','STATUS_DELAYED'}
STATUS = {
    'out': ('Out',1.), 'ruled out': ('Out',1.), 'unavailable': ('Out',1.),
    'suspended': ('Suspended',1.), 'suspension': ('Suspended',1.),
    'red card suspension': ('Suspended',1.), 'yellow card suspension': ('Suspended',1.),
    'doubtful': ('Doubtful',.75), 'questionable': ('Questionable',.5),
    'day to day': ('Day-To-Day',.5), 'probable': ('Probable',.25)
}

def stamp(x):
    try:
        d=datetime.fromisoformat(x.replace('Z','+00:00'))
        return d.timestamp() if d.tzinfo else None
    except (ValueError,TypeError,AttributeError,OverflowError):return None

def word(x):
    return ' '.join(re.findall(r'[a-z0-9]+',str(x or '').lower()))

def player_id(a):
    if not isinstance(a,dict):return None
    ident=str(a.get('id') or '')
    ids={ident} if re.fullmatch(r'[1-9]\d*',ident) else set()
    for link in a.get('links') or []:
        if not isinstance(link,dict) or 'playercard' not in (link.get('rel') or []):continue
        u=urlparse(str(link.get('href') or ''))
        m=re.fullmatch(r'/soccer/player/_/id/([1-9]\d*)(?:/[^/]+)?/?',u.path)
        if u.scheme=='https' and u.hostname in ('www.espn.com','espn.com') and m:ids.add(m.group(1))
    return next(iter(ids)) if len(ids)==1 else None

def decode_entries(rows,team,kickoff,now,specific=False):
    if not isinstance(rows,list) or len(rows)>100:raise ValueError('Nieprawidłowa lista absencji.')
    out=[]; seen={}
    for item in rows:
        if not isinstance(item,dict):continue
        a=item.get('athlete') or {}
        if not isinstance(a,dict):continue
        tid=str((a.get('team') or {}).get('id') or '') if isinstance(a.get('team') or {},dict) else ''
        if tid and tid!=str(team):continue
        name=a.get('displayName') or a.get('fullName') or a.get('shortName')
        if not isinstance(name,str) or not name.strip():continue
        aid=player_id(a)
        typ=item.get('type') or {}; details=item.get('details') or {}
        if not isinstance(typ,dict):typ={}
        if not isinstance(details,dict):details={}
        raw=item.get('status') or typ.get('description') or ''
        # A specific suspension description is useful even if the status says "Out".
        suspension=next((x for x in (typ.get('description'),details.get('type'),raw) if word(x) in ('suspended','suspension','red card suspension','yellow card suspension')),None)
        status,weight=STATUS.get(word(suspension or raw),(str(raw)[:80] or 'Nieznany',None))
        updated=stamp(item.get('date') or item.get('updatedAt'))
        try: return_day=date.fromisoformat(details.get('returnDate'))
        except (ValueError,TypeError):return_day=None
        limitation=None
        if not aid:limitation='Brak jednoznacznego ID ESPN.'
        elif weight is None:limitation='Nieznany status udziału.'
        elif return_day and return_day<datetime.fromtimestamp(kickoff,WARSAW).date():limitation='Szacowany powrót przed meczem — wymaga potwierdzenia.'
        elif not specific and (updated is None or updated>now+300 or now-updated>(7*86400 if status=='Suspended' else 45*86400 if status=='Out' else 48*3600)):
            limitation='Brak aktualnej daty potwierdzenia statusu.'
        if limitation:weight=None
        row={'id':aid,'name':name[:120],'status':status,'weight':weight,'updatedAt':updated,'matchSpecific':specific,
             'reason':str(details.get('type') or details.get('location') or '')[:100],'limitation':limitation}
        if aid and aid in seen:
            old=seen[aid]
            if old['status']!=status or old['weight']!=weight:
                old.update(weight=None,limitation='Sprzeczne wpisy ESPN.')
            continue
        if aid:seen[aid]=row
        out.append(row)
    return out

def decode_team(payload,team,kickoff,now):
    if not isinstance(payload,dict) or payload.get('status')!='success' or str((payload.get('team') or {}).get('id'))!=str(team):
        raise ValueError('Niepotwierdzona tożsamość drużyny.')
    at=stamp(payload.get('timestamp'))
    if at is None or not now-FRESH<=at<=now+300:raise ValueError('Nieaktualny raport ESPN.')
    return {'available':True,'asOf':at,'entries':decode_entries(payload.get('injuries'),team,kickoff,now)}

def complete_xi(players):
    if not isinstance(players,dict):return None
    ids=[str(a) for a,p in players.items() if isinstance(p,dict) and p.get('starter') is True]
    if len(ids)!=11 or any(not re.fullmatch(r'[1-9]\d*',a) for a in ids):return None
    return ids

def summary_pre(data,f,kickoff):
    try:
        c=data['header']['competitions'][0]
        if str(c['id'])!=str(f['fixture']['id']) or abs(stamp(c['date'])-kickoff)>60:return False
        st=c['status']['type']
        if st.get('name') not in PRE or st.get('completed') is True or st.get('state') not in (None,'pre'):return False
        sides={x['homeAway']:str(x['team']['id']) for x in c['competitors']}
        return len(c['competitors'])==2 and sides=={s:str(f['teams'][s]['id']) for s in ('home','away')}
    except (TypeError,KeyError,AttributeError,IndexError,ValueError):return False

def build_report(league,f,H,A,player_matches,target_data,target,fetch,now=None):
    now=time.time() if now is None else now
    kickoff=f['fixture']['timestamp']
    if not now<kickoff<=now+HORIZON or f['fixture']['status'].get('name') not in PRE:
        return {'source':SOURCE,'available':False,'reason':'Raport dostępności tylko przed meczem w ciągu 36 godzin.'}
    pre=summary_pre(target_data,f,kickoff)
    def read(pair):
        side,matches=pair; team=f['teams'][side]; tid=str(team['id'])
        report={'available':False,'entries':[],'reason':'Brak aktualnego potwierdzonego raportu ESPN.'}
        try:report=decode_team(fetch(league,'injuries',team=tid),tid,kickoff,now)
        except Exception:pass
        # The match-specific report takes precedence, but only on the exact
        # independently verified upcoming fixture. Missing arrays are not "healthy".
        entries=report['entries'];specific=[]
        if pre:
            for g in target_data.get('injuries') or []:
                if isinstance(g,dict) and str((g.get('team') or {}).get('id'))==tid:
                    try:specific.extend(decode_entries(g.get('injuries'),tid,kickoff,now,True))
                    except (ValueError,TypeError,AttributeError):pass
        known={x['id'] for x in specific if x['id']}
        entries=[x for x in entries if x['id'] not in known]+specific
        roster=target.get(tid,{}) if pre and kickoff-now<=LINEUP_HORIZON else {}
        xi=complete_xi(roster)
        # 11 explicitly flagged starters, not the general club roster or predictions.
        history=[]
        for m in matches:
            mid=str(m['fixture']['id'])
            box=player_matches.get(m['fixture']['id'],{}).get(tid,{})
            starters=complete_xi(box)
            history.append({'id':mid,'starters':starters})
        return {'id':tid,'name':team['name'],'side':side,'reportAvailable':report['available'],
                'asOf':report.get('asOf'),'reportReason':report.get('reason'),'entries':entries,
                'matchSpecificReport':bool(specific),'lineup':xi,'lineupAsOf':int(now) if xi else None,
                'roster':list(roster) if xi else [],'history':history}
    with ThreadPoolExecutor(max_workers=2) as pool:
        teams=list(pool.map(read,[('home',H),('away',A)]))
    available=any(t['reportAvailable'] or t['entries'] or t['lineup'] for t in teams)
    return {'source':SOURCE,'available':available,
            'asOf':int(now),'teams':teams,'reason':'' if available else 'Brak potwierdzonego raportu lub opublikowanego składu.'}
