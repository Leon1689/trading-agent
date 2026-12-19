// A local row represents a push event, not a desktop item, permission or delivery receipt.
export type PhoneAlert = { id: string; at: number; read: boolean };
export type HistoryChange =
  { type: 'received'; item: PhoneAlert } | { type: 'read' | 'clear'; ids: readonly string[] };
export const alertLimit = 50;
export const alertChange = 'phone-alerts-changed';
export const alertOpen = 'open-phone-alerts';
export const alertBody = '有一条新提醒，请打开电脑上的收件箱查看。';

export function isAlertId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)
  );
}

function isRow(value: unknown): value is PhoneAlert {
  if (!value || typeof value !== 'object') return false;
  return (
    Object.keys(value).length === 3 &&
    'id' in value &&
    isAlertId(value.id) &&
    'at' in value &&
    typeof value.at === 'number' &&
    Number.isSafeInteger(value.at) &&
    value.at > 0 &&
    value.at <= 8640000000000000 &&
    'read' in value &&
    typeof value.read === 'boolean'
  );
}

// Apply to the last committed value, never to a stale copy from the view.
// A push arriving during a clear/read-all confirmation stays unread.
export function applyChange(value: unknown, change?: HistoryChange): PhoneAlert[] {
  const current = Array.isArray(value) ? value.filter(isRow).slice(0, alertLimit) : [];
  if (!change) return current;
  if (change.type === 'received') {
    if (!isRow(change.item) || current.some((row) => row.id === change.item.id)) return current;
    return [change.item, ...current].sort((a, b) => b.at - a.at).slice(0, alertLimit);
  }
  const selected = new Set(change.ids);
  if (change.type === 'clear') return current.filter((row) => !selected.has(row.id));
  return current.map((row) => (selected.has(row.id) ? { ...row, read: true } : row));
}

// Both the worker and the app use the same scope and one short transaction.
// A blocked database must never delay displaying a system notification.
export function phoneHistory(change?: HistoryChange): Promise<PhoneAlert[]> {
  return new Promise((resolve, reject) => {
    const scope = new URL('./', location.href).pathname;
    const request = indexedDB.open('trading-agent:phone-alerts:' + scope, 1);
    let active = true;
    let transaction: IDBTransaction | undefined;
    const fail = (): void => {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      reject(Error('PHONE_HISTORY_UNAVAILABLE'));
    };
    const timer = setTimeout(() => {
      fail();
      try {
        transaction?.abort();
      } catch {
        /* The transaction already finished. */
      }
    }, 3500);
    request.onerror = fail;
    request.onblocked = fail;
    request.onupgradeneeded = () => {
      if (!active) {
        request.transaction?.abort();
        return;
      }
      request.result.createObjectStore('alerts');
    };
    request.onsuccess = () => {
      const db = request.result;
      if (!active) {
        db.close();
        return;
      }
      try {
        const tx = db.transaction('alerts', change ? 'readwrite' : 'readonly');
        transaction = tx;
        tx.onabort = fail;
        tx.onerror = fail;
        const store = tx.objectStore('alerts');
        const read = store.get('recent');
        let next: PhoneAlert[] = [];
        read.onsuccess = () => {
          next = applyChange(read.result, change);
          if (change) store.put(next, 'recent');
        };
        tx.oncomplete = () => {
          if (!active) return;
          active = false;
          clearTimeout(timer);
          resolve(next);
        };
      } catch {
        fail();
      } finally {
        db.close();
      }
    };
  });
}
