import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { replacementPlanInput } from './replacement-input.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { ApiClient } from '../../shared/api.ts';
import { OrderSchema } from '../../shared/models.ts';
import type { Order } from '../../shared/models.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { orderPresentation } from './order-presentation.ts';

export function OrderReplacement({
  order,
  client,
  onChange,
  readOnly = false,
}: {
  order: Order;
  client: ApiClient;
  onChange: () => Promise<void>;
  readOnly?: boolean;
}): ReactNode {
  const t = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [controller] = useState(() => new AbortController());
  useEffect(() => () => controller.abort(), [controller]);
  const { kind, canReviewCancel } = orderPresentation(order);
  const plan = order.replacementPlan;
  const remainder = order.replacementDraftQuantity;
  const ready =
    kind === 'CANCELLED' &&
    !order.lookupGap &&
    typeof remainder === 'number' &&
    Number.isSafeInteger(remainder) &&
    remainder > 0 &&
    !!plan &&
    remainder <= plan.targetTotalQuantity;
  const canPlan =
    !readOnly &&
    canReviewCancel &&
    order.state?.kind !== 'AWAITING_HUMAN' &&
    !plan?.replacementOrderId;
  async function send(action: 'plan' | 'draft', body: unknown): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await client.write(
        `/api/human/orders/${encodeURIComponent(order.id)}/replacement/${action}`,
        body,
        OrderSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) await onChange();
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function savePlan(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      const input = replacementPlanInput(data, order.revision);
      void send('plan', input);
    } catch (failure) {
      setError(failure);
    }
  }
  if (!canPlan && !plan && !order.replacementOrigin) return null;
  return (
    <section className="order-replacement" aria-label={t('撤单后替代')}>
      <h4>{t('撤单后替代')}</h4>
      {order.replacementOrigin && (
        <p className="fine-print">
          {t(
            '原单 {source} · 原单最终已成交 {filled} · 目标总量 {total}。原单再有变化时，本草案审批依据失效。',
            {
              source: order.replacementOrigin.sourceOrderId,
              filled: order.replacementOrigin.filledQuantity,
              total: order.replacementOrigin.targetTotalQuantity,
            },
          )}
        </p>
      )}
      {(canPlan || plan) && (
        <>
          <p className="fine-print">
            {t(
              '这会撤销原单并另建订单。请先保存替代计划，再使用下方撤单确认并刷新原单；明确撤单后才可生成剩余数量的草案。替代草案需要单独预览和 Human in the loop 确认。',
            )}
          </p>
          {plan && (
            <p>
              {t('已保存：目标总量 {total}（包含原单已成交量），新限价 USD {price}。', {
                total: plan.targetTotalQuantity,
                price: plan.limitPrice,
              })}
            </p>
          )}
          {canPlan && (
            <form onSubmit={savePlan}>
              <div className="form-grid">
                <label>
                  {t('目标总量（含原单已成交）')}
                  <input
                    name="targetTotalQuantity"
                    type="text"
                    inputMode="numeric"
                    pattern="[1-9][0-9]{0,6}"
                    maxLength={7}
                    defaultValue={plan?.targetTotalQuantity ?? order.fields.quantity}
                    required
                    disabled={busy}
                  />
                </label>
                <label>
                  {t('替代限价（USD）')}
                  <input
                    name="limitPrice"
                    inputMode="decimal"
                    defaultValue={plan?.limitPrice ?? order.fields.limitPrice}
                    required
                    disabled={busy}
                  />
                </label>
              </div>
              <button type="submit" disabled={busy}>
                {t('保存替代计划（尚不撤单）')}
              </button>
            </form>
          )}
          {plan?.replacementOrderId ? (
            <p>
              {t('替代草案已生成：{id}。请在订单列表继续核对。', { id: plan.replacementOrderId })}
            </p>
          ) : (
            plan && (
              <button
                type="button"
                disabled={busy || readOnly || !ready}
                onClick={() => {
                  void send('draft', { revision: order.revision });
                }}
              >
                {t('按最终成交量生成替代草案')}
                {ready && (
                  <>
                    {' '}
                    · {t('剩余数量')} {remainder}
                  </>
                )}
              </button>
            )
          )}
        </>
      )}
      <ErrorNotice error={error} />
    </section>
  );
}
