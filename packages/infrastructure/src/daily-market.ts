import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  BoardReadSchema,
  BoardLookupSchema,
  TreasuryLookupSchema,
} from '../../contracts/src/daily-market.ts';
import {
  StockSourceSchema,
  ListedSourceSchema,
  IndexSourceSchema,
  QtySchema,
  PriceTextSchema,
  ChangeTextSchema,
  YieldDaySchema,
  taiwanDay,
  twseRoot,
  dailyPaths,
  curveUrl,
  curveParams,
  curvePath,
} from '../../contracts/src/daily-sources.ts';
import type { StockRow } from '../../contracts/src/daily-sources.ts';
import { envelope, reject, type ProviderEnvelope } from './provider-values.ts';
import type { ReadOnlyTransport } from './read-transport.ts';

function invalid(): never {
  return reject('UPSTREAM_SCHEMA', 'Daily data failed source or date checks', 502);
}
function numberText(s: string, schema: typeof QtySchema): string | null {
  if (!s) return null;
  const parsed = schema.safeParse(s);
  if (!parsed.success) return invalid();
  return parsed.data;
}
function commonDay(values: string[]): string {
  if (new Set(values).size !== 1) return invalid();
  return taiwanDay(values[0] ?? '') ?? invalid();
}
function listingDate(raw: string): string {
  const value = raw.slice(0, 4) + '-' + raw.slice(4, 6) + '-' + raw.slice(6);
  if (!z.iso.date().safeParse(value).success) return invalid();
  return value;
}
function stockPage(roster: unknown, quotes: unknown): ProviderEnvelope<unknown> {
  const listed = z.array(ListedSourceSchema).min(1).max(5000).safeParse(roster);
  const tape = z.array(StockSourceSchema).min(1).max(5000).safeParse(quotes);
  if (!listed.success || !tape.success) return invalid();
  const rosterDay = commonDay(listed.data.map((x) => x.出表日期));
  const day = commonDay(tape.data.map((x) => x.Date));
  const members = new Map(
    listed.data.map((x) => [
      x.公司代號,
      { industry: x.產業別 || null, listedOn: listingDate(x.上市日期) },
    ]),
  );
  if (
    members.size !== listed.data.length ||
    new Set(tape.data.map((q) => q.Code)).size !== tape.data.length
  )
    return invalid();
  const rows: StockRow[] = [];
  let unmatched = 0;
  let excludedProducts = 0;
  let notYetListed = 0;
  for (const item of tape.data) {
    const member = members.get(item.Code);
    if (!member) {
      unmatched++;
      continue;
    }
    if (!/^\d{4}$/.test(item.Code) || member.industry === '91' || /-DR$/i.test(item.Name)) {
      excludedProducts++;
      continue;
    }
    if (member.listedOn > day) {
      notYetListed++;
      continue;
    }
    const close = numberText(item.ClosingPrice, PriceTextSchema);
    rows.push({
      code: item.Code,
      name: item.Name,
      industry: member.industry,
      trades: numberText(item.Transaction, QtySchema),
      amount: numberText(item.TradeValue, QtySchema),
      shares: numberText(item.TradeVolume, QtySchema),
      close: close && /[1-9]/.test(close) ? close : null,
      change: numberText(item.Change, ChangeTextSchema),
    });
  }
  const complete = rows.every((r) =>
    [r.trades, r.amount, r.shares, r.close, r.change].every((x) => x !== null),
  );
  const meta = {
    stocksUrl: twseRoot + dailyPaths.stocks,
    rosterUrl: twseRoot + dailyPaths.companies,
    day,
    rosterDay,
    unit: 'TWD',
    rosterSize: members.size,
    stockFileSize: tape.data.length,
    memberCount: rows.length,
    unmatched,
    excludedProducts,
    notYetListed,
    missingClose: rows.filter((q) => !q.close).length,
    notTraded: rows.filter((q) => !q.trades || q.trades === '0' || !q.shares || q.shares === '0')
      .length,
    rows,
  };
  const receivedAt = new Date().toISOString();
  const snapshot = createHash('sha256')
    .update(JSON.stringify([receivedAt, meta]))
    .digest('hex');
  const value = envelope(
    'twse',
    { ...meta, snapshot },
    { receivedAt, mode: 'delay_unverified', complete, missing: complete ? [] : ['daily_fields'] },
  );
  if (!BoardReadSchema.safeParse(value).success) return invalid();
  return value;
}
/** A single per-provider public snapshot supports deterministic pagination.
 * Reads with a stale id never fall through to a fresh or synthetic universe. */
export function createDailyStocks(
  transport: ReadOnlyTransport,
): (input: unknown, signal?: AbortSignal) => Promise<ProviderEnvelope<unknown>> {
  let recent: ProviderEnvelope<unknown> | undefined;
  let latest = 0;
  return async (input, signal) => {
    const { snapshot, transient } = BoardLookupSchema.parse(input);
    if (snapshot) {
      const current = BoardReadSchema.safeParse(recent);
      if (!current.success || snapshot !== current.data.data.snapshot)
        return reject('SNAPSHOT_EXPIRED', 'Refresh daily stock list', 409);
      return current.data;
    }
    const ticket = transient ? undefined : ++latest;
    const master = await transport.get('twse', dailyPaths.companies, {}, {}, signal);
    const stocks = await transport.get('twse', dailyPaths.stocks, {}, {}, signal);
    const page = stockPage(master, stocks);
    if (signal?.aborted) return reject('ABORTED', 'Read was cancelled', 499);
    if (ticket === latest) recent = structuredClone(page);
    return page;
  };
}
export async function dailyIndex(
  transport: ReadOnlyTransport,
  signal?: AbortSignal,
): Promise<ProviderEnvelope<unknown>> {
  const raw = await transport.get('twse', dailyPaths.index, {}, {}, signal);
  const series = z.array(IndexSourceSchema).min(1).max(366).safeParse(raw);
  if (!series.success || new Set(series.data.map((x) => x.Date)).size !== series.data.length)
    return invalid();
  const latest = series.data.sort((a, b) => b.Date.localeCompare(a.Date))[0];
  if (!latest) return invalid();
  return envelope(
    'twse',
    {
      day: taiwanDay(latest.Date),
      url: twseRoot + dailyPaths.index,
      id: 'TAIEX',
      unit: 'POINTS',
      points: latest.TAIEX,
      change: latest.Change,
      shares: latest.TradeVolume,
      amount: latest.TradeValue,
      trades: latest.Transaction,
    },
    { mode: 'delay_unverified', complete: true },
  );
}
export async function dailyTreasury(
  transport: ReadOnlyTransport,
  input: unknown,
  signal?: AbortSignal,
): Promise<ProviderEnvelope<unknown>> {
  const { year } = TreasuryLookupSchema.parse(input);
  if (year > new Date().getUTCFullYear())
    return reject('INVALID_INPUT', 'A future series is not available', 400);
  const raw = await transport.get('treasury', curvePath(year), curveParams(year), {}, signal);
  const series = z.array(YieldDaySchema).min(1).max(366).safeParse(raw);
  if (
    !series.success ||
    series.data.some((s) => !s.day.startsWith(year + '-')) ||
    new Set(series.data.map((s) => s.day)).size !== series.data.length
  )
    return invalid();
  const observation = series.data.sort((a, b) => b.day.localeCompare(a.day))[0];
  if (!observation) return invalid();
  const complete = Object.values(observation.values).every((v) => v !== null);
  return envelope(
    'treasury',
    { year, url: curveUrl(year), observation, unit: 'PERCENT_PER_ANNUM' },
    { mode: 'delay_unverified', complete, missing: complete ? [] : ['missing_par_yields'] },
  );
}
