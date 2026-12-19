import { alertBody, alertChange, alertOpen, isAlertId, phoneHistory } from './alert-history.ts';

interface PhoneWindow {
  url: string;
  focus(): Promise<PhoneWindow>;
  postMessage(message: unknown): void;
}
interface Lifetime {
  waitUntil(p: Promise<unknown>): void;
}
declare const self: {
  location: Location;
  registration: ServiceWorkerRegistration;
  skipWaiting(): Promise<void>;
  clients: {
    claim(): Promise<void>;
    matchAll(options: { type: 'window' }): Promise<PhoneWindow[]>;
    openWindow(url: string): Promise<PhoneWindow | null>;
  };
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
function historyAddress(id: unknown): string {
  return new URL(isAlertId(id) ? '#alerts/' + id : '#alerts', base).href;
}
async function phoneWindows(): Promise<PhoneWindow[]> {
  const windows = await self.clients.matchAll({ type: 'window' });
  return windows.filter((client) => {
    const address = new URL(client.url);
    return (
      address.origin === base.origin &&
      (address.pathname === base.pathname || address.pathname === base.pathname + 'index.html')
    );
  });
}
async function recordPush(id: string, at: number): Promise<void> {
  let stored = true;
  try {
    await phoneHistory({ type: 'received', item: { id, at, read: false } });
  } catch {
    stored = false;
  }
  // Sending only an invalidation keeps each page responsible for its local view.
  for (const client of await phoneWindows()) {
    client.postMessage({ type: alertChange, stored });
  }
}

// Ignore the whole remote payload. The push and local history contain no account,
// desktop notice ID, title, link, order, pairing material or research data.
self.addEventListener('push', (event) => {
  const id = crypto.randomUUID();
  const options = {
    body: alertBody,
    icon: new URL('icon-192.png', base).href,
    data: { id },
    // Supporting user agents can navigate even without a notificationclick callback.
    navigate: historyAddress(id),
  };
  event.waitUntil(self.registration.showNotification('trading agent', options));
  event.waitUntil(recordPush(id, Date.now()).catch(() => undefined));
});
async function openHistory(notification: Notification): Promise<void> {
  const data: unknown = notification.data;
  const id =
    data && typeof data === 'object' && 'id' in data && isAlertId(data.id) ? data.id : null;
  try {
    const [current] = await phoneWindows();
    if (current) {
      const focused = await current.focus();
      focused.postMessage({ type: alertOpen, id });
      notification.close();
      return;
    }
  } catch {
    /* The existing window may have been evicted. */
  }
  const opened = await self.clients.openWindow(historyAddress(id));
  if (opened) notification.close();
}
self.addEventListener('notificationclick', (event) => {
  event.waitUntil(openHistory(event.notification));
});
