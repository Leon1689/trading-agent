import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { ExecutionProtectionService } from '../../application/src/execution-protection.ts';
import type { ProtectionPorts } from '../../application/src/execution-protection.ts';
import {
  ProtectionStateSchema,
  type ProtectionState,
} from '../../contracts/src/execution-protection.ts';
import { BrokerReadPolicySchema } from '../../contracts/src/broker-read-connection.ts';
import { savedAccountSnapshotSchema } from '../../contracts/src/accounts.ts';
import { AccountSessionEvidenceSchema } from '../../contracts/src/account-activity.ts';
import { snapshotQuality, snapshotDetailsMatch } from '../../domain/src/accounts.ts';
import { ExecutionBudgetError } from '../../domain/src/execution-budget.ts';

export type ProtectionSource = {
  readAccounts: () => readonly string[];
  liveAccounts: () => readonly string[];
  allowFixture: boolean;
  connectionIdentity?(): readonly string[];
  capture?: ProtectionPorts['capture'];
};
interface Store {
  db: DatabaseSync;
  require(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, revision: number): unknown;
  transaction<T>(work: () => T): T;
}
function invalid(): never {
  throw new ExecutionBudgetError(
    'BUDGET_PROTECTION_RECORD',
    '账户保护记录不完整，请保留原件并核对。',
  );
}
function deny(): never {
  throw new ExecutionBudgetError(
    'BUDGET_PROTECTION_SOURCE',
    '缺少独立只读许可、账户身份或对应的模拟环境。',
  );
}
function readOptional(store: Store, kind: string, id: string): unknown {
  const known = store.db.prepare('SELECT id FROM records WHERE kind=? AND id=?').get(kind, id);
  return known ? store.require(kind, id) : null;
}
export function readProtectionState(store: Store, id: string): ProtectionState | null {
  const saved = readOptional(store, 'executionProtection', id);
  if (saved === null) return null;
  const result = ProtectionStateSchema.safeParse(saved);
  if (!result.success || result.data.id !== id) invalid();
  return result.data;
}
type EvidenceInput = {
  store: Store;
  allowedAccounts(): readonly string[];
  source?: ProtectionSource;
};
export function createPaperSnapshotReader(
  input: EvidenceInput,
): Pick<ProtectionPorts, 'readRevision' | 'latest' | 'capture'> {
  const { store, source } = input;
  function connection(): readonly string[] {
    const pair = source?.connectionIdentity?.() ?? [];
    if (!source?.allowFixture && (pair.length !== 2 || !pair[0]?.trim() || pair[0] !== pair[1]))
      deny();
    return pair;
  }
  function readRevision(id: string): number {
    connection();
    if (
      !source ||
      !input.allowedAccounts().includes(id) ||
      !source.readAccounts().includes(id) ||
      (!source.allowFixture && !source.liveAccounts().includes(id))
    )
      deny();
    const gate = readOptional(store, 'brokerReadConnection', 'ibkr-read');
    if (gate === null) return 0;
    const parsed = BrokerReadPolicySchema.safeParse(gate);
    if (!parsed.success || !parsed.data.enabled || parsed.data.revision < 1) deny();
    return parsed.data.revision;
  }

  const capture = source?.capture;
  return {
    readRevision,
    ...(capture
      ? {
          async capture(id: string, signal: AbortSignal) {
            const pair = JSON.stringify(connection());
            const snapshotId = await capture(id, signal);
            signal.throwIfAborted();
            if (pair !== JSON.stringify(connection())) deny();
            return snapshotId;
          },
        }
      : {}),
    latest(id) {
      const gate = readRevision(id);
      const latest = store.db
        .prepare(
          "SELECT id FROM records WHERE kind='snapshot' AND (json_extract(body,'$.accountId')=? OR json_extract(body,'$.data.accountId')=?) ORDER BY rowid DESC LIMIT 1",
        )
        .get(id, id);
      if (!latest) return null;
      if (typeof latest.id !== 'string') invalid();
      const parsed = savedAccountSnapshotSchema.safeParse(store.require('snapshot', latest.id));
      if (!parsed.success) invalid();
      const row = parsed.data;
      if (
        row.id !== latest.id ||
        row.revision !== 1 ||
        row.accountId !== id ||
        row.data.accountId !== id ||
        !row.source?.trim() ||
        !row.receivedAt ||
        !row.missing ||
        !snapshotDetailsMatch(id, row.data)
      )
        invalid();
      const fixture = row.mode === 'synthetic';
      if (fixture) {
        if (
          !source?.allowFixture ||
          row.inputAuthority !== 'SYNTHETIC_FIXTURE' ||
          row.environment === 'LIVE' ||
          row.environment === 'LOCAL_SIM' ||
          row.data.brokerSession != null
        )
          deny();
      } else {
        const session = AccountSessionEvidenceSchema.safeParse(row.data.brokerSession);
        if (
          source?.allowFixture ||
          row.source !== 'ibkr' ||
          row.mode !== 'live' ||
          !source?.liveAccounts().includes(id) ||
          row.environment !== 'PAPER' ||
          row.inputAuthority !== 'BROKER_REPORTED' ||
          row.accessMode !== 'READ_ONLY' ||
          !session.success ||
          session.data.accountId !== id ||
          !session.data.selected ||
          !session.data.isPaper
        )
          deny();
      }
      const mode = fixture ? 'synthetic' : 'live';
      return {
        readRevision: gate,
        sourceKey: createHash('sha256')
          .update(JSON.stringify([id, mode, row.source, connection()]))
          .digest('hex'),
        source: fixture ? 'SYNTHETIC_FIXTURE' : 'IBKR_PAPER_READ',
        snapshot: {
          ...row,
          accountId: id,
          mode,
          source: row.source,
          receivedAt: row.receivedAt,
          asOf: row.asOf ?? null,
          inputAuthority: fixture ? 'SYNTHETIC_FIXTURE' : 'BROKER_REPORTED',
          strategyLedgerUpdated: false,
          missing: row.missing,
          quality: snapshotQuality(mode),
        },
      };
    },
  };
}
export function createExecutionProtection(
  input: {
    store: Store;
    now(): number;
    allowedAccounts(): readonly string[];
    source?: ProtectionSource;
  },
  repo: Pick<ProtectionPorts, 'get' | 'orders'>,
): ExecutionProtectionService {
  const { store } = input;
  return new ExecutionProtectionService({
    now: input.now,
    hash: (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex'),
    transaction: (work) => store.transaction(work),
    get: repo.get,
    orders: repo.orders,
    state: (id) => readProtectionState(store, id),
    write(value, revision) {
      const stored = store.put('executionProtection', value.id, value, revision);
      const parsed = ProtectionStateSchema.safeParse(stored);
      if (!parsed.success || parsed.data.id !== value.id || parsed.data.revision !== revision + 1)
        invalid();
      return parsed.data;
    },
    ...createPaperSnapshotReader(input),
  });
}
