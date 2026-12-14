import type { MessageKey } from '../../shared/messages.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import type { ReconciliationDetail } from '../../../../../packages/contracts/src/reconciliation.ts';
const labels: Record<string, MessageKey> = {
  MATCH_DECLARED: '按声明范围计算一致',
  DIFFERENCE_DECLARED: '按声明范围存在差额',
  UNVERIFIED: '算术已计算，历史完整性未声明',
  UNRESOLVED: '现金核对未决',
  CASH_BALANCE_MISSING_OR_AMBIGUOUS: '快照现金缺失或存在重复币种',
  CASH_BALANCE_BASIS_UNKNOWN: '现金余额口径未知',
  CLOSING_TIME_MISMATCH: '期末时点不一致',
  CASH_BALANCE_ACCOUNT_MISMATCH: '现金流账户不符',
  CASH_PERIOD_UNVERIFIED: '现金起止时点未知、倒序或来自未来',
  CASH_AMOUNT_UNVERIFIED: '余额数值未知或超出精度',
  CASH_EVENT_ID_CONFLICT: '相同事件ID内容冲突',
  CASH_EVENT_ACCOUNT_MISMATCH: '现金流账户不符',
  CASH_EVENT_CURRENCY_MISMATCH: '现金流币种不符',
  CASH_EVENT_OUTSIDE_PERIOD: '现金流不在明确区间内',
  CASH_EVENT_AMOUNT_UNVERIFIED: '现金流金额无效',
  CASH_HISTORY_NOT_DECLARED_COMPLETE: '本人尚未声明现金流完整',
};
export function CashReconciliationDetails({
  rows,
}: {
  rows: NonNullable<ReconciliationDetail['cash']>;
}): ReactNode {
  const t = useI18n();
  return (
    <section aria-label={t('声明现金流核对结果')}>
      <h4>{t('现金核对 · 本人声明资料')}</h4>
      <p>
        {t(
          '计算只核对独立已入账净现金流，不推断成交结算、可用资金、税务成本或FX。匹配仅表示这份声明与选定快照的数值一致，不证明券商历史完整；不会改写现金或账本。',
        )}
      </p>
      {rows.map((row) => (
        <article className="record-detail" key={row.currency}>
          <h5>
            {row.currency} · {labels[row.status] ? t(labels[row.status]!) : row.status}
          </h5>
          <p>
            {t('期初')}
            {row.opening.asOf}
            {t('（不含该时点）→ 期末')}
            {row.closingAt ?? t('未知')}
            {t('（含该时点）；来源：')}
            {row.opening.sourceRef}
          </p>
          <dl className="metrics">
            <div>
              <dt>{t('期初现金')}</dt>
              <dd>
                {row.opening.balance} {row.currency}
              </dd>
            </div>
            <div>
              <dt>{t('唯一净现金流合计')}</dt>
              <dd>
                {row.netMovements ?? t('未决')} {row.currency}
              </dd>
            </div>
            <div>
              <dt>{t('算得期末现金')}</dt>
              <dd>
                {row.expectedCash ?? t('未决')} {row.currency}
              </dd>
            </div>
            <div>
              <dt>{t('快照现金余额')}</dt>
              <dd>
                {row.observedCash ?? t('未知')} {row.currency}
              </dd>
            </div>
            <div>
              <dt>{t('快照减算得余额')}</dt>
              <dd>
                {row.difference ?? t('未决')} {row.currency}
              </dd>
            </div>
          </dl>
          <p>
            {t('输入')}
            {row.inputCount}
            {t('条 · 唯一ID')}
            {row.uniqueCount}
            {t('个 · 重复观测')}
            {row.duplicateCount} {t('条；完整性：')}
            {row.declaredComplete ? t('本人声明，未经券商验证') : t('未声明')}。
          </p>
          {row.issues.length > 0 && (
            <ul>
              {row.issues.map((issue) => (
                <li key={issue}>{labels[issue] ? t(labels[issue]!) : issue}</li>
              ))}
            </ul>
          )}
          <details>
            <summary>{t('逐笔现金流与冲突原记录')}</summary>
            <div
              className="table-scroll"
              role="region"
              aria-label={t('{currency}现金流，可左右滚动', { currency: row.currency })}
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    <th>{t('事件ID')}</th>
                    <th>{t('账户/币种')}</th>
                    <th>{t('入账时点')}</th>
                    <th>{t('净额')}</th>
                    <th>{t('类别/来源')}</th>
                    <th>{t('核对')}</th>
                  </tr>
                </thead>
                <tbody>
                  {row.events.flatMap((event) =>
                    event.observations.map((observation, index) => (
                      <tr key={`${event.eventId}:${index}`}>
                        <td>{event.eventId}</td>
                        <td>
                          {observation.accountId} / {observation.currency}
                        </td>
                        <td>{observation.at}</td>
                        <td>{observation.netAmount}</td>
                        <td>
                          {observation.kind} / {observation.sourceRef}
                        </td>
                        <td>
                          {event.status === 'INCLUDED'
                            ? t('已计入一次（共{count}次观测）', { count: event.occurrences })
                            : event.issues
                                .map((reason) => (labels[reason] ? t(labels[reason]!) : reason))
                                .join('；')}
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </details>
        </article>
      ))}
    </section>
  );
}
