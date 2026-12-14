import { SecurityReview } from './SecurityReview.tsx';
import { useI18n } from '../../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { localizedDisplay, document, documents } from '../../../shared/models.ts';
import { NumberGrid } from '../../../shared/valuation.tsx';
import { Source, News, Table } from './ResearchDataViews.tsx';
import { Financials, History } from './SecurityCharts.tsx';
export function SecurityCard({ item: original }: { item: Record<string, unknown> }): ReactNode {
  let mismatch = false;
  const keep = (value: unknown): unknown => {
    const envelope = document(value);
    const rows = Array.isArray(envelope.data) ? envelope.data : [envelope.data];
    if (
      original.symbol !== 'MARKET' &&
      rows.some((row) => {
        const symbol = document(row).symbol;
        return symbol != null && symbol !== original.symbol;
      })
    ) {
      mismatch = true;
      return null;
    }
    return value;
  };
  const item: Record<string, unknown> = { ...original };
  for (const field of ['profile', 'quote', 'analysts', 'news', 'history', 'financials'])
    if (Object.hasOwn(item, field)) item[field] = keep(item[field]);
  if (item.statements)
    item.statements = Object.fromEntries(
      Object.entries(document(item.statements)).map(([k, v]) => [k, keep(v)]),
    );
  const t = useI18n();
  const [view, setView] = useState<'history' | 'financials' | 'context'>(
    Object.hasOwn(item, 'history')
      ? 'history'
      : Object.hasOwn(item, 'statements') || Object.hasOwn(item, 'financials')
        ? 'financials'
        : 'context',
  );
  const quoteData = document(item.quote).data;
  const profileData = document(item.profile).data;
  const quote = documents(quoteData)[0] ?? document(quoteData);
  const profile = documents(profileData)[0] ?? document(profileData);
  const financials = { ...document(item.statements) };
  if (!Object.keys(financials).length && item.financials) financials.income = item.financials;
  const views = (['history', 'financials', 'context'] as const).filter((key) =>
    key === 'history'
      ? Object.hasOwn(item, 'history')
      : key === 'financials'
        ? Object.keys(financials).length > 0
        : item.analysts != null || item.news != null,
  );
  return (
    <section
      className="security-card"
      aria-label={t('{symbol}证券卡', { symbol: localizedDisplay(item.symbol, t) })}
    >
      <h4>
        {localizedDisplay(item.symbol, t)}{' '}
        <span className="muted">{localizedDisplay(profile.name ?? profile.companyName, t)}</span>
      </h4>
      {item.quote != null && (
        <>
          <NumberGrid
            value={quote}
            fields={[
              ['price', t('价格')],
              ['currency', t('币种')],
              ['changePercent', t('涨跌幅 / %')],
              ['volume', t('成交量')],
            ]}
          />
          <Source value={item.quote} />
        </>
      )}
      {mismatch && <p role="status">{t('证券资料含其他标的，相关记录已隐藏。')}</p>}
      <SecurityReview key={String(item.symbol)} symbol={item.symbol} />
      {views.length > 1 && (
        <div
          className="toolbar"
          role="group"
          aria-label={t('{symbol}资料视图', { symbol: localizedDisplay(item.symbol, t) })}
        >
          {views.map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={view === key}
              onClick={() => setView(key)}
            >
              {
                { history: t('价格图表'), financials: t('财务图表'), context: t('新闻与分析师') }[
                  key
                ]
              }
            </button>
          ))}
        </div>
      )}
      <p className="fine-print">{t('报价保留其独立时点；切换历史区间不会改写当前报价。')}</p>
      <section hidden={view !== 'financials'} aria-label={t('财务图表资料')}>
        {!Object.keys(financials).length && <p>{t('没有返回财务记录。')}</p>}
        {Object.entries(financials).map(([kind, value]) => (
          <Financials key={kind} value={value} kind={kind} />
        ))}
      </section>
      <section hidden={view !== 'history'} aria-label={t('历史价格资料')}>
        {!Object.hasOwn(item, 'history') && <p>{t('没有返回历史行情。')}</p>}
        {Object.hasOwn(item, 'history') && <History value={item.history} />}
      </section>
      <section hidden={view !== 'context'} aria-label={t('新闻与分析师资料')}>
        {item.analysts == null && item.news == null && <p>{t('没有返回新闻或分析师资料。')}</p>}
        {Object.hasOwn(item, 'analysts') && (
          <details>
            <summary>{t('分析师资料')}</summary>
            <Source value={item.analysts} />
            <Table
              rows={document(item.analysts).data}
              fields={[
                ['symbol', t('标的')],
                ['date', t('日期')],
                ['analystRatingsStrongBuy', t('强买')],
                ['analystRatingsBuy', t('买入')],
                ['analystRatingsHold', t('持有')],
                ['analystRatingsSell', t('卖出')],
                ['consensus', t('共识')],
                ['targetConsensus', t('目标价共识')],
                ['targetHigh', t('目标价上界')],
                ['targetLow', t('目标价下界')],
                ['revenueAvg', t('收入预估均值')],
                ['epsAvg', t('EPS预估均值')],
              ]}
            />
            <p className="fine-print">{t('来源观点，不代表价格预测已经得到验证。')}</p>
          </details>
        )}
        {item.news != null && (
          <>
            <h5>{t('相关新闻')}</h5>
            <Source value={item.news} />
            <News items={document(item.news).data} />
          </>
        )}
      </section>
    </section>
  );
}
