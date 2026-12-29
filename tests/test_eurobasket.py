import copy
import unittest
from datetime import datetime, date, timezone
from unittest.mock import patch
import eurobasket as eb

class EurobasketTests(unittest.TestCase):
    def game(self,code='E',played=False):
        def club(id,name,pts):
            return {'club':{'code':id,'name':name,'isVirtual':False},
                    'score':pts,'partials':{'partials1':20,'partials2':20,'partials3':20,'partials4':pts-60,'extraPeriods':{}}}
        return {'season':{'code':code+'2026','competitionCode':code},'gameCode':1,'identifier':code+'2026_1',
                'utcDate':'2026-12-29T22:30:00Z','gameStatus':'Confirmed','confirmedDate':True,'confirmedHour':True,
                'played':played,'local':club('MAD','Real Madrid',80),'road':club('DUB','Dubai Basketball',78)}
    def test_schedule_scope_and_status(self):
        g=self.game();f=eb.parse_game(g,'euroleague',2026)
        self.assertEqual((f['id'],f['time'],f['date']),('eb-E2026-1','23:30','2026-12-29'))
        self.assertIsNone(eb.parse_game(g,'eurocup',2026))
        self.assertEqual(eb.parse_game(self.game('U'),'eurocup',2026)['id'],'eb-U2026-1')
        for change in ({'confirmedHour':False},{'gameStatus':'Cancelled'},{'identifier':'E2026_9'}):
            self.assertIsNone(eb.parse_game(g|change,'euroleague',2026))
        f=eb.parse_game(self.game(played=True),'euroleague',2026)
        self.assertEqual(f['score'],[80,78]);self.assertEqual(f['quarters']['away'],[20,20,20,18])
    def test_boxscore(self):
        f=eb.parse_game(self.game(played=True),'euroleague',2026)
        def team(code,pts):
            p={'Player_ID':'P001','Team':code,'Player':'LAST, FIRST','Minutes':'40:00','Points':pts,'TotalRebounds':11,'Assistances':4,'Steals':1,'BlocksFavour':0,'FieldGoalsMade2':2,'FieldGoalsAttempted2':3,'FieldGoalsMade3':1,'FieldGoalsAttempted3':2}
            return {'totr':{'Points':pts},'PlayersStats':[p,{'Player_ID':'P002','Team':code,'Player':'DNP','Minutes':'00:00','Points':0}]}
        d={'Live':False,'Stats':[team('MAD',80),team('DUB',78)]}
        box=eb.parse_box(d,f);self.assertEqual(set(box['MAD']),{'P001'})
        self.assertEqual(box['MAD']['P001']['stats']['PRA'],95);self.assertEqual(box['MAD']['P001']['stats']['FGMade'],3)
        self.assertEqual(box['MAD']['P001']['stats']['DD'],1)
        self.assertNotIn('TO',box['MAD']['P001']['stats'])
        for bad in [d|{'Live':True},d|{'Stats':list(reversed(d['Stats']))}]:
            self.assertEqual(eb.parse_box(bad,f),{})
        broken=copy.deepcopy(d);broken['Stats'][0]['PlayersStats'][0]['Points']=79
        self.assertEqual(eb.parse_box(broken,f),{})
    def test_offer_identity(self):
        f=eb.parse_game(self.game(),'euroleague',2026);ts=f['kickoff']
        r={'event_id':10,'fixture':{'utc_date':'2026-12-29T22:30:00Z','unix_date_millis':ts*1000,'tournament_id':1,'sport_id':4,'offer_state_status':{'1':1}}}
        with patch.object(eb.sb,'sides',return_value=('Real Madryt','Dubai')):
            self.assertIs(eb.match_offer(f,[r],({}, {'1':'euroliga'}),ts-1),r)
            self.assertIsNone(eb.match_offer(f,[r],({}, {'1':'eurocup gr a'}),ts-1))
            self.assertIsNone(eb.match_offer(f,[r,r],({}, {'1':'euroliga'}),ts-1))
            self.assertIsNone(eb.match_offer(f,[r],({}, {'1':'euroliga'}),ts))
        with patch.object(eb.sb,'sides',return_value=('Dubai','Real Madrid')):
            self.assertIsNone(eb.match_offer(f,[r],({}, {'1':'euroliga'}),ts-1))
    def test_rosters_and_pagination(self):
        def member(id,tid,active=True):
            return {'active':active,'type':'J','season':{'code':'E2026'},'club':{'code':tid},'person':{'name':id,'code':id}}
        with patch.object(eb,'season_items',return_value=[member('001','MAD'),member('002','MAD',False),member('003','MAD'),member('003','DUB')]):
            r=eb.current_rosters('euroleague',2026)
            self.assertEqual(set(r['MAD']),{'P001'});self.assertFalse(r['DUB'])
        with patch.object(eb,'fetch',side_effect=[{'data':list(range(500)),'total':501},{'data':[500],'total':501}]):
            self.assertEqual(eb.season_items('E',2026,'people'),list(range(501)))
        with patch.object(eb,'fetch',return_value={'data':[],'total':10}):
            with self.assertRaises(eb.EuroBasketError):eb.season_items('E',2026,'people')
