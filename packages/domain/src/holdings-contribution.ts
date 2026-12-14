export interface ContributionEvidence {
  rows: readonly { instrumentId: string; currency: string; netPnlCents: string | null }[];
  totals: readonly { currency: string; totalNetPnlCents: string | null }[];
}
export interface ContributionCurrency {
  currency: string;
  knownPositionPnlCents: string;
  reportedTotalPnlCents: string | null;
  unallocatedPnlCents: string | null;
  unknownRows: number;
  missingPositionIds: string[];
  arithmeticMatched: boolean;
}
/** Source-reported net PnL only; never infer returns from balances, cost or price changes. */
export function summarizeHoldingsContribution(
  evidence: ContributionEvidence,
  heldPositions: readonly { instrumentId: string; currency: string }[],
): ContributionCurrency[] {
  return evidence.totals.map((total) => {
    const rows = evidence.rows.filter((row) => row.currency === total.currency);
    const known = rows.reduce((sum, row) => sum + BigInt(row.netPnlCents ?? '0'), 0n);
    const unknownRows = rows.filter((row) => row.netPnlCents === null).length;
    const identities = new Set(rows.map((row) => row.instrumentId));
    const missingPositionIds = heldPositions
      .filter((row) => row.currency === total.currency && !identities.has(row.instrumentId))
      .map((row) => row.instrumentId);
    const residual =
      total.totalNetPnlCents === null ? null : BigInt(total.totalNetPnlCents) - known;
    return {
      currency: total.currency,
      knownPositionPnlCents: known.toString(),
      reportedTotalPnlCents: total.totalNetPnlCents,
      unallocatedPnlCents: residual?.toString() ?? null,
      unknownRows,
      missingPositionIds,
      arithmeticMatched: residual === 0n && unknownRows === 0 && missingPositionIds.length === 0,
    };
  });
}
