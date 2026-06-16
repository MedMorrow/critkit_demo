/* CritKit service worker — offline-first.
   All assets are now same-origin (self-hosted in ./vendor), so caching is
   robust: each asset is cached independently (a single failure no longer
   aborts the whole precache), and successful network responses are cached
   at runtime. Bump CACHE_NAME whenever any cached asset changes. */
const CACHE_NAME = 'critkit-v2';
const ASSETS_TO_CACHE = [
  './index.html',
  './manifest.json',
  './icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './vendor/tailwind.min.css',
  './vendor/inter/inter.css',
  './vendor/inter/inter-latin-variable.woff2',
  './vendor/fontawesome/css/fontawesome.min.css',
  './vendor/fontawesome/css/solid.min.css',
  './vendor/fontawesome/webfonts/fa-solid-900.woff2',
  './vendor/chart.umd.min.js',
  './vendor/html2pdf.bundle.min.js'
];

// Install: pre-cache the app shell + self-hosted libs. Cache each asset
// independently so one failure can't silently wipe out the whole precache.
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const results = await Promise.allSettled(ASSETS_TO_CACHE.map(url => cache.add(url)));
    const failed = results
      .map((r, i) => (r.status === 'rejected' ? ASSETS_TO_CACHE[i] : null))
      .filter(Boolean);
    if (failed.length) console.warn('[CritKit SW] some assets failed to precache:', failed);
    await self.skipWaiting();
  })());
});

// Activate: drop old caches.
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// Fetch strategy:
//   • Navigations: network-first, so an updated index.html reaches already-
//     installed clients without waiting on a CACHE_NAME bump; fall back to the
//     cached shell (query string ignored) when offline.
//   • Other GETs: cache-first, caching successful same-origin responses at
//     runtime. A failed asset request is left to fail normally (we never hand
//     back the HTML shell for a non-navigation, which would corrupt decoding).
// Non-GET and cross-origin requests are left to the network untouched.
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        return await fetch(req);
      } catch (err) {
        return (await caches.match(req, { ignoreSearch: true })) ||
               (await caches.match('./index.html')) ||
               Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    const res = await fetch(req);
    if (res && res.status === 200 && new URL(req.url).origin === self.location.origin) {
      const copy = res.clone();
      caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
    }
    return res;
  })());
});
