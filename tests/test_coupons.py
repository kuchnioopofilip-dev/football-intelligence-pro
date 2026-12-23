"""Provider adapter tests (offline fixtures, no public API calls)."""
import unittest
from unittest.mock import patch
from datetime import datetime, timezone, date
import nba_coupons as nba
import nba as espn
import superbet_public as fb
import server

NOW=1_800_000_000
KICK=NOW+3600
DAY=date(2027,1,15)

def event(sport,home,away,category,tournament,state=None,kick=KICK):
    return {'event_id':123,'fixture':{'sport_id':sport,'utc_date':datetime.fromtimestamp(kick,timezone.utc).isoformat(),
       'unix_date_millis':kick*1000,'category_id':category,'tournament_id':tournament,
       'event_name':home+' · '+away,'offer_state_status':state or {'1':1,'2':0}},'markets':[]}

class CouponPrematchTests(unittest.TestCase):
    def test_football_coupon_schedule_uses_real_daily_calendar(self):
        day=DAY.isoformat()
        base={'date':day,'home':'Arsenal','away':'Chelsea','kickoff':KICK,'finished':False,'status':'STATUS_SCHEDULED'}
        def daily(league,d):
            self.assertEqual(d,day)
            if league=='esp.1':raise server.DataError('feed unavailable')
            return [{**base,'id':2,'kickoff':KICK+60},{**base,'id':1},
                    {**base,'id':3,'kickoff':NOW},
                    {**base,'id':4,'status':'STATUS_IN_PROGRESS'},
                    {**base,'id':5,'date':'2027-01-16'}]
        with patch.object(server,'day_matches',side_effect=daily) as calendar,patch.object(server,'espn_events') as range_feed,patch.object(server,'fixture_info',side_effect=lambda f:f),patch.object(fb.time,'time',return_value=NOW):
            result=server.football_coupon_fixtures(day,['eng.1','esp.1'])
        range_feed.assert_not_called()
        self.assertEqual(calendar.call_count,2)
        self.assertEqual([f['id'] for f in result['matches']],[1,2])
        self.assertEqual(result['unavailable'],['esp.1'])

    def test_new_competitions_share_one_catalogue(self):
        self.assertEqual(set(server.ESPN_LABELS),set(server.ESPN_LEAGUES))
        self.assertEqual(set(server.ESPN_LABELS),set(fb.LEAGUES))
        for code in ('gre.1','sco.2','eng.3','esp.super_cup','ita.super_cup','uefa.super_cup'):
            self.assertIn(code,server.ESPN_LABELS)
            self.assertIn('"'+code+'"',server.html())
        for code,sources in server.CUP_HISTORY.items():
            self.assertIn(code,server.ESPN_LEAGUES)
            self.assertTrue(all(source in server.ESPN_LEAGUES for source in sources))

    def test_new_greek_market_exact_identity_and_prefilter(self):
        f={'home':'Olympiacos','away':'AEK Athens','kickoff':KICK,'finished':False,'status':'STATUS_SCHEDULED'}
        row=event(5,'Olympiacos','AEK Ateny',1,2)
        struct=({'1':'grecja'},{'2':'grecja super league','3':'grecja puchar'})
        self.assertIs(fb.match_fixture(f,[row],'gre.1',struct,now=NOW),row)
        self.assertIsNone(fb.match_fixture(f,[event(5,'Olympiacos','AEK Ateny',1,3)],'gre.1',struct,now=NOW))
        self.assertIsNone(fb.match_fixture(f,[row,row],'gre.1',struct,now=NOW))
        day=datetime.fromtimestamp(KICK,fb.WARSAW).date()
        with patch.object(fb,'structure',return_value=struct),patch.object(fb,'catalogue',return_value=[row]):
            self.assertEqual(fb.offered_leagues(day,now=NOW),['gre.1'])
            self.assertEqual(fb.extra_fixtures(day,now=NOW),[])

    def test_schedule_only_supercup_is_never_an_espn_fixture(self):
        row=event(5,'Al Ahli','Al Hilal',1,2)
        struct=({'1':'arabia saudyjska'},{'2':'arabia saudyjska superpuchar'})
        day=datetime.fromtimestamp(KICK,fb.WARSAW).date()
        with patch.object(fb,'structure',return_value=struct),patch.object(fb,'catalogue',return_value=[row]):
            self.assertEqual(fb.offered_leagues(day,now=NOW),[])
            games=fb.extra_fixtures(day,now=NOW)
            self.assertEqual(len(games),1)
            self.assertTrue(games[0]['scheduleOnly'])
            self.assertNotIn(games[0]['leagueId'],server.ESPN_LEAGUES)
            self.assertEqual(fb.extra_fixtures(day,now=KICK),[])

    def test_nba_prematch_catalogue_only(self):
        with patch.object(nba.sb,'request',return_value=({'events':[]},NOW)) as request:
            nba.catalogue(DAY)
            self.assertEqual(request.call_args.args[1]['index'],'active-prematch')
    def test_nba_reject_started_game_and_live_feed(self):
        f={'home':'LA Lakers','away':'Boston Celtics','kickoff':KICK,'finished':False,'state':'pre'}
        row=event(4,'LA Lakers','Boston Celtics',1,2)
        struct=({}, {'2':'usa nba'})
        self.assertIs(nba.match_fixture(f,[row],struct,now=NOW),row)
        self.assertIsNone(nba.match_fixture({**f,'kickoff':NOW},[row],struct,now=NOW))
        self.assertIsNone(nba.match_fixture({**f,'state':'in'},[row],struct,now=NOW))
        self.assertIsNone(nba.match_fixture(f,[event(4,'LA Lakers','Boston Celtics',1,2,{'1':0,'2':1})],struct,now=NOW))
        with patch.object(nba.time,'time',return_value=NOW),patch.object(nba.sb,'structure') as structure:
            self.assertFalse(nba.quotes({**f,'kickoff':NOW},DAY)['matched'])
            structure.assert_not_called()
    def test_nba_actual_milestone_and_under_formats(self):
        def quote(name,sp,status=1):
            return {'status':status,'display':True,'price':1.9,'metadata':{'name':name,'offer_state_id':1,'specifiers':sp}}
        row={'markets':[
            {'id':235311,'name':'Punkty zawodnika (z dogrywką)','odds':[
                quote('Player, Test 5+',{'milestone':'5','player':'Player, Test'}),
                quote('Different, Name 7+',{'milestone':'7','player':'Player, Test'}),
                quote('Player, Test 8+',{'milestone':'9','player':'Player, Test'}),
                quote('Player, Test 10+',{'milestone':'10','player':'Player, Test'},2)]},
            {'id':235312,'name':'Zawodnik - liczba punktów (z dogrywką)','odds':[
                quote('Player, Test - poniżej 21.5',{'player':'Player, Test','total':'21.5'}),
                quote('Player, Test - powyżej 21.5',{'player':'Player, Test','total':'21.5'})]}
        ]}
        quotes=nba.parse_prices(row)
        self.assertEqual([(q['direction'],q['threshold']) for q in quotes],[('over',5),('under',21),('over',22)])
    def test_nba_added_markets_require_explicit_player_and_matching_line(self):
        def q(name,sp):return {'status':1,'display':True,'price':2.1,'metadata':{'name':name,'offer_state_id':1,'specifiers':sp}}
        player={'player':'Player, Test'}
        markets=[{'name':name,'odds':[q('Player, Test - powyżej 2.5',{**player,'total':'2.5'}),q('Other - powyżej 2.5',{**player,'total':'2.5'})]} for name in ('Zawodnik - liczba rzutów wolnych (z dogrywką)','Zawodnik - liczba trafionych rzutów wolnych (z dogrywką)','Zawodnik - liczba oddanych rzutów za 2pkt (z dogrywką)','Zawodnik - liczba trafionych rzutów za 2pkt (z dogrywką)')]
        markets.append({'name':'Zawodnik - double double (z dogrywką)','odds':[q('Player, Test - Tak',player),q('Player, Test - Nie',player),q('Other - Tak',player),q('Player, Test - Tak',{**player,'total':1})]})
        quotes=nba.parse_prices({'markets':markets})
        self.assertEqual([(x['stat'],x['direction'],x['threshold']) for x in quotes], [('FTAttempted','over',3),('FTMade','over',3),('2PTAttempted','over',3),('2PTMade','over',3),('DD','over',1),('DD','under',0)])
    def test_nba_two_point_derived_from_valid_boxscore(self):
        def stats(fg,three):
            d={'boxscore':{'players':[{'team':{'id':'1'},'statistics':[{'labels':['MIN','FG','3PT','FT'],'athletes':[{'athlete':{'id':'2'},'stats':['30',fg,three,'3-4']}]}]}]}}
            return espn.summary_stats(d)[1]['1']['2']['stats']
        good=stats('9-15','4-7');self.assertEqual((good['2PTMade'],good['2PTAttempted']),(5,8));self.assertEqual(good['FTMade'],3)
        self.assertNotIn('2PTMade',stats('2-5','3-4'))
    def test_nba_quote_reports_verified_bookmaker_kickoff(self):
        f={'home':'LA Lakers','away':'Boston Celtics','kickoff':KICK,'finished':False,'state':'pre'}
        row=event(4,'LA Lakers','Boston Celtics',1,2)
        with patch.object(nba.time,'time',return_value=NOW),patch.object(nba.sb,'structure',return_value=({}, {'2':'usa nba'})),patch.object(nba,'catalogue',return_value=[row]),patch.object(nba.sb,'request',return_value=({'events':[row]},NOW)):
            result=nba.quotes(f,DAY)
            self.assertTrue(result['matched'])
            self.assertEqual(result['offerKickoff'],KICK)
            self.assertFalse(result['live'])
    def test_football_prematch_only_and_exact_quote_metadata(self):
        f={'home':'Arsenal','away':'Chelsea','kickoff':KICK,'finished':False,'status':'STATUS_SCHEDULED'}
        row=event(5,'Arsenal','Chelsea',1,2)
        struct=({'1':'anglia'},{'2':'anglia premier league'})
        self.assertIs(fb.match_fixture(f,[row],'eng.1',struct,now=NOW),row)
        self.assertIsNone(fb.match_fixture({**f,'status':'STATUS_IN_PROGRESS'},[row],'eng.1',struct,now=NOW))
        self.assertIsNone(fb.match_fixture({**f,'kickoff':NOW},[row],'eng.1',struct,now=NOW))
        q={'status':1,'display':True,'price':1.85,'metadata':{'name':'Powyżej 2.5','offer_state_id':1,'specifiers':{'total':2.5}}}
        row['markets']=[{'id':200734,'name':'Liczba goli','odds':[q,{**q,'price':5,'metadata':{**q['metadata'],'offer_state_id':2}}]}]
        self.assertEqual(len(fb.parse_prices(row)),1)
        self.assertEqual(fb.parse_prices(row)[0]['selection'],'Powyżej 2.5')
        with patch.object(fb.time,'time',return_value=NOW),patch.object(fb,'structure',return_value=struct),patch.object(fb,'catalogue',return_value=[row]),patch.object(fb,'request',return_value=({'events':[row]},NOW)):
            result=fb.quotes(f,DAY,'eng.1')
            self.assertEqual(result['offerKickoff'],KICK)
            self.assertEqual(result['quotes'][0]['price'],1.85)

if __name__=='__main__':unittest.main()
