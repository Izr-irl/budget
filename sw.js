const CACHE_PREFIX = 'budget-v2-' + encodeURIComponent(self.registration.scope) + '-';
const CACHE_NAME = CACHE_PREFIX + 'r51';
const ASSETS = ['./', './index.html', './app.css', './fonts/dmsans.woff2', './fonts/manrope.woff2', './app.js', './coin.js', './budget.js', './names.js', './manifest.json', './icons/icon.svg', './icons/icon-192x192.png', './icons/icon-512x512.png', './icons/apple-touch-icon.png'].map(asset => new URL(asset, self.registration.scope).href);

self.addEventListener('install', event => {
  // A new release can arrive while the previous files are still fresh in
  // the HTTP cache. Fetch the entire shell again before activating it.
  const requests = ASSETS.map(url => new Request(url, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(requests)));
});
self.addEventListener('message', event => {
  if (event.data === 'ACTIVATE') event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === 'navigate') {
      try { return await fetch(request); }
      catch { return (await cache.match(new URL('./index.html', self.registration.scope).href)) || Response.error(); }
    }
    return fetch(request);
  })());
});
