import { CollateralVersion } from '../../shared/WheelCollateral.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import {
  OrderResourceReviewSchema,
  FrozenCoverageSchema,
} from '../../../../../packages/contracts/src/order-resources.ts';

export function OrderResourceSummary({
  value,
  coverage,
}: {
  value: unknown;
  coverage?: unknown;
}): ReactNode {
  const t = useI18n();
  const parsed = OrderResourceReviewSchema.safeParse(value);
  if (!parsed.success) return null;
  const review = parsed.data;
  const checked = FrozenCoverageSchema.safeParse(coverage).data;
  return (
    <section aria-label={t('确认卡的账户占用核对')}>
      <h4>{t('账户占用变化检查')}</h4>
      <p>
        {t('账户 {account} · 核对时点 {at} · 其他已提交订单记录 {count} 笔。', {
          account: review.accountId,
          at: review.checkedAt,
          count: review.otherSubmittedOrders,
        })}
      </p>
      {checked?.strategy === 'CC' && (
        <p>
          {t('已占用 {reserved} 股，剩余可用 {available} 股，本次拟用 {proposed} 股。', {
            reserved: checked.position.reservedShares,
            available: checked.position.availableShares,
            proposed: checked.position.proposedShares,
          })}
        </p>
      )}
      {checked?.strategy === 'CSP' && (
        <>
          <p>
            {t('已有 Put 义务 {existing}，本次新增 {proposed}，已扣预留 {deducted}。', {
              existing: checked.cashCoverage.existingAssignmentDemand,
              proposed: checked.cashCoverage.proposedAssignmentDemand,
              deducted: checked.cashCoverage.deductedExistingReserves,
            })}
          </p>
          <p>
            {t('费用 {fees}，缓冲 {buffer}，本次核对后剩余 {remaining} USD。', {
              fees: checked.cashCoverage.fees,
              buffer: checked.cashCoverage.buffer,
              remaining: checked.cashCoverage.remaining,
            })}
          </p>
        </>
      )}
      {review.snapshot && (
        <>
          <CollateralVersion binding={review.snapshot} />
          <p>{t('已固定快照和账户占用。提交前将再次核对版本、时点和预留。')}</p>
        </>
      )}
      <p className="fine-print">
        {t(
          '提交前会在审批事务内再次比较本账户订单记录；出现新的提交、成交或撤单变化时，旧卡拒绝执行， 需要刷新现金、股份与全部义务后重新核对。此检查不代表券商余额已验证，也不会把历史订单重复扣减。',
        )}
      </p>
    </section>
  );
}
