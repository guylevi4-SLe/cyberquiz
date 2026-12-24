/* Offline copy of the app. Fresh files win while online; progress lives in localStorage and is never touched here. */
const CACHE = 'cyberquiz-files';
const IDS = ['py', 'cs', 'c', 'lx', 'win', 'net', 'cy', 'web'];
const FILES = ['./', 'css/app.css', 'js/engine.js', 'js/store.js', 'js/app.js', 'manifest.webmanifest', 'icon-192.png', 'data/meta.json'].concat(IDS.flatMap(s => [`data/q-${s}.json`, `data/c-${s}.json`]));
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !(u.origin === location.origin || /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname))) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(CACHE).then(c => c.put(e.request, k)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
