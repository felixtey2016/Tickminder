/* Authenticated pages, API responses and PDFs are never cached. */
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
function notificationTarget(value){
  try{const url=new URL(typeof value==='string'?value:'',self.location.origin),id=url.searchParams.get('parentNotice');
    if(url.origin===self.location.origin&&url.pathname==='/'&&url.searchParams.get('view')==='notifications'&&id&&/^parent:[A-Za-z0-9_-]{1,200}$/.test(id))return '/?'+new URLSearchParams({view:'notifications',parentNotice:id});
  }catch{/* All other links fall back to the authenticated notification centre. */}
  return '/?view=notifications';
}
self.addEventListener('push',event=>{
  let data;
  try{data=event.data.json();}catch{return;}
  if(!data || typeof data.title!=='string' || typeof data.body!=='string')return;
  event.waitUntil((async()=>{await self.registration.showNotification(data.title.slice(0,100),{
    body:data.body.slice(0,250),
    icon:data.visual==='class-start'?'/mascots/notify-class-start-192.png':data.visual==='class-reminder'?'/mascots/notify-class-reminder-192.png':'/tickminder-logo-192.png',
    image:data.visual==='class-start'?'/mascots/notify-class-start-512.png':data.visual==='class-reminder'?'/mascots/notify-class-reminder-512.png':undefined,
    badge:'/notification-badge.png',
    tag:typeof data.id==='string'?'tickminder:'+data.id.slice(0,100):'tickminder',
    data:{url:notificationTarget(data.url)},renotify:false,
  });for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true}))client.postMessage({type:'tickminder:notifications',open:false});})());
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const target=notificationTarget(event.notification.data?.url);
    const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const client of clients){
      const url=new URL(client.url);
      if(url.origin===self.location.origin && url.pathname==='/'){
        // Navigation also works when an already open page has not mounted its
        // signed-in workspace; the validated view request survives sign-in.
        await client.navigate(target);return client.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});


// Only public, immutable bundles and brand illustrations are cached.
// Navigations, API responses and authenticated PDFs always use the network.
const ASSET_CACHE = 'tickminder-public-assets-v1';
function publicAsset(url) {
  return url.origin === self.location.origin && !url.search &&
    (/^\/_next\/static\/.*\.(?:js|css|woff2?)$/.test(url.pathname) ||
     /^\/(?:mascots\/[a-z0-9-]+|tickminder-logo(?:-\d+)?|notification-badge)\.(?:svg|png)$/.test(url.pathname));
}
// A broken cache must never prevent a public asset from loading.
const CACHE_LOOKUP_MS = 250;
function reusable(response) {
  return response?.status === 200 && response.type === 'basic' &&
    !response.redirected && !/private|no-store/i.test(response.headers.get('cache-control') || '');
}
async function lookup(request) {
  const cache = await caches.open(ASSET_CACHE);
  const fresh = request.cache === 'reload' || request.cache === 'no-cache';
  return {cache, hit: fresh ? undefined : await cache.match(request)};
}
async function lookupWithinBudget(request) {
  let timer;
  try {
    return await Promise.race([
      lookup(request),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), CACHE_LOOKUP_MS); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
async function saveAsset(cache, request, response) {
  try {
    await cache.put(request, response.clone());
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - 100)).map(key => cache.delete(key)));
  } catch {
    // Quota, storage policy and eviction errors only affect future cache hits.
  }
}
async function assetResponse(request) {
  const entry = await lookupWithinBudget(request);
  if (reusable(entry?.hit)) return {response: entry.hit};
  const response = await fetch(request);
  // Clone before the browser consumes the body, without delaying delivery.
  const saved = entry && reusable(response) ? saveAsset(entry.cache, request, response) : undefined;
  return {response, saved};
}
self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET' || request.mode === 'navigate' || request.cache === 'no-store' ||
      !publicAsset(new URL(request.url))) return;
  const result = assetResponse(request);
  event.respondWith(result.then(({response}) => response));
  // The fetch rejection belongs to respondWith. Only storage work runs in the background.
  event.waitUntil(result.then(({saved}) => saved, () => undefined));
});
self.addEventListener('message', event => {
  if (event.data?.type !== 'cache-public-assets' || !Array.isArray(event.data.urls)) return;
  const urls = event.data.urls.filter(url => { try { return typeof url === 'string' && publicAsset(new URL(url, self.location.origin)); } catch { return false; } }).slice(0, 30);
  event.waitUntil(Promise.allSettled(urls.map(async url => {
    const {saved} = await assetResponse(new Request(url));
    await saved;
  })));
});
