import type { ReactNode } from 'react';
import { DailyInstantSchema } from '../../../../../packages/contracts/src/daily-attribution.ts';
import type {
  DailyAttribution,
  DailyContribution,
} from '../../../../../packages/contracts/src/daily-attribution.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { document, documents } from '../../shared/models.ts';
import { contributionMoney } from './HoldingsContribution.tsx';
type EventNote = { symbol: string; title: string; source: string; published: string };
function matchingEvents(day: DailyAttribution, research: unknown): EventNote[] {
  const symbols = new Set(day.rows.map((row) => row.symbol));
  const start = Date.parse(day.periodStartAt);
  const end = Date.parse(day.periodEndAt);
  const seen = new Set<string>();
  const events: EventNote[] = [];
  for (const result of documents(document(research).results)) {
    const symbol = result.symbol;
    if (typeof symbol !== 'string' || !symbols.has(symbol)) continue;
    const news = document(document(result.sections).news);
    const source = news.source;
    if (typeof source !== 'string' || !source.trim()) continue;
    for (const item of documents(news.data)) {
      const title = item.title;
      const stamp = DailyInstantSchema.safeParse(item.publishedDate ?? item.publishedAt);
      if (
        !stamp.success ||
        typeof title !== 'string' ||
        !title.trim() ||
        (item.symbol != null && item.symbol !== symbol)
      )
        continue;
      const at = Date.parse(stamp.data);
      const key = JSON.stringify([symbol, source, title, at]);
      if (at <= start || at > end || seen.has(key)) continue;
      seen.add(key);
      events.push({ symbol, title, source, published: stamp.data });
    }
  }
  return events.sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
}
export function DailyExplanation({
  value,
}: {
  value: Exclude<DailyContribution, { status: 'RECONCILED' }>;
}): ReactNode {
  const t = useI18n();
  const issue = value.issue;
  if (!issue)
    return <p>{value.reason ?? t('旧记录未提供逐持仓日收益和统计区间，无法计算日收益贡献。')}</p>;
  const label =
    issue === 'NOT_PROVIDED'
      ? t('缺少逐持仓日收益与现金流依据，请核对来源期间或补充材料。')
      : ['OBSERVED_AT', 'PERIOD', 'FILL_TIME'].includes(issue)
        ? t('日收益暂不可核对。请复核起止日期、时区、估值和成交时间。')
        : ['QUANTITY', 'PRICE', 'PRECISION', 'MISSING_VALUE'].includes(issue)
          ? t('日收益暂不可核对。请复核数量、单价、合约乘数和分币精度。')
          : ['CASH', 'TOTAL_PNL', 'POSITION_PNL'].includes(issue)
            ? t('日收益暂不可核对。请复核逐笔净损益、现金流水和币种合计。')
            : t('日收益暂不可核对。请复核覆盖范围、标的身份和来源时间。');
  return (
    <p>
      {label} <code>{issue}</code>
    </p>
  );
}
export function DailyAttributionView({
  day,
  research,
}: {
  day: DailyAttribution;
  research: unknown;
}): ReactNode {
  const t = useI18n();
  const events = matchingEvents(day, research);
  const eventSymbols = new Set(events.map((item) => item.symbol));
  const unmatched = [
    ...new Set(day.rows.filter((row) => !eventSymbols.has(row.symbol)).map((row) => row.symbol)),
  ];
  const money = (amount: string): string => contributionMoney(amount, t);
  const signed = (amount: string): string => (BigInt(amount) > 0n ? '+' : '') + money(amount);
  const rank = (id: string | null): string => {
    const row = day.rows.find((item) => item.instrumentId === id);
    return row ? row.symbol + ' (' + row.instrumentId + ') ' + signed(row.netPnlCents) : t('无');
  };
  const trades = day.rows
    .filter((row) => row.fills.length || row.feesCents !== '0' || row.incomeCents !== '0')
    .map((row) => row.symbol + ' (' + row.instrumentId + ')');
  const flows = day.totals
    .filter((row) => row.externalFlowCents !== '0' || row.otherNetPnlCents !== '0')
    .map((row) => row.currency);
  return (
    <section className="daily-attribution" aria-label={t('单日收益核对')}>
      <h5>
        {t('单日收益核对')} ·{' '}
        {day.sourceKind === 'SYNTHETIC_FIXTURE'
          ? t('合成样本，供测试核对')
          : day.sourceKind === 'HUMAN_IMPORTED_UNVERIFIED'
            ? t('本人导入，来源未经独立核实')
            : t('账户来源报告，按快照核对')}
      </h5>
      <p>
        {day.periodStartAt} {t('至')} {day.periodEndAt} · {day.timeZone}
      </p>
      <p>{t('按来源所列日期核算，计划运行时间与收益期间可能不同。')}</p>
      <details>
        <summary>{t('查看估值与现金流来源')}</summary>
        <p>
          {t('来源')} {day.sourceId} · {day.sourceDescription} · {day.sourceKind}
        </p>
        <p>
          {t('来源观察')} {day.sourceObservedAt} · {t('核算时间')} {day.evaluatedAt}{' '}
          {t('· 快照版本')} {day.snapshotRevision}
        </p>
        <p>
          {t('期初与期末价格')} · {day.priceSource}
        </p>
        <p>
          {t('成交、收入与现金流')} · {day.activitySource}
        </p>
      </details>
      <p>
        {t(
          '单日贡献等于期末市值减期初市值，加成交现金和收入，再减费用。卖出记正现金，买入记负现金。',
        )}
      </p>
      {day.totals.map((total) => (
        <section key={total.currency} className="daily-currency">
          <h5>
            {total.currency} · {t('单日净损益')} {signed(total.totalNetPnlCents)}
          </h5>
          <p>
            {t('持仓贡献合计')} {signed(total.positionsNetPnlCents)} · {t('其他净损益')}{' '}
            {signed(total.otherNetPnlCents)}
          </p>
          <p>
            {t('最大正贡献')} {rank(total.bestInstrumentId)} · {t('最大负贡献')}{' '}
            {rank(total.worstInstrumentId)}
          </p>
          <p>
            {t('期初现金')} {money(total.openingCashCents)} · {t('期末现金')}{' '}
            {money(total.closingCashCents)} · {t('外部净流入（不计入收益）')}{' '}
            {signed(total.externalFlowCents)}
          </p>
          {day.rows
            .filter((row) => row.currency === total.currency)
            .map((row) => (
              <details key={row.instrumentId}>
                <summary>
                  {row.symbol} ({row.instrumentId}) · {total.currency} {signed(row.netPnlCents)} ·{' '}
                  {row.positionStatus === 'HELD_AT_SNAPSHOT' ? t('快照仍持有') : t('期间已平仓')}
                </summary>
                <p>
                  {row.assetClass} · {t('合约乘数')} {row.multiplier}
                </p>
                <p>
                  {t('期初数量、单价与市值')} · {row.startQuantity} ×{' '}
                  {row.startPrice ?? t('无持仓时不适用')} · {money(row.openingValueCents)}
                </p>
                <p>
                  {t('期末数量、单价与市值')} · {row.endQuantity} ×{' '}
                  {row.endPrice ?? t('无持仓时不适用')} · {money(row.closingValueCents)}
                </p>
                <p>
                  {t('成交现金净额')} {signed(row.tradeCashCents)} · {t('收入净额')}{' '}
                  {signed(row.incomeCents)} · {t('扣除费用')} {money(row.feesCents)}
                </p>
                {row.fills.length > 0 && (
                  <ul aria-label={t('本期成交')}>
                    {row.fills.map((fill) => (
                      <li key={fill.id}>
                        {fill.id} · {fill.at} · {fill.quantity} × {fill.price}
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            ))}
        </section>
      ))}
      <h5>{t('核查同期事件')}</h5>
      <p>{t('仅列出有来源、代码和区间内发布时间的事件。同期发生不能证明价格变动原因。')}</p>
      {events.length ? (
        <ul>
          {events.map((note, index) => (
            <li key={index}>
              {note.symbol} · {note.title} · {note.source} · {note.published}
            </li>
          ))}
        </ul>
      ) : (
        <p>{t('简报没有足以匹配本期的事件记录，请核查原始来源。')}</p>
      )}
      {unmatched.length > 0 && (
        <p>
          {t('尚无可匹配的同期事件，需另行核查')} · {unmatched.join(' / ')}
        </p>
      )}
      {trades.length > 0 && (
        <p>
          {t('核对本期成交和费用')} · {trades.join(' / ')}
        </p>
      )}
      {flows.length > 0 && (
        <p>
          {t('核对外部资金和其他损益')} · {flows.join(' / ')}
        </p>
      )}
    </section>
  );
}
