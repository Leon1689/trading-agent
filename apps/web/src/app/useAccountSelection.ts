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
  const changedDuringWrite = useRef(false);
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
    // The broadcast invalidates only. A read from this session is the sole
    // authority, including when a concurrent POST is still on the way back.
    const invalidate = (event: MessageEvent<unknown>): void => {
      if (
        !event.data ||
        typeof event.data !== 'object' ||
        !('type' in event.data) ||
        event.data.type !== 'account-selection-changed'
      )
        return;
      hasSelection.current = false;
      setSelection(null);
      setBusy(true);
      if (changing.current) {
        changedDuringWrite.current = true;
        return;
      }
      void refresh();
    };
    if (enabled && typeof BroadcastChannel !== 'undefined') {
      try {
        channel.current = new BroadcastChannel('trading-agent-account-selection');
        channel.current.onmessage = invalidate;
      } catch {
        // Restricted browser. Focus and reconnect still check with the server.
        channel.current = null;
      }
    }
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    return () => {
      ++generation.current;
      changing.current = false;
      changedDuringWrite.current = false;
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
    changedDuringWrite.current = false;
    hasSelection.current = false;
    setSelection(null);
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
        if (
          current.accountId !== (accountId || null) ||
          current.revision !==
            selection.revision + (current.accountId === selection.accountId ? 0 : 1)
        ) {
          changedDuringWrite.current = true;
        }
        if (!changedDuringWrite.current) {
          hasSelection.current = true;
          setSelection(current);
        }
      }
    } catch (failure) {
      if (ticket === generation.current && !controller.signal.aborted) {
        hasSelection.current = false;
        setSelection(null);
        setError(failure);
      }
    } finally {
      if (ticket === generation.current && !controller.signal.aborted) {
        changing.current = false;
        // The server may have accepted a write even if its acknowledgement was lost.
        // Never send an ID, a grant, or a response between pages.
        try {
          channel.current?.postMessage({ type: 'account-selection-changed' });
        } catch {
          /* The server's binding and revision checks still apply. */
        }
        if (changedDuringWrite.current) {
          changedDuringWrite.current = false;
          await refresh();
        } else setBusy(false);
      }
    }
  }
  return { selection: enabled ? selection : null, busy, error, select, refresh };
}
