/// <reference lib="webworker" />

const TIER0_CACHE = 'chroniq-tier0-v3';
const sw = self as unknown as ServiceWorkerGlobalScope;
const BASE_PATH = new URL('.', sw.location.href).pathname;
const ASSET_PREFIX = `${BASE_PATH}assets/`;
const TIER0_URLS = [
  BASE_PATH,
  `${BASE_PATH}index.html`,
  `${BASE_PATH}isolate.html`,
  `${BASE_PATH}manifest.webmanifest`,
  `${BASE_PATH}icon.svg`,
  `${BASE_PATH}packs/catalog.json`
];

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

      if (typeof event.addRoutes === 'function') {
        try {
          await event.addRoutes([
            {
              condition: { urlPattern: `${ASSET_PREFIX}*`, requestMethod: 'get' },
              source: 'cache'
            }
          ]);
        } catch {
          // Graceful fallback to standard fetch handler.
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

sw.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== sw.location.origin) return;
  if (url.pathname.endsWith('/__isolation_probe__')) return;

  const isNetworkFirst =
    req.mode === 'navigate' ||
    url.pathname === BASE_PATH ||
    url.pathname === `${BASE_PATH}index.html` ||
    url.pathname === `${BASE_PATH}isolate.html` ||
    url.pathname === `${BASE_PATH}icon.svg` ||
    url.pathname === `${BASE_PATH}manifest.webmanifest`;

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
          const fallback =
            (await caches.match(req)) ??
            (req.mode === 'navigate' ? await caches.match(`${BASE_PATH}index.html`) : undefined);
          if (fallback !== undefined) return fallback;
        }
      }

      const cached = await caches.match(req);
      if (cached !== undefined) return cached;

      try {
        const res = await fetch(req);
        if (res.ok && (url.pathname.startsWith(ASSET_PREFIX) || TIER0_URLS.includes(url.pathname))) {
          const cache = await caches.open(TIER0_CACHE);
          await cache.put(req, res.clone());
        }
        return res;
      } catch {
        if (req.mode === 'navigate') {
          const shell = await caches.match(`${BASE_PATH}index.html`);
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
