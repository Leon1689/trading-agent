import { snapshotInstant } from '../../../domain/src/snapshot-consolidation.ts';
import { recordSnapshotDiagnostic } from './diagnostics.ts';
import type {
  TaskAccountSnapshot,
  TaskLedgerPosition,
  TradingTaskDependencies,
} from '../../../domain/src/trading-task-ports.ts';
import {
  TradingTaskError,
  safeDocument,
  missing,
  requireScope,
  observe,
  records,
} from './common.ts';
import type { TaskState } from './common.ts';

export type LedgerRead =
  | (TaskLedgerPosition & { accountScopeConfirmed: true; revision: number })
  | {
      accountId: null;
      accountScopeConfirmed: false;
      currency: 'UNKNOWN';
      symbol: string;
      revision: number;
    };
export function createTaskAccountReader(
  dependencies: Pick<TradingTaskDependencies, 'accounts' | 'ledger'>,
): TaskAccountReader {
  async function snapshot(
    accountId: string,
    snapshotId: string | undefined,
    state: TaskState,
  ): Promise<TaskAccountSnapshot | null> {
    requireScope(state, 'broker');
    if (!dependencies.accounts) {
      missing(state, 'broker', '券商只读接入尚未配置。');
      return null;
    }
    return observe(state, 'snapshot', async () => {
      const raw = await dependencies.accounts!.snapshot(accountId, snapshotId, state.context);
      const value = {
        ...raw,
        asOf: snapshotInstant(raw.asOf) === null ? null : raw.asOf,
        receivedAt: snapshotInstant(raw.receivedAt) === null ? null : raw.receivedAt,
      };
      if (raw.receivedAt != null && value.receivedAt === null)
        missing(state, 'snapshot.receivedAt', '快照接收时间不含有效日期和时区，未据此推断时效。');
      if (value.accountId !== accountId || value.data.accountId !== accountId) {
        throw new TradingTaskError('ACCOUNT_MISMATCH', '快照与请求账户不一致。', 403);
      }
      if (
        ['positions', 'cash', 'orders', 'executions', 'stockReservations'].some((key) =>
          records(value.data[key]).some(
            (row) => row.accountId !== undefined && row.accountId !== accountId,
          ),
        )
      ) {
        throw new TradingTaskError('ACCOUNT_MISMATCH', '快照明细中的账户与所选账户不一致。', 403);
      }
      if (snapshotId !== undefined && value.id !== snapshotId) {
        throw new TradingTaskError('SNAPSHOT_MISMATCH', '不能替换用户指定快照。', 409);
      }
      if (value.immutable !== true)
        throw new TradingTaskError('SNAPSHOT_INVALID', '必须使用固定账户快照。', 409);
      safeDocument(value.data);
      recordSnapshotDiagnostic(state.diagnostics, value);
      state.sources.push({ label: `account:${accountId}`, source: value.source, asOf: value.asOf });
      if (!snapshotId) state.effects.push('SAVED_SNAPSHOT');
      for (const field of value.missing ?? [])
        missing(state, `snapshot.${field}`, '账户供应商明确标记此项未确认。');
      if (!value.asOf) missing(state, 'snapshot.asOf', '券商快照不是已确认的原子时点。');
      return value;
    });
  }

  async function ledgerPosition(
    symbol: string,
    accountId: string | undefined,
    state: TaskState,
  ): Promise<LedgerRead | null> {
    if (!state.context.allowedScopes.includes('ledger')) {
      missing(state, 'ledger', '本轮未授权个人账本；不读取账本。');
      return null;
    }
    if (!dependencies.ledger) {
      missing(state, 'ledger', '个人账本尚未配置。');
      return null;
    }
    const ledger = await observe(state, 'ledger', () => dependencies.ledger!.read(state.context));
    const candidates =
      ledger?.positions.filter(
        (row) =>
          row.symbol === symbol &&
          (!accountId || !row.accountScopeConfirmed || row.accountId === accountId),
      ) ?? [];
    const matches = candidates.filter(
      (row) => row.accountScopeConfirmed && row.accountId === accountId,
    );
    if (!matches.length && candidates.length) {
      missing(state, 'ledger.accountMapping', '账本尚未由人确认属于此账户。');
      // A stale binding carries its status but no amounts or other account identity.
      if (
        ledger &&
        candidates.length === 1 &&
        candidates[0]?.accountId === null &&
        !candidates[0].accountScopeConfirmed
      )
        return {
          symbol,
          accountScopeConfirmed: false,
          accountId: null,
          currency: 'UNKNOWN',
          revision: ledger.revision,
        };
    }
    if (!ledger || matches.length !== 1 || !matches[0]) {
      missing(state, 'ledger.position', '没有唯一可核对的该标的账本持仓。');
      return null;
    }
    return { ...matches[0], accountScopeConfirmed: true, revision: ledger.revision };
  }
  return { snapshot, ledgerPosition };
}

export interface TaskAccountReader {
  snapshot(
    accountId: string,
    snapshotId: string | undefined,
    state: TaskState,
  ): Promise<TaskAccountSnapshot | null>;
  ledgerPosition(
    symbol: string,
    accountId: string | undefined,
    state: TaskState,
  ): Promise<LedgerRead | null>;
}
