import copy
import unittest
import server
import nba

class SummaryIdentityTests(unittest.TestCase):
    def setUp(self):
        self.ft={'fixture':{'id':123,'status':{'short':'FT'}},'teams':{'home':{'id':31},'away':{'id':42}},'goals':{'home':2,'away':1}}
        self.nba={'id':'123','homeId':'31','awayId':'42','finished':True,'score':[110,104]}
    def response(self,score,kind):
        return {'header':{'competitions':[{'id':'123','status':{'type':{'completed':True,'name':kind}},'competitors':[
            {'homeAway':'home','team':{'id':'31'},'score':{'value':score[0]}},
            {'homeAway':'away','team':{'id':'42'},'score':{'value':score[1]}}
        ]}]}}
    def test_soccer(self):
        good=self.response([2,1],'STATUS_FULL_TIME')
        self.assertTrue(server.summary_matches(good,self.ft))
        for key,value in [('id','999'),('competitors',[good['header']['competitions'][0]['competitors'][0]]*2)]:
            bad=copy.deepcopy(good);bad['header']['competitions'][0][key]=value
            self.assertFalse(server.summary_matches(bad,self.ft))
        self.assertFalse(server.summary_matches(self.response([2,3],'STATUS_FULL_TIME'),self.ft))
        self.assertFalse(server.summary_matches(self.response([2,1],'STATUS_IN_PROGRESS'),self.ft))
        self.assertTrue(server.summary_matches(self.response([None,None],'STATUS_SCHEDULED'),self.ft,final=False))
    def test_nba(self):
        good=self.response([110,104],'STATUS_FINAL')
        self.assertTrue(nba.summary_matches(good,self.nba))
        self.assertFalse(nba.summary_matches(self.response([104,110],'STATUS_FINAL'),self.nba))
        self.assertFalse(nba.summary_matches(self.response([110,104],'STATUS_IN_PROGRESS'),self.nba))
        bad=copy.deepcopy(good);bad['header']['competitions'][0]['competitors'][0]['team']['id']='42'
        self.assertFalse(nba.summary_matches(bad,self.nba))
