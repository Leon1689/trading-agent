import { useState, useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';

/** Per-chat text only, kept in this mounted account view. No durable copy or model access. */
export function useChatDraft(
  id: string | null,
): [string, Dispatch<SetStateAction<string>>, (id: string | null, text: string) => void] {
  const [drafts, update] = useState<Map<string | null, string>>(() => new Map());
  const save = useCallback(
    (key: string | null, value: SetStateAction<string>): void =>
      update((previous) => {
        const text = typeof value === 'function' ? value(previous.get(key) ?? '') : value;
        if ((previous.get(key) ?? '') === text) return previous;
        const next = new Map(previous);
        if (text) next.set(key, text);
        else next.delete(key);
        return next;
      }),
    [],
  );
  return [drafts.get(id) ?? '', (v) => save(id, v), save];
}
