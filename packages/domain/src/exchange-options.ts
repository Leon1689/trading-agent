/** All prices are in quote points, never converted to cash or shares. */
interface Listing {
  id: string;
  series: string;
  strike: string;
  side: 'CALL' | 'PUT';
  expiry: string | null;
  dte: number | null;
  volume: string | null;
  openInterest: string | null;
  bid: string | null;
  ask: string | null;
  halted: boolean;
}
interface Request {
  side: 'BOTH' | 'CALL' | 'PUT';
  series?: string;
  expiryFrom?: string;
  expiryThrough?: string;
  minDte?: number;
  maxDte?: number;
  minVolume?: string;
  minOI?: string;
  twoSided: boolean;
  maxSpread?: string;
  sort: 'EXPIRY' | 'VOLUME' | 'OI' | 'STRIKE';
  page: number;
  size: number;
  limit?: number;
}
function points(s: string): bigint {
  const [integer = '', fraction = ''] = s.split('.');
  return BigInt(integer + fraction.padEnd(8, '0'));
}
function eligible(r: Listing, q: Request): boolean {
  if (q.side !== 'BOTH' && r.side !== q.side) return false;
  if (q.series && q.series !== r.series) return false;
  if (q.expiryFrom && (!r.expiry || r.expiry < q.expiryFrom)) return false;
  if (q.expiryThrough && (!r.expiry || r.expiry > q.expiryThrough)) return false;
  if (q.minDte !== undefined && (r.dte === null || r.dte < q.minDte)) return false;
  if (q.maxDte !== undefined && (r.dte === null || r.dte > q.maxDte)) return false;
  if (q.minVolume !== undefined && (r.volume === null || BigInt(r.volume) < BigInt(q.minVolume)))
    return false;
  if (
    q.minOI !== undefined &&
    (r.openInterest === null || BigInt(r.openInterest) < BigInt(q.minOI))
  )
    return false;
  if (q.twoSided || q.maxSpread !== undefined) {
    if (r.halted || r.bid === null || r.ask === null || points(r.bid) === 0n) return false;
    const spread = points(r.ask) - points(r.bid);
    if (spread < 0n || (q.maxSpread !== undefined && spread > points(q.maxSpread))) return false;
  }
  return true;
}
function compare(left: Listing, right: Listing, order: Request['sort']): number {
  if (order === 'VOLUME' || order === 'OI') {
    const key = order === 'VOLUME' ? 'volume' : 'openInterest';
    const x = BigInt(left[key] ?? '-1');
    const y = BigInt(right[key] ?? '-1');
    if (x !== y) return x > y ? -1 : 1;
  }
  const strike = points(left.strike) - points(right.strike);
  const days = (left.dte ?? Infinity) - (right.dte ?? Infinity);
  if (order !== 'STRIKE' && days) return days;
  if (strike) return strike < 0n ? -1 : 1;
  if (days) return days;
  return left.id === right.id ? 0 : left.id < right.id ? -1 : 1;
}
/** Sort the entire eligible universe before applying the requested count and page. */
export function pageExchangeOptions<T extends Listing>(
  list: T[],
  q: Request,
): {
  matched: number;
  selected: number;
  rows: T[];
} {
  const eligibleRows = list.filter((r) => eligible(r, q)).sort((a, b) => compare(a, b, q.sort));
  const first = (q.page - 1) * q.size;
  const selected = Math.min(q.limit ?? eligibleRows.length, eligibleRows.length);
  return {
    matched: eligibleRows.length,
    selected,
    rows: eligibleRows.slice(first, Math.min(selected, first + q.size)),
  };
}
