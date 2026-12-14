import { AccountRiskView } from './AccountRiskView.tsx';
import type { ReactNode } from 'react';
import { AccountComparisonReportSchema } from '../../../../../packages/contracts/src/account-comparison.ts';
import type { AccountComparisonReport } from '../../../../../packages/contracts/src/account-comparison.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { localizedDisplay } from '../../shared/models.ts';
import { NumberGrid } from '../../shared/valuation.tsx';

const issueLabels: Record<AccountComparisonReport['issues'][number], MessageKey> = {
  SNAPSHOT_SET: '账户集合、来源或环境不一致',
  TIME: '快照或明细时点缺失、冲突或在未来',
  COVERAGE: '现金、持仓或同一时点的完整性未核实',
  DUPLICATE_CUSTODY: '托管账户重复或无法识别',
  DUPLICATE_ROW: '重复的现金或持仓行',
  CASH: '缺少对应币种的已报现金',
  POSITION: '持仓数量、市值或合约条款无法核对',
  IDENTITY: '缺少有效的统一资产标识',
  AMBIGUOUS_ASSET: '同一账户内多个合约指向同一资产',
  CONFLICT: '资产映射、类型或期权条款冲突',
  FX: '缺少同一时点的直接汇率',
  EXTRA_INPUT: '存在未匹配的汇率或映射',
  HISTORY: '两期数据不具备相同的比较条件',
};
type Point = AccountComparisonReport['current'];
function Balance({ totals }: { totals: Point['totals'] }): ReactNode {
  const t = useI18n();
  return totals ? (
    <NumberGrid
      value={totals}
      fields={[
        ['assets', t('现金与持仓合计')],
        ['cash', t('现金')],
        ['positions', t('持仓净市值')],
      ]}
    />
  ) : (
    <p role="status">{t('此期不合计，保留可核对的分户明细。')}</p>
  );
}
function ComparisonPoint({
  value,
  base,
  title,
}: {
  value: Point;
  base: string;
  title: string;
}): ReactNode {
  const t = useI18n();
  const show = (item: string | null): string => item ?? t('未知');
  return (
    <section className="result-section">
      <h4>
        {title} · {base}
      </h4>
      <p>
        {show(value.asOf)} ·{' '}
        {value.mode === 'STATEMENT' ? t('本人提供的对账单') : localizedDisplay(value.mode, t)} ·{' '}
        {localizedDisplay(value.environment, t)}
      </p>
      <Balance totals={value.totals} />
      {value.assets.length > 0 && (
        <div
          className="table-scroll"
          role="region"
          tabIndex={0}
          aria-label={title + ' · ' + t('统一资产明细')}
        >
          <table className="comparison-assets">
            <thead>
              <tr>
                <th>{t('统一资产 ID')}</th>
                <th>{t('标的')}</th>
                <th>{t('账户')}</th>
                <th>{t('净数量')}</th>
                <th>
                  {t('市值')} · {base}
                </th>
              </tr>
            </thead>
            <tbody>
              {value.assets.map((row) => (
                <tr key={row.assetId}>
                  <td data-label={t('统一资产 ID')}>
                    {row.assetId} · {row.assetClass}
                  </td>
                  <td data-label={t('标的')}>{row.symbols.join(' / ') || t('未知')}</td>
                  <td data-label={t('账户')}>{row.accounts.join(' / ')}</td>
                  <td data-label={t('净数量')}>{row.quantity}</td>
                  <td data-label={t('市值') + ' · ' + base}>{row.converted}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {value.accounts.map((account) => (
        <details key={account.accountId}>
          <summary>
            {account.accountId} · {account.source ?? t('未知')} ·{' '}
            {show(account.totals?.assets ?? null)} {base}
          </summary>
          <p>
            {t('来源编号')} {account.snapshotId} · {t('托管账户')} {show(account.custodyAccountId)}
          </p>
          <p>
            {t('快照时点：')}
            {show(account.asOf)} {t('· 收到时间：')}
            {show(account.receivedAt)}
          </p>
          {account.issues.map((issue) => (
            <p key={issue}>{t(issueLabels[issue])}</p>
          ))}
          {account.totals && <Balance totals={account.totals} />}
          {account.cash.map((row, index) => (
            <p key={index}>
              {t('现金')} · {show(row.amount)} {show(row.currency)} → {show(row.converted)} {base}
            </p>
          ))}
          <ul>
            {account.positions.map((row, index) => (
              <li key={index}>
                {show(row.symbol)} · {row.instrumentId} → {show(row.assetId)} ·{' '}
                {row.authority === 'SNAPSHOT'
                  ? t('快照标识')
                  : row.authority === 'DECLARED'
                    ? t('本次声明')
                    : t('未知')}{' '}
                · {show(row.identitySource)}
                <br />
                {t('数量')} {show(row.quantity)} · {t('市值')} {show(row.marketValue)}{' '}
                {show(row.currency)} → {show(row.converted)} {base}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}

export function AccountComparisonView({
  value,
  hidden,
}: {
  value: unknown;
  hidden: boolean;
}): ReactNode {
  const t = useI18n();
  if (hidden) return <p>{t('跨账户对照已隐藏。')}</p>;
  const parsed = AccountComparisonReportSchema.safeParse(value);
  if (!parsed.success) return <p role="alert">{t('对照结果未通过一致性校验。')}</p>;
  const {
    baseCurrency: base,
    current,
    previous,
    change,
    fx,
    timeZone,
    issues,
    provenance,
  } = parsed.data;
  return (
    <section className="account-comparison result-section" aria-label={t('跨账户资产对照')}>
      <h3>
        {t('跨账户资产对照')} · {base}
      </h3>
      <p className="muted">
        {provenance === 'HUMAN_STATEMENTS_UNVERIFIED'
          ? t('对账单及其环境、覆盖和时点由本人声明，未经券商验证。')
          : t('来自固定快照，手工映射及汇率只用于本次分析。')}
      </p>
      {issues.length > 0 && (
        <ul className="notice" role="status">
          {issues.map((issue) => (
            <li key={issue}>{t(issueLabels[issue])}</li>
          ))}
        </ul>
      )}
      <ComparisonPoint title={t('本期')} value={current} base={base} />
      {parsed.data.risk && <AccountRiskView value={parsed.data.risk} />}
      {change && (
        <section className="result-section">
          <h4>
            {change.kind === 'DAY' ? t('日变化') : t('区间变化')} · {base} · {timeZone}
          </h4>
          <Balance totals={change.amounts} />
          <p>{t('变化额包含资金流和汇率影响，不能据此确定投资收益。')}</p>
          <details>
            <summary>{t('各资产市值变化')}</summary>
            <ul>
              {change.assets.map((row) => (
                <li key={row.assetId}>
                  {row.assetId} · {row.converted} {base}
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}
      {previous && <ComparisonPoint title={t('上期')} value={previous} base={base} />}
      {fx.length > 0 && (
        <section className="result-section">
          <h4>{t('汇率依据')}</h4>
          <ul>
            {fx.map((row, index) => (
              <li key={index}>
                1 {row.from} = {row.rate} {row.to} · {row.asOf} · {row.source}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="fine-print">
        {t('仅计算已报现金与持仓净市值。未核对其他负债及应计项目，不执行换汇或交易。')}
      </p>
    </section>
  );
}
