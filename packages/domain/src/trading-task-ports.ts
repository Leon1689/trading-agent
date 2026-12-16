import type { ParameterOrigin } from './strategy-clarification.ts';
import type { OptionContractCandidates, OptionContractQuery } from './option-contracts.ts';
/** Narrow business capabilities. No general dispatch, SQL, approval or broker submission port. */
export type TaskJson = string | number | boolean | null | TaskJson[] | { [key: string]: TaskJson };
export type TaskDocument = { [key: string]: TaskJson };

export interface TaskContext {
  readonly fromModel?: boolean;
  readonly reviewSession?: string;
  readonly reviewSelectionRevision?: number;
  selectedAccountId?: string;
  /** Assigned by trusted HTTP/host orchestration, never model arguments. */
  traceId?: string;
  taskId?: string;
  allowedScopes: readonly string[];
  signal?: AbortSignal;
  chatId?: string;
  sourceMessage?: string;
  previousStrategyQuestion?: string;
  /** Trusted runtime turn/lease guard. Never accepted from model input. */
  assertCurrent?(): void;
}

export interface TaskProviderResult {
  source: string | null;
  asOf: string | null;
  receivedAt?: string | null;
  data: TaskJson;
  missing?: string[];
  mode?: string;
  complete?: boolean;
  priceBasis?: string | null;
  nextCursor?: string | null;
}

export interface TaskAccountSnapshot {
  id: string;
  accountId: string;
  immutable: boolean;
  source: string | null;
  asOf: string | null;
  receivedAt: string | null;
  data: TaskDocument;
  missing?: string[];
  mode?: string;
  environment?: string;
}

export interface TaskLedgerPosition {
  symbol: string;
  shares: string;
  nominalCost: string;
  netPremium: string;
  currency: string;
  /** Only an existing human-owned mapping may establish account ownership. */
  accountId: string | null;
  accountScopeConfirmed: boolean;
}

export interface TaskLedgerSnapshot {
  revision: number;
  positions: TaskLedgerPosition[];
}

export interface TaskStrategyVersion {
  originChatId?: string;
  id: string;
  strategyId: string;
  version: number;
  fields: TaskDocument;
  parameterSources: Record<string, 'USER' | 'PROPOSED'>;
  parameterOrigins?: Record<string, ParameterOrigin>;
  requiredScopes: string[];
  status: 'NEEDS_INPUT' | 'READY';
  running: false;
}

export interface BacktestArchiveInput {
  strategyVersionId: string | null;
  input: TaskDocument;
  output: TaskDocument;
  sources: { label: string; source: string | null; asOf: string | null }[];
  dataAuthority: string;
  requiredScopes: string[];
}
export interface BacktestArchiveRecord extends BacktestArchiveInput {
  id: string;
  createdAt: string;
  immutable: true;
  manifest: {
    algorithm: 'sha256';
    inputHash: string;
    outputHash: string;
    series: { symbol: string; observations: number; from: string; to: string; hash: string }[];
  };
}

export interface TradingTaskDependencies {
  now(): number;
  createId(): string;
  market?: {
    secIssuer?(symbol: string, context: TaskContext): Promise<unknown>;
    ibkrOptions?(accountId: string, input: unknown, context: TaskContext): Promise<unknown>;
    overview?(
      input: {
        exchange: 'NASDAQ' | 'NYSE';
        indices: ('^GSPC' | '^DJI' | '^IXIC' | '^VIX')[];
        treasury?: { from: string; to: string };
      },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    quote(input: { symbol: string }, context: TaskContext): Promise<TaskProviderResult>;
    profile(input: { symbol: string }, context: TaskContext): Promise<TaskProviderResult>;
    alphaOptions?(
      input: Record<string, unknown>,
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    taifexOptions?(
      input: Record<string, unknown>,
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    twseStocks?(input: { snapshot?: string }, context: TaskContext): Promise<TaskProviderResult>;
    twseIndex?(input: Record<string, never>, context: TaskContext): Promise<TaskProviderResult>;
    parCurve?(input: { year: number }, context: TaskContext): Promise<TaskProviderResult>;
    policy?(
      input: { category: 'MACRO' | 'INDUSTRY' },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    disclosures?(
      input: { symbol: string; cik: string },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    companyBrief?(
      input: { symbol: string; cik: string; view: 'LATEST' | 'ANNUAL' | 'QUARTERLY' },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    filings?(
      input: {
        symbol: string;
        cik: string;
        from: string;
        to: string;
        period: 'FY' | 'Q1' | 'Q2' | 'Q3';
        currency: string;
        accession?: string;
      },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    financials(
      input: {
        symbol: string;
        period?: 'annual' | 'quarter';
        statement?: 'income' | 'balance' | 'cashflow' | 'ratios';
        limit?: number;
      },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    analysts?(
      input: {
        symbol: string;
        kind: 'ratings' | 'targets' | 'estimates';
        period?: 'annual' | 'quarter';
      },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    news(
      input: { symbol?: string; from?: string; to?: string; limit: number },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    options(
      input: { symbol: string; right?: 'CALL' | 'PUT'; from?: string; to?: string; limit: number },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    history(
      // The reader enforces its deployment cap when the caller does not request a smaller one.
      input: { symbol: string; from: string; to: string; limit?: number },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    screen?(
      input: { category: 'active' | 'gainers' | 'losers'; limit: number },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    earnings?(
      input: { from: string; to: string; limit: number; page?: number; after?: string },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
  };
  accounts?: {
    snapshot(
      accountId: string,
      snapshotId: string | undefined,
      context: TaskContext,
    ): Promise<TaskAccountSnapshot>;
  };
  ledger?: {
    read(context: TaskContext): Promise<TaskLedgerSnapshot> | TaskLedgerSnapshot;
  };
  calculations?: {
    price(input: TaskDocument): TaskDocument;
    iv(input: TaskDocument): TaskDocument;
    scenario(input: TaskDocument): TaskDocument;
    wheel(input: TaskDocument): TaskDocument;
    portfolioRisk(input: TaskDocument): TaskDocument;
    backtest(input: TaskDocument): TaskDocument;
    optionStrategy?(input: TaskDocument): TaskDocument;
    rankOptions?(input: TaskDocument): TaskDocument;
    technicals?(input: TaskDocument): TaskDocument;
    events?(input: TaskDocument): TaskDocument;
    rebalance?(input: TaskDocument): TaskDocument;
    predictionComparison?(input: TaskDocument): TaskDocument;
  };
  strategies?: {
    getVersion(
      id: string,
      context: TaskContext,
    ): Promise<TaskStrategyVersion | null> | TaskStrategyVersion | null;
    saveVersion(
      input: {
        strategyId?: string;
        expectedVersion?: number;
        fields: TaskDocument;
        parameterSources: Record<string, 'USER' | 'PROPOSED'>;
        parameterOrigins?: Record<string, ParameterOrigin>;
        requiredScopes: string[];
        status: 'NEEDS_INPUT' | 'READY';
        running: false;
      },
      context: TaskContext,
    ): Promise<TaskStrategyVersion> | TaskStrategyVersion;
  };
  backtests?: {
    saveRun(
      input: BacktestArchiveInput,
      context: TaskContext,
    ): Promise<BacktestArchiveRecord> | BacktestArchiveRecord;
  };
  orders?: {
    getIntent(id: string, context: TaskContext): Promise<TaskDocument> | TaskDocument;
    upsertIntent(
      input: { id?: string; revision?: number; fields: TaskDocument },
      context: TaskContext,
    ): Promise<TaskDocument> | TaskDocument;
    searchContracts(symbol: string, context: TaskContext): Promise<TaskJson>;
    optionContracts?(
      input: OptionContractQuery,
      context: TaskContext,
    ): Promise<OptionContractCandidates>;
    prepareIntent(
      input: { id: string; revision: number },
      context: TaskContext,
    ): Promise<TaskDocument>;
    refreshIntent?(id: string, context: TaskContext): Promise<TaskDocument>;
  };
  prediction?: {
    markets(
      input: { platform: 'kalshi' | 'polymarket'; limit: number },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    detail(
      input: { platform: 'kalshi' | 'polymarket'; id: string; includeSettlement?: boolean },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
    orderbook(
      input: { platform: 'kalshi' | 'polymarket'; id: string; outcomeIndex: number },
      context: TaskContext,
    ): Promise<TaskProviderResult>;
  };
  documents?: {
    read(
      id: string,
      context: TaskContext,
    ): Promise<{ id: string; name: string; content: string; mimeType: string }>;
    inspectEvents?(id: string, context: TaskContext): Promise<TaskDocument> | TaskDocument;
    saveReport?(
      input: { name: string; content: string },
      context: TaskContext,
    ): Promise<{ id: string; name: string }> | { id: string; name: string };
  };
}
