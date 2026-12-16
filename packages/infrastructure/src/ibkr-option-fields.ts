import { z } from 'zod';
import {
  IbkrOptionQuoteSchema,
  type IbkrOptionQuery,
  type IbkrListedOption,
} from '../../contracts/src/ibkr-option-research.ts';
import { assessCandidateLiquidity } from '../../domain/src/option-candidate-screen.ts';
import { reject } from './provider-values.ts';

export type WireQuote = z.infer<typeof IbkrOptionQuoteSchema>[number];
const feedKinds = {
  R: 'REALTIME',
  D: 'DELAYED',
  Z: 'FROZEN',
  Y: 'DELAYED_FROZEN',
  N: 'NOT_SUBSCRIBED',
  i: 'INCOMPLETE',
} as const;
function decimal(value: unknown, positive = false): string | null {
  const text = String(value ?? '').trim();
  return /^-?\d{1,15}(?:\.\d{1,12})?$/.test(text) && (!positive || Number(text) > 0) ? text : null;
}
function count(value: unknown): number | null {
  const text = String(value ?? '').trim();
  return /^(?:0|[1-9]\d{0,14})$/.test(text) && Number.isSafeInteger(Number(text))
    ? Number(text)
    : null;
}
export type Terms = Pick<
  IbkrListedOption,
  'conid' | 'expiration' | 'calendarDays' | 'right' | 'strike' | 'multiplier' | 'currency'
>;
export function quoteData(
  row: WireQuote | undefined,
  terms: Terms,
  query: IbkrOptionQuery,
  now: number,
): IbkrListedOption {
  const avail = String(row?.['6509'] ?? '');
  const availability = /^[A-Za-z-]{1,12}$/.test(avail) ? avail : null;
  const feed = availability
    ? (feedKinds[availability[0] as keyof typeof feedKinds] ?? 'UNKNOWN')
    : 'UNKNOWN';
  const timestamp = count(row?._updated);
  const updatedAt =
    timestamp && timestamp > 1000000000000 && timestamp <= now
      ? new Date(timestamp).toISOString()
      : null;
  const raw = String(row?.['7638'] ?? '').trim();
  // A display string such as 12.3K is not proof of exactly 12,300 open contracts.
  const openInterestRaw = /^\d{1,15}(?:\.\d{1,5})?[KMB]?$/i.test(raw) ? raw : null;
  const openInterestExact = count(openInterestRaw);
  const volume = count(row?.['7762']);
  const bid = decimal(row?.['84'], true);
  const ask = decimal(row?.['86'], true);
  const reportedDelta = decimal(row?.['7308']);
  const delta =
    reportedDelta !== null && Math.abs(Number(reportedDelta)) <= 1 ? reportedDelta : null;
  const gamma = decimal(row?.['7309']);
  const theta = decimal(row?.['7310']);
  const vega = decimal(row?.['7311']);
  const ivText = String(row?.['7633'] ?? '').trim();
  const ivPercent = /^\d+(?:\.\d+)?%?$/.test(ivText) ? decimal(ivText.replace(/%$/, '')) : null;
  const issues: IbkrListedOption['issues'] = [];
  if (!updatedAt) issues.push('NO_QUOTE_TIME');
  if (feed === 'UNKNOWN') issues.push('UNKNOWN_AVAILABILITY');
  if (feed !== 'REALTIME') issues.push('NON_REALTIME');
  if (updatedAt && timestamp !== null && now - timestamp > 60000) issues.push('STALE_QUOTE');
  if (!bid || !ask) issues.push('MISSING_PRICE');
  if ([delta, gamma, theta, vega, ivPercent].includes(null)) issues.push('MISSING_GREEKS');
  if (openInterestRaw === null) issues.push('NO_INTEREST');
  else if (openInterestExact === null) issues.push('FORMATTED_INTEREST');
  if (volume === null) issues.push('NO_VOLUME');
  const screened =
    query.minOpenInterest !== undefined ||
    query.minVolume !== undefined ||
    query.maxRelativeSpread !== undefined;
  const liquidity = assessCandidateLiquidity(
    {
      contract: terms.conid,
      bid,
      ask,
      openInterest: openInterestExact === null ? null : String(openInterestExact),
    },
    {
      minOpenInterest: String(query.minOpenInterest ?? 0),
      maxRelativeSpread: String(query.maxRelativeSpread ?? 2),
    },
  );
  if (liquidity.reasons.includes('OPEN_INTEREST_TOO_LOW')) issues.push('INTEREST_LIMIT');
  if (liquidity.reasons.includes('SPREAD_TOO_WIDE')) issues.push('SPREAD_LIMIT');
  if (liquidity.reasons.includes('QUOTE_INVALID_OR_PRECISION_UNSUPPORTED'))
    issues.push('CROSSED_QUOTE');
  if (query.minVolume !== undefined && volume !== null && volume < query.minVolume)
    issues.push('VOLUME_LIMIT');
  const filter = !screened
    ? 'UNFILTERED'
    : issues.some((i) => i.endsWith('_LIMIT'))
      ? 'EXCLUDED'
      : issues.some(
            (i) =>
              i !== 'MISSING_GREEKS' &&
              !(query.minVolume === undefined && i === 'NO_VOLUME') &&
              !(
                query.minOpenInterest === undefined &&
                ['NO_INTEREST', 'FORMATTED_INTEREST'].includes(i)
              ),
          )
        ? 'INCOMPLETE'
        : 'WITHIN_FILTER';
  return {
    ...terms,
    availability,
    feed,
    updatedAt,
    bid,
    ask,
    delta,
    gamma,
    theta,
    vega,
    ivPercent,
    openInterestRaw,
    openInterestExact,
    volume,
    filter,
    issues,
  };
}
export function parseQuotes(value: unknown, selected: Set<string>): Map<string, WireQuote> {
  const rows = IbkrOptionQuoteSchema.parse(value);
  const map = new Map<string, WireQuote>();
  for (const row of rows) {
    if (!selected.has(row.conid) || map.has(row.conid))
      reject('CONTRACT_MISMATCH', 'Unexpected or duplicate IBKR quote.', 502);
    map.set(row.conid, row);
  }
  return map;
}
