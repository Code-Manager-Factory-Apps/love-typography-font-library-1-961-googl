/* Love Typography offline shell worker (ac46579b9bc5) */
const CACHE_NAME = 'love-typography-shell-ac46579b9bc5';
const CACHE_PREFIX = 'love-typography-shell-';
const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./dist/assets/Amiri-DhmK6ME_.woff2",
  "./dist/assets/NotoNaskhArabic-isNC8-Jp.woff2",
  "./dist/assets/SourceCodePro-BjWn63N-.woff2",
  "./dist/assets/SourceCodePro-Italic-Ba1oaZG1.woff2",
  "./dist/assets/SourceSans3-BsWL4Kly.woff2",
  "./dist/assets/SourceSans3-Italic-Bt9VkdQ3.woff2",
  "./dist/assets/SourceSerif4-Italic-CVdzAtxO.woff2",
  "./dist/assets/SourceSerif4-mdpVL9bi.woff2",
  "./dist/assets/index-Bl_B9N6O.css",
  "./dist/assets/index-j950_SGe.js"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const scopeUrl = new URL(self.registration.scope);
  if (!url.pathname.startsWith(scopeUrl.pathname)) return;
  if (url.pathname.endsWith('/sw.js')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() =>
          caches
            .match(request, { ignoreSearch: true })
            .then((hit) => hit || caches.match('./index.html') || caches.match('./'))
        )
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && url.pathname.includes('/assets/')) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
