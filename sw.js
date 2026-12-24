/* Offline copy of the app. While online every file is checked with the server, so an old copy is never shown; progress lives in localStorage and is never touched here. */
const CACHE = 'cyberquiz-files';
const IDS = ['py', 'cs', 'c', 'lx', 'win', 'net', 'cy', 'web'];
const FILES = ['./', 'css/app.css', 'js/engine.js', 'js/store.js', 'js/app.js', 'manifest.webmanifest', 'icon-192.png', 'data/meta.json'].concat(IDS.flatMap(s => [`data/q-${s}.json`, `data/c-${s}.json`]));
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), own = u.origin === location.origin;
  if (e.request.method !== 'GET' || !(own || /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname))) return;
  if (own && u.pathname.endsWith('/version.json')) return; // always straight from the server
  const key = own ? u.origin + u.pathname : e.request; // one copy per file, whatever its ?v=
  const get = own ? fetch(u.href, { cache: 'no-cache', credentials: 'same-origin', redirect: e.request.redirect }) : fetch(e.request);
  e.respondWith(get.then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, k))); } return r; })
    .catch(() => caches.match(key).then(r => r || Response.error())));
});
