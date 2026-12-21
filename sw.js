/* McRösti-Planer: Service Worker, damit die Seite auch ohne Empfang öffnet.
   Immer zuerst aus dem Netz laden (damit Updates sofort ankommen), nur ohne Verbindung aus dem Zwischenspeicher. */
const C='mcroesti-v2';
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.add('./')).catch(()=>{}));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const q=e.request;if(q.method!=='GET')return;const u=new URL(q.url);if(u.origin!==location.origin)return;
  e.respondWith((async()=>{
    try{const r=await fetch(q);if(r&&r.ok&&r.type==='basic'){const c=await caches.open(C);/* ältere Versionen derselben Datei (?v=…) entfernen */if(u.search)for(const k of await c.keys()){const ku=new URL(k.url);if(ku.pathname===u.pathname&&ku.search!==u.search)c.delete(k)}c.put(q,r.clone());if(q.mode==='navigate')c.put('./',r.clone())}return r}
    catch(err){const c=await caches.open(C);const m=await c.match(q)||(q.mode==='navigate'?await c.match('./')||await c.match('index.html'):null);if(m)return m;throw err}
  })());
});
