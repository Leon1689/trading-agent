export interface LedgerCorrectionRequest {
  revision: number;
  symbol: string;
  reason: string;
  sourceRef: string;
  correction:
    | {
        kind: 'POSITION';
        shares: number;
        nominalCostCents: number;
        openingNetCents: number;
        asOf: string;
        note: string;
      }
    | {
        kind: 'OPTION_CASH_FLOW';
        tradeId: string;
        grossCents: number;
        buybackCents: number;
        feesCents: number;
        date: string;
        note: string;
      };
}
export interface LedgerCorrectionField {
  field:
    | 'shares'
    | 'nominalCostCents'
    | 'openingNetCents'
    | 'asOf'
    | 'note'
    | 'grossCents'
    | 'buybackCents'
    | 'feesCents'
    | 'date';
  before: string | number;
  after: string | number;
}
export interface LedgerCorrectionTotals {
  shares: number | null;
  nominalCostCents: number | null;
  netOptionCashCents: number;
}
export interface LedgerCorrectionAudit {
  kind: LedgerCorrectionRequest['correction']['kind'];
  symbol: string;
  tradeId: string | null;
  reason: string;
  sourceRef: string;
  previewDigest: string;
}
