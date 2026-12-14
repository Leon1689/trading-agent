import { OptionMetadataSourceSchema } from '../../contracts/src/option-metrics.ts';
import type { OptionReporting } from '../../contracts/src/option-reporting.ts';
import type { ProviderSettings } from '../../contracts/src/provider-settings.ts';
import type { ReadOnlyTransport } from './read-transport.ts';
import type { ReadParams } from './provider-values.ts';
export interface MetadataMatch {
  row: unknown;
  page: number;
  receivedAt: string;
  ambiguous: boolean;
}
export interface OptionMetadataPage {
  rows: Map<string, MetadataMatch>;
  pages: number;
  sourceRows: number;
  status: OptionReporting['status'];
  failure: string | null;
}
/** Inspect all configured contract pages before joining. Keep at most one row
 * plus a conflict flag for each symbol requested on this snapshot page. */
export async function readOptionContractPages(
  transport: ReadOnlyTransport,
  settings: ProviderSettings,
  key: (reference: string) => string,
  request: {
    symbol: string;
    from?: string;
    to?: string;
    type: ReadParams[string];
    symbols: string[];
  },
  signal?: AbortSignal,
): Promise<OptionMetadataPage> {
  const config = settings.alpaca?.contractMetadata;
  const values: OptionMetadataPage = {
    rows: new Map(),
    pages: 0,
    sourceRows: 0,
    status: 'UNCONFIGURED',
    failure: 'METADATA_NOT_CONFIGURED',
  };
  if (!config || !request.symbols.length) return values;
  const wanted = new Set(request.symbols);
  const ids = new Map<string, string>();
  const repeatedIds = new Set<string>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  const deadline = AbortSignal.timeout(30000);
  const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    const headers = {
      'APCA-API-KEY-ID': key(config.keyEnv),
      'APCA-API-SECRET-KEY': key(config.secretEnv),
    };
    const limit = Math.min(settings.limits.maxPages, 100);
    while (values.pages < limit) {
      active.throwIfAborted();
      const data = await transport.get(
        'alpaca_contracts',
        '/options/contracts',
        {
          underlying_symbols: request.symbol,
          expiration_date_gte: request.from,
          expiration_date_lte: request.to,
          type: request.type,
          limit: 1000,
          show_deliverables: true,
          ...(cursor ? { page_token: cursor } : {}),
        },
        headers,
        active,
      );
      active.throwIfAborted();
      const receivedAt = new Date().toISOString();
      const response = OptionMetadataSourceSchema.safeParse(data);
      if (!response.success)
        return { ...values, status: 'FAILED', failure: 'METADATA_UPSTREAM_SCHEMA' };
      const rows = response.data.option_contracts;
      ++values.pages;
      values.sourceRows += rows.length;
      for (const row of rows) {
        if (
          !row ||
          typeof row !== 'object' ||
          !('symbol' in row) ||
          typeof row.symbol !== 'string' ||
          !row.symbol ||
          row.symbol.length > 80
        )
          return { ...values, status: 'FAILED', failure: 'METADATA_UPSTREAM_SCHEMA' };
        if ('id' in row && typeof row.id === 'string' && row.id.length === 36) {
          const id = row.id.toLowerCase();
          const existing = ids.get(id);
          if (existing && existing !== row.symbol) repeatedIds.add(id);
          else ids.set(id, row.symbol);
        }
        if (!wanted.has(row.symbol)) continue;
        const old = values.rows.get(row.symbol);
        if (old) old.ambiguous = true;
        else values.rows.set(row.symbol, { row, page: values.pages, receivedAt, ambiguous: false });
      }
      const next = response.data.next_page_token;
      if (!next) {
        for (const record of values.rows.values()) {
          const item = record.row;
          if (
            item &&
            typeof item === 'object' &&
            'id' in item &&
            typeof item.id === 'string' &&
            repeatedIds.has(item.id.toLowerCase())
          )
            record.ambiguous = true;
        }
        return { ...values, status: 'COMPLETE', failure: null };
      }
      if (seen.has(next))
        return { ...values, status: 'REPEATED_CURSOR', failure: 'METADATA_PAGE_INCOMPLETE' };
      seen.add(next);
      cursor = next;
    }
    return { ...values, status: 'PAGE_LIMIT', failure: 'METADATA_PAGE_INCOMPLETE' };
  } catch (error) {
    signal?.throwIfAborted();
    const reason = deadline.aborted
      ? 'TIMEOUT'
      : error instanceof Error &&
          'code' in error &&
          typeof error.code === 'string' &&
          [
            'UNCONFIGURED',
            'AUTH_REQUIRED',
            'ACCESS_DENIED',
            'UPSTREAM_HTTP',
            'UPSTREAM_REJECTED',
            'UPSTREAM_SCHEMA',
            'TIMEOUT',
            'UPSTREAM_UNAVAILABLE',
            'RATE_LIMITED',
            'RESPONSE_TOO_LARGE',
          ].includes(error.code)
        ? error.code
        : 'UPSTREAM_SCHEMA';
    return { ...values, status: 'FAILED', failure: 'METADATA_' + reason };
  }
}
