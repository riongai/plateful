/* Plateful service worker: the app opens with no signal (a gym basement must not stop a set being logged).
   App files: cache-first, refreshed in the background. Google Fonts and the pinned exercise photos on jsDelivr:
   cached as they are used. api.github.com: never cached, never touched (sync goes straight to the network).
   Bump CACHE on every deploy, or phones keep the old copy. */
const CACHE = 'plateful-v16';
const RUNTIME = 'plateful-fonts';
const APP = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/base.css',
  './css/library.css',
  './css/train.css',
  './css/today.css',
  './css/food.css',
  './css/progress.css',
  './js/core.js',
  './data/library.js',
  './data/instructions.json',
  './data/foods.js',
  './js/store.js',
  './js/github.js',
  './js/notes.js',
  './js/program.js',
  './js/history.js',
  './js/health.js',
  './help/watch-shortcut.md',
  './help/watch-shortcut.html',
  './js/library.js',
  './js/today.js',
  './js/train.js',
  './js/food.js',
  './js/progress.js',
  './js/md.js',
  './js/settings.js',
  './img/stretch/lying-band-punch-0.svg',
  './img/stretch/lying-band-punch-1.svg',
  './img/stretch/push-up-plus-0.svg',
  './img/stretch/push-up-plus-1.svg',
  './img/stretch/wall-slide-0.svg',
  './img/stretch/wall-slide-1.svg',
  './img/stretch/lying-band-hamstring-stretch-0.svg',
  './img/stretch/lying-band-hamstring-stretch-1.svg',
  './img/stretch/wall-lat-stretch-0.svg',
  './img/stretch/wall-lat-stretch-1.svg',
  './img/stretch/doorway-chest-stretch-0.svg',
  './img/stretch/doorway-chest-stretch-1.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
];
const RUNTIME_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdn.jsdelivr.net'];
const PHOTOS = 'plateful-photos';
const PHOTO_MAX = 150;
/* keep the photo cache to PHOTO_MAX entries, oldest first out (cache keys keep insertion order) */
function trimPhotos(c) {
  return c.keys().then((keys) => Promise.all(keys.slice(0, Math.max(0, keys.length - PHOTO_MAX)).map((k) => c.delete(k))));
}

self.addEventListener('install', (e) => {
  // one missing file must not stop the rest being cached
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(APP.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    // old app versions, and the v1 runtime cache (it held opaque photos with no limit)
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('plateful-') && ![CACHE, RUNTIME, PHOTOS].includes(k)).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.hostname === 'api.github.com') return; // never cached

  if (url.origin === self.location.origin) {
    e.respondWith(caches.open(CACHE).then((c) => c.match(req, { ignoreSearch: true }).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') c.put(req, res.clone()).catch(() => {});
        return res;
      });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      return net.catch(() => (req.mode === 'navigate' ? c.match('./index.html') : Response.error()));
    })));
    return;
  }

  if (RUNTIME_HOSTS.includes(url.hostname)) {
    const photo = url.hostname === 'cdn.jsdelivr.net';
    if (photo && !url.pathname.startsWith('/gh/yuhonas/free-exercise-db@')) return;
    // photos are requested with crossorigin="anonymous" (jsDelivr sends ACAO *), so only real CORS/OK responses are kept;
    // fonts.gstatic.com is CORS too; the Google Fonts stylesheet is a normal response
    e.respondWith(caches.open(photo ? PHOTOS : RUNTIME).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.ok) {
        c.put(req, res.clone()).then(() => (photo ? trimPhotos(c) : null)).catch(() => {});
      }
      return res;
    }))));
  }
});
