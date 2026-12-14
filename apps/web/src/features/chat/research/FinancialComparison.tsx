import { useI18n } from '../../../shared/i18n.tsx';
import { FinancialComparisonReport } from './FinancialComparisonReport.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { localizedDisplay, document, documents } from '../../../shared/models.ts';

function periodKey(row: Record<string, unknown>): string | null {
  if (
    typeof row.date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
    typeof row.reportedCurrency !== 'string' ||
    !/^[A-Z]{3}$/.test(row.reportedCurrency) ||
    typeof row.period !== 'string' ||
    !row.period
  )
    return null;
  return `${row.date} · ${row.period} · ${row.reportedCurrency}`;
}
export function FinancialComparison({
  securities,
  comparison,
}: {
  securities: unknown;
  comparison?: unknown;
}): ReactNode {
  return comparison !== undefined ? (
    <FinancialComparisonReport value={comparison} />
  ) : (
    <LegacyFinancialComparison securities={securities} />
  );
}
function LegacyFinancialComparison({ securities }: { securities: unknown }): ReactNode {
  const t = useI18n();
  const rows = documents(securities);
  const [selected, setSelected] = useState('');
  if (rows.length < 2) return null;
  const keys = [
    ...new Set(
      rows.flatMap((security) =>
        Object.values(document(security.statements)).flatMap((value) =>
          documents(document(value).data)
            .map(periodKey)
            .filter((key): key is string => key !== null),
        ),
      ),
    ),
  ]
    .sort()
    .reverse();
  const current = keys.includes(selected) ? selected : keys[0];
  const fields = [
    ['income', 'revenue', '营业收入'],
    ['income', 'netIncome', '净利润'],
    ['balance', 'totalAssets', '总资产'],
    ['balance', 'totalLiabilities', '总负债'],
    ['cashflow', 'operatingCashFlow', '经营现金流'],
    ['cashflow', 'freeCashFlow', '自由现金流'],
  ] as const;
  return (
    <section className="result-section">
      <h4>{t('同口径财务对比')}</h4>
      {keys.length ? (
        <>
          <label>
            {t('报告期与币种')}
            <select value={current} onChange={(event) => setSelected(event.target.value)}>
              {keys.map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </select>
          </label>
          <div
            className="table-scroll financial-comparison-table"
            role="region"
            tabIndex={0}
            aria-label={t('财务比较表，可横向滚动')}
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">{t('项目')}</th>
                  {rows.map((row, index) => (
                    <th scope="col" key={index}>
                      {localizedDisplay(row.symbol, t)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fields.map(([statement, field, label]) => (
                  <tr key={field}>
                    <th scope="row">{t(label)}</th>
                    {rows.map((security, index) => {
                      const records = statement
                        ? documents(document(document(security.statements)[statement]).data).filter(
                            (row) => periodKey(row) === current,
                          )
                        : [];
                      return (
                        <td key={index} data-value={records.length === 1}>
                          {records.length === 1 && field
                            ? localizedDisplay(records[0]?.[field], t)
                            : records.length > 1
                              ? t('存在多版本，待核对')
                              : t('没有同口径数据')}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p>{t('没有完整报告期与币种，无法进行数值对比。')}</p>
      )}
      <p className="fine-print">
        {t(
          '仅并列相同报告期结束日、周期和币种。报告修订、财年定义与会计准则仍需核对；来源和披露时间见各证券报表。',
        )}
      </p>
    </section>
  );
}
