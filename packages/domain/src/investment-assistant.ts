import type { ResearchComparison } from './research.ts';

export interface PlanFields {
  name?: string;
  objective?: string;
  note?: string;
  riskTolerance?: 'CONSERVATIVE' | 'MODERATE' | 'AGGRESSIVE';
  horizonMonths?: number;
  budget?: number;
  maxPositionWeight?: number;
  weights?: Record<string, number>;
  excludedSymbols?: string[];
}
export interface InvestmentContext {
  traceId?: string;
  taskId?: string;
  actor: string;
  allowedScopes?: readonly string[];
  signal?: AbortSignal;
  chatId?: string;
  sourceMessage?: string;
}
export interface PlanInput {
  id?: string;
  revision?: number;
  fields: PlanFields;
  clear?: Array<keyof PlanFields>;
  sourceText?: string;
}
export interface PlanBody {
  fields: PlanFields;
  missing: string[];
  questions: Array<{ field: string; question: string }>;
  violations: string[];
  status: 'NEEDS_INPUT' | 'READY' | 'ACCEPTED';
  currency: 'USD';
  type: 'RESEARCH_ONLY';
  requiredScopes: string[];
  createdBy: string;
  chatId: string | null;
  sourceMessage: string | null;
  allocationAuthority: 'PROPOSED_UNTIL_HUMAN_ACCEPTANCE' | 'HUMAN_ACCEPTED_RESEARCH_PLAN';
  orderSubmitted: false;
  [metadata: string]: unknown;
}
export interface PlanRecord extends PlanBody {
  id: string;
  revision: number;
}
export interface HoldingsSnapshot {
  id: string;
  immutable: boolean;
  accountId?: string;
  source?: string;
  asOf?: string | null;
  receivedAt?: string;
  mode?: string;
  missing?: string[];
  data: {
    accountId?: string;
    positions: Array<{
      instrumentId?: string | null;
      symbol?: string | null;
      currency?: string | null;
      assetClass?: string | null;
      quantity?: unknown;
      marketValue?: unknown;
      brokerCostBasis?: unknown;
      costBasisUnit?: unknown;
    }>;
    cash: Array<{ currency?: string | null; cash?: unknown }>;
    coverage?: { positionsComplete?: boolean };
  };
}
export interface HoldingPosition {
  instrumentId?: string | null;
  symbol?: string | null;
  currency: string;
  assetClass?: string | null;
  quantity: number | null;
  marketValue: number | null;
  brokerCostBasis?: unknown;
  costBasisUnit?: unknown;
  portfolioGreeks: null;
}
interface CurrencyBucket {
  currency: string;
  reportedCash: number;
  netPositionValue: number;
  grossPositionValue: number;
  positions: HoldingPosition[];
  missingCash: boolean;
  missingPositionValue: boolean;
}
export interface HoldingsAnalysis {
  snapshotId: string;
  accountId?: string;
  source?: string;
  asOf?: string | null;
  receivedAt?: string;
  mode?: string;
  currencies: Array<
    Omit<CurrencyBucket, 'reportedCash' | 'positions'> & {
      reportedCash: number | null;
      netAssetValue: number | null;
      positions: Array<HoldingPosition & { grossWeight: number | null }>;
    }
  >;
  positions: HoldingPosition[];
  researchSymbols: string[];
  missing: string[];
  positionsComplete: boolean;
  valuationComplete: boolean;
  complete: false;
  atomic: false;
  strategyLedgerUpdated: false;
}
export interface MarketRows {
  data: Record<string, unknown>[];
  missing?: string[];
  [metadata: string]: unknown;
}
export interface PredictionRow extends Record<string, unknown> {
  outcomes?: Array<{ price?: unknown }>;
  volume24h?: unknown;
  priceChange24h?: unknown;
}
export interface PredictionRows extends Omit<MarketRows, 'data'> {
  data: PredictionRow[];
  missing?: string[];
}
export type InvestmentErrorFactory = (code: string, message: string, status?: number) => Error;
export interface InvestmentPorts {
  plans: {
    require(id: string): PlanRecord;
    list(input: { limit?: number; offset?: number }): PlanRecord[];
    save(id: string, value: PlanBody, revision: number): PlanRecord;
  };
  portfolios: {
    create(value: {
      name: string;
      weights: Record<string, number>;
      note: string;
      type: 'RESEARCH_ONLY';
      requiredScopes: string[];
      investmentPlanId: string;
      investmentPlanRevision: number;
    }): { id: string };
  };
  snapshots: { require(id: string): HoldingsSnapshot };
  researchBrief(
    input: { symbols: string[] },
    signal?: AbortSignal,
    correlation?: Pick<InvestmentContext, 'traceId' | 'taskId'>,
  ): Promise<ResearchComparison>;
  marketScreen(
    input: { category: string; limit: number },
    signal?: AbortSignal,
  ): Promise<MarketRows>;
  predictionMarkets(
    input: { platform: string; limit: number },
    signal?: AbortSignal,
  ): Promise<PredictionRows>;
  transaction<T>(work: () => T): T;
  now(): number;
  newId(): string;
  fail: InvestmentErrorFactory;
}
const questions = {
  name: '这个投资计划叫什么？',
  objective: '希望实现什么投资目标？',
  riskTolerance: '可接受的风险是保守、中等还是进取？',
  horizonMonths: '计划持有多少个月？',
  budget: '计划使用多少美元预算？',
  maxPositionWeight: '单一标的权重上限是多少（0到1）？',
  weights: '准备配置哪些标的及权重？',
} as const;
const privateScopes = [
  'portfolio',
  'broker',
  'ledger',
  'trade',
  'files',
  'localRead',
  'localWrite',
  'shell',
  'resources',
];
export function investmentAllowed(
  row: { requiredScopes?: readonly string[] },
  context: InvestmentContext,
): boolean {
  return (
    context.actor !== 'model' ||
    (row.requiredScopes ?? ['portfolio']).every((scope) => context.allowedScopes?.includes(scope))
  );
}
export function derivePlan(
  input: PlanInput,
  prior: PlanRecord | null,
  context: InvestmentContext,
  fail: InvestmentErrorFactory,
): PlanBody {
  const fields = { ...prior?.fields, ...input.fields };
  for (const key of input.clear ?? []) delete fields[key];
  if (fields.weights) {
    const values = Object.values(fields.weights);
    if (
      values.length < 1 ||
      values.length > 30 ||
      Math.abs(values.reduce((sum, value) => sum + value, 0) - 1) > 1e-9
    ) {
      throw fail('INVALID_PLAN', '研究组合权重须为正，合计为1。');
    }
  }
  const missing = (Object.keys(questions) as Array<keyof typeof questions>).filter(
    (key) => fields[key] === undefined,
  );
  const violations: string[] = [];
  for (const [symbol, weight] of Object.entries(fields.weights ?? {})) {
    if (fields.excludedSymbols?.includes(symbol)) violations.push(`${symbol}:EXCLUDED`);
    if (fields.maxPositionWeight !== undefined && weight > fields.maxPositionWeight + 1e-9)
      violations.push(`${symbol}:WEIGHT_LIMIT`);
  }
  return {
    fields,
    missing,
    questions: missing.map((field) => ({ field, question: questions[field] })),
    violations,
    status: missing.length || violations.length ? 'NEEDS_INPUT' : 'READY',
    currency: 'USD',
    type: 'RESEARCH_ONLY',
    requiredScopes: [
      ...new Set([
        'portfolio',
        ...(prior?.requiredScopes ?? []),
        ...(context.actor === 'model'
          ? (context.allowedScopes?.filter((scope) => privateScopes.includes(scope)) ?? [])
          : []),
      ]),
    ],
    createdBy: prior?.createdBy ?? context.actor,
    chatId: prior?.chatId ?? context.chatId ?? null,
    sourceMessage: context.sourceMessage ?? input.sourceText ?? prior?.sourceMessage ?? null,
    allocationAuthority: 'PROPOSED_UNTIL_HUMAN_ACCEPTANCE',
    orderSubmitted: false,
  };
}
export function knownNumber(value: unknown): number | null {
  return (typeof value === 'number' || typeof value === 'string') &&
    String(value).trim() !== '' &&
    Number.isFinite(Number(value))
    ? Number(value)
    : null;
}
export function analyzeHoldings(
  snapshot: HoldingsSnapshot,
  fail: InvestmentErrorFactory,
): HoldingsAnalysis {
  if (!snapshot.immutable) throw fail('INVALID_SNAPSHOT', '须使用已保存的券商快照。');
  const buckets = new Map<string, CurrencyBucket>();
  const missing = [...(snapshot.missing ?? [])];
  const bucket = (currency: string): CurrencyBucket => {
    const existing = buckets.get(currency);
    if (existing) return existing;
    const created: CurrencyBucket = {
      currency,
      reportedCash: 0,
      netPositionValue: 0,
      grossPositionValue: 0,
      positions: [],
      missingCash: true,
      missingPositionValue: false,
    };
    buckets.set(currency, created);
    return created;
  };
  const seen = new Set<string>();
  const positions: HoldingPosition[] = snapshot.data.positions.map((position, index) => {
    const identity = position.instrumentId ?? `unknown-${index}`;
    if (seen.has(identity)) throw fail('INVALID_SNAPSHOT', '快照含重复合约，无法安全统计。');
    seen.add(identity);
    const currency =
      typeof position.currency === 'string' && /^[A-Z]{3}$/.test(position.currency)
        ? position.currency
        : 'UNKNOWN';
    const value = knownNumber(position.marketValue);
    const quantity = knownNumber(position.quantity);
    const target = bucket(currency);
    if (value === null) {
      target.missingPositionValue = true;
      missing.push(`position_${identity}_marketValue`);
    } else {
      target.netPositionValue += value;
      target.grossPositionValue += Math.abs(value);
      if (
        !Number.isFinite(target.netPositionValue) ||
        !Number.isFinite(target.grossPositionValue)
      ) {
        throw fail('INVALID_SNAPSHOT', '持仓估值超出可表示范围；本次不生成组合权重。');
      }
    }
    if (quantity === null) missing.push(`position_${identity}_quantity`);
    const row: HoldingPosition = {
      instrumentId: position.instrumentId,
      symbol: position.symbol,
      currency,
      assetClass: position.assetClass,
      quantity,
      marketValue: value,
      brokerCostBasis: position.brokerCostBasis,
      costBasisUnit: position.costBasisUnit,
      portfolioGreeks: null,
    };
    target.positions.push(row);
    return row;
  });
  const cashCurrencies = new Set<string>();
  for (const cash of snapshot.data.cash) {
    const currency =
      typeof cash.currency === 'string' && /^[A-Z]{3}$/.test(cash.currency)
        ? cash.currency
        : 'UNKNOWN';
    if (cashCurrencies.has(currency))
      throw fail('INVALID_SNAPSHOT', '快照含重复币种现金，无法安全统计。');
    cashCurrencies.add(currency);
    const target = bucket(currency);
    const value = knownNumber(cash.cash);
    target.missingCash = value === null;
    if (value !== null) target.reportedCash = value;
  }
  for (const value of buckets.values()) {
    if (
      !value.missingCash &&
      !value.missingPositionValue &&
      !Number.isFinite(value.reportedCash + value.netPositionValue)
    ) {
      throw fail('INVALID_SNAPSHOT', '账户估值超出可表示范围；本次不生成净资产值。');
    }
  }
  const currencies = [...buckets.values()].map((value) => ({
    ...value,
    reportedCash: value.missingCash ? null : value.reportedCash,
    netAssetValue:
      value.missingCash || value.missingPositionValue || value.currency === 'UNKNOWN'
        ? null
        : value.reportedCash + value.netPositionValue,
    positions: value.positions
      .map((position) => ({
        ...position,
        grossWeight:
          position.marketValue === null ||
          value.missingPositionValue ||
          value.grossPositionValue === 0 ||
          snapshot.data.coverage?.positionsComplete !== true
            ? null
            : Math.abs(position.marketValue) / value.grossPositionValue,
      }))
      .sort((left, right) => (right.grossWeight ?? -1) - (left.grossWeight ?? -1)),
  }));
  const researchSymbols = [
    ...new Set(
      positions.flatMap((position) =>
        ['STK', 'STOCK', 'ETF'].includes(position.assetClass ?? '') &&
        position.quantity !== null &&
        position.quantity !== 0 &&
        typeof position.symbol === 'string' &&
        /^[A-Z0-9.-]{1,24}$/.test(position.symbol)
          ? [position.symbol]
          : [],
      ),
    ),
  ];
  return {
    snapshotId: snapshot.id,
    accountId: snapshot.data.accountId ?? snapshot.accountId,
    source: snapshot.source,
    asOf: snapshot.asOf,
    receivedAt: snapshot.receivedAt,
    mode: snapshot.mode,
    currencies,
    positions,
    researchSymbols,
    missing: [
      ...new Set([
        ...missing,
        'no_cross_currency_total_without_fx',
        'options_greeks_require_contract_valuation_inputs',
        'broker_cost_is_not_Wheel_cost',
        ...(snapshot.asOf ? [] : ['snapshot_source_time_unknown']),
      ]),
    ],
    positionsComplete: snapshot.data.coverage?.positionsComplete === true,
    valuationComplete:
      snapshot.data.coverage?.positionsComplete === true &&
      !currencies.some(
        (currency) =>
          currency.missingPositionValue || currency.missingCash || currency.currency === 'UNKNOWN',
      ),
    complete: false,
    atomic: false,
    strategyLedgerUpdated: false,
  };
}
