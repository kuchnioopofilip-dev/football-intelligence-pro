import base64
import http.client
import threading
import unittest
from unittest.mock import patch
from urllib.parse import urlencode

import app_auth
import server

class TestAppAuthentication(unittest.TestCase):
    def setUp(self):
        self.password='local-test-password-only'
        self.patch1=patch.object(server,'PASSWORD',self.password)
        self.patch2=patch.object(server,'AUTH',app_auth.AuthStore())
        self.patch3=patch.object(server,'REQUIRE_LOGIN',True)
        self.patch1.start();self.patch2.start();self.patch3.start()
        self.httpd=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        self.thread=threading.Thread(target=self.httpd.serve_forever,daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown();self.httpd.server_close();self.thread.join()
        self.patch3.stop();self.patch2.stop();self.patch1.stop()

    def request(self,method,path,body=None,headers=None):
        c=http.client.HTTPConnection('127.0.0.1',self.httpd.server_port,timeout=4)
        try:
            c.request(method,path,body,headers or {})
            r=c.getresponse()
            return r.status,dict(r.getheaders()),r.read().decode('utf-8')
        finally:
            c.close()

    def login(self,password=None,**headers):
        form=urlencode({'username':'filip','password':self.password if password is None else password})
        return self.request('POST','/login',form,{'Content-Type':'application/x-www-form-urlencoded',**headers})

    def test_form_session_and_private_api(self):
        status,headers,body=self.request('GET','/')
        self.assertEqual(status,200)
        self.assertIn('name="password"',body)
        self.assertNotIn('couponTracker',body)
        self.assertNotIn(self.password,body)
        self.assertNotIn('WWW-Authenticate',headers)
        self.assertEqual(self.request('GET','/api/nba/fixtures')[0],401)
        status,headers,body=self.login('wrong')
        self.assertEqual(status,200);self.assertIn('Nieprawidłowy login lub hasło',body)
        self.assertNotIn('Set-Cookie',headers)
        status,headers,body=self.login()
        self.assertEqual(status,303);self.assertEqual(headers['Location'],'/')
        cookie=headers['Set-Cookie']
        self.assertIn('Secure',cookie);self.assertIn('HttpOnly',cookie);self.assertIn('SameSite=Lax',cookie);self.assertNotIn(self.password,cookie)
        token=cookie.split(';')[0]
        self.assertIn('couponTracker',self.request('GET','/',headers={'Cookie':token})[2])
        self.assertEqual(self.request('GET','/api/superbet/status',headers={'Cookie':token})[0],200)
        self.assertEqual(self.request('GET','/api/superbet/status',headers={'Cookie':token+'x'})[0],401)
        with patch.object(server,'PASSWORD','other-password'):
            self.assertEqual(self.request('GET','/api/superbet/status',headers={'Cookie':token})[0],401)

    def test_legacy_and_cross_site(self):
        self.assertEqual(self.login(Origin='https://invalid.example')[0],403)
        header='Basic '+base64.b64encode(('filip:'+self.password).encode()).decode()
        self.assertIn('couponTracker',self.request('GET','/',headers={'Authorization':header})[2])
        self.assertEqual(self.request('GET','/health')[0],200)
        self.assertEqual(self.request('GET','/manifest.webmanifest')[0],200)
        self.assertEqual(self.request('GET','/service-worker.js')[0],200)

    def test_public_mode_without_credentials(self):
        with patch.object(server,'REQUIRE_LOGIN',False):
            status,headers,body=self.request('GET','/')
            self.assertEqual(status,200)
            self.assertIn('couponTracker',body)
            self.assertNotIn('name="password"',body)
            self.assertNotIn(self.password,body)
            self.assertEqual(self.request('GET','/api/superbet/status')[0],200)
            self.assertEqual(self.request('GET','/login')[0],303)
            status,headers,_=self.login()
            self.assertEqual(status,303)
            self.assertNotIn('Set-Cookie',headers)
            self.assertEqual(self.request('POST','/api/journal/result')[0],404)
        with patch.object(server,'REQUIRE_LOGIN',False),patch.object(server,'PASSWORD',''):
            self.assertEqual(self.request('GET','/')[0],200)
            self.assertEqual(self.request('GET','/api/superbet/status')[0],200)

    def test_attempt_limit(self):
        for _ in range(app_auth.ATTEMPT_LIMIT):
            self.assertIn('Nieprawidłowy login lub hasło',self.login('wrong')[2])
        self.assertEqual(self.login()[0],429)

if __name__=='__main__':
    unittest.main()
