import { taskNotice } from '../../../shared/task-notices.ts';
import { useI18n } from '../../../shared/i18n.tsx';
import { useLanguageLocale } from '../../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { EarningsCalendarReportSchema } from '../../../../../../packages/contracts/src/earnings-calendar.ts';

export function EarningsCalendarView({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const locale = useLanguageLocale();
  const [page, setPage] = useState(0);
  const parsed = EarningsCalendarReportSchema.safeParse(value);
  if (!parsed.success) return <p role="alert">{t('财报日历格式无效，不能展示为已核实事件。')}</p>;
  const report = parsed.data;
  const start = page * 10;
  const received = report.receivedAt
    ? new Intl.DateTimeFormat(locale, {
        timeZone: report.requested.timeZone,
        dateStyle: 'medium',
        timeStyle: 'long',
      }).format(new Date(report.receivedAt))
    : t('未知');
  const statuses = {
    NO_EVENTS_IN_DECLARED_RANGE: t('截至这份文件的来源时点，其声明覆盖的查询范围内没有财报事件。'),
    ROWS: t('以下是本次返回的匹配记录。'),
    NO_MATCH_IN_RETURNED: t('当前返回记录没有匹配标的或日期；不能据此确认没有财报事件。'),
    EMPTY_SOURCE_RESPONSE: t('来源返回空数组；完整覆盖未确认，不能断言期间没有事件。'),
    UNAVAILABLE: t('财报日历来源不可用；这不是“期间没有事件”。'),
  };
  const timing = {
    WITH_OFFSET: t('明确偏移量'),
    WALL_CLOCK: t('来源时区已匹配'),
    NO_TIME: t('未提供时间'),
    NO_ZONE: t('缺少时区'),
    LABEL: t('仅来源时段标签'),
    AMBIGUOUS: t('夏令时重复时间'),
    NONEXISTENT: t('当地时间不存在'),
    INVALID: t('无效时间或时区'),
    CONFLICT: t('时间或口径冲突'),
  };
  const certainty = {
    ESTIMATED: t('来源预计'),
    CONFIRMED: t('来源确认'),
    UNKNOWN: t('确认状态未知'),
    CONFLICT: t('确认状态冲突'),
  };
  const local = (iso: string): string =>
    new Intl.DateTimeFormat(locale, {
      timeZone: report.requested.timeZone,
      dateStyle: 'medium',
      timeStyle: 'long',
    }).format(new Date(iso));
  return (
    <section className="result-section" aria-label={t('财报日历结果')}>
      <h4>{t('财报日历')}</h4>
      <p role="status">{statuses[report.status]}</p>
      {report.declaration && (
        <aside className="calendar-declaration">
          <strong>{t('依据已导入文件的范围声明，未经独立核验。')}</strong>
          <p>
            {report.declaration.source} · {report.declaration.asOf} ·{' '}
            {report.declaration.coverage.from} — {report.declaration.coverage.to} ·{' '}
            {report.declaration.coverage.symbols.join(', ')} · {t('声明记录总数')}{' '}
            {report.declaration.coverage.recordCount}
          </p>
          <a target="_blank" rel="noopener noreferrer" href={report.declaration.sourceUrl}>
            {t('打开声明来源')}
          </a>
        </aside>
      )}
      {report.window && report.sourceRows > 0 && (
        <p>
          {t('来源页内第 {first} 至 {last} 行', {
            first: report.window.offset + 1,
            last: report.window.offset + report.sourceRows,
          })}{' '}
          · {report.window.next ? t('本页仍有记录可读取。') : t('未确认其他来源页的覆盖情况。')}
        </p>
      )}
      <p>
        {t('来源：{source} · 来源页：{page} · 返回{returned}行，匹配{matched}行', {
          source: report.source ?? t('未提供'),
          page: report.requested.page,
          returned: report.sourceRows,
          matched: report.matchedRows,
        })}
      </p>
      <p>
        {t('来源日期范围：{from} 至 {to} · 标的：{symbols}', {
          from: report.requested.from,
          to: report.requested.to,
          symbols: report.requested.symbols.join(', ') || t('当前页所有标的'),
        })}
      </p>
      <p>
        {t('获取时间：{received} · 展示时区：{zone}', {
          received,
          zone: report.requested.timeZone,
        })}
      </p>
      <p className="fine-print">
        {t('来源时点为 {at}。仅换算有明确时区且无歧义的时间。日期和时段标签不转换为当地午夜。', {
          at: report.sourceAsOf ?? t('未知'),
        })}
      </p>
      {report.truncated && (
        <p className="notice">
          {t('来源页超过显示上限，仅显示返回部分。请先读完本页可用记录，再切换来源页。')}
        </p>
      )}
      <p className="fine-print">
        {t(
          '每次刷新都是一次观察。同标的同日多条记录均保留，来源页为空不能证明没有事件。预计日期和时间可能变化。',
        )}
      </p>
      {report.items.length > 0 && (
        <>
          <div
            className="table-scroll earnings-calendar-table"
            role="region"
            tabIndex={0}
            aria-label={t('财报日期与金额，可左右滚动')}
          >
            <table>
              <thead>
                <tr>
                  <th>{t('标的')}</th>
                  <th>{t('来源日期')}</th>
                  <th>{t('发布时间原文')}</th>
                  <th>
                    {t('换算时间')} · {report.requested.timeZone}
                  </th>
                  <th>{t('确认与报告期')}</th>
                  <th>{t('币种')}</th>
                  <th>{t('来源修订日期/时间')}</th>
                  <th>{t('实际EPS')}</th>
                  <th>{t('预估EPS')}</th>
                  <th>{t('实际收入')}</th>
                  <th>{t('预估收入')}</th>
                  <th>{t('同日记录')}</th>
                </tr>
              </thead>
              <tbody>
                {report.items.slice(start, start + 10).map((item) => (
                  <tr key={item.sourceIndex}>
                    <th scope="row">{item.symbol}</th>
                    <td>{item.date}</td>
                    <td>
                      {item.timing?.raw ?? item.time ?? t('未知')}
                      <br />
                      {item.timing?.zone ?? t('未知')}
                    </td>
                    <td>
                      {item.timing?.instant && (
                        <>
                          <time dateTime={item.timing.instant}>{local(item.timing.instant)}</time>
                          <br />
                        </>
                      )}
                      {item.timing ? timing[item.timing.method] : t('未知')}
                    </td>
                    <td>
                      {item.timing ? certainty[item.timing.certainty] : t('未知')} ·{' '}
                      {item.timing?.period ?? t('未知')}
                      <br />
                      {item.timing?.eventId ?? ''}
                    </td>
                    <td>{item.timing?.currency ?? t('未知')}</td>
                    <td>{item.lastUpdated ?? t('未知')}</td>
                    <td>{item.epsActual ?? t('未知')}</td>
                    <td>{item.epsEstimated ?? t('未知')}</td>
                    <td>{item.revenueActual ?? t('未知')}</td>
                    <td>{item.revenueEstimated ?? t('未知')}</td>
                    <td>
                      {item.sameDateRows > 1
                        ? t('{count}条，待核对', { count: item.sameDateRows })
                        : t('1条')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="toolbar">
            <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
              {t('日历上一页')}
            </button>
            <span>
              {start + 1}–{Math.min(start + 10, report.items.length)} / {report.items.length}
            </span>
            <button
              type="button"
              disabled={start + 10 >= report.items.length}
              onClick={() => setPage(page + 1)}
            >
              {t('日历下一页')}
            </button>
          </div>
        </>
      )}
      <p className="fine-print">
        {t(
          'EPS 和收入保留来源原值，不跨币种汇总。确认状态描述来源的发布时间安排，预估不等于实际值。',
        )}
      </p>
      <details>
        <summary>{t('日历覆盖与缺项')}</summary>
        <ul>
          {report.issues.map((issue, index) => (
            <li key={index}>{taskNotice(issue, t)}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
