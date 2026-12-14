import type { TradingTaskInput } from '../../../contracts/src/trading-tasks.ts';
import type {
  TaskDocument,
  TradingTaskDependencies,
} from '../../../domain/src/trading-task-ports.ts';
import { TradingTaskError, records, text, missing, decimal, format, canonical } from './common.ts';
import type { TaskState, TaskHandler } from './common.ts';
import type { TaskAccountReader } from './account-reader.ts';

export function createReconciliationTask(
  dependencies: Pick<TradingTaskDependencies, 'ledger'>,
  reader: Pick<TaskAccountReader, 'snapshot'>,
): { reconcileAccount: TaskHandler<'reconcile_account'> } {
  const { snapshot } = reader;
  async function reconcileAccount(
    input: TradingTaskInput<'reconcile_account'>,
    state: TaskState,
  ): Promise<TaskDocument> {
    const account = await snapshot(input.accountId, input.snapshotId, state);
    const data: TaskDocument = {
      accountId: input.accountId,
      snapshotId: account?.id ?? null,
      ledgerRevision: null,
      positions: [],
      executions: [],
      ledgerUpdated: false,
      accountMappingConfirmed: false,
    };
    if (!account || !dependencies.ledger) {
      missing(state, 'reconciliation', '需要指定账户固定快照及个人账本。');
      state.status = 'BLOCKED';
      return data;
    }
    const ledger = await dependencies.ledger.read(state.context);
    data.ledgerRevision = ledger.revision;
    const seen = new Set<string>();
    const positions: TaskDocument[] = [];
    for (const binding of input.bindings) {
      if (seen.has(`symbol:${binding.symbol}`) || seen.has(`id:${binding.instrumentId}`))
        throw new TradingTaskError('DUPLICATE_BINDING', '标的和合约映射不可重复。');
      seen.add(`symbol:${binding.symbol}`);
      seen.add(`id:${binding.instrumentId}`);
      const local = ledger.positions.filter(
        (row) =>
          row.symbol === binding.symbol &&
          (!state.context.selectedAccountId ||
            (row.accountScopeConfirmed && row.accountId === state.context.selectedAccountId)),
      );
      const broker = records(account.data.positions).filter(
        (row) => row.instrumentId === binding.instrumentId,
      );
      const left =
        local.length === 1 && local[0]?.currency === binding.currency
          ? decimal(local[0].shares)
          : null;
      const right =
        broker.length === 1 &&
        broker[0]?.currency === binding.currency &&
        ['STK', 'STOCK'].includes(String(broker[0].assetClass))
          ? decimal(broker[0].quantity)
          : null;
      positions.push({
        ...binding,
        ledgerQuantity: left === null ? null : format(left),
        brokerQuantity: right === null ? null : format(right),
        difference: left === null || right === null ? null : format(right - left),
        status:
          left === null || right === null
            ? 'UNRESOLVED'
            : left === right
              ? 'PROPOSED_MATCH'
              : 'PROPOSED_DIFFERENCE',
        mappingAuthority: 'MODEL_PROPOSAL_NOT_HUMAN_CONFIRMED',
      });
    }
    for (const row of ledger.positions.filter((row) => !seen.has(`symbol:${row.symbol}`)))
      positions.push({ symbol: row.symbol, status: 'UNMAPPED_LEDGER' });
    for (const row of records(account.data.positions).filter(
      (row) => !seen.has(`id:${row.instrumentId}`),
    ))
      positions.push({
        instrumentId: row.instrumentId ?? null,
        symbol: row.symbol ?? null,
        status: 'UNMAPPED_BROKER',
      });
    const groups = new Map<string, TaskDocument[]>();
    for (const row of records(account.data.executions)) {
      const id = text(row.executionId);
      const key = id ?? `INVALID:${groups.size}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    data.positions = positions;
    data.executions = [...groups.entries()].map(([id, group]) => ({
      executionId: id.startsWith('INVALID:') ? null : id,
      occurrences: group.length,
      status: id.startsWith('INVALID:')
        ? 'INVALID_EXECUTION_ID'
        : new Set(group.map(canonical)).size > 1
          ? 'CONFLICTING_DUPLICATES'
          : 'UNIQUE_OBSERVATION',
      posted: false,
    }));
    missing(
      state,
      'reconciliation.humanMapping',
      '对账映射仅为提案，须由人在界面确认账户与合约；不会自动入账。',
    );
    if (!Array.isArray(account.data.executions))
      missing(state, 'reconciliation.executions', '成交窗口不可用或不完整，不能推断零成交。');
    state.nextActions.push('在收件箱核对映射和差异，再单独批准账本更正。');
    return data;
  }
  return { reconcileAccount };
}
