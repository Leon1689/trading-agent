import { useState, useRef, useEffect } from 'react';
import type { ReactNode } from 'react';
import type {
  AllocationPlan,
  AllocationReport,
} from '../../../../../packages/contracts/src/strategy-allocation.ts';
import {
  AllocationFundingReviewSchema,
  type AllocationFundingReview,
} from '../../../../../packages/contracts/src/allocation-funding.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { allocationMoney } from './allocation-input.ts';
const failures: Record<AllocationFundingReview['issues'][number], MessageKey> = {
  READ_SCOPE: '缺少账户只读权限。',
  SOURCE: '只读来源或所选会话无法证明这是 PAPER 账户。',
  TIME: '现金、可用资金或来源时点不明、已过期或在未来。',
  CURRENCY: '需要完整的单一 USD 现金口径。',
  CASH: '总现金与计划不一致，或已结算金额未知。',
  FUNDS: '券商未提供可核对的 USD 可用资金。',
  HOLDINGS: '持仓不齐、数量不同或市值无法精确核对。',
  OPEN_ORDERS: '限价挂单范围、身份、方向、价格或剩余数量无法核对。',
  LOCAL_ORDERS: '有本地已提交订单或成交尚未被这份材料覆盖。',
  NAV: '净值未知或不足以覆盖计划资金。',
  PAUSE_LINE: '当前账户净值低于计划暂停线，停止转交复核。',
  DRAFT_REQUIRED: '先转交本行的未批准草稿，再核对执行差异。',
  DRAFT_TERMS: '草稿参数已偏离原计划，请核对数量、价格、方向和合约。',
  PREVIEW_FEES: '预览佣金口径未知或高于计划费用。',
  PREVIEW_REQUIRED: '请先在收件箱补齐合约和时段，并生成本条 PAPER 预览。',
  PREVIEW_EXPIRED: '订单预览过期，请重新预览后核对。',
  PLAN_STALE: '本人计划快照已过期，请更新计划和清单。',
  RESERVES: '已结算现金或可用资金不足以覆盖整份清单。',
  CONTRACT: '证券身份、合约或交割单位与计划不符。',
};
export interface FundingSelection {
  accountId: string;
  selectionRevision: number;
  snapshotId: string;
  permission: boolean;
}
export function FundingComparison({ value: v }: { value: AllocationFundingReview }): ReactNode {
  const t = useI18n();
  const usd = (amount: string | null): string =>
    amount === null ? t('未知') : 'USD ' + allocationMoney(amount);
  return (
    <section aria-label={t('资金复核结果')} className="allocation-mixed">
      <h5>
        {v.status === 'BLOCKED'
          ? t('暂不能通过资金复核')
          : v.status === 'RECORDED'
            ? t('已记录本次复核，订单仍未批准')
            : t('等本人核对来源和差异')}
      </h5>
      <p>
        {v.accountId} · {v.symbol} ·{' '}
        {v.evidence === 'SYNTHETIC_FIXTURE' ? t('合成材料，仅供测试') : v.evidence} ·{' '}
        {v.environment}
      </p>
      <p>
        {t('计划时点')} {v.planAsOf}
        <br />
        {t('只读快照')} {v.snapshotId} · {t('接收时点')} {v.receivedAt ?? t('未知')}
        <br />
        {t('现金时点')} {v.cashAsOf ?? t('未知')} · {t('可用资金时点')} {v.fundsAsOf ?? t('未知')}
      </p>
      <p>
        {t('挂单覆盖范围')} ·{' '}
        {v.orderCoverage === 'REPORTED_COMPLETE'
          ? t('来源声明完整')
          : v.orderCoverage === 'LIMITED'
            ? t('仅限可见范围')
            : t('未知')}{' '}
        · {v.atomic ? t('来源声明同一时点') : t('多次读取，时点可能不同')}
      </p>
      {v.issues.length > 0 && (
        <ul>
          {v.issues.map((issue) => (
            <li key={issue}>
              {t(failures[issue])} <small>{issue}</small>
            </li>
          ))}
        </ul>
      )}
      <dl>
        {(
          [
            [t('计划总现金'), v.planCashMinor],
            [t('只读总现金'), v.cashMinor],
            [t('现金差额'), v.cashChangeMinor],
            [t('计划快照净值'), v.planNavMinor],
            [t('按持仓和现金重算净值'), v.navMinor],
            [t('净值差额'), v.navChangeMinor],
            [t('计划暂停线'), v.pauseBelowNavMinor],
            [t('已结算现金'), v.settledMinor],
            [t('账户可用资金'), v.availableFundsMinor],
            [t('购买力，仅供对照'), v.buyingPowerMinor],
            [t('已有占用及计划保留'), v.existingReserveMinor],
            [t('复核可分配上限'), v.spendableMinor],
            [t('清单新增资金需求'), v.requiredMinor],
            [t('覆盖清单后余量'), v.residualMinor],
            [t('本行计划本金'), v.linePrincipalMinor],
            [t('本行草稿本金'), v.draftPrincipalMinor],
            [t('本行预计费用'), v.lineFeeMinor],
            [t('预览佣金上取整至分'), v.previewFeeMinor],
          ] as const
        ).map(([name, amount]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{usd(amount)}</dd>
          </div>
        ))}
      </dl>
      <p>
        {t(
          '总现金与已结算现金取较低值，扣除已有挂单及交割占用后，再与可用资金取较低值，最后扣计划保留。买卖均预留费用，不计预计卖出款。',
        )}
      </p>
      <p>
        {t('草稿')} {v.draftId ?? t('未知')} · {v.draftStatus ?? t('未知')} · {t('预览到期')}{' '}
        {v.previewExpiresAt ?? t('未知')}
      </p>
      <details>
        <summary>{t('核对持仓与未完成订单数量')}</summary>
        <p>
          {t(
            '每行显示计划数量和只读数量。其他已提交记录 {count} 条，其中待解决 {unresolved} 条。',
            { count: v.otherSubmitted, unresolved: v.unresolved },
          )}
        </p>
        <ul>
          {v.positions.map((row) => (
            <li key={row.symbol}>
              {row.symbol} · {row.planned ?? t('未知')} / {row.observed ?? t('未知')} ·{' '}
              {row.matches ? t('一致') : t('待核对')}
            </li>
          ))}
        </ul>
        <ul>
          {v.orders.map((row) => (
            <li key={row.orderId}>
              {row.orderId} · {row.planned ?? t('未知')} / {row.observed ?? t('未知')} ·{' '}
              {row.matches ? t('一致') : t('待核对')}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
export function AllocationFunding({
  client,
  plan,
  report,
  selection,
  canRead,
  busy,
}: {
  client: ApiClient;
  plan: AllocationPlan;
  report: AllocationReport;
  selection: FundingSelection;
  canRead: boolean;
  busy: boolean;
}): ReactNode {
  const t = useI18n();
  const [symbol, setSymbol] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [result, setResult] = useState<AllocationFundingReview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [confirmed, setConfirmed] = useState(false);
  const current = useRef<AbortController | null>(null);
  const output = useRef<HTMLDivElement>(null);
  useEffect(() => () => current.current?.abort(), []);
  useEffect(() => {
    if (result || error) output.current?.focus();
  }, [result, error]);
  const rows = report.calculation?.adjustments;
  if (!rows?.length || report.status !== 'REVIEW_REQUIRED' || plan.state !== 'ACTIVE') return null;
  async function run(record: boolean): Promise<void> {
    if (
      !symbol ||
      waiting ||
      busy ||
      !selection.permission ||
      !canRead ||
      plan.accountId !== selection.accountId ||
      !selection.selectionRevision
    )
      return;
    if (record && (!result?.draftId || !confirmed || result.status !== 'REVIEW_REQUIRED')) return;
    const control = new AbortController();
    current.current = control;
    setWaiting(true);
    setError(null);
    setConfirmed(false);
    setResult(null);
    try {
      const value = await client.write(
        '/api/strategy-allocations/funding',
        {
          id: plan.id,
          expectedRevision: plan.revision,
          accountId: plan.accountId,
          selectionRevision: selection.selectionRevision,
          symbol,
          reportId: report.id,
          allowedScopes: ['portfolio', 'compute', 'broker', 'trade'],
          ...(record && result
            ? {
                snapshotId: result.snapshotId,
                record: {
                  draftId: result.draftId,
                  digest: result.digest,
                  acknowledgeCoverage: true,
                },
              }
            : selection.snapshotId
              ? { snapshotId: selection.snapshotId }
              : {}),
        },
        AllocationFundingReviewSchema,
        'POST',
        control.signal,
      );
      if (!control.signal.aborted) setResult(value);
    } catch (failure) {
      if (!control.signal.aborted) setError(failure);
    } finally {
      if (!control.signal.aborted) setWaiting(false);
    }
  }
  return (
    <section className="allocation-funding" aria-label={t('计划与执行差异')}>
      <h4>{t('计划与执行差异')}</h4>
      <p>
        {t(
          '只读取本机保存的最新账户快照、已提交订单和本行草稿。另选旧快照会阻止复核。先在收件箱预览，再回来记录资金复核，最后逐笔点击 Human in the loop。',
        )}
      </p>
      {!selection.permission ||
      !canRead ||
      selection.accountId !== plan.accountId ||
      !selection.selectionRevision ? (
        <p>{t('请在持仓简报选择同一账户并允许券商只读查询，再单独允许读取交易草稿。')}</p>
      ) : (
        <>
          <label>
            {t('选择待对照的调整项')}
            <select
              name="fundingSymbol"
              value={symbol}
              disabled={waiting || busy}
              onChange={(e) => {
                setSymbol(e.target.value);
                setConfirmed(false);
                setError(null);
                setResult(null);
              }}
            >
              <option value="">{t('请选择')}</option>
              {rows.map((q) => (
                <option value={q.symbol} key={q.symbol}>
                  {q.symbol} · {q.side} × {q.quantity}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!symbol || waiting || busy}
            onClick={() => void run(false)}
          >
            {t('读取并核对最新资金')}
          </button>
          <div tabIndex={-1} ref={output} className="allocation-funding-output">
            <ErrorNotice error={error} />
            {result && <FundingComparison value={result} />}
          </div>
          {result?.status === 'REVIEW_REQUIRED' && (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy || waiting}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                {t(
                  '我已核对当前可见范围、时点及其他会话可能存在的挂单和费用。记录复核不会批准订单。',
                )}
              </label>
              <button
                type="button"
                disabled={!confirmed || waiting || busy}
                onClick={() => void run(true)}
              >
                {t('记录本行资金复核')}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
