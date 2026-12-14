import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  LedgerDeliveryContextSchema,
  LedgerDeliveryInputSchema,
  LedgerDeliveryPreviewSchema,
  LedgerDeliveryResultSchema,
} from '../../../../../packages/contracts/src/ledger-delivery.ts';
import type {
  LedgerDeliveryContext,
  LedgerDeliveryPreview,
} from '../../../../../packages/contracts/src/ledger-delivery.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { correctionCents } from './ledger-correction-input.ts';
import { ledgerCents } from './OpeningCoverageEditor.tsx';
interface Props {
  client: ApiClient;
  symbol: string;
  hidden: boolean;
  accountId: string | null;
  bindingRevision: number;
  ready: boolean;
  onSaved(): Promise<void>;
}
export function LedgerDelivery(props: Props): ReactNode {
  const t = useI18n();
  if (props.hidden) return <p>{t('金额隐藏期间不读取或预览交割记录。')}</p>;
  if (!props.ready || !props.accountId)
    return <p>{t('记录实际交割前，请先核对当前版本账本的USD账户归属。')}</p>;
  return (
    <Workspace
      key={`${props.symbol}:${props.accountId}:${props.bindingRevision}`}
      {...props}
      accountId={props.accountId}
    />
  );
}
function Workspace(props: Props & { accountId: string }): ReactNode {
  const t = useI18n();
  const [permissionClient, setPermissionClient] = useState<ApiClient | null>(null);
  const allowed = permissionClient === props.client;
  return (
    <details className="ledger-delivery">
      <summary>{t('预览并记录 {symbol} 实际交割', { symbol: props.symbol })}</summary>
      <p>
        {t(
          '仅记录已实际完成、经本人核对的普通股票交割。来源是你的核对声明，不能冒充券商自动确认；这里不发送订单、不修改券商余额或税务成本。',
        )}
      </p>
      <p>
        {t(
          '每次处理所选期权交易的全部合约。仅部分合约被指派时，须先核对并拆分交易；多批次CC须明确填写实际交割股票原成本，不自动按均价分摊。',
        )}
      </p>
      <p>{t('来源事件不可与已记录开仓或买回复用；本工作台已追加的交割来源在撤销后仍保留。')}</p>
      <label className="check">
        <input
          type="checkbox"
          checked={allowed}
          onChange={(event) => setPermissionClient(event.target.checked ? props.client : null)}
        />
        {t('允许本次读取个人账本和核对账户 {account} 的归属；这不是交易授权', {
          account: props.accountId,
        })}
      </label>
      {allowed && <Records {...props} />}
    </details>
  );
}
function Records({
  client,
  symbol,
  accountId,
  bindingRevision,
  onSaved,
}: Props & { accountId: string }): ReactNode {
  const t = useI18n();
  const [data, setData] = useState<LedgerDeliveryContext | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [client]);
  const access = {
    accountId,
    expectedBindingRevision: bindingRevision,
    allowedScopes: ['ledger', 'broker'],
  };
  async function load(offset = 0): Promise<void> {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setData(null);
    try {
      const value = await client.write(
        '/api/human/ledger-delivery/context',
        { ...access, input: { symbol, offset, limit: 50 } },
        LedgerDeliveryContextSchema,
        'POST',
        controller.signal,
      );
      if (value.symbol !== symbol) throw new UiInputError('返回标的与当前账本不符。');
      if (!controller.signal.aborted) setData(value);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section aria-label={t('{symbol}实际交割工作区', { symbol })}>
      <ErrorNotice error={error} />
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void load();
        }}
      >
        {t('读取 {symbol} 交割原记录', { symbol })}
      </button>
      {busy && <p role="status">{t('正在核对账本和账户版本…')}</p>}
      {data && (
        <>
          <p>
            {t(
              '固定账本版本 {revision} · 账户 {account} · 本页 {count} / 全部 {total} 笔期权交易',
              {
                revision: data.revision,
                account: accountId,
                count: data.trades.length,
                total: data.total,
              },
            )}
          </p>
          <ul>
            {data.trades.map((trade) => (
              <li key={trade.id}>
                {t('{id} · {strategy} · {contracts}张 · {status} · {date}', {
                  id: trade.id,
                  strategy: trade.strategy,
                  contracts: trade.contracts,
                  status: trade.status,
                  date: trade.date,
                })}
                {trade.hasAssignment &&
                  (trade.deliverySource
                    ? t(' · 来源账户 {account} · 事件 {event} · {source}', {
                        account: trade.deliverySource.accountId,
                        event: trade.deliverySource.eventId,
                        source: trade.deliverySource.sourceRef,
                      })
                    : t(' · 历史交割缺少本流程的事件来源，需另外核对'))}
              </li>
            ))}
          </ul>
          {data.nextOffset !== null && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void load(data.nextOffset!);
              }}
            >
              {t('下一页交割记录')}
            </button>
          )}
          <DeliveryEditor
            key={`${data.revision}:${data.trades[0]?.id ?? 'empty'}`}
            client={client}
            data={data}
            accountId={accountId}
            bindingRevision={bindingRevision}
            onSaved={onSaved}
          />
        </>
      )}
    </section>
  );
}
function DeliveryEditor({
  client,
  data,
  accountId,
  bindingRevision,
  onSaved,
}: {
  client: ApiClient;
  data: LedgerDeliveryContext;
  accountId: string;
  bindingRevision: number;
  onSaved(): Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [tradeId, setTradeId] = useState('');
  const [preview, setPreview] = useState<LedgerDeliveryPreview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [client]);
  const choices = data.trades.filter((trade) => trade.status === 'open' && !trade.hasAssignment);
  const trade = choices.find((row) => row.id === tradeId);
  const access = {
    accountId,
    expectedBindingRevision: bindingRevision,
    allowedScopes: ['ledger', 'broker'],
  };
  async function prepare(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!trade) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string): string => String(form.get(name) ?? '').trim();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const parsed = LedgerDeliveryInputSchema.safeParse({
        revision: data.revision,
        bindingRevision,
        symbol: data.symbol,
        tradeId,
        source: {
          kind: 'HUMAN_RECONCILED',
          accountId,
          eventId: text('deliveryEventId'),
          sourceRef: text('deliverySource'),
        },
        asOf: text('deliveryDate'),
        strikeCents: correctionCents(text('deliveryStrike')),
        stockFeesCents: correctionCents(text('deliveryFees')),
        assignedNominalCostCents:
          trade.strategy === 'CC' ? correctionCents(text('deliveryOriginalCost')) : null,
        multiplier: Number(text('deliveryMultiplier')),
        standardDeliverableVerified: form.get('standardDelivery') === 'on',
      });
      if (!parsed.success)
        throw new UiInputError('请核对交割日期、来源事件、乘数和实际费用，并确认标准交割物。');
      const input = parsed.data;
      const value = await client.write(
        '/api/human/ledger-delivery/preview',
        { ...access, input },
        LedgerDeliveryPreviewSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) setPreview(value);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!preview || form.get('deliveryReviewed') !== 'on' || form.get('actualDelivery') !== 'on')
      return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      await client.write(
        '/api/human/ledger-delivery/save',
        {
          ...access,
          input: {
            ...preview.input,
            digest: preview.digest,
            humanReviewed: true,
            actualDeliveryConfirmed: true,
          },
        },
        LedgerDeliveryResultSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setPreview(null);
        await onSaved();
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setPreview(null);
        setError(failure);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  if (!choices.length)
    return <p>{t('本页没有可处理的未平仓期权记录。到期或计划中的指派不能直接记为实际交割。')}</p>;
  return (
    <>
      <ErrorNotice error={error} />
      <form
        aria-label={t('实际交割核对输入')}
        onSubmit={(event) => {
          void prepare(event);
        }}
        onChange={() => setPreview(null)}
      >
        <fieldset disabled={busy}>
          <legend>{t('已完成交割的事实与来源')}</legend>
          <label>
            {t('期权交易')}
            <select
              name="deliveryTradeId"
              value={tradeId}
              onChange={(event) => setTradeId(event.target.value)}
              required
            >
              <option value="">{t('请选择原交易')}</option>
              {choices.map((row) => (
                <option key={row.id} value={row.id}>
                  {t('{id} · {strategy} · {contracts}张', {
                    id: row.id,
                    strategy: row.strategy,
                    contracts: row.contracts,
                  })}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('账户内唯一交割事件编号')}
            <input name="deliveryEventId" required maxLength={160} />
          </label>
          <label>
            {t('已核对的原始交割证据或说明')}
            <textarea name="deliverySource" required maxLength={500} />
          </label>
          <label>
            {t('实际交割日期')}
            <input name="deliveryDate" type="date" required />
          </label>
          <label>
            {t('执行价（每股USD）')}
            <input name="deliveryStrike" inputMode="decimal" required />
          </label>
          <label>
            {t('标准交割乘数（每张股数）')}
            <input
              name="deliveryMultiplier"
              type="number"
              min="1"
              max="1000000"
              step="1"
              required
            />
          </label>
          <label>
            {t('股票交割费用（整笔USD，无费用填写0）')}
            <input name="deliveryFees" inputMode="decimal" required />
          </label>
          {trade?.strategy === 'CC' && (
            <label>
              {t('实际交割股票的原名义总成本A（USD）')}
              <input name="deliveryOriginalCost" inputMode="decimal" required />
            </label>
          )}
          <label className="check">
            <input name="standardDelivery" type="checkbox" required />
            {t('我已核对普通股票交割物、每张乘数及全部合约数量')}
          </label>
          <button disabled={!trade}>{t('预览交割后的持仓与现金影响')}</button>
        </fieldset>
      </form>
      {preview && (
        <section aria-label={t('实际交割影响预览')}>
          <h4>
            {t('{strategy}交割影响 · {symbol} · {account}', {
              strategy: preview.strategy,
              symbol: preview.input.symbol,
              account: preview.input.source.accountId,
            })}
          </h4>
          <p>
            {t('{contracts}张 × {multiplier}股 = {shares}股 · 来源事件 {event} · {date}', {
              contracts: preview.contracts,
              multiplier: preview.input.multiplier,
              shares: preview.deliveredShares,
              event: preview.input.source.eventId,
              date: preview.input.asOf,
            })}
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('项目')}</th>
                  <th>{t('交割前')}</th>
                  <th>{t('交割后')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th>{t('Q · 股票数量')}</th>
                  <td>{preview.before.shares ?? t('未知')}</td>
                  <td>{preview.after.shares ?? t('未知')}</td>
                </tr>
                <tr>
                  <th>{t('N · 名义总成本USD')}</th>
                  <td>
                    {preview.before.nominalCostCents === null
                      ? t('未知')
                      : ledgerCents(preview.before.nominalCostCents)}
                  </td>
                  <td>
                    {preview.after.nominalCostCents === null
                      ? t('未知')
                      : ledgerCents(preview.after.nominalCostCents)}
                  </td>
                </tr>
                <tr>
                  <th>{t('P · 已有净权利金USD')}</th>
                  <td>{ledgerCents(preview.before.netOptionCashCents)}</td>
                  <td>{ledgerCents(preview.after.netOptionCashCents)}</td>
                </tr>
                <tr>
                  <th>{t('C · 个人每股成本USD')}</th>
                  <td>{preview.before.personalCostPerShare ?? t('不适用')}</td>
                  <td>{preview.after.personalCostPerShare ?? t('无持仓，不计算')}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p>
            {t('转移到剩余股票的亏损L：{loss} USD。股票交割费用：{fees} USD。', {
              loss: ledgerCents(preview.transferredLossCents),
              fees: ledgerCents(preview.cash.stockFeesCents),
            })}
          </p>
          <p>
            {t(
              '股票交割现金净影响：{cash} USD（正数流入，负数流出）。期权P保持，不再重复增加权利金。',
              { cash: ledgerCents(preview.cash.netStockCashCents) },
            )}
          </p>
          <p>
            {t(
              '现金影响由本次已核对交割计算，不是券商余额或已完成的现金对账。本流程不修改券商现金；保存后需重新核对账本账户归属。',
            )}
          </p>
          <form
            key={preview.digest}
            onSubmit={(event) => {
              void save(event);
            }}
          >
            <label className="check">
              <input name="actualDelivery" type="checkbox" required disabled={busy} />
              {t('我确认上述股票交割已经实际完成，不能仅凭到期日或未完成的接货记录')}
            </label>
            <label className="check">
              <input name="deliveryReviewed" type="checkbox" required disabled={busy} />
              {t('我已核对账户、事件来源、N/P/Q、股票批次和费用；这不是下单确认')}
            </label>
            <button disabled={busy}>{t('人工确认记录实际交割')}</button>
          </form>
        </section>
      )}
    </>
  );
}
