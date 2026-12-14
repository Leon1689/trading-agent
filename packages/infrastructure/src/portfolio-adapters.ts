import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PortfolioService } from '../../application/src/portfolio.ts';
import {
  liveBacktestSchema,
  portfolioIdSchema,
  savePortfolioSchema,
} from '../../contracts/src/portfolio.ts';
import type {
  AdjustedHistory,
  PortfolioPorts,
  PortfolioReadContext,
  PortfolioRecord,
} from '../../domain/src/portfolio.ts';

export interface PortfolioStore {
  require(kind: string, id: string): unknown;
  list(kind: string, options: { limit: number }): unknown[];
  put(kind: string, id: string, value: object, revision: number): unknown;
}
const portfolioSchema = z
  .object({
    id: z.string(),
    revision: z.number().int().positive(),
    name: z.string(),
    weights: z.record(z.string(), z.number().finite()),
    note: z.string(),
    type: z.literal('RESEARCH_ONLY'),
    requiredScopes: z.array(z.string()).optional(),
  })
  .passthrough();
const historySchema = z.object({
  data: z.array(
    z.object({ date: z.string(), adjustedClose: z.union([z.string(), z.number().finite()]) }),
  ),
  source: z.string().optional(),
  asOf: z.string().nullable().optional(),
  receivedAt: z.string().optional(),
  missing: z.array(z.string()).optional(),
  mode: z.string().optional(),
  priceBasis: z.string().nullable().optional(),
  complete: z.boolean().optional(),
});
const resultSchema = z
  .object({
    calculationVersion: z.string(),
    metrics: z.record(z.string(), z.number().finite().nullable()),
    equityCurve: z.array(
      z.object({
        date: z.string(),
        equity: z.number().positive().finite(),
        cash: z.number().finite(),
      }),
    ),
    trades: z.array(
      z.object({
        date: z.string(),
        symbol: z.string(),
        notional: z.number().finite(),
        adjustedUnits: z.number().finite(),
        fee: z.number().nonnegative().finite(),
        reason: z.string(),
      }),
    ),
    totalCosts: z.number().nonnegative().finite(),
    benchmark: z.json(),
    assumptions: z.record(z.string(), z.json()),
    warnings: z.array(z.string()),
  })
  .passthrough();

export function createPortfolioService(input: {
  store: PortfolioStore;
  history: (
    args: { symbol: string; from: string; to: string; limit: number },
    signal?: AbortSignal,
  ) => Promise<unknown>;
  calculate: PortfolioPorts['calculate'];
  fail: PortfolioPorts['fail'];
  listLimit: number;
  historyLimit: number;
}): Readonly<PortfolioAdapter> {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code: string): T => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw input.fail(code, '组合、回测参数或数据结构无效。');
    return parsed.data;
  };
  const portfolio = (value: unknown): PortfolioRecord =>
    parse(portfolioSchema, value, 'PORTFOLIO_RECORD_INVALID');
  const service = new PortfolioService({
    portfolios: {
      require: (id) => portfolio(input.store.require('portfolio', id)),
      list: (limit) => input.store.list('portfolio', { limit }).map(portfolio),
      save: (id, value, revision) => portfolio(input.store.put('portfolio', id, value, revision)),
    },
    backtests: {
      save: (id, value) =>
        parse(
          z.record(z.string(), z.unknown()),
          input.store.put('backtest', id, value, 0),
          'BACKTEST_RECORD_INVALID',
        ),
    },
    history: {
      read: async (args, signal) => {
        const history: AdjustedHistory = parse(
          historySchema,
          await input.history(args, signal),
          'INVALID_HISTORY',
        );
        return history;
      },
    },
    calculate: (args) => parse(resultSchema, input.calculate(args), 'BACKTEST_RESULT_INVALID'),
    fingerprint: (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex'),
    newId: randomUUID,
    fail: input.fail,
    listLimit: input.listLimit,
    historyLimit: input.historyLimit,
  });
  return Object.freeze({
    save: (args: unknown) => service.save(parse(savePortfolioSchema, args, 'INVALID_INPUT')),
    list: (context: PortfolioReadContext = { actor: 'human' }) => service.list(context),
    get: (id: unknown, context: PortfolioReadContext = { actor: 'human' }) =>
      service.get(parse(portfolioIdSchema, id, 'INVALID_INPUT'), context),
    backtestLive: (args: unknown, signal?: AbortSignal) =>
      service.backtestLive(parse(liveBacktestSchema, args, 'INVALID_INPUT'), signal),
  });
}

/** Validated adapter inputs; output types stay owned by the application service. */
export interface PortfolioAdapter {
  save(args: unknown): ReturnType<PortfolioService['save']>;
  list(context?: PortfolioReadContext): ReturnType<PortfolioService['list']>;
  get(id: unknown, context?: PortfolioReadContext): ReturnType<PortfolioService['get']>;
  backtestLive(args: unknown, signal?: AbortSignal): ReturnType<PortfolioService['backtestLive']>;
}
