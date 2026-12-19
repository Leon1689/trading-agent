interface Lifetime {
  waitUntil(p: Promise<unknown>): void;
}
declare const self: {
  location: Location;
  registration: ServiceWorkerRegistration;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void>; openWindow(url: string): Promise<unknown> };
  addEventListener(
    type: 'install' | 'activate' | 'push',
    callback: (event: Lifetime) => void,
  ): void;
  addEventListener(
    type: 'notificationclick',
    callback: (event: Lifetime & { notification: Notification }) => void,
  ): void;
  addEventListener(
    type: 'fetch',
    callback: (event: { request: Request; respondWith(response: Promise<Response>): void }) => void,
  ): void;
};
declare const MOBILE_REVISION: string;
declare const MOBILE_ASSETS: string[];
declare const MOBILE_SHA256: string[];
declare const MOBILE_PUBLIC: boolean;
const base = new URL('./', self.location.href);
const cachePrefix = 'trading-agent-mobile:' + base.pathname + ':';
const version = cachePrefix + MOBILE_REVISION;
const allowed = new Set(MOBILE_ASSETS.map((p) => new URL(p, base).href));
const home = new URL('index.html', base).href;
const pairing = new URL('?pair=1', base).href;

// Different CDN edges can temporarily serve files from different releases.
// Keep the previous offline app in control until this entire bundle agrees.
async function verify(store: Cache, url: string, index: number): Promise<void> {
  const response = await store.match(url);
  if (!response?.ok) throw Error('MISSING_ASSET');
  const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
  const actual = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );
  if (actual !== MOBILE_SHA256[index]) throw Error('INCONSISTENT_RELEASE');
}
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async (): Promise<void> => {
      const store = await caches.open(version);
      try {
        const urls = [...allowed];
        await store.addAll(
          urls.map(
            (url) => new Request(url, { cache: 'reload', redirect: 'error', credentials: 'omit' }),
          ),
        );
        await Promise.all(urls.map((url, i) => verify(store, url, i)));
      } catch {
        await caches.delete(version);
        throw Error('MOBILE_RELEASE_INCOMPLETE');
      }
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async (): Promise<void> => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((k) => k.startsWith(cachePrefix) && k !== version)
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const r = event.request;
  if (r.method !== 'GET') return;
  const address = new URL(r.url);
  address.hash = '';
  const camera = MOBILE_PUBLIC && r.mode === 'navigate' && address.href === pairing;
  const url = address.href === base.href || camera ? home : address.href;
  if (!allowed.has(url)) return;
  event.respondWith(
    (async (): Promise<Response> => {
      const store = await caches.open(version);
      // The public camera route has no server data. Use only the verified shell.
      return (await store.match(url)) ?? fetch(r);
    })(),
  );
});
// Ignore all payload text, links and identifiers. A receipt never marks a notice as read.
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('trading agent', {
      body: '有一条新提醒，请打开电脑上的收件箱查看。',
      icon: new URL('icon-192.png', base).href,
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(base.href));
});
export {};
