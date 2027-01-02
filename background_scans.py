"""Finite, bounded, in-process scans. The phone needs no background execution.
The API returns only results belonging to a cryptographically random job token.
No perpetual workers, paid services or keep-awake requests are required.
"""
import json
import re
import threading
import time
import zlib
from collections import OrderedDict
from datetime import date, timedelta, datetime, timezone
from concurrent.futures import ThreadPoolExecutor

TOKEN = re.compile(r'[a-f0-9]{48}')
ACTIVE = {'queued','running'}
TTL = 45 * 60
MAX_RUNTIME = 12 * 60
MAX_JOBS = 8
MAX_ACTIVE = 3
MAX_BYTES = 28 * 1024 * 1024
MAX_ENTRY = 5 * 1024 * 1024
MAX_PAGE = 2 * 1024 * 1024


def request_key(path, params):
    return json.dumps([path, sorted((str(k), str(v)) for k,v in params.items())],
                      ensure_ascii=False, separators=(',', ':'))


def upcoming(f, now=None):
    now = time.time() if now is None else now
    kick = f.get('kickoff')
    return (type(kick) in (float,int) and kick>now and not f.get('finished')
            and f.get('state','pre') in ('pre',None,'')
            and not re.search(r'live|in.progress|postpon|cancel|suspend|final|complete|halftime|end',
                              str(f.get('statusName') or f.get('status') or ''),re.I))


def schedule_requests(plan):
    sport,league,day,days=plan['sport'],plan['league'],plan['date'],plan['days']
    if sport!='nba':
        yield sport+'/coupon-fixtures',{'date':day,'league':league,'days':days}
        return
    leagues=('nba','euroleague','eurocup') if league=='all' else (league,)
    start=date.fromisoformat(day)
    for i in range(days):
        for lg in leagues:
            params={'date':(start+timedelta(days=i)).isoformat()}
            if lg!='nba':params['league']=lg
            yield ('nba' if lg=='nba' else 'eurobasket')+'/fixtures',params


def fixture_requests(plan,f):
    sport=plan['sport'];league=f.get('leagueId') or 'nba';p={'date':f['date'],'id':f['id']}
    if sport=='nba':
        prefix='eurobasket' if league in ('euroleague','eurocup') else 'nba'
        if prefix=='eurobasket':p['league']=league
        return (prefix+'/coupon-quotes',p),(prefix+'/coupon-history',{**p,'n':plan['n']}),prefix=='eurobasket'
    p['league']=league
    return ('superbet/quotes' if sport=='football' else sport+'/coupon-quotes',p),(sport+'/coupon-history',{**p,'n':plan['n']}),False


class ScanManager:
    def __init__(self, *, workers=1, clock=time.time):
        self.lock=threading.RLock()
        self.jobs=OrderedDict()
        self.pool=ThreadPoolExecutor(max_workers=workers,thread_name_prefix='background-scan')
        self.clock=clock
        self.bytes=0

    def _remove(self,token):
        j=self.jobs.pop(token)
        self.bytes-=j['bytes']

    def _prune(self):
        now=self.clock()
        for token,j in list(self.jobs.items()):
            if j['state'] not in ACTIVE and now-j['finished']>TTL:self._remove(token)
        while len(self.jobs)>=MAX_JOBS:
            old=next((k for k,j in self.jobs.items() if j['state'] not in ACTIVE),None)
            if old is None:break
            self._remove(old)

    def start(self,token,plan,dispatch):
        if not isinstance(token,str) or not TOKEN.fullmatch(token):raise ValueError('Nieprawidłowy identyfikator skanu.')
        with self.lock:
            self._prune()
            if token in self.jobs:
                j=self.jobs[token]
                if j['plan']!=plan:raise ValueError('Niezgodne ustawienia skanu.')
                return self._summary(j)
            if sum(j['state'] in ACTIVE for j in self.jobs.values())>=MAX_ACTIVE or len(self.jobs)>=MAX_JOBS:
                raise RuntimeError('Serwer ma już kolejkę skanów. Spróbuj ponownie za chwilę.')
            j={'token':token,'plan':dict(plan),'state':'queued','created':self.clock(),'finished':0,
               'entries':[],'bytes':0,'processed':0,'total':0,'message':'Oczekuje na wolny skaner.',
               'stop':False,'errors':0,'phase':'schedule'}
            self.jobs[token]=j
            self.pool.submit(self._run,j,dispatch)
            return self._summary(j)

    def _summary(self,j):
        return {k:j[k] for k in ('token','state','processed','total','message','errors','phase')}

    def status(self,token,cursor=0):
        with self.lock:
            # Prune expired terminal jobs without evicting others on a read.
            j=self.jobs.get(token)
            if not j:return None
            if j['state'] not in ACTIVE and self.clock()-j['finished']>TTL:
                self._remove(token);return None
            if not 0<=cursor<=len(j['entries']):raise ValueError('Nieprawidłowy postęp skanu.')
            end=cursor;size=0;selected=[]
            for raw_length,compressed in j['entries'][cursor:cursor+8]:
                if selected and size+raw_length>MAX_PAGE:break
                selected.append(compressed);size+=raw_length;end+=1
            info={**self._summary(j),'cursor':end,'more':end<len(j['entries'])}
        info['entries']=[json.loads(zlib.decompress(x)) for x in selected]
        return info

    def cancel(self,token):
        with self.lock:
            j=self.jobs.get(token)
            if not j:return False
            if j['state'] in ACTIVE:
                j['stop']=True
                j['message']='Zatrzymywanie po bieżącym pobraniu…'
            return True

    def _check(self,j):
        with self.lock:
            if j['stop']:raise InterruptedError('Przerwano. Częściowe wyniki zostały zachowane.')
            if self.clock()-j['created']>MAX_RUNTIME:raise TimeoutError('Limit czasu skanu w tle. Zachowano dotychczasowe dane.')

    def _entry(self,j,path,params,dispatch):
        self._check(j)
        key=request_key(path,params)
        try:
            data=dispatch(path,params)
            if path.endswith('/coupon-history') and isinstance(data,dict):
                data={**data,'fiHistoryFetchedAt':datetime.fromtimestamp(self.clock(),timezone.utc).isoformat()}
            packed={'key':key,'data':data}
        except Exception as e:
            # Dispatch converts known upstream errors to safe user-facing messages.
            packed={'key':key,'error':str(e)[:350] or 'Dane niedostępne.'}
            data=None
        raw=json.dumps(packed,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
        if len(raw)>MAX_ENTRY:
            raw=json.dumps({'key':key,'error':'Odpowiedź zbyt duża do skanu w tle.'},ensure_ascii=False).encode()
            data=None
        comp=zlib.compress(raw,3)
        with self.lock:
            if self.bytes+len(comp)>MAX_BYTES:
                # Free up completed scans, never discard an active scan.
                for token,old in list(self.jobs.items()):
                    if old is not j and old['state'] not in ACTIVE:self._remove(token)
                    if self.bytes+len(comp)<=MAX_BYTES:break
            if self.bytes+len(comp)>MAX_BYTES:raise TimeoutError('Limit pamięci skanu w tle. Zachowano dotychczasowe dane.')
            j['entries'].append((len(raw),comp));j['bytes']+=len(comp);self.bytes+=len(comp)
            if data is None:j['errors']+=1
        return data

    def _run(self,j,dispatch):
        state='done';message='Skan w tle zakończony.'
        try:
            self._check(j)
            with self.lock:j['state']='running';j['message']='Pobieranie terminarza…'
            plan=j['plan'];fixtures={}
            for path,params in schedule_requests(plan):
                data=self._entry(j,path,params,dispatch)
                if not isinstance(data,dict):continue
                for f in data.get('matches') or []:
                    if not isinstance(f,dict) or not upcoming(f,self.clock()) or f.get('analysisAvailable') is False:continue
                    if f.get('id') is None or not isinstance(f.get('date'),str):continue
                    fixtures[(f.get('leagueId') or 'nba',str(f['id']),f['date'])]=f
            games=sorted(fixtures.values(),key=lambda f:f['kickoff'])
            with self.lock:j['total']=len(games);j['phase']='matches';j['message']='Pobieranie kursów i historii…'
            for f in games:
                self._check(j)
                if upcoming(f,self.clock()):
                    quote,history,euro=fixture_requests(plan,f)
                    with self.lock:j['message']='Analiza: '+str(f.get('home',''))+' – '+str(f.get('away',''))
                    offer=self._entry(j,*quote,dispatch)
                    if upcoming(f,self.clock()) and (euro or isinstance(offer,dict) and offer.get('matched') and offer.get('quotes')):
                        self._entry(j,*history,dispatch)
                with self.lock:j['processed']+=1
            if j['errors']:
                state='partial';message='Skan zakończony z brakami źródeł. Zachowano dostępne dane.'
        except InterruptedError as e:state='cancelled';message=str(e)
        except TimeoutError as e:state='partial';message=str(e)
        except Exception:
            state='partial';message='Skan przerwany przez błąd serwera. Zachowano dotychczasowe dane.'
        finally:
            with self.lock:
                j['state']=state;j['message']=message;j['finished']=self.clock();j['phase']='finished'
