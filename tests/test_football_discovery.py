import unittest
from unittest.mock import patch
from datetime import datetime,date,timedelta,timezone
import football_discovery as fd
import superbet_public as sb

class FootballDiscovery(unittest.TestCase):
    def row(self,id,category,tournament,kick,home='Alpha',away='Beta',sport=5):
        return {'event_id':id,'fixture':{'sport_id':sport,'category_id':category,'tournament_id':tournament,
            'utc_date':kick.isoformat(),'unix_date_millis':kick.timestamp()*1000,
            'event_name':home+'·'+away,'offer_state_status':{'1':1}}}
    def test_all_future_competitions_and_exact_link(self):
        day=(datetime.now(sb.WARSAW).date()+timedelta(days=1))
        kick=datetime.combine(day,datetime.min.time(),sb.WARSAW)+timedelta(hours=12)
        future=kick+timedelta(days=2)
        r1=self.row(1,1,1,kick);r2=self.row(2,2,2,future);r3=self.row(3,3,3,kick,sport=3)
        f={'id':900,'leagueId':'eng.1','date':day.isoformat(),'home':'Alpha','away':'Beta','kickoff':kick.timestamp(),'status':'STATUS_SCHEDULED'}
        # The unknown competition is listed, but no invented history or ESPN ID.
        struct=({'1':'anglia','2':'inny kraj','3':'inny kraj'},{'1':'anglia premier league','2':'nowa liga','3':'hokej'})
        with patch.object(sb,'structure',return_value=struct),patch.object(sb,'request',return_value=({'events':[r1,r2,r3]},0)):
            out=fd.schedule(day,'all',3,False,{'eng.1':'Premier League'},lambda *a:[{'fixture':{'id':900},'info':f}],lambda x:x['info'])
            self.assertEqual(len(out['matches']),2)
            self.assertEqual(out['matches'][0]['id'],900)
            self.assertTrue(out['matches'][0]['analysisAvailable'])
            self.assertEqual(out['matches'][1]['leagueId'],'football.sb.2.2')
            self.assertFalse(out['matches'][1]['analysisAvailable'])
            self.assertEqual(len(out['leagueOptions']),2)
            preview=fd.schedule(day,'all',3,True,{},lambda *a:self.fail('preview must not query ESPN'),lambda x:x)
            self.assertEqual(len(preview['matches']),2)
            self.assertEqual(preview['matches'][1]['date'],future.date().isoformat())
            selected=fd.schedule(day,'football.sb.2.2',3,False,{},lambda *a:self.fail('unknown league must not query ESPN'),lambda x:x)
            self.assertEqual(len(selected['matches']),1)
    def test_unmatched_espn_is_visible_without_analysis(self):
        day=datetime.now(sb.WARSAW).date()+timedelta(days=1)
        kick=datetime.combine(day,datetime.min.time(),sb.WARSAW)+timedelta(hours=12)
        row=self.row(1,1,1,kick)
        struct=({'1':'anglia'},{'1':'anglia premier league'})
        with patch.object(sb,'structure',return_value=struct),patch.object(sb,'request',return_value=({'events':[row]},0)):
            out=fd.schedule(day,'all',1,False,{},lambda *a:[],lambda x:x)
            self.assertEqual(out['matches'][0]['id'],'sb-1')
            self.assertFalse(out['matches'][0]['analysisAvailable'])
