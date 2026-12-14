import type { MessageKey } from '../../../shared/messages.ts';
import { useI18n } from '../../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import { display, localizedDisplay, document, documents } from '../../../shared/models.ts';
import { chartNumber } from '../../../shared/chart-data.ts';
import { SeriesChart } from '../../../shared/SeriesChart.tsx';
import { Source, Table } from './ResearchDataViews.tsx';
import { financialChartRows } from './security-chart-data.ts';
type Field = readonly [string, MessageKey];
const statements: Record<string, { label: MessageKey; fields: Field[] }> = {
  income: {
    label: '利润表',
    fields: [
      ['revenue', '营业收入'],
      ['grossProfit', '毛利'],
      ['operatingIncome', '营业利润'],
      ['netIncome', '净利润'],
      ['eps', '每股收益'],
    ],
  },
  balance: {
    label: '资产负债表',
    fields: [
      ['totalAssets', '总资产'],
      ['totalLiabilities', '总负债'],
      ['totalStockholdersEquity', '股东权益'],
      ['cashAndCashEquivalents', '现金及等价物'],
    ],
  },
  cashflow: {
    label: '现金流量表',
    fields: [
      ['operatingCashFlow', '经营现金流'],
      ['investingCashFlow', '投资现金流'],
      ['financingCashFlow', '融资现金流'],
      ['freeCashFlow', '自由现金流'],
    ],
  },
  ratios: {
    label: '财务比率',
    fields: [
      ['grossProfitMargin', '毛利率'],
      ['netProfitMargin', '净利率'],
      ['currentRatio', '流动比率'],
      ['debtToEquityRatio', '债务权益比'],
    ],
  },
};

export function Financials({ value, kind }: { value: unknown; kind: string }): ReactNode {
  const t = useI18n();
  const definition = statements[kind];
  if (!definition) return null;
  const envelope = document(value);
  const rows = documents(envelope.data);
  // Never blend periods, currencies or per-share units into one financial series.
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const group = `${display(row.reportedCurrency)} · ${display(row.period)}`;
    groups.set(group, [...(groups.get(group) ?? []), row]);
  }
  return (
    <details className="research-detail">
      <summary>
        {t('{statement} · {count}期', { statement: t(definition.label), count: rows.length })}
      </summary>
      <Source value={value} />
      <details>
        <summary>{t('全部来源记录（未按图区间筛选，保留披露版本）')}</summary>
        <Table
          rows={rows}
          fields={[
            ['date', t('报告期结束')],
            ['fiscalYear', t('财年')],
            ['period', t('季度/年')],
            ['reportedCurrency', t('报告币种')],
            ['acceptedDate', t('披露时间')],
            ...definition.fields.map(([key, label]): readonly [string, string] => [key, t(label)]),
          ]}
        />
      </details>
      {[...groups].map(([group, list]) => (
        <SeriesChart
          key={group}
          title={`${t(definition.label)} · ${localizedDisplay(list[0]?.reportedCurrency, t)} · ${localizedDisplay(list[0]?.period, t)}`}
          rows={financialChartRows(
            list,
            definition.fields.map(([key]) => key),
          )}
          annotations={[
            { key: 'disclosure', label: t('来源披露时间') },
            { key: 'status', label: t('记录状态') },
          ]}
          columns={definition.fields.map(([key, label]) => ({
            key,
            label: t(label),
            unit:
              kind === 'ratios'
                ? t('来源比率')
                : key === 'eps'
                  ? t('{currency}/股', { currency: localizedDisplay(list[0]?.reportedCurrency, t) })
                  : localizedDisplay(list[0]?.reportedCurrency, t),
          }))}
          note={t(
            '按报告币种及季度/年分组；重复期末保留原始记录，未选定重述版本，不跨币种直接相加。',
          )}
        />
      ))}
    </details>
  );
}
export function History({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const envelope = document(value);
  return (
    <section>
      <h5>{t('历史行情')}</h5>
      <Source value={value} />
      <SeriesChart
        title={t('历史价格')}
        rows={documents(envelope.data)
          .filter((row) => typeof row.date === 'string')
          .toSorted((a, b) => String(a.date).localeCompare(String(b.date)))
          .map((row) => ({
            x: String(row.date),
            values: {
              adjustedClose: chartNumber(row.adjustedClose),
              volume: chartNumber(row.volume),
            },
          }))}
        columns={[
          { key: 'adjustedClose', label: t('复权收盘价'), unit: t('来源报价币种') },
          { key: 'volume', label: t('成交量'), unit: t('来源报告单位') },
        ]}
        note={t('价格口径：{basis}。历史数据不代表未来表现。', {
          basis: localizedDisplay(envelope.priceBasis, t),
        })}
      />
    </section>
  );
}
