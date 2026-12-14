import type { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { z } from 'zod';
type CredentialStore = NonNullable<
  NonNullable<Parameters<typeof ModelRuntime.create>[0]>['credentials']
>;
type Credential = NonNullable<Awaited<ReturnType<CredentialStore['read']>>>;
const credential = z.union([
  z.strictObject({
    type: z.literal('api_key'),
    key: z.string().optional(),
    env: z.record(z.string(), z.string()).optional(),
  }),
  z.looseObject({
    type: z.literal('oauth'),
    refresh: z.string(),
    access: z.string(),
    expires: z.number().finite(),
  }),
]);
/** App-owned memory only. Modifications and logout serialize per provider, with no file store. */
export function memoryCredentials(provider: string, key: string): CredentialStore {
  z.string().min(1).parse(provider);
  z.string().min(1).parse(key);
  const values = new Map<string, Credential>([[provider, { type: 'api_key', key }]]);
  const pending = new Map<string, Promise<unknown>>();
  const copy = (value: Credential | undefined): Credential | undefined =>
    value === undefined ? undefined : credential.parse(structuredClone(value));
  function serialized<T>(id: string, run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const previous = pending.get(id) ?? Promise.resolve();
    const task = previous.catch(() => undefined).then(run);
    pending.set(id, task);
    const cleanup = (): void => {
      if (pending.get(id) === task) pending.delete(id);
    };
    void task.then(cleanup, cleanup);
    if (!signal) return task;
    // Cancel the caller's wait without releasing the active provider's mutation queue.
    return new Promise((resolve, reject) => {
      const abort = (): void => {
        signal.removeEventListener('abort', abort);
        reject(signal.reason);
      };
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      void task.then(
        (value) => {
          signal.removeEventListener('abort', abort);
          resolve(value);
        },
        (error) => {
          signal.removeEventListener('abort', abort);
          reject(error);
        },
      );
    });
  }
  return {
    read: async (id, options) => {
      options?.signal?.throwIfAborted();
      return copy(values.get(id));
    },
    list: async (options) => {
      options?.signal?.throwIfAborted();
      return [...values].map(([providerId, value]) => ({ providerId, type: value.type }));
    },
    modify: (id, fn, options) =>
      serialized(
        id,
        async () => {
          options?.signal?.throwIfAborted();
          const value = await fn(copy(values.get(id)));
          options?.signal?.throwIfAborted();
          if (value !== undefined) values.set(id, credential.parse(structuredClone(value)));
          return copy(values.get(id));
        },
        options?.signal,
      ),
    delete: (id, options) =>
      serialized(
        id,
        async () => {
          options?.signal?.throwIfAborted();
          values.delete(id);
        },
        options?.signal,
      ),
  };
}
