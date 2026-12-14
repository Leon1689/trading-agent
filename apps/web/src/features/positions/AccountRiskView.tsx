import { useState } from 'react';
import type { ReactNode } from 'react';
import type { AccountRiskReport } from '../../../../../packages/contracts/src/account-risk.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { NumberGrid } from '../../shared/valuation.tsx';

const issueText: Record<AccountRiskReport['issues'][number]['code'], MessageKey> = {
  INCOMPLETE_SNAPSHOT: '本期快照、身份或汇率不完整',
  MISSING_IDENTITY: '缺少有效的统一资产标识',
  MISSING_FUND: '缺少 ETF 成分来源',
  FUND_COVERAGE: '基金成分权重合计不等于 1',
  FUND_TIME: 'ETF 成分时点与持仓不一致',
  UNSUPPORTED_COMPONENT: '底层含未支持的基金嵌套或衍生品',
  OPTION_INPUT: '缺少期权标的价格或映射',
  OPTION_TIME: '标的价格时点与快照不一致',
  OPTION_CONTRACT: '期权合约、币种、乘数或交割物不一致',
  OPTION_DELTA: '缺少有效的同刻每份 Delta，或方向不符',
  INCONSISTENT_RISK: '同一底层价格或相同合约的 Delta 冲突',
  VALUE_DIRECTION: '数量和市值方向不一致',
  EXTRA_EVIDENCE: '存在未匹配的穿透或期权材料',
  ZERO_EXPOSURE: '绝对敞口为零，无法计算比例',
  TARGET_UNIVERSE: '目标与底层资产集合不一致',
  CAPACITY: '本次穿透明细超过 5,000 条，未截断计算',
};
function percentage(value: string): string {
  const negative = value.startsWith('-');
  const [whole = '0', part = ''] = value.replace(/^-/, '').split('.');
  const digits = part.padEnd(2, '0');
  const remainder = digits.slice(2).replace(/0+$/, '');
  return (
    (negative ? '−' : '') +
    String(Number(whole + digits.slice(0, 2))) +
    (remainder ? '.' + remainder : '') +
    '%'
  );
}

type Group = AccountRiskReport['groups'][number];
function RiskDetail({ group, base }: { group: Group; base: string }): ReactNode {
  const t = useI18n();
  const change = group.adjustment;
  return (
    <article className="risk-group">
      <h5>
        {group.underlyingId} · {group.labels.join(' / ')}
      </h5>
      <div className="risk-tags">
        {group.duplicate && <span>{t('重复敞口')}</span>}
        {group.offsetting && <span>{t('多空部分或全部抵消')}</span>}
        {group.aboveLimit !== null && (
          <strong className={group.aboveLimit ? 'risk-excess' : ''}>
            {group.aboveLimit ? t('超过上限') : t('未超过上限')} · {percentage(group.grossWeight!)}
          </strong>
        )}
      </div>
      <NumberGrid
        value={group}
        fields={[
          ['gross', t('绝对敞口')],
          ['net', t('净敞口')],
          ['shockChange', t('情景估算变化')],
        ]}
      />
      {change && (
        <p className="risk-target">
          {t('目标占比')} {percentage(change.targetWeight)} · {t('目标绝对敞口')}{' '}
          {change.targetGross} {base}
          <br />
          <strong>
            {change.action === 'REDUCE'
              ? t('研究降低敞口')
              : change.action === 'REVIEW_INCREASE'
                ? t('复核增加敞口的条件')
                : t('维持目标')}
          </strong>
          {' · '}
          {t('目标差额')} {change.difference} {base}
        </p>
      )}
      <details>
        <summary>
          {t('按账户查看敞口来源')} · {group.contributions.length}
        </summary>
        <ul>
          {group.contributions.map((row) => (
            <li key={JSON.stringify([row.snapshotId, row.instrumentId])}>
              <strong>
                {row.accountId} · {row.assetId} · {row.signed} {base}
              </strong>
              <br />
              {row.kind} · {row.instrumentId} · {row.snapshotId}
              <br />
              {row.source} · {row.asOf}
              {row.kind === 'ETF' && (
                <>
                  {' '}
                  · {t('成分权重')} {percentage(row.weight)}
                </>
              )}
              {row.option && (
                <p>
                  {row.option.basis === 'SCENARIO' ? t('手填 Delta 情景') : t('固定快照 Delta')} ·{' '}
                  {row.option.right} · {row.option.deltaSource} · {row.option.deltaAsOf}
                  <br />
                  {row.option.contracts} × {row.option.multiplier} × {row.option.unitDelta} ×{' '}
                  {row.option.price} {row.option.currency} × {row.option.fxRate} = {row.signed}{' '}
                  {base}
                </p>
              )}
            </li>
          ))}
        </ul>
      </details>
    </article>
  );
}

export function AccountRiskView({ value }: { value: AccountRiskReport }): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(value.groups.length / 12));
  const current = Math.min(pages - 1, page);
  const { assumptions, totals } = value;
  return (
    <section className="result-section account-risk" aria-label={t('本期底层风险研究')}>
      <h4>
        {t('本期底层风险研究')} · {value.baseCurrency}
      </h4>
      <p className="muted">
        {value.asOf ?? t('未知')} · {t('单一底层绝对敞口占比上限')}{' '}
        {percentage(assumptions.maxGrossWeight)} · {t('统一标的价格变动假设')}{' '}
        {percentage(assumptions.shockFraction)}
      </p>
      <p>
        {t(
          '股票按有符号市值，ETF 按成分权重，期权按张数、乘数、每份 Delta 和标的价换算。分母为各来源敞口绝对值之和，不含现金。',
        )}
      </p>
      {assumptions.options.some((option) => option.unitDelta !== undefined) && (
        <p className="notice">{t('使用手填 Delta 情景。持仓数量和市值保持原值。')}</p>
      )}
      {totals ? (
        <NumberGrid
          value={totals}
          fields={[
            ['gross', t('绝对敞口')],
            ['net', t('净敞口')],
            ['shockChange', t('情景估算变化')],
          ]}
        />
      ) : (
        <div className="notice" role="status">
          <strong>{t('部分依据缺失，仅列可核对的敞口。整体占比、情景汇总与调仓研究暂停。')}</strong>
          <ul>
            {value.issues.map((issue, index) => (
              <li key={index}>
                {[issue.accountId, issue.assetId, t(issueText[issue.code])]
                  .filter(Boolean)
                  .join(' · ')}
              </li>
            ))}
          </ul>
        </div>
      )}
      {value.proposal === 'RESEARCH_ONLY' && (
        <p>
          {t(
            '目标差额按本期绝对敞口总额计算，正值表示研究增加，负值表示研究降低。多个底层可能来自同一基金。差额不代表可交易股数。',
          )}
        </p>
      )}
      <p className="fine-print">
        {t(
          '价格冲击为固定汇率下的一阶估算，不含波动率、凸性、费用及流动性变化。不会创建订单、调仓或换汇。',
        )}
      </p>
      {value.groups.slice(current * 12, current * 12 + 12).map((group) => (
        <RiskDetail key={group.underlyingId} group={group} base={value.baseCurrency} />
      ))}
      {pages > 1 && (
        <div className="toolbar">
          <button type="button" disabled={!current} onClick={() => setPage(current - 1)}>
            {t('上一页底层资产')}
          </button>
          <span>
            {current + 1} / {pages}
          </span>
          <button
            type="button"
            disabled={current === pages - 1}
            onClick={() => setPage(current + 1)}
          >
            {t('下一页底层资产')}
          </button>
        </div>
      )}
    </section>
  );
}
