// Hält die App-Dateien bereit, damit sie auch ohne Netz startet.
// Mit Netz wird immer zuerst die aktuelle Fassung geladen.
const LAGER = 'arbeitszeit-1';
const DATEIEN = ['./', 'index.html', 'stil.css', 'logik.js', 'app.js', 'manifest.webmanifest',
  'icon-180.png', 'icon-192.png', 'fonts/barlow-400.woff2', 'fonts/barlow-600.woff2', 'fonts/barlow-700.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(LAGER).then((c) => c.addAll(DATEIEN)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('arbeitszeit-') && k !== LAGER).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const kopie = r.clone(); e.waitUntil(caches.open(LAGER).then((c) => c.put(e.request, kopie))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
