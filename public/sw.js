/* LCP Ticket Sheet Formatter - offline service worker.
 * Change VERSION when you ship a new build to drop the old cache.
 * The app shell is cached on install. Hashed build files are cached on first use.
 */
const VERSION = 'lcp-formatter-v7';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

// Cache the app shell, then read index.html to find and cache the hashed JS/CSS build files.
async function precache() {
  const cache = await caches.open(VERSION);
  await cache.addAll(APP_SHELL);
  try {
    const response = await fetch('./index.html', { cache: 'reload' });
    const html = await response.text();
    const pattern = /(?:src|href)="([^"]+)"/g;
    const urls = new Set();
    let match;
    while ((match = pattern.exec(html)) !== null) {
      const url = new URL(match[1], self.registration.scope);
      if (url.origin === self.location.origin && /\.(?:js|css|png|svg|json)$/.test(url.pathname)) {
        urls.add(url.href);
      }
    }
    await Promise.all(Array.from(urls).map((url) => cache.add(url).catch(() => null)));
  } catch (error) {
    // The app shell is still cached. Build files get cached on first use.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Never cache cross-origin requests.
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() =>
          caches
            .match('./index.html')
            .then((cached) => cached || caches.match('./'))
            .then((cached) => cached || Response.error())
        )
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached || Response.error());
      return cached || network;
    })
  );
});
