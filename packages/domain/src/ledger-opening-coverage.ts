/** User-recorded inclusive calendar cutoff, scoped to one symbol in the personal USD ledger. */
export interface LedgerOpeningCoverage {
  throughDate: string;
  scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE';
  sourceRef: string;
}
export type OpeningCoverageStatus =
  'LEGACY_UNSPECIFIED' | 'DECLARED_NO_RECORDED_OVERLAP' | 'RECORDED_OVERLAP';
interface RecordedCashFlow {
  id: string;
  symbol: string;
  date: string;
  grossCents: number;
  buybackCents: number;
  feesCents: number;
}

/** Dates are recorded calendar dates, not inferred UTC instants or the holding's asOf date. */
export function validLedgerDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function validOpeningCoverage(value: unknown, asOf: string): value is LedgerOpeningCoverage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    Object.keys(record).every((key) => ['throughDate', 'scope', 'sourceRef'].includes(key)) &&
    validLedgerDate(record.throughDate) &&
    record.throughDate <= asOf &&
    record.scope === 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE' &&
    typeof record.sourceRef === 'string' &&
    record.sourceRef.trim().length > 0 &&
    record.sourceRef.length <= 300
  );
}

/** Only compares recorded trade dates. It does not establish complete broker cash-flow history. */
export function inspectOpeningCoverage(
  symbol: string,
  coverage: LedgerOpeningCoverage | undefined,
  trades: readonly RecordedCashFlow[],
): { status: OpeningCoverageStatus; overlappingTradeIds: string[] } {
  if (!coverage) return { status: 'LEGACY_UNSPECIFIED', overlappingTradeIds: [] };
  const overlappingTradeIds = trades
    .filter(
      (trade) =>
        trade.symbol === symbol &&
        trade.date <= coverage.throughDate &&
        (trade.grossCents !== 0 || trade.buybackCents !== 0 || trade.feesCents !== 0),
    )
    .map((trade) => trade.id);
  return {
    status: overlappingTradeIds.length ? 'RECORDED_OVERLAP' : 'DECLARED_NO_RECORDED_OVERLAP',
    overlappingTradeIds,
  };
}
