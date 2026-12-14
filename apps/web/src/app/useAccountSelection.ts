import { useCallback, useEffect, useRef, useState } from 'react';
import { AccountSelectionSchema } from '../../../../packages/contracts/src/account-selection.ts';
import type { AccountSelection } from '../../../../packages/contracts/src/account-selection.ts';
import type { ApiClient } from '../shared/api.ts';

export interface AccountSelectionControl {
  selection: AccountSelection | null;
  busy: boolean;
  error: unknown;
  select(accountId: string): Promise<void>;
  refresh(): Promise<void>;
}

/** Re-read on focus/reconnect; never optimistically display an unacknowledged account. */
export function useAccountSelection(client: ApiClient, enabled: boolean): AccountSelectionControl {
  const [selection, setSelection] = useState<AccountSelection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const generation = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const changing = useRef(false);
  const hasSelection = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const refresh = useCallback(async () => {
    if (!enabled || changing.current) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const ticket = ++generation.current;
    setBusy(!hasSelection.current);
    try {
      const current = await client.get(
        '/api/session/account-selection',
        AccountSelectionSchema,
        controller.signal,
      );
      if (ticket === generation.current && !controller.signal.aborted) {
        hasSelection.current = true;
        setSelection(current);
        setError(null);
      }
    } catch (failure) {
      if (ticket === generation.current && !controller.signal.aborted) {
        hasSelection.current = false;
        setSelection(null);
        setError(failure);
      }
    } finally {
      if (ticket === generation.current && !controller.signal.aborted) setBusy(false);
    }
  }, [client, enabled]);
  useEffect(() => {
    if (!enabled) {
      hasSelection.current = false;
      setSelection(null);
      setBusy(false);
    }
    void refresh();
    const onFocus = (): void => {
      void refresh();
    };
    const onVisible = (): void => {
      if (!document.hidden) void refresh();
    };
    if (enabled && typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel('trading-agent-account-selection');
      channel.current.onmessage = onFocus;
    }
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    return () => {
      ++generation.current;
      pending.current?.abort();
      channel.current?.close();
      channel.current = null;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
    };
  }, [refresh, enabled]);
  async function select(accountId: string): Promise<void> {
    if (!enabled || busy || !selection || changing.current) return;
    changing.current = true;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const ticket = ++generation.current;
    setBusy(true);
    setError(null);
    try {
      const current = await client.write(
        '/api/session/account-selection',
        {
          revision: selection.revision,
          accountId: accountId || null,
        },
        AccountSelectionSchema,
        'POST',
        controller.signal,
      );
      if (ticket === generation.current && !controller.signal.aborted) {
        hasSelection.current = true;
        setSelection(current);
        // No account identity or authority travels through this advisory channel.
        channel.current?.postMessage({ type: 'account-selection-changed' });
      }
    } catch (failure) {
      if (ticket === generation.current && !controller.signal.aborted) {
        hasSelection.current = false;
        setSelection(null);
        setError(failure);
      }
    } finally {
      changing.current = false;
      if (ticket === generation.current && !controller.signal.aborted) setBusy(false);
    }
  }
  return { selection: enabled ? selection : null, busy, error, select, refresh };
}
