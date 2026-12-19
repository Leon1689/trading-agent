import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n, useLanguageLocale } from '../shared/i18n.tsx';
import {
  alertBody,
  alertChange,
  alertLimit,
  alertOpen,
  isAlertId,
  phoneHistory,
  type PhoneAlert,
  type HistoryChange,
} from './alert-history.ts';
import './history.css';

export function takeAlertLink(): string | null {
  const { hash, search, pathname } = window.location;
  if (search || (hash !== '#alerts' && !hash.startsWith('#alerts/'))) return null;
  const id = hash.slice('#alerts/'.length);
  if (hash !== '#alerts' && !isAlertId(id)) return null;
  window.history.replaceState(null, '', pathname);
  return id;
}

type AlertState = {
  rows: PhoneAlert[] | null;
  failed: boolean;
  missed: boolean;
  update: (change?: HistoryChange) => void;
};

export function useAlertHistory(open: (id: string) => void): AlertState {
  const [rows, setRows] = useState<PhoneAlert[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [missed, setMissed] = useState(false);
  const revision = useRef(0);
  const update = useCallback((change?: HistoryChange): void => {
    const current = ++revision.current;
    void phoneHistory(change)
      .then((items) => {
        if (current !== revision.current) return;
        setRows(items);
        setFailed(false);
      })
      .catch(() => {
        if (current === revision.current) setFailed(true);
      });
  }, []);
  useEffect(() => {
    const refresh = (): void => {
      if (!document.hidden) update();
    };
    const message = (event: MessageEvent<unknown>): void => {
      if (
        !navigator.serviceWorker.controller ||
        event.source !== navigator.serviceWorker.controller
      )
        return;
      const m = event.data;
      if (!m || typeof m !== 'object' || !('type' in m)) return;
      if (m.type === alertChange) {
        if ('stored' in m && m.stored === false) setMissed(true);
        update();
      } else if (m.type === alertOpen && 'id' in m && (m.id === null || isAlertId(m.id))) {
        open(m.id ?? '');
      }
    };
    update();
    navigator.serviceWorker?.addEventListener('message', message);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      revision.current++;
      navigator.serviceWorker?.removeEventListener('message', message);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [open, update]);
  return { rows, failed, missed, update };
}

export function PhoneHistory({
  state,
  highlight,
}: {
  state: AlertState;
  highlight: string;
}): ReactNode {
  const t = useI18n();
  const locale = useLanguageLocale();
  const { rows, failed, missed, update } = state;
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [clear, setClear] = useState<string[] | null>(null);
  const target = useRef<HTMLLIElement>(null);
  const items = rows ?? [];
  const unread = items.filter((row) => !row.read);
  const visible = onlyUnread ? unread : items;
  const time = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const date = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' });
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const label = (at: number): string => {
    const localDay = new Date(at).toDateString();
    if (localDay === today.toDateString()) return t('今天');
    if (localDay === yesterday.toDateString()) return t('昨天');
    return date.format(at);
  };
  const found = !dismissed && !!highlight && items.some((row) => row.id === highlight);
  useEffect(() => {
    if (found) target.current?.scrollIntoView({ block: 'nearest' });
  }, [found, highlight]);
  return (
    <>
      <div className="history-filter">
        <div role="group" aria-label={t('通知筛选')}>
          <button type="button" aria-pressed={!onlyUnread} onClick={() => setOnlyUnread(false)}>
            {t('全部')}
          </button>
          <button
            type="button"
            aria-pressed={onlyUnread}
            onClick={() => {
              setClear(null);
              setOnlyUnread(true);
            }}
          >
            {t('未读')}
            {unread.length > 0 && <span aria-hidden="true">{unread.length}</span>}
          </button>
        </div>
        {unread.length > 0 && (
          <button
            type="button"
            className="history-action"
            disabled={failed}
            onClick={() => update({ type: 'read', ids: unread.map((row) => row.id) })}
          >
            {t('全部已读')}
          </button>
        )}
      </div>
      {failed ? (
        <div className="history-empty">
          <p role="alert">{t('本机记录暂不可用')}</p>
          <button className="plain" type="button" onClick={() => update()}>
            {t('重新读取')}
          </button>
        </div>
      ) : (
        <>
          {missed && <p role="alert">{t('一条提醒未能保存，请查看电脑收件箱。')}</p>}
          {!missed && !dismissed && highlight && rows && !found && (
            <p role="status">{t('本机没有这条记录，请查看电脑收件箱。')}</p>
          )}
          {!visible.length ? (
            <div className="history-empty" role="status">
              <svg
                aria-hidden="true"
                viewBox="0 0 32 32"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinejoin="round"
                strokeLinecap="round"
              >
                <path d="M4 18 8.5 7.5a2 2 0 0 1 2-1.2h11a2 2 0 0 1 2 1.2L28 18v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2ZM4 18h7l2.2 3h5.6l2.2-3h7M12 12h8" />
              </svg>
              <strong>
                {!rows ? t('读取中…') : onlyUnread ? t('暂无未读通知') : t('暂无通知')}
              </strong>
            </div>
          ) : (
            <ol className="history-list" aria-label={t('历史通知')}>
              {visible.map((row, i) => {
                const previous = visible[i - 1];
                return (
                  <li key={row.id} ref={highlight === row.id ? target : null}>
                    {(!previous || label(previous.at) !== label(row.at)) && (
                      <h3>{label(row.at)}</h3>
                    )}
                    <div
                      className={'history-row' + (row.read ? ' seen' : '')}
                      aria-current={row.id === highlight ? 'true' : undefined}
                    >
                      <div className="history-line">
                        <time dateTime={new Date(row.at).toISOString()}>{time.format(row.at)}</time>
                        {row.read ? (
                          <span>{t('已读')}</span>
                        ) : (
                          <button
                            type="button"
                            className="history-action"
                            onClick={() => update({ type: 'read', ids: [row.id] })}
                          >
                            {t('标记已读')}
                          </button>
                        )}
                      </div>
                      <p>{t(alertBody)}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </>
      )}
      <div className="history-footer">
        {clear ? (
          <>
            <span>{t('清空本机通知？')}</span>
            <button type="button" className="history-action" onClick={() => setClear(null)}>
              {t('取消')}
            </button>
            <button
              type="button"
              className="history-action danger"
              disabled={failed}
              onClick={() => {
                update({ type: 'clear', ids: clear });
                setClear(null);
                setOnlyUnread(false);
                setDismissed(true);
              }}
            >
              {t('确认清空')}
            </button>
          </>
        ) : (
          <>
            <span>{t('仅本机 · 最近 {count} 条', { count: alertLimit })}</span>
            {items.length > 0 && !onlyUnread && !failed && (
              <button
                type="button"
                className="history-action"
                onClick={() => setClear(items.map((row) => row.id))}
              >
                {t('清空记录')}
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}
