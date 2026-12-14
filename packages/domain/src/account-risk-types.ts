export type RiskIssue =
  | 'INCOMPLETE_SNAPSHOT'
  | 'MISSING_IDENTITY'
  | 'MISSING_FUND'
  | 'FUND_COVERAGE'
  | 'FUND_TIME'
  | 'UNSUPPORTED_COMPONENT'
  | 'OPTION_INPUT'
  | 'OPTION_TIME'
  | 'OPTION_CONTRACT'
  | 'OPTION_DELTA'
  | 'INCONSISTENT_RISK'
  | 'VALUE_DIRECTION'
  | 'EXTRA_EVIDENCE'
  | 'ZERO_EXPOSURE'
  | 'TARGET_UNIVERSE'
  | 'CAPACITY';
export type RiskInput = {
  maxGrossWeight: string;
  shockFraction: string;
  funds: {
    assetId: string;
    basis: 'LONG_ONLY_EQUITY_NAV_WEIGHTS';
    source: string;
    asOf: string;
    components: { underlyingId: string; label: string; weight: string }[];
  }[];
  options: {
    assetId: string;
    underlyingId: string;
    underlyingSymbol: string;
    currency: string;
    price: string;
    unit: 'PER_UNDERLYING_UNIT';
    source: string;
    asOf: string;
    unitDelta?: string | undefined;
  }[];
  targets?: { underlyingId: string; weight: string }[] | undefined;
};
export type RiskOptionEvidence = {
  basis: 'SNAPSHOT' | 'SCENARIO';
  right: 'CALL' | 'PUT';
  contracts: string;
  multiplier: string;
  unitDelta: string;
  deltaSource: string;
  deltaAsOf: string;
  price: string;
  currency: string;
  fxRate: string;
};
export type RiskContribution = {
  accountId: string;
  snapshotId: string;
  instrumentId: string;
  assetId: string;
  underlyingId: string;
  label: string;
  kind: 'STOCK' | 'ETF' | 'OPTION';
  signed: string;
  weight: string;
  source: string;
  asOf: string;
  option: RiskOptionEvidence | null;
};
export type RiskAdjustment = {
  targetWeight: string;
  targetGross: string;
  difference: string;
  action: 'REDUCE' | 'REVIEW_INCREASE' | 'KEEP';
};
export type RiskGroup = {
  underlyingId: string;
  labels: string[];
  gross: string;
  net: string;
  duplicate: boolean;
  offsetting: boolean;
  grossWeight: string | null;
  aboveLimit: boolean | null;
  shockChange: string | null;
  adjustment: RiskAdjustment | null;
  contributions: RiskContribution[];
};
export type RiskReport = {
  basis: 'GROSS_UNDERLYING_DELTA_EQUIVALENT';
  baseCurrency: string;
  asOf: string | null;
  assumptions: RiskInput;
  complete: boolean;
  issues: { code: RiskIssue; accountId: string | null; assetId: string | null }[];
  totals: { gross: string; net: string; shockChange: string } | null;
  groups: RiskGroup[];
  proposal: 'NOT_REQUESTED' | 'WITHHELD' | 'RESEARCH_ONLY';
  tradingAuthority: false;
};
