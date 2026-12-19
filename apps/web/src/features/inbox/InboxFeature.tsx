import { PhoneAlerts, type PhonePanel } from './PhoneAlerts.tsx';
import type { PairingState } from './usePhonePairing.ts';
import { PhoneAccess } from './PhoneAccess.tsx';
import { usePushChannel } from './RemoteNotification.tsx';
import { reviewsForClient } from './challenge-session.ts';
import { WheelRolls } from './WheelRolls.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { ReconciliationCenter } from './ReconciliationCenter.tsx';
import { FundingTracking } from './FundingTracking.tsx';
import { ExecutionBudgets } from './ExecutionBudgets.tsx';
import { NotificationCenter } from './NotificationCenter.tsx';
import { NotificationDelivery } from './NotificationDelivery.tsx';
import type { DeliveryControl } from './useDesktopDelivery.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { z } from 'zod';
import type { ApiClient } from '../../shared/api.ts';
import { InboxSchema } from '../../shared/models.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { PaperConversion } from './PaperConversion.tsx';
import { OrderCard } from './OrderCard.tsx';
import { MonitoringPanel } from './MonitoringPanel.tsx';

export function InboxFeature({
  phonePanelRef,
  client,
  highlightId,
  accountId,
  selectionRevision = 0,
  delivery,
}: {
  client: ApiClient;
  phonePanelRef?: RefObject<PhonePanel | null>;
  highlightId?: string;
  accountId?: string;
  selectionRevision?: number;
  delivery: DeliveryControl;
}): ReactNode {
  const t = useI18n();
  const push = usePushChannel(client);
  const [apple, setApple] = useState<PairingState>('CHECKING');
  const localPanel = useRef<PhonePanel>(null);
  const phonePanel = phonePanelRef ?? localPanel;
  const reviews = reviewsForClient(client);
  const [data, setData] = useState<z.infer<typeof InboxSchema> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [refreshing, setRefreshing] = useState(false);
  const resync = useRef<AbortController | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [noticeVersion, setNoticeVersion] = useState(0);
  const [reportHint, setReportHint] = useState<{ id: string } | null>(null);
  const [monitoring, setMonitoring] = useState(false);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      await reviews.settled();
      if (controller.signal.aborted) return;
      const value = await client.get('/api/inbox', InboxSchema, controller.signal);
      if (!controller.signal.aborted) setData(value);
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    }
  }, [client, reviews]);
  useEffect(() => {
    void load().catch(setError);
    return () => {
      resync.current?.abort();
      void reviews.releaseAll().catch(() => {});
      request.current?.abort();
    };
  }, [load, reviews]);
  async function refresh(): Promise<void> {
    if (resync.current && !resync.current.signal.aborted) return;
    const operation = new AbortController();
    resync.current = operation;
    request.current?.abort();
    setRefreshing(true);
    setData(null);
    setError(null);
    setEpoch((value) => value + 1);
    setReportHint(null);
    try {
      try {
        await reviews.releaseAll();
      } finally {
        if (!operation.signal.aborted) await load();
      }
    } finally {
      if (resync.current === operation) resync.current = null;
      if (!operation.signal.aborted) setRefreshing(false);
    }
  }
  const visibleOrders = refreshing
    ? undefined
    : data?.orders.filter((order) => !accountId || order.fields.accountId === accountId);
  return (
    <section className="feature-page">
      <header className="section-heading">
        <div>
          <h2>{t('收件箱')}</h2>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => {
            void refresh().catch(setError);
          }}
        >
          {t('刷新权威状态')}
        </button>
      </header>
      <ErrorNotice error={error} />
      <NotificationDelivery control={delivery} push={push} />
      <PhoneAlerts ref={phonePanel} client={client} change={setApple} />
      <PhoneAccess
        client={client}
        accountId={accountId ?? ''}
        selectionRevision={selectionRevision ?? 0}
      />
      <p className="fine-print">
        {t('刷新会清除界面内的确认卡，必须重新核对。后台提醒永不直接提交新订单。')}
      </p>
      <button
        type="button"
        data-feature-target="monitor"
        aria-expanded={monitoring}
        onClick={() => setMonitoring((value) => !value)}
      >
        {monitoring ? t('收起提醒与监控设置') : t('管理价格提醒与只读监控')}
      </button>
      {monitoring && (
        <MonitoringPanel client={client} onNotified={() => setNoticeVersion((v) => v + 1)} />
      )}
      <details>
        <summary data-feature-target="budget">{t('账户共享交易额度')}</summary>
        <ExecutionBudgets
          activeAccount={accountId ?? ''}
          selectionRevision={selectionRevision}
          client={client}
          onChanged={() => {
            void refresh().catch(setError);
          }}
        />
      </details>
      <PaperConversion
        key={JSON.stringify([epoch, accountId, selectionRevision])}
        accountId={accountId ?? ''}
        selectionRevision={selectionRevision}
        client={client}
      />
      <details>
        <summary data-feature-target="funding">{t('PAPER 策略资金跟踪')}</summary>
        <FundingTracking
          key={JSON.stringify([accountId, selectionRevision])}
          accountId={accountId ?? ''}
          selectionRevision={selectionRevision}
          client={client}
          onSaved={() => {
            void refresh().catch(setError);
          }}
        />
      </details>
      {data === null && !error && <p role="status">{t('正在读取收件箱…')}</p>}
      {accountId && (
        <p className="fine-print">
          {t('仅显示账户')}
          {accountId} {t('的订单。其他账户订单保留，切换账户后重新核对。')}
        </p>
      )}
      {accountId && data && (
        <details>
          <summary>{t('CC 滚动双腿跟踪')}</summary>
          <WheelRolls
            key={`roll-${accountId}-${epoch}`}
            client={client}
            accountId={accountId}
            orders={data.orders}
          />
        </details>
      )}
      <h3 tabIndex={-1} data-feature-target="orders">
        {t('草案与订单')}
      </h3>
      {!error && visibleOrders?.length === 0 && (
        <p role="status" className="fine-print">
          {t('当前范围没有草案或订单。可在对话的“拟定订单”中准备草案。')}
        </p>
      )}
      {visibleOrders?.map((order) => (
        <OrderCard
          key={`${epoch}-${order.id}`}
          order={order}
          activeAccount={accountId}
          selectionRevision={selectionRevision}
          client={client}
          onChange={load}
          reviews={reviews}
        />
      ))}
      <NotificationCenter
        apple={apple}
        onPair={(id) => phonePanel.current?.openFor(id)}
        key={`notices-${epoch}`}
        client={client}
        highlightId={highlightId}
        push={push}
        refreshVersion={noticeVersion}
        onReconciliation={(id) => setReportHint({ id })}
      />
      <ReconciliationCenter
        key={`reconciliation-${epoch}`}
        client={client}
        summaries={data?.reconciliations ?? []}
        reportHint={reportHint}
        summariesAvailable={data !== null && !error}
        onChange={async () => {
          setNoticeVersion((v) => v + 1);
          setError(null);
          await load().catch(setError);
        }}
      />
    </section>
  );
}
