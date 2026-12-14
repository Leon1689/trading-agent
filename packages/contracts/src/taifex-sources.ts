import { z } from 'zod';
import { QtySchema, PriceTextSchema } from './daily-sources.ts';

export const taifexRoot = 'https://openapi.taifex.com.tw/v1';
export const taifexPaths = {
  quotes: '/DailyMarketReportOpt',
  deltas: '/DailyOptionsDelta',
} as const;
export const taifexProducts = {
  TXO: {
    underlying: 'TAIEX',
    multiplier: 50,
    multiplierUnit: 'TWD_PER_INDEX_POINT',
    specs: 'https://www.taifex.com.tw/cht/2/tXO',
  },
  CDO: {
    underlying: '2330',
    multiplier: 2000,
    multiplierUnit: 'SHARES_PER_CONTRACT',
    specs: 'https://www.taifex.com.tw/cht/2/sSO',
  },
} as const;
export const TaifexProductSchema = z.enum(['TXO', 'CDO']);
export const TaifexSeriesSchema = z.string().regex(/^20\d{2}(?:0[1-9]|1[012])(?:[WF][1-5])?$/);
export const TaifexDeltaSchema = z.string().regex(/^-?(?:1(?:\.0{1,8})?|0(?:\.\d{1,8})?)$/);
export const TaifexDirectionSchema = z.enum(['CALL', 'PUT']);
export function asDay(s: string): string {
  return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6);
}
const rawDate = z
  .string()
  .regex(/^20\d{6}$/)
  .refine((x) => z.iso.date().safeParse(asDay(x)).success);
export function normalizeStrike(text: string): string {
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}
export function dayGap(a: string, b: string): number {
  return (Date.parse(b) - Date.parse(a)) / 86400000;
}
export function optionKey(code: string, series: string, strike: string, side: string): string {
  return ['TAIFEX', code, series, normalizeStrike(strike), side].join(':');
}
export const TaifexStrikeSchema = PriceTextSchema.refine((s) => /[1-9]/.test(s));
const fields = {
  Contract: TaifexProductSchema,
  'ContractMonth(Week)': TaifexSeriesSchema,
  CallPut: z.enum(['買權', '賣權']),
  StrikePrice: TaifexStrikeSchema,
};
const rawPrice = z.union([z.literal('-'), PriceTextSchema]);
const rawCount = z.union([z.literal('-'), QtySchema]);
export const TaifexQuoteSchema = z.object({
  ...fields,
  Date: rawDate,
  TradingSession: z.literal('一般'),
  OpenInterest: rawCount,
  Volume: rawCount,
  BestBid: rawPrice,
  BestAsk: rawPrice,
  Close: rawPrice,
  TradingHalt: z.string().max(40),
});
export const TaifexMetricSchema = z.object({
  ...fields,
  Delta: z.union([TaifexDeltaSchema, z.literal('-')]),
  ContractSettlementDay: rawDate,
});
export const TaifexQuoteIndexSchema = z.object({
  Contract: z.string().regex(/^[A-Z0-9]{2,12}$/),
  TradingSession: z.enum(['一般', '盤後']),
});
export const TaifexMetricIndexSchema = TaifexQuoteIndexSchema.pick({ Contract: true });
