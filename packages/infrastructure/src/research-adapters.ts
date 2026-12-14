import type { RequestCorrelation } from '../../domain/src/run-diagnostics.ts';
import { z } from 'zod';
import { ResearchService } from '../../application/src/research.ts';
import {
  briefResearchInputSchema,
  compareResearchInputSchema,
  stockResearchInputSchema,
} from '../../contracts/src/research.ts';
import type {
  ResearchComparison,
  ResearchDependencies,
  ResearchEnvelope,
  ResearchHistory,
  StockResearchInput,
} from '../../domain/src/research.ts';

export interface LegacyResearchReader {
  quote(symbol: string, signal?: AbortSignal, correlation?: RequestCorrelation): Promise<unknown>;
  profile(symbol: string, signal?: AbortSignal, correlation?: RequestCorrelation): Promise<unknown>;
  financials(
    symbol: string,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<unknown>;
  analysts(
    symbol: string,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<unknown>;
  news(symbol: string, signal?: AbortSignal, correlation?: RequestCorrelation): Promise<unknown>;
  history(
    input: StockResearchInput,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<unknown>;
}

export interface ResearchBoundary {
  compare(
    input: unknown,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<ResearchComparison>;
  brief(
    input: unknown,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<ResearchComparison>;
  stock(input: unknown, signal?: AbortSignal): Promise<Record<string, unknown>>;
}

const envelopeSchema = z
  .object({
    data: z.unknown(),
    source: z.string().optional(),
    asOf: z.string().nullable().optional(),
    receivedAt: z.string().optional(),
    mode: z.string().optional(),
    missing: z.array(z.string()).optional(),
  })
  .passthrough()
  .refine((value) => Object.hasOwn(value, 'data'));

const priceSchema = z.union([
  z.number().positive().finite(),
  z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .refine((value) => Number.isFinite(Number(value)) && Number(value) > 0),
]);
const historySchema = envelopeSchema.safeExtend({
  data: z.array(z.object({ date: z.string(), adjustedClose: priceSchema }).passthrough()),
  priceBasis: z.literal('split_and_dividend_adjusted_eod'),
  complete: z.boolean().optional(),
});

type FailureFactory = (code: string, message: string, status?: number) => Error;

/** External responses and UI/compatibility inputs are checked before typed orchestration. */
export function createResearchService(input: {
  market: LegacyResearchReader;
  technicals: ResearchDependencies['technicals'];
  now(): number;
  createError: FailureFactory;
}): ResearchBoundary {
  const parseEnvelope = (value: unknown): ResearchEnvelope => {
    const parsed = envelopeSchema.safeParse(value);
    if (!parsed.success) throw input.createError('INVALID_MARKET_DATA', '研究资料结构无效。', 502);
    return { ...parsed.data, data: parsed.data.data };
  };
  const parseHistory = (value: unknown): ResearchHistory => {
    const parsed = historySchema.safeParse(value);
    if (!parsed.success)
      throw input.createError('UNKNOWN_PRICE_BASIS', '历史复权口径或价格无法确认。', 502);
    return parsed.data;
  };
  const service = new ResearchService({
    market: {
      quote: async (symbol, signal, correlation) =>
        parseEnvelope(await input.market.quote(symbol, signal, correlation)),
      profile: async (symbol, signal, correlation) =>
        parseEnvelope(await input.market.profile(symbol, signal, correlation)),
      financials: async (symbol, signal, correlation) =>
        parseEnvelope(await input.market.financials(symbol, signal, correlation)),
      analysts: async (symbol, signal, correlation) =>
        parseEnvelope(await input.market.analysts(symbol, signal, correlation)),
      news: async (symbol, signal, correlation) =>
        parseEnvelope(await input.market.news(symbol, signal, correlation)),
      history: async (args, signal) => parseHistory(await input.market.history(args, signal)),
    },
    technicals: input.technicals,
    now: input.now,
  });
  const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
    const result = schema.safeParse(value);
    if (!result.success) throw input.createError('INVALID_INPUT', '研究参数格式无效。', 400);
    return result.data;
  };
  return Object.freeze({
    compare: (args: unknown, signal?: AbortSignal, correlation?: RequestCorrelation) =>
      service.compare(parse(compareResearchInputSchema, args), signal, correlation),
    brief: (args: unknown, signal?: AbortSignal, correlation?: RequestCorrelation) =>
      service.brief(parse(briefResearchInputSchema, args), signal, correlation),
    stock: (args: unknown, signal?: AbortSignal) =>
      service.stock(parse(stockResearchInputSchema, args), signal),
  });
}
