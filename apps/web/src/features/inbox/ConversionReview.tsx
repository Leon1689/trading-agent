import type { ReactNode } from 'react';
import type {
  ConversionObservation,
  ConversionBasis,
  ConversionChallenge,
  ConversionStatus,
  ConversionRecord,
} from '../../../../../packages/contracts/src/paper-conversion.ts';
import { useI18n } from '../../shared/i18n.tsx';
import {
  conversionActions,
  conversionLabels,
  conversionIssues,
} from '../../shared/conversion-notices.ts';
import { budgetDollars as dollars } from './execution-budget-input.ts';
import './execution-protection.css';
function FxObservation({ row: o }: { row: ConversionObservation | null }): ReactNode {
  const t = useI18n();
  if (!o) return null;
  return (
    <>
      <p>
        {o.status} · {o.observedAt}
      </p>
      <p>
        {t('券商原始数量 · 已成交 {filled} · 剩余 {remaining} · 总量 {total}', {
          filled: o.filled,
          remaining: o.remaining,
          total: o.total,
        })}
      </p>
      {o.average && <p>{t('券商平均成交价 {rate}', { rate: o.average })}</p>}
      <p>{t('以上数量按原始回报展示，未核实换入币种的结算余额。')}</p>
    </>
  );
}
function FxEstimate({ basis: b }: { basis: ConversionBasis }): ReactNode {
  const t = useI18n();
  const e = b.estimate;
  const i = e.instrument;
  return (
    <>
      <p>
        {i.accountId} · {i.pair} · {i.conid} · BUY · MKT · DAY
      </p>
      <strong>
        {t('换出 {debit} USD', { debit: dollars(i.debitMinor) })} →{' '}
        {t('预计换入 {credit} {target}', {
          credit: dollars(b.estimatedCreditMinor),
          target: i.target,
        })}
      </strong>
      <p>
        {t('以 {target} 为单位，买价 {bid}，卖价 {ask} USD', {
          target: i.target,
          bid: e.bid,
          ask: e.ask,
        })}
      </p>
      <p>{t('报价时点 {time} · 行情标识 {flag}', { time: e.quoteAt, flag: e.availability })}</p>
      <p>{t('按卖价估算，换入金额按分向下取整。市价成交可能偏离报价，费用也会变化。')}</p>
      <p>{t('预计佣金 {fee} USD，向上取整到分', { fee: dollars(e.feeMinor) })}</p>
      <p>
        {t('费用预留 {fees} USD，保留现金 {keep} USD', {
          fees: dollars(b.limit.feeReserveMinor),
          keep: dollars(b.limit.keepCashMinor),
        })}
      </p>
      <h5>{t('原始资金核对')}</h5>
      <p>
        {t('已结算现金 {settled} USD · 现金余额 {cash} USD', {
          settled: dollars(e.settledMinor),
          cash: dollars(e.cashMinor),
        })}{' '}
        · {e.ledgerAt}
      </p>
      <p>
        {t('可用资金 {available} USD', { available: dollars(e.availableMinor) })} · {e.summaryAt}
      </p>
      <p>
        {t('本次含两项预留需 {required} USD，预计剩余额度 {remaining} USD', {
          required: dollars(b.requiredMinor),
          remaining: dollars(b.remaining24hMinor),
        })}
      </p>
      {e.feeWarning && <p dir="auto">{e.feeWarning}</p>}
    </>
  );
}
function FxIdentity({ row }: { row: ConversionChallenge | ConversionRecord }): ReactNode {
  const t = useI18n();
  return (
    <>
      <p>
        {t('本次换汇编号')} {row.conversionId}
      </p>
      <p>
        {t('客户订单号')} {row.clientOrderId}
      </p>
      {row.orderId && (
        <p>
          {t('券商订单号')} {row.orderId}
        </p>
      )}
      {row.warnings.map((s, k) => (
        <p key={k} dir="auto">
          <strong>{s}</strong>
        </p>
      ))}
    </>
  );
}
export function ConversionReview({ card }: { card: ConversionChallenge }): ReactNode {
  const t = useI18n();
  const early = card.action === 'CANCEL' || card.action === 'DECLINE';
  return (
    <section data-protection="CHECKED" data-conversion-review={card.action}>
      <h4>{t(conversionActions[card.action])} · IBKR PAPER</h4>
      <FxIdentity row={card} />
      <FxObservation row={card.observation} />
      {early && <h5>{t('原预览数据')}</h5>}
      <FxEstimate basis={card.basis} />
      <p>
        <strong>
          {t(
            card.action === 'CANCEL'
              ? '仅请求撤销未成交部分。撤单生效前仍可能继续成交。'
              : card.action === 'DECLINE'
                ? '仅拒绝这条警告，之后请核对原始记录。'
                : '本次操作可能立即或随后成交，不会在成交前再次询问。',
          )}
        </strong>
      </p>
      <p>{t('换汇审批仅作用于本次操作。没有转账权限。')}</p>
      <p>{t('确认有效至 {time}', { time: card.expiresAt })}</p>
    </section>
  );
}
export function ConversionHistory({ info }: { info: ConversionStatus }): ReactNode {
  const t = useI18n();
  const limit = info.limit;
  const row = info.latest;
  const held = row?.basis.estimate.instrument;
  return (
    <>
      {limit && (
        <section data-protection="CHECKED">
          <strong>
            {t('滚动 24 小时支出与预留 {used} / {cap} USD', {
              used: dollars(info.prior24hMinor),
              cap: dollars(limit.maxDailyDebitMinor),
            })}
          </strong>
          <p>
            {t('费用预留 {fees} USD，保留现金 {keep} USD', {
              fees: dollars(limit.feeReserveMinor),
              keep: dollars(limit.keepCashMinor),
            })}
          </p>
        </section>
      )}
      {row && held && (
        <section
          data-conversion-stage={row.stage}
          data-protection={info.canQuery ? 'BLOCKED' : 'CHECKED'}
        >
          <h5>
            {held.accountId} · {held.pair} · {t('版本 {revision}', { revision: info.revision })}
          </h5>
          <strong role="status">{t(conversionLabels[row.stage])}</strong>
          <p>
            {t('换出 {debit} USD', { debit: dollars(held.debitMinor) })} · {row.updatedAt}{' '}
            {row.brokerStatus}
          </p>
          <FxObservation row={row.observation} />
          <FxIdentity row={row} />
          <details>
            <summary>{t('查看本次换汇明细')}</summary>
            <h5>{t('原预览数据')}</h5>
            <FxEstimate basis={row.basis} />
          </details>
        </section>
      )}
      {info.issue && <p role="status">{t(conversionIssues[info.issue])}</p>}
      {info.recent.length > 1 && (
        <details>
          <summary>{t('最近换汇记录')}</summary>
          {info.recent.map((x) => (
            <p className="fine-print" key={x.conversionId}>
              {x.updatedAt} · {dollars(x.debitMinor)} USD → {x.target} ·{' '}
              {t(conversionLabels[x.stage])}
            </p>
          ))}
        </details>
      )}
    </>
  );
}
