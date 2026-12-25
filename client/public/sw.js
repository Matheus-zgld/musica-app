const CACHE_NAME = 'musica-p3-v26';

const PRECACHE_URLS = [
  '/',
  '/?app=musica',
  '/index.html',
  '/manifest.webmanifest?v=musica4',
  '/fonts/fonts.css',
  '/assets/p3/fundo.jpg',
  '/assets/p3/fundo-clean.jpg',
  '/assets/p3/train.jpg',
  '/assets/p3/cutin.jpg',
  '/assets/p3/title.jpg',
  '/assets/p3/allout.jpg',
  '/assets/p3/menu.jpg',
  '/assets/p3/menu-p3.jpg',
  '/icons/icon-192.png?v=mlogo5',
  '/icons/icon-512.png?v=mlogo5',
  '/icons/icon-maskable-192.png?v=mlogo5',
  '/icons/icon-maskable-512.png?v=mlogo5',
  '/icons/apple-touch-icon.png?v=mlogo5',
  '/icons/favicon-32.png?v=mlogo5',
  /*__AUTO_PRECACHE__*/
];

function fetchWithTimeout(request, ms = 2500) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(request, { cache: 'no-cache' })
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        PRECACHE_URLS.map(async (url) => {
          try {
            const res = await fetch(url, { cache: 'no-cache' });
            if (res && res.ok) await cache.put(url, res);
          } catch {
            // ignore individual precache misses in dev
          }
        })
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) return;
  if (url.origin !== self.location.origin) return;

  // Navigation & app shell (HTML / JS / CSS): Network-First with fast 2.5s timeout
  // so when PC is OFF or phone is offline, cached app boots instantaneously!
  const isAppShell =
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.webmanifest');

  if (isAppShell) {
    event.respondWith(
      fetchWithTimeout(request, 2500)
        .then((res) => {
          // Treat 502/503/504/4xx (e.g. Tailscale 502 when PC is off or server stopped) as offline -> fall back to cache!
          if (!res || !res.ok) {
            throw new Error(`HTTP ${res ? res.status : 0}`);
          }
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, clone));
          return res;
        })
        .catch(() =>
          caches
            .match(request, { ignoreSearch: request.mode === 'navigate' })
            .then((r) =>
              r ||
              (request.mode === 'navigate'
                ? caches.match('/index.html').then((idx) => idx || caches.match('/'))
                : undefined)
            )
        )
    );
    return;
  }

  // Heavy static media (fonts, Persona 3 images, icons): Cache-First for instant 0ms offline boot!
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(request, clone));
          }
          return res;
        })
        .catch(() => caches.match(request, { ignoreSearch: true }));
    })
  );
});
