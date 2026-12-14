import { PRESENTATION_CACHE } from './pwa-cache-policy.ts';

type Workers = Pick<ServiceWorkerContainer, 'getRegistration' | 'register'>;
function owned(registration: ServiceWorkerRegistration, origin: string): boolean {
  const expected = new URL('/service-worker.js', origin).href;
  const workers = [registration.active, registration.waiting, registration.installing].filter(
    Boolean,
  );
  return (
    registration.scope === new URL('/', origin).href &&
    workers.length > 0 &&
    workers.every((worker) => worker?.scriptURL === expected)
  );
}
// register() can resolve before the authenticated shell fetches succeed. An update
// may then wait for older tabs to close, so installation is the relevant boundary.
function waitForInstallation(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve, reject) => {
    function finish(success: boolean): void {
      worker.removeEventListener('statechange', check);
      clearTimeout(timeout);
      if (success) resolve();
      else reject(new Error('Presentation worker installation failed.'));
    }
    function check(): void {
      if (worker.state === 'redundant') finish(false);
      else if (['installed', 'activating', 'activated'].includes(worker.state)) finish(true);
    }
    const timeout = setTimeout(() => finish(false), 30000);
    worker.addEventListener('statechange', check);
    check();
  });
}
/** Only this app's exact root worker and named static cache may be changed. */
export async function enablePresentation(workers: Workers, origin: string): Promise<void> {
  const previous = await workers.getRegistration('/');
  if (previous && !owned(previous, origin))
    throw new Error('当前地址已有其他离线服务，已保留其注册。请使用独立应用地址。');
  const registration = await workers.register('/service-worker.js', {
    type: 'classic',
    scope: '/',
  });
  if (!owned(registration, origin)) throw new Error('Presentation worker unavailable.');
  if (registration.installing) await waitForInstallation(registration.installing);
}
export async function disablePresentation(
  workers: Pick<ServiceWorkerContainer, 'getRegistration'>,
  storage: Pick<CacheStorage, 'delete'>,
  origin: string,
): Promise<void> {
  const registration = await workers.getRegistration('/');
  if (registration && !owned(registration, origin))
    throw new Error('当前地址的离线服务不属于本应用，未注销或清除。');
  if (registration && !(await registration.unregister()))
    throw new Error('未能取消本应用的离线服务，请刷新后重试。');
  await storage.delete(PRESENTATION_CACHE);
}
