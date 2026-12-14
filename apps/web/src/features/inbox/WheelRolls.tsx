import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  WheelRollListSchema,
  WheelRollViewSchema,
} from '../../../../../packages/contracts/src/wheel-roll.ts';
import type { WheelRollView } from '../../../../../packages/contracts/src/wheel-roll.ts';
import type { ApiClient } from '../../shared/api.ts';
import type { Order } from '../../shared/models.ts';
import { Status } from '../../shared/ui.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import type { Translate } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { WheelRollErrorNotice } from './WheelRollErrorNotice.tsx';
import { WheelRollCash } from './WheelRollCash.tsx';

function money(value: string | null, t: Translate): string {
  if (value === null) return t('未知');
  const cents = BigInt(value);
  const absolute = cents < 0n ? -cents : cents;
  return `${cents < 0n ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')} USD`;
}
const progressLabels: Record<WheelRollView['progress'], MessageKey> = {
  UNRESOLVED: '成交信息尚未完整核实',
  BOTH_FILLED: '两腿均观察到全部成交',
  CLOSE_ONLY: '仅旧腿观察到成交',
  OPEN_ONLY: '仅新腿观察到成交',
  PARTIAL: '两腿成交尚未全部完成',
  NO_FILLS: '本次完整观测均为零成交',
};
export function WheelRollSummary({
  view,
  onRecheck,
  busy,
  client,
}: {
  view: WheelRollView;
  onRecheck?(): void;
  busy?: boolean;
  client?: ApiClient;
}): ReactNode {
  const t = useI18n();
  const { record, current, estimate } = view;
  return (
    <article className="order-card wheel-roll-card">
      <h3>
        {record.symbol} · {t('CC 滚动双腿')}
      </h3>
      <p>{t(progressLabels[view.progress])}</p>
      <p role="status">
        {t(view.needsRecheck ? '订单或成本已变化，需重新核对。' : '与最近一次人工记录的观测一致。')}{' '}
        {t('两腿独立执行，不保证同时成交。')}
      </p>
      <div className="wheel-roll-table" tabIndex={0} role="region" aria-label={t('滚动双腿观测')}>
        <table>
          <thead>
            <tr>
              <th>{t('腿')}</th>
              <th>{t('合约 / 数量')}</th>
              <th>{t('本地状态')}</th>
              <th>{t('已成交 / 剩余')}</th>
              <th>{t('观测')}</th>
            </tr>
          </thead>
          <tbody>
            {(['close', 'open'] as const).map((role) => {
              const leg = current[role];
              return (
                <tr key={role}>
                  <th>{t(role === 'close' ? '买回旧 Call' : '卖出新 Call')}</th>
                  <td>
                    {leg.fields.expiration} / {leg.fields.strike} /{' '}
                    {t('{quantity} 张合约', { quantity: leg.fields.quantity ?? t('未知') })}
                    <br />
                    {t('合约乘数 {multiplier}', { multiplier: leg.fields.multiplier ?? t('未知') })}
                  </td>
                  <td>
                    <Status value={leg.state} />
                    <br />
                    {leg.brokerStatus ?? t('无券商状态')}
                  </td>
                  <td>
                    {leg.filledQuantity ?? t('未知')} / {leg.remainingQuantity ?? t('未知')}
                  </td>
                  <td>
                    {t(leg.completeSnapshot ? '完整数量快照' : '快照不足或数量冲突')}
                    <br />
                    {t(leg.terminal ? '已观察终态' : '终态未确认')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        {t(
          '按当前限价全部成交的预计：买回支出 {debit}，新开收入 {credit}，本人预计总费用 {fees}。',
          {
            debit: money(estimate.closeDebitCents, t),
            credit: money(estimate.openCreditCents, t),
            fees: money(estimate.feesCents, t),
          },
        )}
      </p>
      <p>
        {t('预计净收入（负值为净支出）：{net}。亚分金额保持未知，不自行舍入。', {
          net: money(estimate.netCreditCents, t),
        })}
      </p>
      <p className="fine-print">
        {t(
          '实际费用和实际净额未知，须核对逐笔成交及费用。下面可按固定快照核对已记录成交，未证明最终结算。这里没有更新账本、释放覆盖或授权交易；每腿仍须分别预览和人工确认。',
        )}
      </p>
      {client && (
        <WheelRollCash
          key={`${record.id}:${record.revision}:${view.observationHash}`}
          client={client}
          view={view}
        />
      )}
      {!view.identityValid && <p role="alert">{t('关联合约或数量已变化，原关联不能重新确认。')}</p>}
      {view.changes.includes('LEDGER') && (
        <p>{t('账本或账户映射变化：后续订单须重新检查成本、股份和现金。')}</p>
      )}
      <details>
        <summary>{t('查看关联来源')}</summary>
        <p>
          {t('跟踪版本 {revision}，最近核对 {at}。当前账本版本 {ledgerRevision}。', {
            revision: record.revision,
            at: record.reviewedAt,
            ledgerRevision: current.ledgerRevision,
          })}
        </p>
        <p>
          {t('旧订单 {closeId} · v{closeRevision}；新订单 {openId} · v{openRevision}', {
            closeId: current.close.id,
            closeRevision: current.close.revision,
            openId: current.open.id,
            openRevision: current.open.revision,
          })}
        </p>
        <p>{t('来源指纹 {hash}', { hash: view.observationHash })}</p>
        <p>{t('仅为本地最近记录；读取本面板不请求券商。请先用订单卡刷新两腿，再读取本面板。')}</p>
      </details>
      {onRecheck && (
        <button
          type="button"
          disabled={busy || !view.needsRecheck || !view.identityValid}
          onClick={onRecheck}
        >
          {t('记录已核对当前两腿（不授权交易）')}
        </button>
      )}
    </article>
  );
}
export function WheelRolls({
  client,
  accountId,
  orders,
}: {
  client: ApiClient;
  accountId: string;
  orders: readonly Order[];
}): ReactNode {
  const t = useI18n();
  const [items, setItems] = useState<WheelRollView[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [closeId, setCloseId] = useState('');
  const [openId, setOpenId] = useState('');
  const [closeFees, setCloseFees] = useState('');
  const [openFees, setOpenFees] = useState('');
  const request = useRef<AbortController | null>(null);
  const load = useCallback(
    async (signal: AbortSignal): Promise<void> => {
      const value = await client.get(
        `/api/human/wheel-rolls?accountId=${encodeURIComponent(accountId)}`,
        WheelRollListSchema,
        signal,
      );
      if (!signal.aborted) setItems(value);
    },
    [client, accountId],
  );
  useEffect(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setItems(null);
    setError(null);
    setBusy(false);
    void load(controller.signal).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason);
    });
    return () => controller.abort();
  }, [load, orders]);
  async function run(action: (signal: AbortSignal) => Promise<void>): Promise<void> {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setItems(null);
    setError(null);
    try {
      await action(controller.signal);
      await load(controller.signal);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  useEffect(() => () => request.current?.abort(), []);
  const eligible = orders.filter(
    (order) =>
      order.fields.accountId === accountId &&
      order.fields.assetClass === 'OPTION' &&
      order.fields.right === 'CALL',
  );
  const close = eligible.find((order) => order.id === closeId);
  const open = eligible.find((order) => order.id === openId);
  const option = (order: Order): ReactNode => (
    <option key={order.id} value={order.id}>
      {order.fields.symbol} {order.fields.expiration} {order.fields.strike} ·{' '}
      {t('{quantity} 张合约', { quantity: order.fields.quantity ?? t('未知') })} · {order.id}
    </option>
  );
  return (
    <section aria-label={t('CC 滚动跟踪')} className="wheel-rolls">
      <p>{t('人工关联已有 PAPER 订单，分别跟踪旧仓买回与新仓开仓。关联不会创建或提交订单。')}</p>
      <WheelRollErrorNotice error={error} />
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void run(async () => {});
        }}
      >
        {t('读取两腿最新本地状态')}
      </button>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!close || !open) return;
          void run(async (signal) => {
            await client.write(
              '/api/human/wheel-rolls',
              {
                accountId,
                closeOrderId: close.id,
                closeRevision: close.revision,
                openOrderId: open.id,
                openRevision: open.revision,
                closeEstimatedFeesCents: closeFees,
                openEstimatedFeesCents: openFees,
              },
              WheelRollViewSchema,
              'POST',
              signal,
            );
          });
        }}
      >
        <label>
          {t('旧腿 BUY / CLOSE')}
          <select required value={closeId} onChange={(event) => setCloseId(event.target.value)}>
            <option value="">{t('选择旧腿订单')}</option>
            {eligible
              .filter(
                (order) => order.fields.side === 'BUY' && order.fields.positionEffect === 'CLOSE',
              )
              .map(option)}
          </select>
        </label>
        <label>
          {t('新腿 SELL / OPEN')}
          <select required value={openId} onChange={(event) => setOpenId(event.target.value)}>
            <option value="">{t('选择新腿订单')}</option>
            {eligible
              .filter(
                (order) => order.fields.side === 'SELL' && order.fields.positionEffect === 'OPEN',
              )
              .map(option)}
          </select>
        </label>
        <label>
          {t('旧腿预计总费用（USD 分）')}
          <input
            required
            inputMode="numeric"
            pattern="0|[1-9][0-9]{0,17}"
            value={closeFees}
            onChange={(event) => setCloseFees(event.target.value)}
          />
        </label>
        <label>
          {t('新腿预计总费用（USD 分）')}
          <input
            required
            inputMode="numeric"
            pattern="0|[1-9][0-9]{0,17}"
            value={openFees}
            onChange={(event) => setOpenFees(event.target.value)}
          />
        </label>
        <button type="submit" disabled={busy || items === null || !close || !open}>
          {t('保存双腿关联')}
        </button>
      </form>
      {items?.length === 0 && <p>{t('此账户尚无滚动关联。')}</p>}
      {items?.map((view) => (
        <WheelRollSummary
          key={view.record.id}
          view={view}
          client={client}
          busy={busy}
          onRecheck={() => {
            void run(async (signal) => {
              await client.write(
                `/api/human/wheel-rolls/${encodeURIComponent(view.record.id)}/recheck`,
                {
                  accountId,
                  revision: view.record.revision,
                  observationHash: view.observationHash,
                },
                WheelRollViewSchema,
                'POST',
                signal,
              );
            });
          }}
        />
      ))}
    </section>
  );
}
