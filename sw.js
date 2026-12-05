// Service Worker: App funktioniert offline. Strategie: erst Cache, im Hintergrund aktualisieren.
const CACHE = 'buecherregal-v1.11.1';
const ASSETS = [
  './', './index.html', './style.css', './manifest.webmanifest',
  './js/app.js', './js/util.js', './js/db.js', './js/ui.js', './js/geom.js', './js/meta.js',
  './js/scan.js', './js/shelf.js', './js/sort.js', './js/crop.js', './js/version.js',
  './js/intro.js',
  './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // API- und Bildanfragen nicht anfassen
  // Netzwerk zuerst (immer die neueste Version, wenn online), sonst Cache
  e.respondWith(
    caches.open(CACHE).then(async cache => {
      try {
        const res = await fetch(req, { cache: 'no-cache' });
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch {
        return (await cache.match(req, { ignoreSearch: true })) || cache.match('./index.html');
      }
    }));
});
