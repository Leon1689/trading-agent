import { z } from 'zod';
import { assertTrading } from '../../domain/src/trading-error.ts';
import type { TradingStore } from './trading-store.ts';

type CoreMethods = 'get' | 'require' | 'list' | 'put' | 'transaction';
type ExtraMethods = 'append' | 'searchChats' | 'dueRecords';
type ScopedStore = Pick<TradingStore, CoreMethods | ExtraMethods>;
const OptionsSchema = z.strictObject({
  audit: z.boolean().default(false),
  searchChats: z.boolean().default(false),
  dueRecords: z.boolean().default(false),
});
/** Kept for optional legacy modules. Access is limited to a captured set of record kinds. */
export function recordRepository(
  store: ScopedStore,
  kinds: readonly string[],
  options: unknown = {},
): Readonly<Pick<TradingStore, CoreMethods> & Partial<Pick<TradingStore, ExtraMethods>>> {
  const names = z.array(z.string().min(1).max(160)).safeParse(kinds);
  const settings = OptionsSchema.safeParse(options);
  assertTrading(names.success && settings.success, 'REPOSITORY_SCOPE', '仓储访问配置无效。', 403);
  const allowed = new Set(names.data);
  const check = (kind: string): void => {
    assertTrading(allowed.has(kind), 'REPOSITORY_SCOPE', '该模块没有此类记录的访问权限。', 403);
  };
  const repository: Pick<TradingStore, CoreMethods> & Partial<Pick<TradingStore, ExtraMethods>> = {
    get(kind, id) {
      check(kind);
      return store.get(kind, id);
    },
    require(kind, id) {
      check(kind);
      return store.require(kind, id);
    },
    list(kind, input) {
      check(kind);
      return store.list(kind, input);
    },
    put(kind, id, body, revision) {
      check(kind);
      return store.put(kind, id, body, revision);
    },
    transaction(work) {
      return store.transaction(work);
    },
  };
  if (settings.data.audit) repository.append = (event) => store.append(event);
  if (settings.data.searchChats) {
    check('chat');
    repository.searchChats = (input) => store.searchChats(input);
  }
  if (settings.data.dueRecords)
    repository.dueRecords = (kind, now, limit) => {
      check(kind);
      return store.dueRecords(kind, now, limit);
    };
  return Object.freeze(repository);
}
