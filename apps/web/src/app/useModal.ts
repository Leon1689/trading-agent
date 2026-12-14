import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

/** Close before React removes the dialog. Native focus restoration then works for Escape,
 * the close button and the settings and search dialogs opened from the feature list. */
export function useModal(): RefObject<HTMLDialogElement | null> {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const opener = document.activeElement;
    el.showModal();
    return () => {
      if (el.open) el.close();
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        opener !== document.body &&
        !document.querySelector('dialog[open]')
      )
        opener.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}
