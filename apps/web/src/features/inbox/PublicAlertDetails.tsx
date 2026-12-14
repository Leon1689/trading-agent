import { useI18n, useLanguageLocale } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import { display } from '../../shared/models.ts';
import {
  PublicAlertTargetSchema,
  PublicReleaseListSchema,
  BookBindingSchema,
} from '../../../../../packages/contracts/src/public-alerts.ts';
import { publicationOrAcceptance } from '../../../../../packages/contracts/src/public-events.ts';
import { alertLocalTime } from './prediction-alert-input.ts';
import './public-alerts.css';

export function PublicAlertDetails({
  entry,
  notification = false,
}: {
  entry: Readonly<Record<string, unknown>>;
  notification?: boolean;
}): ReactNode {
  const t = useI18n();
  const locale = useLanguageLocale();
  const asLocal = (v: unknown): string => alertLocalTime(v, entry.timezone, locale, t);
  const value = PublicAlertTargetSchema.safeParse(entry.publicTarget);
  if (!value.success) return <p role="alert">{t('公开提醒身份无法核实。')}</p>;
  const target = value.data;
  const book = target.kind === 'CLOB';
  const stock = target.kind === 'TWSE_CLOSE';
  const threshold = target.kind === 'EVENTS' ? entry.threshold : target.thresholdText;
  const unit = stock ? 'TWD' : book ? t('USD/每1 USD兑付') : t('新增记录');
  const label =
    target.kind === 'TWSE_CLOSE'
      ? t('TWSE · 股票收盘价') + ' · ' + target.code
      : target.kind === 'CLOB'
        ? 'Polymarket · ' +
          target.marketId +
          ' · #' +
          target.outcomeIndex +
          ' ' +
          target.outcomeLabel +
          ' · ' +
          (target.side === 'bid' ? t('盘口最佳买价') : t('盘口最佳卖价'))
        : 'cik' in target.requested
          ? 'SEC · ' + target.requested.symbol + ' · ' + target.requested.cik
          : target.requested.category === 'MACRO'
            ? t('宏观 · 货币政策')
            : t('行业 · 银行监管');
  const evidence = PublicReleaseListSchema.safeParse(entry.events);
  const identity = BookBindingSchema.safeParse(entry.bookBinding);
  const day = notification ? entry.tradingDay : entry.lastTradingDay;
  const roster = notification ? entry.rosterDay : entry.lastRosterDay;
  const checked = notification ? entry.observedAt : entry.lastCheckedAt;
  const received = notification ? entry.receivedAt : entry.lastSourceReceivedAt;
  const outcome = notification
    ? (entry.exactValue ??
      (target.kind === 'EVENTS' &&
      typeof entry.value === 'number' &&
      Number.isSafeInteger(entry.value)
        ? String(entry.value)
        : undefined))
    : entry.lastExactValue;
  const lower = notification ? entry.windowFrom : entry.lastWindowFrom;
  return (
    <div className="public-alert-details">
      <p>{label}</p>
      <p>
        <strong>
          {entry.comparator === 'lte' ? '≤' : '≥'} {display(threshold)} {unit}
        </strong>
        {!notification && (
          <>
            {' '}
            · {entry.enabled ? t('已启用') : t('已暂停')}
            {entry.once === true && <> · {t('仅触发一次')}</>}
          </>
        )}
      </p>
      {checked && typeof checked === 'string' ? (
        <p>
          {t('最近检查{at} · 值{value}', { at: asLocal(checked), value: display(outcome) })} {unit}
        </p>
      ) : (
        <p>{t('尚无有效检查结果')}</p>
      )}
      {typeof received === 'string' && (
        <p className="fine-print">{t('接收时刻 {at}', { at: asLocal(received) })}</p>
      )}
      {!notification && typeof entry.maxAgeMs === 'number' && (
        <p className="fine-print">
          {t('显示时区（IANA）')} · {display(entry.timezone)} · {t('允许数据年龄（分钟）')}{' '}
          {entry.maxAgeMs / 60000}
        </p>
      )}
      {target.kind === 'TWSE_CLOSE' && (
        <>
          <p>{t('按台北日历日核对收盘价与成交记录。另核对本次读取的时间。发布时间和延迟未知。')}</p>
          <p>{t('日历日上限 {days}', { days: target.maxLagDays })}</p>
          {typeof day === 'string' && (
            <p>
              {t('观察日期')} · {day} · Asia/Taipei · {t('名册日期')} · {display(roster)}
            </p>
          )}
          {typeof day === 'string' && (
            <details>
              <summary>{t('来源与授权')}</summary>
              <p>
                {t('金融監督管理委員會證券期貨局 / 臺灣證券交易所')} · {day.slice(0, 4)} ·{' '}
                <a
                  href="https://data.gov.tw/dataset/11549"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t('盤後資訊 · 個股日成交資訊')}
                </a>{' '}
                · {typeof roster === 'string' && roster.slice(0, 4)} ·{' '}
                <a
                  href="https://data.gov.tw/dataset/18419"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t('上市公司基本資料')}
                </a>
              </p>
              <a href="https://data.gov.tw/license" target="_blank" rel="noopener noreferrer">
                {t('本资料依政府资料开放授权条款第 1 版提供，遵守条款方可使用。')}
              </a>
            </details>
          )}
        </>
      )}
      {target.kind === 'CLOB' && (
        <>
          <p>
            {t('最近有效源时点{at}', {
              at: asLocal(notification ? entry.asOf : entry.lastSourceAsOf),
            })}
          </p>
          {identity.success && (
            <details>
              <summary>{t('已核对的市场与结果')}</summary>
              <code>{identity.data.conditionId}</code>
              <br />
              <code>{identity.data.assetId}</code>
            </details>
          )}
        </>
      )}
      {target.kind === 'EVENTS' && (
        <>
          <p>
            {t('事件起点 {since} · 滚动 {hours} 小时', {
              since: asLocal(target.since),
              hours: target.lookbackHours,
            })}
          </p>
          {target.keyword && (
            <p>
              {t('原文关键词或申报条目（可选）')} · {target.keyword}
            </p>
          )}
          {typeof lower === 'string' && (
            <p className="fine-print">
              {t('本次起点 {at} · 仅限近期索引', { at: asLocal(lower) })}
            </p>
          )}
          {notification &&
            (evidence.success &&
            evidence.data.length === Number(outcome) &&
            new Set(evidence.data.map((row) => row.sourceId)).size === evidence.data.length &&
            evidence.data.every((row) =>
              row.category === 'COMPANY'
                ? 'cik' in target.requested &&
                  row.cik === target.requested.cik &&
                  row.symbol === target.requested.symbol
                : 'category' in target.requested && row.category === target.requested.category,
            ) ? (
              <details>
                <summary>{t('查看 {count} 条触发记录', { count: evidence.data.length })}</summary>
                <ol>
                  {evidence.data.map((row) => (
                    <li key={row.sourceId}>
                      <a href={row.url} target="_blank" rel="noopener noreferrer">
                        {row.title}
                      </a>
                      <p>
                        {row.category === 'COMPANY'
                          ? t('受理 {at}', { at: asLocal(publicationOrAcceptance(row)) })
                          : t('发布时间 {at}', { at: asLocal(publicationOrAcceptance(row)) })}
                      </p>
                      {row.category === 'COMPANY' && <code>{row.sourceId}</code>}
                    </li>
                  ))}
                </ol>
              </details>
            ) : (
              <p role="alert">{t('公开提醒身份无法核实。')}</p>
            ))}
        </>
      )}
    </div>
  );
}
