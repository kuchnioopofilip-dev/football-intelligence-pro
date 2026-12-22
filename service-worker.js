/* Network-only: never cache authenticated responses, odds or user data. */
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(()=>new Response('<!doctype html><html lang="pl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FI PRO</title><body style="font:18px system-ui;background:#161421;color:#f5f2ff;padding:32px"><h1>Brak połączenia</h1><p>Football Intelligence potrzebuje internetu, żeby pobrać aktualne statystyki.</p><a style="color:#c6b8ff" href="/">Spróbuj ponownie</a></body></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});
