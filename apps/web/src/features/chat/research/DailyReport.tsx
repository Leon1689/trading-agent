import type { ReactNode } from 'react';
import { DailyReportSchema } from '../../../../../../packages/contracts/src/daily-market.ts';
import type {
  DailyReport,
  RankQuery,
  RankedPage,
} from '../../../../../../packages/contracts/src/daily-market.ts';
import { localDay, rateTerms } from '../../../../../../packages/contracts/src/daily-sources.ts';
import { useI18n } from '../../../shared/i18n.tsx';
import { orderLabels, sessionAt } from '../daily-input.ts';
import '../daily-data.css';

function integer(value: string | null): string {
  return value === null ? '—' : BigInt(value).toLocaleString('en-US');
}
function Meta({
  date,
  at,
  rates = false,
}: {
  date: string;
  at: string;
  rates?: boolean;
}): ReactNode {
  const t = useI18n();
  const zone = rates ? 'America/New_York' : 'Asia/Taipei';
  const days = (Date.parse(localDay(at, zone)) - Date.parse(date)) / 86400000;
  return (
    <div className="daily-meta">
      <p>
        <strong>
          {t('观察日期')} · {date}
        </strong>{' '}
        · {zone}
      </p>
      <p>
        {t('获取时刻（UTC）')} · <time dateTime={at}>{at}</time>
      </p>
      <p>{t('距观察日相隔 {days} 个日历日。发布时刻及数据源延迟未知。', { days })}</p>
    </div>
  );
}
function TwseCredit({ day, rosterDay }: { day: string; rosterDay?: string }): ReactNode {
  const t = useI18n();
  return (
    <footer className="daily-credit fine-print">
      <p>
        {t('金融監督管理委員會證券期貨局 / 臺灣證券交易所')} · {day.slice(0, 4)} ·{' '}
        {rosterDay ? (
          <>
            {' '}
            <a target="_blank" rel="noopener noreferrer" href="https://data.gov.tw/dataset/11549">
              {t('盤後資訊 · 個股日成交資訊')}
            </a>{' '}
            · {rosterDay.slice(0, 4)} ·{' '}
            <a target="_blank" rel="noopener noreferrer" href="https://data.gov.tw/dataset/18419">
              {t('上市公司基本資料')}
            </a>
          </>
        ) : (
          <a target="_blank" rel="noopener noreferrer" href="https://data.gov.tw/dataset/11672">
            {t('盤後資訊 · 每日市場成交資訊')}
          </a>
        )}
      </p>
      <a href="https://data.gov.tw/license" target="_blank" rel="noopener noreferrer">
        {t('本资料依政府资料开放授权条款第 1 版提供，遵守条款方可使用。')}
      </a>
    </footer>
  );
}
function Hours({ at }: { at: string }): ReactNode {
  const t = useI18n();
  const current = sessionAt(at);
  return (
    <aside className="daily-hours">
      <strong>{t('常规撮合时段')} · 09:00–13:30 Asia/Taipei</strong>
      <p>
        {t('台北时间 · 本次读取')} · {current.stamp}
      </p>
      <p>
        {current.phase === 'WEEKEND'
          ? t('周末，常规时段外。')
          : current.phase === 'POSSIBLE'
            ? t('处于常规时间范围。尚未确认当日是否开市。')
            : t('常规时段外。')}
      </p>
      <p>
        {t('法定假日、临时调整和个股暂停另查交易所。')}{' '}
        <a
          href="https://www.twse.com.tw/en/products/system/trading.html"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('交易时段说明')}
        </a>
      </p>
    </aside>
  );
}

function StockResults({ page, query }: { page: RankedPage; query: RankQuery }): ReactNode {
  const t = useI18n();
  const percent = query.order.endsWith('_PCT');
  const primary =
    query.order === 'TRADES'
      ? 0
      : query.order === 'SHARES'
        ? 1
        : query.order === 'AMOUNT'
          ? 2
          : percent
            ? 5
            : 4;
  return (
    <section className="daily-stocks">
      <h4>TWSE · {t(orderLabels[query.order])}</h4>
      <Meta date={page.day} at={page.receivedAt} />
      <p>
        {t('名册日期')} · {page.rosterDay} · {t('已选快照')}{' '}
        <code>{page.snapshot.slice(0, 12)}</code>
      </p>
      <details className="daily-method">
        <summary>{t('排名方法与原始资料')}</summary>
        <p>
          {t(
            '成交表 {total} 条，与名册未匹配 {other} 条，排除其他产品 {products} 条、尚未上市 {future} 条，剩余 {eligible} 条。',
            {
              total: page.stockFileSize,
              other: page.unmatched,
              products: page.excludedProducts,
              future: page.notYetListed,
              eligible: page.memberCount,
            },
          )}
        </p>
        <p>
          {t(
            '只看名册与成交表中代码一致的四位股票，排除产业代码 91 和名称以 -DR 结尾的记录。名册与交易日可能不同。',
          )}
        </p>
        <p>
          {t(
            '缺收盘价 {close} 条，无可核实交易 {missing} 条。仅按有数据的指标排名，同值按代码升序。',
            { close: page.missingClose, missing: page.notTraded },
          )}
        </p>
        <p>
          {t(
            '涨跌幅按涨跌额 ÷（收盘价 − 涨跌额）估算。分母不为正或字段缺失时不计算。先排序，后四舍五入。',
          )}
        </p>
        <a href={page.stocksUrl} target="_blank" rel="noopener noreferrer">
          {t('交易所日成交原始资料')}
        </a>{' '}
        ·{' '}
        <a href={page.rosterUrl} target="_blank" rel="noopener noreferrer">
          {t('上市公司名册原始资料')}
        </a>
      </details>
      <p className="fine-print">{t('仅列本次交易所来源，没有专有评分。')}</p>
      <div className="daily-tags">
        {[
          [t('代码或原始名称'), query.search],
          [t('行业代码'), query.industry],
          [t('最少成交笔数'), query.minTrades],
          [t('最少成交股数'), query.minShares],
          [t('最低成交额（TWD）'), query.minAmount],
        ].map(
          ([label, value]) =>
            value && (
              <span key={label}>
                {label} · {value}
              </span>
            ),
        )}
      </div>
      {page.rows.length ? (
        <p role="status">
          {t('共 {count} 条 · 第 {page} 页，共 {pages} 页', {
            count: page.filtered,
            page: query.page,
            pages: Math.ceil(page.filtered / query.size),
          })}
        </p>
      ) : (
        <p role="status">{t('没有符合筛选条件的股票。')}</p>
      )}
      <ol className="daily-list" start={(query.page - 1) * query.size + 1}>
        {page.rows.map((row) => {
          const stats = [
            [t('成交笔数'), integer(row.trades)],
            [t('成交量（股）'), integer(row.shares)],
            [t('成交金额（TWD）'), integer(row.amount)],
            [t('收盘价（TWD）'), row.close ?? t('未提供')],
            [t('涨跌额（TWD）'), row.change ?? t('未提供')],
            [
              t('估算涨跌幅'),
              row.estimatedChangePercent === null ? t('未提供') : row.estimatedChangePercent + '%',
            ],
          ];
          return (
            <li key={row.code}>
              <h5>
                <span>#{row.rank}</span> {row.code} · {row.name}
              </h5>
              <p className="fine-print">
                {t('行业代码')} · {row.industry ?? t('未提供')}
              </p>
              <dl>
                {stats.map(([label, value], i) => (
                  <div key={label} className={i === primary ? 'daily-active' : ''}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </li>
          );
        })}
      </ol>
      <TwseCredit day={page.day} rosterDay={page.rosterDay} />
    </section>
  );
}

function DailyOverview({ report }: { report: DailyReport }): ReactNode {
  const t = useI18n();
  const i = report.index;
  const y = report.rates;
  const q = report.query;
  if (q.kind !== 'OVERVIEW') return null;
  const labels = {
    '3 Mo': t('三个月'),
    '2 Yr': t('二年'),
    '5 Yr': t('五年'),
    '10 Yr': t('十年'),
    '30 Yr': t('三十年'),
  };
  return (
    <>
      {q.index &&
        (i ? (
          <section className="daily-index">
            <h4>
              {t('台湾加权指数')} · {i.data.id}
            </h4>
            <strong className="daily-points">{i.data.points}</strong> · {t('盘后涨跌点数')}{' '}
            {i.data.change}
            <Meta date={i.data.day} at={i.receivedAt} />
            <Hours at={i.receivedAt} />
            <dl>
              <div>
                <dt>{t('成交笔数')}</dt>
                <dd>{integer(i.data.trades)}</dd>
              </div>
              <div>
                <dt>{t('成交量（股）')}</dt>
                <dd>{integer(i.data.shares)}</dd>
              </div>
              <div>
                <dt>{t('成交金额（TWD）')}</dt>
                <dd>{integer(i.data.amount)}</dd>
              </div>
            </dl>
            <a target="_blank" rel="noopener noreferrer" href={i.data.url}>
              {t('交易所日成交原始资料')}
            </a>
            <TwseCredit day={i.data.day} />
          </section>
        ) : (
          <p role="alert">{t('未核实交易所日数据。请检查配置和来源。')}</p>
        ))}
      {q.treasury &&
        (y ? (
          <section className="daily-curve">
            <h4>
              {t('美国国债平价收益率')} · {y.data.year}
            </h4>
            <p>{t('年化百分数 · 按平价收益率列示。缺项不填，不自动用于估值。')}</p>
            <dl>
              {rateTerms.map((k) => (
                <div key={k}>
                  <dt>{labels[k]}</dt>
                  <dd>
                    {y.data.observation.values[k] === null
                      ? t('未提供')
                      : y.data.observation.values[k] + '%'}
                  </dd>
                </div>
              ))}
            </dl>
            <Meta date={y.data.observation.day} at={y.receivedAt} rates />
            <a href={y.data.url} target="_blank" rel="noopener noreferrer">
              {t('美国财政部日曲线原始资料')}
            </a>
          </section>
        ) : (
          <p role="alert">{t('未核实所选年度的美国财政部收益率。')}</p>
        ))}
    </>
  );
}

export function DailyReportView({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const parsed = DailyReportSchema.safeParse(value);
  if (!parsed.success) return <p role="alert">{t('日数据与本次请求不符，停止展示。')}</p>;
  const report = parsed.data;
  return (
    <div className="daily-report">
      <p className="daily-badge">{t('日终资料 · 不提供盘中报价')}</p>
      {report.query.kind === 'RANK' ? (
        report.stocks ? (
          <StockResults query={report.query} page={report.stocks} />
        ) : (
          <p role="alert">
            {report.query.snapshot
              ? t('未取得同一批数据，请刷新盘后数据后重试。')
              : t('未核实交易所日数据。请检查配置和来源。')}
          </p>
        )
      ) : (
        <DailyOverview report={report} />
      )}
    </div>
  );
}
