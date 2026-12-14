import { BoardReadSchema } from '../../contracts/src/daily-market.ts';
import { localDay } from '../../contracts/src/daily-sources.ts';
import {
  EventReadSchema,
  matchesEvent,
  matchesEventFilter,
  publicationOrAcceptance,
} from '../../contracts/src/public-events.ts';
import {
  AlertBookSchema,
  BookBindingSchema,
  PublicAlertTargetSchema,
} from '../../contracts/src/public-alerts.ts';
import { compareObserved } from '../../domain/src/public-alerts.ts';
import type { AlertRecord, AlertSourceData, AlertDependencies } from '../../domain/src/alerts.ts';

interface PublicObservation {
  value: number;
  matched: boolean;
  asOf: string | null;
  newKeys?: string[];
  notification: Record<string, unknown>;
  state: Record<string, unknown>;
}

/** Do not synthesize a quote instant for a daily close or a publication. */
export function observePublicAlert(
  record: AlertRecord,
  response: AlertSourceData,
  now: number,
  fail: AlertDependencies['fail'],
): PublicObservation {
  const parsed = PublicAlertTargetSchema.safeParse(record.publicTarget);
  if (!parsed.success) throw fail('ALERT_TARGET_MISMATCH', '无法核实公开提醒目标。');
  const target = parsed.data;
  if (
    typeof response.receivedAt !== 'string' ||
    !Number.isFinite(Date.parse(response.receivedAt)) ||
    Date.parse(response.receivedAt) > now ||
    now - Date.parse(response.receivedAt) > record.maxAgeMs
  )
    throw fail('STALE_ALERT_DATA', '公开来源接收时间未知、过期或来自未来。');
  const receivedAt = response.receivedAt;
  if (
    typeof record.lastSourceReceivedAt === 'string' &&
    Date.parse(receivedAt) < Date.parse(record.lastSourceReceivedAt)
  )
    throw fail('ALERT_OBSERVATION_CONFLICT', '拒绝接收时刻倒退的提醒数据。');
  const header = {
    publicTarget: target,
    timezone: record.timezone,
    receivedAt,
    comparator: record.comparator,
  };
  const state = { lastSourceReceivedAt: receivedAt };
  if (target.kind === 'EVENTS') {
    const event = EventReadSchema.safeParse(response);
    if (
      !event.success ||
      !matchesEvent(event.data, target.requested) ||
      !event.data.complete ||
      event.data.data.excluded ||
      event.data.missing.length
    )
      throw fail('EVENT_PAGE_UNVERIFIED', '公开事件范围或时点未能核实。');
    const since = Date.parse(target.since);
    if (since > now) throw fail('NEWS_WINDOW_INVALID', '事件起始时间晚于检查时刻。');
    const lower = Math.max(since, now - target.lookbackHours * 3600000);
    const prior = Array.isArray(record.lastEventKeys) ? record.lastEventKeys : [];
    const known = new Set(prior);
    if (known.size !== prior.length)
      throw fail('ALERT_RECORD_INVALID', '已通知的事件记录存在冲突。');
    const rows = event.data.data.rows
      .filter(
        (row) =>
          !known.has(row.sourceId) &&
          Date.parse(publicationOrAcceptance(row)) >= lower &&
          (!target.keyword || matchesEventFilter(row, { keyword: target.keyword })),
      )
      .sort(
        (a, b) =>
          Date.parse(publicationOrAcceptance(b)) - Date.parse(publicationOrAcceptance(a)) ||
          a.sourceId.localeCompare(b.sourceId),
      );
    const value = rows.length;
    const matched = value >= record.threshold;
    if (matched && value + known.size > 10000)
      throw fail('NEWS_DEDUP_LIMIT', '已达到事件去重容量。请暂停并核对范围。');
    const asOf = rows[0] ? publicationOrAcceptance(rows[0]) : null;
    return {
      matched,
      value,
      asOf,
      newKeys: rows.map((row) => row.sourceId),
      state: {
        ...state,
        lastExactValue: String(value),
        lastPageSize: event.data.data.rows.length,
        lastWindowFrom: new Date(lower).toISOString(),
      },
      notification: {
        ...header,
        unit: 'NEW_PUBLIC_EVENTS',
        exactValue: String(value),
        sourceScope: 'RETURNED_PAGE',
        events: rows,
        windowFrom: new Date(lower).toISOString(),
        message: `本页有 ${value} 条未提醒的公开记录。以公告发布或申报受理时间为准。`,
      },
    };
  }
  const result = (
    exact: string,
    asOf: string | null,
    meta: Record<string, unknown>,
    notification: Record<string, unknown>,
  ): PublicObservation => {
    const comparison = compareObserved(exact, target.thresholdText);
    return {
      value: Number(exact),
      asOf,
      matched: record.comparator === 'gte' ? comparison >= 0 : comparison <= 0,
      state: { ...state, ...meta, lastExactValue: exact },
      notification: { ...header, ...notification, exactValue: exact },
    };
  };
  const checkPrior = (current: string, previous: unknown, exact: string): void => {
    if (previous === undefined) return;
    if (
      typeof previous !== 'string' ||
      !Number.isFinite(Date.parse(previous)) ||
      typeof record.lastExactValue !== 'string' ||
      Date.parse(current) < Date.parse(previous) ||
      (Date.parse(current) === Date.parse(previous) &&
        compareObserved(exact, record.lastExactValue) !== 0)
    )
      throw fail('ALERT_OBSERVATION_CONFLICT', '拒绝倒退或同一时点不一致的报价。');
  };
  if (target.kind === 'TWSE_CLOSE') {
    const data = BoardReadSchema.safeParse(response);
    if (!data.success) throw fail('ALERT_TARGET_MISMATCH', '无法核实交易所名册和成交表。');
    const page = data.data.data;
    const row = page.rows.find((item) => item.code === target.code);
    if (!row?.close || !row.trades || row.trades === '0' || !row.shares || row.shares === '0')
      throw fail('ALERT_DATA_MISSING', '未找到有效交易及收盘价。');
    const lag =
      (Date.parse(localDay(new Date(now).toISOString(), 'Asia/Taipei')) - Date.parse(page.day)) /
      86400000;
    if (lag < 0 || lag > target.maxLagDays)
      throw fail('STALE_ALERT_DATA', '股票观察日超出设定的台北日历日范围。');
    checkPrior(page.day, record.lastTradingDay, row.close);
    return result(
      row.close,
      null,
      { lastTradingDay: page.day, lastRosterDay: page.rosterDay },
      {
        unit: 'TWD',
        tradingDay: page.day,
        rosterDay: page.rosterDay,
        instrument: row.name,
        message: `TWSE ${row.code} · ${page.day} 收盘价 ${row.close} TWD。盘后日数据，发布时刻与延迟未知。`,
      },
    );
  }
  const checked = AlertBookSchema.safeParse(response);
  if (!checked.success) throw fail('BOOK_UNVERIFIED', '盘口的标的、报价单位或时间无法核实。');
  const { asOf, data } = checked.data;
  if (
    data.marketId !== target.marketId ||
    data.outcomeIndex !== target.outcomeIndex ||
    data.outcome !== target.outcomeLabel
  )
    throw fail('ALERT_TARGET_MISMATCH', '预测市场或结果不匹配。');
  const old = BookBindingSchema.safeParse(record.bookBinding);
  if (
    (record.bookBinding !== undefined || record.lastSourceAsOf !== undefined) &&
    (!old.success ||
      old.data.assetId !== data.binding.assetId ||
      old.data.conditionId !== data.binding.conditionId)
  )
    throw fail('ALERT_TARGET_MISMATCH', '预测市场条件或结果标识已变化。');
  if (
    Date.parse(data.closesAt) <= now ||
    Date.parse(asOf) > now ||
    now - Date.parse(asOf) > record.maxAgeMs
  )
    throw fail('STALE_ALERT_DATA', '盘口已过期或事件已结束。');
  const value = target.side === 'bid' ? data.bestBid : data.bestAsk;
  if (value === null) throw fail('ALERT_DATA_MISSING', '盘口未提供所选一侧的有效价格。');
  checkPrior(asOf, record.lastSourceAsOf, value);
  return result(
    value,
    asOf,
    { lastSourceAsOf: asOf, bookBinding: data.binding },
    {
      unit: 'USD_PER_1_USD_PAYOUT',
      bookBinding: data.binding,
      message: `Polymarket ${target.marketId} · ${target.outcomeLabel} · ${target.side} ${value} USD / 每 1 USD 兑付。盘口时点 ${asOf}。仅供提醒。`,
    },
  );
}
