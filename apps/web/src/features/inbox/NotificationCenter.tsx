import type { PairingState } from './usePhonePairing.ts';
import { RemoteNotification } from './RemoteNotification.tsx';
import type { PushAvailability } from './RemoteNotification.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  NotificationPageSchema,
  RetentionNoticeSchema,
} from '../../../../../packages/contracts/src/notification-retention.ts';
import type { NotificationPage } from '../../../../../packages/contracts/src/notification-retention.ts';
import { JsonObjectSchema } from '../../../../../packages/contracts/src/api.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { NotificationItem } from './NotificationItem.tsx';
import { NotificationRetention } from './NotificationRetention.tsx';
import { useNotificationPrivacy } from './notification-lifecycle.ts';

export function NotificationCenter({
  client,
  highlightId,
  onReconciliation,
  refreshVersion,
  push,
  apple,
  onPair,
}: {
  apple?: PairingState;
  onPair?: (id: string) => void;
  push?: PushAvailability;
  client: ApiClient;
  highlightId?: string;
  refreshVersion?: number;
  onReconciliation?: (id: string) => void;
}): ReactNode {
  const t = useI18n();
  const [filter, setFilter] = useState('all');
  const [view, setView] = useState('active');
  const [offset, setOffset] = useState(0);
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<NotificationPage | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const { hidden, setHidden, preferenceFailed } = useNotificationPrivacy(client);
  const life = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError(null);
    void client
      .get(
        `/api/inbox/notices?view=${view}&filter=${filter}&limit=50&offset=${offset}`,
        NotificationPageSchema,
        controller.signal,
      )
      .then((value) => {
        if (!controller.signal.aborted) setData(value);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [client, view, filter, offset, version, refreshVersion]);
  useEffect(() => {
    if (highlightId && data)
      document.getElementById(`notification-${highlightId}`)?.scrollIntoView({ block: 'center' });
  }, [highlightId, data]);
  function refresh(): void {
    setOffset(0);
    setVersion((value) => value + 1);
  }
  async function mutate(id: string, revision: number, restore: boolean): Promise<void> {
    const lifetime = life.current;
    if (busy || !lifetime || lifetime.signal.aborted) return;
    setBusy(true);
    setError(null);
    try {
      if (restore)
        await client.write(
          `/api/inbox/notices/${encodeURIComponent(id)}/restore`,
          { revision },
          RetentionNoticeSchema,
          'POST',
          lifetime.signal,
        );
      else
        await client.write(
          `/api/inbox/${encodeURIComponent(id)}/read`,
          { revision },
          JsonObjectSchema,
          'POST',
          lifetime.signal,
        );
      if (!lifetime.signal.aborted) refresh();
    } catch (failure) {
      if (!lifetime.signal.aborted) setError(failure);
    } finally {
      if (!lifetime.signal.aborted) setBusy(false);
    }
  }
  return (
    <section data-feature-target="notices" tabIndex={-1} aria-label={t('通知中心')}>
      <NotificationRetention client={client} onChanged={refresh} />
      <button type="button" aria-pressed={hidden} onClick={() => setHidden(!hidden)}>
        {hidden ? t('显示通知内容') : t('隐藏通知内容')}
      </button>
      {hidden && !preferenceFailed && (
        <p className="fine-print">
          {t('隐藏选择仅适用于此浏览器和当前应用地址。更换设备、浏览器或端口后，请重新核对。')}
        </p>
      )}
      {preferenceFailed && (
        <p role="status">
          {t('显示选择已在当前页面生效，但浏览器未能保存，刷新后可能恢复原选择。')}
        </p>
      )}
      <div className="filter-bar">
        <label>
          {t('通知位置')}
          <select
            disabled={busy}
            value={view}
            onChange={(event) => {
              setData(null);
              setView(event.target.value);
              setOffset(0);
            }}
          >
            <option value="active">{t('活动收件箱')}</option>
            <option value="archived">{t('已归档')}</option>
          </select>
        </label>
        <label>
          {t('通知筛选')}
          <select
            disabled={busy}
            value={filter}
            onChange={(event) => {
              setData(null);
              setFilter(event.target.value);
              setOffset(0);
            }}
          >
            <option value="all">{t('全部通知')}</option>
            <option value="unread">{t('未读通知')}</option>
            <option value="read">{t('已读通知')}</option>
          </select>
        </label>
        <button type="button" disabled={busy} onClick={refresh}>
          {t('刷新通知')}
        </button>
      </div>
      <ErrorNotice error={error} />
      {!data && !error && <p role="status">{t('正在读取通知…')}</p>}
      {busy && <p role="status">{t('正在更新通知…')}</p>}
      {data && (
        <>
          <p role="status">
            {t('通知计数：{location} · 共 {total} 条，当前 {count} 条', {
              location: view === 'archived' ? t('已归档') : t('活动收件箱'),
              total: data.total,
              count: data.items.length,
            })}
          </p>
          {!data.items.length && <p>{t('当前筛选没有通知。')}</p>}
          {data.items.map((item) => (
            <NotificationItem
              key={item.id}
              item={item}
              remote={
                push && !hidden ? (
                  <>
                    {apple && onPair && !item.read && !item.archivedAt && (
                      <RemoteNotification
                        iphone={{ stage: apple, open: () => onPair(item.id) }}
                        key={JSON.stringify([item.id, item.revision, 'APPLE', apple])}
                        client={client}
                        notice={{ id: item.id, revision: item.revision }}
                        ready={apple === 'PAIRED'}
                      />
                    )}
                    <RemoteNotification
                      key={JSON.stringify([item.id, item.revision, push])}
                      client={client}
                      notice={{ id: item.id, revision: item.revision }}
                      ready={push === 'CONFIGURED' && !item.read && !item.archivedAt}
                    />
                  </>
                ) : null
              }
              onReconciliation={onReconciliation}
              hidden={hidden}
              highlightId={highlightId}
              onRead={(id, revision) => {
                void mutate(id, revision, false);
              }}
              onRestore={(id, revision) => {
                void mutate(id, revision, true);
              }}
            />
          ))}
          <div className="actions">
            <button
              type="button"
              disabled={busy || offset === 0}
              onClick={() => {
                setData(null);
                setOffset(Math.max(0, offset - 50));
              }}
            >
              {t('上一页通知')}
            </button>
            <button
              type="button"
              disabled={busy || !data.hasMore}
              onClick={() => {
                setData(null);
                setOffset(offset + 50);
              }}
            >
              {t('下一页通知')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
