import { parseCurve } from './treasury-curve.ts';
import { alphaRoot } from '../../contracts/src/alpha-source.ts';
import { taifexRoot } from '../../contracts/src/taifex-sources.ts';
import { twseRoot, treasuryRoot } from '../../contracts/src/daily-sources.ts';
import { policyReleases } from './policy-releases.ts';
import { decodeWireJson } from '../../contracts/src/wire-json.ts';
import {
  ReadTransportRequestSchema,
  ReadTransportSettingsSchema,
  secIssuerPath,
  parseProviderJson,
} from '../../contracts/src/read-transport.ts';
import type {
  ProviderJson,
  ReadTransportSettings,
  ReadProviderSource,
} from '../../contracts/src/read-transport.ts';
import { ProviderError } from '../../domain/src/provider-error.ts';

const BASES: Readonly<Record<Exclude<ReadProviderSource, 'ibkr'>, string>> = Object.freeze({
  sec: 'https://data.sec.gov',
  federalreserve: 'https://www.federalreserve.gov',
  taifex: taifexRoot,
  alphavantage: alphaRoot,
  twse: twseRoot,
  treasury: treasuryRoot,
  moomoo: 'https://webapi.moomoo.com',
  webull: 'https://api.webull.com',
  webull_sandbox: 'https://api.sandbox.webull.com',
  fmp: 'https://financialmodelingprep.com/stable',
  alpaca: 'https://data.alpaca.markets/v1beta1',
  alpaca_contracts: 'https://paper-api.alpaca.markets/v2',
  kalshi: 'https://external-api.kalshi.com/trade-api/v2',
  polymarket: 'https://gamma-api.polymarket.com',
  clob: 'https://clob.polymarket.com',
  polymarket_history: 'https://data-api.polymarket.com',
});
function abortable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = (): void => {
      signal.removeEventListener('abort', abort);
      reject(signal.reason);
    };
    signal.addEventListener('abort', abort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) abort();
  });
}
export function delay(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = (): void => signal.removeEventListener('abort', abort);
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, milliseconds);
    const abort = (): void => {
      clearTimeout(timer);
      cleanup();
      reject(signal.reason);
    };
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}
function redact(value: ProviderJson, secrets: readonly string[]): ProviderJson {
  if (typeof value === 'string') {
    let text = value;
    for (const secret of secrets)
      if (secret)
        text = text
          .replaceAll(secret, '[REDACTED]')
          .replaceAll(encodeURIComponent(secret), '[REDACTED]');
    return text;
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, secrets));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, redact(item, secrets)]),
    );
  return value;
}

/** Bounded GET-only transport. Hosts and deployment limits cannot be overridden by task input. */
export class ReadOnlyTransport {
  private readonly settings: ReadTransportSettings;
  private readonly fetchImpl: typeof fetch;
  private readonly lastStarted = new Map<string, number>();
  private readonly pending = new Map<ReadProviderSource, Promise<void>>();
  constructor(settings: unknown, dependencies: { fetchImpl?: typeof fetch } = {}) {
    const parsed = ReadTransportSettingsSchema.safeParse(settings);
    if (!parsed.success)
      throw new ProviderError('INVALID_CONFIG', 'Read provider transport settings are invalid');
    this.settings = Object.freeze(parsed.data);
    this.fetchImpl = dependencies.fetchImpl ?? fetch;
  }
  async get(
    source: unknown,
    path: unknown,
    params: unknown = {},
    headers: unknown = {},
    signal?: AbortSignal,
    prepareHeaders?: () => Record<string, string>,
  ): Promise<ProviderJson> {
    const parsed = ReadTransportRequestSchema.safeParse({ source, path, params, headers });
    if (!parsed.success)
      throw new ProviderError('INVALID_INPUT', 'Read provider request is invalid');
    const request = parsed.data;
    let effectiveHeaders = request.headers;
    const base =
      request.source === 'ibkr'
        ? this.settings.ibkrBaseUrl?.replace(/\/$/, '')
        : request.source === 'sec' && request.path === secIssuerPath
          ? 'https://www.sec.gov'
          : BASES[request.source];
    if (!base) throw new ProviderError('UNCONFIGURED', 'Provider is not configured', 503);
    const url = new URL(base + request.path);
    for (const [name, value] of Object.entries(request.params))
      if (value !== undefined && value !== null) url.searchParams.set(name, String(value));
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(new DOMException('Provider deadline', 'TimeoutError')),
      this.settings.timeoutMs,
    );
    const abort = (): void => controller.abort(signal?.reason);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const predecessor = this.pending.get(request.source) ?? Promise.resolve();
    let release = (): void => {};
    const slot = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = predecessor.then(() => slot);
    this.pending.set(request.source, tail);
    void tail.then(() => {
      if (this.pending.get(request.source) === tail) this.pending.delete(request.source);
    });
    let response: Response | undefined;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      await abortable(predecessor, controller.signal);
      controller.signal.throwIfAborted();
      const limitedIbkr =
        request.source === 'ibkr' &&
        [
          '/portfolio/accounts',
          '/iserver/accounts',
          '/iserver/account/orders',
          '/iserver/account/trades',
        ].includes(request.path);
      const interval =
        request.source === 'sec' ||
        request.source === 'federalreserve' ||
        request.source === 'taifex' ||
        request.source === 'alphavantage' ||
        request.source === 'twse' ||
        request.source === 'treasury'
          ? Math.max(250, this.settings.minIntervalMs)
          : request.source === 'ibkr'
            ? Math.max(100, this.settings.minIntervalMs)
            : this.settings.minIntervalMs;
      const now = Date.now();
      const wait = Math.max(
        0,
        (this.lastStarted.get(request.source) ?? 0) + interval - now,
        limitedIbkr ? (this.lastStarted.get(request.source + request.path) ?? 0) + 5000 - now : 0,
      );
      if (wait > 0) await delay(wait, controller.signal);
      controller.signal.throwIfAborted();
      this.lastStarted.set(request.source, Date.now());
      if (limitedIbkr) this.lastStarted.set(request.source + request.path, Date.now());
      if (prepareHeaders) {
        const signed = ReadTransportRequestSchema.safeParse({
          ...request,
          headers: prepareHeaders(),
        });
        if (!signed.success)
          throw new ProviderError('INVALID_INPUT', 'Prepared read headers are invalid');
        effectiveHeaders = signed.data.headers;
      }
      controller.signal.throwIfAborted();
      const pendingResponse = this.fetchImpl(url, {
        method: 'GET',
        headers: {
          accept:
            request.source === 'treasury'
              ? 'text/csv'
              : request.source === 'federalreserve'
                ? 'application/rss+xml, application/xml, text/xml'
                : 'application/json',
          ...(request.source === 'sec'
            ? { 'user-agent': 'trading-agent/3.5.0 (public financial statement verification)' }
            : {}),
          ...effectiveHeaders,
        },
        signal: controller.signal,
        redirect: 'error',
      }).then((value) => {
        if (controller.signal.aborted) void value.body?.cancel().catch(() => undefined);
        return value;
      });
      response = await abortable(pendingResponse, controller.signal);
      if (
        request.source === 'alphavantage' &&
        (response.redirected || (response.url && response.url !== url.href))
      )
        throw new ProviderError('UPSTREAM_HTTP', 'Unexpected historical options endpoint', 502);
      if (!response.ok) {
        const code =
          response.status === 401
            ? 'AUTH_REQUIRED'
            : response.status === 403
              ? 'ACCESS_DENIED'
              : response.status === 429
                ? 'RATE_LIMITED'
                : 'UPSTREAM_HTTP';
        throw new ProviderError(
          code,
          `Provider returned HTTP ${response.status}`,
          [401, 403].includes(response.status) ? response.status : 502,
        );
      }
      const length = response.headers.get('content-length');
      if (length && Number(length) > this.settings.maxBytes)
        throw new ProviderError(
          'RESPONSE_TOO_LARGE',
          'Provider response exceeds configured byte limit',
          502,
        );
      reader = response.body?.getReader();
      if (!reader)
        throw new ProviderError('UPSTREAM_SCHEMA', 'Provider response has no JSON body', 502);
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      while (true) {
        const chunk = await abortable(reader.read(), controller.signal);
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > this.settings.maxBytes)
          throw new ProviderError(
            'RESPONSE_TOO_LARGE',
            'Provider response exceeds configured byte limit',
            502,
          );
        chunks.push(chunk.value);
      }
      let raw: unknown;
      try {
        if (request.source === 'treasury')
          return parseCurve(Buffer.concat(chunks), Number(request.params.field_tdr_date_value));
        if (request.source === 'federalreserve')
          return policyReleases(Buffer.concat(chunks), request.path);
        raw = decodeWireJson(
          Buffer.concat(chunks),
          (name: string, value: unknown, context?: { source?: string }): unknown => {
            if (typeof value === 'number' && !Number.isFinite(value))
              throw new RangeError('Invalid provider number');
            if (
              request.source === 'ibkr' &&
              typeof value === 'number' &&
              ([
                'amount',
                'cashbalance',
                'netliquidationvalue',
                'settledcash',
                'position',
                'avgCost',
                'avgPrice',
                'mktPrice',
                'mktValue',
                'multiplier',
                'strike',
                'totalSize',
                'total_size',
                'cum_fill',
                'filled',
                'remaining',
                'limitPrice',
                'limit_price',
                'quantity',
                'filledQuantity',
                'remainingQuantity',
                'price',
                'size',
                'commission',
                'net_amount',
              ].includes(name) ||
                ([
                  'conid',
                  'conidEx',
                  'conidex',
                  'instrumentId',
                  'orderId',
                  'order_id',
                  'execution_id',
                  'executionId',
                  'order_ref',
                ].includes(name) &&
                  (!Number.isSafeInteger(value) ||
                    (context?.source &&
                      context.source !== String(value) &&
                      !/^\d+\.0+$/.test(context.source)))))
            ) {
              if (context?.source) return context.source;
              if (Number.isSafeInteger(value)) return String(value);
              throw new Error('Exact account value unavailable');
            }
            if (request.source === 'sec' && name === 'val' && typeof value === 'number') {
              if (context?.source) return context.source;
              if (Number.isSafeInteger(value)) return String(value);
              throw new Error('Exact filing amount unavailable');
            }
            const optionDecimal =
              (request.source === 'alpaca' &&
                [
                  'ap',
                  'bp',
                  'p',
                  'impliedVolatility',
                  'delta',
                  'gamma',
                  'theta',
                  'vega',
                  'rho',
                ].includes(name)) ||
              (request.source === 'alpaca_contracts' &&
                [
                  'open_interest',
                  'multiplier',
                  'size',
                  'strike_price',
                  'amount',
                  'allocation_percentage',
                ].includes(name));
            if (optionDecimal && typeof value === 'number') {
              if (context?.source) return context.source;
              if (Number.isSafeInteger(value)) return String(value);
              throw new Error('Cannot preserve the option source decimal');
            }
            const predictionDecimal =
              (request.source === 'clob' &&
                request.path === '/book' &&
                ['price', 'size', 'min_order_size', 'tick_size'].includes(name)) ||
              (request.source === 'polymarket_history' &&
                request.path === '/v2/trades' &&
                ['size', 'price'].includes(name)) ||
              (request.source === 'kalshi' &&
                request.path.startsWith('/markets/') &&
                ['floor_strike', 'cap_strike'].includes(name)) ||
              (request.source === 'kalshi' &&
                request.path.endsWith('/orderbook') &&
                /^[01]$/.test(name));
            if (predictionDecimal && typeof value === 'number') {
              if (context?.source) return context.source;
              throw new Error('Exact prediction decimal unavailable');
            }
            if (request.source !== 'moomoo' || typeof value !== 'number') return value;
            if (
              name === 'account_id' ||
              (Number.isInteger(value) && !Number.isSafeInteger(value))
            ) {
              if (context?.source && /^-?\d+$/.test(context.source)) return context.source;
              if (name === 'account_id' && Number.isSafeInteger(value)) return String(value);
              throw new Error('Exact source integer unavailable');
            }
            return value;
          },
        );
      } catch {
        throw new ProviderError(
          'UPSTREAM_SCHEMA',
          request.source === 'treasury'
            ? 'Invalid Treasury curve'
            : request.source === 'federalreserve'
              ? 'Invalid public policy RSS'
              : 'Provider response is not valid JSON',
          502,
        );
      }
      const data = parseProviderJson(raw);
      if (data === null && raw !== null)
        throw new ProviderError(
          'UPSTREAM_SCHEMA',
          'Provider returned invalid or excessively nested JSON',
          502,
        );
      if (request.source === 'alphavantage') {
        if (!data || Array.isArray(data) || typeof data !== 'object')
          throw new ProviderError('UPSTREAM_SCHEMA', 'Unexpected historical options data', 502);
        if (
          Object.hasOwn(data, 'Information') ||
          Object.hasOwn(data, 'Note') ||
          Object.hasOwn(data, 'Error Message') ||
          Object.hasOwn(data, 'error') ||
          Object.hasOwn(data, 'Error')
        )
          throw new ProviderError(
            'UPSTREAM_REJECTED',
            'Check historical options access and quota',
            502,
          );
        if (
          data.endpoint !== 'Historical Options' ||
          data.message !== 'success' ||
          !Array.isArray(data.data)
        )
          throw new ProviderError('UPSTREAM_SCHEMA', 'Invalid historical options response', 502);
        const credential = String(request.params.apikey);
        if (credential !== 'demo' && JSON.stringify(data).includes(credential))
          throw new ProviderError('UPSTREAM_SCHEMA', 'Historical options response rejected', 502);
        return data;
      }
      if (
        data &&
        typeof data === 'object' &&
        !Array.isArray(data) &&
        (data.error ||
          data['Error Message'] ||
          data.Error ||
          (data.message && !data.markets && !data.snapshots))
      ) {
        throw new ProviderError('UPSTREAM_REJECTED', 'Provider rejected the read request', 502);
      }
      return redact(
        data,
        Object.entries(effectiveHeaders)
          .filter(
            ([name]) =>
              ![
                'host',
                'accept',
                'content-type',
                'x-version',
                'x-timestamp',
                'x-signature-algorithm',
                'x-signature-version',
              ].includes(name.toLowerCase()),
          )
          .flatMap(([, value]) => {
            const bearer = value.match(/^Bearer (.+)$/i);
            return bearer ? [value, bearer[1]!] : [value];
          }),
      );
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      if (controller.signal.aborted)
        throw new ProviderError(
          signal?.aborted ? 'ABORTED' : 'TIMEOUT',
          'Provider request was cancelled or timed out',
          504,
        );
      throw new ProviderError(
        'UPSTREAM_UNAVAILABLE',
        'Provider could not be reached; verify network and configured certificate trust',
        502,
      );
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
      if (reader) {
        void reader.cancel().catch(() => undefined);
        reader.releaseLock();
      } else if (response) void response.body?.cancel().catch(() => undefined);
      release();
    }
  }
}
