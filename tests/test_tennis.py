import unittest
from datetime import datetime, timezone, timedelta
from unittest.mock import patch
import tennis

class TennisTests(unittest.TestCase):
    def setUp(self):
        self.f={'home':'Dino Prizmic','away':'Alexander Shevchenko','bestOf':3}
    def quote(self,mid,title,sel,code='',spec=None,price=2,active=True):
        return {'id':mid,'name':title,'odds':[{'price':price,'status':int(active),'display':True,'metadata':{'name':sel,'code':code,'specifiers':spec or {},'offer_state_id':1}}]}
    def test_exact_quote_and_handicap(self):
        row={'markets':[self.quote(521,'Zwycięzca','1','1'),self.quote(1002,'Liczba gemów','Powyżej 20.5','+',{'total':'20.5'}),self.quote(520,'Handicap gemy','Alexander Shevchenko (2.5)','2',{'hcp':'-2.5'}),self.quote(524,'2. set - liczba gemów','Poniżej 9.5','-',{'setnr':'2','total':'9.5'}),self.quote(1002,'Liczba gemów','Powyżej 20','+',{'total':'20'}),self.quote(521,'Mecz','2','2'),self.quote(521,'Zwycięzca','2','2',active=False)]}
        qs=tennis.parse_quotes(row,self.f)
        self.assertEqual([(q['market'],q['side'],q['line']) for q in qs],[('match:winner','1',None),('match:games','over',20.5),('match:gameshcp','2',2.5),('s2:games','under',9.5)])
    def data(self,status='STATUS_FINAL',score=((6,4),(7,6)),tournament='Example Open',major=False):
        a,b=zip(*score)
        competitors=[{'id':str(i+1),'athlete':{'fullName':n},'winner':i==0,'linescores':[{'value':x,'winner':x>y} for x,y in zip(xs,ys)],'statistics':[]} for i,(n,xs,ys) in enumerate([('Dino Prizmic',a,b),('Aleksandr Shevchenko',b,a)])]
        return {'leagues':[],'events':[{'name':tournament,'major':major,'groupings':[{'grouping':{'slug':'mens-singles'},'competitions':[{'id':'123','date':'2026-12-01T10:00Z','type':{'slug':'mens-singles'},'status':{'type':{'name':status}},'competitors':competitors}]}]}]}
    def test_history(self):
        rows=tennis.parse_espn(self.data(),'atp')
        self.assertEqual(len(rows),1)
        self.assertEqual(tennis.observation(rows[0],1)['sets'],[[4,6],[6,7]])
        self.assertEqual(tennis.identities(rows,['dino prizmic',tennis.name('Alexander Shevchenko')]),[{('atp','1')},{('atp','2')}])
        self.assertEqual(tennis.parse_espn(self.data(status='STATUS_RETIRED'),'atp'),[])
        self.assertEqual(tennis.parse_espn(self.data(score=((6,4),(2,1))),'atp'),[])
        self.assertEqual(tennis.parse_espn(self.data(tournament='Next Gen ATP Finals'),'atp'),[])
        self.assertEqual(tennis.parse_espn(self.data(),'wta'),[])
        self.assertEqual(tennis.parse_espn(self.data(major=True),'atp'),[])
    def test_fixture(self):
        kick=datetime.now(timezone.utc)+timedelta(days=1)
        d=kick.astimezone(tennis.sb.WARSAW).date()
        row={'event_id':10,'fixture':{'sport_id':2,'utc_date':kick.isoformat(),'unix_date_millis':kick.timestamp()*1000,'category_id':3,'tournament_id':15,'home_team_id':'1','away_team_id':'2','event_name':'First Player·Second Player','offer_state_status':{'1':1}}}
        struct=({'3':'atp'},{'15':'atp wimbledon'})
        f=tennis.fixture(row,d,struct);self.assertEqual(f['leagueId'],'atp');self.assertEqual(f['bestOf'],5)
        self.assertIsNone(tennis.fixture(row,d,struct,now=kick.timestamp()+1))
        row['fixture']['event_name']='First Player / Other Player·Second Player'
        self.assertIsNone(tennis.fixture(row,d,struct))
if __name__=='__main__':unittest.main()
