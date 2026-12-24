import unittest
from datetime import date, datetime, timedelta
from unittest.mock import patch
import football_lnfa as lnfa
import football_discovery as fd
import superbet_public as sb

class AlgerianLeagueTests(unittest.TestCase):
    day=date(2026,12,25)
    def raw(self,id_=1,day=date(2026,12,18),home=(1,'JS Djidjel'),away=(2,'IRB Nezla'),group=4271,rnd=13,**extra):
        return {'id':id_,'date':day.strftime('%A %d %B %Y'),'homeClub':{'id':home[0],'name':home[1]},'awayClub':{'id':away[0],'name':away[1]},'homeScore':'2','awayScore':'1','group':{'id':group},'round':'Matchday '+str(rnd),'category':'Séniors','live':False,**extra}
    def test_strict_results_and_no_missing_data(self):
        good=lnfa.parse_match(self.raw(),4271,13,self.day)
        self.assertEqual(good['goals'],[2,1])
        for raw in [self.raw(day=self.day),self.raw(live=True),self.raw(homeScore='-'),self.raw(homeScore=None),self.raw(category='U21'),self.raw(group=4272),self.raw(rnd=12),self.raw(homeScore=0.0)]:
            self.assertIsNone(lnfa.parse_match(raw,4271,13,self.day))
    def test_verified_aliases_and_history(self):
        rows=[lnfa.parse_match(self.raw(id_=i+1,day=self.day-timedelta(days=i+1)),4271,13,self.day) for i in range(10)]
        fixture={'id':'sb-1','leagueId':lnfa.LEAGUE,'date':self.day.isoformat(),'home':'JS Djijel','away':'NRB Nezla'}
        report=lnfa.history(fixture,10,today=self.day,loader=lambda *a:rows)
        self.assertEqual(len(report['historyH']),10)
        self.assertEqual(len(report['historyA']),10)
        self.assertEqual(report['historyH'][0]['own'],{'Goals':2})
        self.assertEqual(report['historyA'][0]['own'],{'Goals':1})
        self.assertEqual(report['fixture']['historySource'],'LNFA')
        self.assertTrue(report['fixture']['analysisAvailable'])
        self.assertFalse(report['fixture']['auditAvailable'])
        self.assertEqual(report['players'],{'teams':[]})
        with self.assertRaises(lnfa.HistoryError):lnfa.history({**fixture,'away':'Different club'},10,today=self.day,loader=lambda *a:rows)
    def test_season_discovery_and_cache(self):
        calls=[]
        def fetch(path,params=None,html=False):
            calls.append(path)
            if path=='calendar':return '<ul id="calendar-season-selector"><li><button data-value="5">2025/2026</button><button data-value="6">2026/2027</button></li></ul>'
            if path=='calendar-competitions-data':return {'groups':[{'id':4271,'name':'Centre EST'},{'id':4272,'name':'Centre OUEST'}]}
            if path=='calendar-rounds-data':return {'selectedRoundNumber':2,'rounds':[{'roundNumber':1},{'roundNumber':2}]}
            group,rnd=params['division'],params['matchday'];return [self.raw(id_=group*10+rnd,group=group,rnd=rnd,day=self.day-timedelta(days=rnd),home=(group*10,'Team '+str(group)),away=(group*10+1,'Other '+str(group)))]
        with patch.object(lnfa,'_CACHE',{}):
            rows=lnfa.load(self.day,fetch);self.assertEqual(len(rows),4);count=len(calls);self.assertIs(lnfa.load(self.day,fetch),rows);self.assertEqual(len(calls),count)
        self.assertEqual(calls.count('calendar-data'),4)
    def test_superbet_matches_map_to_analysable_league(self):
        kick=datetime.combine(self.day,datetime.min.time(),sb.WARSAW)+timedelta(hours=15)
        row={'event_id':123,'fixture':{'sport_id':5,'category_id':221,'tournament_id':55499,'utc_date':kick.isoformat(),'unix_date_millis':kick.timestamp()*1000,'event_name':'CA Batna·CR Beni Thour','offer_state_status':{'1':1}}}
        struct=({'221':sb.norm('Algieria')},{'55499':sb.norm('Algieria - Ligue 2')})
        with patch.object(sb,'structure',return_value=struct),patch.object(sb,'request',return_value=({'events':[row]},0)):
            pairs,_=fd.offered(self.day,1,{},now=kick.timestamp()-3600);f=pairs[0][1]
            self.assertEqual(f['leagueId'],lnfa.LEAGUE);self.assertTrue(f['analysisAvailable']);self.assertFalse(f['scheduleOnly']);self.assertEqual(f['historySource'],'LNFA')
            self.assertIs(sb.match_fixture(f,[row],lnfa.LEAGUE,struct,now=kick.timestamp()-3600),row)
