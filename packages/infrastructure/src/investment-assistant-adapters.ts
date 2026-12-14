import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { InvestmentAssistantService } from '../../application/src/investment-assistant.ts';
import {
  holdingsInputSchema,
  opportunitiesInputSchema,
  planAcceptSchema,
  planFieldsSchema,
  planIdSchema,
  planInputSchema,
  planListSchema,
  predictionBoardInputSchema,
} from '../../contracts/src/investment-assistant.ts';
import { investmentAllowed } from '../../domain/src/investment-assistant.ts';
import type {
  HoldingsAnalysis,
  HoldingsSnapshot,
  InvestmentContext,
  InvestmentPorts,
  PlanRecord,
  PredictionRows,
} from '../../domain/src/investment-assistant.ts';

export interface InvestmentStore {
  require(kind: string, id: string): unknown;
  list(kind: string, options: { limit?: number; offset?: number }): unknown[];
  put(kind: string, id: string, value: object, revision: number): unknown;
  transaction<T>(work: () => T): T;
}
const planSchema = z
  .object({
    id: z.string(),
    revision: z.number().int().positive(),
    fields: planFieldsSchema,
    missing: z.array(z.string()),
    questions: z.array(z.object({ field: z.string(), question: z.string() })),
    violations: z.array(z.string()),
    status: z.enum(['NEEDS_INPUT', 'READY', 'ACCEPTED']),
    currency: z.literal('USD'),
    type: z.literal('RESEARCH_ONLY'),
    requiredScopes: z.array(z.string()).default(['portfolio']),
    createdBy: z.string(),
    chatId: z.string().nullable(),
    sourceMessage: z.string().nullable(),
    allocationAuthority: z.enum([
      'PROPOSED_UNTIL_HUMAN_ACCEPTANCE',
      'HUMAN_ACCEPTED_RESEARCH_PLAN',
    ]),
    orderSubmitted: z.literal(false),
  })
  .passthrough();
const nullableText = z.string().nullable().optional();
const snapshotSchema = z.object({
  id: z.string(),
  immutable: z.boolean(),
  accountId: z.string().optional(),
  source: z.string().optional(),
  asOf: nullableText,
  receivedAt: z.string().optional(),
  mode: z.string().optional(),
  missing: z.array(z.string()).optional(),
  data: z.object({
    accountId: z.string().optional(),
    positions: z.array(
      z.object({
        instrumentId: nullableText,
        symbol: nullableText,
        currency: nullableText,
        assetClass: nullableText,
        quantity: z.unknown().optional(),
        marketValue: z.unknown().optional(),
        brokerCostBasis: z.unknown().optional(),
        costBasisUnit: z.unknown().optional(),
      }),
    ),
    cash: z.array(z.object({ currency: nullableText, cash: z.unknown().optional() })),
    coverage: z.object({ positionsComplete: z.boolean().optional() }).optional(),
  }),
});
const marketRowsSchema = z
  .object({
    data: z.array(z.record(z.string(), z.unknown())),
    missing: z.array(z.string()).optional(),
  })
  .passthrough();
const predictionRowsSchema = z
  .object({
    data: z.array(
      z
        .object({
          outcomes: z.array(z.object({ price: z.unknown().optional() }).passthrough()).optional(),
          volume24h: z.unknown().optional(),
          priceChange24h: z.unknown().optional(),
        })
        .passthrough(),
    ),
    missing: z.array(z.string()).optional(),
  })
  .passthrough();

export function createInvestmentAssistant(input: {
  store: InvestmentStore;
  now(): number;
  researchBrief: InvestmentPorts['researchBrief'];
  marketScreen: (
    args: { category: string; limit: number },
    signal?: AbortSignal,
  ) => Promise<unknown>;
  predictionMarkets: (
    args: { platform: string; limit: number },
    signal?: AbortSignal,
  ) => Promise<unknown>;
  fail: InvestmentPorts['fail'];
}): InvestmentAssistantAdapter {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code: string): T => {
    const result = schema.safeParse(value);
    if (!result.success) throw input.fail(code, '投资计划、持仓或研究数据结构无效。');
    return result.data;
  };
  const plan = (value: unknown): PlanRecord => parse(planSchema, value, 'PLAN_RECORD_INVALID');
  const snapshot = (value: unknown): HoldingsSnapshot =>
    parse(snapshotSchema, value, 'INVALID_SNAPSHOT');
  const service = new InvestmentAssistantService({
    plans: {
      require: (id) => plan(input.store.require('investmentPlan', id)),
      list: (args) => input.store.list('investmentPlan', args).map(plan),
      save: (id, value, revision) => plan(input.store.put('investmentPlan', id, value, revision)),
    },
    portfolios: {
      create: (value) =>
        parse(
          z.object({ id: z.string() }),
          input.store.put('portfolio', randomUUID(), value, 0),
          'PORTFOLIO_RECORD_INVALID',
        ),
    },
    snapshots: { require: (id) => snapshot(input.store.require('snapshot', id)) },
    researchBrief: input.researchBrief,
    marketScreen: async (args, signal) =>
      parse(marketRowsSchema, await input.marketScreen(args, signal), 'INVALID_MARKET_DATA'),
    predictionMarkets: async (args, signal) => {
      const result: PredictionRows = parse(
        predictionRowsSchema,
        await input.predictionMarkets(args, signal),
        'INVALID_MARKET_DATA',
      );
      return result;
    },
    transaction: (work) => input.store.transaction(work),
    now: input.now,
    newId: randomUUID,
    fail: input.fail,
  });
  const human: InvestmentContext = { actor: 'human' };
  return Object.freeze({
    allowed: investmentAllowed,
    getPlan: (id: unknown, context: InvestmentContext = human) =>
      service.getPlan(parse(planIdSchema, id, 'INVALID_PLAN'), context),
    listPlans: (args: unknown = {}, context: InvestmentContext = human) =>
      service.listPlans(parse(planListSchema, args, 'INVALID_PLAN'), context),
    plan: (args: unknown, context: InvestmentContext = human) =>
      service.plan(parse(planInputSchema, args, 'INVALID_PLAN'), context),
    accept: (args: unknown) => service.accept(parse(planAcceptSchema, args, 'INVALID_PLAN')),
    holdings: (args: unknown) =>
      service.holdings(parse(holdingsInputSchema, args, 'INVALID_SNAPSHOT')),
    analyzeSnapshot: (value: unknown) => service.analyzeSnapshot(snapshot(value)),
    brief: (args: unknown, context: InvestmentContext = human) =>
      service.brief(parse(holdingsInputSchema, args, 'INVALID_SNAPSHOT'), context),
    researchHoldings: (analysis: HoldingsAnalysis, context: InvestmentContext = human) =>
      service.researchHoldings(analysis, context),
    opportunities: (args: unknown, context: InvestmentContext = human) =>
      service.opportunities(parse(opportunitiesInputSchema, args, 'INVALID_MARKET_DATA'), context),
    predictionBoard: (args: unknown, context: InvestmentContext = human) =>
      service.predictionBoard(parse(predictionBoardInputSchema, args, 'INVALID_RANKING'), context),
  });
}

export type InvestmentAssistantAdapter = Readonly<{
  allowed: (row: { requiredScopes?: readonly string[] }, context: InvestmentContext) => boolean;
  getPlan: (id: unknown, context?: InvestmentContext) => PlanRecord;
  listPlans: (args?: unknown, context?: InvestmentContext) => PlanRecord[];
  plan: (args: unknown, context?: InvestmentContext) => PlanRecord;
  accept: (args: unknown) => PlanRecord;
  holdings: (args: unknown) => HoldingsAnalysis;
  analyzeSnapshot: (value: unknown) => HoldingsAnalysis;
  brief: (args: unknown, context?: InvestmentContext) => Promise<Record<string, unknown>>;
  researchHoldings: (
    analysis: HoldingsAnalysis,
    context?: InvestmentContext,
  ) => Promise<Record<string, unknown>>;
  opportunities: (args: unknown, context?: InvestmentContext) => Promise<Record<string, unknown>>;
  predictionBoard: (args: unknown, context?: InvestmentContext) => Promise<Record<string, unknown>>;
}>;
