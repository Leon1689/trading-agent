import type { LedgerOpeningCoverage, OpeningCoverageStatus } from './ledger-opening-coverage.ts';
export interface LedgerBindingContext {
  allowedScopes: readonly string[];
  authority?: 'HUMAN_UI';
  signal?: AbortSignal;
  assertCurrent?(): void;
}
export interface LegacyLedgerBindingRow {
  symbol: string;
  shares: string | null;
  nominalCost: string | null;
  netPremium: string;
  positionKnown: boolean;
  openingCoverage?: LedgerOpeningCoverage | null;
  openingCoverageAudit?: { status: OpeningCoverageStatus; overlappingTradeIds: string[] };
}
export interface LedgerBindingSnapshot {
  revision: number;
  rows: LegacyLedgerBindingRow[];
}
export interface LedgerAccountBinding {
  symbol: string;
  revision: number;
  authority: 'HUMAN_UI';
  status: 'BOUND' | 'UNBOUND';
  ledgerRevision: number;
  accountId: string | null;
  currency: string | null;
  updatedAt?: string;
}
export interface LedgerBindingRepository {
  get(symbol: string): LedgerAccountBinding | null;
  save(
    record: Omit<LedgerAccountBinding, 'revision'>,
    expectedRevision: number,
  ): LedgerAccountBinding;
  transaction<T>(work: () => T): T;
  audit(event: {
    operation: 'ledger.binding' | 'ledger.unbind';
    actor: 'human';
    symbol: string;
    accountId: string | null;
    currency: string | null;
    ledgerRevision: number;
    bindingRevision: number;
  }): void;
}
export interface LedgerBindingDependencies {
  ledger: { read(): LedgerBindingSnapshot };
  bindings: LedgerBindingRepository;
  receiptOwnerMatches?(symbol: string, accountId: string, currency: string): boolean;
  allowedAccountIds(): readonly string[];
  createError(code: string, message: string, status: number): Error;
}
