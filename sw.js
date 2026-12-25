// Service Worker: App funktioniert offline und verbraucht möglichst wenig Datenvolumen.
// - App-Dateien: erst Cache (versioniert; neue Version wird nur bei geänderter sw.js einmalig geladen)
// - Texterkennung (vendor/ocr, ca. 7 MB) und fremde Cover-Bilder: eigener, versionsunabhängiger Cache -> bleiben bei Updates erhalten
const CACHE = 'buecherregal-v1.44.0';
const OCR_CACHE = 'buecherregal-ocr';
const IMG_CACHE = 'buecherregal-img';
const IMG_MAX = 150;
const ASSETS = [
  './', './index.html', './style.css', './manifest.webmanifest',
  './js/app.js', './js/util.js', './js/db.js', './js/ui.js', './js/geom.js', './js/meta.js',
  './js/scan.js', './js/shelf.js', './js/sort.js', './js/crop.js', './js/version.js',
  './js/intro.js', './js/ocr.js', './js/profiles.js',
  './icons/icon-192.png', './icons/icon-512.png', './assets/titel-hoch-tag.jpg', './assets/titel-hoch-abend.jpg', './assets/titel-quer-tag.jpg', './assets/titel-quer-abend.jpg', './assets/wand-links-tag.jpg', './assets/wand-links-abend.jpg', './assets/wand-rechts-tag.jpg', './assets/wand-rechts-abend.jpg',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('buecherregal-v') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()));
});

async function cacheFirst(req, name, opts) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreSearch: !!opts?.ignoreSearch });
  if (hit) return hit;
  const res = await fetch(opts?.cors ? new Request(req.url, { mode: 'cors' }) : req);
  if (res.ok) {
    cache.put(req, res.clone());
    if (opts?.max) { const keys = await cache.keys(); if (keys.length > opts.max) await cache.delete(keys[0]); }
  }
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) {
    // fremde Bilder (Cover): einmal laden, danach aus dem Speicher
    if (req.destination === 'image') {
      e.respondWith(cacheFirst(req, IMG_CACHE, { cors: true, max: IMG_MAX }).catch(() => fetch(req)));
    }
    return; // API-Anfragen nicht anfassen
  }
  if (url.pathname.includes('/vendor/ocr/')) { e.respondWith(cacheFirst(req, OCR_CACHE, { ignoreSearch: true })); return; }
  e.respondWith(
    cacheFirst(req, CACHE, { ignoreSearch: true }).catch(async () => (await caches.match('./index.html')) || Response.error()));
});
