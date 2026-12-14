import { useI18n } from '../../shared/i18n.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { z } from 'zod';
import {
  ConditionalWorkspacePageSchema,
  ConditionalWorkspaceRecordSchema,
  ConditionalWorkspaceResultSchema,
} from '../../../../../packages/contracts/src/conditional-workspace.ts';
import type { ConditionalWorkspaceRecord } from '../../../../../packages/contracts/src/conditional-workspace.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { conditionalCreateInput, conditionalEvaluateInput } from './conditional-input.ts';

type Page = z.infer<typeof ConditionalWorkspacePageSchema>;
type Result = z.infer<typeof ConditionalWorkspaceResultSchema>;
const allowedScopes = ['portfolio', 'compute'];
type Run = (work: (signal: AbortSignal) => Promise<void>) => void;

export function ConditionalWorkspace({
  client,
  accounts,
}: {
  client: ApiClient;
  accounts: readonly { id: string; name: string }[];
}): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  const [allowed, setAllowed] = useState(false);
  return (
    <section className="panel conditional-workspace" aria-label={t('本地条件与OCO预演')}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setAllowed(false);
        }}
      >
        {open ? t('收起条件预演') : t('打开止盈、止损与OCO预演')}
      </button>
      {open && (
        <>
          <p>
            {t(
              '本地预演按你提供的报价逐次检查，不自动监控行情，不预留现金或股份，也不会提交订单。OCO只在本地将另一分支停止；这不代表券商已接受条件单。',
            )}
          </p>
          <p className="notice">
            {t(
              '券商原生条件单、OCO与多腿提交：BLOCKED，适配尚未实现。当前没有可审批的券商自动触发范围；不可将本地触发当作券商成交。',
            )}
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={allowed}
              onChange={(e) => setAllowed(e.target.checked)}
            />
            {t('允许读取本次私人条件记录并执行确定性预演；不授予交易执行')}
          </label>
          {allowed && <ConditionalRecords client={client} accounts={accounts} />}
        </>
      )}
    </section>
  );
}
function ConditionalRecords({
  client,
  accounts,
}: {
  client: ApiClient;
  accounts: readonly { id: string; name: string }[];
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState<Page | null>(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Result | null>(null);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const value = await client.write(
        '/api/local-conditions/query',
        { allowedScopes, limit: 20, offset },
        ConditionalWorkspacePageSchema,
        'POST',
        signal,
      );
      if (!signal.aborted) setPage(value);
    },
    [client, offset],
  );
  const run: Run = (work) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    void work(controller.signal)
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      })
      .finally(() => {
        if (request.current === controller) {
          request.current = null;
          setBusy(false);
        }
      });
  };
  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setPage(null);
    setResult(null);
    setError(null);
    void load(controller.signal)
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      })
      .finally(() => {
        if (request.current === controller) {
          request.current = null;
          setBusy(false);
        }
      });
    return () => {
      controller.abort();
      request.current?.abort();
      request.current = null;
    };
  }, [load]);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          run(async (signal) => {
            setPage(null);
            setResult(null);
            await load(signal);
          })
        }
      >
        {t('刷新条件记录')}
      </button>
      {busy && <p role="status">{t('正在处理本地条件记录…')}</p>}
      <ErrorNotice error={error} />
      <ConditionalCreate
        accounts={accounts}
        disabled={busy}
        onCreate={(input) =>
          run(async (signal) => {
            await client.write(
              '/api/human/local-conditions',
              input,
              ConditionalWorkspaceRecordSchema,
              'POST',
              signal,
            );
            if (signal.aborted) return;
            setResult(null);
            if (offset !== 0) setOffset(0);
            else await load(signal);
          })
        }
      />
      {result && (
        <div className="notice" role="status">
          <strong>
            {result.matched
              ? t('条件已触发，仅生成本地DRAFT')
              : result.reason === 'EXPIRED'
                ? t('条件已到期，未生成草稿')
                : t('本次未触发')}
          </strong>
          <p>
            {result.condition.name} · {result.condition.id} · v{result.condition.revision} ·{' '}
            {result.quoteAuthority ?? t('未提供报价归属')}
          </p>
          {result.draft && (
            <p>
              {t(
                '本地草稿ID：{id}；没有确认令牌或自动提交。实际模拟执行仍需重新核对订单和独立人工确认。',
                { id: result.draft.id },
              )}
            </p>
          )}
          {result.repeated && <p>{t('重复事件，返回原结果，没有新草稿。')}</p>}
        </div>
      )}
      {page?.items.length === 0 && <p>{t('当前页没有条件记录。')}</p>}
      {page?.items.map((record) => (
        <ConditionalRecord
          key={`${record.id}:${record.revision}`}
          record={record}
          disabled={busy}
          onCancel={() =>
            run(async (signal) => {
              await client.write(
                `/api/human/local-conditions/${encodeURIComponent(record.id)}/cancel`,
                { allowedScopes, revision: record.revision },
                ConditionalWorkspaceRecordSchema,
                'POST',
                signal,
              );
              if (signal.aborted) return;
              setResult(null);
              await load(signal);
            })
          }
          onEvaluate={(input) =>
            run(async (signal) => {
              const value = await client.write(
                `/api/human/local-conditions/${encodeURIComponent(record.id)}/evaluate`,
                input,
                ConditionalWorkspaceResultSchema,
                'POST',
                signal,
              );
              if (signal.aborted) return;
              setResult(value);
              await load(signal);
            })
          }
        />
      ))}
      {page && (
        <div className="toolbar">
          <button
            type="button"
            disabled={busy || offset === 0}
            onClick={() => setOffset(Math.max(0, offset - 20))}
          >
            {t('条件上一页')}
          </button>
          <span>{t('偏移{offset} · 本页{count}条', { offset, count: page.items.length })}</span>
          <button
            type="button"
            disabled={busy || !page.hasMore}
            onClick={() => setOffset(offset + 20)}
          >
            {t('条件下一页')}
          </button>
        </div>
      )}
    </>
  );
}
export function ConditionalCreate({
  accounts,
  disabled,
  onCreate,
}: {
  accounts: readonly { id: string; name: string }[];
  disabled: boolean;
  onCreate: (input: ReturnType<typeof conditionalCreateInput>) => void;
}): ReactNode {
  const t = useI18n();
  const [kind, setKind] = useState('SINGLE');
  const [asset, setAsset] = useState('STOCK');
  const [error, setError] = useState<unknown>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setError(null);
    try {
      onCreate(conditionalCreateInput(new FormData(event.currentTarget)));
    } catch (failure) {
      setError(failure);
    }
  }
  return (
    <details>
      <summary>{t('创建本地条件规则')}</summary>
      <form
        aria-label={t('创建本地条件规则')}
        onSubmit={submit}
        onChange={(event) => {
          if (!(event.target instanceof HTMLInputElement && event.target.name === 'acknowledged'))
            setAcknowledged(false);
        }}
      >
        <fieldset disabled={disabled}>
          <legend>{t('明确规则与订单参数')}</legend>
          <div className="form-grid">
            <label>
              {t('规则名称')}
              <input name="name" required maxLength={200} />
            </label>
            <label>
              {t('类型')}
              <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="SINGLE">{t('单分支')}</option>
                <option value="OCO">{t('OCO止盈/止损互斥')}</option>
              </select>
            </label>
            <label>
              {t('本地模拟账户（选填）')}
              <select name="accountId" defaultValue="">
                <option value="">{t('不绑定，仅预演')}</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('资产')}
              <select name="assetClass" value={asset} onChange={(e) => setAsset(e.target.value)}>
                <option value="STOCK">{t('股票')}</option>
                <option value="OPTION">{t('期权')}</option>
              </select>
            </label>
            <label>
              {t('证券唯一代码')}
              <input name="symbol" required maxLength={40} />
            </label>
            <label>
              {t('方向')}
              <select name="side" required defaultValue="">
                <option value="" disabled>
                  {t('明确选择')}
                </option>
                <option value="BUY">BUY</option>
                <option value="SELL">SELL</option>
              </select>
            </label>
            <label>
              {t('开平仓')}
              <select name="positionEffect" required defaultValue="">
                <option value="" disabled>
                  {t('明确选择')}
                </option>
                <option value="OPEN" disabled={kind === 'OCO'}>
                  OPEN
                </option>
                <option value="CLOSE">CLOSE</option>
              </select>
            </label>
            <label>
              {t('数量（股票股数/期权张数）')}
              <input name="quantity" inputMode="numeric" required />
            </label>
            <label>
              {t('订单有效期')}
              <select name="timeInForce" required defaultValue="">
                <option value="" disabled>
                  {t('明确选择')}
                </option>
                <option value="DAY">DAY</option>
                <option value="GTC">GTC</option>
              </select>
            </label>
            <label>
              {t('规则截止ISO时间（必须含时区）')}
              <input name="expiresAt" required placeholder="YYYY-MM-DDTHH:mm:ss+08:00" />
            </label>
            <label>
              {t('报价最长有效秒数（1–86400）')}
              <input name="maxAgeSeconds" inputMode="numeric" required />
            </label>
            {kind === 'SINGLE' && (
              <label>
                {t('触发分支')}
                <select name="legType" required defaultValue="">
                  <option value="" disabled>
                    {t('明确选择')}
                  </option>
                  <option value="STOP_LIMIT">{t('止损限价')}</option>
                  <option value="TAKE_PROFIT_LIMIT">{t('止盈限价')}</option>
                </select>
              </label>
            )}
          </div>
          {asset === 'OPTION' && (
            <div className="form-grid">
              <label>
                Call/Put
                <select name="right" required defaultValue="">
                  <option value="" disabled>
                    {t('明确选择')}
                  </option>
                  <option value="CALL">CALL</option>
                  <option value="PUT">PUT</option>
                </select>
              </label>
              <label>
                {t('正股标的')}
                <input name="underlying" required />
              </label>
              <label>
                {t('已核实乘数')}
                <input name="multiplier" inputMode="numeric" required />
              </label>
              <label>
                {t('行权价USD')}
                <input name="strike" inputMode="decimal" required />
              </label>
              <label>
                {t('合约到期日')}
                <input name="expiration" type="date" required />
              </label>
              <label className="check">
                <input name="verified" type="checkbox" required />
                {t('已核实普通股票交割物和乘数')}
              </label>
            </div>
          )}
          {(kind === 'OCO' ? [t('止损分支'), t('止盈分支')] : [t('单分支')]).map((label, index) => (
            <fieldset key={`${kind}:${index}`}>
              <legend>{label}</legend>
              <div className="form-grid">
                <label>
                  {t('触发价（USD / 股或标的单位）')}
                  <input name={`trigger-${index}`} inputMode="decimal" required />
                </label>
                <label>
                  {t('限价（USD / 股或标的单位）')}
                  <input name={`limit-${index}`} inputMode="decimal" required />
                </label>
                <label>
                  {t('预估总费用USD（无费用填0）')}
                  <input name={`fees-${index}`} inputMode="decimal" required />
                </label>
              </div>
            </fieldset>
          ))}
          <p>
            {t(
              '限价不保证成交；OCO仅支持同一资产、账户、方向与数量的平仓计划。只检查指定报价，不证明期间曾触发或持续有效。',
            )}
          </p>
          <label className="check">
            <input
              name="acknowledged"
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              required
            />
            {t('我已核对这些参数，仅保存本地预演规则，不预留资源或提交订单')}
          </label>
          <button type="submit">{t('保存本地条件规则')}</button>
        </fieldset>
        <ErrorNotice error={error} />
      </form>
    </details>
  );
}
export function ConditionalRecord({
  record,
  disabled,
  onCancel,
  onEvaluate,
}: {
  record: ConditionalWorkspaceRecord;
  disabled: boolean;
  onCancel: () => void;
  onEvaluate: (input: ReturnType<typeof conditionalEvaluateInput>) => void;
}): ReactNode {
  const t = useI18n();
  const [error, setError] = useState<unknown>(null);
  const [eventId, setEventId] = useState(() => crypto.randomUUID());
  const [acknowledged, setAcknowledged] = useState(false);
  function evaluate(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setError(null);
    try {
      onEvaluate(conditionalEvaluateInput(new FormData(event.currentTarget), record, eventId));
    } catch (failure) {
      setError(failure);
    }
  }
  const quote = record.triggerQuote ?? record.lastQuote;
  return (
    <details className="panel">
      <summary>
        {record.name} · {record.kind} · {record.status} · v{record.revision}
      </summary>
      <p>
        {t('{id} · {symbol} · {asset} · 本地账户{account} · 截止{expires} · 报价最长{seconds}秒', {
          id: record.id,
          symbol: record.symbol,
          asset: record.assetClass,
          account: record.accountId ?? t('未绑定'),
          expires: record.expiresAt,
          seconds: record.maxAgeMs / 1000,
        })}
      </p>
      <div
        className="table-scroll conditional-table"
        tabIndex={0}
        role="region"
        aria-label={t('条件分支与订单，可左右滚动')}
      >
        <table>
          <thead>
            <tr>
              <th>{t('分支')}</th>
              <th>{t('状态')}</th>
              <th>{t('触发价USD')}</th>
              <th>{t('方向/开平')}</th>
              <th>{t('数量')}</th>
              <th>{t('限价USD')}</th>
              <th>{t('费用USD')}</th>
              <th>{t('有效期')}</th>
            </tr>
          </thead>
          <tbody>
            {record.legs.map((leg) => (
              <tr key={leg.id}>
                <td>{leg.type}</td>
                <td>{leg.status}</td>
                <td>{leg.triggerPrice}</td>
                <td>
                  {leg.order.side}/{leg.order.positionEffect}
                </td>
                <td>{leg.order.quantity}</td>
                <td>{leg.order.limitPrice}</td>
                <td>{leg.order.estimatedFees}</td>
                <td>{leg.order.timeInForce}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {record.legs[0]?.order.assetClass === 'OPTION' && (
        <p>
          {t(
            '合约：{underlying} · {right} · {expiration} · 行权价{strike} USD · 乘数{multiplier}',
            {
              underlying: record.legs[0].order.contract.underlying,
              right: record.legs[0].order.contract.right,
              expiration: record.legs[0].order.contract.expiration,
              strike: record.legs[0].order.contract.strike,
              multiplier: record.legs[0].order.contract.multiplier,
            },
          )}
        </p>
      )}
      {quote && (
        <p>
          {t('最近预演报价：{price} {unit} · {at} · {source} · {kind}', {
            price: quote.price,
            unit: quote.priceUnit,
            at: quote.asOf,
            source: quote.source,
            kind: quote.synthetic ? t('合成情景') : t('本人材料未独立核实'),
          })}
        </p>
      )}
      {record.draftId && (
        <p>
          {t('触发草稿{id}；此记录不证明草稿已获确认、成交或仍可使用。', { id: record.draftId })}
        </p>
      )}
      {record.status === 'ARMED' && (
        <>
          <button type="button" disabled={disabled} onClick={onCancel}>
            {t('取消本地条件规则')}
          </button>
          <form
            aria-label={t('预演条件{id}', { id: record.id })}
            onSubmit={evaluate}
            onChange={(event) => {
              if (!(
                event.target instanceof HTMLInputElement && event.target.name === 'acknowledged'
              )) {
                setAcknowledged(false);
                setEventId(crypto.randomUUID());
              }
            }}
          >
            <fieldset disabled={disabled}>
              <legend>{t('用一条明确报价预演')}</legend>
              <div className="form-grid">
                <label>
                  {t('报价（{unit}）', { unit: record.priceUnit })}
                  <input name="price" inputMode="decimal" required />
                </label>
                <label>
                  {t('报价ISO时间（必须含时区）')}
                  <input name="asOf" required placeholder="YYYY-MM-DDTHH:mm:ss+08:00" />
                </label>
                <label>
                  {t('报价来源说明')}
                  <input name="source" required maxLength={300} />
                </label>
                <label>
                  {t('材料性质')}
                  <select name="sourceKind" required defaultValue="">
                    <option value="" disabled>
                      {t('明确选择')}
                    </option>
                    <option value="SYNTHETIC">{t('合成情景')}</option>
                    <option value="USER_REPORTED_UNVERIFIED">{t('本人材料，未独立核实')}</option>
                  </select>
                </label>
              </div>
              <label className="check">
                <input
                  name="acknowledged"
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                  required
                />
                {t('确认报价身份与单位，仅触发本地草稿，不授权交易')}
              </label>
              <button type="submit">{t('预演这一条报价')}</button>
            </fieldset>
          </form>
        </>
      )}
      <ErrorNotice error={error} />
    </details>
  );
}
