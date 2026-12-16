import type { LedgerState, LedgerDeliverySource } from './options-ledger-types.ts';
export function ledgerTradeSources(row: LedgerState['trades'][number]): LedgerDeliverySource[] {
  return [
    row.openEvidence?.source,
    row.closeEvidence?.source,
    row.assignment?.deliveryEvidence,
  ].filter((source): source is LedgerDeliverySource => source !== undefined);
}
/** A source event identifies one account fact, across all actual ledger receipt kinds. */
export function ledgerSourceAlreadyRecorded(
  state: LedgerState,
  source: LedgerDeliverySource,
): boolean {
  return (
    !!state.longOptionEvents?.some(
      (row) => ledgerSourceKey(row.source) === ledgerSourceKey(source),
    ) ||
    state.trades.some((row) =>
      ledgerTradeSources(row).some(
        (previous) =>
          previous?.accountId === source.accountId && previous.eventId === source.eventId,
      ),
    )
  );
}
export function ledgerSourceAccountMismatch(
  state: LedgerState,
  symbol: string,
  accountId: string,
): boolean {
  return (
    !!state.longOptionEvents?.some(
      (row) => row.symbol === symbol && row.source.accountId !== accountId,
    ) ||
    state.trades.some(
      (row) =>
        row.symbol === symbol &&
        ledgerTradeSources(row).some((source) => source && source.accountId !== accountId),
    )
  );
}

export function ledgerSourceKey(source: LedgerDeliverySource): string {
  return JSON.stringify([source.accountId, source.eventId]);
}
