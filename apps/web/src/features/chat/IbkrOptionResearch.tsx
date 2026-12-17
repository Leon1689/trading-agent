import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  IbkrOptionQuerySchema,
  IbkrOptionReportSchema,
} from '../../../../../packages/contracts/src/ibkr-option-research.ts';
import {
  TaskResultSchema,
  type TaskResult,
} from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';
import { UiInputError } from '../../shared/input-error.ts';
const feeds = {
  FROZEN: '冻结',
  DELAYED_FROZEN: '延迟冻结',
  REALTIME: '供应商标记实时',
  NOT_SUBSCRIBED: '未订阅',
  INCOMPLETE: '行情不完整',
  UNKNOWN: '状态未知',
  DELAYED: '延迟',
} as const;
const filters = {
  UNFILTERED: '未指定流动性条件',
  WITHIN_FILTER: '符合所填筛选条件',
  EXCLUDED: '不符合条件',
  INCOMPLETE: '数据不足，无法确认',
} as const;
export function IbkrOptionTable({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const parsed = IbkrOptionReportSchema.safeParse(value);
  if (!parsed.success) return <p role="alert">{t('期权查询结果无法核验。')}</p>;
  const q = parsed.data;
  return (
    <section className="ibkr-options" aria-label={t('IBKR 模拟账户期权资料')}>
      <h4>
        {q.query.symbol} · {q.listing} · IBKR PAPER
      </h4>
      <p>
        {t('标的合约')} {q.underlyingConid} · {t('查询时点')} {q.checkedAt}
      </p>
      <p>
        {t('可选月份')} · {q.months.join(' / ')}
      </p>
      {q.rules && (
        <details open>
          <summary>
            {t('券商报告的订单类型')} · {q.rules.conid} ·{' '}
            {q.rules.side === 'BUY' ? t('买入方向') : t('卖出方向')}
          </summary>
          <p>{q.rules.types.join(' · ') || t('未报告')}</p>
          <p>
            {t('有效期（单独报告）')} · {q.rules.timeInForce.join(' · ') || t('未报告')}
          </p>
          <p>{t('未验证原生 OCO 或多腿能力，交易审批未开放。')}</p>
        </details>
      )}
      {q.query.month && (
        <details open={!q.query.strike}>
          <summary>
            {q.query.month} · {t('行权价列表')} · USD
          </summary>
          <p>CALL · {q.calls.join(' / ') || '—'}</p>
          <p>PUT · {q.puts.join(' / ') || '—'}</p>
        </details>
      )}
      {q.query.strike && (
        <>
          <p>
            {q.query.right} · {q.query.strike} USD ·{' '}
            {t('已核对 {shown} / {total} 个期限匹配的合约', {
              shown: String(q.contracts.length),
              total: String(q.candidates),
            })}
          </p>
          {q.contracts.length > 0 && (
            <div className="table-scroll reply-table" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th>{t('到期日 / 合约')}</th>
                    <th>{t('买价 / 卖价')}</th>
                    <th>IV %</th>
                    <th>Delta</th>
                    <th>Gamma</th>
                    <th>Theta</th>
                    <th>Vega</th>
                    <th>OI</th>
                    <th>{t('成交量')}</th>
                    <th>{t('更新时间与筛选')}</th>
                  </tr>
                </thead>
                <tbody>
                  {q.contracts.map((c) => (
                    <tr key={c.conid}>
                      <td>
                        {c.expiration}
                        <br />
                        {c.conid} × {c.multiplier}
                      </td>
                      <td>
                        {c.bid ?? '—'} / {c.ask ?? '—'}
                      </td>
                      <td>{c.ivPercent ?? '—'}</td>
                      <td>{c.delta ?? '—'}</td>
                      <td>{c.gamma ?? '—'}</td>
                      <td>{c.theta ?? '—'}</td>
                      <td>{c.vega ?? '—'}</td>
                      <td>
                        <span>{c.openInterestRaw ?? '—'}</span>
                        <small className="ibkr-precision">
                          {c.openInterestExact !== null
                            ? t('精确张数')
                            : c.openInterestRaw !== null
                              ? t('供应商缩写 · 不用于精确筛选')
                              : t('未报告可用张数')}
                        </small>
                      </td>
                      <td>{c.volume ?? '—'}</td>
                      <td>
                        {t(feeds[c.feed])} {c.availability ?? ''}
                        <br />
                        {t('IBKR 快照')} {c.updatedAt ?? '—'}
                        <br />
                        {t(filters[c.filter])}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p>
            {t('独立字段时点未知')}
            {q.contracts.some((row) =>
              ['FROZEN', 'DELAYED', 'DELAYED_FROZEN'].includes(row.feed),
            ) && <> · {t('冻结或延迟报价不作为实时筛选依据。')}</>}
          </p>
          <details>
            <summary>{t('查看 IBKR 字段、单位和时点')}</summary>
            <p>
              {t(
                'Delta 是期权价格对标的价格的变化率，Gamma 是 Delta 对标的价格的变化率。Vega 对应隐含波动率变化一个百分点。',
              )}
            </p>
            <p>
              {t(
                'Theta 的时间单位未核实。Greeks 未乘合约乘数。更新时间属于合约快照，各字段的独立时点未知。',
              )}
            </p>
            <p>
              IV 7633 · Delta 7308 · Gamma 7309 · Theta 7310 · Vega 7311 · OI 7638 · {t('成交量')}{' '}
              7762
            </p>
          </details>
          <p>
            {t(
              'IV 按百分数展示。Greeks 和 OI 保留 IBKR 报值。缩写的 OI 不用于精确筛选，空项不算零。报价不能作为订单确认。',
            )}
          </p>
        </>
      )}
    </section>
  );
}
export function IbkrOptionWorkbench({
  client,
  accountId,
  selectionRevision,
  scopes,
}: {
  client: ApiClient;
  accountId: string;
  selectionRevision: number;
  scopes: readonly string[];
}): ReactNode {
  const t = useI18n();
  const allowed = !!accountId && ['broker', 'market', 'compute'].every((k) => scopes.includes(k));
  const request = useRef<AbortController | null>(null);
  const [result, setResult] = useState<TaskResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    setResult(null);
    setError(null);
    setBusy(false);
    return () => request.current?.abort();
  }, [accountId, selectionRevision, allowed, client]);
  async function run(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (busy || !allowed) return;
    const data = new FormData(e.currentTarget);
    const raw = (k: string): string =>
      String(data.get(k) ?? '')
        .trim()
        .toUpperCase();
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;
    setBusy(true);
    setResult(null);
    setError(null);
    try {
      const fields: Record<string, unknown> = { symbol: raw('optionTicker') };
      for (const key of ['month', 'right', 'strike', 'expiration', 'rulesSide'])
        if (raw('option-' + key)) fields[key] = raw('option-' + key);
      for (const key of [
        'limit',
        'minDays',
        'maxDays',
        'minOpenInterest',
        'minVolume',
        'maxRelativeSpread',
      ]) {
        const x = raw('option-' + key);
        if (x) fields[key] = /^\d+(?:\.\d+)?$/.test(x) ? Number(x) : x;
      }
      if (
        fields.rulesSide &&
        (fields.month || fields.right || fields.strike || fields.expiration) &&
        !(fields.month && fields.right && fields.strike && fields.expiration)
      )
        throw new UiInputError('查询期权订单类型还需指定合约月份、到期日、方向和行权价。');
      const parsed = IbkrOptionQuerySchema.safeParse(fields);
      if (!parsed.success)
        throw new UiInputError(
          '先填股票查月份，再选月份查行权价。查询行情或筛选需同时提供方向和行权价。',
        );
      const report = await client.write(
        '/api/tasks/research_market',
        {
          selection: { accountId, revision: selectionRevision },
          allowedScopes: ['market', 'compute', 'broker'],
          input: { question: t('IBKR 模拟账户期权资料'), ibkrOptions: parsed.data },
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) setResult(report);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <details>
      <summary>{t('IBKR 期权链与流动性筛选')}</summary>
      {!allowed ? (
        <p>
          {t('请先在持仓简报选定 PAPER 账户，在本轮权限中允许市场数据、确定性计算和券商只读。')}
        </p>
      ) : (
        <>
          <p>{t('先填股票查月份，再选月份查行权价。查询行情或筛选需同时提供方向和行权价。')}</p>
          <form onSubmit={(e) => void run(e)} onChange={() => setResult(null)}>
            <fieldset disabled={busy} className="form-grid">
              <label>
                {t('股票代码')}
                <input required name="optionTicker" placeholder="AAPL" maxLength={24} />
              </label>
              <label>
                {t('合约订单类型（可选）')}
                <select name="option-rulesSide" defaultValue="">
                  <option value="">{t('不查订单类型')}</option>
                  <option value="BUY">{t('买入方向')}</option>
                  <option value="SELL">{t('卖出方向')}</option>
                </select>
              </label>
              <label>
                {t('合约月份')}
                <input name="option-month" placeholder="JAN27" maxLength={5} />
              </label>
              <label>
                {t('期权方向')}
                <select name="option-right" defaultValue="">
                  <option value="">—</option>
                  <option>CALL</option>
                  <option>PUT</option>
                </select>
              </label>
              <label>
                {t('行权价')} · USD
                <input name="option-strike" inputMode="decimal" />
              </label>
              <label>
                {t('到期日')}
                <input name="option-expiration" type="date" />
              </label>
              {(
                [
                  ['limit', '最多查看合约数'],
                  ['minDays', '最少剩余天数'],
                  ['maxDays', '最多剩余天数'],
                  ['minOpenInterest', '最低精确未平仓量'],
                  ['minVolume', '最低成交量'],
                  ['maxRelativeSpread', '最大相对价差，0.1 表示 10%'],
                ] as const
              ).map(([name, label]) => (
                <label key={name}>
                  {t(label)}
                  <input
                    name={'option-' + name}
                    inputMode="decimal"
                    placeholder={name === 'limit' ? '8' : ''}
                  />
                </label>
              ))}
            </fieldset>
            <button type="submit" disabled={busy}>
              {busy ? t('正在读取…') : t('仅从 IBKR 查询，不发送模型')}
            </button>
          </form>
          <ErrorNotice error={error} />
          {result?.task === 'research_market' && result.data?.ibkrOptions && (
            <IbkrOptionTable value={result.data.ibkrOptions} />
          )}
          {result?.missing.map((i, n) => (
            <p key={n}>
              {i.field} · {i.reason}
            </p>
          ))}
        </>
      )}
    </details>
  );
}
