import {
  cacheablePresentation,
  PRESENTATION_CACHE,
  STATIC_SHELL,
} from './shared/pwa-cache-policy.ts';
interface LifetimeEvent {
  waitUntil(work: Promise<unknown>): void;
}
interface RequestEvent extends LifetimeEvent {
  request: Request;
  respondWith(response: Promise<Response>): void;
}
declare const self: {
  location: { origin: string };
  addEventListener(type: 'install' | 'activate', callback: (event: LifetimeEvent) => void): void;
  addEventListener(type: 'fetch', callback: (event: RequestEvent) => void): void;
};
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PRESENTATION_CACHE).then(async (cache) => {
      for (const path of STATIC_SHELL) {
        const response = await fetch(new URL(path, self.location.origin), {
          credentials: 'same-origin',
          cache: 'no-store',
          redirect: 'error',
        });
        if (!response.ok) throw new Error('Presentation resources unavailable.');
        await cache.put(path, response);
      }
    }),
  );
});
self.addEventListener('fetch', (event) => {
  if (!cacheablePresentation(event.request, self.location.origin)) return;
  event.respondWith(
    (async () => {
      let cache: Cache;
      try {
        // The current page may remain controlled after unregister(). Only install
        // should create the cache, otherwise the next request undoes explicit removal.
        if (!(await caches.has(PRESENTATION_CACHE))) {
          return fetch(event.request, { credentials: 'same-origin', cache: 'no-store' });
        }
        cache = await caches.open(PRESENTATION_CACHE);
      } catch {
        return fetch(event.request, { credentials: 'same-origin', cache: 'no-store' });
      }
      try {
        const response = await fetch(event.request, {
          credentials: 'same-origin',
          cache: 'no-store',
          redirect: 'error',
        });
        if (response.ok) {
          try {
            await cache.put(event.request.url, response.clone());
          } catch {
            /* Cache quota/storage failure must not discard a valid online response. */
          }
        }
        return response;
      } catch {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        if (new URL(event.request.url).pathname === '/') {
          const index = await cache.match('/index.html');
          if (index) return index;
        }
        return new Response('离线时该静态资源尚未准备。请恢复网络并刷新。', {
          status: 503,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
    })(),
  );
});
