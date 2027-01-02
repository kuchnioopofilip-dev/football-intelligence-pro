import unittest
from datetime import datetime,timezone
from unittest.mock import patch
import football_availability as fa
import server

NOW=1798888800
def ts(t):return datetime.fromtimestamp(t,timezone.utc).isoformat()
def player(n,name=None):return {'id':str(n),'displayName':name or 'Player '+str(n)}
def entry(n,status='Out',at=NOW,**extra):return {'athlete':player(n),'status':status,'date':ts(at),**extra}
def payload(team,rows,at=NOW):return {'status':'success','timestamp':ts(at),'team':{'id':str(team)},'injuries':rows}
def box(start=1):return {str(i):{'starter':True,'position':'Forward'} for i in range(start,start+11)}

class AvailabilityTest(unittest.TestCase):
    def test_explicit_injury_and_suspension_only_verified_player(self):
        rows=[entry(1),entry(2,'Suspended'),entry(3,'Questionable',NOW-3*86400),
              entry(4,'Out',details={'returnDate':'2020-01-01'}),entry(5,'Uncertain')]
        rows.append({'athlete':{'displayName':'Unknown'},'status':'Out','date':ts(NOW)})
        rows.append({'athlete':{**player(6),'team':{'id':'22'}},'status':'Out','date':ts(NOW)})
        d=fa.decode_team(payload(11,rows),11,NOW+3600,NOW)['entries']
        self.assertEqual([(x['id'],x['weight']) for x in d],[('1',1.),('2',1.),('3',None),('4',None),('5',None),(None,None)])
    def test_reject_stale_wrong_team_and_duplicates(self):
        for p in (payload(12,[]),payload(11,[],NOW-fa.FRESH-1)):
            with self.assertRaises(ValueError):fa.decode_team(p,11,NOW+3600,NOW)
        r=fa.decode_team(payload(11,[entry(1,'Out'),entry(1,'Probable')]),11,NOW+3600,NOW)
        self.assertIsNone(r['entries'][0]['weight'])
        self.assertTrue(fa.decode_team(payload(11,[]),11,NOW+3600,NOW)['available'])
    def test_exact_xi_and_no_historical_leak(self):
        kick=NOW+3600
        f={'fixture':{'id':123,'timestamp':kick,'status':{'name':'STATUS_SCHEDULED'}},'teams':{'home':{'id':11,'name':'Home'},'away':{'id':22,'name':'Away'}}}
        data={'header':{'competitions':[{'id':'123','date':ts(kick),'status':{'type':{'name':'STATUS_SCHEDULED','state':'pre','completed':False}},
                   'competitors':[{'homeAway':s,'team':{'id':str(i)}} for s,i in [('home',11),('away',22)]]}]}}
        h=[{'fixture':{'id':1}}]
        boxes={1:{'11':box(),'22':box(20)}}
        source=lambda league,endpoint,team:payload(team,[])
        report=fa.build_report('eng.1',f,h,h,boxes,data,{'11':box(),'22':box(20)},source,now=NOW)
        self.assertEqual(len(report['teams'][0]['lineup']),11)
        self.assertEqual(report['teams'][0]['history'][0]['starters'],list(box()))
        bad={**data,'header':{'competitions':[dict(data['header']['competitions'][0],id='999')]}}
        report=fa.build_report('eng.1',f,h,h,boxes,bad,{'11':box(),'22':box(20)},source,now=NOW)
        self.assertIsNone(report['teams'][0]['lineup'])
        self.assertFalse(fa.build_report('eng.1',f,h,h,boxes,data,{},source,now=kick+1)['available'])
        self.assertIsNone(fa.complete_xi({'1':{'starter':True}}))
    def test_match_report_override_current_team_report(self):
        kick=NOW+3600
        f={'fixture':{'id':123,'timestamp':kick,'status':{'name':'STATUS_SCHEDULED'}},'teams':{'home':{'id':11,'name':'Home'},'away':{'id':22,'name':'Away'}}}
        data={'header':{'competitions':[{'id':'123','date':ts(kick),'status':{'type':{'name':'STATUS_SCHEDULED','state':'pre'}},'competitors':[{'homeAway':s,'team':{'id':str(i)}} for s,i in [('home',11),('away',22)]]}]},
              'injuries':[{'team':{'id':11},'injuries':[entry(1,'Suspended')]}]}
        r=fa.build_report('eng.1',f,[],[],{},data,{},lambda l,e,team:payload(team,[entry(1)] if team=='11' else []),now=NOW)
        x=r['teams'][0]['entries']
        self.assertEqual(len(x),1);self.assertEqual(x[0]['status'],'Suspended');self.assertTrue(x[0]['matchSpecific'])
if __name__=='__main__':unittest.main()
