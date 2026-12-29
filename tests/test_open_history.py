"""Backup source: confirmed results, strict team aliases and fixture identity."""
import unittest
from datetime import date, datetime, timezone, timedelta
from unittest.mock import patch
import football_open_history as m
import superbet_public as sb

DAY=date(2026,12,23)
def row(day,h,a,score=('2','1'),**extra):
    return {'date':day.isoformat(),'home':h,'away':a,'ft_home':score[0],'ft_away':score[1],
            'ft_result':'H','source':'test',**extra}

class OpenHistory(unittest.TestCase):
    def test_completed_score_only_and_missing_stats(self):
        r=m.match_row(row(DAY-timedelta(days=1),'Al Masry','El Gouna',ht_home='',ht_away='',home_corners='',away_corners='2'),DAY)
        self.assertEqual(r['stats'],[{'Goals':2},{'Goals':1}])
        self.assertIsNone(m.match_row(row(DAY,'Al Masry','El Gouna'),DAY))
        self.assertIsNone(m.match_row(row(DAY-timedelta(days=1),'Al Masry','El Gouna',score=('','')),DAY))
        self.assertIsNone(m.match_row(row(DAY-timedelta(days=1),'Al Masry','El Gouna',ft_result='A'),DAY))
    def test_history_for_both_sides_dates_and_aliases(self):
        rows=[row(DAY-timedelta(days=i+1),'Alloa' if i%2 else 'East Fife','East Fife' if i%2 else 'Alloa',
                  ht_home='1',ht_away='1',home_corners='4',away_corners='0') for i in range(10)]
        rows.append(row(DAY,'Alloa','East Fife'))
        f={'leagueId':'sb.sco.3','id':'sb-1','home':'Alloa Athletic','away':'East Fife','date':DAY.isoformat()}
        result=m.history(f,20,today=DAY,loader=lambda *args:rows)
        self.assertEqual(len(result['historyH']),10)
        self.assertEqual(result['historyH'][0]['venue'],'A')
        self.assertEqual(result['historyH'][0]['own']['Corner Kicks'],0)
        self.assertEqual(result['historyH'][0]['own']['Goals 2H'],0)
        self.assertEqual(result['fixture']['id'],'sb-1')
        self.assertFalse(result['fixture']['auditAvailable'])
        self.assertEqual(result['players'],{'teams':[]})
    def test_exact_current_club_aliases_restore_history(self):
        for offered, upstream in (
            ('CR Temouchent','Temouchent'), ('CS Constantine','Constantine'),
            ('JS Saoura','Saoura'), ('Dubai United FC','United FC'),
            ('Al Hussein Irbid','Al Hussein'), ('Pamba Jiji Mwanza','Pamba'),
            ('Alfreton Town','Alfreton'), ('Leek Town','Leek'),
        ):
            with self.subTest(club=offered):
                rows=[row(DAY-timedelta(days=i+1),upstream,'Opponent') for i in range(10)]
                actual=m.history_for(offered,{'league':rows},DAY,10)
                self.assertEqual(len(actual),10)
                self.assertEqual(actual[0]['own']['Goals'],2)
                self.assertFalse(m.history_for(offered+' B',{'league':rows},DAY,10))
    def test_ambiguous_stale_or_missing_history_rejected(self):
        rows=[row(DAY-timedelta(days=i+1),'Al Ahli','Al Nassr') for i in range(6)]
        self.assertFalse(m.history_for('Al Ahli',{'a':rows,'b':rows},DAY,10))
        self.assertFalse(m.history_for('Al Ahli B',{'a':rows},DAY,10))
        self.assertFalse(m.history_for('Al Ahli',{'a':[row(DAY-timedelta(days=90),'Al Ahli','Al Nassr')]},DAY,10))
        # Future fixtures must not use results from the future.
        f={'leagueId':'sb.ksa.supercup','id':'sb-1','home':'Al Ahli','away':'Other','date':(DAY+timedelta(days=2)).isoformat()}
        with self.assertRaises(m.HistoryError):m.history(f,20,today=DAY,loader=lambda *args:rows)
        self.assertIn('przed pucharem',m.fixture_meta(f)['historyScope'])
    def test_superbet_match_for_backup_requires_exact_id_competition_and_prematch(self):
        kick=datetime(2026,12,23,17,tzinfo=timezone.utc).timestamp()
        fixture={'id':'sb-123','kickoff':kick,'home':'Al Ahli','away':'Al Nassr','status':'STATUS_SCHEDULED'}
        offer={'event_id':123,'fixture':{'sport_id':5,'utc_date':datetime.fromtimestamp(kick,timezone.utc).isoformat(),
           'unix_date_millis':kick*1000,'category_id':1,'tournament_id':2,'event_name':'Al Ahli · Al Nassr','offer_state_status':{'1':1,'2':0}}}
        struct=({'1':'arabia saudyjska'},{'2':'arabia saudyjska superpuchar'})
        self.assertIs(sb.match_fixture(fixture,[offer],'sb.ksa.supercup',struct,kick-1),offer)
        self.assertIsNone(sb.match_fixture({**fixture,'id':'sb-456'},[offer],'sb.ksa.supercup',struct,kick-1))
        self.assertIsNone(sb.match_fixture(fixture,[offer],'sb.ksa.supercup',struct,kick))
        self.assertIsNone(sb.match_fixture(fixture,[offer],'sb.tur.cup',struct,kick-1))
        self.assertIsNone(sb.match_fixture(fixture,[offer,offer],'sb.ksa.supercup',struct,kick-1))

if __name__=='__main__':unittest.main()
