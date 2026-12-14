import { z } from 'zod';

export const dailyPaths = {
  companies: '/opendata/t187ap03_L',
  stocks: '/exchangeReport/STOCK_DAY_ALL',
  index: '/exchangeReport/FMTQIK',
} as const;
export const twseRoot = 'https://openapi.twse.com.tw/v1';
export const treasuryRoot = 'https://home.treasury.gov';
export const curvePath = (year: number): string =>
  '/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/' + year + '/all';
export const curveParams = (year: number): Record<string, string> => ({
  type: 'daily_treasury_yield_curve',
  field_tdr_date_value: String(year),
  page: '',
  _format: 'csv',
});
export function curveUrl(year: number): string {
  return treasuryRoot + curvePath(year) + '?' + new URLSearchParams(curveParams(year)).toString();
}
export function fixedCurveRequest(path: string, params: Record<string, unknown>): boolean {
  const year = Number(params.field_tdr_date_value);
  if (!Number.isInteger(year) || year < 2020 || year > 2099 || path !== curvePath(year))
    return false;
  const expected = curveParams(year);
  return (
    Object.keys(params).length === Object.keys(expected).length &&
    Object.entries(expected).every(([k, v]) => params[k] === v)
  );
}

export function localDay(at: string, timeZone: 'Asia/Taipei' | 'America/New_York'): string {
  const stamp = Date.parse(at);
  if (!Number.isFinite(stamp)) return '';
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(stamp);
}
export function taiwanDay(input: string): string | null {
  if (!/^\d{7}$/.test(input)) return null;
  const day = Number(input.slice(0, 3)) + 1911 + '-' + input.slice(3, 5) + '-' + input.slice(5, 7);
  return z.iso.date().safeParse(day).success ? day : null;
}
const symbol = z.string().regex(/^[A-Z0-9]{2,12}$/);
const field = z.string().trim().min(1).max(180);
const roc = z.string().refine((s) => taiwanDay(s) !== null);
export const QtySchema = z.string().regex(/^(?:0|[1-9]\d{0,27})$/);
export const PriceTextSchema = z.string().regex(/^(?:0|[1-9]\d{0,17})(?:\.\d{1,8})?$/);
export const ChangeTextSchema = z.string().regex(/^-?(?:0|[1-9]\d{0,17})(?:\.\d{1,8})?$/);
export const ListedSourceSchema = z.object({
  出表日期: roc,
  公司代號: symbol,
  產業別: z
    .string()
    .max(12)
    .regex(/^[0-9A-Z]*$/),
  上市日期: z.string().regex(/^\d{8}$/),
});
export const StockSourceSchema = z.object({
  Date: roc,
  Code: symbol,
  Name: field,
  TradeVolume: z.string().max(40),
  TradeValue: z.string().max(40),
  Transaction: z.string().max(40),
  ClosingPrice: z.string().max(40),
  Change: z.string().max(40),
});
export const IndexSourceSchema = z.object({
  Date: roc,
  TAIEX: PriceTextSchema,
  Change: ChangeTextSchema,
  TradeVolume: QtySchema,
  TradeValue: QtySchema,
  Transaction: QtySchema,
});
export const StockRowSchema = z.strictObject({
  code: symbol,
  name: field,
  industry: z
    .string()
    .regex(/^[0-9A-Z]{1,12}$/)
    .nullable(),
  shares: QtySchema.nullable(),
  amount: QtySchema.nullable(),
  trades: QtySchema.nullable(),
  close: PriceTextSchema.refine((s) => /[1-9]/.test(s)).nullable(),
  change: ChangeTextSchema.nullable(),
});
export type StockRow = z.infer<typeof StockRowSchema>;
export const rateTerms = ['3 Mo', '2 Yr', '5 Yr', '10 Yr', '30 Yr'] as const;
export const YieldValueSchema = z.string().regex(/^-?(?:0|[1-9]\d{0,2})(?:\.\d{1,8})?$/);
export const YieldDaySchema = z
  .strictObject({
    day: z.iso.date(),
    values: z.record(z.enum(rateTerms), YieldValueSchema.nullable()),
  })
  .refine((v) => Object.values(v.values).some((x) => x !== null));
