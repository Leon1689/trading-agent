import { z } from 'zod';
import { WatchlistService } from '../../application/src/watchlist.ts';
import {
  WatchlistInputSchema,
  WatchlistRecordSchema,
  WatchlistQuerySchema,
  WatchlistRemoveSchema,
} from '../../contracts/src/watchlist.ts';
import type { WatchlistContext } from '../../domain/src/watchlist.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
interface WatchlistStore {
  get(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, revision: number): unknown;
  searchWatchlist(query: { limit: number; offset: number }): {
    items: unknown[];
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  };
  transaction<T>(work: () => T): T;
  append(event: object): void;
}
function parse<T>(schema: z.ZodType<T>, value: unknown, stored = false): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new TradingError(
      stored ? 'INVALID_RECORD' : 'INVALID_INPUT',
      stored ? '收藏记录结构无效，请保留原数据。' : '收藏参数无效。',
      stored ? 500 : 400,
    );
  return result.data;
}
export function createWatchlistAdapter(store: WatchlistStore): Readonly<WatchlistAdapter> {
  const service = new WatchlistService({
    records: {
      get(id) {
        const row = store.get('watchlist', id);
        return row === null ? null : parse(WatchlistRecordSchema, row, true);
      },
      save: (id, value, revision) =>
        parse(WatchlistRecordSchema, store.put('watchlist', id, value, revision), true),
      search(query) {
        const page = store.searchWatchlist(query);
        return { ...page, items: page.items.map((row) => parse(WatchlistRecordSchema, row, true)) };
      },
    },
    transaction: (work) => store.transaction(work),
    audit: (event) => store.append({ ...event, status: 'OK' }),
  });
  return Object.freeze({
    add: (input: unknown, context: WatchlistContext) =>
      service.add(parse(WatchlistInputSchema, input), context),
    remove: (input: unknown, context: WatchlistContext) =>
      service.remove(parse(WatchlistRemoveSchema, input), context),
    search: (input: unknown, context: WatchlistContext) =>
      service.search(parse(WatchlistQuerySchema, input), context),
  });
}

/** Validated adapter inputs; output types stay owned by the application service. */
export interface WatchlistAdapter {
  add(input: unknown, context: WatchlistContext): ReturnType<WatchlistService['add']>;
  remove(input: unknown, context: WatchlistContext): ReturnType<WatchlistService['remove']>;
  search(input: unknown, context: WatchlistContext): ReturnType<WatchlistService['search']>;
}
