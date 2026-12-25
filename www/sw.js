/* Service worker PWA: aset UI disimpan untuk offline; saat online selalu ambil versi terbaru. API tidak di-cache. */
const CACHE = 'kf-ui-__VERSION__';
const ASSETS = ['./', 'index.html', 'css/app.css', 'css/fin.css', 'js/config.js', 'js/icons.js', 'js/core.js', 'js/pages-bill.js', 'js/pages-inv.js', 'js/pages-admin.js', 'js/main.js', 'img/logo.png', 'img/team-1.webp', 'img/team-2.webp', 'img/team-3.webp', 'fonts/caveat-bold.woff', 'fonts/plus-jakarta-sans.woff'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// Utamakan jaringan (selalu versi terbaru saat online); cache hanya cadangan saat offline.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
