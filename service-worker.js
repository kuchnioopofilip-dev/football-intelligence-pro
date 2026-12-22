/* Network-only. Browser handles navigations and authentication directly.
   Never intercept or cache protected pages, credentials, or API data. */
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
