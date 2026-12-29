/// <reference lib="webworker" />

const TIER0_CACHE = 'chroniq-tier0-v2';
const TIER0_URLS = ['/', '/index.html', '/isolate.html', '/manifest.webmanifest', '/icon.svg', '/packs/catalog.json'];

const sw = self as unknown as ServiceWorkerGlobalScope;

sw.addEventListener('install', (rawEvent) => {
  const event = rawEvent as ExtendableEvent & {
    addRoutes?: (rules: readonly {
      condition: { urlPattern: string; requestMethod: string };
      source: 'cache' | 'fetch-event';
    }[]) => Promise<void>;
  };

  event.waitUntil(
    (async () => {
      const cache = await caches.open(TIER0_CACHE);
      await cache.addAll(TIER0_URLS).catch(() => {
        // Ignore individual offline misses during dev/preview reloads.
      });

      // Chrome 123+ / Edge 123+ / Safari 27+ Service Worker Static Routing API.
      // Bypasses SW startup latency for Tier 0 shell assets; Firefox uses fetch handler below.
      if (typeof event.addRoutes === 'function') {
        try {
          await event.addRoutes([
            {
              condition: { urlPattern: '/assets/*', requestMethod: 'get' },
              source: 'cache'
            }
          ]);
        } catch {
          // Graceful fallback to standard fetch handler if browser rejects route syntax.
        }
      }

      await sw.skipWaiting();
    })()
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => (key.startsWith('wb-tier0-') || key.startsWith('chroniq-tier0-')) && key !== TIER0_CACHE)
          .map((key) => caches.delete(key))
      );
      await sw.clients.claim();
    })()
  );
});

// Standard fetch handler fallback (Firefox and older browsers).
// Strictly same-origin only; NEVER fetches external URLs or Tier 2 packs automatically.
sw.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== sw.location.origin) return;
  if (url.pathname === '/__isolation_probe__') return;

  const isNetworkFirst =
    req.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html' ||
    url.pathname === '/isolate.html' ||
    url.pathname === '/icon.svg' ||
    url.pathname === '/manifest.webmanifest';

  event.respondWith(
    (async () => {
      if (isNetworkFirst) {
        try {
          const fresh = await fetch(req);
          if (fresh.ok) {
            const cache = await caches.open(TIER0_CACHE);
            await cache.put(req, fresh.clone());
          }
          return fresh;
        } catch {
          const fallback = (await caches.match(req)) ?? (req.mode === 'navigate' ? await caches.match('/index.html') : undefined);
          if (fallback !== undefined) return fallback;
        }
      }

      const cached = await caches.match(req);
      if (cached !== undefined) {
        return cached;
      }
      try {
        const res = await fetch(req);
        if (res.ok && (url.pathname.startsWith('/assets/') || TIER0_URLS.includes(url.pathname))) {
          const cache = await caches.open(TIER0_CACHE);
          await cache.put(req, res.clone());
        }
        return res;
      } catch {
        if (req.mode === 'navigate') {
          const shell = await caches.match('/index.html');
          if (shell !== undefined) return shell;
        }
        return new Response('Offline — asset not yet cached in Tier 0.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })()
  );
});
