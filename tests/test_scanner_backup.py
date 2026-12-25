import unittest
from datetime import date, datetime, timedelta

import football_scanner_backup as scanner
import football_lnfa as lnfa
import superbet_public as sb


class ScannerBackupTest(unittest.TestCase):
    day = date(2026, 12, 25)
    kick = datetime(2026, 12, 25, 15, tzinfo=sb.WARSAW).timestamp()

    def fixture(self, league, id_='sb-1', **kw):
        return dict(id=id_, date=self.day.isoformat(), leagueId=league, league='Ligue',
                    home='Home', away='Away', kickoff=self.kick, time='15:00',
                    finished=False, status='STATUS_SCHEDULED', **kw)

    def test_lnfa_model_and_prematch_filter(self):
        league=lnfa.LEAGUE
        rows=[{'id':i,'group':1,'date':(self.day-timedelta(days=i+1)).isoformat(),
               'clubs':[(1,'Home'),(2,'Away')],'goals':[2,1]} for i in range(10)]
        f=self.fixture(league)
        fixtures=[f,{**f,'id':'sb-2','kickoff':self.kick-3601},
                  self.fixture('sb.alg.1','sb-3')]
        res=scanner.scan_day(self.day,league,self.day,now=self.kick-3600,
                             fixture_loader=lambda _:fixtures,lnfa_loader=lambda _:rows)
        self.assertEqual(len(res['matches']),1)
        d=res['matches'][0]['data']
        self.assertEqual(d['fixture']['id'],'sb-1')
        self.assertEqual((d['baseH'],d['baseA'],d['leagueN']),(2,1,10))
        self.assertEqual(d['h'][0].split(';'),['H','2','1']+['']*8)
        self.assertEqual(d['halfLeague']['n'],0)
        self.assertEqual(d['players'],{'teams':[]})
        self.assertEqual(d['provider'],'LNFA')

    def test_open_matchday_valid_only(self):
        league='sb.alg.1';f=self.fixture(league)
        rows=[{'date':(self.day-timedelta(days=i+1)).isoformat(),
               'home':'Home','away':'Away','ft_home':'2','ft_away':'1',
               'ft_result':'H','ht_home':'1','ht_away':'1','source':'test',
               'home_corners':'5','away_corners':'4'} for i in range(10)]
        # Future records and exact duplicates may not inflate league averages.
        rows.extend([rows[0],{**rows[0],'date':self.day.isoformat(),'ft_home':'9'}])
        d=scanner.scan_day(self.day,league,self.day,now=self.kick-3600,
                           fixture_loader=lambda _:[f],open_loader=lambda *_:rows)['matches'][0]['data']
        self.assertEqual((d['baseH'],d['baseA'],d['leagueN']),(2,1,10))
        self.assertEqual(d['h'][0].split(';'),['H','2','1','','','5','4','','','',''])
        self.assertEqual(d['halfLeague']['n'],10)
        self.assertEqual(d['halfLeague']['sides']['home'],{'first':10,'total':20})
        self.assertEqual(d['provider'],'open-matchday')

    def test_missing_history_does_not_make_prediction(self):
        f=self.fixture(lnfa.LEAGUE)
        res=scanner.scan_day(self.day,lnfa.LEAGUE,self.day,now=self.kick-3600,
                             fixture_loader=lambda _:[f],lnfa_loader=lambda _:[])
        self.assertNotIn('data',res['matches'][0])
        self.assertIn('Za mało',res['warning'])
