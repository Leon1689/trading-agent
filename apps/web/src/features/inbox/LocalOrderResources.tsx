import { OrderWheelFacts } from './OrderWheelFacts.tsx';
import { WheelCollateralPanel } from '../../shared/WheelCollateral.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { WheelOrderResourcesSchema } from '../../../../../packages/contracts/src/order-resources.ts';
import type { WheelOrderResources } from '../../../../../packages/contracts/src/order-resources.ts';
import type { ApiClient } from '../../shared/api.ts';
import type { Order } from '../../shared/models.ts';
import { ErrorNotice } from '../../shared/ui.tsx';

export function LocalOrderResources({
  order,
  client,
}: {
  order: Order;
  client: ApiClient;
}): ReactNode {
  const t = useI18n();
  const binding = `${order.id}:${order.revision}`;
  const current = useRef(binding);
  current.current = binding;
  const request = useRef<AbortController | null>(null);
  const [data, setData] = useState<WheelOrderResources | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    setData(null);
    setError(null);
    setBusy(false);
    return () => {
      request.current?.abort();
    };
  }, [binding]);
  async function load(): Promise<void> {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const started = binding;
    setData(null);
    setBusy(true);
    setError(null);
    try {
      const result = await client.write(
        `/api/human/order-drafts/${encodeURIComponent(order.id)}/resources`,
        { revision: order.revision },
        WheelOrderResourcesSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted && current.current === started) setData(result);
    } catch (failure) {
      if (!controller.signal.aborted && current.current === started) setError(failure);
    } finally {
      if (!controller.signal.aborted && current.current === started) setBusy(false);
    }
  }
  const visible = data?.id === order.id && data.revision === order.revision ? data : null;
  return (
    <section aria-label={t('本地订单占用核对')}>
      <h4>{t('关联已提交订单')}</h4>
      <p className="fine-print">
        {t(
          '读取本账户本地记录，将每笔占用关联到上方已有义务或股份预留的唯一ID。同一资源只计算一次，多笔订单关联同一ID时合计核对。清单不能代替券商完整快照。',
        )}
      </p>
      <p className="fine-print">
        {t('读取本地占用也会核对本账户已保存的只读快照，未授权的来源不会显示。')}
      </p>
      <button type="button" disabled={busy} onClick={() => void load()}>
        {t('读取本地活动订单占用')}
      </button>
      <ErrorNotice error={error} />
      {visible && (
        <>
          <p>
            {t('{account} · {count} 笔待关联活动订单', {
              account: visible.accountId,
              count: visible.items.length,
            })}
          </p>
          {visible.collateral ? (
            <>
              <WheelCollateralPanel view={visible.collateral} />
              {visible.collateral.status === 'READY' &&
                visible.accountId === order.fields.accountId &&
                order.fields.symbol &&
                order.fields.currency && (
                  <OrderWheelFacts
                    key={JSON.stringify([
                      visible.id,
                      visible.revision,
                      visible.accountId,
                      visible.collateral.binding.digest,
                      order.fields.symbol,
                      order.fields.currency,
                    ])}
                    client={client}
                    accountId={visible.accountId}
                    symbol={order.fields.symbol}
                    currency={order.fields.currency}
                    view={visible.collateral}
                  />
                )}
            </>
          ) : (
            <p className="fine-print">
              {t(
                '未找到可核对的快照。下面的核对仅依据人工资料和本地订单，已成交的开仓义务继续保留。',
              )}
            </p>
          )}
          {visible.items.some((item) =>
            ['CANCELLED', 'EXPIRED', 'FILLED', 'REJECTED'].includes(item.state),
          ) && (
            <p className="notice">
              {t('含已成交待核对的开仓记录，撤销未成交数量不会释放已成交部分。')}
            </p>
          )}
          {visible.recheckAfter && (
            <p role="status">
              {t('账户证据时点须不早于 {at}，并已反映此前成交和终态；此时点为本地观测时间。', {
                at: visible.recheckAfter,
              })}
            </p>
          )}
          {visible.unresolved && (
            <p role="alert">
              {t(
                '存在数量、身份、观测时点未明或尚未结清的现金支出订单。请先刷新并核对；当前不能生成新的 Wheel 确认卡。',
              )}
            </p>
          )}
          {visible.items.map((item) => (
            <div className="sub-card" key={`${item.orderId}:${item.orderRevision}`}>
              <p>
                {item.kind} · {item.symbol} · {item.quantity}{' '}
                {item.kind === 'STOCK_SELL' ? t('股') : t('张')} · {item.currency}
              </p>
              <p className="fine-print">
                {t('本地订单 {id} · 版本 {revision} · {state}', {
                  id: item.orderId,
                  revision: item.orderRevision,
                  state: item.state,
                })}
                {item.multiplier !== null
                  ? t(' · 乘数 {multiplier} · 行权价 {strike}', {
                      multiplier: item.multiplier,
                      strike: item.strike ?? t('未提供'),
                    })
                  : ''}
              </p>
              <input
                type="hidden"
                name="wheelLocalOrder"
                value={JSON.stringify({ orderId: item.orderId, orderRevision: item.orderRevision })}
              />
              <label>
                {item.kind === 'STOCK_SELL' ? t('关联股份预留唯一ID') : t('关联已有义务唯一ID')}
                <input
                  name={`wheelResource:${item.orderId}`}
                  required
                  maxLength={120}
                  autoComplete="off"
                />
              </label>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
