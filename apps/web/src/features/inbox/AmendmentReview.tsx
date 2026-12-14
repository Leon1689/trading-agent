import type { ReactNode } from 'react';
import type { AmendmentState } from '../../../../../packages/contracts/src/amendment-state.ts';
import type { AmendmentChallenge } from '../../../../../packages/contracts/src/paper-amendment.ts';
import { amendmentActions, amendmentLabels } from '../../shared/amendment-notices.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { budgetDollars } from './execution-budget-input.ts';
import './execution-protection.css';

export function AmendmentRecord({ state }: { state: AmendmentState }): ReactNode {
  const t = useI18n();
  return (
    <section
      data-amendment={state.stage}
      data-protection={state.stage === 'OBSERVED' ? 'CHECKED' : 'BLOCKED'}
    >
      <h5>
        {t('原单改价记录')} · {state.revision}
      </h5>
      <strong role="status">{t(amendmentLabels[state.stage])}</strong>
      <p>
        {t('限价 {before} → {after} USD', {
          before: state.originalLimit,
          after: state.targetLimit,
        })}
      </p>
      {state.observedLimit && <p>{t('读回限价 {price} USD', { price: state.observedLimit })}</p>}
      <p>
        {state.updatedAt} {state.brokerStatus}
      </p>
      {state.warnings.map((w, i) => (
        <p key={i} dir="auto">
          {w}
        </p>
      ))}
    </section>
  );
}
export function AmendmentReview({ card }: { card: AmendmentChallenge }): ReactNode {
  const t = useI18n();
  const b = card.basis;
  const f = b.terms.fields;
  return (
    <section data-protection="CHECKED" data-amendment-review={card.action}>
      <h4>{t(amendmentActions[card.action])} · IBKR PAPER</h4>
      <p>
        {card.accountId} · {f.symbol} · {f.conid} · {f.side} · {f.positionEffect}
      </p>
      <p>
        {t('本地草案编号')} {card.orderId} · {t('版本 {revision}', { revision: card.revision })}
      </p>
      <p>
        {t('券商订单号')} {b.terms.brokerOrderId} · {b.terms.clientOrderId}
      </p>
      <p>{t('数量 {q} 股 · {tif} · 常规时段', { q: f.quantity, tif: f.timeInForce })}</p>
      <strong>
        {t('限价 {before} → {after} USD', { before: f.limitPrice, after: b.terms.targetLimit })}
      </strong>
      <p>
        {t('限价对应金额 {before} → {after} USD，按分向上取整', {
          before: budgetDollars(b.approvedLimitMinor),
          after: budgetDollars(b.proposedLimitMinor),
        })}
      </p>
      <p>
        {t('已持有 {quantity} 股 · 其他本地订单 {count} 笔', {
          quantity: b.estimate.position,
          count: b.otherOrders,
        })}
      </p>
      <p>
        {t('预计佣金 {fee} USD，上限 {ceiling} USD', {
          fee: budgetDollars(b.estimate.feeMinor),
          ceiling: budgetDollars(b.feeCeilingMinor),
        })}
      </p>
      {b.budgetRevision !== null && (
        <p>{t('账户共享额度 · 版本 {revision}', { revision: b.budgetRevision })}</p>
      )}
      <p>
        {t('改价预估基于同条件单笔试算。核实前保留原单占用。')} {b.estimate.observedAt}
      </p>
      <p>
        {t('原订单核验于 {time}', { time: b.observed.observedAt })} · {b.observed.status}
      </p>
      {b.estimate.warning && <p dir="auto">{b.estimate.warning}</p>}
      {card.warningMessages.map((w, i) => (
        <p key={i}>
          <strong dir="auto">{w}</strong>
        </p>
      ))}
      <p>
        <strong>
          {t(
            card.action === 'DECLINE'
              ? '拒绝仅针对这次改价警告，原单可能继续成交。'
              : '改价后原订单可能继续挂单并成交，后续成交不会再次提示。',
          )}
        </strong>
      </p>
      <p>{t('确认有效至 {time}', { time: card.expiresAt })}</p>
    </section>
  );
}
