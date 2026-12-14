import { useI18n } from '../../shared/i18n.tsx';
import {
  localPaperAccountInput,
  localPaperOrderInput,
  localPaperFillInput,
} from './local-paper-input.ts';
import { ConditionalWorkspace } from './ConditionalWorkspace.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { z } from 'zod';
import {
  localAccountRecordSchema,
  localAccountViewSchema,
  localPaperStatusSchema,
  localPaperChallengeSchema,
  localPaperOrderListSchema,
  localFillRecordSchema,
  localOrderRecordSchema,
} from '../../../../../packages/contracts/src/local-paper.ts';
import { JsonObjectSchema } from '../../../../../packages/contracts/src/api.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice, EmptyState } from '../../shared/ui.tsx';

type LocalAccount = z.infer<typeof localAccountViewSchema>;
type LocalOrder = z.infer<typeof localOrderRecordSchema>;

/** Local sandbox is a detail within positions. Every price and fill is explicitly supplied by the user. */
export function LocalPaperWorkspace({
  client,
  hidden,
}: {
  client: ApiClient;
  hidden: boolean;
}): ReactNode {
  const t = useI18n();
  const [status, setStatus] = useState<z.infer<typeof localPaperStatusSchema> | null>(null);
  const [accounts, setAccounts] = useState<LocalAccount[]>([]);
  const [accountId, setAccountId] = useState('');
  const [orders, setOrders] = useState<LocalOrder[]>([]);
  const [asset, setAsset] = useState('STOCK');
  const [preview, setPreview] = useState<z.infer<typeof localPaperChallengeSchema> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function invalidate(): void {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setPreview(null);
    setError(null);
  }
  const account = accounts.find((row) => row.id === accountId);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      client.get('/api/local-paper/status', localPaperStatusSchema, controller.signal),
      client.get('/api/local-paper/accounts', z.array(localAccountViewSchema), controller.signal),
    ])
      .then(([config, rows]) => {
        if (controller.signal.aborted) return;
        setStatus(config);
        setAccounts(rows);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [client]);
  useEffect(() => {
    setPreview(null);
    setOrders([]);
    if (!accountId) return;
    const controller = new AbortController();
    void client
      .get(
        `/api/local-paper/accounts/${encodeURIComponent(accountId)}/orders`,
        localPaperOrderListSchema,
        controller.signal,
      )
      .then((rows) => {
        if (!controller.signal.aborted) setOrders(rows);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [client, accountId]);
  async function reload(signal: AbortSignal, id = accountId): Promise<void> {
    const rows = await client.get(
      '/api/local-paper/accounts',
      z.array(localAccountViewSchema),
      signal,
    );
    signal.throwIfAborted();
    const nextOrders = id
      ? await client.get(
          `/api/local-paper/accounts/${encodeURIComponent(id)}/orders`,
          localPaperOrderListSchema,
          signal,
        )
      : [];
    signal.throwIfAborted();
    setAccounts(rows);
    setOrders(nextOrders);
  }
  async function run(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      await work(controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  function create(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async (signal) => {
      const input = localPaperAccountInput(form);
      const created = await client.write(
        '/api/local-paper/accounts',
        input,
        localAccountRecordSchema,
        'POST',
        signal,
      );
      signal.throwIfAborted();
      await reload(signal, created.id);
      signal.throwIfAborted();
      setAccountId(created.id);
    });
  }
  function prepare(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async (signal) => {
      setPreview(null);
      const input = localPaperOrderInput(form, accountId, asset);
      const next = await client.write(
        '/api/human/local-paper/preview',
        input,
        localPaperChallengeSchema,
        'POST',
        signal,
      );
      signal.throwIfAborted();
      await reload(signal);
      signal.throwIfAborted();
      setPreview(next);
    });
  }
  async function confirm(): Promise<void> {
    if (!preview) return;
    const current = preview;
    setPreview(null);
    await run(async (signal) => {
      await client.write(
        `/api/human/local-paper/${encodeURIComponent(current.id)}/confirm`,
        { challengeId: current.challengeId },
        JsonObjectSchema,
        'POST',
        signal,
      );
      await reload(signal);
    });
  }
  return (
    <section className="panel" aria-label={t('本地模拟交易')}>
      <h3>{t('本地模拟交易')}</h3>
      <p>{t('使用独立的模拟现金和持仓。这里不连接券商；价格、费用与成交均由你填写。')}</p>
      <ErrorNotice error={error} />
      {!hidden && <ConditionalWorkspace client={client} accounts={accounts} />}
      {status && !status.enabled && (
        <p className="notice">
          {t('当前模式为')} {status.mode}
          {t('。查看历史可用；创建账户和模拟执行需在本机配置 execution.mode 为 LOCAL_PAPER。')}
        </p>
      )}
      <form onSubmit={create} className="form-grid">
        <label>
          {t('模拟账户名称')}
          <input name="name" required maxLength={160} />
        </label>
        <label>
          {t('初始现金（USD）')}
          <input name="initialCash" required inputMode="decimal" placeholder={t('由你指定金额')} />
        </label>
        <button disabled={busy || !status?.enabled}>{t('创建本地模拟账户')}</button>
      </form>
      <label>
        {t('选择模拟账户')}
        <select
          value={accountId}
          onChange={(e) => {
            invalidate();
            setAccountId(e.target.value);
          }}
        >
          <option value="">{t('请选择')}</option>
          {accounts.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      </label>
      {account && (
        <>
          <p>
            {t('模拟现金：')}
            {hidden ? '••••' : account.cash} {t('USD · 账户版本')} {account.revision}
          </p>
          {Object.values(account.positions).length > 0 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t('证券')}</th>
                    <th>{t('资产')}</th>
                    <th>{t('模拟数量')}</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.values(account.positions).map((row) => (
                    <tr key={row.symbol}>
                      <td>{row.symbol}</td>
                      <td>{row.assetClass}</td>
                      <td>{hidden ? '••••' : row.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <form onSubmit={prepare} onChange={invalidate}>
            <h4>{t('拟定模拟订单')}</h4>
            <div className="form-grid">
              <label>
                {t('资产')}
                <select value={asset} onChange={(e) => setAsset(e.target.value)}>
                  <option value="STOCK">{t('股票')}</option>
                  <option value="OPTION">{t('期权')}</option>
                </select>
              </label>
              <label>
                {t('证券唯一标识')}
                <input name="symbol" required placeholder={t('AAPL 或完整期权合约标识')} />
              </label>
              <label>
                {t('方向')}
                <select name="side" required defaultValue="">
                  <option value="" disabled>
                    {t('请选择')}
                  </option>
                  <option value="BUY">{t('买入')}</option>
                  <option value="SELL">{t('卖出')}</option>
                </select>
              </label>
              <label>
                {t('开平仓')}
                <select name="positionEffect" required defaultValue="">
                  <option value="" disabled>
                    {t('请选择')}
                  </option>
                  <option value="OPEN">{t('开仓')}</option>
                  <option value="CLOSE">{t('平仓')}</option>
                </select>
              </label>
              <label>
                {asset === 'OPTION' ? t('张数') : t('股数')}
                <input name="quantity" inputMode="numeric" pattern="[0-9]+" required />
              </label>
              <label>
                {t('限价（USD / 股或标的单位）')}
                <input name="price" inputMode="decimal" required />
              </label>
              <label>
                {t('预估总费用（USD）')}
                <input
                  name="fees"
                  inputMode="decimal"
                  required
                  placeholder={t('无费用也请填写 0')}
                />
              </label>
              <label>
                {t('有效期')}
                <select name="tif" required defaultValue="">
                  <option value="" disabled>
                    {t('请选择')}
                  </option>
                  <option value="DAY">DAY</option>
                  <option value="GTC">GTC</option>
                </select>
              </label>
              {asset === 'OPTION' && (
                <>
                  <label>
                    {t('期权类型')}
                    <select name="right" required defaultValue="">
                      <option value="" disabled>
                        {t('请选择')}
                      </option>
                      <option value="CALL">Call</option>
                      <option value="PUT">Put</option>
                    </select>
                  </label>
                  <label>
                    {t('正股标的')}
                    <input name="underlying" required />
                  </label>
                  <label>
                    {t('已核实乘数')}
                    <input name="multiplier" inputMode="numeric" pattern="[0-9]+" required />
                  </label>
                  <label>
                    {t('行权价（USD）')}
                    <input name="strike" required inputMode="decimal" />
                  </label>
                  <label>
                    {t('到期日')}
                    <input name="expiration" type="date" required />
                  </label>
                  <label className="check">
                    <input name="verified" type="checkbox" required />
                    {t('我已核对普通股票交割物与乘数')}
                  </label>
                </>
              )}
            </div>
            <p>
              {t(
                '仅常规时段限价模拟。DAY 按纽约日期到期；期权采用到期日 UTC 零时保守截止，不模拟行权或交割。',
              )}
            </p>
            <button disabled={busy || !status?.enabled}>{t('预览模拟订单')}</button>
          </form>
          {preview && (
            <div className="notice" aria-label={t('模拟订单人工确认')}>
              <strong>{t('请核对这一笔模拟订单')}</strong>
              <p>
                {preview.order.symbol} · {preview.order.side} / {preview.order.positionEffect} ·{' '}
                {hidden ? '••••' : preview.order.quantity}{' '}
                {preview.order.assetClass === 'OPTION' ? t('张') : t('股')} {t('· 限价')}{' '}
                {hidden ? '••••' : preview.order.limitPrice} {t('USD · 费用')}{' '}
                {hidden ? '••••' : preview.order.estimatedFees} USD · {preview.order.timeInForce}
              </p>
              {preview.order.assetClass === 'OPTION' && (
                <p>
                  {preview.order.contract.right} {t('· 正股')} {preview.order.contract.underlying}{' '}
                  {t('· 乘数')} {preview.order.contract.multiplier} {t('· 行权价')}{' '}
                  {hidden ? '••••' : preview.order.contract.strike} {t('· 到期')}{' '}
                  {preview.order.contract.expiration}
                </p>
              )}
              <small>
                {t('人工确认有效至')} {preview.expiresAt}
                {t('；仅进入本地模拟订单簿。')}
              </small>
              <button disabled={busy || !status?.enabled} onClick={() => void confirm()}>
                {t('Human in the loop · 确认本地模拟')}
              </button>
            </div>
          )}
          <h4>{t('模拟订单与手工成交')}</h4>
          <button disabled={busy} onClick={() => void run((signal) => reload(signal))}>
            {t('刷新模拟状态')}
          </button>
          {!orders.length && (
            <EmptyState title={t('还没有模拟订单')}>
              {t('先填写完整订单，再预览和人工确认。')}
            </EmptyState>
          )}
          {orders.map((order) => (
            <SimulationOrder
              key={`${order.id}:${order.revision}`}
              order={order}
              client={client}
              hidden={hidden}
              disabled={busy || !status?.enabled}
              run={run}
              reload={reload}
            />
          ))}
        </>
      )}
    </section>
  );
}

function SimulationOrder({
  order,
  client,
  hidden,
  disabled,
  run,
  reload,
}: {
  order: LocalOrder;
  client: ApiClient;
  hidden: boolean;
  disabled: boolean;
  run: (work: (signal: AbortSignal) => Promise<void>) => Promise<void>;
  reload: (signal: AbortSignal) => Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [eventId] = useState(() => crypto.randomUUID());
  function fill(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async (signal) => {
      const { id, ...input } = localPaperFillInput(form, order, eventId);
      await client.write(
        `/api/human/local-paper/${encodeURIComponent(id)}/fills`,
        input,
        localFillRecordSchema,
        'POST',
        signal,
      );
      await reload(signal);
    });
  }
  return (
    <details className="panel">
      <summary>
        {order.order.symbol} · {order.status} · {hidden ? '••••' : (order.filledQuantity ?? 0)}/
        {hidden ? '••••' : order.order.quantity} · v{order.revision}
      </summary>
      <p>
        {t('本地模拟 · 限价')} {hidden ? '••••' : order.order.limitPrice} USD · {order.order.side}/
        {order.order.positionEffect}
      </p>
      {['DRAFT', 'OPEN', 'PARTIALLY_FILLED'].includes(order.status) && (
        <button
          disabled={disabled}
          onClick={() =>
            void run(async (signal) => {
              await client.write(
                `/api/human/local-paper/${encodeURIComponent(order.id)}/cancel`,
                { revision: order.revision },
                localOrderRecordSchema,
                'POST',
                signal,
              );
              await reload(signal);
            })
          }
        >
          {t('撤销本地模拟订单')}
        </button>
      )}
      {['OPEN', 'PARTIALLY_FILLED'].includes(order.status) && (
        <form onSubmit={fill} className="form-grid">
          <label>
            {t('本次模拟成交数量')}
            <input name="quantity" inputMode="numeric" pattern="[0-9]+" required />
          </label>
          <label>
            {t('模拟成交价（USD / 单位）')}
            <input name="price" required inputMode="decimal" />
          </label>
          <label>
            {t('本次实际模拟费用（USD）')}
            <input name="fee" required inputMode="decimal" />
          </label>
          <button disabled={disabled}>{t('记录手工模拟成交')}</button>
        </form>
      )}
    </details>
  );
}
