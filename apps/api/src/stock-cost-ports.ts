import { readStockCosts } from '../../../packages/application/src/stock-cost-report.ts';
import type { OptionsLedger } from '../../../packages/application/src/options-ledger.ts';
import { PERSONAL_USD_BOOK } from '../../../packages/contracts/src/stock-cost-report.ts';
import { ApiFailure } from './http.ts';
import type { DeploymentConfiguration } from '../../../packages/contracts/src/deployment-config.ts';
type SavedContext = { actor: 'human'; signal: AbortSignal; allowedScopes: readonly string[] };
import type { StockCostPort } from './ports.ts';

interface JournalConfiguration {
  config: DeploymentConfiguration;
  personalJournal?: boolean;
}
interface JournalSource extends JournalConfiguration {
  store: { get(kind: string, id: string): unknown };
  accounts: {
    listSnapshots(
      args: { limit: number },
      context: SavedContext,
    ): ReadonlyArray<Record<string, unknown>>;
    getSnapshot(args: { id: string; accountId: string }, context: SavedContext): unknown;
  };
  readLedger(): unknown;
}
/** This label exists solely in the isolated personal ledger, never in a broker allow list. */
export function journalAccounts(input: JournalConfiguration): string[] {
  const ids = [
    ...new Set([
      ...(input.config.providers.ibkr?.accountIds ?? []),
      ...(input.config.execution.ibkr?.accountIds ?? []),
    ]),
  ];
  if (
    !ids.length &&
    input.personalJournal === true &&
    input.config.execution.mode === 'READ_ONLY' &&
    !input.config.providers.ibkr &&
    !input.config.execution.ibkr
  )
    return [PERSONAL_USD_BOOK];
  return ids.filter((id) => id !== PERSONAL_USD_BOOK);
}
export function bindStockCostPorts(
  input: JournalSource,
  ledger: Pick<OptionsLedger, 'previewStockBasis' | 'saveStockBasis'>,
): StockCostPort {
  function edit<T>(signal: AbortSignal, work: () => T): T {
    signal.throwIfAborted();
    try {
      return work();
    } catch (error) {
      signal.throwIfAborted();
      const changed = error instanceof Error && 'status' in error && error.status === 409;
      throw new ApiFailure(
        changed ? 'LEDGER_STALE' : 'LEDGER_BASIS_INVALID',
        '请核对已有标的、日期、持仓基准和期初净额。',
        changed ? 409 : 400,
      );
    }
  }
  return {
    preview: (value, context) =>
      edit(context.signal, () => ledger.previewStockBasis(value, context.signal)),
    save: (value, context) =>
      edit(context.signal, () => ledger.saveStockBasis(value, context.signal)),
    view: (query, actor) => {
      actor.signal.throwIfAborted();
      const context = {
        actor: 'human' as const,
        signal: actor.signal,
        allowedScopes: query.allowedScopes,
      };
      return readStockCosts(query, {
        allowedAccounts: journalAccounts(input),
        ledger: () => input.readLedger(),
        binding: (symbol) => {
          const value = input.store.get('ledgerAccountBinding', symbol);
          return value && typeof value === 'object' ? { symbol, ...value } : value;
        },
        savedSnapshot: (accountId, snapshotId) => {
          // Never call capture/snapshot on this path. Omitted or unavailable history remains unknown.
          const id =
            snapshotId ??
            input.accounts
              .listSnapshots({ limit: 200 }, context)
              .filter(
                (row) =>
                  row.accountId === accountId &&
                  row.immutable === true &&
                  typeof row.id === 'string' &&
                  typeof row.receivedAt === 'string' &&
                  Number.isFinite(Date.parse(row.receivedAt)),
              )
              .sort(
                (a, b) => Date.parse(String(b.receivedAt)) - Date.parse(String(a.receivedAt)),
              )[0]?.id;
          return typeof id === 'string' && id
            ? input.accounts.getSnapshot({ id, accountId }, context)
            : null;
        },
      });
    },
  };
}
