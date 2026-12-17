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
const base = new URL('./', self.location.href);
const cachePrefix = 'trading-agent-mobile:' + base.pathname + ':';
const version = cachePrefix + MOBILE_REVISION;
const allowed = new Set(MOBILE_ASSETS.map((p) => new URL(p, base).href));
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async (): Promise<void> => {
      const store = await caches.open(version);
      await store.addAll(
        [...allowed].map(
          (url) => new Request(url, { cache: 'reload', redirect: 'error', credentials: 'omit' }),
        ),
      );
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
  const url = r.url === base.href ? new URL('index.html', base).href : r.url;
  if (r.method !== 'GET' || !allowed.has(url)) return;
  event.respondWith(
    (async (): Promise<Response> => {
      const store = await caches.open(version);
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
