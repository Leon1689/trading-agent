import { AllocationFunding, type FundingSelection } from './AllocationFunding.tsx';
import { AllocationMixedFields, AllocationMixedView } from './AllocationMixed.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import type { Translate } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { RunDiagnosticsView } from '../../shared/RunDiagnosticsView.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { z } from 'zod';
import {
  AllocationDraftResultSchema,
  AllocationListSchema,
  AllocationPlanSchema,
  AllocationReportSchema,
} from '../../../../../packages/contracts/src/strategy-allocation.ts';
import type {
  AllocationPlan,
  AllocationReport,
} from '../../../../../packages/contracts/src/strategy-allocation.ts';
import { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { AllocationPlanForm } from './AllocationPlanForm.tsx';
import type { StrategyChoice } from './AllocationPlanForm.tsx';
import { allocationMoney, allocationSnapshot } from './allocation-input.ts';
import {
  AllocationOrderFields,
  AllocationOrderReservationView,
} from './AllocationOrderReservations.tsx';
const strategyList = z.array(
  z
    .object({
      id: z.string(),
      versionId: z.string().optional(),
      fields: z.object({ name: z.string().optional() }).passthrough().optional(),
    })
    .passthrough(),
);
const reasons: Record<string, MessageKey> = {
  ALLOCATION_MIXED_IDENTITY: '请核对目标类别、合约代码、行权价、标的和挂单方向。',
  ALLOCATION_MIXED_COVER: '挂单和交割同时占用的股票超过现有持仓。',
  ALLOCATION_OPTION_EXPIRY: '合约已到期或到达 UTC 到期日，请先更新交割状态。',
  ALLOCATION_OPTION_ORDER: '期权挂单方向、开平或剩余张数与持仓不符。',
  ALLOCATION_SHORT_TARGET: '同一空头合约不能同时设为多头目标。',
  ALLOCATION_DRAFT_LIMIT: '数量或价格超出草稿范围，请调整资金计划。',
  ALLOCATION_DRAFT_CONFLICT: '同一时点的草稿参数不同，请核对原草稿并更新快照。',
  OPEN_MIXED_ORDER: '该证券或合约有挂单，暂不新增调整。',
  SHORT_DELIVERY_ONLY: '仅保留空头交割担保，不推算平仓或新增空头。',
  PHYSICAL_SHARE_COVER: '股票需用于交割或已列为拟卖出，限制了本次调整。',
  CONFIGURATION_REQUIRES_REVIEW: '配置已保存，等待核对快照',
  HUMAN_REQUEST: '本人主动暂停',
  ALLOCATION_PAUSE_LINE: '快照净值已低于暂停线',
  ALLOCATION_STALE_SNAPSHOT: '数据过期或来自未来，请更新快照',
  ALLOCATION_SNAPSHOT_REQUIRED: '缺少完整账户快照',
  ALLOCATION_FUNDING: '资金或现金保留额不足',
  ALLOCATION_MISSING_PRICE: '有目标标的缺少价格',
  STRATEGY_NOT_READY: '策略尚未完整接受或已经归档',
  PAPER_ACCOUNT_DENIED: '此模拟账户当前未获授权',
  CURRENT_CASH_ONLY: '现有现金不足，不使用预计卖出收入',
  PARTIAL_CURRENT_CASH_ONLY: '现有现金只支持部分调整',
  BELOW_MINIMUM_OR_FEES: '低于最小金额或不足以覆盖费用',
  OPEN_STOCK_ORDER: '已有挂单，暂不新增该标的调整；请先核对更新后的快照',
  ALLOCATION_ORDER_IDENTITY: '挂单身份重复或标的未列入完整持仓',
  ALLOCATION_ORDER_CASH: '挂单现金占用不足以覆盖限价本金或超过总现金',
  ALLOCATION_ORDER_SHARES: '卖出挂单超过当前持仓，不能依赖未成交买单覆盖',
};
const reasonLabel = (value: string, t: Translate): string => {
  const key = reasons[value];
  return key ? t(key) : value;
};
export function AllocationReportView({
  report,
  canDraft,
  busy,
  onDraft,
}: {
  report: AllocationReport;
  canDraft: boolean;
  busy: boolean;
  onDraft(symbol: string): void;
}): ReactNode {
  const t = useI18n();
  return (
    <section aria-label={t('跨策略核对清单')}>
      <h4>
        {report.status === 'REVIEW_REQUIRED'
          ? t('待核对调整清单')
          : report.status === 'PAUSED'
            ? t('已触发暂停线')
            : t('检查未通过')}
      </h4>
      <p>
        {report.accountId} · {report.createdAt} ·{' '}
        {report.reason ? reasonLabel(report.reason, t) : t('未提交任何订单')}
      </p>
      <p>
        {t('快照：')}
        {report.snapshot?.asOf ?? t('缺失')} · {report.snapshot?.source ?? t('缺失')}
        {t('。用户确认数据，不是实时券商余额。')}
      </p>
      <RunDiagnosticsView value={report.diagnostics} />
      {report.calculation && (
        <>
          <p>
            {t('快照净值 USD')} {allocationMoney(report.calculation.navMinor)}
            {t('；分配资金 USD')} {allocationMoney(report.calculation.allocatedMinor)}
            {t('；买入后总现金 USD')} {allocationMoney(report.calculation.cashAfterBuysMinor)}。
          </p>
          <AllocationOrderReservationView report={report} />
          <AllocationMixedView report={report} />
          <ul>
            {report.calculation.funds.map((row) => (
              <li key={row.strategyVersionId}>
                {row.strategyVersionId}：USD {allocationMoney(row.amountMinor)}
              </li>
            ))}
          </ul>
          <div
            className="table-scroll allocation-adjustment-table"
            tabIndex={0}
            role="region"
            aria-label={t('预计调整与草稿，可左右滚动')}
          >
            <table>
              <caption>{t('预计调整与逐项草稿')}</caption>
              <thead>
                <tr>
                  <th>{t('代码')}</th>
                  <th>{t('方向')}</th>
                  <th>{t('股数或合约张数')}</th>
                  <th>{t('参考价 USD')}</th>
                  <th>{t('操作')}</th>
                </tr>
              </thead>
              <tbody>
                {report.calculation.adjustments.map((row) => (
                  <tr key={row.symbol}>
                    <td>
                      {row.assetClass && <small>{row.assetClass} · </small>}
                      {row.symbol}
                      {row.option && (
                        <div>
                          {row.option.underlyingSymbol} {row.option.expiration} {row.option.right}{' '}
                          {allocationMoney(row.option.strikeMinor)} × {row.option.multiplier}
                        </div>
                      )}
                    </td>
                    <td>{row.side === 'BUY' ? t('买入') : t('卖出')}</td>
                    <td>{row.quantity}</td>
                    <td>
                      {allocationMoney(row.priceMinor)}
                      {row.assetClass && (
                        <div>
                          {t('本金 {cash}，费用 {fee}', {
                            cash: allocationMoney(row.notionalMinor),
                            fee: allocationMoney(row.feeMinor),
                          })}
                        </div>
                      )}
                    </td>
                    <td>
                      <button disabled={!canDraft || busy} onClick={() => onDraft(row.symbol)}>
                        {t('转交 {symbol} 草稿', { symbol: row.symbol })}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!report.calculation.adjustments.length && <p>{t('当前没有可调整项目。')}</p>}
          {report.calculation.skipped.map((row) => (
            <p key={row.symbol}>
              {row.symbol}：{reasonLabel(row.reason, t)}
            </p>
          ))}
        </>
      )}
      <p>
        {t(
          '预计卖出收入不为买入提供资金。合约、实时价格、现金占用、滑点和费用仍需重新核对；草稿转交后在收件箱逐笔预览并点击 Human in the loop。暂停本计划不会撤销已有订单或停用独立策略监控。',
        )}
      </p>
    </section>
  );
}
function SnapshotForm({
  plan,
  busy,
  onSave,
}: {
  plan: AllocationPlan;
  busy: boolean;
  onSave(form: FormData): Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [hasOrders, setHasOrders] = useState(false);
  const [mixed, setMixed] = useState(false);
  const [declarationKey, setDeclarationKey] = useState(0);
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void onSave(new FormData(event.currentTarget));
  }
  return (
    <form
      aria-label={t('{name} 数据快照', { name: plan.name })}
      onSubmit={submit}
      onChange={(event) => {
        const target = event.target;
        if (
          (target instanceof HTMLInputElement && target.type !== 'checkbox') ||
          target instanceof HTMLTextAreaElement
        )
          setDeclarationKey((value) => value + 1);
      }}
    >
      <fieldset disabled={busy}>
        <legend>{t('提供完整账户快照')}</legend>
        <label className="check">
          <input
            name="mixed"
            type="checkbox"
            checked={mixed}
            onChange={(event) => {
              setMixed(event.target.checked);
              setHasOrders(false);
              setDeclarationKey((v) => v + 1);
            }}
          />
          {t('包含 ETF 或标准期权，统一核对资金和股票占用')}
        </label>
        {!mixed && (
          <label className="check">
            <input
              name="hasOpenOrders"
              type="checkbox"
              checked={hasOrders}
              onChange={(event) => {
                setHasOrders(event.target.checked);
                setDeclarationKey((value) => value + 1);
              }}
            />
            {t('本次快照包含已核对的未完成股票限价单')}
          </label>
        )}
        <div className="form-grid">
          <label>
            {t('快照时间（ISO，含时区）')}
            <input name="asOf" required />
          </label>
          <label>
            {t('数据来源')}
            <input name="source" required maxLength={300} />
          </label>
          <label>
            {mixed
              ? t('扣除所有预留之前的总现金（USD）')
              : hasOrders
                ? t('扣除挂单占用之前的总现金（USD）')
                : t('可用现金（USD）')}
            <input
              key={String(hasOrders) + String(mixed)}
              name="cash"
              inputMode="decimal"
              required
            />
          </label>
        </div>
        {mixed ? (
          <AllocationMixedFields declarationKey={declarationKey} />
        ) : (
          <>
            <label>
              {t('每行「代码,整数股数,单股美元价格」，零持仓目标也要填写')}
              <textarea name="positions" required rows={4} maxLength={30000} />
            </label>
            {hasOrders && <AllocationOrderFields declarationKey={declarationKey} />}
            <div key={declarationKey}>
              <label className="check">
                <input name="complete" type="checkbox" required />
                {t('我已列出完整账户持仓，仅含 USD 多头股票整股。')}
              </label>
              <label className="check">
                <input name="obligations" type="checkbox" required />
                {hasOrders
                  ? t('除上方已列股票限价挂单外，没有期权义务、融资或其他资金占用。')
                  : t('已核对没有未完成订单、期权义务、融资或其他资金占用。')}
              </label>
            </div>
          </>
        )}
        <button>{t('保存已核对快照')}</button>
      </fieldset>
    </form>
  );
}
export function StrategyAllocation({
  client,
  selection,
}: {
  client: ApiClient;
  selection?: FundingSelection;
}): ReactNode {
  const t = useI18n();
  const [granted, setGranted] = useState(false);
  const [trade, setTrade] = useState(false);
  const [funding, setFunding] = useState(false);
  useEffect(
    () => setFunding(false),
    [selection?.accountId, selection?.selectionRevision, selection?.permission, granted],
  );
  const [data, setData] = useState<z.infer<typeof AllocationListSchema> | null>(null);
  const [strategies, setStrategies] = useState<StrategyChoice[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const scopes = ['portfolio', 'compute'];
  const reload = useCallback(
    async (signal: AbortSignal) => {
      const [result, versions] = await Promise.all([
        client.get(
          '/api/strategy-allocations?allowedScopes=portfolio,compute',
          AllocationListSchema,
          signal,
        ),
        client.get('/api/strategies', strategyList, signal),
      ]);
      if (signal.aborted) return;
      setData(result);
      setStrategies(
        versions
          .filter((row) => row.versionId)
          .map((row) => ({
            id: row.id,
            versionId: row.versionId!,
            name: row.fields?.name ?? row.id,
          })),
      );
    },
    [client],
  );
  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    setData(null);
    setError(null);
    setDraftId(null);
    setTrade(false);
    if (granted)
      void reload(request.signal).catch((failure) => {
        if (!request.signal.aborted) setError(failure);
      });
    return () => request.abort();
  }, [granted, reload]);
  async function perform(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    const signal = controller.current?.signal;
    if (busy || !granted || !signal || signal.aborted) return;
    setBusy(true);
    setError(null);
    setDraftId(null);
    try {
      await work(signal);
      if (!signal.aborted) await reload(signal);
    } catch (failure) {
      if (!signal.aborted) {
        setError(failure);
        try {
          await reload(signal);
        } catch {
          /* Preserve the command failure. */
        }
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  const mutation = (
    plan: AllocationPlan,
  ): { id: string; expectedRevision: number; allowedScopes: string[] } => ({
    id: plan.id,
    expectedRevision: plan.revision,
    allowedScopes: scopes,
  });
  return (
    <section className="panel" aria-label={t('跨策略资金与再平衡')}>
      <h3>{t('跨策略资金与再平衡')}</h3>
      <p>{t('把多个固定策略版本的资金权重合并为同一账户的核对清单。读取资金计划需单独授权。')}</p>
      <label className="check">
        <input
          type="checkbox"
          checked={granted}
          disabled={busy}
          onChange={(event) => setGranted(event.target.checked)}
        />
        {t('允许本界面读取私人策略和资金计划')}
      </label>
      <ErrorNotice error={error} />
      {draftId && (
        <p role="status">
          {t('草稿 {id} 已转交，请在收件箱核对合约与预览。未提交订单。', { id: draftId })}
        </p>
      )}
      {granted && data && (
        <>
          {!data.schedulingEnabled && (
            <p role="status">{t('部署调度器当前关闭，定时检查不会运行；仍可手动生成清单。')}</p>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={trade}
              disabled={busy}
              onChange={(event) => setTrade(event.target.checked)}
            />
            {t('允许逐项转交订单草稿；不授予下单确认')}
          </label>
          {selection && (
            <label className="check">
              <input
                type="checkbox"
                checked={funding}
                disabled={busy || !selection.permission || !selection.accountId}
                onChange={(e) => setFunding(e.target.checked)}
              />
              {t('允许本次资金复核读取交易草稿及本地订单记录，不授予提交权限')}
            </label>
          )}
          <button disabled={busy} onClick={() => setEditing('NEW')}>
            {t('新建资金计划')}
          </button>
          {editing === 'NEW' && (
            <AllocationPlanForm
              strategies={strategies}
              busy={busy}
              onError={setError}
              onSave={(configuration) =>
                perform(async (signal) => {
                  await client.write(
                    '/api/strategy-allocations',
                    { expectedRevision: 0, configuration, allowedScopes: scopes },
                    AllocationPlanSchema,
                    'POST',
                    signal,
                  );
                  setEditing(null);
                })
              }
            />
          )}
          {data.plans.map((plan) => (
            <article className="panel allocation-article" key={plan.id}>
              <h4>
                {plan.name} · {plan.accountId}
              </h4>
              <p>
                {t('版本')} {plan.revision} · {plan.state === 'PAUSED' ? t('已暂停') : t('已启用')}{' '}
                · {plan.pauseReason ? reasonLabel(plan.pauseReason, t) : t('等待检查')}
                {t('；下次：')}
                {plan.nextRunAt ?? t('未安排')}
              </p>
              <p>
                {t('仅限 PAPER 研究，LIVE 未授权、未验收。')} · USD{' '}
                {allocationMoney(plan.capitalMinor)} · {t('低于此快照净值暂停（USD）')}{' '}
                {allocationMoney(plan.pauseBelowNavMinor)}
              </p>
              {plan.schedule && (
                <p>
                  {t('再平衡频率')} ·{' '}
                  {plan.schedule.kind === 'WEEKLY'
                    ? t('每周') + ' ' + plan.schedule.weekday
                    : plan.schedule.kind === 'MONTHLY'
                      ? t('每月') + ' ' + plan.schedule.monthDay
                      : t('每日')}{' '}
                  · {plan.schedule.timeZone} {plan.schedule.localTime}
                </p>
              )}
              <button
                disabled={busy}
                onClick={() => setEditing(editing === plan.id ? null : plan.id)}
              >
                {t('修改资金配置')}
              </button>
              {editing === plan.id && (
                <AllocationPlanForm
                  key={plan.revision}
                  initial={plan}
                  strategies={strategies}
                  busy={busy}
                  onError={setError}
                  onSave={(configuration) =>
                    perform(async (signal) => {
                      await client.write(
                        '/api/strategy-allocations',
                        { ...mutation(plan), configuration },
                        AllocationPlanSchema,
                        'POST',
                        signal,
                      );
                      setEditing(null);
                    })
                  }
                />
              )}
              <SnapshotForm
                plan={plan}
                busy={busy}
                onSave={(form) =>
                  perform(async (signal) => {
                    await client.write(
                      '/api/strategy-allocations/snapshot',
                      { ...mutation(plan), snapshot: allocationSnapshot(form, plan.accountId) },
                      AllocationPlanSchema,
                      'POST',
                      signal,
                    );
                  })
                }
              />
              <div className="actions">
                <button
                  disabled={busy}
                  onClick={() => {
                    void perform(async (signal) => {
                      await client.write(
                        `/api/strategy-allocations/${plan.state === 'PAUSED' ? 'resume' : 'pause'}`,
                        mutation(plan),
                        AllocationPlanSchema,
                        'POST',
                        signal,
                      );
                    });
                  }}
                >
                  {plan.state === 'PAUSED' ? t('恢复核对计划') : t('暂停核对计划')}
                </button>
                <button
                  disabled={busy || plan.state !== 'ACTIVE'}
                  onClick={() => {
                    void perform(async (signal) => {
                      await client.write(
                        '/api/strategy-allocations/run',
                        mutation(plan),
                        AllocationReportSchema,
                        'POST',
                        signal,
                      );
                    });
                  }}
                >
                  {t('生成当前核对清单')}
                </button>
              </div>
              {data.reports
                .filter((report) => report.id === plan.lastReportId)
                .map((report) => (
                  <AllocationReportView
                    key={report.id}
                    report={report}
                    busy={busy}
                    canDraft={
                      trade && plan.state === 'ACTIVE' && report.status === 'REVIEW_REQUIRED'
                    }
                    onDraft={(symbol) => {
                      void perform(async (signal) => {
                        const value = await client.write(
                          '/api/strategy-allocations/draft',
                          {
                            ...mutation(plan),
                            reportId: report.id,
                            symbol,
                            allowedScopes: [...scopes, 'trade'],
                          },
                          AllocationDraftResultSchema,
                          'POST',
                          signal,
                        );
                        if (!signal.aborted) setDraftId(value.draftId);
                      });
                    }}
                  />
                ))}
              {selection &&
                data.reports
                  .filter((r) => r.id === plan.lastReportId)
                  .map((r) => (
                    <AllocationFunding
                      key={JSON.stringify([
                        plan.id,
                        plan.revision,
                        r.id,
                        selection,
                        funding,
                        draftId,
                        busy,
                      ])}
                      client={client}
                      plan={plan}
                      report={r}
                      selection={selection}
                      canRead={funding}
                      busy={busy}
                    />
                  ))}
            </article>
          ))}
          {!data.plans.length && (
            <p>{t('尚无资金计划。请先在对话中保存完整策略，再建立资金分配。')}</p>
          )}
        </>
      )}
    </section>
  );
}
