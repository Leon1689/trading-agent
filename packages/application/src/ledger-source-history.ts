import { fail } from '../../domain/src/options-ledger.ts';
import { ledgerSourceKey, ledgerTradeSources } from '../../domain/src/ledger-source.ts';
import type { LedgerRepository, LedgerState } from '../../domain/src/options-ledger-types.ts';

/** Recover imported receipts from existing fixed history, without rewriting old events. */
export function readLedgerSourceHistory(
  repository: LedgerRepository,
  hash: (text: string) => string,
): Set<string> {
  const source = repository.eventSource();
  const current = repository.read();
  const keys = new Set<string>();
  let inspectedTrades = 0;
  function append(state: LedgerState | null, revision: number, expectedHash?: string): void {
    if (
      !state ||
      state.revision !== revision ||
      (expectedHash !== undefined && hash(JSON.stringify(state)) !== expectedHash)
    )
      fail('账本来源历史的固定状态或摘要不一致，未继续记账。');
    inspectedTrades += state.trades.length + (state.longOptionEvents?.length ?? 0);
    for (const row of state.longOptionEvents ?? []) keys.add(ledgerSourceKey(row.source));
    if (inspectedTrades > 1000000) fail('账本来源历史明细超过核对上限，未截断后保存。');
    for (const row of state.trades)
      for (const receipt of ledgerTradeSources(row)) keys.add(ledgerSourceKey(receipt));
  }
  let after = source.startsAfterRevision;
  if (after > current.revision) fail('账本来源历史游标无效，未截断核对。');
  if (after === current.revision && after > 0) append(current, after);
  for (let page = 0; page < 200; page++) {
    const events = repository.readEvents({ after, limit: 500 });
    for (const event of events) {
      if (
        event.revision !== after + 1 ||
        event.payload.revision !== event.revision ||
        event.sourceId !== source.sourceId ||
        event.eventId !== `${source.sourceId}:${event.revision}`
      )
        fail('账本来源历史游标或身份无效，未截断核对。');
      if (after === source.startsAfterRevision && after > 0)
        append(repository.previous(event.revision), after, event.payload.beforeHash);
      if (event.payload.action === 'import') {
        if (event.type !== 'ledger.state.changed' || event.entityId !== source.sourceId)
          fail('账本导入来源事件身份不一致。');
        append(repository.stateAfter(event.revision), event.revision, event.payload.afterHash);
      }
      for (const receipt of [
        event.payload.longOption,
        event.payload.optionOpen,
        event.payload.optionClose,
        event.payload.delivery,
      ])
        if (receipt) keys.add(ledgerSourceKey(receipt.source));
      after = event.revision;
    }
    if (events.length < 500) {
      if (after !== current.revision) fail('账本来源历史不完整，未截断核对。');
      return keys;
    }
  }
  fail('期权来源历史超过核对上限，未截断后保存。');
}
