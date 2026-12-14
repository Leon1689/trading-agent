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
/** Only this app's exact root worker and named static cache may be changed. */
export async function enablePresentation(workers: Workers, origin: string): Promise<void> {
  const previous = await workers.getRegistration('/');
  if (previous && !owned(previous, origin))
    throw new Error('当前地址已有其他离线服务，已保留其注册。请使用独立应用地址。');
  await workers.register('/service-worker.js', { type: 'classic', scope: '/' });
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
