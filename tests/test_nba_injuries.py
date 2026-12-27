import unittest
from datetime import datetime, timezone
import nba_injuries as ni


class InjuriesTests(unittest.TestCase):
    now = datetime(2026,12,27,22,tzinfo=timezone.utc).timestamp()
    kickoff = now+5*3600
    def iso(self,ts):
        return datetime.fromtimestamp(ts,timezone.utc).isoformat()
    def entry(self, aid='123', status='Day-To-Day', note='Player is listed as doubtful for game against the Wolves.', updated=None, **details):
        return {'id':'987654','status':status,'date':self.iso(self.now-600 if updated is None else updated),
                'shortComment':note,'details':details,'athlete':{'displayName':'Test Player','team':{'id':'1'},
                    'links':[{'rel':['playercard','desktop','athlete'],'href':'https://www.espn.com/nba/player/_/id/'+aid+'/test-player'}]}}
    def payload(self,entries,tid='1',ts=None):
        return {'status':'success','team':{'id':tid},'timestamp':self.iso(self.now if ts is None else ts),'injuries':entries}
    def team(self, played, complete=10,tid='1'):
        return {'id':tid,'name':'Test '+tid,'history':[{'id':str(i),'playerBoxComplete':i<complete} for i in range(10)],
                'players':[{'id':'123','history':[{'id':str(i),'stats':{'MIN':34,'PTS':25}} for i in range(played)]}]}
    def test_strict_identity_and_explicit_status(self):
        r=ni.decode_report(self.payload([self.entry()]),'1','Wolves',self.kickoff,self.now)
        e=r['entries'][0]
        self.assertEqual(e['id'],'123') # the injury record ID is NOT the player ID
        self.assertEqual(e['status'],'Doubtful')
        self.assertEqual(e['absenceWeight'],.75)
        different=ni.decode_report(self.payload([self.entry()]),'1','Other',self.kickoff,self.now)['entries'][0]
        self.assertEqual(different['status'],'Day-To-Day')
        stale=ni.decode_report(self.payload([self.entry(updated=self.now-40*3600)]),'1','Wolves',self.kickoff,self.now)['entries'][0]
        self.assertIsNone(stale['absenceWeight'])
        with self.assertRaises(ValueError):ni.decode_report(self.payload([],tid='2'),'1','Wolves',self.kickoff,self.now)
        with self.assertRaises(ValueError):ni.decode_report(self.payload([],ts=self.now-3600),'1','Wolves',self.kickoff,self.now)
    def test_no_double_count(self):
        e=ni.decode_report(self.payload([self.entry(status='Out',note='')]),'1','Wolves',self.kickoff,self.now)['entries'][0]
        fully=ni.estimate_entry(e,self.team(10))
        self.assertAlmostEqual(fully['impact'],.18*25+.06*34)
        half=ni.estimate_entry(e,self.team(5))
        self.assertAlmostEqual(half['impact'],fully['impact']/2)
        already_absent=ni.estimate_entry(e,self.team(0))
        self.assertEqual(already_absent['impact'],0)
        self.assertIsNone(ni.estimate_entry(e,self.team(10,complete=4))['impact'])
        self.assertIsNone(ni.estimate_entry(e,self.team(2))['impact'])
    def test_complete_minutes(self):
        p={str(i):{'stats':{'MIN':24}} for i in range(10)}
        self.assertTrue(ni.complete_box(p,[1,2,3,4]))
        self.assertFalse(ni.complete_box(dict(list(p.items())[:5]),[1,2,3,4]))
        self.assertFalse(ni.complete_box(p,[1,2,3,4,5]))
    def test_build_report_and_historical_guard(self):
        f={'state':'pre','kickoff':self.kickoff,'homeAbbr':'ABC','awayAbbr':'DEF','homeNickname':'Hawks','awayNickname':'Wolves'}
        teams=[self.team(10),self.team(0,tid='2')]
        def fetch(endpoint,team):
            self.assertEqual(endpoint,'injuries')
            return self.payload([self.entry(status='Out',note='')],'1') if team=='ABC' else self.payload([],'2')
        result=ni.build_report(f,teams,fetch,self.now)
        self.assertTrue(result['available'])
        self.assertLess(result['marginDelta'],0)
        self.assertFalse(result['partial'])
        for bad in [{**f,'state':'post'},{**f,'kickoff':self.now-1},{**f,'kickoff':self.now+40*3600}]:
            self.assertFalse(ni.build_report(bad,teams,lambda *a,**k:self.fail('historical API call'),self.now)['available'])
        self.assertFalse(ni.build_report(f,teams,lambda *a,**k: {},self.now)['available'])
