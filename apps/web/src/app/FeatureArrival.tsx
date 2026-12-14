import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../shared/i18n.tsx';
import { conversationTargets, destinations } from './feature-directory.ts';
import type { FeatureLink } from './feature-directory.ts';
import type { MessageKey } from '../shared/messages.ts';

/** Locate a real control after lazy loading without dispatching clicks or changing values, grants or drafts. */
export function FeatureArrival({
  item,
  onDone,
}: {
  item: FeatureLink;
  onDone: () => void;
}): ReactNode {
  const t = useI18n();
  const done = useRef(onDone);
  done.current = onDone;
  const [status, setStatus] = useState<MessageKey>('正在定位功能…');
  useEffect(() => {
    const target = item.target;
    const destination = destinations[target];
    let landed: HTMLElement | null = null;
    let previous: string | null = null;
    const observer = new MutationObserver(locate);
    const finish = (): void => done.current();
    const expired = window.setTimeout(() => {
      observer.disconnect();
      setStatus('此入口暂时不可用，请检查工作区加载状态后重试。');
    }, 8000);
    function locate(): void {
      const root =
        destination.view === 'settings' || destination.view === 'search'
          ? document.querySelector('dialog[open]')
          : document.querySelector('main');
      if (!root || landed) return;
      let element = root.querySelector<HTMLElement>('[data-feature-target="' + target + '"]');
      let hint: MessageKey = item.hint ?? destination.hint;
      if (!element && conversationTargets.has(target)) {
        element = root.querySelector<HTMLElement>('[data-feature-target="conversations"]');
        hint = '请先选择会话。没有会话时可以新建。';
      }
      if (!element) return;
      if (element.matches(':disabled')) {
        element =
          root.querySelector<HTMLElement>('[data-feature-target="conversations"]') ??
          document.getElementById('main');
        hint = '当前操作仍在进行，结束后再试。';
      }
      if (!element) return;
      observer.disconnect();
      window.clearTimeout(expired);
      // Only open inactive disclosure ancestors. Never activate buttons, including a summary itself.
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (
          parent instanceof HTMLDetailsElement &&
          parent.querySelector(':scope > summary') !== element
        )
          parent.open = true;
      }
      setStatus(hint);
      landed = element;
      previous = element.getAttribute('aria-describedby');
      element.setAttribute(
        'aria-describedby',
        [previous, 'feature-arrival'].filter(Boolean).join(' '),
      );
      element.setAttribute('data-feature-focused', item.id);
      element.focus({ preventScroll: true });
      element.scrollIntoView({ block: 'center', inline: 'nearest' });
      if (document.activeElement !== element)
        setStatus('此入口暂时不可用，请检查工作区加载状态后重试。');
    }
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open'],
    });
    locate();
    // Inline modal help participates in layout. Removing it on pointerdown moves the
    // intended control between press and release. Keep it until the dialog closes.
    if (destination.view !== 'settings' && destination.view !== 'search') {
      document.addEventListener('pointerdown', finish, true);
      document.addEventListener('keydown', finish, true);
    }
    return () => {
      document.removeEventListener('pointerdown', finish, true);
      document.removeEventListener('keydown', finish, true);
      window.clearTimeout(expired);
      observer.disconnect();
      if (landed) {
        landed.removeAttribute('data-feature-focused');
        if (previous === null) landed.removeAttribute('aria-describedby');
        else landed.setAttribute('aria-describedby', previous);
      }
    };
  }, [item]);
  return (
    <p id="feature-arrival" className="feature-arrival" role="status" aria-atomic="true">
      <strong>{t(item.name)}</strong> {t(status)}
    </p>
  );
}
