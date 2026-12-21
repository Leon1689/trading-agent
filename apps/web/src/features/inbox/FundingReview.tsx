import type { ReactNode } from 'react';
import type {
  TrackingProtectionOffer,
  TrackingObservation,
  TrackingDecision,
  TrackingStatus,
} from '../../../../../packages/contracts/src/funding-tracking.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { fundingNotices } from '../../shared/funding-notices.ts';
import { budgetDollars } from './execution-budget-input.ts';
import './execution-protection.css';

const labels: Record<TrackingDecision['action'], MessageKey> = {
  START: '首次跟踪',
  ADJUST: '调整跟踪',
  PAUSE: '暂停跟踪',
  RESUME: '恢复跟踪',
  REVIEW: '复核跟踪',
};
const phases: Record<TrackingStatus['phase'], MessageKey> = {
  NO_PLAN: '请在持仓简报的「跨策略资金与再平衡」中创建计划并核对快照。',
  NOT_TRACKED: '未启用资金跟踪',
  ACTIVE: '跟踪中',
  REVIEW_REQUIRED: '跟踪依据待复核',
  PAUSED: '已暂停资金跟踪',
};

function dollars(minor: string): string {
  return minor.startsWith('-') ? '-' + budgetDollars(minor.slice(1)) : budgetDollars(minor);
}
function Money({
  name,
  value,
  change,
}: {
  name: string;
  value: string;
  change?: string;
}): ReactNode {
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        {dollars(value)}
        {change !== undefined ? ' (' + dollars(change) + ')' : ''}
      </dd>
    </div>
  );
}
function Balances({
  o,
  d,
}: {
  o: TrackingObservation;
  d?: TrackingDecision['accountChanges'];
}): ReactNode {
  const t = useI18n();
  return (
    <>
      <strong>
        {t(o.source === 'IBKR_PAPER_READ' ? 'IBKR 模拟账户只读快照' : '合成快照，仅供本地演练')}
      </strong>
      <p>
        {o.snapshotId} · {o.receivedAt}
      </p>
      <p>
        {t('最早数据 {oldest}，有效至 {expires}', { oldest: o.oldestAt, expires: o.expiresAt })}
      </p>
      <dl>
        <Money name={t('账户总净值')} value={o.netMinor} change={d?.netMinor} />
        <Money name={t('持仓总敞口')} value={o.grossMinor} />
        <Money name={t('账面现金')} value={o.cashMinor} change={d?.cashMinor} />
        <Money name={t('已结算现金')} value={o.settledMinor} change={d?.settledMinor} />
        <Money name={t('可用资金')} value={o.availableMinor} change={d?.availableMinor} />
        <Money name={t('可支配现金上限')} value={o.freeMinor} change={d?.freeMinor} />
      </dl>
      {d && <p>{t('括号内为较上次同来源核对的变化，可能包括资金进出，不能据此计算收益。')}</p>}
    </>
  );
}
export function FundingHistory({
  value,
  expired,
  busy,
  onAdopt,
}: {
  value: TrackingStatus;
  busy?: boolean;
  onAdopt?(offer: TrackingProtectionOffer): void;
  expired: boolean;
}): ReactNode {
  const t = useI18n();
  const p = value.plan;
  const offer = value.protectionOffer;
  const phase = expired && value.phase === 'ACTIVE' ? 'REVIEW_REQUIRED' : value.phase;
  return (
    <article
      data-protection={value.issues.length || expired ? 'BLOCKED' : 'CHECKED'}
      data-tracking-status={phase}
    >
      <h4>
        {value.accountId} · {t(phases[phase])}
      </h4>
      {p && (
        <>
          <p>
            {p.name} · {p.state} ·{' '}
            {t('计划版本 {p}，跟踪版本 {v}', { p: p.revision, v: value.trackingRevision })}
          </p>
          <dl>
            <Money name={t('本地计划金额')} value={p.capitalMinor} />
            {value.lastDecision && (
              <Money name={t('上次跟踪金额')} value={value.lastDecision.capitalMinor} />
            )}
          </dl>
          {offer && !expired && (
            <>
              <p>
                {t(
                  offer.source === 'IBKR_PAPER_READ'
                    ? 'IBKR 模拟账户只读快照'
                    : '合成快照，仅供本地演练',
                )}
              </p>
              <p>
                {t('整户保护已复核 {time} 的快照，有效至 {end}。使用后仍需逐笔审批。', {
                  time: offer.receivedAt,
                  end: offer.expiresAt,
                })}
              </p>
              <button type="button" disabled={busy || !onAdopt} onClick={() => onAdopt?.(offer)}>
                {t('使用已复核的账户保护快照')}
              </button>
            </>
          )}
          {!offer &&
            value.issues.map((key, i) => (
              <p key={i}>
                {t(fundingNotices.get(key) ?? '请重新核对资金计划、账户授权和固定策略版本。')}
              </p>
            ))}
          {expired && <p role="status">{t('来源已过期，请刷新。')}</p>}
          {value.observation && <Balances o={value.observation} />}
          {value.history.length > 0 && (
            <details>
              <summary>
                {t('资金跟踪记录')} · {value.history.length}
              </summary>
              {value.historyTruncated && <p>{t('仅展示最近 30 次核对。')}</p>}
              {value.history.map((r) => (
                <details key={r.revision}>
                  <summary>
                    #{r.revision} · {t(labels[r.action])} · USD {dollars(r.capitalMinor)} (
                    {dollars(r.capitalChangeMinor)}) · {r.reviewedAt}
                  </summary>
                  {r.observation && <Balances o={r.observation} d={r.accountChanges} />}
                </details>
              ))}
            </details>
          )}
        </>
      )}
    </article>
  );
}
export function FundingReview({ value: d }: { value: TrackingDecision }): ReactNode {
  const t = useI18n();
  const c = d.configuration;
  const s = c.schedule;
  return (
    <article data-protection="CHECKED" data-tracking-decision={d.action}>
      <h4>
        {t(labels[d.action])} · {d.accountId} · PAPER · USD
      </h4>
      <p>
        {c.name} · {d.planId} ·{' '}
        {t('计划版本 {p}，跟踪版本 {v}', { p: d.planRevision, v: d.trackingRevision })}
      </p>
      <dl>
        <Money name={t('本地计划金额')} value={d.planCapitalMinor} />
        <Money name={t('上次跟踪金额')} value={d.beforeMinor} />
        <Money name={t('本次跟踪金额')} value={d.capitalMinor} />
        <Money name={t('跟踪金额变化')} value={d.capitalChangeMinor} />
      </dl>
      {d.action === 'PAUSE' && (
        <strong>{t('暂停会阻止关联计划的新提交，不会撤单或停止计划计算。')}</strong>
      )}
      {d.planWillPause && (
        <p>
          <strong>
            {t('调整后计划将暂停，旧快照与上次清单解除关联。请重新提供快照并单独恢复。')}
          </strong>
        </p>
      )}
      {d.observation && <Balances o={d.observation} d={d.accountChanges} />}
      <h5>{t('策略分配与目标权重')}</h5>
      {c.sleeves.map((row, i) => (
        <div key={row.strategyVersionId}>
          <b>
            {row.strategyVersionId} · {row.weightBps / 100}% · USD{' '}
            {dollars(d.funds[i]!.amountMinor)}
          </b>
          <p>
            {row.targets
              .map((x) => [x.symbol, x.assetClass ?? 'STOCK', x.weightBps / 100 + '%'].join(' '))
              .join(' · ')}
          </p>
        </div>
      ))}
      <dl>
        <Money name={t('未分配金额')} value={d.unallocatedMinor} />
        {d.planNavMinor && <Money name={t('计划净值')} value={d.planNavMinor} />}
        {d.requiredCashMinor && (
          <Money name={t('含费用与预留的现金需求')} value={d.requiredCashMinor} />
        )}
        <Money name={t('现金预留')} value={c.cashReserveMinor} />
        <Money name={t('净值暂停线')} value={c.pauseBelowNavMinor} />
        <Money name={t('每单费用')} value={c.feePerOrderMinor} />
        <Money name={t('最低交易金额')} value={c.minimumTradeMinor} />
      </dl>
      <p>
        {d.planAsOf} · {t('快照有效 {seconds} 秒', { seconds: c.maxSnapshotAgeSeconds })}
      </p>
      {s && (
        <p>
          {s.kind} {s.kind === 'WEEKLY' ? s.weekday : s.kind === 'MONTHLY' ? s.monthDay : ''} ·{' '}
          {s.localTime} · {s.timeZone}
        </p>
      )}
    </article>
  );
}
