import unittest
from datetime import date
import hockey_data as h
import hockey_coupons as c

class HockeyTests(unittest.TestCase):
    def test_scopes_and_missing(self):
        r=h.record('1',100,'Alpha','Beta',(4,3),[(1,0),(1,2),(1,1)],True)
        self.assertEqual(r['stats'][0],{'full':4,'reg':3,'p1':1,'p2':1,'p3':1})
        r=h.record('1',100,'Alpha','Beta',(4,3),extra=None)
        self.assertNotIn('reg',r['stats'][0])
        r=h.record('1',100,'Alpha','Beta',(4,3),extra=True)
        self.assertEqual(r['stats'][0]['reg'],3)
    def test_distinct_exact_quotes(self):
        def q(name,code=None,spec=None,status=1):
            return {'status':status,'display':True,'price':1.7,'metadata':{'name':name,'code':code,'specifiers':spec,'offer_state_id':1}}
        r={'markets':[{'id':623,'name':'Liczba goli','odds':[q('powyżej 3.5',spec={'total':'3.5'}),q('poniżej 4.5',spec={'total':'3.5'}),q('poniżej 3.5',spec={'total':'3.5'},status=0)]},{'id':617,'name':'Liczba goli (z dogrywką i rzutami karnymi)','odds':[q('Powyżej 3.5',spec={'total':'3.5'})]},{'id':640,'name':'Mecz','odds':[q('X','0')]}]}
        out=c.parse_quotes(r,{'home':'Alpha','away':'Beta'})
        self.assertEqual({q['market'] for q in out},{'reg:total','full:total','reg:result'})
        self.assertEqual(len(out),3)
    def test_future_and_exact_league(self):
        d=date(2026,12,23);kick=h.ts('2026-12-23T18:30:00Z')
        r={'event_id':123,'fixture':{'sport_id':3,'utc_date':'2026-12-23T18:30:00Z','unix_date_millis':kick*1000,'category_id':1,'tournament_id':2,'event_name':'Alpha·Beta','home_team_id':'1','away_team_id':'2','offer_state_status':{'1':1}}}
        struct=({'1':'niemcy'},{'2':'niemcy del'})
        self.assertEqual(c.fixture(r,d,struct,now=kick-1)['leagueId'],'hockey.del')
        self.assertIsNone(c.fixture(r,d,struct,now=kick))
        r['fixture']['offer_state_status']['2']=1
        self.assertIsNone(c.fixture(r,d,struct,now=kick-1))
    def test_unmapped_hockey_is_discovered_without_fabricated_history(self):
        d=date(2026,12,24);kick=h.ts('2026-12-24T18:30:00Z')
        r={'event_id':123,'fixture':{'sport_id':3,'utc_date':'2026-12-24T18:30:00Z','unix_date_millis':kick*1000,'category_id':1,'tournament_id':2,'event_name':'Alpha·Beta','home_team_id':'1','away_team_id':'2','offer_state_status':{'1':1}}}
        f=c.fixture(r,d,({'1':'kraj'},{'2':'nowa liga'}),now=kick-1)
        self.assertEqual(f['leagueId'],'hockey.sb.1.2')
        self.assertFalse(f['analysisAvailable'])
        self.assertIsNone(f['historySource'])
        r['fixture']['sport_id']=5
        self.assertIsNone(c.fixture(r,d,({'1':'kraj'},{'2':'nowa liga'}),now=kick-1))
    def test_hockeylive_strict_periods_and_competition(self):
        row='<tr><td>21.12.26</td><td>09:00</td><td>Beibarys Atyrau</td><td>Yertis Pavlodar</td><td></td><td><a href="https://www.hockeylive.net/kazakhstan/1-liga/2026-2027/beibarys-VS-yertis/ABC123/#live">4:3ot</a></td><td>1:1,1:1,1:1,1:0</td></tr>'
        rows=h.hl_records(row,'kazakhstan/1-liga')
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]['stats'][0],{'full':4,'reg':3,'p1':1,'p2':1,'p3':1})
        self.assertEqual(h.hl_records(row,'slovakia/extraliga'),[])
        self.assertEqual(h.hl_records(row.replace('1:1,1:1,1:1','9:9,1:1,1:1'),'kazakhstan/1-liga'),[])
    def test_espn_float_scores(self):
        x={'id':'3','competitions':[{'id':'3','date':'2026-12-23T18:30:00Z','status':{'type':{'completed':True,'name':'STATUS_FINAL','detail':'Final/OT'}},'competitors':[{'id':'1','homeAway':'home','team':{'displayName':'A'},'score':{'value':3.0,'displayValue':'3'}},{'id':'2','homeAway':'away','team':{'displayName':'B'},'score':{'value':2.0,'displayValue':'2'}}]}]}
        self.assertEqual(h.espn_record(x)['stats'][0],{'full':3,'reg':2})
if __name__=='__main__':unittest.main()
