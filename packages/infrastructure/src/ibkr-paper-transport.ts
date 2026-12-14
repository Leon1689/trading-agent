import type { ConversionLimit } from '../../contracts/src/conversion-policy.ts';
import { FxEnvelopeSchema } from '../../contracts/src/ibkr-conversion.ts';
import { currencyUnits } from '../../domain/src/paper-conversion.ts';
import { AmendmentPayloadSchema } from '../../contracts/src/ibkr-amendment.ts';
import { decodeWireJson } from '../../contracts/src/wire-json.ts';
import { z } from 'zod';
import { ibkrExecutionConfig } from '../../application/src/deployment-config.ts';
import { TradingError, assertTrading } from '../../domain/src/trading-error.ts';
import {
  PaperPayloadSchema,
  PaperCacheResetSchema,
  paperOwnerMatches,
} from '../../contracts/src/ibkr-paper.ts';
export interface PaperTransportOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  pacing?: boolean;
}
interface RequestOptions {
  query?: Record<string, string | number | boolean>;
  body?: unknown;
  guard?: () => void;
  signal?: AbortSignal;
}
const querySchema = z.record(z.string(), z.union([z.string(), z.number().finite(), z.boolean()]));
function validateRequest(
  method: string,
  path: string,
  options: RequestOptions,
  accounts: readonly string[],
  amendments: readonly string[],
  conversions: readonly ConversionLimit[],
): void {
  assertTrading(
    !path.includes('..') && !/[?#%\\]/.test(path),
    'IBKR_ENDPOINT_DENIED',
    '执行网关只接受固定接口。',
    403,
  );
  const reads = new Map<string, readonly string[]>([
    ['/iserver/accounts', []],
    ['/portfolio/accounts', []],
    ['/iserver/account/orders', ['accountId', 'force']],
    ['/iserver/secdef/search', ['symbol', 'secType']],
    ['/iserver/secdef/strikes', ['conid', 'secType', 'month', 'exchange']],
    ['/iserver/secdef/info', ['conid', 'secType', 'month', 'exchange', 'strike', 'right']],
    ['/iserver/marketdata/snapshot', ['conids', 'fields']],
  ]);
  let keys = reads.get(path);
  if (
    path === '/iserver/currency/pairs' &&
    conversions.length &&
    conversions.some((p) => p.targets.some((t) => t === options.query?.currency))
  )
    keys = ['currency'];
  const money = path.match(/^\/portfolio\/(DU\d{1,18})\/(?:summary|ledger)$/);
  if (
    money &&
    conversions.some((p) => p.accountId === money[1]) &&
    accounts.includes(money[1] ?? '')
  )
    keys = [];
  if (/^\/iserver\/contract\/[1-9]\d{0,14}\/info-and-rules$/.test(path)) keys = ['isBuy'];
  if (amendments.length && /^\/iserver\/account\/order\/status\/[1-9]\d{0,29}$/.test(path))
    keys = [];
  const positions = path.match(/^\/portfolio\/(DU\d{1,18})\/positions\/(\d{1,2})$/);
  if (positions) {
    assertTrading(
      accounts.includes(positions[1] ?? ''),
      'EXECUTION_ACCOUNT_DENIED',
      '账户不在独立模拟白名单。',
      403,
    );
    keys = [];
  }
  const query = querySchema.parse(options.query ?? {});
  if (method === 'GET' && keys) {
    assertTrading(
      options.body === undefined && Object.keys(query).every((k) => keys.includes(k)),
      'IBKR_ENDPOINT_DENIED',
      '执行网关请求字段无效。',
      403,
    );
    if (query.accountId !== undefined)
      assertTrading(
        typeof query.accountId === 'string' && accounts.includes(query.accountId),
        'EXECUTION_ACCOUNT_DENIED',
        '账户不在独立模拟白名单。',
        403,
      );
    return;
  }
  assertTrading(
    Object.keys(query).length === 0,
    'IBKR_ENDPOINT_DENIED',
    '写入接口不接受查询参数。',
    403,
  );
  const order = path.match(/^\/iserver\/account\/(DU\d{1,18})\/orders(?:\/whatif)?$/);
  if (method === 'POST' && order) {
    assertTrading(
      accounts.includes(order[1] ?? ''),
      'EXECUTION_ACCOUNT_DENIED',
      '账户不在独立模拟白名单。',
      403,
    );
    const fx = FxEnvelopeSchema.safeParse(options.body);
    if (fx.success) {
      const entry = fx.data.orders[0];
      const policy = conversions.find((x) => x.accountId === entry.acctId);
      assertTrading(
        policy &&
          entry.acctId === order[1] &&
          policy.targets.some((t) => t + '.USD' === entry.ticker) &&
          (path.endsWith('/whatif') || typeof options.guard === 'function') &&
          currencyUnits(String(entry.fxQty), 2) + BigInt(policy.feeReserveMinor) <=
            BigInt(policy.maxDailyDebitMinor),
        'IBKR_ENDPOINT_DENIED',
        '模拟换汇请求不在该账户授权内。',
        403,
      );
      return;
    }
    const body = z
      .strictObject({ orders: z.array(PaperPayloadSchema).length(1) })
      .safeParse(options.body);
    assertTrading(
      body.success && body.data.orders[0]?.acctId === order[1],
      'IBKR_ENDPOINT_DENIED',
      '订单与目标账户不一致。',
      403,
    );
    return;
  }
  const cancel = path.match(/^\/iserver\/account\/(DU\d{1,18})\/order\/\d{1,30}$/);
  if (method === 'POST' && cancel && amendments.includes(cancel[1] ?? '')) {
    const parsed = AmendmentPayloadSchema.safeParse(options.body);
    assertTrading(
      accounts.includes(cancel[1] ?? '') &&
        /^\/iserver\/account\/DU\d{1,18}\/order\/[1-9]\d{0,29}$/.test(path) &&
        parsed.success &&
        parsed.data.acctId === cancel[1],
      'IBKR_ENDPOINT_DENIED',
      '只允许已核对的模拟改价。',
      403,
    );
    return;
  }
  if (method === 'DELETE' && cancel) {
    assertTrading(
      accounts.includes(cancel[1] ?? '') && options.body === undefined,
      'EXECUTION_ACCOUNT_DENIED',
      '撤单账户或请求无效。',
      403,
    );
    return;
  }
  if (method === 'POST' && /^\/iserver\/reply\/[A-Za-z0-9-]{1,100}$/.test(path)) {
    assertTrading(
      z.strictObject({ confirmed: z.boolean() }).safeParse(options.body).success,
      'IBKR_ENDPOINT_DENIED',
      '券商警告答复无效。',
      403,
    );
    return;
  }
  throw new TradingError('IBKR_ENDPOINT_DENIED', '执行网关只接受固定接口。', 403);
}
async function waitForPacing(delay: number, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  if (delay <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const stop = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, delay);
    signal?.addEventListener('abort', stop, { once: true });
  });
}
const orderNumbers = new Set([
  'orderId',
  'conid',
  'totalSize',
  'filledQuantity',
  'remainingQuantity',
  'avgPrice',
]);
async function responseJson(
  response: Response,
  signal: AbortSignal,
  path: string,
): Promise<unknown> {
  assertTrading(response.body, 'IBKR_SCHEMA', '券商响应正文为空。', 502);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const chunk = await new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
        const stop = (): void => {
          reject(signal.reason);
          void reader.cancel().catch(() => {});
        };
        signal.addEventListener('abort', stop, { once: true });
        void reader
          .read()
          .then(resolve, reject)
          .finally(() => signal.removeEventListener('abort', stop));
      });
      if (chunk.done) break;
      size += chunk.value.length;
      assertTrading(size <= 2 * 1024 * 1024, 'IBKR_RESPONSE_LIMIT', '券商响应过大。', 502);
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    try {
      // Preserve exact wire evidence when parsing a number would change an ID or fill quantity.
      const decoded = decodeWireJson(bytes, (key, value, context) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) return value;
        if (
          key === 'order_id' ||
          (path === '/iserver/account/orders' && orderNumbers.has(key)) ||
          (path.includes('/positions/') && (key === 'conid' || key === 'position'))
        ) {
          const source = context?.source;
          if (
            source !== undefined &&
            (source !== String(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
          )
            return source;
        }
        return value;
      });
      return z.json().parse(decoded);
    } catch {
      throw new TradingError('IBKR_SCHEMA', '券商响应不是有效有限JSON。', 502);
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
/** Trusted execution composition owns this transport; no model or native tool receives it. */
export class IbkrPaperTransport {
  readonly config: ReturnType<typeof ibkrExecutionConfig>;
  readonly now: () => number;
  private readonly fetchImpl: typeof fetch;
  private readonly pacing: boolean;
  private readonly next = new Map<string, number>();
  private queue = Promise.resolve();
  constructor(config: unknown, options: PaperTransportOptions = {}) {
    this.config = ibkrExecutionConfig(config);
    if (this.config) {
      Object.freeze(this.config.accountIds);
      if (this.config.amendmentAccountIds) Object.freeze(this.config.amendmentAccountIds);
      if (this.config.conversionLimits) {
        for (const policy of this.config.conversionLimits) {
          Object.freeze(policy.targets);
          Object.freeze(policy);
        }
        Object.freeze(this.config.conversionLimits);
      }
      Object.freeze(this.config);
    }
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.pacing = options.pacing ?? true;
  }
  async request(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    options: RequestOptions = {},
  ): Promise<unknown> {
    assertTrading(
      this.config,
      'IBKR_EXECUTION_UNCONFIGURED',
      '请先配置IBKR模拟执行网关及账户白名单。',
      503,
    );
    validateRequest(
      method,
      path,
      options,
      this.config.accountIds,
      this.config.amendmentAccountIds ?? [],
      this.config.conversionLimits ?? [],
    );
    const prior = this.queue;
    let release = (): void => {};
    this.queue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prior;
    try {
      const { signal, body, query = {} } = options;
      signal?.throwIfAborted();
      if (this.pacing) await waitForPacing((this.next.get(path) ?? 0) - this.now(), signal);
      signal?.throwIfAborted();
      const rate = path === '/iserver/accounts' || path === '/iserver/account/orders' ? 5000 : 250;
      this.next.set(path, this.now() + rate);
      const url = new URL(this.config.baseUrl + path);
      for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
      const combined = AbortSignal.any([AbortSignal.timeout(15000), ...(signal ? [signal] : [])]);
      options.guard?.();
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method,
          headers: {
            accept: 'application/json',
            ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          redirect: 'error',
          signal: combined,
        });
      } catch {
        throw new TradingError(
          'IBKR_TRANSPORT',
          '券商请求未取得明确结果；写入请求不得自动重试。',
          502,
        );
      }
      assertTrading(response.ok, 'IBKR_HTTP', '券商请求未取得成功响应。', 502);
      try {
        return await responseJson(response, combined, path);
      } catch (error) {
        if (error instanceof TradingError) throw error;
        throw new TradingError('IBKR_TRANSPORT', '券商响应未完整取得；写入请求不得自动重试。', 502);
      }
    } finally {
      release();
    }
  }
}

/** A forced IBKR read can clear the order cache. Only a valid empty response permits one unforced GET. */
export async function readPaperOrderBook(
  gateway: IbkrPaperTransport,
  accountId: string,
  signal?: AbortSignal,
): Promise<unknown> {
  const read = (force: boolean): Promise<unknown> =>
    gateway.request('GET', '/iserver/account/orders', { query: { accountId, force }, signal });
  const first = await read(true);
  const reset = PaperCacheResetSchema.safeParse(first);
  return reset.success && paperOwnerMatches(reset.data, accountId) ? read(false) : first;
}
