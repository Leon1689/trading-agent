import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import type { Language } from '../../../../packages/contracts/src/language.ts';
import { useI18n } from '../shared/i18n.tsx';
import { MobilePush } from './MobilePush.tsx';
import { PhoneHistory, takeAlertLink, useAlertHistory } from './PhoneHistory.tsx';
import { readInvitation, takeInvitation, type PairEntry } from '../shared/phone-link.ts';

type Shell = { standalone: boolean; registration: ServiceWorkerRegistration | null };
export function useShell(): Shell {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    Reflect.get(navigator, 'standalone') === true;
  // Mobile keyboards may cover part of the layout viewport. Leave pinch zoom alone.
  useEffect(() => {
    const view = window.visualViewport;
    const node = document.getElementById('root');
    if (!view || !node) return;
    const resize = (): void => {
      if (view.scale === 1 && view.height > 0 && view.height < window.innerHeight) {
        node.style.setProperty('--phone-height', Math.floor(view.height) + 'px');
      } else node.style.removeProperty('--phone-height');
    };
    resize();
    view.addEventListener('resize', resize);
    return () => {
      view.removeEventListener('resize', resize);
      node.style.removeProperty('--phone-height');
    };
  }, []);
  useEffect(() => {
    let alive = true;
    const base = new URL('./', location.href);
    if (window.isSecureContext && 'serviceWorker' in navigator)
      void navigator.serviceWorker
        .register(new URL('mobile-worker.js', base), { scope: base.href, updateViaCache: 'none' })
        .then(async () => {
          const worker = await navigator.serviceWorker.ready;
          if (
            alive &&
            worker.scope === base.href &&
            worker.active?.scriptURL === new URL('mobile-worker.js', base).href
          )
            setRegistration(worker);
        })
        .catch(() => {
          if (alive) setRegistration(null);
        });
    return () => {
      alive = false;
    };
  }, []);
  return { standalone, registration };
}

const strokes = {
  bell: 'M18 9a6 6 0 0 0-12 0c0 5-2.2 5.6-2.2 7a1 1 0 0 0 1 1h14.4a1 1 0 0 0 1-1C20.2 14.6 18 14 18 9ZM10 20a2.6 2.6 0 0 0 4 0',
  more: 'M3.5 7.5h17M3.5 15h11',
  sample: 'M4 4h16v13H9l-5 4V4Zm6 4 5 2.5L10 13V8Z',
  return: 'M10 5l-7 7 7 7M3 12h18',
  close: 'm6 6 12 12M6 18 18 6',
  arrow: 'M12 20V4M5.5 10.5 12 4l6.5 6.5',
  copy: 'M9 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 16V5a2 2 0 0 1 2-2h9',
  report:
    'M4 18V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2ZM8 15v-3M12 15V8M16 15v-5',
  news: 'M5 4h12v14a2 2 0 0 0 4 0V8h-4M5 4v14a2 2 0 0 0 2 2h12M8 8h6M8 12h6M8 16h3',
  cost: 'M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0ZM12 6v12M15 8.5h-4a1.75 1.75 0 0 0 0 3.5h2a1.75 1.75 0 0 1 0 3.5H9',
  check: 'm5 12 4 4L19 6',
};
export function SymbolIcon({ name }: { name: keyof typeof strokes }): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'more' ? 2 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      width="23"
      height="23"
      aria-hidden="true"
    >
      <path d={strokes[name]} />
    </svg>
  );
}

interface Bar {
  exchange?: import('./MobilePush.tsx').AlertHandoff;
  relay?: import('./MobilePush.tsx').ReceiptRelay;
  lang: Language;
  change: (language: Language) => void;
  shell: Shell;
  children?: ReactNode;
  onOverlay?: (open: boolean) => void;
}
export function PhoneBar({
  lang,
  change,
  shell,
  children,
  onOverlay,
  exchange,
  relay,
}: Bar): ReactNode {
  const t = useI18n();
  const [panel, setPanel] = useState<'alerts' | 'history' | 'menu' | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [entry, setEntry] = useState<PairEntry | null>(null);
  const [opened, setOpened] = useState({ id: '', revision: 0 });
  const openHistory = useCallback(
    (id: string): void => {
      setOpened((prev) => ({ id, revision: prev.revision + 1 }));
      setEntry(null);
      setPanel('history');
      onOverlay?.(true);
      if (dialog.current && !dialog.current.open) dialog.current.showModal();
    },
    [onOverlay],
  );
  const alerts = useAlertHistory(openHistory);
  const unread = alerts.failed ? 0 : (alerts.rows?.filter((row) => !row.read).length ?? 0);
  useEffect(() => {
    if (panel === 'history') alerts.update();
  }, [panel, opened, alerts.update]);
  useEffect(() => {
    let revision = 0;
    async function receive(): Promise<void> {
      const current = ++revision;
      let ticket: PairEntry = 'invalid';
      try {
        const alert = takeAlertLink();
        if (alert !== null) {
          openHistory(alert);
          return;
        }
        const raw = takeInvitation(!!exchange);
        if (raw === null || dialog.current?.open) return;
        ticket = await readInvitation(raw, exchange ? location.origin : undefined);
      } catch {
        /* A failed history cleanup or validation must never prefill a code. */
      }
      if (current !== revision || !dialog.current || dialog.current.open) return;
      setEntry(ticket);
      setPanel('alerts');
      onOverlay?.(true);
      dialog.current.showModal();
    }
    const hide = (): void => {
      revision++;
      setEntry(null);
      // MobilePush clears the invitation and cancels pending work. Keep the user's sheet open.
    };
    void receive();
    window.addEventListener('hashchange', receive);
    window.addEventListener('pagehide', hide);
    return () => {
      revision++;
      window.removeEventListener('hashchange', receive);
      window.removeEventListener('pagehide', hide);
    };
  }, [exchange, onOverlay, openHistory]);
  function show(kind: 'alerts' | 'menu'): void {
    setPanel(kind);
    onOverlay?.(true);
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }
  return (
    <>
      <header className="brand">
        <button
          className="symbol"
          type="button"
          aria-label={t('更多选项')}
          onClick={() => show('menu')}
        >
          <SymbolIcon name="more" />
        </button>
        <strong>trading agent</strong>
        <button
          className="symbol history-bell"
          type="button"
          aria-label={t('手机提醒')}
          aria-description={unread ? t('{count} 条未读通知', { count: unread }) : undefined}
          onClick={() => openHistory('')}
        >
          <SymbolIcon name="bell" />
          {unread > 0 && <span aria-hidden="true">{unread}</span>}
        </button>
      </header>
      <dialog
        ref={dialog}
        className={panel === 'history' ? 'phone-sheet history-sheet' : 'phone-sheet'}
        aria-labelledby="sheet-title"
        onClose={() => {
          setEntry(null);
          setPanel(null);
          onOverlay?.(false);
        }}
      >
        <div className="sheet-title">
          {panel === 'alerts' && (
            <button
              type="button"
              className="symbol"
              aria-label={t('返回通知中心')}
              onClick={() => openHistory('')}
            >
              <SymbolIcon name="return" />
            </button>
          )}
          <h2 id="sheet-title">
            {panel === 'history'
              ? t('通知中心')
              : panel === 'alerts'
                ? t('手机提醒')
                : t('更多选项')}
          </h2>
          {panel === 'history' && (
            <button type="button" className="history-action" onClick={() => show('alerts')}>
              {t('配对设置')}
            </button>
          )}
          <button
            type="button"
            className="symbol"
            aria-label={t('关闭')}
            onClick={() => dialog.current?.close()}
          >
            <SymbolIcon name="close" />
          </button>
        </div>
        {panel === 'history' && (
          <PhoneHistory key={opened.revision} state={alerts} highlight={opened.id} />
        )}
        {panel === 'alerts' && (
          <MobilePush {...shell} exchange={exchange} relay={relay} entry={entry} />
        )}
        {panel === 'menu' && (
          <>
            <label>
              {t('语音与语言')}
              <select
                value={lang}
                aria-label="Language"
                onChange={(e) => {
                  const value = e.target.value;
                  if (value === 'zh' || value === 'zh-TW' || value === 'en') change(value);
                }}
              >
                <option value="zh">{t('简体中文')}</option>
                <option value="zh-TW">{t('繁體中文')}</option>
                <option value="en">English</option>
              </select>
            </label>
            {children}
          </>
        )}
      </dialog>
    </>
  );
}
