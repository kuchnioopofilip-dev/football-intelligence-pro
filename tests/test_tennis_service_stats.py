import copy
import unittest
from datetime import date
from unittest.mock import patch
from collections import defaultdict
import tennis
import tennis_service_stats as stats


HEADER='tourney_id,tourney_name,tourney_date,match_num,winner_id,loser_id,winner_name,loser_name,score,best_of,w_ace,w_df,l_ace,l_df,w_svpt,l_svpt\n'
def csv_row(*,date='20261201',tournament='Example Open',score='6-4 7-6(5)',ace='8',loser='0',match='1'):
    return f'2026-1,{tournament},{date},{match},A,B,Dino Prizmic,Aleksandr Shevchenko,{score},3,{ace},2,{loser},,58,65\n'
def example():
    return {'tour':'atp','eventId':'1-2026','id':'123','date':'2026-12-01','start':1796119200,'bestOf':3,
            'tournament':'Example Open','people':[{'id':'2','name':'Alexander Shevchenko','winner':False,'stats':{}},
            {'id':'1','name':'Dino Prizmic','winner':True,'stats':{}}],'sets':[[4,6],[6,7]]}

class ServiceStatsTest(unittest.TestCase):
    def index(self,*rows):
        return {'atp':stats.parse_csv((HEADER+''.join(rows)).encode(),tennis.name)}
    def test_exact_reverse_and_zero_not_missing(self):
        r=example();original=copy.deepcopy(r)
        out=stats.match_stats([r],[r],self.index(csv_row()),tennis.name)[('atp','123')]
        self.assertEqual(out['people'][0]['stats'],{'aces':0})
        self.assertEqual(out['people'][1]['stats'],{'aces':8,'df':2})
        self.assertEqual(tennis.observation(out,0)['stats']['own']['aces'],0)
        self.assertEqual(tennis.observation(out,1)['serviceSource'],'TennisMyLife')
        self.assertEqual(r,original)
    def test_no_match_wrong_date_score_tournament_or_tour(self):
        r=example()
        for bad in [csv_row(date='20261120'),csv_row(score='6-3 7-6(5)'),csv_row(tournament='Different Event'),csv_row(score='6-4 7-6(5) RET')]:
            self.assertEqual(stats.match_stats([r],[r],self.index(bad),tennis.name),{})
        self.assertEqual(stats.match_stats([r],[r],{'wta':self.index(csv_row())['atp']},tennis.name),{})
    def test_unmatched_and_conflicting_rows_fail_closed(self):
        r=example()
        self.assertEqual(stats.match_stats([r],[r],self.index(csv_row(),csv_row(ace='7')),tennis.name),{})
        r['people'][1]['stats']['aces']=7
        self.assertEqual(stats.match_stats([r],[r],self.index(csv_row()),tennis.name),{})
    def test_duplicate_rows_and_missing_data(self):
        r=example()
        line=csv_row(ace='',loser='0')
        o=stats.match_stats([r],[r],self.index(line,line),tennis.name)[('atp','123')]
        self.assertEqual(o['people'][1]['stats'],{'df':2})
        self.assertEqual(o['people'][0]['stats'],{'aces':0})
        self.assertIsNone(stats.count('-1'));self.assertIsNone(stats.count(''))
    def test_new_year_and_ongoing(self):
        p=stats.paths_for('wta',[date(2027,1,1)],date(2027,1,2))
        self.assertEqual(p,['2026_wta.csv','2027_wta.csv','wta_ongoing_tourneys.csv'])
    def test_history_does_not_replace_missing_recent_matches(self):
        # A fresh ESPN match remains the source even if the second source is down.
        r=example()
        with patch.object(stats,'_get',return_value={}):
            self.assertEqual(stats.enrich([r],[r],tennis.name),{})
if __name__=='__main__':unittest.main()
