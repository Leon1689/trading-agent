import { useSyncExternalStore } from 'react';
import type { ApiClient } from '../../shared/api.ts';
import { readDisplayPreference, writeDisplayPreference } from '../../shared/display-preferences.ts';

/** Only observe an explicitly enabled page. Permission queries never prompt or enable delivery. */
export function watchDesktopPage(
  page: EventTarget,
  query: () => Promise<EventTarget>,
  signal: AbortSignal,
  leave: () => void,
  recheck: () => void,
): void {
  page.addEventListener('pagehide', leave, { signal });
  page.addEventListener('focus', recheck, { signal });
  async function observe(): Promise<void> {
    try {
      const permission = await query();
      if (signal.aborted) return;
      permission.addEventListener('change', recheck, { signal });
      recheck();
    } catch {
      // Some browsers support Notification but not Permissions.query for notifications.
      // Focus, feed reads and notification events still check the current grant.
    }
  }
  void observe();
}

/** A peer may hide private notices, but only an explicit choice here can reveal them. */
export function watchNotificationPrivacy(
  page: EventTarget,
  hide: () => void,
  storage?: Pick<Storage, 'getItem'>,
): () => void {
  const controller = new AbortController();
  const check = (): void => {
    if (readDisplayPreference('notificationsHidden', false, storage)) hide();
  };
  for (const event of ['storage', 'focus', 'pageshow']) {
    page.addEventListener(event, check, { signal: controller.signal });
  }
  check();
  return () => controller.abort();
}

interface PrivacyState {
  hidden: boolean;
  preferenceFailed: boolean;
}
interface PrivacyStore {
  snapshot(): PrivacyState;
  setHidden(hidden: boolean): void;
  subscribe(listener: () => void, page?: EventTarget): () => void;
}
/** Inbox and search share the same display choice even when browser storage is unavailable. */
export function createNotificationPrivacy(
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): PrivacyStore {
  let state = {
    hidden: readDisplayPreference('notificationsHidden', false, storage),
    preferenceFailed: false,
  };
  const listeners = new Set<() => void>();
  function update(hidden: boolean, preferenceFailed: boolean): void {
    if (state.hidden === hidden && state.preferenceFailed === preferenceFailed) return;
    state = { hidden, preferenceFailed };
    for (const listener of listeners) listener();
  }
  let release: (() => void) | undefined;
  return {
    snapshot: () => state,
    setHidden: (hidden: boolean) =>
      update(hidden, !writeDisplayPreference('notificationsHidden', hidden, storage)),
    subscribe(listener: () => void, page: EventTarget = window): () => void {
      listeners.add(listener);
      if (!release) release = watchNotificationPrivacy(page, () => update(true, false), storage);
      return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        release?.();
        release = undefined;
      };
    },
  };
}

const privacyByClient = new WeakMap<ApiClient, PrivacyStore>();
export function useNotificationPrivacy(
  client: ApiClient,
): PrivacyState & Pick<PrivacyStore, 'setHidden'> {
  let privacy = privacyByClient.get(client);
  if (!privacy) {
    privacy = createNotificationPrivacy();
    privacyByClient.set(client, privacy);
  }
  const state = useSyncExternalStore(privacy.subscribe, privacy.snapshot, privacy.snapshot);
  return { ...state, setHidden: privacy.setHidden };
}
