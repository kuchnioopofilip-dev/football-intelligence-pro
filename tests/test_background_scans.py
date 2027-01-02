import threading
import time
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

import background_scans as bg
import server


class BackgroundScanTests(unittest.TestCase):
    def setUp(self):
        self.manager=bg.ScanManager()
        self.plan={'sport':'nba','league':'nba','date':'2027-01-02','days':1,'n':20}
        self.token='a'*48
        self.fixture={'id':'123','leagueId':'nba','date':self.plan['date'],
                      'kickoff':time.time()+7200,'state':'pre','status':'STATUS_SCHEDULED'}
    def tearDown(self):
        self.manager.pool.shutdown(wait=True)
    def test_runs_without_polling_and_returns_original_data(self):
        history_finished=threading.Event()
        requested=[]
        offer={'matched':True,'quotes':[{'odds':1.7}],'fetchedAt':'2027-01-02T00:00:00Z'}
        def dispatch(path,params):
            requested.append(bg.request_key(path,params))
            if path.endswith('/fixtures'):return {'matches':[self.fixture,{**self.fixture,'id':'started','kickoff':time.time()-1}]}
            if path.endswith('/coupon-quotes'):return offer
            history_finished.set()
            return {'fixture':self.fixture,'teams':[]}
        self.manager.start(self.token,self.plan,dispatch)
        # No client requests at all until the complete history is fetched.
        self.assertTrue(history_finished.wait(2))
        self.manager.pool.shutdown(wait=True)
        page=self.manager.status(self.token)
        self.assertEqual(page['state'],'done')
        self.assertEqual(page['processed'],1)
        self.assertEqual([e['key'] for e in page['entries']],requested)
        self.assertEqual(page['entries'][1]['data'],offer)
        self.assertIn('fiHistoryFetchedAt',page['entries'][2]['data'])
        self.assertIsNone(self.manager.status('b'*48))
        self.assertEqual(self.manager.status(self.token,page['cursor'])['entries'],[])
        self.assertEqual(self.manager.start(self.token,self.plan,dispatch)['state'],'done')
        self.assertEqual(len(requested),3)
    def test_cancel_stops_after_current_provider_call(self):
        entered=threading.Event(); release=threading.Event(); requested=[]
        def dispatch(path,params):
            requested.append(path);entered.set();release.wait(2);return {'matches':[self.fixture]}
        self.manager.start(self.token,self.plan,dispatch)
        self.assertTrue(entered.wait(2));self.manager.cancel(self.token);release.set()
        self.manager.pool.shutdown(wait=True)
        self.assertEqual(self.manager.status(self.token)['state'],'cancelled')
        self.assertEqual(requested,['nba/fixtures'])
    def test_incomplete_is_not_success_and_expires(self):
        def dispatch(path,params):raise RuntimeError('Brak źródła')
        self.manager.start(self.token,self.plan,dispatch)
        self.manager.pool.shutdown(wait=True)
        page=self.manager.status(self.token)
        self.assertEqual(page['state'],'partial');self.assertEqual(page['errors'],1)
        self.assertEqual(page['entries'][0]['error'],'Brak źródła')
        self.manager.clock=lambda:time.time()+bg.TTL+1
        self.assertIsNone(self.manager.status(self.token))
    def test_schedule_and_request_keys_for_all_sports(self):
        for sport,lg in [('football','eng.1'),('tennis','atp'),('hockey','nhl')]:
            plan={**self.plan,'sport':sport,'league':lg}
            f={**self.fixture,'leagueId':lg}
            self.assertEqual(list(bg.schedule_requests(plan)),[(sport+'/coupon-fixtures',{'date':plan['date'],'league':lg,'days':1})])
            quote,history,euro=bg.fixture_requests(plan,f)
            self.assertEqual(quote[0],'superbet/quotes' if sport=='football' else sport+'/coupon-quotes')
            self.assertEqual(history[1]['n'],20)
        p={**self.plan,'league':'all','days':3}
        self.assertEqual(len(list(bg.schedule_requests(p))),9)
        quote,history,euro=bg.fixture_requests(p,{**self.fixture,'leagueId':'eurocup'})
        self.assertTrue(euro);self.assertEqual(quote[0],'eurobasket/coupon-quotes')
    def test_shared_adapter_dispatch(self):
        today=datetime.now(server.WARSAW).date().isoformat()
        with patch.object(server.nba,'fixtures',return_value=[self.fixture]) as provider:
            self.assertEqual(server.scan_api('nba/fixtures',{'date':today})['matches'],[self.fixture])
            provider.assert_called_once_with(today)
        for path,mod,lg in [('hockey',server.hockey_coupons,'all'),('tennis',server.tennis,'all')]:
            with patch.object(mod,'fixtures',return_value={'matches':[]}) as provider:
                self.assertEqual(server.scan_api(path+'/coupon-fixtures',{'date':today,'league':lg,'days':1}),{'matches':[]})
                provider.assert_called_once()


if __name__=='__main__':unittest.main()
