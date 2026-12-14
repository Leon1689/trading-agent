import { z } from 'zod';
import { QtySchema, PriceTextSchema, ChangeTextSchema } from './daily-sources.ts';
export const alphaRoot = 'https://www.alphavantage.co';
export const AlphaSymbolSchema = z.string().regex(/^[A-Z][A-Z0-9]{0,5}$/);
export const AlphaTradingDaySchema = z.iso
  .date()
  .refine((day) => day > '2008-01-01' && day < '2100-01-01');
export const AlphaApiKeySchema = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/);
export const AlphaWireQuerySchema = z
  .strictObject({
    function: z.literal('HISTORICAL_OPTIONS'),
    symbol: AlphaSymbolSchema,
    date: AlphaTradingDaySchema.optional(),
    apikey: z.union([z.literal('demo'), AlphaApiKeySchema]),
  })
  .refine((x) => x.apikey !== 'demo' || (x.symbol === 'IBM' && x.date === undefined));
export const AlphaAccessSchema = z.discriminatedUnion('access', [
  z.strictObject({ access: z.literal('DEMO') }),
  z.strictObject({
    access: z.literal('PERSONAL'),
    apiKeyEnv: z.literal('TRADING_AGENT_ALPHA_OPTIONS_KEY'),
  }),
]);
export const AlphaStrikeSchema = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,4})(?:\.\d{1,3})?$/)
  .refine((s) => /[1-9]/.test(s));
const price = PriceTextSchema.nullish();
const qty = QtySchema.nullish();
const sensitivity = ChangeTextSchema.nullish();
export const AlphaRowSchema = z.object({
  contractID: z.string().regex(/^[A-Z][A-Z0-9]{0,5}\d{6}[CP]\d{8}$/),
  symbol: AlphaSymbolSchema,
  expiration: z.iso.date().refine((day) => day < '2100-01-01'),
  strike: AlphaStrikeSchema,
  type: z.enum(['call', 'put']),
  date: AlphaTradingDaySchema,
  last: price,
  mark: price,
  bid: price,
  ask: price,
  bid_size: qty,
  ask_size: qty,
  volume: qty,
  open_interest: qty,
  implied_volatility: price,
  delta: z
    .string()
    .regex(/^-?(?:1(?:\.0{1,8})?|0(?:\.\d{1,8})?)$/)
    .nullish(),
  gamma: sensitivity,
  theta: sensitivity,
  vega: sensitivity,
  rho: sensitivity,
});
export const AlphaSourceSchema = z.strictObject({
  endpoint: z.literal('Historical Options'),
  message: z.literal('success'),
  data: z.array(AlphaRowSchema).min(1).max(25000),
});
/** Exact unadjusted root and strike in thousandths. Never infer a contract multiplier. */
export function alphaContractId(
  symbol: string,
  expiry: string,
  side: 'CALL' | 'PUT',
  strike: string,
): string {
  const [whole = '', frac = ''] = strike.split('.');
  return (
    symbol +
    expiry.slice(2).replaceAll('-', '') +
    (side === 'CALL' ? 'C' : 'P') +
    (whole + frac.padEnd(3, '0')).padStart(8, '0')
  );
}
export function alphaDays(tradingDay: string, expiry: string): number {
  return (Date.parse(expiry) - Date.parse(tradingDay)) / 86400000;
}
