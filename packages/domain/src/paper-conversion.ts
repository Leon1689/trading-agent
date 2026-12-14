import { TradingError } from './trading-error.ts';
export function requireConversion(
  ok: unknown,
  code = 'CONVERSION_CHANGED',
  status = 409,
): asserts ok {
  if (!ok) throw new TradingError(code, '请重新核对模拟换汇账户、金额和最新状态。', status);
}
export function currencyUnits(value: string, places: number, roundUp = false): bigint {
  requireConversion(
    /^\d{1,22}(?:\.\d{1,10})?$/.test(value) &&
      Number.isInteger(places) &&
      places >= 0 &&
      places <= 10,
    'CONVERSION_AMOUNT',
  );
  const [raw = '0', fraction = ''] = value.split('.');
  const extra = fraction.slice(places);
  return (
    BigInt(raw + fraction.slice(0, places).padEnd(places, '0')) +
    (roundUp && /[1-9]/.test(extra) ? 1n : 0n)
  );
}
type Reference = {
  estimatedCreditMinor: string;
  requiredMinor: string;
  prior24hMinor: string;
  remaining24hMinor: string;
};
interface Price {
  instrument: { debitMinor: string };
  feeMinor: string;
  settledMinor: string;
  cashMinor: string;
  availableMinor: string;
  bid: string;
  ask: string;
}
interface Cap {
  maxDailyDebitMinor: string;
  feeReserveMinor: string;
  keepCashMinor: string;
}
export function conversionQuote(e: Price, l: Cap, prior24hMinor: string): Reference {
  const debit = currencyUnits(e.instrument.debitMinor, 0);
  const rate = currencyUnits(e.ask, 10);
  const bid = currencyUnits(e.bid, 10);
  requireConversion(debit > 0n && rate >= bid && bid > 0n, 'CONVERSION_QUOTE');
  const estimated = (debit * 10000000000n) / rate;
  requireConversion(estimated > 0n, 'CONVERSION_AMOUNT');
  const reserved = currencyUnits(l.feeReserveMinor, 0);
  requireConversion(currencyUnits(e.feeMinor, 0) <= reserved, 'CONVERSION_FEE');
  const remaining =
    currencyUnits(l.maxDailyDebitMinor, 0) - currencyUnits(prior24hMinor, 0) - debit - reserved;
  requireConversion(remaining >= 0n, 'CONVERSION_LIMIT');
  const required = debit + reserved + currencyUnits(l.keepCashMinor, 0);
  requireConversion(
    [e.availableMinor, e.settledMinor, e.cashMinor].every((n) => currencyUnits(n, 0) >= required),
    'CONVERSION_CASH',
  );
  return {
    requiredMinor: String(required),
    estimatedCreditMinor: String(estimated),
    prior24hMinor,
    remaining24hMinor: String(remaining),
  };
}
export function freshConversion(
  quote: { ledgerAt: string; summaryAt: string; quoteAt: string; checkedAt: string },
  now: number,
): void {
  const age = (stamp: string): number => now - Date.parse(stamp);
  requireConversion(
    [quote.ledgerAt, quote.summaryAt, quote.quoteAt, quote.checkedAt].every(
      (t) => age(t) >= 0 && age(t) < 60000,
    ) &&
      age(quote.quoteAt) < 30000 &&
      age(quote.checkedAt) < 30000,
    'CONVERSION_STALE',
  );
}
export function pendingConversion(stage: string | undefined): boolean {
  return (
    !!stage &&
    !['CANCELLED', 'REJECTED', 'DECLINED', 'ABORTED', 'FILLED', 'EXPIRED'].includes(stage)
  );
}
interface Observation {
  orderId: string;
  filled: string;
  remaining: string;
  total: string;
  status: string;
  observedAt: string;
}
export type ConversionSeen =
  'CANCELLED' | 'WORKING' | 'PARTIAL' | 'FILLED' | 'EXPIRED' | 'CANCEL_PENDING' | 'REJECTED';
/** Raw broker size is compared only within this order. It never implies settled cash. */
export function conversionStage(o: Observation, previous?: Observation | null): ConversionSeen {
  const filled = currencyUnits(o.filled, 10);
  const left = currencyUnits(o.remaining, 10);
  const total = currencyUnits(o.total, 10);
  const match = 'CONVERSION_OBSERVATION';
  requireConversion(
    total > 0n && filled <= total && left <= total && left + filled <= total,
    match,
  );
  if (previous)
    requireConversion(
      previous.orderId === o.orderId &&
        currencyUnits(previous.total, 10) === total &&
        currencyUnits(previous.filled, 10) <= filled &&
        Date.parse(previous.observedAt) <= Date.parse(o.observedAt),
      match,
    );
  switch (o.status) {
    case 'Cancelled':
    case 'Canceled':
      requireConversion(filled < total, match);
      return 'CANCELLED';
    case 'Expired':
      requireConversion(filled < total, match);
      return 'EXPIRED';
    case 'Rejected':
      requireConversion(filled === 0n, match);
      return 'REJECTED';
    case 'Filled':
      requireConversion(filled === total && left === 0n, match);
      return 'FILLED';
    default:
      requireConversion(left > 0n && left + filled === total, match);
      if (o.status === 'PendingCancel') return 'CANCEL_PENDING';
      requireConversion(
        ['Submitted', 'PreSubmitted', 'PendingSubmit', 'PartiallyFilled'].includes(o.status) &&
          (o.status !== 'PartiallyFilled' || filled > 0n),
        match,
      );
      return filled > 0n ? 'PARTIAL' : 'WORKING';
  }
}
