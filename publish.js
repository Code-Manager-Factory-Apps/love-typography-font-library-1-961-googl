import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const html = readFileSync('dist/index.html', 'utf8');
if (!html.includes('./assets/')) throw new Error('Missing production assets');
writeFileSync('index.html', html.replaceAll('./assets/', './dist/assets/'));

const assetDir = join('dist', 'assets');
const assetFiles = readdirSync(assetDir).sort();

const hash = createHash('sha256');
hash.update(html);
for (const file of assetFiles) {
  hash.update(file);
  hash.update(readFileSync(join(assetDir, file)));
}
const version = hash.digest('hex').slice(0, 12);

/**
 * Build a scoped offline shell service worker for either root (./dist/assets/)
 * or dist (./assets/) entry paths, excluding external and personal requests.
 */
function buildServiceWorker(assetPrefix) {
  const precacheUrls = [
    './',
    './index.html',
    ...assetFiles.map((file) => `${assetPrefix}${file}`),
  ];

  return `/* Love Typography offline shell worker (${version}) */
const CACHE_NAME = 'love-typography-shell-${version}';
const CACHE_PREFIX = 'love-typography-shell-';
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};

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
`;
}

writeFileSync('sw.js', buildServiceWorker('./dist/assets/'));
writeFileSync(join('dist', 'sw.js'), buildServiceWorker('./assets/'));
