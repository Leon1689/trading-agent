import { z } from 'zod';
import {
  localAccountRecordSchema,
  localFillRecordSchema,
  localOrderRecordSchema,
} from '../../contracts/src/local-paper.ts';
import { StrategyRecordStoredSchema } from '../../contracts/src/strategy-records.ts';
import { StrategyLocalProofSchema } from '../../contracts/src/strategy-local-history.ts';
import { LocalStrategyHistory } from '../../application/src/strategy-local-history.ts';
import { assertTrading } from '../../domain/src/trading-error.ts';
import { SqliteTradingLibraryRepository, archiveHash } from './trading-library-adapters.ts';
import type { TradingLibraryStore } from './trading-library-adapters.ts';
interface LocalStore extends TradingLibraryStore {
  transaction<T>(work: () => T): T;
  append(event: object): void;
}
const recordSchema = StrategyRecordStoredSchema.extend({ proof: StrategyLocalProofSchema });
function owner(store: LocalStore, id: string): string | null {
  const binding = store.get('strategyLocalOwner', id);
  if (binding === null) return null;
  return z
    .object({ id: z.literal(id), revision: z.literal(1), versionId: z.string().min(1) })
    .parse(binding).versionId;
}
/** Validate the immutable capture, not today's mutable account. No user-imported label can produce this provenance. */
export function readLocalStrategyRun(
  store: LocalStore,
  id: string,
): z.infer<typeof recordSchema> | null {
  const raw = store.get('strategyLocalRun', id);
  if (raw === null) return null;
  const saved = recordSchema.parse(raw);
  const { proof, record } = saved;
  const sourceId =
    'local-paper-' +
    archiveHash([
      record.versionId,
      proof.accountId,
      proof.revision,
      record.settlement?.sourceRef ?? null,
    ]);
  assertTrading(
    saved.id === id &&
      id === 'local-' + archiveHash({ versionId: record.versionId, sourceId }) &&
      saved.fingerprint === archiveHash({ record, proof, runId: id }) &&
      record.kind === 'SIMULATION' &&
      record.sourceId === sourceId &&
      record.sourceLabel === 'LOCAL_PAPER' &&
      record.settlement &&
      record.accountLabel === proof.accountId &&
      owner(store, proof.accountId) === record.versionId,
    'INVALID_STRATEGY_RECORD',
    '仿真记录身份、专用账户归属或摘要不一致。',
    500,
  );
  return saved;
}
export function createLocalStrategyAdapter(
  store: LocalStore,
  now: () => number,
): LocalStrategyHistory {
  const library = new SqliteTradingLibraryRepository(store);
  const ids = (query: string, accountId: string): string[] =>
    z
      .array(z.object({ id: z.string() }))
      .parse(store.db.prepare(query).all(accountId))
      .map((x) => x.id);
  return new LocalStrategyHistory({
    version: (id) => library.getVersion(id),
    owner: (id) => owner(store, id),
    feed: (id) => {
      const account = localAccountRecordSchema.safeParse(store.get('paperAccount', id));
      assertTrading(account.success, 'LOCAL_ACCOUNT_MISSING', '未找到可核对的本地模拟账户。', 404);
      const orders = ids(
        "SELECT id FROM records WHERE kind='order' AND json_extract(body,'$.order.accountId')=? ORDER BY id",
        id,
      ).map((key) => localOrderRecordSchema.parse(store.get('order', key)));
      const fills = ids(
        "SELECT id FROM records WHERE kind='paperFill' AND json_extract(body,'$.accountId')=? ORDER BY id",
        id,
      ).map((key) => localFillRecordSchema.parse(store.get('paperFill', key)));
      return { account: account.data, orders, fills };
    },
    record: (value, proof) => {
      const existing = readLocalStrategyRun(store, value.runId);
      if (existing) {
        assertTrading(
          existing.fingerprint === value.digest,
          'RECORD_CONFLICT',
          '同一来源编号已有不同内容，请使用新的来源版本编号。',
          409,
        );
        return true;
      }
      if (owner(store, value.accountId) === null)
        store.put('strategyLocalOwner', value.accountId, { versionId: value.record.versionId }, 0);
      store.put(
        'strategyLocalRun',
        value.runId,
        {
          record: value.record,
          proof,
          fingerprint: value.digest,
          createdAt: new Date(now()).toISOString(),
        },
        0,
      );
      readLocalStrategyRun(store, value.runId);
      store.append({
        operation: 'strategy.research.local',
        strategyId: value.strategyId,
        runId: value.runId,
        synthetic: true,
      });
      return false;
    },
    transaction: (work) => store.transaction(work),
    hash: archiveHash,
    now,
  });
}
