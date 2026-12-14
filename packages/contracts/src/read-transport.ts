import { accountIdSchema } from './account-id.ts';
import { AlphaWireQuerySchema } from './alpha-source.ts';
import { fixedOptionRead } from './option-reporting.ts';
import { taifexPaths } from './taifex-sources.ts';
import { dailyPaths, fixedCurveRequest } from './daily-sources.ts';
import { WebullAccountIdSchema, WebullReadPathSchema } from './webull-read.ts';
import { z } from 'zod';
export const ReadProviderSourceSchema = z.enum([
  'fmp',
  'sec',
  'federalreserve',
  'alphavantage',
  'taifex',
  'twse',
  'treasury',
  'alpaca',
  'alpaca_contracts',
  'kalshi',
  'polymarket',
  'clob',
  'polymarket_history',
  'ibkr',
  'moomoo',
  'webull',
  'webull_sandbox',
]);
export type ReadProviderSource = z.infer<typeof ReadProviderSourceSchema>;
const gateway = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname.replace(/\/$/, '') === '/v1/api'
    );
  } catch {
    return false;
  }
}, 'IBKR read gateway must be a loopback /v1/api URL');
export const ReadTransportSettingsSchema = z.strictObject({
  timeoutMs: z.number().int().min(1).max(60000),
  maxBytes: z
    .number()
    .int()
    .min(256)
    .max(16 * 1024 * 1024),
  minIntervalMs: z.number().int().min(0).max(60000),
  ibkrBaseUrl: gateway.optional(),
});
export type ReadTransportSettings = z.infer<typeof ReadTransportSettingsSchema>;
function fixedPath(value: string): boolean {
  if (!value.startsWith('/') || value.startsWith('//') || /[?#\\\u0000-\u0020]/.test(value))
    return false;
  try {
    const decoded = decodeURIComponent(value);
    return (
      !/%(?:2f|5c)/i.test(value) &&
      !decoded.includes('\\') &&
      !decoded.split('/').some((segment) => segment === '.' || segment === '..')
    );
  } catch {
    return false;
  }
}
export const ReadTransportRequestSchema = z
  .strictObject({
    source: ReadProviderSourceSchema,
    path: z.string().min(1).max(2048).refine(fixedPath, 'A fixed relative read path is required'),
    params: z.record(
      z.string(),
      z.union([z.string(), z.number().finite(), z.boolean(), z.null(), z.undefined()]),
    ),
    headers: z.record(z.string(), z.string()),
  })
  .refine((request) => {
    if (request.source !== 'ibkr') return true;
    if (Object.keys(request.headers).length) return false;
    const count = Object.keys(request.params).length;
    if (request.path === '/iserver/account/orders')
      return count === 1 && accountIdSchema.safeParse(request.params.accountId).success;
    if (count) return false;
    return (
      ['/portfolio/accounts', '/iserver/accounts', '/iserver/account/trades'].includes(
        request.path,
      ) ||
      /^\/portfolio\/[A-Za-z0-9-]{1,40}\/(?:summary|ledger|positions\/(?:0|[1-9]\d?))$/.test(
        request.path,
      )
    );
  }, 'Only fixed IBKR account and activity GET paths are allowed')
  .refine(
    (v) =>
      v.source !== 'alphavantage' ||
      (v.path === '/query' &&
        AlphaWireQuerySchema.safeParse(v.params).success &&
        Object.keys(v.headers).length === 0),
    'Only a fixed historical options request is allowed',
  )
  .refine(
    (v) =>
      v.source !== 'taifex' ||
      (Object.values(taifexPaths).some((p) => v.path === p) &&
        !Object.keys(v.params).length &&
        !Object.keys(v.headers).length),
    'Only the two daily options reports are allowed',
  )
  .refine(
    (v) =>
      v.source !== 'twse' ||
      (Object.values(dailyPaths).some((s) => s === v.path) &&
        !Object.keys(v.params).length &&
        !Object.keys(v.headers).length),
    'Only the three TWSE endpoints are allowed',
  )
  .refine(
    (v) =>
      v.source !== 'treasury' ||
      (fixedCurveRequest(v.path, v.params) && !Object.keys(v.headers).length),
    'Only fixed annual Treasury par curves are allowed',
  )
  .refine(
    (v) =>
      v.source !== 'federalreserve' ||
      (['/feeds/press_monetary.xml', '/feeds/press_bcreg.xml'].includes(v.path) &&
        Object.keys(v.params).length === 0 &&
        Object.keys(v.headers).length === 0),
    'Only the two fixed public policy release feeds are supported',
  )
  .refine(
    (v) =>
      v.source !== 'sec' ||
      (/^\/(?:submissions|api\/xbrl\/companyfacts)\/CIK\d{10}\.json$/.test(v.path) &&
        Object.keys(v.params).length === 0 &&
        Object.keys(v.headers).length === 0),
    'Only public CIK index and company facts reads are supported',
  )
  .refine(
    fixedOptionRead,
    'Only fixed read-only option snapshots and contract parameters are allowed',
  )
  .refine(
    (value) =>
      value.source !== 'polymarket_history' ||
      ['/v2/prices-history', '/v2/trades'].includes(value.path),
    'Only fixed public token history and market trade paths are allowed',
  )
  .refine(
    (value) =>
      value.source !== 'moomoo' ||
      (value.path === '/api/v1.0/accounts/authorized_trd_accs' &&
        Object.keys(value.params).length === 0) ||
      (/^\/api\/v1\.0\/accounts\/[1-9]\d{0,19}\/positions$/.test(value.path) &&
        Object.keys(value.params).length === 0) ||
      (/^\/api\/v1\.0\/accounts\/[1-9]\d{0,19}\/funds$/.test(value.path) &&
        Object.keys(value.params).length === 1 &&
        typeof value.params.currency === 'string' &&
        /^[A-Z]{3}$/.test(value.params.currency)),
    'Only fixed moomoo account, position and funds read paths are allowed',
  )
  .refine((value) => {
    if (!['webull', 'webull_sandbox'].includes(value.source)) return true;
    if (!WebullReadPathSchema.safeParse(value.path).success) return false;
    return value.path === '/trading/accounts/list'
      ? Object.keys(value.params).length === 0
      : Object.keys(value.params).length === 1 &&
          WebullAccountIdSchema.safeParse(value.params.account_id).success;
  }, 'Only fixed Webull account/positions/balances GET paths are allowed');
export { parseProviderJson } from './bounded-json.ts';
export type { ProviderJson } from './bounded-json.ts';
