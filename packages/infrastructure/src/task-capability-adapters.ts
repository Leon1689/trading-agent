import { z } from 'zod';
import { TaskDocumentSchema } from '../../contracts/src/trading-tasks.ts';
import {
  TaskProviderEnvelopeSchema,
  TaskSnapshotSchema,
} from '../../contracts/src/task-runtime.ts';
import { safeDocument } from '../../application/src/tasks/common.ts';
import {
  priceOption,
  impliedVolatility,
  optionScenario,
} from '../../application/src/option-pricing.ts';
import { analyzeWheel } from '../../application/src/wheel-analysis.ts';
import {
  portfolioRisk,
  rankOptions,
  backtestPortfolio,
} from '../../application/src/portfolio-analysis.ts';
import { analyzeOptionStrategy } from '../../application/src/option-strategy.ts';
import {
  technicalIndicators,
  planRebalance,
  comparePredictionMarkets,
} from '../../application/src/research-analysis.ts';
import type {
  TaskContext,
  TaskDocument,
  TradingTaskDependencies,
} from '../../domain/src/trading-task-ports.ts';
import type { AccountReadContext } from '../../domain/src/accounts.ts';
import type { ReadProviderOperation } from '../../contracts/src/provider-operations.ts';
import { createOptionContractLookup } from './option-contract-adapters.ts';
import type { LegacyOptionLookupGateway } from './option-contract-adapters.ts';
import { classifyNews } from './news-classification.ts';

export interface TaskProviderReader {
  secIssuer?(symbol: string, signal?: AbortSignal): Promise<unknown>;
  ibkrOptions?(accountId: string, query: unknown, signal?: AbortSignal): Promise<unknown>;
  request(
    operation: ReadProviderOperation,
    input: unknown,
    context?: { signal?: AbortSignal; traceId?: string; taskId?: string },
  ): Promise<unknown>;
  readAccountIds?(): readonly string[];
}
export interface TaskAccountReader {
  snapshot(input: unknown, context?: AccountReadContext): Promise<unknown>;
}
/** This capability contains no approval, submission, cancellation, credentials or raw gateway. */
export interface TaskDraftAccess {
  enabled(): void;
  isPaperAccountAllowed(accountId: string): boolean;
  get(id: string): unknown;
  upsert(
    input: { id?: string; revision?: number; fields: TaskDocument },
    context: {
      actor: 'model' | 'human';
      traceId?: string;
      taskId?: string;
      chatId?: string;
      sourceMessage?: string;
    },
  ): unknown;
  prepare(
    input: { id: string; revision: number },
    signal?: AbortSignal,
    guard?: () => void,
  ): Promise<unknown>;
  refresh(input: { id: string }, signal?: AbortSignal, guard?: () => void): Promise<unknown>;
  contracts: LegacyOptionLookupGateway;
}

export function createTaskCalculations(): NonNullable<TradingTaskDependencies['calculations']> {
  const calculation =
    (run: (input: unknown) => unknown) =>
    (input: TaskDocument): TaskDocument =>
      safeDocument(run(input));
  return {
    price: calculation(priceOption),
    iv: calculation(impliedVolatility),
    scenario: calculation(optionScenario),
    wheel: calculation(analyzeWheel),
    portfolioRisk: calculation(portfolioRisk),
    backtest: calculation(backtestPortfolio),
    optionStrategy: calculation(analyzeOptionStrategy),
    rankOptions: calculation(rankOptions),
    technicals: calculation(technicalIndicators),
    events: calculation(classifyNews),
    rebalance: calculation(planRebalance),
    predictionComparison: calculation(comparePredictionMarkets),
  };
}
export function createTaskProviderPorts(provider: Pick<TaskProviderReader, 'request'>): {
  market: NonNullable<TradingTaskDependencies['market']>;
  prediction: NonNullable<TradingTaskDependencies['prediction']>;
} {
  const read = async (
    operation: ReadProviderOperation,
    input: unknown,
    context: TaskContext,
  ): Promise<ReturnType<typeof TaskProviderEnvelopeSchema.parse>> => {
    const parsed = TaskProviderEnvelopeSchema.parse(
      await provider.request(operation, input, {
        signal: context.signal,
        traceId: context.traceId,
        taskId: context.taskId,
      }),
    );
    // Keep only public source metadata, then reject secret fields inside the data payload.
    TaskDocumentSchema.parse({ data: parsed.data });
    return parsed;
  };
  return {
    market: {
      overview: (input, context) => read('market.overview', input, context),
      quote: (input, context) => read('market.quote', input, context),
      profile: (input, context) => read('market.profile', input, context),
      alphaOptions: (input, context) => read('market.alphaOptions', input, context),
      taifexOptions: (input, context) => read('market.taifexOptions', input, context),
      twseStocks: (input, context) => read('market.twseStocks', input, context),
      twseIndex: (input, context) => read('market.twseIndex', input, context),
      parCurve: (input, context) => read('market.parCurve', input, context),
      policy: (input, context) => read('market.policy', input, context),
      disclosures: (input, context) => read('market.disclosures', input, context),
      companyBrief: (input, context) => read('market.companyBrief', input, context),
      filings: (input, context) => read('market.filings', input, context),
      financials: (input, context) => read('market.financials', input, context),
      analysts: (input, context) => read('market.analysts', input, context),
      news: (input, context) => read('market.news', input, context),
      options: (input, context) => read('market.options', input, context),
      history: (input, context) => read('market.history', input, context),
      screen: (input, context) => read('market.screen', input, context),
      earnings: (input, context) => read('market.earnings', input, context),
    },
    prediction: {
      markets: (input, context) => read('predict.markets', input, context),
      detail: (input, context) => read('predict.detail', input, context),
      orderbook: (input, context) => read('predict.orderbook', input, context),
    },
  };
}
export function createTaskSnapshotReader(
  reader: TaskAccountReader,
): NonNullable<TradingTaskDependencies['accounts']> {
  return {
    async snapshot(accountId, snapshotId, context) {
      return TaskSnapshotSchema.parse(
        await reader.snapshot({ accountId, ...(snapshotId ? { snapshotId } : {}) }, context),
      );
    },
  };
}
function publicOrder(value: unknown): TaskDocument {
  const row = z.record(z.string(), z.unknown()).parse(value);
  const result: Record<string, unknown> = {};
  for (const key of [
    'id',
    'revision',
    'fields',
    'status',
    'state',
    'missing',
    'preview',
    'expiresAt',
    'brokerOrderId',
    'receipt',
    'requiresHumanConfirmation',
    'mode',
    'synthetic',
    'executionResultIsFill',
    'reconciliation',
    'warnings',
  ]) {
    if (row[key] !== undefined) result[key] = row[key];
  }
  return safeDocument(result);
}
export function createTaskOrderPorts(
  drafts: TaskDraftAccess,
  now: () => number,
): NonNullable<TradingTaskDependencies['orders']> {
  const optionContracts = createOptionContractLookup(drafts.contracts, now);
  return {
    getIntent: (id) => publicOrder(drafts.get(id)),
    upsertIntent: (input, context) =>
      publicOrder(
        drafts.upsert(input, {
          actor: 'model',
          chatId: context.chatId,
          sourceMessage: context.sourceMessage,
        }),
      ),
    async searchContracts(symbol, context) {
      drafts.enabled();
      const value = await drafts.contracts.search(symbol, context.signal);
      const parsed = TaskDocumentSchema.parse({ value });
      if (parsed.value === undefined) throw new Error('Contract search returned no JSON value.');
      return parsed.value;
    },
    optionContracts(input, context) {
      drafts.enabled();
      return optionContracts(input, context);
    },
    prepareIntent: async (input, context) =>
      publicOrder(await drafts.prepare(input, context.signal, context.assertCurrent)),
    refreshIntent: async (id, context) =>
      publicOrder(await drafts.refresh({ id }, context.signal, context.assertCurrent)),
  };
}
