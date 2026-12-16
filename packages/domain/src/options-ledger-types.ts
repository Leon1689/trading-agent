import type { LedgerCorrectionAudit } from './ledger-correction-types.ts';
import type { LedgerOpeningCoverage } from './ledger-opening-coverage.ts';
export interface LedgerDeliverySource {
  kind: 'HUMAN_RECONCILED';
  accountId: string;
  eventId: string;
  sourceRef: string;
}
/** Historical personal USD ledger, not broker tax lots or executable positions. */
export interface LedgerPosition {
  symbol: string;
  shares: number;
  nominalCostCents: number;
  openingNetCents: number;
  openingCoverage?: LedgerOpeningCoverage;
  asOf: string;
  note: string;
}
export interface LedgerAssignment {
  deliveryEvidence?: LedgerDeliverySource;
  date: string;
  shares: number;
  multiplier: number;
  strikeCents: number;
  stockFeesCents: number;
  removedCostCents: number;
  lossTransferredCents: number;
  beforeShares: number;
  beforeNominalCents: number;
  afterShares: number;
  afterNominalCents: number;
}
export interface LedgerOptionOpenEvidence {
  source: LedgerDeliverySource;
  asOf: string;
  contracts: number;
  grossCents: number;
  feesCents: number;
  contractRef: string;
  relatedTradeId: string | null;
}
export interface LedgerOptionCloseEvidence {
  source: LedgerDeliverySource;
  sourceTradeId: string;
  asOf: string;
  contracts: number;
  openingGrossCents: number;
  openingFeesCents: number;
  buybackCents: number;
  closingFeesCents: number;
}
export interface LedgerTrade {
  id: string;
  symbol: string;
  strategy: 'CSP' | 'CC';
  status: 'open' | 'closed' | 'expired' | 'assigned';
  contracts: number;
  grossCents: number;
  buybackCents: number;
  feesCents: number;
  date: string;
  note: string;
  assignment?: LedgerAssignment;
  closeEvidence?: LedgerOptionCloseEvidence;
  openEvidence?: LedgerOptionOpenEvidence;
}
export type LedgerDraft = {
  action: 'savePosition' | 'saveTrade' | 'assign';
  data: Record<string, unknown>;
};
export interface LedgerProposal {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  command: LedgerDraft;
  date: string;
  baseRevision: number;
}
export interface LongOptionReceipt {
  symbol: string;
  source: LedgerDeliverySource;
  asOf: string;
  side: 'BUY_OPEN' | 'SELL_CLOSE' | 'EXPIRE';
  contractRef: string;
  contracts: number;
  grossCents: number;
  feesCents: number;
}
export interface LedgerState {
  longOptionEvents?: LongOptionReceipt[];
  version: 2;
  revision: number;
  positions: Record<string, LedgerPosition>;
  trades: LedgerTrade[];
  proposals: LedgerProposal[];
}
export interface LedgerHistory {
  revision: number;
  date: string;
  action: string;
}
export interface LedgerEvent {
  schemaVersion: 1;
  eventId: string;
  sourceId: string;
  revision: number;
  createdAt: string;
  type: 'ledger.proposal.created' | 'ledger.proposal.confirmed' | 'ledger.state.changed';
  entityId: string;
  origin?: {
    correlation: { traceId?: string; taskId?: string };
    request?: { traceId: string; taskId: string };
    accounts: Array<{
      accountId: string;
      environment: 'UNKNOWN' | 'SYNTHETIC' | 'LOCAL_SIM' | 'PAPER' | 'LIVE';
      evidence: 'REQUEST_ONLY' | 'SNAPSHOT_METADATA';
    }>;
    accountScope: 'SESSION_SELECTION' | 'NONE';
  };
  payload: {
    action: string;
    revision: number;
    beforeHash: string;
    afterHash: string;
    requiresRefresh: true;
    correction?: LedgerCorrectionAudit;
    correctionReversal?: {
      symbol: string;
      reversedEventId: string;
      reason: string;
      sourceRef: string;
      previewDigest: string;
    };
    longOption?: {
      symbol: string;
      source: LedgerDeliverySource;
      side: LongOptionReceipt['side'];
      previewDigest: string;
      netOptionCashCents: number;
    };
    optionOpen?: {
      symbol: string;
      tradeId: string;
      source: LedgerDeliverySource;
      relatedTradeId: string | null;
      previewDigest: string;
      netOptionCashCents: number;
    };
    optionClose?: {
      symbol: string;
      tradeId: string;
      closedTradeId: string;
      source: LedgerDeliverySource;
      previewDigest: string;
      netOptionCashCents: number;
    };
    delivery?: {
      symbol: string;
      tradeId: string;
      source: LedgerDeliverySource;
      previewDigest: string;
      netStockCashCents: number;
    };
  };
}
export interface LedgerRepository {
  read(): LedgerState;
  history(): LedgerHistory[];
  actionsAfter(revision: number): string[];
  previous(revision: number): LedgerState | null;
  stateAfter(revision: number): LedgerState | null;
  eventSource(): { sourceId: string; startsAfterRevision: number };
  readEvents(options: { after: number; limit: number }): LedgerEvent[];
  transaction<T>(run: () => T): T;
  commit(
    state: LedgerState,
    before: string,
    after: string,
    action: string,
    event: LedgerEvent,
  ): void;
  close(): void;
}
export interface LedgerDependencies {
  repository: LedgerRepository;
  id(): string;
  now(): string;
  hash(text: string): string;
}
